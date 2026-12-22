import type { Page } from '@playwright/test';
import { T4, twoAnglePly, type Vec3 } from './fixtures/meshes';
import { addDistances, closeDraftToward, curveClick, expect, exportFile, loadMesh, nextFrames, openApp, openSection, parseCsv, state, test, toScreen } from './helpers';

const ON = (r: number, deg: number, z: number): Vec3 => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180), z];
/** Just inside the edge, seen from above: the point snaps onto it. */
const rimPoint = (deg: number): Vec3 => ON(0.97 * T4.radius, deg, 0.03 * 3 * T4.upper);
const rim = (deg: number): Vec3 => ON(T4.radius, deg, 0);
const PCTS = [10, 20, 40];
const lines = (page: Page) => page.locator('#edge-chart .edge-chart-line');
const colours = (page: Page) => page.evaluate(() => window.lithicanalyst.edgeColors()?.key ?? '');

/** The two-angle bicone as a flake: its edge (about 24° on one half, 65° on the other), and a working edge on each half. */
async function twoHalves(page: Page): Promise<string> {
  await openApp(page, 'flake');
  await loadMesh(page, twoAnglePly());
  await addDistances(page, 'edge', PCTS);
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  for (const d of [0, 90, 180, 270]) await curveClick(page, await toScreen(page, rimPoint(d)));
  await closeDraftToward(page, [0, 0, 3 * T4.upper]);
  await expect.poll(async () => (await state(page)).curves[0]?.closed ?? false).toBe(true);
  await page.keyboard.press('v');
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  const edge = (await state(page)).curves[0].id;
  await expect.poll(() => page.evaluate((id) => window.lithicanalyst.edgeAngles(id)?.stations.length ?? 0, edge)).toBeGreaterThan(150);
  // E1 and E2, a half each
  await page.keyboard.press('w');
  const clickRim = async (deg: number) => {
    const s = await toScreen(page, rim(deg));
    await page.mouse.move(s.x, s.y);
    await page.mouse.click(s.x, s.y);
  };
  for (const [k, [a, b]] of [[0, 180], [180, 0]].entries()) {
    await clickRim(a);
    await expect.poll(() => page.evaluate(() => window.lithicanalyst.workingEdges().pending)).not.toBeNull();
    await clickRim(b);
    await expect.poll(async () => (await state(page)).workingEdges.length).toBe(k + 1);
  }
  await page.keyboard.press('v');
  return edge;
}

/** The buttons over the chart: one method at a time. */
const showMethod = async (page: Page, method: string) => {
  await page.locator(`#edge-method-${method}`).click();
  await expect(page.locator(`#edge-method-${method}`)).toHaveAttribute('aria-checked', 'true');
};

test('the chart and the colours: by the method of the buttons and the distance of the chips, over the curve or a working edge', async ({ page, pageErrors }) => {
  const edge = await twoHalves(page);
  await page.locator('#app-mode-measure').click();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await openSection(page, 'edge-angle');
  // the three methods as buttons, three points at first; the distances are the chips'; no table of means, no sharp edge
  await expect(page.locator('[id^="edge-method-"]')).toHaveText(['Three points', 'Two lines', 'Surface average']);
  await expect(page.locator('#edge-method-three_points')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#edge-mean-table, [id^="edge-mean-"], [id^="sharp-"], #edge-color, #edge-chart-threshold')).toHaveCount(0);

  // the last distance added at first; a chip shows another, a button another method of the same distance
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toHaveAttribute('data-series', '40');
  await expect.poll(() => colours(page)).toMatch(/\|three_points\|3\|40\|/);
  await page.locator('#sampling-edge-pick-20').click();
  await expect(lines(page)).toHaveCount(1);
  await expect(lines(page)).toHaveAttribute('data-series', '20');
  await expect(page.locator('#sampling-edge-chips .is-on')).toHaveAttribute('data-pct', '20');
  await showMethod(page, 'two_lines');
  await expect(lines(page)).toHaveAttribute('data-series', '20');
  await expect.poll(() => colours(page)).toMatch(/\|two_lines\|3\|20\|/);

  // a working edge: its own stations, one half of the edge each, of quite other angles
  /** The angles its axis runs over (the ticks along the edge stand at the very bottom). */
  const scale = () => page.locator('#edge-chart').evaluate((e) => [...e.querySelectorAll('.edge-chart-tick')].filter((t) => Number(t.getAttribute('y')) < (e as SVGSVGElement).viewBox.baseVal.height - 6).map((t) => t.textContent).join());
  const all = Number(await page.locator('#edge-chart').getAttribute('data-stations'));
  const r = (await page.evaluate((id) => window.lithicanalyst.edgeAngles(id), edge))!;
  const rows = parseCsv((await exportFile(page, 'edge-angles')).text).filter((x) => x.method === 'two_lines' && x.distance_pct === '20' && x.angle_deg !== '');
  const mean = (e: string) => {
    const v = rows.filter((x) => x.working_edge === e).map((x) => Number(x.angle_deg));
    return v.reduce((a, b) => a + b, 0) / v.length;
  };
  expect(Math.abs(mean('E1') - mean('E2'))).toBeGreaterThan(20);
  expect(r.pcts).toEqual(PCTS);
  await page.locator('#edge-view-E1').click();
  await expect.poll(async () => Number(await page.locator('#edge-chart').getAttribute('data-stations'))).toBeLessThan(0.6 * all);
  const one = await scale();
  await page.locator('#edge-view-E2').click();
  await expect.poll(scale).not.toBe(one);
  await page.locator('#edge-view-all').click();
  await expect.poll(async () => Number(await page.locator('#edge-chart').getAttribute('data-stations'))).toBe(all);
  await page.locator('#sec-edge-angle').screenshot({ path: 'test-results/34l/edge-angle-card.png' });
  expect(pageErrors).toEqual([]);
});

test('the surface average: the chart and the colours go with the button; a value on the chart shows its two groups of triangles; every method is exported', async ({ page, pageErrors }) => {
  const edge = await twoHalves(page);
  await page.locator('#app-mode-measure').click();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await openSection(page, 'edge-angle');
  await page.locator('#sampling-edge-pick-40').click();
  const path = () => page.locator('#edge-chart .edge-chart-line[data-series="40"]').getAttribute('d');
  const before = await path();
  await expect.poll(() => colours(page)).toContain('|three_points|');
  await showMethod(page, 'surface_average');
  await expect(lines(page)).toHaveCount(1);
  expect(await path()).not.toBe(before);
  await expect.poll(() => colours(page)).toContain('|surface_average|');

  // the pointer on the chart: at that station the triangles of either side, in two colours; a press fixes them, Esc lets go
  const place = async () => {
    await page.locator('#edge-chart').scrollIntoViewIfNeeded();
    const plot = (await page.locator('#edge-chart').boundingBox())!;
    return { x: plot.x + plot.width * 0.4, y: plot.y + plot.height / 2 };
  };
  let at = await place();
  const hint = () => page.evaluate(() => window.lithicanalyst.measureHint());
  await page.mouse.move(at.x, at.y);
  await expect.poll(async () => (await hint()).key ?? '').toMatch(new RegExp(`^edgesfa:${edge}\\|\\d+\\|40$`));
  const shown = await hint();
  expect(shown.prims.map((p) => [p.kind, p.part, p.role])).toEqual([['faces', 'side-one', 'upper'], ['faces', 'side-other', 'lower'], ['dots', 'edge-point', 'current']]);
  expect(shown.drawn!.faces).toBe(2);
  await nextFrames(page, 3);
  await page.screenshot({ path: 'test-results/34g/surface-average-hint.png' });
  await page.locator('#sec-edge-angle').screenshot({ path: 'test-results/34g/surface-average-card.png' });
  // (the picture of the whole card moves the chart)
  at = await place();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await hint()).pinned).toBe(shown.key);
  expect((await hint()).key).toBe(shown.key);
  // another method has no such drawing: what was fixed goes
  await showMethod(page, 'two_lines');
  await expect.poll(async () => (await hint()).key).toBeNull();
  at = await place();
  await page.mouse.move(at.x, at.y);
  await nextFrames(page, 5);
  expect((await hint()).key).toBeNull();

  // the file has all three methods at all three distances, whichever is shown
  const out = parseCsv((await exportFile(page, 'edge-angles')).text);
  expect(new Set(out.map((r) => `${r.method} ${r.distance_pct}`)).size).toBe(9);
  expect(new Set(out.map((r) => r.method))).toEqual(new Set(['three_points', 'two_lines', 'surface_average']));

  // the button is a preference of the user's: not in the project file
  expect(JSON.stringify(await page.evaluate(() => window.lithicanalyst.projectJson()))).not.toContain('edgeMethod');
  expect(pageErrors).toEqual([]);
});

test('a working edge\'s note; a curve hidden is not coloured, nor are its working edges drawn', async ({ page }) => {
  const edge = await twoHalves(page);
  const e1 = (await state(page)).workingEdges[0].id;
  await openSection(page, 'working-edges');
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), e1);
  await page.locator('#working-edge-note').click();
  await page.keyboard.type('used', { delay: 20 });
  await page.locator('#working-edge-note').blur();
  await expect.poll(async () => (await state(page)).workingEdges[0].note).toBe('used');
  const out = parseCsv(await page.evaluate(() => window.lithicanalyst.exportWorkingEdgesCsvText()));
  expect(Object.keys(out[0]).slice(-2)).toEqual(['edge_curvature_depth', 'note']);
  expect(out.map((x) => x.note)).toEqual(['used', '']);
  await page.locator('#btn-undo').click();
  await expect.poll(async () => (await state(page)).workingEdges[0].note).toBe('');

  // in the measure mode the selected curve is coloured by its angles, with ticks for its working edges; hidden, neither
  await page.locator('#app-mode-measure').click();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.drawn().edgeColored)).toBe(edge);
  expect((await page.evaluate(() => window.lithicanalyst.drawn())).workingEdges).toHaveLength(2);
  await page.evaluate((id) => window.lithicanalyst.setHidden(id, true), edge);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.drawn().edgeColored)).toBeNull();
  expect((await page.evaluate(() => window.lithicanalyst.drawn())).workingEdges).toEqual([]);
  // its working edge alone
  await page.evaluate((id) => window.lithicanalyst.setHidden(id, false), edge);
  await page.evaluate((id) => window.lithicanalyst.setHidden(id, true), e1);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.drawn().workingEdges.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.drawn().edgeColored)).toBe(edge);
});
