import type { Page } from '@playwright/test';
import { T4, t4Ply, type Vec3 } from './fixtures/meshes';
import { addDistances, closeDraftToward, curveClick, expect, exportFile, loadMesh, nextFrames, openApp, openSection, parseCsv, state, test, toScreen } from './helpers';

/** Stage 34k: which curves are measured is chosen in the measure mode, on any type of specimen. */

const SHOTS = 'test-results/34k';

/** A closed curve round the bicone from above, `share` of the way out to its edge (0.97 snaps onto it). */
async function drawRing(page: Page, share: number): Promise<string> {
  const at = (deg: number): Vec3 => [share * T4.radius * Math.cos((deg * Math.PI) / 180), share * T4.radius * Math.sin((deg * Math.PI) / 180), (1 - share) * T4.upper];
  const before = (await state(page)).curves.length;
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  for (const d of [0, 90, 180, 270]) await curveClick(page, await toScreen(page, at(d)), { shift: share < 0.9 });
  await closeDraftToward(page, [0, 0, T4.upper]);
  await expect.poll(async () => (await state(page)).curves[before]?.closed ?? false).toBe(true);
  await page.keyboard.press('v');
  return (await state(page)).curves[before].id;
}

const stations = (page: Page, id: string) => page.evaluate((c) => window.lithicanalyst.edgeAngles(c)?.stations.length ?? 0, id);
const coverage = (page: Page) => page.evaluate(() => window.lithicanalyst.coverage());

for (const type of ['core', 'generic'] as const)
  test(`a ${type}: the card is there without a curve; one that is no core edge is ticked there, measured, and cleared again`, async ({ page, pageErrors }) => {
    await openApp(page, type);
    await loadMesh(page, t4Ply());
    await page.locator('#app-mode-measure').click();
    const card = page.locator('#sec-edge-angle');
    await expect(card).toBeVisible();
    await expect(card.locator('.panel-title')).toHaveText('Edge angles');
    await expect(card.locator('.panel-head > #edge-no-curves')).toHaveText(/^—\s*No curves$/);
    await expect(page.locator('#edge-no-unit')).toBeHidden();
    await openSection(page, 'edge-angle');
    await expect(page.locator('#edge-angle-list')).toBeHidden();
    await expect(page.locator('#sampling-edge-input')).toBeVisible();
    await expect(page.locator('#edge-results')).toBeHidden();
    await card.screenshot({ path: `${SHOTS}/${type}-no-curves.png` });

    await page.locator('#app-mode-annotate').click();
    const id = await drawRing(page, 0.97);
    // (a scar's outline; a generic specimen's curve has no type of ours)
    if (type === 'core') await page.keyboard.press('1');
    await page.evaluate(() => window.lithicanalyst.selectForTest(null));
    expect((await state(page)).curves[0].attributes.type).not.toBe('core_edge');
    await page.locator('#app-mode-measure').click();
    await expect(page.locator('#edge-no-curves')).toBeHidden();
    const box = page.locator(`#edge-measure-${id}`);
    await expect(box).not.toBeChecked();
    await addDistances(page, 'edge', [20]);
    await expect(page.locator('#edge-results')).toBeHidden();
    // the box measures it and does not select it; the only one measured is the one shown
    await box.check();
    expect(await page.evaluate(() => window.lithicanalyst.selection())).toBeNull();
    await expect.poll(() => stations(page, id)).toBeGreaterThan(150);
    await expect(page.locator('#edge-mean-three_points-20')).toHaveText(/^\d+\.\d$/);
    await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
    await expect.poll(async () => (await coverage(page)).map((c) => c.role)).toEqual(['selected']);
    await expect(page.locator('#sharp-box')).toBeHidden();
    await nextFrames(page, 3);
    await page.screenshot({ path: `${SHOTS}/${type}-measured.png` });
    // the profiles' page with the station's section
    await expect(page.locator('#edge-section-page')).toBeVisible();
    const rows = parseCsv((await exportFile(page, 'edge-angles')).text);
    expect(rows).toHaveLength((await stations(page, id)) * 3);
    expect(rows.every((r) => r.working_edge === '')).toBe(true);
    expect(parseCsv((await exportFile(page, 'edge-angle-means')).text)).toHaveLength(3);
    // the rest of the row selects the curve
    await page.locator('#edge-angle-list .arrow-id').click();
    expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(id);
    await expect(box).toBeChecked();

    // cleared: the results go, the distances stay; the same box after what came in and went
    const before = await box.elementHandle();
    await box.click();
    await expect(box).not.toBeChecked();
    await expect(page.locator('#edge-results')).toBeHidden();
    await expect(page.locator('#sampling-edge-chips .sampling-chip')).toHaveCount(1);
    await expect.poll(() => coverage(page)).toEqual([]);
    expect(await stations(page, id)).toBe(0);
    await box.click();
    await expect(page.locator('#edge-mean-three_points-20')).toHaveText(/^\d+\.\d$/);
    expect(await box.evaluate((e, b) => e === b, before)).toBe(true);
    // Space turns the view with the box still focused, and does not clear it
    await page.keyboard.press('Space');
    await expect(box).toBeChecked();
    expect(pageErrors).toEqual([]);
  });

test('a flake with several curves ticked: the coverage of the one selected alone; working edges and the sharp edge only on its edge', async ({ page, pageErrors }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t4Ply());
  const edge = await drawRing(page, 0.97);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  const other = await drawRing(page, 0.6);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
  await expect(page.locator(`#edge-measure-${edge}`)).toBeChecked();
  await expect(page.locator(`#edge-measure-${other}`)).not.toBeChecked();
  await addDistances(page, 'edge', [10]);
  await page.locator(`#edge-measure-${other}`).check();
  await expect.poll(() => stations(page, other)).toBeGreaterThan(80);
  // none selected of two: nothing drawn, no curve's results
  await page.evaluate(() => window.lithicanalyst.selectForTest(null));
  await expect.poll(() => coverage(page)).toEqual([]);
  await expect(page.locator('#edge-chart')).toBeHidden();
  // the edge: with the sharp edge's rule; the other: its angles alone
  await page.locator('#edge-angle-list .arrow-row').first().click();
  await expect.poll(async () => (await coverage(page)).length).toBe(1);
  await page.locator('#sharp-distance').selectOption('10');
  await page.locator('#sharp-threshold').fill('60');
  await page.keyboard.press('Enter');
  await expect(page.locator('#sharp-summary')).toBeVisible();
  await page.locator('#edge-angle-list .arrow-row').nth(1).click();
  await expect(page.locator('#edge-mean-table')).toBeVisible();
  await expect.poll(async () => (await coverage(page)).length).toBe(1);
  await expect(page.locator('#sharp-summary')).toBeHidden();
  await expect(page.locator('#edge-color')).toBeHidden();
  expect(await page.evaluate((id) => window.lithicanalyst.sharpEdge(id), other)).toBeNull();
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/flake-two-curves.png` });
  expect(await page.evaluate(() => window.lithicanalyst.workingEdges().rows.map((r) => r.curveId))).toEqual([edge]);
  const sharp = parseCsv((await exportFile(page, 'edge-sharp')).text);
  expect([...new Set(sharp.map((r) => r.curve_id))]).toEqual(['C1']);
  expect([...new Set(parseCsv((await exportFile(page, 'edge-angles')).text).map((r) => r.curve_id))]).toEqual(['C1', 'C2']);
  expect(pageErrors).toEqual([]);
});
