import type { Page } from '@playwright/test';
import { addCurveOfType, addRegion, addSequence, deleteRegion, setRegionType, setRelation } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { arrowOf, curveOf, drawLoops, drawRidges, filling } from '../tests/drawing';
import { discoid, onDiscoid, roundScars, type Discoid } from '../tests/meshes';
import { toBinaryPly, type Vec3 } from './fixtures/meshes';
import { closeDraftToward, curveClick, displayPanel, dragArrow, expect, exportFolder, exportHere, folderText, loadMesh, mockFolder, openApp, openMockFolder, openSection, parseCsv, settled, state, test, toScreen, viewFromTop } from './helpers';
import { inFolder } from './projectFiles';
import { look } from './retouchSetup';

/** Stage 34r: a core's faces, by a line round them and by "+ Face", on a discoid core (tests/meshes.ts): nine scars a side. */

test.describe.configure({ mode: 'parallel' });

const CORE = discoid(35, 25, 0, 0, 24);
const toward = (a: Vec3, b: Vec3, t: number): Vec3 => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;

/** The core in a folder, with what `annotate` draws on it, opened. */
async function openCore(page: Page, annotate: (s: ProjectStore, c: Discoid) => void, others: Record<string, Buffer> = {}): Promise<void> {
  await mockFolder(page, 'cores', { ...inFolder('D1.ply', CORE, (s) => annotate(s, CORE)), ...others });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('D1.ply');
  await settled(page);
}

/** An arrow on every scar, and the scars filled; the scars' ids. */
const scarsOf = (s: ProjectStore): string[] => {
  const ids = CORE.scars.map((k) => arrowOf(s, k.start, k.end));
  filling(s, CORE).fill();
  return ids;
};
/** A face's outline through these points. */
const outline = (s: ProjectStore, points: Vec3[]): string => addCurveOfType(s, { anchors: [0, 20, 40].map((i) => points[i]), points, anchorIndex: [0, 20, 40], closed: true }, 'face_outline').id;
const labels = (from: number, count: number) => Array.from({ length: count }, (_, i) => `S${from + i}`);

const rowsShown = (page: Page) => page.locator('#region-list .arrow-meta').allTextContents();
/** The matrix's frames by name, each with the scars that stand in it. */
const frames = (page: Page) =>
  page.evaluate(() => {
    const m = window.lithicanalyst.harris(), st = window.lithicanalyst.state();
    return m.boxes.map((b) => [b.label, m.nodes.filter((n) => n.x > b.x && n.x < b.x + b.w && n.y > b.y && n.y < b.y + b.h).map((n) => st.scars.find((s) => s.id === n.id)!.label).sort((p, q) => +p.slice(1) - +q.slice(1))] as [string, string[]]);
  });
/** The names over the frames in the panel, and the colour of a scar in it. */
const framesDrawn = (page: Page) => page.locator('#harris-body .hm-face').allTextContents();
const nodeColour = (page: Page, id: string) => page.locator(`#harris-body .hm-node[data-id="${id}"] rect`).last().getAttribute('fill');
const legend = (page: Page) => page.locator('#harris-body .hm-legend').allTextContents();
/** Whether the export dialog has an item at all. */
async function offered(page: Page, key: string): Promise<boolean> {
  await page.locator('#btn-export').click();
  await expect(page.locator('.export-list input[data-key="regions"]')).toBeVisible();
  const n = await page.locator(`.export-list input[data-key="${key}"]`).count();
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  return n > 0;
}
async function showMatrix(page: Page): Promise<void> {
  await displayPanel(page);
  await page.locator('#harris-show').check();
  await page.locator('#btn-display').click();
}

test('scars drawn and filled, a line round them made a face’s outline by its key: the face in the list and the matrix, whose colours follow the sequence tool', async ({ page, pageErrors }) => {
  await openApp(page, 'core');
  await loadMesh(page, { name: 'D1.ply', mimeType: 'application/octet-stream', buffer: toBinaryPly({ positions: CORE.positions, index: CORE.index } as never) });
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('curve'));
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  const pole = CORE.scars[0].ridge[0], corner = (k: number) => toward(CORE.scars[k].outline[0], pole, 0.02);
  for (let i = 0; i < 4; i++) {
    for (const p of [corner(i), corner(i + 1), pole]) await curveClick(page, await toScreen(page, p));
    const first = await toScreen(page, (await page.evaluate(() => window.lithicanalyst.curveDraft()))![0]);
    await page.mouse.move(first.x, first.y, { steps: 3 });
    await page.mouse.click(first.x, first.y);
    await expect.poll(async () => (await state(page)).curves.length).toBe(i + 1);
  }
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  for (const k of CORE.scars.slice(0, 4)) await dragArrow(page, k.start, k.end);
  await settled(page);
  await openSection(page, 'regions');
  await page.locator('#region-fill').click();
  await expect.poll(() => rowsShown(page)).toEqual(labels(1, 4).map((l) => `Scar · ${l}`));
  const before = (await page.evaluate(() => window.lithicanalyst.regions()))!.results;
  const undecided = (await page.evaluate(() => window.lithicanalyst.fill())).info!.pending;

  // the line, by hand, about 2 mm from the scars' outlines (Shift: beside them, on no ridge)
  await page.evaluate(() => window.lithicanalyst.setTool('curve'));
  const line = roundScars('up', 35, 0, 4);
  for (const p of line.filter((_, i) => i % 6 === 0)) await curveClick(page, await toScreen(page, p), { shift: true });
  await closeDraftToward(page, onDiscoid('up', 35, 80, 10));
  await expect.poll(async () => (await state(page)).curves.length).toBe(5);
  await page.keyboard.press('v');
  await page.keyboard.press('5');
  await expect.poll(async () => (await state(page)).curves[4].attributes.type).toBe('face_outline');
  await settled(page);
  await openSection(page, 'regions');
  await expect.poll(() => rowsShown(page)).toEqual(['Flaking surface · Scars 4', ...labels(1, 4).map((l) => `Scar · ${l} · R5`)]);
  // the scars are what they were, whole, and make up the face with the little else within the line
  const after = (await page.evaluate(() => window.lithicanalyst.regions()))!.results, face = after[4];
  expect(after.slice(0, 4).map((r) => r.area)).toEqual(before.map((r) => r.area));
  const scars = before.reduce((s, r) => s + r.area!, 0);
  expect(face.area!).toBeGreaterThanOrEqual(scars * (1 - 1e-9));
  expect(face.area!).toBeLessThan(scars * 1.02);
  expect((await page.evaluate(() => window.lithicanalyst.fill())).info!.pending).toBe(undecided);

  // the matrix comes with the sequence tool, a frame for the face; its scars take their sequence's colour as they are clicked
  await page.keyboard.press('q');
  await expect.poll(() => framesDrawn(page)).toEqual(['Flaking surface']);
  expect(await frames(page)).toEqual([['Flaking surface', labels(1, 4)]]);
  expect(await legend(page)).toEqual([]);
  const ids = (await state(page)).scars.map((s) => s.id), plain = await nodeColour(page, ids[0]);
  await viewFromTop(page);
  const click = async (i: number) => {
    const s = await toScreen(page, toward(CORE.scars[i].start, CORE.scars[i].end, 0.5));
    await page.mouse.move(s.x, s.y, { steps: 2 });
    await page.mouse.click(s.x, s.y);
  };
  await click(0);
  await expect.poll(() => nodeColour(page, ids[0]), { timeout: 1000 }).not.toBe(plain);
  await click(1);
  await expect.poll(() => nodeColour(page, ids[1]), { timeout: 1000 }).not.toBe(plain);
  await page.keyboard.press('n');
  await click(2);
  await expect.poll(() => nodeColour(page, ids[2]), { timeout: 1000 }).not.toBe(plain);
  expect(await nodeColour(page, ids[3])).toBe(plain);
  expect(await legend(page)).toEqual(['Q1', 'Q2']);
  expect(await framesDrawn(page)).toEqual(['Flaking surface']);
  await page.keyboard.press('Control+z');
  await expect.poll(() => nodeColour(page, ids[2]), { timeout: 1000 }).toBe(plain);
  expect(pageErrors).toEqual([]);
});

test('a core’s two sides made faces by "+ Face": shown while pointed at, one click and one undo step each, every scar left as it is', async ({ page, pageErrors }) => {
  await openCore(page, (s, c) => {
    drawRidges(s, c);
    scarsOf(s);
  });
  await openSection(page, 'regions');
  const st = await state(page), add = page.locator('#region-face-add'), menu = page.locator('#region-face-menu'), items = menu.locator('.menu-item');
  expect(await offered(page, 'core-faces')).toBe(false);
  await expect(add).toHaveText('Face');
  await add.click();
  // the larger first
  await expect(items).toHaveText([/^Scars 9\s*3178\.03\s*mm²$/, /^Scars 9\s*2872\.41\s*mm²$/]);
  const shown = async () => (await page.evaluate(() => window.lithicanalyst.coreFaces())).shown;
  expect(await shown()).toBeNull();
  for (const i of [0, 1]) {
    await items.nth(i).hover();
    expect(await shown()).toBe(Number(await items.nth(i).getAttribute('data-piece')));
  }
  await page.locator('#region-list li').first().hover();
  expect(await shown()).toBeNull();
  // Esc leaves it at that
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  expect((await state(page)).regions).toEqual(st.regions);

  await add.click();
  await items.first().click();
  await settled(page);
  await expect(menu).toBeHidden();
  expect(await shown()).toBeNull();
  const one = await state(page), first = one.regions[18];
  expect(first).toMatchObject({ type: 'flaking_surface', label: 'R19' });
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(first.id);
  expect(await rowsShown(page)).toEqual(['Flaking surface · Scars 9', ...labels(1, 9).map((l) => `Scar · ${l} · R19`), ...labels(10, 9).map((l) => `Scar · ${l}`)]);
  await expect(page.locator('#region-inspector .opt-btn')).toHaveText(['1Flaking surface', '2Platform', '3Flaking surface and platform', '4Custom']);

  await add.click();
  await expect(items).toHaveText([/^Scars 9\s*2872\.41\s*mm²$/]);
  await items.first().click();
  await settled(page);
  await expect(add).toBeHidden();
  await page.keyboard.press('2');
  await expect.poll(() => rowsShown(page)).toEqual(['Flaking surface · Scars 9', 'Platform · Scars 9', ...labels(1, 9).map((l) => `Scar · ${l} · R19`), ...labels(10, 9).map((l) => `Scar · ${l} · R20`)]);
  // the scars' regions are what they were
  expect((await state(page)).regions.slice(0, 18)).toEqual(st.regions);
  await showMatrix(page);
  expect(await frames(page)).toEqual([['Flaking surface', labels(1, 9)], ['Platform', labels(10, 9)]]);
  expect(await offered(page, 'core-faces')).toBe(true);

  // back in as many steps: the type, the second face, the first
  await page.keyboard.press('Control+z');
  await expect.poll(() => framesDrawn(page)).toEqual(['Flaking surface R19', 'Flaking surface R20']);
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).regions).toEqual(one.regions);
  await expect(add).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await state(page)).regions).toEqual(st.regions);
  await expect.poll(() => framesDrawn(page)).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a line drawn round the point that "+ Face" gave a side: the face is the rest of that side, and all of it again without the line', async ({ page, pageErrors }) => {
  await openCore(page, (s, c) => {
    drawRidges(s, c);
    scarsOf(s);
  });
  await openSection(page, 'regions');
  const add = page.locator('#region-face-add'), items = page.locator('#region-face-menu .menu-item');
  for (const left of [1, 0]) {
    await add.click();
    await items.first().click();
    await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.coreFaces())).free.length).toBe(left);
  }
  await showMatrix(page);
  const two = await state(page), up = two.regions[18];
  // four scars, from the one that the point lies in on
  const from = (Math.floor((Math.atan2(up.seed[1], up.seed[0]) * 180) / Math.PI / 40) + 9) % 9;
  const four = labels(1, 9).filter((_, i) => (i - from + 9) % 9 < 4), five = labels(1, 9).filter((l) => !four.includes(l));
  /** The faces as the list has them, with their areas; and as the matrix does. */
  const now = async () => {
    const rows = (await rowsShown(page)).filter((r) => r.includes('Scars')), results = (await page.evaluate(() => window.lithicanalyst.regions()))!.results.slice(18);
    return { rows: rows.map((r, i) => `${r} ${results[i].area!.toFixed(2)}`), frames: (await frames(page)).sort((a, b) => a[0].localeCompare(b[0])) };
  };
  const whole = {
    rows: ['Flaking surface · Scars 9 3178.03', 'Flaking surface · Scars 9 2872.41'],
    frames: [['Flaking surface R19', labels(1, 9)], ['Flaking surface R20', labels(10, 9)]],
  };
  await expect.poll(now).toEqual(whole);

  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('curve'));
  for (const p of roundScars('up', 35, from, 4).filter((_, i) => i % 6 === 0)) await curveClick(page, await toScreen(page, p), { shift: true });
  await closeDraftToward(page, onDiscoid('up', 35, 40 * from + 80, 10));
  await expect.poll(async () => (await state(page)).curves.length).toBe(two.curves.length + 1);
  await page.keyboard.press('v');
  await page.keyboard.press('5');
  const parted = {
    rows: ['Flaking surface · Scars 5 1765.57', 'Flaking surface · Scars 9 2872.41', 'Flaking surface · Scars 4 1412.46'],
    frames: [['Flaking surface R19', five], ['Flaking surface R20', labels(10, 9)], ['Flaking surface R21', four]],
  };
  await expect.poll(now).toEqual(parted);
  // no part is offered that has gone to a face so
  await openSection(page, 'regions');
  await expect(page.locator('#region-list')).toBeVisible();
  await expect(add).toBeHidden();
  expect((await state(page)).regions.slice(0, 20)).toEqual(two.regions);
  const rows = parseCsv(Object.entries(await exportHere(page, 'core-faces')).find(([k]) => k.endsWith('core_faces.csv'))![1]);
  expect(rows.map((r) => [r.region_id, r.n_scars])).toEqual([['R19', '5'], ['R20', '9'], ['R21', '4']]);
  // (the whole core, each part of it once)
  expect(rows.reduce((s, r) => s + Number(r.area), 0)).toBeCloseTo(6050.44, 1);

  // by its other side the line has all but the four, and nothing is left of the lower side
  const line = (await state(page)).curves.at(-1)!.id;
  await page.locator('#region-list li', { hasText: 'R21' }).first().click();
  await page.locator('#region-other-side').click();
  await expect.poll(async () => (await now()).rows).toEqual(['Flaking surface · Scars 4 1412.46', 'Flaking surface · Scars 14 · Conflict 4637.98', 'Flaking surface · Scars 14 · Conflict 4637.98']);
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(parted);
  // deleted, and undone from the start
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), line);
  await page.keyboard.press('Delete');
  await expect.poll(now).toEqual(whole);
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(parted);
  await page.keyboard.press('Control+z');
  await expect.poll(now).toEqual(whole);
  expect((await state(page)).regions).toEqual(two.regions);
  expect(pageErrors).toEqual([]);
});

test('the matrix goes with the outline: its type, its other side, a point of it moved, the face or the line deleted; the last picture stays until the next is ready', async ({ page, pageErrors }) => {
  let line = '';
  await openCore(page, (s, c) => {
    drawLoops(s, c);
    scarsOf(s);
    line = outline(s, roundScars('up', 35, 0, 4));
  });
  await showMatrix(page);
  await openSection(page, 'regions');
  const others = labels(5, 14), surface = (face: string) => [[face, labels(1, 4)], ['Unrelated', others]];
  expect(await frames(page)).toEqual(surface('Flaking surface'));
  await expect(page.locator('#harris-body')).toHaveCSS('overflow', /auto|scroll/);
  // every picture the panel shows from now on, by the names over its frames
  await page.evaluate(() => {
    const seen: string[] = [], body = document.querySelector('#harris-body')!;
    (window as unknown as { __seen: string[] }).__seen = seen;
    new MutationObserver(() => {
      const now = `${body.querySelectorAll('.hm-node').length}: ${[...body.querySelectorAll('.hm-face')].map((e) => e.textContent).join()}`;
      if (seen.at(-1) !== now) seen.push(now);
    }).observe(body, { childList: true, subtree: true });
  });
  const seen = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.splice(0));

  // the name over a frame selects its face
  await page.locator('#harris-body .hm-face').first().click();
  const face = (await state(page)).regions.find((r) => r.curveId === line)!;
  expect(face.auto).toBe(true);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.selection())).toBe(face.id);
  await expect(page.locator(`#region-list li[data-id="${face.id}"]`)).toHaveAttribute('aria-selected', 'true');
  await seen();

  await page.keyboard.press('3');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface and platform'));
  await page.keyboard.press('1');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface'));
  expect(await seen()).toEqual(['18: Flaking surface and platform', '18: Flaking surface']);

  // the other side, and back by undo
  await page.locator('#region-other-side').click();
  await expect.poll(() => frames(page)).toEqual([['Flaking surface', others], ['Unrelated', labels(1, 4)]]);
  expect((await state(page)).curves.find((c) => c.id === line)!.retouchSide).toBe('larger');
  await page.keyboard.press('Control+z');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface'));
  expect(new Set(await seen())).toEqual(new Set(['18: Flaking surface']));

  // the face deleted, the line kept: there is no face, and none comes by itself
  await page.locator(`#region-list li[data-id="${face.id}"]`).click();
  await page.keyboard.press('Delete');
  await expect.poll(() => framesDrawn(page)).toEqual([]);
  expect((await state(page)).curves.find((c) => c.id === line)!.retouchSide).toBe('off');
  await page.keyboard.press('Control+z');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface'));

  // the line of another type, and deleted
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), line);
  await page.keyboard.press('4');
  await expect.poll(() => framesDrawn(page)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface'));
  await page.keyboard.press('Delete');
  await expect.poll(() => framesDrawn(page)).toEqual([]);
  expect((await state(page)).regions).toHaveLength(18);
  await page.keyboard.press('Control+z');
  await expect.poll(() => frames(page)).toEqual(surface('Flaking surface'));
  expect((await state(page)).regions).toHaveLength(19);
  expect(pageErrors).toEqual([]);
});

test('a point of the outline moved takes in another scar', async ({ page, pageErrors }) => {
  // round two scars, by few points: the line's corners, and one halfway along the core's edge
  const corners = [[4, 2], [40, 2], [76, 2], [76, 23], [4, 23]], at = corners.map(([deg, d]) => onDiscoid('up', 35, deg, d));
  let line = '';
  await openCore(page, (s, c) => {
    drawLoops(s, c);
    scarsOf(s);
    const ring = corners.flatMap(([deg, d], i) => { const [e, f] = corners[(i + 1) % 5]; return Array.from({ length: 12 }, (_, j) => onDiscoid('up', 35, deg + ((e - deg) * j) / 12, d + ((f - d) * j) / 12)); });
    line = addCurveOfType(s, { anchors: at, points: ring, anchorIndex: [0, 12, 24, 36, 48], closed: true }, 'face_outline').id;
  });
  await showMatrix(page);
  await expect.poll(async () => (await frames(page))[0]).toEqual(['Flaking surface', labels(1, 2)]);
  await page.locator('#harris-close').click();
  await viewFromTop(page);
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), line);
  // the two corners beside the third scar to its far side
  for (const [i, to] of [[2, onDiscoid('up', 35, 116, 2)], [3, onDiscoid('up', 35, 116, 23)]] as Array<[number, Vec3]>) {
    const p = await toScreen(page, at[i]), q = await toScreen(page, to);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(q.x, q.y, { steps: 6 });
    await page.mouse.up();
    await settled(page);
  }
  await expect.poll(async () => (await frames(page))[0]).toEqual(['Flaking surface', labels(1, 3)]);
  await openSection(page, 'regions');
  await expect(page.locator('#region-list .arrow-meta').first()).toHaveText('Flaking surface · Scars 3');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect.poll(async () => (await frames(page))[0]).toEqual(['Flaking surface', labels(1, 2)]);
  expect(pageErrors).toEqual([]);
});

test('a face’s types by number keys and in words of one’s own; a region of the same name in it stays what it is', async ({ page }) => {
  await openCore(page, (s, c) => {
    curveOf(s, c.rim, 'core_edge');
    c.scars.slice(0, 9).forEach((k) => curveOf(s, k.ridge, 'scar_boundary', false));
    addRegion(s, c.scars[0].seed, 'Side', null);
    outline(s, roundScars('up', 35, 0, 4));
  });
  await openSection(page, 'regions');
  const type = async (i: number) => { const r = (await state(page)).regions[i]; return [r.type, r.face ?? false]; };
  await page.locator('#region-list li').first().click();
  for (const [key, t] of [['2', 'platform'], ['3', 'flaking_platform'], ['1', 'flaking_surface']] as const) {
    await page.keyboard.press(key);
    await expect.poll(() => type(1)).toEqual([t, false]);
  }
  await page.keyboard.press('4');
  await expect(page.locator('#region-type-text')).toBeFocused();
  await page.keyboard.type('Side');
  await page.keyboard.press('Enter');
  await expect.poll(() => type(1)).toEqual(['Side', true]);
  await settled(page);
  expect(await type(0)).toEqual(['Side', false]);
  // (no arrow in it: the face has no scar)
  expect(await rowsShown(page)).toEqual(['Side · Scars 0', 'Side · R2']);
  await expect(page.locator('#region-inspector .opt-btn')).toHaveCount(4);
  // a lower region: all the types, a thin line before and after those of a face
  await page.locator('#region-list li').nth(1).click();
  await expect(page.locator('#region-inspector .opt-btn')).toHaveCount(9);
  const list = await page.locator('#region-inspector .opt-list').first().evaluate((l) => [...l.children].map((c) => (c.classList.contains('opt-sep') ? '|' : (c.textContent ?? ''))));
  expect(list).toEqual(['1Scar', '2Cortex', '3Joint surface', '4Damage', '|', '5Flaking surface', '6Platform', '7Flaking surface and platform', '|', '8Retouch', '9Custom · Side']);
  const rows = parseCsv(await page.evaluate(() => window.lithicanalyst.exportRegionsCsvText()));
  expect(rows.map((r) => [r.region_id, r.type, r.parent_region])).toEqual([['R1', 'Side', 'R2'], ['R2', 'Side', '']]);
  expect(Number(rows[1].area)).toBeGreaterThan(3 * Number(rows[0].area));
});

test('the tables are the same from the page and from the summary of the folder', async ({ page, pageErrors }) => {
  await openCore(page, (s, c) => {
    drawRidges(s, c);
    const ids = scarsOf(s), of = (i: number) => s.state.regions.find((r) => r.scarId === ids[i])!.id;
    // one side by a point in it, the other in two by lines; a scar of cortex, and one left empty
    addRegion(s, c.scars[9].seed, 'platform', null);
    outline(s, roundScars('up', 35, 0, 4));
    outline(s, roundScars('up', 35, 5, 3));
    // that side by a point as well, which the first line went round: the two scars left
    addRegion(s, c.scars[0].seed, 'flaking_surface', null);
    deleteRegion(s, of(2));
    setRegionType(s, of(6), 'cortex', null);
    setRelation(s, ids[1], ids[0], 'a_cuts_b');
    addSequence(s, [ids[0], ids[1], ids[9]]);
    addSequence(s, [ids[5], ids[12]]);
  });
  const names = ['regions.csv', 'core_faces.csv', 'scar_vectors.csv'];
  const here = await exportHere(page, 'regions', 'core-faces', 'scar-vectors');
  const of = (name: string) => here[Object.keys(here).find((k) => k.endsWith(name))!];
  const folder = await exportFolder(page);
  // (the summary says whose each row is, too)
  const same = (text: string) => parseCsv(text).map(({ annotator: _a, file: _f, ...r }) => r);
  for (const n of names) {
    expect(same(of(n)).length).toBeGreaterThan(0);
    expect(same(await folder(n)), n).toEqual(same(of(n)));
  }
  const faces = parseCsv(of('core_faces.csv'));
  expect(faces.map((r) => [r.type, r.n_scars])).toEqual([['platform', '9'], ['flaking_surface', '4'], ['flaking_surface', '3'], ['flaking_surface', '2']]);
  for (const r of faces) {
    const sum = ['scar', 'cortex', 'joint', 'damage', 'other', 'unfilled'].reduce((s, k) => s + Number(r[`area_${k}`]), 0);
    expect(sum).toBeCloseTo(Number(r.area), 2);
  }
  // and the project file has them, for the summary not to measure it again
  const file = JSON.parse((await folderText(page, 'LithicAnalyst/projects/D1.ply.lithicanalyst.json'))!);
  expect(file.derived.coreFaces.map((f: { n_scars: number }) => f.n_scars)).toEqual([9, 4, 3, 2]);
  expect(pageErrors).toEqual([]);
});

test('two observers’ faces are compared by what is in them, each by its own line', async ({ page, pageErrors }) => {
  const by = (who: string, count: number) => (s: ProjectStore): void => {
    s.state.specimen.annotator = who;
    drawLoops(s, CORE);
    scarsOf(s);
    outline(s, roundScars('up', 35, 0, count));
  };
  const other = inFolder('D1.ply', CORE, by('Bo', 5))['LithicAnalyst/projects/D1.ply.lithicanalyst.json'];
  await openCore(page, by('Ann', 4), { 'others/D1.Bo.lithicanalyst.json': other });
  await page.locator('#app-mode-compare').click();
  await page.locator('#compare-add-folder').click();
  await expect(page.locator('#observer-list .observer-row')).toHaveCount(2);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.agreement()?.rows.length ?? 0)).toBeGreaterThan(0);
  const rows = (await page.evaluate(() => window.lithicanalyst.agreement()))!.rows;
  const value = (type: string, key: string, metric: string) => rows.find((r) => r.itemType === type && r.itemKey === key && r.metric === metric)?.value;
  // four scars of five equal ones
  expect(value('region', 'flaking_surface', 'iou')).toBeCloseTo(4 / 5, 6);
  expect(value('region', 'scar', 'iou')).toBeCloseTo(1, 6);
  // the lines are paired as curves of their type
  expect(rows.some((r) => r.itemType === 'curve' && r.itemKey === 'C19|C19' && r.value > 0)).toBe(true);
  expect(pageErrors).toEqual([]);
});

for (const [lang, theme] of [['en', 'dark'], ['zh', 'light']] as const)
  test(`the sidebar at its narrowest in ${lang}: nothing runs over`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lithicanalyst:pref:sidebarWidth', '300'));
    let line = '';
    await openCore(page, (s, c) => {
      drawRidges(s, c);
      scarsOf(s);
      addRegion(s, c.scars[9].seed, 'flaking_platform', null);
      line = outline(s, roundScars('up', 35, 0, 4));
    });
    if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
    if (lang === 'zh') {
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
    }
    await openSection(page, 'regions');
    const over = (card: string) =>
      page.locator(card).evaluate((el) => {
        const box = el.getBoundingClientRect();
        if (box.width > 300) return [`the card is ${box.width} wide`];
        return [...el.querySelectorAll<HTMLElement>('*')].filter((e) => e.offsetParent && (e.getBoundingClientRect().right > box.right + 0.5 || e.getBoundingClientRect().left < box.left - 0.5)).map((e) => e.id || e.className);
      });
    await page.locator('#region-face-add').click();
    await expect(page.locator('#region-face-menu .menu-item')).toHaveText([lang === 'zh' ? /^片疤 5/ : /^Scars 5/]);
    expect(await over('#sec-regions')).toEqual([]);
    await page.keyboard.press('Escape');
    for (const i of [0, 1, 2]) {
      await page.locator('#region-list li').nth(i).click();
      expect(await over('#sec-regions')).toEqual([]);
    }
    // how many scars a face has is read whatever its name; the name whole while it is pointed at
    const name = page.locator('#region-list li').nth(1).locator('.name-count');
    await expect(name).toHaveText(lang === 'zh' ? '剥片面兼台面 · 片疤 9' : 'Flaking surface and platform · Scars 9');
    await expect(name.locator('span')).toHaveAttribute('title', lang === 'zh' ? '剥片面兼台面' : 'Flaking surface and platform');
    await page.evaluate((id) => window.lithicanalyst.selectForTest(id), line);
    await expect(page.locator('#curve-inspector .opt-btn')).toHaveCount(7);
    expect(await over('#sec-curves')).toEqual([]);
  });

test('no line drawn goes onto a face’s outline', async ({ page }) => {
  // the outline of the first two scars, seven degrees beyond their ridge; a line along that ridge
  await openCore(page, (s) => void outline(s, roundScars('up', 35, 0, 2)));
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  const draw = async () => {
    await page.evaluate(() => window.lithicanalyst.setTool('curve'));
    const n = (await state(page)).curves.length;
    for (const p of [CORE.scars[2].ridge[4], CORE.scars[2].ridge[20]]) await curveClick(page, await toScreen(page, p));
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await state(page)).curves.length).toBe(n + 1);
    return (await state(page)).curves[n].points;
  };
  const beside = await draw();
  await page.keyboard.press('Control+z');
  await page.evaluate((id) => { window.lithicanalyst.setTool('select'); window.lithicanalyst.selectForTest(id); }, (await state(page)).curves[0].id);
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await state(page)).curves.length).toBe(0);
  expect(await draw()).toEqual(beside);
  await look(page, [0, 0, 1], [0, 1, 0]);
});
