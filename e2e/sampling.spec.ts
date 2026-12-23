import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { bladeEdge, bladePly, lensEdge, lensPly, openToolPly, T4, t1Ply, t4Ply, type MeshFile, type Vec3 } from './fixtures/meshes';
import { annotate } from './flakeSetup';
import { addDistances, displayPanel, expect, exportAvailable, exportFile, fileMenu, folderPaths, folderText, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, state, test } from './helpers';

/** Where the angles are taken, as a percentage of the specimen's size S: none to begin with; one set for the edge angles and EPA, one for the bulb angle; a sweep for the export. */

const SHOTS = 'test-results/34j';
const T4_RIM = Array.from({ length: 96 }, (_, i): Vec3 => [T4.radius * Math.cos((2 * Math.PI * i) / 96), T4.radius * Math.sin((2 * Math.PI * i) / 96), 0]);

/** A project of a model with its edge, measured. */
const projectOf = (ply: MeshFile, rim: Vec3[], type: 'core' | 'flake' = 'flake', sampling?: unknown, annotator = ''): Buffer =>
  Buffer.from(
    JSON.stringify({
      format: 'lithicanalyst-project',
      formatVersion: 2,
      specimen: { id: ply.name.replace(/\.ply$/, ''), annotator, unit: 'mm', notes: '', frame: null, type },
      mesh: { fileName: ply.name, sha256: createHash('sha256').update(ply.buffer).digest('hex') },
      annotations: { scars: [], curves: [{ id: 'rim', label: 'C1', anchors: rim, points: rim, anchorIndex: rim.map((_, i) => i), closed: true, attributes: { type: type === 'core' ? 'core_edge' : 'edge', note: '' } }] },
      ...(sampling ? { sampling } : {}),
    }),
  );

async function openEdge(page: Page, ply = t4Ply(), rim = T4_RIM): Promise<void> {
  await openApp(page, 'flake');
  await loadMesh(page, ply);
  const chooser = page.waitForEvent('filechooser');
  await fileMenu(page, '#btn-open-project');
  await (await chooser).setFiles({ name: 'p.lithicanalyst.json', mimeType: 'application/json', buffer: projectOf(ply, rim) });
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
}

const coverage = (page: Page) => page.evaluate(() => window.lithicanalyst.coverage());
const sampling = async (page: Page) => (await state(page)).sampling;
const angles = (page: Page) => page.evaluate(() => window.lithicanalyst.edgeAngles('rim'));
const input = (page: Page, kind = 'edge') => page.locator(`#sampling-${kind}-input`);
const chips = (page: Page, kind = 'edge') => page.locator(`#sampling-${kind}-chips .sampling-chip`);
/** The distances of the chips, as they come. */
const pcts = (page: Page, kind = 'edge') => chips(page, kind).evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.pct).join());
const add = async (page: Page, kind: string, value: string): Promise<void> => {
  await input(page, kind).fill(value);
  await input(page, kind).press('Enter');
};

test('nothing to begin with; typing shows where it would be taken, Enter takes it; chips choose and delete; four at most; undone step by step', async ({ page, pageErrors }) => {
  await openEdge(page);
  // the box and the specimen's size, and no results
  await expect(input(page)).toBeVisible();
  await expect(page.locator('#sampling-edge-size')).toHaveText('S 23.0 mm');
  // the folder at the right end of the title row, and what it says
  await expect(page.locator('#sampling-edge .sampling-head > :last-child')).toHaveId('sampling-edge-shared');
  await page.locator('#sampling-edge-shared').hover();
  await expect(page.locator('.tip')).toHaveText('Shared in the folder');
  await expect(chips(page)).toHaveCount(0);
  await expect(page.locator('#edge-results')).toBeHidden();
  await expect(page.locator('#edge-chart')).toBeHidden();
  expect((await angles(page))?.pcts ?? []).toEqual([]);
  await expect(page.locator('#edge-chart-empty')).toBeHidden();
  expect((await page.evaluate(() => window.lithicanalyst.exportEdgeAnglesCsvText())).trim().split('\n')).toHaveLength(1);
  expect(await coverage(page)).toEqual([]);

  // typed: its length, its coverage in dashes, no angle
  await input(page).fill('20');
  await expect(page.locator('#sampling-edge-length')).toHaveText(/^20 % = 4\.6\d mm$/);
  await expect.poll(() => coverage(page)).toMatchObject([{ role: 'typed', pct: 20 }]);
  // (the sections are cut again, as far as it needs)
  await expect.poll(async () => (await coverage(page))[0].lines).toBeGreaterThan(0);
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/typed.png` });
  expect((await angles(page))?.pcts ?? []).toEqual([]);
  await expect(page.locator('#edge-results')).toBeHidden();
  expect((await sampling(page)).edge.values).toEqual([]);
  // let go: nothing left of it
  await input(page).press('Escape');
  await expect(input(page)).toHaveValue('');
  await expect.poll(() => coverage(page)).toEqual([]);

  // Enter: the angles and their chart
  await add(page, 'edge', '20');
  await expect(input(page)).toHaveValue('');
  await expect.poll(() => pcts(page)).toBe('20');
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([20]);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveAttribute('data-series', '20');
  // the first one shows the station's section among the profiles
  await expect(page.locator('#edge-section-page')).toBeVisible();
  await expect(page.locator('#edge-section-station')).toContainText('C1');

  // another: it is the one shown, the first pale beside it; a chip changes over
  await add(page, 'edge', '10');
  await expect.poll(() => pcts(page)).toBe('10,20');
  await expect(page.locator('#sampling-edge-chips .is-on')).toHaveAttribute('data-pct', '10');
  await expect.poll(async () => (await coverage(page)).map((c) => [c.role, c.pct])).toEqual([['other', 20], ['selected', 10]]);
  expect((await coverage(page)).find((c) => c.role === 'selected')!.strips).toBeGreaterThan(0);
  await page.locator('#sampling-edge-pick-20').click();
  await expect.poll(async () => (await coverage(page)).find((c) => c.role === 'selected')?.pct).toBe(20);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveAttribute('data-series', '20');
  await expect(page.locator('#edge-section .edge-section-dot.is-selected')).not.toHaveCount(0);
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/two-distances.png` });
  // the station by the slider, and by a click on the chart: the same one everywhere
  await page.locator('#edge-section-slider').fill('40');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeStation())).toMatchObject({ curveId: 'rim', station: 40 });
  await page.locator('#edge-chart').scrollIntoViewIfNeeded();
  const plot = (await page.locator('#edge-chart').boundingBox())!;
  await page.mouse.click(plot.x + plot.width * 0.7, plot.y + plot.height / 2);
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.edgeStation()))?.station).toBeGreaterThan(80);
  await expect(page.locator('#edge-section-station')).toContainText(`Station ${(await page.evaluate(() => window.lithicanalyst.edgeStation()))!.station + 1} /`);

  // the display menu's switch
  await displayPanel(page);
  await expect(page.locator('#coverage-show')).toBeChecked();
  await page.locator('#coverage-show').uncheck();
  await expect.poll(() => coverage(page)).toEqual([]);
  await page.locator('#coverage-show').check();
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await coverage(page)).length).toBe(2);
  // another mode has none of it
  await page.locator('#app-mode-annotate').click();
  await expect.poll(() => coverage(page)).toEqual([]);
  await page.locator('#app-mode-measure').click();
  await expect.poll(async () => (await coverage(page)).length).toBe(2);

  // four: no box for a fifth; one deleted: back
  await add(page, 'edge', '30');
  await add(page, 'edge', '40');
  await expect(chips(page)).toHaveCount(4);
  await expect(input(page)).toBeHidden();
  await page.locator('#sampling-edge-pick-30').click();
  await page.locator('#sampling-edge-del-30').click();
  await expect.poll(() => pcts(page)).toBe('10,20,40');
  await expect(input(page)).toBeVisible();
  // undone and redone
  await page.locator('#btn-undo').click();
  await expect(chips(page)).toHaveCount(4);
  await page.locator('#btn-redo').click();
  await expect(chips(page)).toHaveCount(3);
  // none left: as at first
  for (const v of [10, 20, 40]) await page.locator(`#sampling-edge-del-${v}`).click();
  await expect(page.locator('#edge-results')).toBeHidden();
  await expect.poll(() => coverage(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a distance added while the sections for a nearer one are being cut gets its angles all the same', async ({ page, pageErrors }) => {
  // (triangles small enough that a section ends about where it was asked to)
  await openEdge(page, lensPly(1, 'lens.ply'), lensEdge(1));
  await addDistances(page, 'edge', [10]);
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([10]);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.idle())).toBe(true);
  // 40 % comes just as the sections for 20 % begin to be cut, and the computation it asks for only after that one is over
  await page.evaluate(() => {
    const later = window.setTimeout.bind(window) as (f: () => void, ms?: number) => number;
    let first = true;
    const held = (f: () => void, ms?: number): number => {
      if (ms !== 40) return later(f, ms);
      if (!first) return later(f, 1000);
      return later(() => {
        first = false;
        f();
        window.lithicanalyst.addSampling('edge', 40);
      }, ms);
    };
    (window as unknown as { setTimeout: typeof held }).setTimeout = held;
    window.lithicanalyst.addSampling('edge', 20);
  });
  await expect.poll(async () => (await sampling(page)).edge.values).toEqual([10, 20, 40]);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.idle())).toBe(true);
  const r = (await angles(page))!;
  expect(r.pcts).toEqual([10, 20, 40]);
  for (const method of ['three_points', 'two_lines'] as const)
    expect(r.pcts.map((_, i) => r.stations.filter((s) => s[method][i] === null).length), method).toEqual([0, 0, 0]);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
  expect(pageErrors).toEqual([]);
});

test('what cannot be is refused; too near for the mesh or past the surface is a warning, and still added', async ({ page }) => {
  await openEdge(page);
  for (const bad of ['0', '101', '-5', 'x']) {
    await add(page, 'edge', bad);
    await expect(input(page)).toHaveClass(/is-invalid/);
    expect((await sampling(page)).edge.values).toEqual([]);
    await input(page).press('Escape');
  }
  // two decimals
  await add(page, 'edge', '0.456');
  expect((await sampling(page)).edge.values).toEqual([0.46]);
  const info = page.locator('#sampling-edge-info');
  await expect(info).toContainText('mesh too coarse');
  await expect(chips(page).first()).toHaveClass(/has-warning/);
  await page.locator('#sampling-edge-pick-0\\.46').hover();
  await expect(page.locator('.tip')).toContainText('mesh too coarse');
  // the bicone's faces are some 30 mm across, and it is 23 mm in size
  await input(page).fill('100');
  await expect(info).not.toContainText('beyond the surface');
  await input(page).press('Escape');
  expect((await sampling(page)).edge.values).toEqual([0.46]);
});

test('past the surface: how many stations; an open mesh has no size, no angle, and the chart\'s place says why', async ({ page }) => {
  // a long thin blade, 22 in size: round it the two ways meet before that from its middle, not near its ends
  await openEdge(page, bladePly(), bladeEdge());
  await input(page).fill('100');
  await expect(page.locator('#sampling-edge-info')).toContainText(/\d+ stations beyond the surface/);
  await expect(page.locator('#sampling-edge-length')).toBeVisible();
  await input(page).press('Enter');
  await expect(chips(page)).toHaveClass([/has-warning/]);
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([100]);
  const r = (await angles(page))!;
  const { stationsBeyond } = await page.evaluate(() => window.lithicanalyst.samplingInfo('edge', 100));
  expect(r.stations.filter((s) => s.three_points[0] === null).length).toBe(stationsBeyond);
  // some have one: the chart is there, and no reason
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
  await expect(page.locator('#edge-chart-empty')).toBeHidden();

  await openEdge(page, openToolPly(), T4_RIM);
  await add(page, 'edge', '10');
  await expect(page.locator('#sampling-edge-size')).toHaveText('S —');
  await expect(page.locator('#sampling-edge-info')).toContainText('Mesh not closed: no S');
  await expect.poll(async () => (await angles(page))?.empty).toBe('not_closed');
  expect((await angles(page))!.stations.every((s) => s.three_points[0] === null && s.surface_average[0] === null)).toBe(true);
  // no angle by the method and distance shown: a line in place of the chart
  await expect(page.locator('#edge-chart-empty')).toHaveText('—Mesh not closed: no S');
  await expect(page.locator('#edge-chart')).toBeHidden();
  await page.screenshot({ path: `${SHOTS}/no-angle.png` });
});

test('a sweep: how many values, none over fifty; in the export alone, among the values added, with the rows counted beforehand', async ({ page, pageErrors }) => {
  await openEdge(page);
  await addDistances(page, 'edge', [10, 20]);
  await expect(page.locator('#sampling-edge-sweep')).not.toBeChecked();
  await expect(page.locator('#sampling-edge-sweep-start')).toBeHidden();
  await page.locator('#sampling-edge-sweep').check();
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('15 values');
  await expect.poll(async () => (await coverage(page)).some((c) => c.role === 'sweep')).toBe(true);
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/sweep.png` });
  // the chart is of the values added, not of the sweep
  await expect(page.locator('#edge-chart-legend .edge-chart-key')).toHaveText(['20 %']);
  await expect(chips(page)).toHaveCount(2);
  const field = async (k: string, v: string) => {
    await page.locator(`#sampling-edge-sweep-${k}`).fill(v);
    await page.locator(`#sampling-edge-sweep-${k}`).press('Enter');
  };
  // too many: red, and none of them in the export
  await field('step', '0.5');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('57 values');
  await expect(page.locator('#sampling-edge .sampling-sweep-range')).toHaveClass(/is-over/);
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-edge-angles')).toBeVisible();
  await expect(page.locator('#export-rows-edge-angles')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // ends before it starts: none
  await field('step', '5');
  await field('start', '40');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('0 values');
  await field('start', '10');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('5 values');
  await expect(page.locator('#sampling-edge .sampling-sweep-range')).not.toHaveClass(/is-over/);

  // the dialog says how many rows: of the values added and the sweep's, 10 and 20 of both
  const { stations } = (await angles(page))!;
  const expected = stations.length * 5 * 3;
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-rows-edge-angles')).toHaveText(`${expected.toLocaleString('en-US')} rows`);
  await expect(page.locator('label[for="export-file-edge-angles"]')).toContainText('Edge angles CSV');
  // (EPA goes by the same distances: two methods at each, empty without an axis)
  await expect(page.locator('#export-rows-flake-angles')).toHaveText('10 rows');
  // no file of the sweep's own, of means or of sharp edges
  for (const key of ['edge-angle-sweep', 'flake-angle-sweep', 'edge-angle-means', 'edge-sharp']) await expect(page.locator(`.export-list input[data-key="${key}"]`)).toHaveCount(0);
  await page.locator('.modal').screenshot({ path: `${SHOTS}/export-dialog.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  const out = await exportFile(page, 'edge-angles');
  expect(out.name).toBe('t4_edge_angles.csv');
  expect(out.text.split('\n')[0]).toBe('specimen_id,curve_id,curve_type,station,position,x,y,z,region_left,region_right,distance_pct,distance,method,angle_deg,working_edge');
  const rows = parseCsv(out.text);
  expect(rows).toHaveLength(expected);
  // at each station from the least to the greatest, each value once
  const at = (k: number, method: string) => rows.filter((r) => r.station === String(k) && r.method === method).map((r) => r.distance_pct);
  for (const k of [0, 7, stations.length - 1]) for (const method of ['three_points', 'two_lines', 'surface_average']) expect(at(k, method)).toEqual(['10', '15', '20', '25', '30']);
  // at the distances added: the angles on the screen
  const r = (await angles(page))!;
  for (const row of rows.filter((x) => x.method === 'three_points' && ['10', '20'].includes(x.distance_pct))) expect(Number(row.angle_deg)).toBeCloseTo(stations[Number(row.station)].three_points[r.pcts.indexOf(Number(row.distance_pct))]!, 5);
  // nothing of it in the project file but its settings
  const file = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(file.sampling.edge.sweep).toEqual({ on: true, start: 10, end: 30, step: 5 });
  expect(file.derived.edgeAngles!.curves[0].pcts).toEqual([10, 20]);

  // the sweep by itself: no value added, no result on the screen, and the file has its rows
  for (const v of [10, 20]) await page.locator(`#sampling-edge-del-${v}`).click();
  await expect(page.locator('#edge-results')).toBeHidden();
  const alone = parseCsv((await exportFile(page, 'edge-angles')).text);
  expect(alone).toHaveLength(expected);
  expect([...new Set(alone.map((x) => x.distance_pct))]).toEqual(['10', '15', '20', '25', '30']);
  // switched off: nothing to export
  await page.locator('#sampling-edge-sweep').uncheck();
  expect(await exportAvailable(page, 'edge-angles')).toBe(false);
  expect(pageErrors).toEqual([]);
});

test('a flake\'s EPA goes by the edge\'s distances: added in that card, picked in either; the bulb angle by its own; one switch of the method for both; flake_angles.csv with its sweep', async ({ page, pageErrors }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t1Ply());
  await annotate(page);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'flake');
  // the bulb angle has its box here; EPA has none, and the line that says so goes to the edge's
  await expect(page.locator('#sampling-epa, #sampling-epa-input')).toHaveCount(0);
  await expect(input(page, 'bulb')).toBeVisible();
  await expect(page.locator('#sampling-bulb .sampling-head > :last-child')).toHaveId('sampling-bulb-shared');
  await expect(page.locator('#flake-epa-table')).toHaveCount(0);
  await expect(page.locator('#flake-bulb-table')).toHaveCount(0);
  const unset = page.locator('#flake-epa-unset');
  await expect(unset).toHaveText('EPA—No sampling distance set');
  // S once, in the group's title row
  await expect(page.locator('#flake-group-angles .sampling-size')).toHaveCount(1);
  await expect(page.locator('#flake-group-angles .measure-angles-head #flake-angles-size')).toHaveText('S 20.8 mm');
  const card = page.locator('#sec-edge-angle');
  if (await card.evaluate((e) => (e as HTMLDetailsElement).open)) await card.locator('summary').click();
  await expect(card).not.toHaveAttribute('open', '');
  // (with the animation of its opening: while that begins, nothing in the card takes the focus)
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await unset.click();
  await expect(card).toHaveAttribute('open', '');
  await expect(input(page)).toBeFocused();
  await expect(card).not.toHaveClass(/is-folding/);
  await expect(input(page)).toBeInViewport();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('#sampling-edge-title')).toHaveText('Sampling distance · edge, EPA');

  // typed: on the profile's section at once
  await page.keyboard.type('10');
  await expect(page.locator('#sampling-edge-length')).toHaveText(/^10 % = 2\.0\d mm$/);
  await expect(page.locator('[data-mark="epa"][data-role="typed"][data-pct="10"]')).toBeAttached();
  await expect(page.locator('#flake-epa-table')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('#flake-epa-three_points-10')).toHaveText('69.5');
  await expect(unset).toHaveCount(0);
  await expect(page.locator('#flake-bulb-table')).toHaveCount(0);
  await expect(chips(page, 'bulb')).toHaveCount(0);
  await add(page, 'bulb', '5');
  await expect(page.locator('#flake-bulb-table thead th')).toHaveText(['Bulb angle', '5 %']);
  await expect.poll(() => pcts(page)).toBe('10');
  expect((await sampling(page)).edge.values).toEqual([10]);
  expect((await sampling(page)).bulb.values).toEqual([5]);

  // a column of EPA's table is a chip of the edge's card, and the other way round
  await add(page, 'edge', '15');
  await expect(page.locator('#flake-epa-table thead th')).toHaveText(['EPA', '10 %', '15 %']);
  await expect(page.locator('#flake-epa-three_points-15')).toHaveClass(/is-chosen/);
  await page.locator('#flake-epa-three_points-10').click();
  await expect(page.locator('#sampling-edge-chips .is-on')).toHaveAttribute('data-pct', '10');
  await expect(page.locator('#flake-epa-three_points-10')).toHaveClass(/is-chosen/);
  await page.locator('#sampling-edge-pick-15').click();
  await expect(page.locator('#flake-epa-three_points-15')).toHaveClass(/is-chosen/);

  // one switch of the method, over the two tables: a row of each
  await expect(page.locator('#flake-group-angles [role="radiogroup"]')).toHaveCount(1);
  for (const k of ['epa', 'bulb']) await expect(page.locator(`#flake-${k}-table tbody th`)).toHaveText(['Three points']);
  await page.locator('#epa-method-two_lines').click();
  for (const k of ['epa', 'bulb']) await expect(page.locator(`#flake-${k}-table tbody th`)).toHaveText(['Two lines']);
  await expect(page.locator('#flake-epa-two_lines-15')).toBeVisible();
  await expect(page.locator('#flake-bulb-two_lines-5')).toBeVisible();
  await expect(page.locator('#flake-bulb-three_points-5')).toHaveCount(0);
  await page.locator('#flake-group-angles').scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/flake.png` });
  await page.locator('#epa-method-three_points').click();
  await page.locator('#sampling-edge-del-15').click();

  const HEAD = 'specimen_id,angle,method,distance_pct,distance,angle_deg';
  const out = await exportFile(page, 'flake-angles');
  expect(out.name).toBe('t1_flake_angles.csv');
  expect(out.text.split('\n')[0]).toBe(HEAD);
  const rows = parseCsv(out.text);
  expect(rows.map((r) => `${r.angle} ${r.method} ${r.distance_pct}`)).toEqual(['epa three_points 10', 'epa two_lines 10', 'bulb three_points 5', 'bulb two_lines 5']);
  const S = Math.cbrt(9000);
  expect(Math.abs(Number(rows[0].distance) - 0.1 * S)).toBeLessThan(0.01);
  // the edge's sweep is EPA's: its rows among those of the value added, from the least
  await page.locator('#sampling-edge-sweep').check();
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('15 values');
  await page.locator('#btn-export').click();
  await expect(page.locator('label[for="export-file-flake-angles"]')).toContainText('EPA and bulb angle CSV');
  // (2 to 30 by 2: 10 is one of them)
  await expect(page.locator('#export-rows-flake-angles')).toHaveText('32 rows');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  const swept = parseCsv((await exportFile(page, 'flake-angles')).text);
  expect(swept).toHaveLength(15 * 2 + 2);
  expect(swept.filter((r) => r.angle === 'epa' && r.method === 'two_lines').map((r) => Number(r.distance_pct))).toEqual(Array.from({ length: 15 }, (_, i) => 2 * (i + 1)));
  const key = (r: Record<string, string>) => JSON.stringify(r);
  expect(rows.every((r) => swept.some((x) => key(x) === key(r)))).toBe(true);
  // the EPA and bulb columns are not in flakes.csv
  expect((await exportFile(page, 'flakes')).text.split('\n')[0]).not.toMatch(/epa|bulb/);
  expect(pageErrors).toEqual([]);
});

test('a folder shares the distances: in its own file, for every model; one shape at two sizes gives the same angles; the summary with its sweep; what other versions left there is let be', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  const a = lensPly(1, 'a-small.ply'), b = lensPly(10, 'b-large.ply');
  const SHARP = 'LithicAnalyst/sharp-edge.json', sharp = JSON.stringify({ method: 'three_points', distance_pct: 10, threshold: 45 });
  await mockFolder(page, 'dig', {
    [a.name]: a.buffer,
    [b.name]: b.buffer,
    [`LithicAnalyst/projects/${a.name}.lithicanalyst.json`]: projectOf(a, lensEdge(1)),
    // (settings that were once distances of their own, and a file of a rule there no longer is)
    'LithicAnalyst/sampling.json': Buffer.from(JSON.stringify({ epa: { values: [33] } })),
    [SHARP]: Buffer.from(sharp),
    // (its own distance gives way to the folder's)
    [`LithicAnalyst/projects/${b.name}.lithicanalyst.json`]: projectOf(b, lensEdge(10), 'flake', { edge: { values: [50] } }),
    // (another annotator's of the same model: rows of its own, counted too)
    'others/b.Bo.lithicanalyst.json': projectOf(b, lensEdge(10), 'flake', undefined, 'Bo'),
  });
  await openApp(page, 'flake');
  await openMockFolder(page);
  const meshName = () => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
  await expect.poll(meshName).toBe(a.name);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
  expect((await sampling(page)).edge.values).toEqual([]);
  await expect(page.locator('#sampling-edge-shared')).toBeVisible();
  await add(page, 'edge', '10');
  await add(page, 'edge', '20');
  const FILE = 'LithicAnalyst/sampling.json';
  await expect.poll(async () => JSON.parse((await folderText(page, FILE)) ?? '{}').edge?.values).toEqual([10, 20]);
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([10, 20]);
  const small = (await angles(page))!;

  await page.locator('#workspace-next').click();
  await expect.poll(meshName).toBe(b.name);
  await expect.poll(async () => (await sampling(page)).edge.values).toEqual([10, 20]);
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([10, 20]);
  const large = (await angles(page))!;
  expect(large.size! / small.size!).toBeCloseTo(10, 3);
  expect(large.distances[0]! / small.distances[0]!).toBeCloseTo(10, 3);
  // a change here is the folder's
  await page.locator('#sampling-edge-sweep').check();
  await page.locator('#sampling-edge-sweep-end').fill('10');
  await page.locator('#sampling-edge-sweep-end').press('Enter');
  await expect.poll(async () => JSON.parse((await folderText(page, FILE)) ?? '{}').edge?.sweep).toEqual({ on: true, start: 2, end: 10, step: 2 });

  await page.locator('#btn-export').click();
  await page.locator('#export-scope-folder').click();
  const files = page.locator('#export-folder-files');
  await expect(files).toContainText('Edge angles CSV');
  await expect(files).toContainText('EPA and bulb angle CSV');
  // no distance is chosen here: the only boxes are for the points for geometric morphometrics
  expect(await files.locator('input').evaluateAll((l) => l.map((e) => [e.id, (e as HTMLInputElement).checked]))).toEqual([['export-folder-gm', true], ['export-folder-gm-other', false]]);
  const counted = page.locator('#export-rows-folder-edge-angles');
  await expect(counted).toHaveText(/^[\d,]+ rows$/);
  const said = Number((await counted.textContent())!.replace(/\D/g, ''));
  await page.locator('.modal').screenshot({ path: `${SHOTS}/export-folder.png` });
  await page.locator('.modal [data-choice="export"]').click();
  const find = async (name: string) => (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith(`/${name}`)).at(-1) ?? null;
  await expect.poll(() => find('manifest.json'), { timeout: 90_000 }).not.toBeNull();
  const table = async (name: string) => parseCsv((await folderText(page, (await find(name))!))!);
  const rows = await table('edge_angles.csv');
  const mean = (id: string, method: string, pct: string) => {
    const v = rows.filter((r) => r.specimen_id === id && r.method === method && r.distance_pct === pct && r.angle_deg !== '').map((r) => Number(r.angle_deg));
    return v.reduce((x, y) => x + y, 0) / v.length;
  };
  // the two sizes: the angle goes with the percentage, not with the millimetres (the surface average needs a finer mesh at this size: tests/sampling.test.ts)
  for (const method of ['three_points', 'two_lines'])
    for (const pct of ['10', '20']) expect(Math.abs(mean('a-small', method, pct) - mean('b-large', method, pct)), `${method} ${pct}`).toBeLessThan(1);
  expect(Math.abs(mean('a-small', 'three_points', '10') - mean('a-small', 'three_points', '20'))).toBeGreaterThan(10);
  // the values added and the sweep's, 10 once: 2, 4, 6, 8, 10 and 20
  for (const id of ['a-small', 'b-large']) expect([...new Set(rows.filter((r) => r.specimen_id === id).map((r) => r.distance_pct))]).toEqual(['2', '4', '6', '8', '10', '20']);
  expect(new Set(rows.map((r) => `${r.specimen_id} ${r.annotator} ${r.station} ${r.method} ${r.distance_pct}`)).size).toBe(rows.length);
  expect(rows.filter((r) => r.annotator === 'Bo').length).toBe(rows.filter((r) => r.specimen_id === 'b-large').length / 2);
  expect(Math.abs(rows.length - said) / said).toBeLessThan(0.02);
  const names = (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/')).map((p) => p.split('/').at(-1)!);
  expect(names.filter((n) => /sweep|means|sharp|sections|segments/.test(n))).toEqual([]);
  const sizes = Object.fromEntries((await table('measurements.csv')).map((r) => [r.specimen_id, Number(r.size_s)]));
  expect(sizes['b-large'] / sizes['a-small']).toBeCloseTo(10, 3);
  const manifest = JSON.parse((await folderText(page, (await find('manifest.json'))!))!);
  expect(manifest.specimens.map((s: { size_s: number }) => s.size_s)).toEqual([sizes['a-small'], sizes['b-large'], sizes['b-large']].map((v) => expect.closeTo(v, 3)));
  for (const s of manifest.specimens as Array<{ surface_slab_mm: number }>) expect(s.surface_slab_mm).toBeGreaterThanOrEqual(1);
  // what says which of the values come of the sweep, with the two other settings a folder shares
  expect(manifest.parameters.sampling.settings).toEqual({ edge: { values: [10, 20], sweep: { on: true, start: 2, end: 10, step: 2 } }, bulb: { values: [], sweep: expect.objectContaining({ on: false }) }, retouch_fit_pct: 15, bsa_level_mm: 0.1 });
  expect(manifest.parameters.sharpEdge).toBeUndefined();
  // the rule's file: neither read, nor written, nor deleted
  expect(await folderText(page, SHARP)).toBe(sharp);
  expect(pageErrors).toEqual([]);
});
