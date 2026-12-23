import type { Page } from '@playwright/test';
import { heightAt, T4, toolPly, type Vec3 } from './fixtures/meshes';
import { setType } from './retouchSetup';
import { addDistances, closeDraftToward, curveClick, expect, exportFile, loadMesh, nextFrames, openApp, openSection, parseCsv, state, test, toScreen } from './helpers';

const ON = (r: number, deg: number, z: number): Vec3 => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180), z];
const onTool = (r: number, deg: number): Vec3 => ON(r, deg, heightAt(r));
/** Just inside the edge, seen from above: the point snaps onto it. */
const rimPoint = (deg: number): Vec3 => ON(0.97 * T4.radius, deg, 0.03 * T4.upper);

const angles = (page: Page, id: string) => page.evaluate((c) => window.lithicanalyst.retouchAngles(c), id);
const fromAbove = async (page: Page) => {
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
};

/** A closed curve through these points, seen from above; then its type by its key. */
async function drawLoop(page: Page, points: Vec3[], key: string, inward: Vec3): Promise<string> {
  const n = (await state(page)).curves.length;
  await fromAbove(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  for (const p of points) await curveClick(page, await toScreen(page, p));
  await closeDraftToward(page, inward);
  await expect.poll(async () => (await state(page)).curves[n]?.closed ?? false).toBe(true);
  await page.keyboard.press('v');
  await page.keyboard.press(key);
  return (await state(page)).curves[n].id;
}

const around = (count: number) => Array.from({ length: count }, (_, k) => (360 * k) / count);
const drawRim = (page: Page) => drawLoop(page, around(4).map(rimPoint), '2', [0, 0, T4.upper]);

test('retouch layers: the curves and regions, each layer\'s angles, retouch_angles.csv', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, toolPly());
  const edge = await drawRim(page);
  expect((await state(page)).curves[0].attributes.type).toBe('core_edge');
  // the two borders, of the type that is new; the user's own type is still the last key
  await drawLoop(page, around(8).map((d) => onTool(24, d)), '6', [0, 0, 8]);
  await expect.poll(async () => (await state(page)).curves[1].attributes.type).toBe('retouch');
  await drawLoop(page, around(8).map((d) => onTool(12, d)), '6', [0, 0, 8]);

  // the two tiers, in their layers
  await page.keyboard.press('r');
  await openSection(page, 'regions');
  const click = async (p: Vec3) => {
    const s = await toScreen(page, p);
    await page.mouse.click(s.x, s.y);
  };
  await click(onTool(27, 45));
  await expect.poll(async () => (await state(page)).regions.length).toBe(1);
  await expect(page.locator('#region-inspector .opt-btn')).toHaveText(['1Scar', '2Cortex', '3Joint surface', '4Damage', '5Flaking surface', '6Platform', '7Flaking surface and platform', '8Retouch', '9Custom']);
  await page.keyboard.press('8');
  await expect.poll(async () => (await state(page)).regions[0]).toMatchObject({ type: 'retouch', retouchLayer: 1 });
  await expect(page.locator('#region-layer-1')).toHaveAttribute('aria-checked', 'true');

  await click(onTool(18, 45));
  await expect.poll(async () => (await state(page)).regions.length).toBe(2);
  await page.keyboard.press('8');
  await page.keyboard.press('Shift+Digit2');
  await expect.poll(async () => (await state(page)).regions[1].retouchLayer).toBe(2);
  await expect(page.locator('#region-list .arrow-meta').nth(1)).toContainText('Layer 2');
  // by the control too, and undone
  await page.locator('#region-layer-3').click();
  await expect.poll(async () => (await state(page)).regions[1].retouchLayer).toBe(3);
  await page.locator('#btn-undo').click();
  await expect.poll(async () => (await state(page)).regions[1].retouchLayer).toBe(2);

  // the regions' table, and the area
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.regions()))?.totals.retouch ?? 0).toBeGreaterThan(500);
  const table = parseCsv(await page.evaluate(() => window.lithicanalyst.exportRegionsCsvText()));
  expect(table.map((r) => [r.type, r.retouch_layer])).toEqual([['retouch', '1'], ['retouch', '2']]);

  // a core: the angles of its edge, and none of the layers
  await expect.poll(() => page.evaluate((id) => window.lithicanalyst.edgeAngles(id)?.stations.length ?? 0, edge)).toBeGreaterThan(150);
  expect(await angles(page, edge)).toBeNull();
  // as a flake, what a core had still has its angles; the layers go along a flake's edge alone, so once it is one
  await page.keyboard.press('v');
  await setType(page, 'flake');
  await expect.poll(() => page.evaluate((id) => window.lithicanalyst.edgeAngles(id)?.stations.length ?? 0, edge)).toBeGreaterThan(150);
  expect(await angles(page, edge)).toBeNull();
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
  await expect.poll(async () => (await angles(page, edge))?.stations.filter((s) => s.stretches.length === 2).length ?? 0).toBeGreaterThan(150);
  const r = (await angles(page, edge))!;
  for (const s of r.stations.filter((_, k) => k % 15 === 0)) {
    const one = s.stretches.find((x) => x.layer === 1)!, two = s.stretches.find((x) => x.layer === 2)!;
    expect(Math.abs(one.layer_face! - 45)).toBeLessThan(5);
    expect(Math.abs(two.layer_face! - (Math.atan(2 / 12) * 180) / Math.PI)).toBeLessThan(5);
    expect(Math.abs(two.three_points! - (Math.atan(8 / 18) * 180) / Math.PI)).toBeLessThan(5);
  }

  // what the measure mode shows: one of the distances; no layers, no method of theirs
  const lines = page.locator('#edge-chart .edge-chart-line');
  await addDistances(page, 'edge', [10, 20, 40]);
  await page.locator('#sampling-edge-pick-10').click();
  await expect(lines).toHaveCount(1);
  await expect(page.locator('#edge-chart-legend .edge-chart-key')).toHaveText(['10 %']);
  await expect(page.locator('#edge-method-layer_face')).toBeHidden();
  const key = await page.evaluate(() => window.lithicanalyst.edgeColors()?.key);
  await page.locator('#sampling-edge-pick-40').click();
  await expect(lines).toHaveCount(1);
  await expect(lines).toHaveAttribute('data-series', '40');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors()?.key)).not.toBe(key);

  // the export: a row per station, layer and method
  const out = await exportFile(page, 'retouch-angles');
  expect(out.name).toBe('tool_retouch_angles.csv');
  expect(out.text.trim().split('\n')[0]).toBe('specimen_id,curve_id,station,position,retouch_region,retouch_layer,distance,method,angle_deg,working_edge');
  const rows = parseCsv(out.text);
  expect(new Set(rows.map((x) => x.method))).toEqual(new Set(['three_points', 'two_lines', 'layer_face']));
  expect(new Set(rows.map((x) => x.retouch_layer))).toEqual(new Set(['1', '2']));
  expect(new Set(rows.map((x) => x.retouch_region))).toEqual(new Set(['R1', 'R2']));
  expect(rows.length).toBe(r.stations.reduce((n, s) => n + s.stretches.length, 0) * 3);

  // the project file holds them
  const file = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(file.derived.retouchAngles?.curves[0].curveId).toBe(edge);

  // the layers are the retouch mode's, and that mode a flake's: all the lines, a layer; the method of the layers' own faces
  await page.locator('#app-mode-retouch').click();
  await openSection(page, 'retouch-angles');
  const layers = page.locator('#retouch-chart .edge-chart-line');
  await expect(layers).toHaveCount(2);
  await expect(page.locator('#retouch-chart-legend .edge-chart-key')).toHaveText(['Layer 1', 'Layer 2']);
  const layerKey = await page.evaluate(() => window.lithicanalyst.edgeColors()?.key);
  await page.locator('#retouch-series-L2').click();
  await expect(layers).toHaveCount(1);
  await expect(layers).toHaveAttribute('data-series', 'L2');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors()?.key)).not.toBe(layerKey);
  await page.locator('#retouch-method-layer_face').click();
  await page.locator('#retouch-series-all').click();
  await expect(layers).toHaveCount(2);
  await expect(page.locator('#retouch-chart-legend .edge-chart-key')).toHaveText(['Layer 1', 'Layer 2']);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors())).not.toBeNull();

  // no retouch: nothing to choose, nothing to export
  await page.locator('#app-mode-annotate').click();
  for (const id of (await state(page)).regions.map((x) => x.id)) {
    await page.evaluate((x) => window.lithicanalyst.selectForTest(x), id);
    await page.keyboard.press('Delete');
  }
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), edge);
  await page.locator('#app-mode-measure').click();
  await expect.poll(() => angles(page, edge)).toBeNull();
  await expect(page.locator('#edge-method-layer_face')).toBeHidden();
  await expect(lines).toHaveCount(1);
});

test('an open retouch curve that stops just short of the edge still cuts off its part', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, toolPly());
  await drawRim(page);
  await fromAbove(page);
  await page.keyboard.press('p');
  for (const d of [-40, 0, 40]) await curveClick(page, await toScreen(page, onTool(d === 0 ? 24 : 28.6, d)), { shift: true });
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).curves.length).toBe(2);
  await page.keyboard.press('v');
  await page.keyboard.press('6');
  await page.keyboard.press('r');
  const s = await toScreen(page, onTool(28.5, 0));
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.regions()))?.results[0]?.area ?? null).not.toBeNull();
  const area = (await page.evaluate(() => window.lithicanalyst.regions()))!.results[0].area!;
  expect(area).toBeLessThan(600);
});
