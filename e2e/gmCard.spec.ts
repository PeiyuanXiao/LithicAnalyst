import type { Page } from '@playwright/test';
import { addCurve, addLandmark, addRegion, setCurveAttribute, setSpecimenType } from '../src/core/actions';
import { frameAxes } from '../src/core/frame';
import { bicone, mapped } from '../tests/meshes';
import { boxPly, HANDAXE, handaxePly, handaxePoint, type Vec3 } from './fixtures/meshes';
import { inFolder } from './projectFiles';
import { curveClick, exportAvailable, exportFolder, exportZip, expect, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, settled, state, test, toScreen, unfold } from './helpers';

/** The GM card (stages 34m.4 to 34m.6): what is asked for in the first layer, by a grid in the specimen frame or by lists one specimen's own annotations give. */
const gm = (page: Page) => page.evaluate(() => window.lithicanalyst.gm());
const lists = async (page: Page) => (await state(page)).gm;
const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
const missing = (page: Page) => page.locator('#gm-missing li');
const total = (rows: number, cols: number) => 2 * rows * cols + 2 * rows + 2 * cols;
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

const shape = (points: Vec3[], closed: boolean) => ({ anchors: points, points, anchorIndex: points.map((_, i) => i), closed });
const SEG = 48;
/** A core like a flattened double cone: two landmarks at the ends of its edge, a crest from one to the other over its upper side, two regions on that side and one on the other. */
function core(name: string, r: number, up: number, down: number, more: (s: Parameters<Parameters<typeof inFolder>[2]>[0]) => void = () => {}): Record<string, Buffer> {
  const f = (p: Vec3): Vec3 => [p[0], 0.8 * p[1], p[2]];
  const at = (j: number, k: number, side = 1): Vec3 => f([r * k * Math.cos((2 * Math.PI * j) / SEG), r * k * Math.sin((2 * Math.PI * j) / SEG), side > 0 ? up * (1 - k) : -down * (1 - k)]);
  const rim = Array.from({ length: SEG }, (_, j) => at(j, 1));
  return inFolder(name, mapped(bicone(r, up, down, SEG, 8), f), (s) => {
    setSpecimenType(s, 'core');
    addLandmark(s, rim[0], 'tip');
    addLandmark(s, rim[SEG / 2], 'base');
    setCurveAttribute(s, addCurve(s, shape(rim, true)).id, 'type', 'core_edge');
    setCurveAttribute(s, addCurve(s, shape([...[1, 0.75, 0.5, 0.25].map((k) => at(0, k)), f([0, 0, up]), ...[0.25, 0.5, 0.75, 1].map((k) => at(SEG / 2, k))], false)).id, 'type', 'crest');
    addRegion(s, at(SEG / 4, 0.5), 'scar', null);
    addRegion(s, at((3 * SEG) / 4, 0.5), 'cortex', null);
    addRegion(s, at(3, 0.5, -1), 'joint', null);
    more(s);
  });
}
/** 2 landmarks; 18 points of each curve between its ends (a closed one begins and ends at its start); 100 on each region. */
const POINTS = 2 + 18 + 18 + 300;

test('a core by the grid: why there is none without a frame; with one, points from it alone; their number; the lists wait for the way back', async ({ page, pageErrors }) => {
  await openApp(page, 'core');
  await loadMesh(page, handaxePly());
  await openSection(page, 'gm');
  await unfold(page, 'gm-more');
  await page.locator('#gm-add-patch').click();
  await page.locator('#gm-patch-0-count').fill('77');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await lists(page)).patches.map((p) => p.count)).toEqual([77]);
  const before = await lists(page);

  await page.locator('#gm-core-method-grid').click();
  await expect(missing(page)).toHaveText(['No specimen frame']);
  await expect(page.locator('#gm-frame-from-normals')).toBeVisible();
  for (const id of ['gm-core-grid', 'gm-parts', 'gm-more', 'gm-show', 'gm-use-this', 'gm-total', 'gm-incomplete']) await expect(page.locator(`#${id}`)).toBeHidden();
  expect(await exportAvailable(page, 'gm')).toBe(false);

  await page.locator('#gm-frame-from-normals').click();
  await expect.poll(async () => (await gm(page))?.rows.length ?? 0).toBe(total(16, 16));
  expect(total(16, 16)).toBe(576);
  expect((await gm(page))!.complete).toBe(true);
  await expect(page.locator('#gm-total')).toContainText('576');
  await expect(page.locator('#gm-total-badge')).toHaveText('576');
  await expect(missing(page)).toHaveCount(0);
  await expect(page.locator('#gm-frame-from-normals')).toBeHidden();
  await expect(page.locator('#gm-frame-checked')).toHaveText('To check');
  await expect(page.locator('#gm-frame-evidence')).toContainText('Convexity difference');
  // every point is a landmark of its own: on the model's faces and round its outline
  let r = (await gm(page))!;
  expect(new Set(r.rows.map((x) => x.kind))).toEqual(new Set(['fixed']));
  expect(r.curves).toEqual([]);
  expect(r.surfaces).toEqual([]);
  const mean = (set: string) => {
    const p = r.rows.filter((x) => x.setId === set).map((x) => dot(x.point, HANDAXE.front));
    return p.reduce((s, v) => s + v, 0) / p.length;
  };
  expect(mean('front')).toBeGreaterThan(mean('back') + 10);
  await page.locator('#gm-show').check();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.gmDrawn())).toMatchObject({ shown: true, points: 576 });

  // the other face in front: the names go with it
  await page.locator('#gm-frame-front-less').click();
  await expect.poll(async () => dot(frameAxes((await state(page)).specimen.frame!.matrix).z, HANDAXE.front)).toBeLessThan(-0.99);
  await settled(page);
  r = (await gm(page))!;
  expect(mean('front')).toBeLessThan(mean('back') - 10);
  await page.keyboard.press('ControlOrMeta+z');

  // finer
  for (const id of ['#gm-core-rows', '#gm-core-cols']) {
    await page.locator(id).fill('25');
    await page.keyboard.press('Enter');
  }
  await expect.poll(async () => (await gm(page))?.rows.length ?? 0).toBe(total(25, 25));
  await expect(page.locator('#gm-total')).toContainText(total(25, 25).toLocaleString('en-US'));
  const files = await exportZip(page, 'gm');
  expect(Object.keys(files)).toEqual(['gm/handaxe_gm_landmarks.csv', 'gm/handaxe_gm_land_pairs.csv']);
  const rows = parseCsv(files['gm/handaxe_gm_landmarks.csv']);
  expect(rows).toHaveLength(total(25, 25));
  expect(rows[0]).toMatchObject({ name: 'front_1_1', kind: 'fixed', set_id: 'front', row: '1', col: '1' });

  // back: the lists as they were; and again the grid with its numbers
  await page.locator('#gm-core-method-template').click();
  expect((await lists(page)).patches).toEqual(before.patches);
  await expect(page.locator('#gm-patch-0-count')).toHaveValue('77');
  await expect(page.locator('#gm-core-grid')).toBeHidden();
  await page.locator('#gm-core-method-grid').click();
  await expect(page.locator('#gm-core-rows')).toHaveValue('25');
  expect(pageErrors).toEqual([]);
});

test('Enter while annotating with the grid: a curve being drawn ends first, then the frame is right; not by a template', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, handaxePly());
  await openSection(page, 'gm');
  const checked = async () => (await state(page)).specimen.frame?.checked ?? null;
  await page.locator('#gm-core-method-grid').click();
  await page.locator('#gm-frame-from-normals').click();
  await expect.poll(checked).toBe(false);
  await page.locator('#gm-core-method-template').click();
  await page.keyboard.press('v');
  await page.keyboard.press('Enter');
  expect(await checked()).toBe(false);
  await page.locator('#gm-core-method-grid').click();

  await page.evaluate(([z, y]) => window.lithicanalyst.view(z, y), [HANDAXE.front, HANDAXE.tip]);
  await nextFrames(page);
  await page.keyboard.press('p');
  for (const [x, y] of [[-10, -10], [0, 5], [10, 10]]) await curveClick(page, await toScreen(page, handaxePoint(x, y, 12)), { shift: true });
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
  expect(await checked()).toBe(false);
  await page.keyboard.press('v');
  await page.keyboard.press('Enter');
  await expect.poll(checked).toBe(true);
  await expect(page.locator('#gm-frame-checked')).toHaveText('Checked');
});

test('one core as the template: its own annotations fill the lists in one step; the next has every point; replaced only when that is meant', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  await mockFolder(page, 'dig', {
    ...core('a.ply', 30, 8, 5, (s) => {
      for (const x of [5, 6]) addLandmark(s, [x, 4, 6], 'twice');
    }),
    ...core('b.ply', 33, 7, 6),
  });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a.ply');
  await settled(page);
  await openSection(page, 'gm');
  // nothing yet: one button
  for (const id of ['gm-parts', 'gm-total', 'gm-show', 'gm-missing', 'gm-left-out']) await expect(page.locator(`#${id}`)).toBeHidden();
  const empty = await lists(page);
  await page.locator('#gm-use-this').click();
  await expect.poll(async () => (await gm(page))?.complete ?? false).toBe(true);
  const made = await lists(page);
  expect(made.landmarks).toEqual([{ on: true, name: 'tip' }, { on: true, name: 'base' }]);
  expect(made.curves).toEqual([
    // (which way round: a region that lies on one side of it alone)
    { on: true, curveType: 'core_edge', count: 20, closed: true, start: 'tip', via: '', leftRegion: 'scar' },
    { on: true, curveType: 'crest', count: 20, start: 'tip', end: 'base' },
  ]);
  expect(made.patches).toEqual([{ on: true, regionType: 'scar', count: 100 }, { on: true, regionType: 'cortex', count: 100 }, { on: true, regionType: 'joint', count: 100 }]);
  expect(made.template).toMatchObject({ file: 'a.ply', seed: 1 });
  expect((await gm(page))!.rows.length).toBe(POINTS);

  // the first layer: each with its number, ticked; what is there more than once is named
  await expect(page.locator('#gm-parts .gm-part')).toHaveCount(7);
  await expect(page.locator('#gm-count-curve-0')).toHaveText('20');
  await expect(page.locator('#gm-count-patch-2')).toHaveText('100');
  await expect(page.locator('#gm-left-out')).toHaveText('Not listed: twice ×2 (more than one)');
  await expect(page.locator('#gm-more')).not.toHaveAttribute('open');
  await expect(page.locator('#gm-use-this')).toBeHidden();
  // one step
  await page.locator('#btn-undo').click();
  expect(await lists(page)).toEqual(empty);
  await expect(page.locator('#gm-use-this')).toBeVisible();
  await page.locator('#btn-redo').click();
  await expect.poll(async () => (await gm(page))?.complete ?? false).toBe(true);
  expect(await lists(page)).toEqual(made);
  // left out without being taken from the list: it is neither made nor missed, and comes back as it was
  await page.locator('#gm-patch-2-on').uncheck();
  await expect.poll(async () => (await gm(page))?.rows.length).toBe(POINTS - 100);
  expect((await gm(page))!.complete).toBe(true);
  await page.locator('#gm-patch-2-on').check();
  await expect.poll(async () => (await gm(page))?.rows.length).toBe(POINTS);

  // the next one: whole, with no more done to it
  await page.locator('#workspace-next').click();
  await expect.poll(() => meshName(page)).toBe('b.ply');
  await expect.poll(async () => (await gm(page))?.complete ?? false).toBe(true);
  expect((await gm(page))!.rows.length).toBe(POINTS);
  expect((await gm(page))!.flagged).toEqual([]);
  await expect(page.locator('#gm-left-out')).toBeHidden();
  const file = await exportFolder(page);
  const rows = parseCsv(await file('gm/gm_landmarks.csv'));
  for (const id of ['a', 'b']) expect(rows.filter((r) => r.specimen_id === id)).toHaveLength(POINTS);
  expect(JSON.parse(await file('manifest.json')).gmIncomplete).toEqual([]);

  // this one instead: asked first
  await unfold(page, 'gm-more');
  await page.locator('#gm-use-this').click();
  await expect(page.locator('.modal')).toContainText('Replace the configuration?');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  expect(await lists(page)).toEqual(made);
  await page.locator('#gm-use-this').click();
  await page.locator('.modal .btn-primary').click();
  await expect.poll(async () => (await lists(page)).template?.file).toBe('b.ply');
  expect((await lists(page)).patches).toEqual(made.patches);
  await page.locator('#btn-undo').click();
  expect(await lists(page)).toEqual(made);
  expect(pageErrors).toEqual([]);
});

test('nothing to list: the button says so', async ({ page }) => {
  await openApp(page, 'generic');
  await loadMesh(page, boxPly());
  await openSection(page, 'gm');
  await expect(page.locator('#gm-use-this')).toBeDisabled();
  await page.locator('#gm-use-this').hover({ force: true });
  await expect(page.locator('.tip')).toContainText('No landmark, curve or region to list');
});

for (const [lang, theme] of [['en', 'light'], ['zh', 'dark'], ['en', 'dark'], ['zh', 'light']] as const)
  test(`the orientation and GM cards in ${lang}, ${theme}: nothing runs over`, async ({ page }) => {
    const own = 'a surface worked over by water and frost, seen under low light';
    await mockFolder(page, 'dig', core('a.ply', 30, 8, 5, (s) => addRegion(s, [22, 0, -1.2], own, null)));
    await openApp(page, 'core');
    await openMockFolder(page);
    await expect.poll(() => meshName(page)).toBe('a.ply');
    await settled(page);
    if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
    if (lang === 'zh') {
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
    }
    /** What runs over the card's sides, or is cut off without the ellipsis that says so (a label for screen readers alone is a pixel wide): the sidebar as it is, and as narrow as it can be drawn. */
    const over = (card: string) =>
      page.locator(card).evaluate((el) => {
        const main = document.querySelector('.sidebar-resizer')!.parentElement!;
        const at = (width: number | null) => {
          if (width) main.style.setProperty('--sidebar-w', `${width}px`);
          const box = el.getBoundingClientRect();
          const out = [...el.querySelectorAll<HTMLElement>('*')]
            .filter((e) => e.offsetParent && (e.getBoundingClientRect().right > box.right + 0.5 || e.getBoundingClientRect().left < box.left - 0.5 || (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 1 && !['SELECT', 'INPUT'].includes(e.tagName) && getComputedStyle(e).textOverflow !== 'ellipsis' && getComputedStyle(e).display !== 'inline')))
            .map((e) => `${width ?? ''} ${e.id || e.className}: ${e.scrollWidth} in ${e.clientWidth}`);
          main.style.removeProperty('--sidebar-w');
          return out;
        };
        return [...at(null), ...at(300)];
      });
    await openSection(page, 'gm');
    expect(await over('#sec-gm')).toEqual([]);
    await page.locator('#gm-use-this').click();
    await expect.poll(async () => (await gm(page))?.rows.length ?? 0).toBeGreaterThan(POINTS);
    expect(await over('#sec-gm')).toEqual([]);
    await unfold(page, 'gm-more');
    expect(await over('#sec-gm')).toEqual([]);
    await page.locator('#gm-core-method-grid').click();
    expect(await over('#sec-gm')).toEqual([]);
    await page.locator('#gm-frame-from-normals').click();
    await expect.poll(async () => (await gm(page))?.rows.length ?? 0).toBe(576);
    expect(await over('#sec-gm')).toEqual([]);
    await page.locator('#app-mode-present').click();
    await openSection(page, 'orientation');
    await unfold(page, 'frame-turning');
    expect(await over('#sec-orientation')).toEqual([]);
    await page.locator('#frame-from-view').click();
    expect(await over('#sec-orientation')).toEqual([]);
  });
