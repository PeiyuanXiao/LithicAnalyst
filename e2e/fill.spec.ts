import type { Page } from '@playwright/test';
import { addRegion, setCurveAttribute } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { arrowOf, byHand, curveOf, drawRidges, lengthsOf, numbers, penOn } from '../tests/drawing';
import { discoid, sphere, type Discoid } from '../tests/meshes';
import { t8Dorsal, toBinaryPly, type Vec3 } from './fixtures/meshes';
import { curveClick, dist, dragArrow, expect, loadMesh, mockFolder, openApp, openMockFolder, openSection, parseCsv, settled, specimenPanel, state, test, toScreen, viewFromTop } from './helpers';
import { inFolder } from './projectFiles';
import { look } from './retouchSetup';
import { openT8 } from './t8Setup';

/** Stage 34n: the pieces of surface the curves part filled with regions at once, on a discoid core (tests/meshes.ts): nine scars a side. */

test.describe.configure({ mode: 'parallel' });

const CORE = discoid(35, 25, 0, 0, 24);
/** From `a` toward `b`, this much of the way. */
const toward = (a: Vec3, b: Vec3, t: number): Vec3 => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;
const fill = (page: Page) => page.evaluate(() => window.lithicanalyst.fill());
const info = async (page: Page) => (await fill(page)).info!;
const types = async (page: Page) => (await state(page)).regions.map((r) => r.type);
/** The row as it reads (what is hidden in it left out). */
const expectRow = (page: Page, text: string) => expect.poll(async () => (await page.locator('#region-fill-row').innerText()).replace(/\s+/g, ' ').trim()).toBe(text);
/** The colour of what is selected. */
const SELECTED = '#ffc61a';

/** The core in a folder, with what `annotate` draws on it, opened. */
async function openCore(page: Page, annotate: (s: ProjectStore, c: Discoid) => void): Promise<void> {
  await mockFolder(page, 'cores', inFolder('D1.ply', CORE, (s) => annotate(s, CORE)));
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('D1.ply');
  await settled(page);
  await openSection(page, 'regions');
}

/** Its ridges, and an arrow on every scar but the fifth and the sixth; two on the seventh. */
const ridges = (s: ProjectStore, c: Discoid): void => {
  drawRidges(s, c);
  c.scars.forEach((k, i) => i !== 4 && i !== 5 && arrowOf(s, k.start, k.end));
  const k = c.scars[6];
  arrowOf(s, k.outline[6], k.seed);
};

test('outlines drawn side by side share their ridge, unless Shift is held; the scars are filled in one step', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, { name: 'D1.ply', mimeType: 'application/octet-stream', buffer: toBinaryPly({ positions: CORE.positions, index: CORE.index } as never) });
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('curve'));
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  const pole = CORE.scars[0].ridge[0];
  /** Round scar `i` of the upper side, each corner `off` of the way from where it is to the scar's middle. */
  const round = async (i: number, off: number, shift = false) => {
    const before = (await state(page)).curves.length;
    // (the rim is the outline of the view: a little inside it)
    const corner = (k: number) => toward(CORE.scars[k].outline[0], pole, 0.02);
    for (const p of [corner(i), corner(i + 1), pole]) await curveClick(page, await toScreen(page, toward(p, CORE.scars[i].seed, off)), { shift });
    const first = await toScreen(page, (await page.evaluate(() => window.lithicanalyst.curveDraft()))![0]);
    await page.mouse.move(first.x, first.y, { steps: 3 });
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(first.x, first.y);
    if (shift) await page.keyboard.up('Shift');
    await expect.poll(async () => (await state(page)).curves.length).toBe(before + 1);
  };
  /** How many points the curves drawn last and last but one have in common. */
  const shared = async () => {
    const [a, b] = (await state(page)).curves.slice(-2).map((c) => c.points.map((p) => p.join()));
    return b.filter((p) => a.includes(p)).length;
  };
  await round(0, 0);
  await openSection(page, 'regions');
  await settled(page);
  // the scar outlined, and the rest: no arrow in either
  await expectRow(page, 'Undecided 2');
  await expect(page.locator('#region-pending-text')).toHaveText('Undecided 1/2 · No arrow');
  await expect(page.locator('#region-fill')).toBeHidden();
  // the second, clicked about a mesh edge inside its corners, runs along the ridge where the first does (24 mesh edges long)
  await round(1, 0.12);
  expect(await shared()).toBeGreaterThan(20);
  // with Shift the third keeps beside the second; once a point of it is moved, its two stretches go on it
  await round(2, 0.12, true);
  expect(await shared()).toBeLessThan(3);
  const third = (await state(page)).curves[2];
  await page.evaluate(() => window.lithicanalyst.setTool('select'));
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), third.id);
  const [from, to] = [await toScreen(page, third.anchors[0]), await toScreen(page, toward(third.anchors[0], pole, 0.05))];
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(shared).toBeGreaterThan(15);
  await page.keyboard.press('Control+z');
  await expect.poll(shared).toBeLessThan(3);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).curves.length).toBe(2);
  await settled(page);
  // so there is nothing between the first two: two scars and the rest
  expect((await fill(page)).pieces.map((p) => [p.verdict, p.reason])).toEqual(Array(3).fill(['pending', 'no_arrow']));

  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  for (const k of CORE.scars.slice(0, 2)) await dragArrow(page, k.start, k.end);
  await settled(page);
  await openSection(page, 'regions');
  await expectRow(page, 'Fillable 2 · Undecided 1 Fill');
  await page.locator('#region-fill').click();
  await expect(page.locator('#region-list .arrow-meta')).toHaveText(['Scar · S1', 'Scar · S2']);
  await expectRow(page, 'Undecided 1');
  const made = (await state(page)).regions;
  const areas = (await page.evaluate(() => window.lithicanalyst.regions()))!.results.map((r) => r.area!);
  expect(Math.abs(areas[0] / areas[1] - 1)).toBeLessThan(0.02);

  await page.keyboard.press('Control+z');
  await expect(page.locator('#region-list li')).toHaveCount(0);
  await expectRow(page, 'Fillable 2 · Undecided 1 Fill');
  await page.keyboard.press('Control+y');
  await expect(page.locator('#region-list li')).toHaveCount(2);
  expect((await state(page)).regions).toEqual(made);
});

test('what would be filled shows while the button is pointed at or has the focus', async ({ page }) => {
  await openCore(page, ridges);
  await expectRow(page, 'Fillable 15 · Undecided 3 Fill');
  // (no scar region yet: nothing to say of them all)
  await expect(page.locator('#status-scar_regions')).toHaveCount(0);
  const painted = async () => (await fill(page)).painted;
  expect(await painted()).toEqual([]);
  const button = page.locator('#region-fill');
  await button.hover();
  const p = await painted();
  // each scar in its own colour, fainter; what is left to the user grey
  expect(p.filter((x) => x.faded).length).toBe(15);
  expect(new Set(p.filter((x) => x.faded).map((x) => x.color)).size).toBe(8);
  expect(p.filter((x) => !x.faded).map((x) => [x.color, x.selected])).toEqual(Array(3).fill(['#8a8f98', false]));
  await page.mouse.move(400, 400);
  expect(await painted()).toEqual([]);
  await button.focus();
  expect(await painted()).toHaveLength(18);
  await button.blur();
  expect(await painted()).toEqual([]);
  // nothing was made of it
  expect(await types(page)).toEqual([]);

  await button.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => types(page)).toEqual(Array(15).fill('scar'));
  expect(await painted()).toEqual([]);
  const st = await state(page);
  // every arrow its scar, but for the two that start in one
  const two = [st.scars[4].id, st.scars[16].id];
  expect(st.regions.map((r) => r.scarId)).toEqual(st.scars.map((s) => s.id).filter((id) => !two.includes(id)));
  await expect(page.locator('#status-scar_regions')).toHaveAttribute('data-done', 'false');
});

test('the pieces left to the user: turned to one by one, their types by number keys and from the list', async ({ page }) => {
  await openCore(page, ridges);
  await page.locator('#region-fill').click();
  await expect.poll(async () => (await types(page)).length).toBe(15);
  await expect(page.locator('#region-pending-type')).toBeHidden();

  // from the annotation status: its section, and the first of them
  await page.locator('#status-scar_regions').click();
  await expect(page.locator('#region-pending-type')).toBeVisible();
  const highlighted = async () => {
    const f = await fill(page);
    expect(f.painted).toEqual([{ component: f.info!.current!.piece, color: SELECTED, selected: true, faded: false }]);
    return f.info!.current!;
  };
  const first = await highlighted();
  expect(first).toMatchObject({ at: 1, active: true });
  // the view is turned to it: its middle, seen square to its plane
  const middle = (i: number): Vec3 => [0, 1, 2].map((k) => { const at = CORE.scars[i].outline.map((p) => p[k]); return (Math.min(...at) + Math.max(...at)) / 2; }) as Vec3;
  const target = (await page.evaluate(() => window.lithicanalyst.viewTarget()))!;
  const seen = [4, 5, 6].find((i) => dist(middle(i), target) < 0.1)!;
  expect(seen).toBeDefined();
  const toward = (await page.evaluate(() => window.lithicanalyst.towardViewer()))!;
  const [p, q, r] = [0, 24, 48].map((j) => CORE.scars[seen].outline[j]);
  for (const x of [q, r]) expect(Math.abs((x[0] - p[0]) * toward[0] + (x[1] - p[1]) * toward[1] + (x[2] - p[2]) * toward[2])).toBeLessThan(0.05);
  expect(toward[2]).toBeGreaterThan(0.8);

  // on and back, round and round
  await page.locator('#region-pending-next').click();
  const second = await highlighted();
  await page.locator('#region-pending-next').click();
  const third = await highlighted();
  expect(new Set([first.piece, second.piece, third.piece]).size).toBe(3);
  expect([second.at, third.at]).toEqual([2, 3]);
  await page.locator('#region-pending-next').click();
  expect((await highlighted()).piece).toBe(first.piece);
  await page.locator('#region-pending-prev').click();
  expect((await highlighted()).piece).toBe(third.piece);
  await expect(page.locator('#region-pending-text')).toContainText('Undecided 3/3');

  // to the one with two arrows
  const many = [first, second, third].find((x) => x.reason === 'many_arrows')!;
  expect(many.arrows).toEqual(['S5', 'S17']);
  for (let i = 0; i < 3 && (await info(page)).current!.piece !== many.piece; i++) await page.locator('#region-pending-next').click();
  await expect(page.locator('#region-pending-text')).toHaveText(`Undecided ${many.at}/3 · More than one arrow: S5, S17`);
  // a scar: whose is chosen among the arrows, those that start in it first; then on to the next piece
  await page.keyboard.press('1');
  await expect(page.locator('#region-scar')).toBeVisible();
  expect((await page.locator('#region-scar option').allInnerTexts()).slice(0, 2)).toEqual(['S5', 'S17']);
  expect((await info(page)).current!.active).toBe(false);
  await page.locator('#region-scar').selectOption({ label: 'S17' });
  await expect.poll(async () => (await info(page)).current).toMatchObject({ active: true });
  expect((await state(page)).scars).toHaveLength(17);
  await expect(page.locator('#region-list')).toContainText('Scar · S17');
  expect(await info(page)).toMatchObject({ fill: 0, pending: 2 });

  // Esc leaves it; "Undecided 2" goes back to it
  await page.keyboard.press('Escape');
  expect(await fill(page)).toMatchObject({ painted: [], info: { current: { active: false } } });
  await expect(page.locator('#region-pending-type')).toBeHidden();
  await page.locator('#region-fill-pending').click();
  await highlighted();

  // cortex by its key, and on; the last by the list, the user's own text
  await page.keyboard.press('2');
  await expect.poll(async () => (await types(page)).slice(15)).toEqual(['scar', 'cortex']);
  await expect.poll(async () => (await info(page)).current).toMatchObject({ active: true });
  await expect(page.locator('#region-pending-text')).toHaveText('Undecided 1/1 · No arrow');
  await expect(page.locator('#region-pending-next')).toBeDisabled();
  await page.locator('#pending-type-custom').click();
  await page.locator('#pending-type-text').fill('plunge');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await types(page)).slice(15)).toEqual(['scar', 'cortex', 'plunge']);
  // none left: the last one made is selected, and the scar regions are done
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe((await state(page)).regions[17].id);
  await expect(page.locator('#region-fill-row')).toBeHidden();
  await expect(page.locator('#region-pending')).toBeHidden();
  await expect(page.locator('#status-scar_regions')).toHaveAttribute('data-done', 'true');
  // one undo step each: the last piece is left to the user again
  await page.keyboard.press('Control+z');
  await expectRow(page, 'Undecided 1');
  await expect(page.locator('#status-scar_regions')).toHaveAttribute('data-done', 'false');
  // and nothing of all this is in the project file
  expect(JSON.stringify(await page.evaluate(() => window.lithicanalyst.projectJson()))).not.toMatch(/pending|many_arrows|no_arrow/);
});

test('arrows from a core’s edge, which is drawn beside it: each is of the scar it runs on, to a region clicked, to filling and in the export', async ({ page }) => {
  const pen = await penOn(CORE, 'off'), [up, down] = [CORE.scars[0], CORE.scars[9]];
  await openCore(page, (s, c) => {
    setCurveAttribute(s, pen.draw(s, byHand(c.rim, 1, numbers(11)).filter((_, i) => i % 3 === 0), true, false).id, 'type', 'core_edge');
    for (const k of c.scars) curveOf(s, k.ridge, 'scar_boundary', false);
    // from the edge itself, one a mesh edge further along than the next, toward the far corner
    c.scars.forEach((k, i) => arrowOf(s, k.outline[8 + (i % 9)], toward(k.outline[8 + (i % 9)], k.outline[48], 0.6)));
    addRegion(s, up.seed, 'flaking_surface', null);
    addRegion(s, down.seed, 'platform', null);
  });
  const { scars, regions: sides } = await state(page);
  expect(await info(page)).toMatchObject({ fill: 18, pending: 0 });
  // a region clicked takes the arrow of the scar it is in, on the side the drawn edge has run onto as on the other
  await page.evaluate(() => window.lithicanalyst.setTool('region'));
  for (const [i, z] of [[2, 1], [12, -1], [15, -1]]) {
    // (a place on the screen goes by the view as last drawn)
    await look(page, [0, 0, z], [0, 1, 0]);
    const at = await toScreen(page, CORE.scars[i].seed), before = (await state(page)).regions.length;
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => (await state(page)).regions.length).toBe(before + 1);
    expect((await state(page)).regions[before]).toMatchObject({ type: 'scar', scarId: scars[i].id });
  }
  // the others filled, each with its own
  await page.evaluate(() => window.lithicanalyst.setTool('select'));
  await expect.poll(async () => (await info(page)).fill).toBe(15);
  await page.locator('#region-fill').click();
  await expect.poll(async () => (await state(page)).regions.length).toBe(20);
  const st = await state(page), found = (await page.evaluate(() => window.lithicanalyst.regions()))!.results;
  expect(new Set(st.regions.slice(2).map((r) => r.scarId))).toEqual(new Set(scars.map((s) => s.id)));
  // (a scar is about 350 mm² above and 320 below: none is a gap between two lines)
  st.regions.forEach((r, i) => { if (r.type === 'scar') expect(found[i].area!).toBeGreaterThan(280); });
  st.regions.forEach((r, i) => { if (r.type === 'scar') expect(found[i].parent).toBe(sides[scars.findIndex((s) => s.id === r.scarId) < 9 ? 0 : 1].id); });
  const rows = parseCsv(await page.evaluate(() => window.lithicanalyst.exportCsvText()));
  expect(rows.map((r) => r.start_region)).toEqual([...Array(9).fill(sides[0].label), ...Array(9).fill(sides[1].label)]);
});

test('a flake has the row once it has a scar arrow, not before', async ({ page }) => {
  await openT8(page, { retouch: 15 });
  await settled(page);
  await openSection(page, 'regions');
  // its surface is parted: the platform, the retouch, the rest of the dorsal face and the ventral
  await expect(page.locator('#region-list li').first()).toBeVisible();
  const hidden = async () => {
    await expect(page.locator('#region-fill-row')).toBeHidden();
    await expect(page.locator('#region-pending')).toBeHidden();
    expect((await fill(page)).pieces).toEqual([]);
  };
  await hidden();
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, [-2, 4, t8Dorsal(Math.hypot(2, 4))], [-2, 11, t8Dorsal(Math.hypot(2, 11))]);
  await settled(page);
  await openSection(page, 'regions');
  await expect(page.locator('#region-fill-row')).toBeVisible();
  expect((await fill(page)).pieces.map((p) => p.arrows).flat()).toEqual([(await state(page)).scars[0].id]);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).scars.length).toBe(0);
  await hidden();
});

test('how near a line has to be to a curve to go on it: 3 % of the size on a core, two mean edges on a generic specimen, none on a flake', async ({ page }) => {
  const ball = sphere(30, 6), { meanEdge, size } = lengthsOf(ball);
  // (fine enough for the two to differ)
  expect(0.03 * size!).toBeGreaterThan(2.4 * meanEdge);
  await openApp(page, 'generic');
  await loadMesh(page, { name: 'ball.ply', mimeType: 'application/octet-stream', buffer: toBinaryPly({ positions: ball.positions, index: ball.index } as never) });
  await settled(page);
  const reach = () => page.evaluate(() => window.lithicanalyst.followReach());
  const as = async (type: 'core' | 'flake' | 'generic') => {
    await specimenPanel(page);
    await page.locator('#specimen-type').selectOption(type);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await state(page)).specimen.type).toBe(type);
    await settled(page);
  };
  expect(await reach()).toBeCloseTo(2 * meanEdge, 4);
  await as('core');
  expect(await reach()).toBeCloseTo(0.03 * size!, 3);
  await as('flake');
  expect(await reach()).toBeNull();
  await as('generic');
  expect(await reach()).toBeCloseTo(2 * meanEdge, 4);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).specimen.type).toBe('core');
  expect(await reach()).toBeCloseTo(0.03 * size!, 3);
});

for (const [lang, theme] of [['en', 'light'], ['zh', 'dark']] as const)
  test(`the card in ${lang}, ${theme}: nothing runs over`, async ({ page }) => {
    await openCore(page, (s, c) => {
      ridges(s, c);
      // six arrows in one scar: a long line of them
      for (let i = 1; i < 6; i++) arrowOf(s, c.scars[6].outline[6 + 2 * i], c.scars[6].seed);
      // the arrow of the first scar has its region elsewhere
      addRegion(s, c.scars[4].seed, 'scar', s.state.scars[0].id);
    });
    if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
    if (lang === 'zh') {
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
    }
    await openSection(page, 'regions');
    await page.locator('#region-fill-pending').click();
    const goTo = async (reason: string) => {
      for (let i = 0; i < 3 && (await info(page)).current!.reason !== reason; i++) await page.locator('#region-pending-next').click();
    };
    await goTo('arrow_linked');
    await expect(page.locator('#region-pending-text')).toContainText(lang === 'zh' ? '· S1 已有区域' : '· S1 has a region already');
    await goTo('many_arrows');
    await expect(page.locator('#region-pending-text')).toContainText(lang === 'zh' ? '两条以上箭头：S5、S17、S18' : 'More than one arrow: S5, S17, S18');
    await expect(page.locator('#region-fill')).toHaveText(lang === 'zh' ? '填充' : 'Fill');
    const over = await page.locator('#sec-regions').evaluate((card) => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll<HTMLElement>('*')].filter((e) => e.offsetParent && (e.getBoundingClientRect().right > box.right + 0.5 || e.getBoundingClientRect().left < box.left - 0.5)).map((e) => e.id || e.className);
    });
    expect(over).toEqual([]);
  });
