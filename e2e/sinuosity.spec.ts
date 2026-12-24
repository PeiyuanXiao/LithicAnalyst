import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { autoMeasurements, surfaceMeasures } from '../src/compute/measure';
import { addCurve, addRegion, addSymmetry, setCurveAttribute, setCurveEdgeAngle } from '../src/core/actions';
import { curveLength } from '../src/core/curveGeometry';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import type { ProjectStore } from '../src/core/store';
import { bicone, mapped, type Mesh } from '../tests/meshes';
import { bluntEdge, bluntLine, bluntMesh } from '../tests/sinuosity/files';
import { T4, toBinaryPly, type MeshFile, type Vec3 } from './fixtures/meshes';
import { addDistances, closeDraftToward, curveClick, displayPanel, expect, exportAvailable, exported, exportFile, exportFolder, folderText, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, parseCsv, setUnit, settled, state, test, toScreen } from './helpers';
import { inFolder } from './projectFiles';

/** Stage 34p: how an edge winds, its waviness and its roughness; and an edge drawn open, its blunt part left out, which its symmetry goes by too. */

const SHOTS = 'test-results/34p';
/** The bicone of the edge angles in smaller triangles: some of its vertices lie beside its edge, not only on it. */
const biconePly = (): MeshFile => ({ name: 't4.ply', mimeType: 'application/octet-stream', buffer: toBinaryPly(bicone(T4.radius, T4.upper, T4.lower, 200, 36)) });

const card = (page: Page) => page.locator('#sec-edge-sinuosity');
const values = (page: Page, id: string) => page.evaluate((c) => window.lithicanalyst.edgeSinuosity(c), id);
const cell = (page: Page, id: string, what: 'waviness' | 'roughness' | 'sharp') => page.locator(`#sinuosity-${id}-${what}`);
const shown = (page: Page) => page.evaluate(() => window.lithicanalyst.measureHint().key);
/** The lines, points and faces drawn for a measure: their part, its colour and how strong it is. */
const drawnLooks = async (page: Page) => (await page.evaluate(() => window.lithicanalyst.measureHint().looks))!.map((l) => `${l.part} ${l.role} ${l.opacity}${l.label ? ' value' : ''}`);
/** The symmetry references' values, once they are all there. */
async function symmetries(page: Page, n: number) {
  const now = () => page.evaluate(() => window.lithicanalyst.symmetry());
  await expect.poll(async () => { const s = await now(); return !s.busy && s.values.length === n; }, { timeout: 60_000 }).toBe(true);
  return (await now()).values;
}

/** Points clicked round the bicone from above, at these angles, `share` of the way out to its edge (0.97 snaps onto it): closed, or ended with Enter. */
async function draw(page: Page, share: number, degrees: readonly number[], closed = true): Promise<string> {
  const at = (deg: number): Vec3 => [share * T4.radius * Math.cos((deg * Math.PI) / 180), share * T4.radius * Math.sin((deg * Math.PI) / 180), (1 - share) * T4.upper];
  const before = (await state(page)).curves.length;
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  for (const d of degrees) await curveClick(page, await toScreen(page, at(d)), { shift: share < 0.9 });
  if (closed) await closeDraftToward(page, [0, 0, T4.upper]);
  else await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).curves[before]?.closed ?? null).toBe(closed);
  await page.keyboard.press('v');
  return (await state(page)).curves[before].id;
}

/** A curve of a project file. */
const given = (s: ProjectStore, points: Vec3[], closed = true): string => {
  const at = [0, 1, 2].map((k) => Math.floor((k * (points.length - 1)) / 2.5));
  return addCurve(s, { anchors: at.map((i) => points[i]), points, anchorIndex: at, closed, attributes: { type: 'core_edge' } }).id;
};

/** A folder with the handaxe of the unit tests (161.9 long, a blunt stretch at its butt), opened in the measure mode. */
async function openHandaxe(page: Page, annotate: (s: ProjectStore) => void, more: Record<string, Buffer> = {}): Promise<void> {
  await mockFolder(page, 'axes', { ...inFolder('axe.ply', bluntMesh(), annotate), ...more });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('axe.ply');
  await page.locator('#app-mode-measure').click();
  await settled(page);
}

/** The open piece's own export of a mode, into its folder: these files alone, by their keys in the dialog; what reads one, by name. */
async function exportPiece(page: Page, mode: 'annotate' | 'measure', keys: readonly string[], names: readonly string[]): Promise<(name: string) => Promise<string>> {
  await page.locator(`#app-mode-${mode}`).click();
  await page.locator('#btn-export').click();
  for (const box of await page.locator('.export-list input[data-key]:enabled').all()) await box.setChecked(keys.includes((await box.getAttribute('data-key'))!));
  await page.locator('.modal [data-choice="export"]').click();
  for (const n of names) await expect.poll(() => exported(page, n)).not.toBeNull();
  return async (name) => (await folderText(page, (await exported(page, name))!))!;
}

test('a core: a closed edge has three numbers, without a distance and without a unit; no longer ticked, the card goes; one undo brings it back', async ({ page, pageErrors }) => {
  await openApp(page, 'core');
  await loadMesh(page, biconePly());
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect(card(page)).toBeHidden();
  await page.locator('#app-mode-annotate').click();
  const id = await draw(page, 0.97, [0, 90, 180, 270]);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('core_edge');

  await page.locator('#app-mode-measure').click();
  await expect(card(page)).toBeVisible();
  await expect(card(page).locator('.panel-title')).toHaveText('Edge sinuosity');
  // right after the edge angles
  const cards = await page.locator('#sidebar details[id^="sec-"]').evaluateAll((all) => all.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.id));
  expect(cards[cards.indexOf('sec-edge-angle') + 1]).toBe('sec-edge-sinuosity');
  await expect.poll(async () => (await values(page, id))?.sharp ?? null).toBe(100);
  const said = async () => Promise.all((['waviness', 'roughness', 'sharp'] as const).map((w) => cell(page, id, w).innerText()));
  const numbers = [expect.stringMatching(/^0\.\d\d$/), expect.stringMatching(/^0\.\d\d$/), '100%'];
  await expect.poll(said).toEqual(numbers);
  await expect(page.locator('#edge-sinuosity-table')).toContainText('% length');
  // no distance was given for the angles; now no unit either
  expect((await state(page)).sampling.edge.values).toEqual([]);
  const before = await values(page, id);
  await setUnit(page, '');
  await settled(page);
  expect(await said()).toEqual(numbers);
  expect(await values(page, id)).toEqual(before);
  expect(before!.extent!).toBeCloseTo(2 * T4.radius, 0);

  await page.locator(`#edge-measure-${id}`).uncheck();
  await expect(card(page)).toBeHidden();
  await expect.poll(() => values(page, id)).toBeNull();
  expect(await exportAvailable(page, 'edge-sinuosity')).toBe(false);
  await page.keyboard.press('Control+z');
  await expect(card(page)).toBeVisible();
  await expect.poll(said).toEqual(numbers);
  expect(pageErrors).toEqual([]);
});

test('a flake: a piece of its edge too short to go round it says so; with another one they are one edge; a closed curve beside them has a row of its own', async ({ page, pageErrors }) => {
  await openApp(page, 'flake');
  await loadMesh(page, biconePly());
  const open = await draw(page, 0.97, [0, 35, 70], false);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#edge-sinuosity-empty')).toHaveText(/^—\s*Too short to go round the edge$/);
  await expect(page.locator('#edge-sinuosity-table')).toHaveCount(0);
  const [row] = parseCsv((await exportFile(page, 'edge-sinuosity')).text);
  expect(row).toMatchObject({ curve_id: 'C1', curve_type: 'edge', closed: 'false', extent: '', waviness_pct: '', roughness_pct: '', sharp_pct: '' });
  expect(Number(row.length)).toBeGreaterThan(30);

  // another piece of it, further on: the values of both together, in one row; over the first one: none again
  await page.locator('#app-mode-annotate').click();
  const other = await draw(page, 0.97, [170, 220, 270], false);
  await page.keyboard.press('2');
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#edge-sinuosity-table tbody tr')).toHaveCount(1);
  await expect(page.locator('#edge-sinuosity-table tbody th')).toHaveText('C1 + C2');
  await expect.poll(() => values(page, open)).not.toBeNull();
  const both = (await values(page, open))!;
  expect(await values(page, other)).toEqual(both);
  // (70° and 100° of the way round were drawn)
  expect(Math.abs(both.sharp! - (100 * 170) / 360)).toBeLessThan(3);
  await expect(cell(page, open, 'sharp')).toHaveText(`${both.sharp!.toFixed(0)}%`);
  const [joined, ...rest] = parseCsv((await exportFile(page, 'edge-sinuosity')).text);
  expect(rest).toEqual([]);
  expect(joined).toMatchObject({ curve_id: 'C1+C2', curve_type: 'edge', closed: 'false' });
  expect(Number(joined.length)).toBeCloseTo((await state(page)).curves.reduce((s, c) => s + curveLength(c), 0), 3);
  await page.locator('#app-mode-annotate').click();
  await draw(page, 0.97, [40, 90, 130], false);
  await page.keyboard.press('2');
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#edge-sinuosity-empty')).toHaveText(/^—\s*The curves overlap$/);

  await page.locator('#app-mode-annotate').click();
  const ring = await draw(page, 0.6, [0, 90, 180, 270]);
  await page.locator('#app-mode-measure').click();
  await page.locator(`#edge-measure-${ring}`).check();
  await expect(page.locator('#edge-sinuosity-empty')).toHaveCount(0);
  await expect(page.locator('#edge-sinuosity-table tbody tr')).toHaveCount(2);
  await expect(cell(page, open, 'waviness')).toHaveText(/^—\s*The curves overlap$/);
  await expect(cell(page, open, 'sharp')).toHaveCount(0);
  await expect.poll(() => values(page, ring)).not.toBeNull();
  const r = (await values(page, ring))!;
  expect(r.sharp!).toBeGreaterThan(90);
  await expect(cell(page, ring, 'waviness')).toHaveText(r.waviness!.toFixed(2));
  await expect(cell(page, ring, 'roughness')).toHaveText(r.roughness!.toFixed(2));
  await expect(cell(page, ring, 'sharp')).toHaveText(`${r.sharp!.toFixed(0)}%`);
  expect(pageErrors).toEqual([]);
});

test('pointing at a number draws the two lines it is measured between, and the blunt stretch faintly; they go with the pointer', async ({ page, pageErrors }) => {
  let id = '';
  await openHandaxe(page, (s) => (id = given(s, bluntEdge())));
  await expect(cell(page, id, 'waviness')).toHaveText('0.93');
  await expect(cell(page, id, 'roughness')).toHaveText('0.28');
  await expect(cell(page, id, 'sharp')).toHaveText('89%');
  await page.evaluate(() => window.lithicanalyst.view([0.3, -0.5, 1], [0, 1, 0]));
  const away = async () => {
    await page.mouse.move(300, 400);
    await expect.poll(() => shown(page)).toBeNull();
    expect((await page.evaluate(() => window.lithicanalyst.measureHint())).drawn).toEqual({ lines: 0, dots: 0, arcs: 0, faces: 0, patches: 0, labels: 0 });
    await expect(page.locator('.hint-label')).toHaveCount(0);
  };
  const cases = [
    ['waviness', '0.93%', ['low-blunt second 0.35', 'low second 1', 'high-blunt current 0.35', 'high current 1 value']],
    ['roughness', '0.28%', ['high-blunt second 0.35', 'high second 1', 'full-blunt current 0.35', 'full current 1 value']],
    ['sharp', '89%', ['edge-blunt current 0.35', 'edge current 1 value']],
  ] as const;
  for (const theme of ['light', 'dark'] as const) {
    if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
    await expect.poll(() => page.evaluate(() => window.lithicanalyst.theme())).toBe(theme);
    for (const [what, value, parts] of cases) {
      await cell(page, id, what).hover();
      await expect.poll(() => shown(page)).toBe(`sinuosity:${id}|${what}`);
      expect(await drawnLooks(page)).toEqual(parts);
      await expect(page.locator('.hint-label')).toHaveText(value);
      await nextFrames(page, 3);
      await page.screenshot({ path: `${SHOTS}/hint-${what}-${theme}.png` });
      await away();
    }
  }
  // fixed by a click; no longer measured, it goes
  await cell(page, id, 'waviness').click();
  await page.mouse.move(300, 400);
  await nextFrames(page, 3);
  expect(await shown(page)).toBe(`sinuosity:${id}|waviness`);
  await page.locator(`#edge-measure-${id}`).uncheck();
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.measureHint())).drawn!.lines).toBe(0);
  expect(pageErrors).toEqual([]);
});

test('the exports: a file of its own, more columns for the curves, the stations and the regions; a folder\'s summary has the same, and measures a piece not opened since', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  const annotate = (k: number, unit: string) => (s: ProjectStore) => {
    s.state.specimen.unit = unit as 'mm';
    given(s, bluntEdge().map((p) => p.map((x) => k * x) as Vec3));
    // its two faces, by a place at the top of each
    addRegion(s, [0.296 * k, 7.713 * k, 25.053 * k], 'cortex', null);
    addRegion(s, [0.816 * k, 3.327 * k, -20.149 * k], 'joint', null);
  };
  const half = mapped(bluntMesh(), (p) => p.map((x) => x / 2) as Vec3);
  await openHandaxe(page, annotate(1, 'mm'), inFolder('half.ply', half, annotate(0.5, '')));
  await addDistances(page, 'edge', [10]);
  await settled(page);

  const names = ['edge_sinuosity.csv', 'curves.csv', 'edge_angles.csv', 'regions.csv'] as const;
  await exportPiece(page, 'annotate', ['curves', 'regions'], ['axe_curves.csv', 'axe_regions.csv']);
  const own = await exportPiece(page, 'measure', ['edge-sinuosity', 'edge-angles'], ['axe_edge_sinuosity.csv', 'axe_edge_angles.csv']);
  expect((await own('axe_edge_sinuosity.csv')).split('\n')[0]).toBe('specimen_id,curve_id,curve_type,closed,length,extent,waviness_pct,roughness_pct,sharp_pct,unit');
  const one = Object.fromEntries(await Promise.all(names.map(async (n) => [n, parseCsv(await own(`axe_${n}`))]))) as Record<(typeof names)[number], Array<Record<string, string>>>;
  const near = (got: string, want: number, by: number) => expect(Math.abs(Number(got) - want), `${got}, not ${want}`).toBeLessThan(by);
  const [row] = one['edge_sinuosity.csv'];
  expect(row).toMatchObject({ specimen_id: 'axe', curve_id: 'C1', curve_type: 'core_edge', closed: 'true', unit: 'mm' });
  near(row.extent, 161.872, 0.01);
  near(row.waviness_pct, 0.92941, 1e-3);
  near(row.roughness_pct, 0.27827, 1e-3);
  near(row.sharp_pct, 88.9, 0.2);
  const points = one['curves.csv'];
  expect(points).toHaveLength(bluntEdge().length);
  expect(points.every((r) => Number(r.waviness) >= 0 && Number(r.roughness) >= 0 && /^(true|false)$/.test(r.sharp))).toBe(true);
  expect(new Set(points.map((r) => r.sharp)).size).toBe(2);
  // every station lies on the edge, the upper face on its left (the curve runs against the clock, seen from above), the lower one on its right
  const angles = one['edge_angles.csv'];
  expect(angles.length).toBeGreaterThan(1000);
  expect(new Set(angles.map((r) => `${r.region_left} ${r.region_right}`))).toEqual(new Set(['R1 R2']));
  const edge = bluntEdge();
  for (const r of angles.filter((_, i) => i % 60 === 0)) expect(Math.min(...edge.map((p) => Math.hypot(p[0] - Number(r.x), p[1] - Number(r.y), p[2] - Number(r.z))))).toBeLessThan(2);
  const [top, bottom] = one['regions.csv'];
  expect([Number(top.centroid_z) > 5, Number(bottom.centroid_z) < 0]).toEqual([true, true]);

  // the summary, both pieces: the first as exported by itself; the second at half the size, without a unit
  const file = await exportFolder(page);
  for (const [name, rows] of Object.entries(one)) {
    const all = parseCsv(await file(name)).map(({ annotator, ...r }) => (expect(annotator).toBe(''), r));
    expect(all.filter((r) => r.specimen_id === 'axe'), name).toEqual(rows);
  }
  const other = parseCsv(await file('edge_sinuosity.csv')).find((r) => r.specimen_id === 'half')!;
  near(other.extent, 161.872 / 2, 0.01);
  near(other.waviness_pct, 0.92941, 1e-3);
  near(other.roughness_pct, 0.27827, 1e-3);
  expect([other.sharp_pct, other.unit]).toEqual([row.sharp_pct, '']);
  const places = parseCsv(await file('regions.csv')).filter((r) => r.specimen_id === 'half');
  // (the curve comes from a file, its points not at vertices: a point as near to one triangle as to the next may be put on either, so a border can run round a triangle more)
  for (const k of ['centroid_x', 'centroid_y', 'centroid_z']) near(places[0][k], Number(top[k]) / 2, 0.01);
  const { parameters } = JSON.parse(await file('manifest.json'));
  expect(parameters.edgeSinuosity).toEqual({ SINUOSITY_POINTS: 1000, SINUOSITY_SMOOTH_POINTS: 11, LOW_HARMONICS: 4, HIGH_HARMONICS: 8, ALL_HARMONICS: 100, SHARP_LEAN: 0.35, SHARP_REACH: 0.02, RING_STEP_DEG: 2, RING_MIN_TURN_DEG: 90, BLUNT_RIM: 0.9, BLUNT_REACH: 0.1 });
  expect(parameters.stationRegion).toEqual({ STATION_SIDE_EDGES: 2, STATION_SIDE_SIZE_PCT: 1 });
  expect(pageErrors).toEqual([]);
});

/** The files of a model whose project was saved by a version of before the open edges: with its results (its surface: 123), and of its open curves none. */
function ofBefore(files: Record<string, Buffer>, name: string, mesh: Mesh): Record<string, Buffer> {
  const path = `LithicAnalyst/projects/${name}.lithicanalyst.json`;
  const st = parseProjectFile(JSON.parse(files[path].toString()));
  const base = surfaceMeasures(mesh.positions, mesh.index), { auto } = autoMeasurements(mesh.positions, base);
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
  const file = JSON.parse(JSON.stringify(serializeProject(st, version, { measurements: { ...auto, surfaceArea: 123 }, vertices: base.vertices })));
  file.derived.edgeSinuosity = { parameters: { SINUOSITY_POINTS: 1000 }, curves: st.curves.map((c) => ({ curveId: c.id, extent: null, waviness: null, roughness: null, sharp: null, empty: 'not_closed', stretches: [] })) };
  const none = { volume: 'no_source', area: 'no_source', shape: 'no_source', deviation: 'no_source' };
  file.derived.symmetry = { parameters: {}, refs: st.symmetry.map((r) => ({ id: r.id, plane: null, reasons: none })) };
  return { ...files, [path]: Buffer.from(JSON.stringify(file)) };
}

test('a core: an edge drawn open has its values and parts a symmetry reference\'s sides, and what was filled in is drawn faintly', async ({ page, pageErrors }) => {
  await openApp(page, 'core');
  await loadMesh(page, biconePly());
  const id = await draw(page, 0.97, [0, 60, 120, 180, 240], false);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('core_edge');
  await page.locator('#app-mode-measure').click();
  await expect.poll(() => values(page, id)).not.toBeNull();
  const r = (await values(page, id))!;
  expect(Math.abs(r.sharp! - (100 * 240) / 360)).toBeLessThan(3);
  await expect(cell(page, id, 'waviness')).toHaveText(r.waviness!.toFixed(2));
  await expect(cell(page, id, 'roughness')).toHaveText(r.roughness!.toFixed(2));

  // offered as it is, and its two sides are the two cones (the upper one 8 high, the lower one 5)
  await page.locator('#symmetry-add').click();
  await expect(page.locator('#symmetry-add-menu .menu-group')).toHaveText(['Curves', 'Mid-planes of the frames']);
  await page.locator(`#symmetry-add-curve-${id}`).click();
  const [v] = await symmetries(page, 1);
  expect(Math.abs(v.volumeSymmetry! - T4.lower / T4.upper)).toBeLessThan(0.02);
  expect(v.areaSymmetry!).toBeGreaterThan(0.95);
  expect(v.shapeSymmetry!).toBeGreaterThan(0.6);
  for (const what of ['volume', 'area', 'shape'] as const) await expect(page.locator(`#symmetry-${what}`)).toHaveText(v[`${what}Symmetry`]!.toFixed(3));

  await cell(page, id, 'waviness').hover();
  await expect.poll(() => shown(page)).toBe(`sinuosity:${id}|waviness`);
  expect(await drawnLooks(page)).toEqual(['low-blunt second 0.35', 'low second 1', 'high-blunt current 0.35', 'high current 1 value']);
  await page.locator('#symmetry-volume-cell').hover();
  await expect.poll(() => shown(page)).toMatch(/^symmetry:.*\|volume$/);
  expect(await drawnLooks(page)).toEqual(expect.arrayContaining(['symmetry-curve-filled current 0.35', 'symmetry-curve current 1']));

  // carried on by hand until less is left out: both go by the longer line
  await page.locator('#app-mode-annotate').click();
  const more = await draw(page, 0.97, [255, 290, 330], false);
  await page.keyboard.press('2');
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#edge-sinuosity-table tbody th')).toHaveText('C1 + C2');
  await expect.poll(async () => Math.abs((await values(page, more))!.sharp! - (100 * 315) / 360)).toBeLessThan(3);
  await expect(page.locator('#symmetry-list li .arrow-meta')).toHaveText(['C1 + C2']);
  const [longer] = await symmetries(page, 1);
  expect(Math.abs(longer.volumeSymmetry! - T4.lower / T4.upper)).toBeLessThan(0.02);
  // the first piece deleted: the reference goes on with the other, which alone is too short
  await page.locator('#app-mode-annotate').click();
  await page.locator('#curve-list li').first().click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#symmetry-list li .arrow-meta')).toHaveText(['C2']);
  await expect(page.locator('#edge-sinuosity-empty')).toHaveText(/Too short to go round the edge$/);
  await page.locator('#symmetry-list li').first().click();
  await expect(page.locator('#sec-symmetry')).toContainText('Too short to go round the edge');
  await page.keyboard.press('Control+z');
  await expect(page.locator('#symmetry-list li .arrow-meta')).toHaveText(['C1 + C2']);
  expect(await symmetries(page, 1)).toEqual([longer]);
  expect(pageErrors).toEqual([]);
});

test('an edge in two pieces, its blunt part left out: one row and one reference; the folder\'s summary has the page\'s values, and new ones for a piece whose file has those of before', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  const line = bluntLine('blunt-open'), n = line.length;
  let ids: string[] = [];
  // the second runs against the first; the reference is on the second
  const annotate = (k: number) => (s: ProjectStore) => {
    const at = (p: Vec3): Vec3 => [k * p[0], k * p[1], k * p[2]];
    ids = [given(s, line.slice(0, Math.floor(0.5 * n)).map(at), false), given(s, line.slice(Math.floor(0.6 * n)).reverse().map(at), false)];
    addSymmetry(s, { kind: 'curve', curveId: ids[1] }, [0, 0, 1]);
  };
  const half = mapped(bluntMesh(), (p) => p.map((x) => x / 2) as Vec3);
  const other = ofBefore(inFolder('half.ply', half, annotate(0.5)), 'half.ply', half);
  // (the model opened has such a file as well)
  await mockFolder(page, 'axes', { ...ofBefore(inFolder('axe.ply', bluntMesh(), annotate(1)), 'axe.ply', bluntMesh()), ...other });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('axe.ply');
  await page.locator('#app-mode-measure').click();
  await settled(page);
  const [one, two] = ids;

  await expect(page.locator('#edge-sinuosity-table tbody th')).toHaveText(['C1 + C2']);
  await expect(cell(page, one, 'waviness')).toHaveText('0.88');
  await expect(cell(page, one, 'roughness')).toHaveText('0.29');
  await expect(cell(page, one, 'sharp')).toHaveText('80%');
  expect(await values(page, two)).toEqual(await values(page, one));
  await expect(page.locator('#symmetry-list li .arrow-meta')).toHaveText(['C1 + C2']);
  await page.locator('#symmetry-add').click();
  await expect(page.locator('#symmetry-add-menu .menu-item')).toHaveText(['C1 + C2', 'Specimen X', 'Specimen Y', 'Specimen Z']);
  await page.keyboard.press('Escape');
  await page.locator('#symmetry-list li').first().click();
  await expect(page.locator('#symmetry-source')).toHaveValue(`curve:${one}`);
  const [v] = await symmetries(page, 1);
  expect(v.volumeSymmetry!).toBeGreaterThan(0.6);

  // pointed at, and coloured by the reference: the whole line, where it was filled in faint
  await page.evaluate(() => window.lithicanalyst.view([0.3, -0.5, 1], [0, 1, 0]));
  await cell(page, one, 'waviness').hover();
  await expect.poll(() => shown(page)).toBe(`sinuosity:${one}|waviness`);
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/open-waviness.png` });
  for (const what of ['volume', 'shape'] as const) {
    await page.locator(`#symmetry-${what}-cell`).hover();
    await expect.poll(() => shown(page)).toMatch(new RegExp(`^symmetry:.*\\|${what}$`));
    expect(await drawnLooks(page)).toEqual(expect.arrayContaining(['symmetry-curve-filled current 0.35', 'symmetry-curve current 1']));
    await nextFrames(page, 3);
    await page.screenshot({ path: `${SHOTS}/open-symmetry-${what}.png` });
  }
  await page.mouse.move(300, 400);
  const line_ = async () => (await page.evaluate(() => window.lithicanalyst.symmetryShading())).line.map((l) => `${l.part} ${l.opacity}`);
  expect(await line_()).toEqual([]);
  await displayPanel(page);
  await page.locator('#shading-symmetry').click();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.symmetryShading().colored), { timeout: 60_000 }).toBe(true);
  await expect.poll(line_).toEqual(['symmetry-curve-filled 0.35', 'symmetry-curve 1']);
  await page.keyboard.press('Escape');
  await nextFrames(page, 3);
  await page.screenshot({ path: `${SHOTS}/open-shading.png` });
  await page.locator('#symmetry-list li .row-eye').first().uncheck();
  await expect.poll(line_).toEqual([]);
  await page.locator('#symmetry-list li .row-eye').first().check();
  await expect.poll(line_).toHaveLength(2);

  // the piece's own files and the folder's
  await exportPiece(page, 'annotate', ['curves'], ['axe_curves.csv']);
  const own = await exportPiece(page, 'measure', ['edge-sinuosity', 'symmetry'], ['axe_edge_sinuosity.csv', 'axe_symmetry.csv']);
  const file = await exportFolder(page);
  const rows: Record<string, Array<Record<string, string>>> = {};
  for (const name of ['edge_sinuosity.csv', 'symmetry.csv', 'curves.csv']) {
    rows[name] = parseCsv(await file(name)).map(({ annotator, ...r }) => (expect(annotator).toBe(''), r));
    expect(rows[name].filter((r) => r.specimen_id === 'axe'), name).toEqual(parseCsv(await own(`axe_${name}`)));
  }
  const near = (got: string, want: string | number, by: number) => expect(Math.abs(Number(got) - Number(want)), `${got}, not ${want}`).toBeLessThan(by);
  const [winds, windsHalf] = rows['edge_sinuosity.csv'];
  expect(winds).toMatchObject({ specimen_id: 'axe', curve_id: 'C1+C2', curve_type: 'core_edge', closed: 'false', sharp_pct: '79.8' });
  near(winds.waviness_pct, 0.881875, 1e-3);
  near(winds.roughness_pct, 0.29492, 1e-3);
  expect(windsHalf).toMatchObject({ specimen_id: 'half', curve_id: 'C1+C2' });
  for (const k of ['waviness_pct', 'roughness_pct', 'sharp_pct']) near(windsHalf[k], winds[k], 0.2);
  near(windsHalf.extent, Number(winds.extent) / 2, 0.01);
  const [sides, sidesHalf] = rows['symmetry.csv'];
  expect([sides.source, sides.source_id, sidesHalf.source_id]).toEqual(['curve', 'C1+C2', 'C1+C2']);
  near(sides.volume_symmetry, v.volumeSymmetry!, 1e-5);
  for (const k of ['volume_symmetry', 'area_symmetry', 'shape_symmetry']) near(sidesHalf[k], sides[k], 0.01);
  // both curves have their points' values
  expect(rows['curves.csv'].every((r) => Number(r.waviness) >= 0 && r.waviness !== '' && /^(true|false)$/.test(r.sharp))).toBe(true);
  // (what else its file has stands)
  expect(parseCsv(await file('measurements.csv')).filter((r) => r.specimen_id === 'half').map((r) => r.surface_area ?? r.value)).toContain('123');
  expect(pageErrors).toEqual([]);
});

test('the card fits, in both languages and both themes: numbers, an edge too short to go round, one with no sharp part, one in many pieces', async ({ page, pageErrors }) => {
  const ids: string[] = [];
  await openHandaxe(page, (s) => {
    ids.push(given(s, bluntEdge()), given(s, bluntEdge().slice(0, 40), false));
    // round its waist, square to its length: the surface stands up along all of it
    ids.push(given(s, Array.from({ length: 120 }, (_, i): Vec3 => [50 * Math.cos((Math.PI * i) / 60), 5, 24 * Math.sin((Math.PI * i) / 60) + 2])));
    // six pieces of an edge of another type
    const pieces = Array.from({ length: 6 }, (_, k) => given(s, bluntLine('blunt-open').slice(34 * k, 34 * k + 25), false));
    for (const id of pieces) {
      setCurveAttribute(s, id, 'type', 'rim');
      setCurveEdgeAngle(s, id, true);
    }
    ids.push(pieces[0]);
  });
  const reasons = { en: ['Too short to go round the edge', 'No sharp part'], zh: ['曲线太短，补不成一圈', '没有锋利的部分'] };
  const titles = { en: 'Edge sinuosity', zh: '刃缘起伏' };
  for (const lang of ['en', 'zh'] as const) {
    if (lang === 'zh') {
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
    }
    await expect(card(page).locator('.panel-title')).toHaveText(titles[lang]);
    await expect(cell(page, ids[0], 'waviness')).toHaveText('0.93');
    await expect(cell(page, ids[1], 'waviness')).toContainText(reasons[lang][0]);
    await expect(cell(page, ids[2], 'waviness')).toContainText(reasons[lang][1]);
    await expect(cell(page, ids[2], 'sharp')).toHaveText('0%');
    await expect(card(page).locator('tbody th').last()).toHaveText('C4 + C5 + C6 + C7 + C8 + C9');
    await expect(cell(page, ids[3], 'waviness')).toHaveText(/^\d\.\d\d$/);
    for (const theme of ['light', 'dark'] as const) {
      if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
      await expect.poll(() => page.evaluate(() => window.lithicanalyst.theme())).toBe(theme);
      const out = await card(page).evaluate((e) => {
        const box = e.getBoundingClientRect();
        return [...e.querySelectorAll<HTMLElement>('.panel-title, table, th, td, td *')]
          .filter((x) => x.getClientRects().length)
          .filter((x) => {
            const b = x.getBoundingClientRect();
            return b.right > box.right + 0.5 || b.left < box.left - 0.5 || (x.clientWidth > 0 && x.scrollWidth > x.clientWidth + 1);
          })
          .map((x) => `${x.tagName} ${x.textContent}`);
      });
      expect(out, `${lang} ${theme}`).toEqual([]);
      // a reason takes one line, as the numbers do
      const heights = await card(page).locator('tbody tr').evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)));
      const many = heights.pop()!;
      expect(Math.max(...heights) - Math.min(...heights), `${lang} ${theme}: ${heights}`).toBeLessThanOrEqual(1);
      // six pieces go on to further lines, at least two to a line, and the row is as high as they need: none is left out. How many
      // lines depends on the system: where letters take whole pixels, as on GitHub's Ubuntu, they are wider, and it is one more
      const name = await card(page).locator('tbody th').last().evaluate((th) => {
        const row = th.closest('tr')!.getBoundingClientRect(), lines = [...th.querySelector('.mono')!.getClientRects()];
        return { lines: lines.length, line: parseFloat(getComputedStyle(th).lineHeight), inside: lines.every((r) => r.top >= row.top && r.bottom <= row.bottom) };
      });
      expect([2, 3], `${lang} ${theme}`).toContain(name.lines);
      expect(name.inside, `${lang} ${theme}`).toBe(true);
      expect(Math.abs(many - heights[0] - (name.lines - 1) * name.line), `${lang} ${theme}: ${heights}, ${many} of ${name.lines} lines`).toBeLessThanOrEqual(1);
      expect(await page.locator('#sidebar').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await card(page).screenshot({ path: `${SHOTS}/card-${lang}-${theme}.png` });
    }
  }
  expect(pageErrors).toEqual([]);
});
