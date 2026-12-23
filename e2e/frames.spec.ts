import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { frameAxes } from '../src/core/frame';
import { boxPly, coarseBiconePly, HALF_CONE, halfConePly, T4, t4Ply, twoAnglePly, type MeshFile, type Vec3 } from './fixtures/meshes';
import { addDistances, exported, exportFile, exportFolder, expect, fileMenu, folderPaths, folderText, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, settled, state, test, unfold } from './helpers';

const frame = async (page: Page) => (await state(page)).specimen.frame;
const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const FOLDER_FILE = 'LithicAnalyst/default-frame.json';

/** A project file of a model: its type, its frame, and for a core a measured curve round the edge of T4. */
function projectOf(ply: MeshFile, type: 'core' | 'flake' | 'generic', frame: { matrix: number[]; source: string } | null = null, rim = 0): Buffer {
  const points = Array.from({ length: rim }, (_, i): Vec3 => [T4.radius * Math.cos((2 * Math.PI * i) / rim), T4.radius * Math.sin((2 * Math.PI * i) / rim), 0]);
  return Buffer.from(
    JSON.stringify({
      format: 'lithicanalyst-project',
      formatVersion: 2,
      specimen: { id: ply.name.replace(/\.ply$/, ''), annotator: '', unit: 'mm', notes: '', frame, type },
      mesh: { fileName: ply.name, sha256: createHash('sha256').update(ply.buffer).digest('hex') },
      annotations: {
        scars: [],
        curves: rim ? [{ id: 'rim', label: 'C1', anchors: points, points, anchorIndex: points.map((_, i) => i), closed: true, attributes: { type: type === 'core' ? 'core_edge' : 'edge', note: '' } }] : [],
      },
    }),
  );
}

async function openProject(page: Page, ply: MeshFile, project: Buffer): Promise<void> {
  await openApp(page, 'core');
  await loadMesh(page, ply);
  const chooser = page.waitForEvent('filechooser');
  await fileMenu(page, '#btn-open-project');
  await (await chooser).setFiles({ name: 'p.lithicanalyst.json', mimeType: 'application/json', buffer: project });
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
}

test('automatic: the curved face toward the viewer, the point up; its file takes a point there and back', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, halfConePly());
  await page.locator('#app-mode-present').click();
  await openSection(page, 'orientation');
  await page.locator('#frame-from-normals').click();
  await expect.poll(async () => (await frame(page))?.source).toBe('normals');
  const f = (await frame(page))!;
  const a = frameAxes(f.matrix);
  expect(dot(a.z, HALF_CONE.curved)).toBeGreaterThan(0.99);
  expect(dot(a.y, HALF_CONE.tip)).toBeGreaterThan(0.99);
  expect(f.normals).toMatchObject({ centroid: 'volume', parameters: { CONVEXITY_CELL: 0.05, OPEN_SIZE: 0.8, CONVEXITY_TIE: 1e-3, CENTROID_TIE: 1e-3, CONVEXITY_SMALL: 0.03, CENTROID_SMALL: 0.01 } });
  await page.locator('#frame-view').click();
  await nextFrames(page);
  await page.screenshot({ path: 'test-results/34h/half-cone.png' });

  // the export dialog has the frame's file ticked, as there is one
  await page.locator('#app-mode-annotate').click();
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-frames')).toBeChecked();
  await page.keyboard.press('Escape');
  const file = await exportFile(page, 'frames');
  expect(file.name).toMatch(/frames\.csv$/);
  const [row] = parseCsv(file.text);
  expect(row).toMatchObject({ specimen_id: 'cone', source: 'normals' });
  const R = ['x', 'y', 'z'].map((k) => ['x', 'y', 'z'].map((c) => Number(row[`${k}_axis_${c}`])));
  const o = ['x', 'y', 'z'].map((c) => Number(row[`origin_${c}`]));
  const p: Vec3 = [345, -70, 1230];
  const q = R.map((r) => dot(r, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]));
  q.forEach((v, i) => expect(v).toBeCloseTo(dot(f.matrix.slice(4 * i, 4 * i + 3), p) + f.matrix[4 * i + 3], 4));
  [0, 1, 2].forEach((i) => expect(R[0][i] * q[0] + R[1][i] * q[1] + R[2][i] * q[2] + o[i]).toBeCloseTo(p[i], 5));

  // without a frame the row stays, empty, and the file is offered but not ticked
  await page.locator('#app-mode-present').click();
  await page.locator('#frame-clear').click();
  await expect.poll(() => frame(page)).toBeNull();
  await page.locator('#app-mode-annotate').click();
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-frames')).toBeEnabled();
  await expect(page.locator('#export-file-frames')).not.toBeChecked();
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.lithicanalyst.exportFramesCsvText().trim().split('\n')[1])).toBe(`cone${','.repeat(18)}`);
});

test('the orientation card: the front and the top in rows of their own, turning by hand folded away, each axis’s row the same', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, boxPly());
  await page.locator('#app-mode-present').click();
  await openSection(page, 'orientation');
  // (no frame: the two buttons, and nothing to confirm)
  for (const id of ['#frame-flip', '#frame-upside-down', '#frame-confirm']) await expect(page.locator(id)).toBeDisabled();
  await page.locator('#frame-from-model').click();
  for (const id of ['#frame-flip', '#frame-upside-down', '#frame-confirm']) await expect(page.locator(id)).toBeEnabled();
  for (const id of ['#frame-front-more', '#frame-top-narrow', '#frame-evidence', '#frame-rot-cw', '#frame-fine-x']) await expect(page.locator(id)).toBeHidden();
  await unfold(page, 'frame-turning');
  const left = async (sel: string) => {
    const b = (await page.locator(sel).boundingBox())!;
    return [b.x, b.width, b.y + b.height / 2].map(Math.round);
  };
  // −90°, +90°, slider, at the same places in all three
  const rows = [];
  for (const r of [['#frame-rot-ccw', '#frame-rot-cw', '#frame-fine'], ['#frame-tilt-back', '#frame-tilt-forward', '#frame-fine-x'], ['#frame-swivel-left', '#frame-swivel-right', '#frame-fine-y']]) {
    const at = await Promise.all(r.map(left));
    expect(at[0][0]).toBeLessThan(at[1][0]);
    expect(at[1][0]).toBeLessThan(at[2][0]);
    expect(new Set(at.map((b) => b[2])).size).toBe(1);
    rows.push(at.map((b) => b.slice(0, 2)));
  }
  expect(rows[1]).toEqual(rows[0]);
  expect(rows[2]).toEqual(rows[0]);
  const turns = async (id: string) => {
    const before = (await frame(page))!.matrix;
    await page.locator(id).click();
    const after = (await frame(page))!.matrix;
    await page.keyboard.press('ControlOrMeta+z');
    expect((await frame(page))!.matrix).toEqual(before);
    return after;
  };
  // the two of a row are opposite turns
  for (const [a, b] of [['#frame-rot-cw', '#frame-rot-ccw'], ['#frame-tilt-back', '#frame-tilt-forward'], ['#frame-swivel-left', '#frame-swivel-right']]) expect(await turns(a)).not.toEqual(await turns(b));
  // the front above the top, both above the turns, the confirming one and the view below them
  const at = await Promise.all(['#frame-flip', '#frame-upside-down', '#frame-rot-ccw', '#frame-confirm', '#frame-view'].map(left));
  expect(at[0][0]).toBe(at[1][0]);
  expect(at[1][2]).toBeGreaterThan(at[0][2] + 10);
  expect(at[2][2]).toBeGreaterThan(at[1][2] + 10);
  expect(at[3][2]).toBeGreaterThan(at[2][2] + 10);
  expect(at[4][2]).toBe(at[3][2]);
  // flipped the other face is in front, up stays up; upside down the front stays in front
  const axes = async () => frameAxes((await frame(page))!.matrix);
  const a = await axes();
  await page.locator('#frame-flip').click();
  let b = await axes();
  expect([dot(b.z, a.z), dot(b.y, a.y)]).toEqual([-1, 1]);
  await page.keyboard.press('ControlOrMeta+z');
  await page.locator('#frame-upside-down').click();
  b = await axes();
  expect(dot(b.z, a.z)).toBeCloseTo(1, 9);
  expect(dot(b.y, a.y)).toBeCloseTo(-1, 9);
  await page.locator('#sec-orientation').screenshot({ path: 'test-results/34h/card.png' });
});

test('a folder’s default frame: for a core opened without one, once; a frame already there and a flake stay as they are', async ({ page }) => {
  const turned = { matrix: [0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], source: 'view' };
  await mockFolder(page, 'dig', {
    'a-box.ply': boxPly().buffer,
    'b-cone.ply': halfConePly().buffer,
    'c-set.ply': twoAnglePly().buffer,
    'd-flake.ply': t4Ply().buffer,
    'LithicAnalyst/projects/c-set.ply.lithicanalyst.json': projectOf({ ...twoAnglePly(), name: 'c-set.ply' }, 'core', turned, 240),
    'LithicAnalyst/projects/d-flake.ply.lithicanalyst.json': projectOf({ ...t4Ply(), name: 'd-flake.ply' }, 'flake'),
  });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a-box.ply');
  const open = async (i: number, name: string) => {
    await page.locator(`.ws-row[data-index="${i}"]`).click();
    await expect.poll(() => meshName(page)).toBe(name);
    await expect.poll(() => page.evaluate(() => window.lithicanalyst.autoMeasurements() !== null)).toBe(true);
    await nextFrames(page);
  };

  // none is given before it is chosen; choosing it leaves the open specimen as it is
  const choice = page.locator('#workspace-default-frame');
  await expect(choice).toHaveValue('none');
  expect(await frame(page)).toBeNull();
  await choice.selectOption('normals');
  await expect.poll(async () => JSON.parse((await folderText(page, FOLDER_FILE)) ?? '{}')).toEqual({ source: 'normals' });
  await nextFrames(page);
  expect(await frame(page)).toBeNull();

  // a core without a frame: as by the button, and noted
  await open(1, 'b-cone.ply');
  await expect.poll(async () => (await frame(page))?.source).toBe('normals');
  expect(dot(frameAxes((await frame(page))!.matrix).y, HALF_CONE.tip)).toBeGreaterThan(0.99);
  expect((await state(page)).specimen.defaultFrameApplied).toBe(true);

  // cleared: it stays cleared when opened again
  await page.locator('#app-mode-present').click();
  await openSection(page, 'orientation');
  await page.locator('#frame-clear').click();
  await expect.poll(() => frame(page)).toBeNull();
  await open(2, 'c-set.ply');
  // one that has a frame: its own
  expect(await frame(page)).toEqual({ ...turned, checked: true });
  expect((await state(page)).specimen).not.toHaveProperty('defaultFrameApplied');
  await open(1, 'b-cone.ply');
  expect(await frame(page)).toBeNull();

  // a flake: none (it has the technological frame with its axis)
  await open(3, 'd-flake.ply');
  expect((await state(page)).specimen.type).toBe('flake');
  expect(await frame(page)).toBeNull();

  // the model file's axes for the first, opened again
  await choice.selectOption('model');
  await open(0, 'a-box.ply');
  await expect.poll(async () => (await frame(page))?.source).toBe('model');
  await expect.poll(async () => JSON.parse((await folderText(page, 'LithicAnalyst/projects/a-box.ply.lithicanalyst.json')) ?? '{}').specimen).toMatchObject({ frame: { source: 'model' }, defaultFrameApplied: true });

  // the summary: a row for each, empty where there is none; the setting in the manifest
  await page.locator('#app-mode-annotate').click();
  const text = await exportFolder(page);
  const rows = parseCsv(await text('frames.csv'));
  expect(Object.keys(rows[0]).slice(0, 3)).toEqual(['specimen_id', 'annotator', 'source']);
  expect(rows.map((r) => [r.specimen_id, r.source, r.x_axis_x === ''])).toEqual([
    ['a-box', 'model', false],
    ['b-cone', '', true],
    ['c-set', 'view', false],
    ['d-flake', '', true],
  ]);
  expect(JSON.parse(await text('manifest.json')).parameters).toMatchObject({ normalFrame: { CONVEXITY_TIE: 1e-3, CENTROID_TIE: 1e-3 }, defaultFrame: 'model' });
});

test('the whole-model plane as the folder’s default frame: that of all the vertices, the more convex side toward the viewer; named in the card and in frames.csv', async ({ page }) => {
  await mockFolder(page, 'dig', { 'a-box.ply': boxPly().buffer, 'b-cone.ply': halfConePly().buffer });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a-box.ply');
  const choice = page.locator('#workspace-default-frame');
  await expect(choice.locator('option')).toHaveText(['None', 'Automatic', 'Whole-model plane', 'Model file axes']);
  await choice.selectOption('vertices');
  await expect.poll(async () => JSON.parse((await folderText(page, FOLDER_FILE)) ?? '{}')).toEqual({ source: 'vertices' });
  await page.locator('.ws-row[data-index="1"]').click();
  await expect.poll(() => meshName(page)).toBe('b-cone.ply');
  await expect.poll(async () => (await frame(page))?.source).toBe('vertices');
  // half a cone: its curved side, and along the plane the way its vertices lie furthest apart
  const f = frameAxes((await frame(page))!.matrix);
  expect(dot(f.z, HALF_CONE.curved)).toBeGreaterThan(0.99);
  expect(Math.abs(dot(f.x, HALF_CONE.tip))).toBeGreaterThan(0.99);
  await page.locator('#app-mode-present').click();
  await openSection(page, 'orientation');
  await expect(page.locator('#frame-status')).toHaveText('Whole-model plane');
  await page.locator('#app-mode-annotate').click();
  await settled(page);
  const text = await exportFolder(page);
  expect(parseCsv(await text('frames.csv')).map((r) => [r.specimen_id, r.source])).toEqual([['a-box', ''], ['b-cone', 'vertices']]);
  expect(JSON.parse(await text('manifest.json')).parameters).toMatchObject({ defaultFrame: 'vertices' });
});

test('a core’s edge angles: the same rows in its own export and in the folder’s summary', async ({ page }) => {
  const ply = { ...twoAnglePly(), name: 'two.ply' };
  await mockFolder(page, 'dig', { 'two.ply': ply.buffer, 'LithicAnalyst/projects/two.ply.lithicanalyst.json': projectOf(ply, 'core', null, 240) });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('two.ply');
  await page.locator('#app-mode-measure').click();
  await addDistances(page, 'edge', [10, 20]);
  const stations = () => page.evaluate(() => window.lithicanalyst.edgeAngles('rim')?.stations.length ?? 0);
  await settled(page);
  expect(await stations()).toBeGreaterThan(50);
  const one = parseCsv(await page.evaluate(() => window.lithicanalyst.exportEdgeAnglesCsvText()));
  // a row for each station, method and distance
  expect(one).toHaveLength((await stations()) * 3 * 2);
  expect(one[0]).toMatchObject({ specimen_id: 'two', curve_id: 'C1', curve_type: 'core_edge', working_edge: '' });

  // in the dialog of measuring, as a file of this specimen
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-edge-angles')).toBeChecked();
  await expect(page.locator('label[for="export-file-edge-angles"]')).toContainText('Edge angles CSV');
  await page.locator('.modal [data-choice="export"]').click();
  await expect.poll(() => exported(page, 'two_edge_angles.csv')).not.toBeNull();
  expect(parseCsv((await folderText(page, (await exported(page, 'two_edge_angles.csv'))!))!)).toEqual(one);

  const all = parseCsv(await (await exportFolder(page))('edge_angles.csv'));
  expect(all.map(({ annotator: _, ...r }) => r)).toEqual(one);
  expect((await folderPaths(page)).filter((p) => /edge_angle_means|edge_sharp|_sweep/.test(p))).toEqual([]);
});

test('a mesh too coarse for the surface average says so, with its mean edge length', async ({ page }) => {
  const ply = coarseBiconePly();
  await openProject(page, ply, projectOf(ply, 'core', null, 48));
  await page.evaluate(() => window.lithicanalyst.selectForTest('rim'));
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
  await addDistances(page, 'edge', [5]);
  await page.locator('#edge-method-surface_average').click();
  // in the place of the chart
  const why = page.locator('#edge-chart-empty');
  await expect(why).toHaveText(/^—Mesh too coarse: mean edge length \d+(\.\d+)? mm$/);
  await expect(page.locator('#edge-chart')).toBeHidden();
  const said = Number(/length (\d+(\.\d+)?)/.exec((await why.textContent())!)![1]);
  expect(said).toBeGreaterThan(2);
  expect(said).toBeLessThan(12);
  // by three points there are angles there: the chart is back
  await page.locator('#edge-method-three_points').click();
  await expect(why).toBeHidden();
  await expect(page.locator('#edge-chart .edge-chart-line')).toHaveCount(1);
});
