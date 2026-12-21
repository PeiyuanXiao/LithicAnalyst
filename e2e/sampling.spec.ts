import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { bladeEdge, bladePly, lensEdge, lensPly, openToolPly, T4, t1Ply, t4Ply, type MeshFile, type Vec3 } from './fixtures/meshes';
import { annotate } from './flakeSetup';
import { addDistances, displayPanel, expect, exportFile, fileMenu, folderPaths, folderText, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, state, test } from './helpers';

/** Stage 34j: where the angles are taken, as a percentage of the specimen's size S; none to begin with; a sweep for the export. */

const SHOTS = 'test-results/34j';
const T4_RIM = Array.from({ length: 96 }, (_, i): Vec3 => [T4.radius * Math.cos((2 * Math.PI * i) / 96), T4.radius * Math.sin((2 * Math.PI * i) / 96), 0]);

/** A project of a model with its edge, measured. */
const projectOf = (ply: MeshFile, rim: Vec3[], type: 'core' | 'flake' = 'flake', sampling?: unknown): Buffer =>
  Buffer.from(
    JSON.stringify({
      format: 'lithicanalyst-project',
      formatVersion: 2,
      specimen: { id: ply.name.replace(/\.ply$/, ''), annotator: '', unit: 'mm', notes: '', frame: null, type },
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

  // Enter: the angles, their chart and their means
  await add(page, 'edge', '20');
  await expect(input(page)).toHaveValue('');
  await expect.poll(() => pcts(page)).toBe('20');
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([20]);
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
  await expect(page.locator('#edge-mean-table thead th')).toHaveText(['Mean (°)', '20 %']);
  await expect(page.locator('#edge-mean-three_points-20')).toHaveText(/^\d+\.\d$/);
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
  await expect(page.locator('#edge-mean-table thead th')).toHaveText(['Mean (°)', '10 %', '20 %', '40 %']);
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
  await expect(page.locator('#edge-mean-three_points-40')).toHaveText(/^\d+\.\d$/);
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

test('past the surface: how many stations; an open mesh has no size, and no angle', async ({ page }) => {
  // a long thin blade, 22 in size: round it the two ways meet before that from its middle, not near its ends
  await openEdge(page, bladePly(), bladeEdge());
  await input(page).fill('100');
  await expect(page.locator('#sampling-edge-info')).toContainText(/\d+ stations beyond the surface/);
  await expect(page.locator('#sampling-edge-length')).toBeVisible();
  await input(page).press('Enter');
  await expect(chips(page)).toHaveClass([/has-warning/]);
  await expect.poll(async () => (await angles(page))?.pcts).toEqual([100]);
  const r = (await angles(page))!;
  const { beyond } = await page.evaluate(() => window.lithicanalyst.samplingInfo('edge', 100));
  expect(r.stations.filter((s) => s.three_points[0] === null).length).toBe(beyond);

  await openEdge(page, openToolPly(), T4_RIM);
  await add(page, 'edge', '10');
  await expect(page.locator('#sampling-edge-size')).toHaveText('S —');
  await expect(page.locator('#sampling-edge-info')).toContainText('Mesh not closed: no S');
  await expect.poll(async () => (await angles(page))?.empty).toBe('not_closed');
  expect((await angles(page))!.stations.every((s) => s.three_points[0] === null && s.surface_average[0] === null)).toBe(true);
  await expect(page.locator('#edge-mean-three_points-10')).toHaveText('—');
});

test('a sweep: how many values, none over fifty; only in the export, with its rows counted beforehand', async ({ page, pageErrors }) => {
  await openEdge(page);
  await addDistances(page, 'edge', [10, 20]);
  await expect(page.locator('#sampling-edge-sweep')).not.toBeChecked();
  await expect(page.locator('#sampling-edge-sweep-start')).toBeHidden();
  await page.locator('#sampling-edge-sweep').check();
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('15 values');
  await expect.poll(async () => (await coverage(page)).some((c) => c.role === 'sweep')).toBe(true);
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/sweep.png` });
  // the chart and the means are of the values added, not of the sweep
  await expect(page.locator('#edge-mean-table tbody td')).toHaveCount(2);
  const field = async (k: string, v: string) => {
    await page.locator(`#sampling-edge-sweep-${k}`).fill(v);
    await page.locator(`#sampling-edge-sweep-${k}`).press('Enter');
  };
  // too many: red, and nothing to export
  await field('step', '0.5');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('57 values');
  await expect(page.locator('#sampling-edge .sampling-sweep-range')).toHaveClass(/is-over/);
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-edge-angles')).toBeVisible();
  await expect(page.locator('#export-rows-edge-angle-sweep')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // ends before it starts: none
  await field('step', '5');
  await field('start', '40');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('0 values');
  await field('start', '10');
  await expect(page.locator('#sampling-edge-sweep-count')).toHaveText('5 values');
  await expect(page.locator('#sampling-edge .sampling-sweep-range')).not.toHaveClass(/is-over/);

  // the dialog says how many rows
  const { stations } = (await angles(page))!;
  const expected = stations.length * 5 * 3;
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-rows-edge-angle-sweep')).toHaveText(`${expected.toLocaleString('en-US')} rows`);
  await expect(page.locator('label[for="export-file-edge-angle-sweep"]')).toContainText('Edge angle sweep CSV');
  await expect(page.locator('#export-file-flake-angle-sweep')).toHaveCount(0);
  await page.locator('.modal').screenshot({ path: `${SHOTS}/export-dialog.png` });
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  const out = await exportFile(page, 'edge-angle-sweep');
  expect(out.name).toBe('t4_edge_angle_sweep.csv');
  expect(out.text.split('\n')[0]).toBe('specimen_id,curve_id,curve_type,station,position,distance_pct,distance,method,angle_deg');
  const rows = parseCsv(out.text);
  expect(rows).toHaveLength(expected);
  expect([...new Set(rows.map((r) => r.distance_pct))]).toEqual(['10', '15', '20', '25', '30']);
  // at the distances it shares with the values added: the same angles
  const added = parseCsv((await exportFile(page, 'edge-angles')).text);
  const key = (r: Record<string, string>) => `${r.station}|${r.distance_pct}|${r.method}|${r.angle_deg}`;
  const swept = new Set(rows.map(key));
  expect(added.length).toBe(stations.length * 2 * 3);
  expect(added.every((r) => swept.has(key(r)))).toBe(true);
  // nothing of it in the project file but its settings
  const file = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(file.sampling.edge.sweep).toEqual({ on: true, start: 10, end: 30, step: 5 });
  expect(file.derived.edgeAngles!.curves[0].pcts).toEqual([10, 20]);
  expect(pageErrors).toEqual([]);
});

test('a sharp edge judged at a distance deleted: nothing judged, and it says so, until another is chosen', async ({ page }) => {
  await openEdge(page);
  await addDistances(page, 'edge', [10, 20]);
  await page.locator('#sharp-distance').selectOption('10');
  await page.locator('#sharp-threshold').fill('60');
  await page.keyboard.press('Enter');
  const sharp = () => page.evaluate(() => window.lithicanalyst.sharpEdge('rim')?.segments.length ?? null);
  await expect.poll(sharp).toBe(1);
  await expect(page.locator('#sharp-lack')).toBeHidden();
  await page.locator('#sampling-edge-del-10').click();
  await expect.poll(sharp).toBeNull();
  await expect(page.locator('#sharp-lack')).toHaveText('Its sampling distance was deleted: choose again');
  await expect(page.locator('#sharp-distance')).toHaveValue('');
  await page.locator('#sharp-distance').selectOption('20');
  await expect.poll(sharp).toBe(1);
  await expect(page.locator('#sharp-lack')).toBeHidden();
  expect((await state(page)).sharpEdge).toEqual({ method: 'three_points', distance_pct: 20, threshold: 60 });
});

test('a flake\'s EPA and bulb angle: each its own distances, its points on the section, its table; flake_angles.csv and its sweep', async ({ page, pageErrors }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t1Ply());
  await annotate(page);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'flake');
  for (const k of ['epa', 'bulb']) {
    await expect(input(page, k)).toBeVisible();
    await expect(page.locator(`#flake-${k}-table`)).toHaveCount(0);
    await expect(page.locator(`#sampling-${k} .sampling-head > :last-child`)).toHaveId(`sampling-${k}-shared`);
    await expect(page.locator(`#sampling-${k}-shared`)).toBeVisible();
  }
  // S once, in the group's title row
  await expect(page.locator('#flake-group-angles .sampling-size')).toHaveCount(1);
  await expect(page.locator('#flake-group-angles .measure-angles-head #flake-angles-size')).toHaveText('S 20.8 mm');
  // typed: on the section at once
  await input(page, 'epa').scrollIntoViewIfNeeded();
  await input(page, 'epa').fill('10');
  await expect(page.locator('#sampling-epa-length')).toHaveText(/^10 % = 2\.0\d mm$/);
  await expect(page.locator('[data-mark="epa"][data-role="typed"][data-pct="10"]')).toBeAttached();
  await expect(page.locator('#flake-epa-table')).toHaveCount(0);
  await input(page, 'epa').press('Enter');
  await expect(page.locator('#flake-epa-three_points-10')).toHaveText('69.5');
  await expect(page.locator('#flake-bulb-table')).toHaveCount(0);
  await expect(chips(page, 'bulb')).toHaveCount(0);
  await add(page, 'bulb', '5');
  await expect(page.locator('#flake-bulb-table thead th')).toHaveText(['', '5 %']);
  await expect.poll(() => pcts(page, 'epa')).toBe('10');
  expect((await sampling(page)).edge.values).toEqual([]);
  await page.screenshot({ path: `${SHOTS}/flake.png` });

  const HEAD = 'specimen_id,angle,method,distance_pct,distance,angle_deg';
  const out = await exportFile(page, 'flake-angles');
  expect(out.name).toBe('t1_flake_angles.csv');
  expect(out.text.split('\n')[0]).toBe(HEAD);
  const rows = parseCsv(out.text);
  expect(rows.map((r) => `${r.angle} ${r.method} ${r.distance_pct}`)).toEqual(['epa three_points 10', 'epa two_lines 10', 'bulb three_points 5', 'bulb two_lines 5']);
  const S = Math.cbrt(9000);
  expect(Math.abs(Number(rows[0].distance) - 0.1 * S)).toBeLessThan(0.01);
  // its sweep
  await page.locator('#sampling-epa-sweep').check();
  await expect(page.locator('#sampling-epa-sweep-count')).toHaveText('15 values');
  await page.locator('#btn-export').click();
  await expect(page.locator('label[for="export-file-flake-angle-sweep"]')).toContainText('EPA and bulb angle sweep CSV');
  await expect(page.locator('#export-rows-flake-angle-sweep')).toHaveText('30 rows');
  await expect(page.locator('#export-file-edge-angle-sweep')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  const sweep = await exportFile(page, 'flake-angle-sweep');
  expect(sweep.name).toBe('t1_flake_angle_sweep.csv');
  expect(sweep.text.split('\n')[0]).toBe(HEAD);
  expect(parseCsv(sweep.text)).toHaveLength(15 * 2);
  // the EPA and bulb columns are not in flakes.csv
  expect((await exportFile(page, 'flakes')).text.split('\n')[0]).not.toMatch(/epa|bulb/);
  expect(pageErrors).toEqual([]);
});

test('a folder shares the distances: in its own file, for every model; one shape at two sizes gives the same angles; the summary with its sweep', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  const a = lensPly(1, 'a-small.ply'), b = lensPly(10, 'b-large.ply');
  await mockFolder(page, 'dig', {
    [a.name]: a.buffer,
    [b.name]: b.buffer,
    [`LithicAnalyst/projects/${a.name}.lithicanalyst.json`]: projectOf(a, lensEdge(1)),
    // (its own distance gives way to the folder's)
    [`LithicAnalyst/projects/${b.name}.lithicanalyst.json`]: projectOf(b, lensEdge(10), 'flake', { edge: { values: [50] } }),
  });
  await openApp(page, 'flake');
  await openMockFolder(page);
  const meshName = () => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
  await expect.poll(meshName).toBe(a.name);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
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
  await expect(page.locator('#export-folder-edge-angle-sweep')).toBeChecked();
  await expect(page.locator('label[for="export-folder-edge-angle-sweep"]')).toContainText('Edge angle sweep CSV');
  await expect(page.locator('#export-folder-flake-angle-sweep')).toHaveCount(0);
  const counted = page.locator('#export-rows-folder-edge-angle-sweep');
  await expect(counted).toHaveText(/^[\d,]+ rows$/);
  const said = Number((await counted.textContent())!.replace(/\D/g, ''));
  await page.locator('.modal').screenshot({ path: `${SHOTS}/export-folder.png` });
  await page.locator('.modal [data-choice="export"]').click();
  const find = async (name: string) => (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith(`/${name}`)).at(-1) ?? null;
  await expect.poll(() => find('manifest.json'), { timeout: 90_000 }).not.toBeNull();
  const table = async (name: string) => parseCsv((await folderText(page, (await find(name))!))!);
  const means = await table('edge_angle_means.csv');
  const mean = (id: string, method: string, pct: string) => Number(means.find((r) => r.specimen_id === id && r.method === method && r.distance_pct === pct)!.mean_deg);
  // the two sizes: the angle goes with the percentage, not with the millimetres (the surface average needs a finer mesh at this size: tests/sampling.test.ts)
  for (const method of ['three_points', 'two_lines'])
    for (const pct of ['10', '20']) expect(Math.abs(mean('a-small', method, pct) - mean('b-large', method, pct)), `${method} ${pct}`).toBeLessThan(1);
  expect(Math.abs(mean('a-small', 'three_points', '10') - mean('a-small', 'three_points', '20'))).toBeGreaterThan(10);
  const sweep = await table('edge_angle_sweep.csv');
  expect(new Set(sweep.map((r) => `${r.specimen_id} ${r.distance_pct}`)).size).toBe(2 * 5);
  expect(Math.abs(sweep.length - said) / said).toBeLessThan(0.02);
  const sizes = Object.fromEntries((await table('measurements.csv')).map((r) => [r.specimen_id, Number(r.size_s)]));
  expect(sizes['b-large'] / sizes['a-small']).toBeCloseTo(10, 3);
  const manifest = JSON.parse((await folderText(page, (await find('manifest.json'))!))!);
  expect(manifest.specimens.map((s: { size_s: number }) => s.size_s)).toEqual([sizes['a-small'], sizes['b-large']].map((v) => expect.closeTo(v, 3)));
  for (const s of manifest.specimens as Array<{ surface_slab_mm: number }>) expect(s.surface_slab_mm).toBeGreaterThanOrEqual(1);
  expect(manifest.options.sweeps).toEqual(['edge']);
  expect(manifest.parameters.sampling).toMatchObject({ settings: { edge: { values: [10, 20], sweep: { on: true, start: 2, end: 10, step: 2 } }, epa: { values: [] }, bulb: { values: [] } } });
  expect(pageErrors).toEqual([]);
});
