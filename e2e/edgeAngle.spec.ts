import type { Page } from '@playwright/test';
import { T4, t4Ply, type Vec3 } from './fixtures/meshes';
import { addDistances, closeDraftToward, curveClick, expect, exportFile, loadMesh, nextFrames, openApp, openSection, parseCsv, setUnit, state, test, toScreen } from './helpers';

const HEADER = 'specimen_id,curve_id,curve_type,station,position,x,y,z,region_left,region_right,distance_pct,distance,method,angle_deg,working_edge';
const ANGLE = (Math.atan(8 / 30) * 180) / Math.PI + (Math.atan(5 / 30) * 180) / Math.PI;

/** Just inside the edge, seen from above: the point snaps onto it. */
const rimPoint = (deg: number): Vec3 => [0.97 * T4.radius * Math.cos((deg * Math.PI) / 180), 0.97 * T4.radius * Math.sin((deg * Math.PI) / 180), 0.03 * T4.upper];
/** S of T4 is 23.1 mm: 2.3, 4.6 and 9.2 mm. */
const PCTS = [10, 20, 40];
const angles = (page: Page, id: string) => page.evaluate((c) => window.lithicanalyst.edgeAngles(c), id);

/** Round the bicone's edge, seen from above, with the curve tool; the type by its key. */
async function drawEdge(page: Page): Promise<string> {
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  for (const d of [0, 90, 180, 270]) await curveClick(page, await toScreen(page, rimPoint(d)));
  await closeDraftToward(page, [0, 0, T4.upper]);
  await expect.poll(async () => (await state(page)).curves[0]?.closed ?? false).toBe(true);
  await page.keyboard.press('v');
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  return (await state(page)).curves[0].id;
}

test.beforeEach(async ({ page }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t4Ply());
  await addDistances(page, 'edge', PCTS);
});

test('the edge of the bicone: results and edge_angles.csv; the curve drawn by its angles; off, they are gone', async ({ page }) => {
  const id = await drawEdge(page);
  // a flake's edge is measured by default, and nothing in the annotate mode asks
  await openSection(page, 'curves');
  await expect(page.locator('#curve-inspector')).toBeVisible();
  await expect(page.locator('#curve-inspector input[type="checkbox"]')).toHaveCount(0);
  await expect(page.locator('#curve-inspector')).not.toContainText(/edge angle/i);
  await expect.poll(async () => (await angles(page, id))?.stations.length ?? 0).toBeGreaterThan(150);
  const r = (await angles(page, id))!;
  expect(r.pcts).toEqual(PCTS);
  r.distances.forEach((d, i) => expect(d! / r.size!).toBeCloseTo(PCTS[i] / 100, 9));
  expect(r.size!).toBeCloseTo(Math.cbrt(Math.PI * 900 * (13 / 3)), 0);
  for (const s of r.stations.filter((_, k) => k % 10 === 0)) for (const a of [...s.three_points, ...s.two_lines, s.surface_average[2]]) expect(Math.abs(a! - ANGLE)).toBeLessThan(2);

  // nearer the edge some stations of so coarse a mesh have no triangle's centre on one side: empty there, never wrong
  for (const s of r.stations) for (const a of s.surface_average) if (a !== null) expect(Math.abs(a - ANGLE)).toBeLessThan(2);

  // the measure mode: the selected curve by its angles, a scale with two numbers, the chart
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors())).not.toBeNull();
  await expect(page.locator('#edge-legend')).toBeVisible();
  await expect(page.locator('#edge-legend .edge-legend-value')).toHaveCount(2);
  await openSection(page, 'edge-angle');
  // the distance shown, one line; its chip chooses another
  await page.locator('#sampling-edge-pick-10').click();
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
  await expect(page.locator('#edge-chart-legend .edge-chart-key')).toHaveText(['10 %']);
  const key = await page.evaluate(() => window.lithicanalyst.edgeColors()?.key);
  // another method: its button
  await page.locator('#edge-method-two_lines').click();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors()?.key)).not.toBe(key);
  // hovering reads every line at the nearest station
  const plot = (await page.locator('#edge-chart').boundingBox())!;
  await page.mouse.move(plot.x + plot.width / 2, plot.y + plot.height / 2);
  await expect(page.locator('.edge-chart-cross')).toHaveAttribute('visibility', 'visible');
  await expect(page.locator('.edge-chart-dot').first()).toHaveAttribute('visibility', 'visible');
  // the position and the angle, within the window
  await expect(page.locator('.tip span')).toHaveCount(2);
  const tip = (await page.locator('.tip').boundingBox())!;
  expect(tip.x + tip.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await page.locator('.tip').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);

  // the export: one row per station, distance and method
  const out = await exportFile(page, 'edge-angles');
  expect(out.name).toBe('t4_edge_angles.csv');
  expect(out.text.trim().split('\n')[0]).toBe(HEADER);
  const rows = parseCsv(out.text);
  expect(rows.length).toBe(r.stations.length * 3 * 3);
  expect(rows[0]).toMatchObject({ curve_id: 'C1', curve_type: 'edge', station: '0', position: '0', distance_pct: '10', method: 'three_points' });
  expect(Number(rows[0].distance)).toBeCloseTo(r.distances[0]!, 3);
  expect(rows.at(-1)).toMatchObject({ distance_pct: '40', method: 'surface_average' });
  expect(Math.abs(Number(rows[0].angle_deg) - ANGLE)).toBeLessThan(2);

  // switched off: no results, nothing exported; the card stays, with the curve's stations blank
  const box = page.locator(`#edge-measure-${id}`), row = page.locator('#edge-angle-list .arrow-row');
  await expect(box).toBeChecked();
  await expect(row).toContainText(/\d+\s*stations/);
  await box.uncheck();
  await expect(row).not.toContainText(/stations|—/);
  await expect.poll(() => angles(page, id)).toBeNull();
  expect((await page.evaluate(() => window.lithicanalyst.exportEdgeAnglesCsvText())).trim()).toBe(HEADER);
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect(page.locator('#sampling-edge')).toBeVisible();
  await expect(page.locator('#edge-results')).toBeHidden();
  await expect(page.locator('#edge-legend')).toBeHidden();
  // and back, one undo step at a time
  await box.check();
  await expect.poll(async () => (await angles(page, id))?.stations.length ?? 0).toBeGreaterThan(150);
  await expect(page.locator('#edge-results')).toBeAttached();
  await expect(page.locator('#edge-chart')).toBeVisible();
  await page.locator('#btn-undo').click();
  await expect(box).not.toBeChecked();
  await page.locator('#btn-undo').click();
  await expect(box).toBeChecked();
  await page.locator('#btn-redo').click();
  await expect(box).not.toBeChecked();
});

test('without a stated unit nothing is measured, and it says so', async ({ page }) => {
  const id = await drawEdge(page);
  await expect.poll(async () => (await angles(page, id))?.stations.length ?? 0).toBeGreaterThan(150);
  await setUnit(page, '');
  await expect.poll(() => angles(page, id)).toBeNull();
  await page.locator('#app-mode-measure').click();
  // once, beside the card's title
  await expect(page.locator('#sec-edge-angle > .panel-head #edge-no-unit')).toHaveText('Unit not stated');
  await expect(page.locator('#sec-edge-angle').getByText('Unit not stated')).toHaveCount(1);
  // stated again: measured again
  await setUnit(page, 'mm');
  await expect(page.locator('#edge-no-unit')).toBeHidden();
  await expect.poll(async () => (await angles(page, id))?.stations.length ?? 0).toBeGreaterThan(150);
});

test('the results and their parameters go into the project file', async ({ page }) => {
  const id = await drawEdge(page);
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.projectJson())).derived.edgeAngles?.curves[0]?.curveId ?? null).toBe(id);
  const file = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(file.sampling.edge).toEqual({ values: PCTS, sweep: { on: false, start: 2, end: 30, step: 2 } });
  expect(file.derived.edgeAngles?.curves[0]).toMatchObject({ pcts: PCTS, empty: null });
  expect(file.derived.edgeAngles?.parameters).toEqual({ SMOOTH_WINDOW_MM: 5, EDGE_ANGLE_STEP_MM: 1, TWO_LINES_LENGTH_MM: 0.5, SURFACE_SLAB_MM: 1, SLAB_MIN_EDGES: 2, LINE_REACH_EDGES: 3, slab_mm: expect.any(Number) });
  // (the bicone's triangles are coarse: a slab of two mean edges)
  expect(file.derived.edgeAngles!.parameters.slab_mm).toBeGreaterThan(1);
});
