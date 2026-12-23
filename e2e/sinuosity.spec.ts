import type { Page } from '@playwright/test';
import { addCurve, addRegion } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { bicone, mapped } from '../tests/meshes';
import { bluntEdge, bluntMesh } from '../tests/sinuosity/files';
import { T4, toBinaryPly, type MeshFile, type Vec3 } from './fixtures/meshes';
import { addDistances, closeDraftToward, curveClick, expect, exportAvailable, exported, exportFile, exportFolder, folderText, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, parseCsv, setUnit, settled, state, test, toScreen } from './helpers';
import { inFolder } from './projectFiles';

/** Stage 34p: how a closed edge winds, its waviness and its roughness. */

const SHOTS = 'test-results/34p';
/** The bicone of the edge angles in smaller triangles: some of its vertices lie beside its edge, not only on it. */
const biconePly = (): MeshFile => ({ name: 't4.ply', mimeType: 'application/octet-stream', buffer: toBinaryPly(bicone(T4.radius, T4.upper, T4.lower, 160, 36)) });

const card = (page: Page) => page.locator('#sec-edge-sinuosity');
const values = (page: Page, id: string) => page.evaluate((c) => window.lithicanalyst.edgeSinuosity(c), id);
const cell = (page: Page, id: string, what: 'waviness' | 'roughness' | 'sharp') => page.locator(`#sinuosity-${id}-${what}`);
const shown = (page: Page) => page.evaluate(() => window.lithicanalyst.measureHint().key);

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

test('a flake: an edge that is not closed says so; with a closed one beside it, in its row', async ({ page, pageErrors }) => {
  await openApp(page, 'flake');
  await loadMesh(page, biconePly());
  const open = await draw(page, 0.97, [0, 60, 120], false);
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#edge-sinuosity-empty')).toHaveText(/^—\s*The curve is not closed$/);
  await expect(page.locator('#edge-sinuosity-table')).toHaveCount(0);
  const [row] = parseCsv((await exportFile(page, 'edge-sinuosity')).text);
  expect(row).toMatchObject({ curve_id: 'C1', curve_type: 'edge', extent: '', waviness_pct: '', roughness_pct: '', sharp_pct: '' });
  expect(Number(row.length)).toBeGreaterThan(60);

  await page.locator('#app-mode-annotate').click();
  const ring = await draw(page, 0.6, [0, 90, 180, 270]);
  await page.locator('#app-mode-measure').click();
  await page.locator(`#edge-measure-${ring}`).check();
  await expect(page.locator('#edge-sinuosity-empty')).toHaveCount(0);
  await expect(page.locator('#edge-sinuosity-table tbody tr')).toHaveCount(2);
  await expect(cell(page, open, 'waviness')).toHaveText(/^—\s*The curve is not closed$/);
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
  const looks = async () => (await page.evaluate(() => window.lithicanalyst.measureHint().looks))!.map((l) => `${l.part} ${l.role} ${l.opacity}${l.label ? ' value' : ''}`);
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
      expect(await looks()).toEqual(parts);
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
  expect((await own('axe_edge_sinuosity.csv')).split('\n')[0]).toBe('specimen_id,curve_id,curve_type,length,extent,waviness_pct,roughness_pct,sharp_pct,unit');
  const one = Object.fromEntries(await Promise.all(names.map(async (n) => [n, parseCsv(await own(`axe_${n}`))]))) as Record<(typeof names)[number], Array<Record<string, string>>>;
  const near = (got: string, want: number, by: number) => expect(Math.abs(Number(got) - want), `${got}, not ${want}`).toBeLessThan(by);
  const [row] = one['edge_sinuosity.csv'];
  expect(row).toMatchObject({ specimen_id: 'axe', curve_id: 'C1', curve_type: 'core_edge', unit: 'mm' });
  near(row.extent, 161.872, 0.01);
  near(row.waviness_pct, 0.92714, 1e-3);
  near(row.roughness_pct, 0.27953, 1e-3);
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
  near(other.waviness_pct, 0.92714, 1e-3);
  near(other.roughness_pct, 0.27953, 1e-3);
  expect([other.sharp_pct, other.unit]).toEqual([row.sharp_pct, '']);
  const places = parseCsv(await file('regions.csv')).filter((r) => r.specimen_id === 'half');
  // (the curve comes from a file, its points not at vertices: a point as near to one triangle as to the next may be put on either, so a border can run round a triangle more)
  for (const k of ['centroid_x', 'centroid_y', 'centroid_z']) near(places[0][k], Number(top[k]) / 2, 0.01);
  const { parameters } = JSON.parse(await file('manifest.json'));
  expect(parameters.edgeSinuosity).toEqual({ SINUOSITY_POINTS: 1000, SINUOSITY_SMOOTH_POINTS: 11, LOW_HARMONICS: 4, HIGH_HARMONICS: 8, ALL_HARMONICS: 100, SHARP_LEAN: 0.35, SHARP_REACH: 0.02 });
  expect(parameters.stationRegion).toEqual({ STATION_SIDE_EDGES: 2, STATION_SIDE_SIZE_PCT: 1 });
  expect(pageErrors).toEqual([]);
});

test('the card fits, in both languages and both themes: numbers, an edge that is open, one with no sharp part', async ({ page, pageErrors }) => {
  const ids: string[] = [];
  await openHandaxe(page, (s) => {
    ids.push(given(s, bluntEdge()), given(s, bluntEdge().slice(0, 60), false));
    // round its waist, square to its length: the surface stands up along all of it
    ids.push(given(s, Array.from({ length: 120 }, (_, i): Vec3 => [50 * Math.cos((Math.PI * i) / 60), 5, 24 * Math.sin((Math.PI * i) / 60) + 2])));
  });
  const reasons = { en: ['The curve is not closed', 'No sharp part'], zh: ['曲线未闭合', '没有锋利的部分'] };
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
      expect(Math.max(...heights) - Math.min(...heights), `${lang} ${theme}: ${heights}`).toBeLessThanOrEqual(1);
      expect(await page.locator('#sidebar').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
      await card(page).screenshot({ path: `${SHOTS}/card-${lang}-${theme}.png` });
    }
  }
  expect(pageErrors).toEqual([]);
});
