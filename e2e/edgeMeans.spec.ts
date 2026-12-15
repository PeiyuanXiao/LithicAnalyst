import type { Page } from '@playwright/test';
import { T4, twoAnglePly, type Vec3 } from './fixtures/meshes';
import { closeDraftToward, curveClick, expect, exportFile, loadMesh, nextFrames, openApp, openSection, parseCsv, state, test, toScreen } from './helpers';

const ON = (r: number, deg: number, z: number): Vec3 => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180), z];
/** Just inside the edge, seen from above: the point snaps onto it. */
const rimPoint = (deg: number): Vec3 => ON(0.97 * T4.radius, deg, 0.03 * 3 * T4.upper);
const rim = (deg: number): Vec3 => ON(T4.radius, deg, 0);
const cell = (page: Page, method: string, d: number) => page.locator(`#edge-mean-${method}-${d}`);
const value = async (page: Page, method: string, d: number) => Number(await cell(page, method, d).textContent());

/** The two-angle bicone as a flake: its edge (about 24° on one half, 65° on the other), and a working edge on each half. */
async function twoHalves(page: Page): Promise<string> {
  await openApp(page, 'flake');
  await loadMesh(page, twoAnglePly());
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
  await expect(page.locator(`#edge-mean-row-${method}`)).toBeVisible();
};

test('the table of means: the method shown by distance, over the curve or a working edge; a click shows a cell; it follows the rule', async ({ page, pageErrors }) => {
  const edge = await twoHalves(page);
  await page.locator('#app-mode-measure').click();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await openSection(page, 'edge-angle');
  await expect(page.locator('#edge-mean-table')).toBeVisible();
  // the three methods as buttons, three points at first; the distances are the table's
  await expect(page.locator('[id^="edge-method-"]')).toHaveText(['Three points', 'Two lines', 'Surface average']);
  await expect(page.locator('#edge-method-three_points')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[id^="edge-series-"]')).toHaveCount(0);
  await expect(page.locator('#edge-mean-table thead th')).toHaveText(['Mean (°)', '2 mm', '5 mm', '10 mm']);
  await expect(page.locator('#edge-mean-table tbody tr')).toHaveCount(1);

  // all of the curve: the plain mean of the stations with a value
  const r = (await page.evaluate((id) => window.lithicanalyst.edgeAngles(id), edge))!;
  for (const [m, i, d] of [['two_lines', 2, 10], ['three_points', 0, 2]] as const) {
    await showMethod(page, m);
    const vals = r.stations.map((s) => s[m][i]).filter((v): v is number => v !== null);
    expect(Math.abs((await value(page, m, d)) - vals.reduce((a, b) => a + b, 0) / vals.length)).toBeLessThan(0.06);
  }
  const whole = await value(page, 'three_points', 2);

  // a working edge: its own stations, as working_edges.csv has them
  const rows = parseCsv(await page.evaluate(() => window.lithicanalyst.exportWorkingEdgesCsvText()));
  await page.locator('#edge-view-E1').click();
  const e1 = await value(page, 'three_points', 2);
  expect(Math.abs(e1 - Number(rows.find((x) => x.working_edge === 'E1')!.edge_angle_3pt_2mm))).toBeLessThan(0.06);
  await page.locator('#edge-view-E2').click();
  const e2 = await value(page, 'three_points', 2);
  expect(Math.abs(e2 - Number(rows.find((x) => x.working_edge === 'E2')!.edge_angle_3pt_2mm))).toBeLessThan(0.06);
  // the two halves differ, and the whole lies between them
  expect(Math.abs(e1 - e2)).toBeGreaterThan(20);
  expect(whole).toBeGreaterThan(Math.min(e1, e2));
  expect(whole).toBeLessThan(Math.max(e1, e2));
  await page.locator('#edge-view-all').click();

  // a click on a cell: the chart and the colours by its method and distance; the cell stays marked
  const lines = page.locator('#edge-chart .edge-chart-line');
  await expect(lines).toHaveCount(3);
  await showMethod(page, 'two_lines');
  await expect(lines).toHaveCount(3);
  await cell(page, 'two_lines', 5).click();
  await expect(lines).toHaveCount(1);
  await expect(lines).toHaveAttribute('data-series', 'd5');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors()?.key ?? '')).toContain('|two_lines|d5|');
  await expect(cell(page, 'two_lines', 5)).toHaveClass(/is-chosen/);
  await expect(page.locator('#edge-mean-table td.is-chosen')).toHaveCount(1);
  // another method: the same distance; the name of its row: all its distances
  await showMethod(page, 'three_points');
  await expect(lines).toHaveCount(1);
  await expect(cell(page, 'three_points', 5)).toHaveClass(/is-chosen/);
  await page.locator('#edge-mean-row-three_points').click();
  await expect(lines).toHaveCount(3);
  await expect(page.locator('#edge-mean-table td.is-chosen')).toHaveCount(3);
  await expect(page.locator('#edge-mean-row-three_points')).toHaveClass(/is-chosen/);

  // the pointer on a cell: its SD and stations, the stations on the model, its mean on the chart
  await cell(page, 'three_points', 10).hover();
  await expect(page.locator('#edge-chart-mean')).toBeAttached();
  await expect(page.locator('.tip')).toContainText('SD');
  await expect(page.locator('.tip')).toContainText('stations');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.measureHint().key)).toBe(`edgemean:${edge}||three_points|2`);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.measureHint().drawn?.dots ?? 0)).toBeGreaterThan(0);
  await page.screenshot({ path: 'test-results/31/means-hover.png' });
  await page.locator('#sec-edge-angle').screenshot({ path: 'test-results/31/means-card.png' });
  await page.mouse.move(0, 0);
  await expect(page.locator('#edge-chart-mean')).toHaveCount(0);

  // the rule of the sharp edge chooses too
  await expect(page.locator('#sharp-method option')).toHaveCount(3);
  await page.locator('#sharp-method').selectOption('two_lines');
  await expect(page.locator('#edge-method-two_lines')).toHaveAttribute('aria-checked', 'true');
  await expect(cell(page, 'two_lines', 2)).toHaveClass(/is-chosen/);
  await expect(page.locator('#edge-mean-table td.is-chosen')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('the surface average: the chart, the means, the colours and a working edge go with the button; a value on the chart shows its two groups of triangles; every method is exported', async ({ page, pageErrors }) => {
  const edge = await twoHalves(page);
  await page.locator('#app-mode-measure').click();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await openSection(page, 'edge-angle');
  const path = () => page.locator('#edge-chart .edge-chart-line[data-series="d10"]').getAttribute('d');
  const colours = () => page.evaluate(() => window.lithicanalyst.edgeColors()?.key ?? '');
  const before = await path();
  await expect.poll(colours).toContain('|three_points|');
  await showMethod(page, 'surface_average');
  await expect(page.locator('#edge-mean-table tbody tr')).toHaveCount(1);
  await expect(page.locator('#edge-mean-table tbody td')).toHaveCount(3);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(3);
  expect(await path()).not.toBe(before);
  await expect.poll(colours).toContain('|surface_average|');

  // a working edge by itself: what working_edges.csv gives for it
  const rows = parseCsv(await page.evaluate(() => window.lithicanalyst.exportWorkingEdgesCsvText()));
  for (const e of ['E1', 'E2']) {
    await page.locator(`#edge-view-${e}`).click();
    for (const d of [2, 5, 10]) expect(Math.abs((await value(page, 'surface_average', d)) - Number(rows.find((x) => x.working_edge === e)![`edge_angle_sfa_${d}mm`]))).toBeLessThan(0.06);
  }
  await page.locator('#edge-view-all').click();

  // the pointer on the chart: at that station the triangles of either side, in two colours; a press fixes them, Esc lets go
  await cell(page, 'surface_average', 10).click();
  await page.locator('#edge-chart').scrollIntoViewIfNeeded();
  const plot = (await page.locator('#edge-chart').boundingBox())!;
  const at = { x: plot.x + plot.width * 0.4, y: plot.y + plot.height / 2 };
  const hint = () => page.evaluate(() => window.lithicanalyst.measureHint());
  await page.mouse.move(at.x, at.y);
  await expect.poll(async () => (await hint()).key ?? '').toMatch(new RegExp(`^edgesfa:${edge}\\|\\d+\\|2$`));
  const shown = await hint();
  expect(shown.prims.map((p) => [p.kind, p.part, p.role])).toEqual([['faces', 'side-one', 'upper'], ['faces', 'side-other', 'lower'], ['dots', 'edge-point', 'current']]);
  expect(shown.drawn!.faces).toBe(2);
  await nextFrames(page, 3);
  await page.screenshot({ path: 'test-results/34g/surface-average-hint.png' });
  await page.locator('#sec-edge-angle').screenshot({ path: 'test-results/34g/edge-angle-card.png' });
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.move(2, 2);
  await expect.poll(async () => (await hint()).pinned).toBe(shown.key);
  expect((await hint()).key).toBe(shown.key);
  // another method has no such drawing: what was fixed goes
  await showMethod(page, 'two_lines');
  await expect.poll(async () => (await hint()).key).toBeNull();
  await page.mouse.move(at.x, at.y);
  await nextFrames(page, 5);
  expect((await hint()).key).toBeNull();

  // the file has all three methods at all three distances, whichever is shown
  const out = parseCsv((await exportFile(page, 'edge-angles')).text);
  // and the means are those of its rows, the surface average's too
  for (const row of rows)
    for (const d of [2, 5, 10]) {
      const values = out.filter((r) => r.working_edge === row.working_edge && r.method === 'surface_average' && Number(r.distance) === d && r.angle_deg !== '').map((r) => Number(r.angle_deg));
      expect(values.length).toBeGreaterThan(0);
      expect(Math.abs(Number(row[`edge_angle_sfa_${d}mm`]) - values.reduce((a, b) => a + b, 0) / values.length)).toBeLessThan(1e-9);
    }
  expect(new Set(out.map((r) => `${r.method} ${r.distance}`)).size).toBe(9);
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
  expect(Object.keys(out[0]).slice(-10)).toEqual(['edge_angle_3pt_2mm', 'edge_angle_3pt_5mm', 'edge_angle_3pt_10mm', 'edge_angle_2ln_2mm', 'edge_angle_2ln_5mm', 'edge_angle_2ln_10mm', 'edge_angle_sfa_2mm', 'edge_angle_sfa_5mm', 'edge_angle_sfa_10mm', 'note']);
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
