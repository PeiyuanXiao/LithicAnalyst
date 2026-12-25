import type { Page } from '@playwright/test';
import { addCurve, addLandmark, addScarVector } from '../src/core/actions';
import { drawAxis } from './flakeSetup';
import { boxPoint, fineBoxPly, T1, t1Ply, T4, type Vec3 } from './fixtures/meshes';
import { closeAt, dist, expect, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, pressAndDrag, state, test, toScreen, viewFromTop, waitForMesh } from './helpers';
import { projectOn } from './projectFiles';
import { annotatedDome, look } from './retouchSetup';

/** What there is to undo (null: nothing), and all that is stored of the annotations. */
const undoable = (page: Page) => page.locator('#btn-undo').isEnabled();
const annotations = async (page: Page) => {
  const { scars, curves, landmarks, flake, workingEdges } = await state(page);
  return JSON.stringify({ scars, curves, landmarks, axis: flake.axis, workingEdges });
};
const facing = (page: Page) => page.evaluate(() => window.lithicanalyst.towardViewer()!);

const TOP = 5, UNDER = -5;
/** On the box's top: an arrow, an open curve along the grid, a landmark; and an arrow right through it, its start underneath. */
const ARROW: [Vec3, Vec3] = [boxPoint(-12, 5, TOP), boxPoint(-2, 5, TOP)];
const CURVE: Vec3[] = [boxPoint(-12, -5, TOP), boxPoint(0, -5, TOP), boxPoint(12, -5, TOP)];
const MARK = boxPoint(8, 4, TOP);
const THROUGH: [Vec3, Vec3] = [boxPoint(-16, 0, UNDER), boxPoint(16, 0, TOP)];

async function openBox(page: Page): Promise<{ arrow: string; through: string; curve: string; mark: string }> {
  const box = fineBoxPly();
  await mockFolder(page, 'cores', {
    'box.ply': box.buffer,
    ...projectOn('box.ply', box.buffer, (s) => {
      const up: Vec3 = [0, 0, 1];
      addScarVector(s, { start: ARROW[0], end: ARROW[1], startNormal: up, endNormal: up });
      addScarVector(s, { start: THROUGH[0], end: THROUGH[1], startNormal: [0, 0, -1], endNormal: up });
      addCurve(s, { points: CURVE, anchors: CURVE, anchorIndex: [0, 1, 2], closed: false });
      addLandmark(s, MARK);
    }),
  });
  await openApp(page, 'core');
  await openMockFolder(page);
  await waitForMesh(page, 'box.ply');
  await viewFromTop(page);
  await page.keyboard.press('v');
  const s = await state(page);
  return { arrow: s.scars[0].id, through: s.scars[1].id, curve: s.curves[0].id, mark: s.landmarks[0].id };
}

const select = async (page: Page, id: string | null) => {
  await page.evaluate((i) => window.lithicanalyst.selectForTest(i), id);
  await nextFrames(page);
};

test('a click on a point that can be dragged only selects, however the hand shakes', async ({ page }) => {
  const ids = await openBox(page);
  const before = await annotations(page);
  /** Press beside the point, move two or three pixels about, let go. */
  const shakyClick = async (p: Vec3) => {
    const s = await toScreen(page, p);
    await page.mouse.move(s.x + 3, s.y + 2);
    await page.mouse.down();
    for (const [dx, dy] of [[1, 1], [3, -1], [0, 3], [2, 2]]) await page.mouse.move(s.x + 3 + dx, s.y + 2 + dy);
    await page.mouse.up();
    await nextFrames(page);
  };
  for (const [id, p] of [[ids.arrow, ARROW[0]], [ids.arrow, ARROW[1]], [ids.curve, CURVE[0]], [ids.curve, CURVE[1]], [ids.mark, MARK]] as const) {
    await select(page, id);
    await shakyClick(p);
    expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(id);
  }
  // a landmark is taken hold of without being selected first, by the landmark tool too
  await select(page, null);
  await shakyClick(MARK);
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(ids.mark);
  await select(page, null);
  await page.keyboard.press('k');
  await shakyClick(MARK);
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(ids.mark);
  expect(await annotations(page)).toBe(before);
  expect(await undoable(page)).toBe(false);
});

test('a point dragged goes along as far from the cursor as it was pressed', async ({ page }) => {
  const ids = await openBox(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  // 6 mm to the right and 2 mm up on the screen, pressed 7 px off the point: with the cursor as the place it would lie half a millimetre on
  const o = await toScreen(page, boxPoint(0, 0, TOP)), by = await toScreen(page, boxPoint(6, 2, TOP));
  const [dx, dy] = [by.x - o.x, by.y - o.y];
  const moved = (p: Vec3): Vec3 => [p[0] + 6, p[1] + 2, p[2]];
  const drag = async (id: string, p: Vec3) => {
    await select(page, id);
    const s = await toScreen(page, p);
    await pressAndDrag(page, { x: s.x + 5, y: s.y - 5 }, { x: s.x + 5 + dx, y: s.y - 5 + dy });
  };
  await drag(ids.arrow, ARROW[1]);
  await expect.poll(async () => dist((await state(page)).scars[0].vector!.end, moved(ARROW[1]))).toBeLessThan(0.02);
  await drag(ids.curve, CURVE[1]);
  // (on a vertex of the mesh, as every point of a curve)
  await expect.poll(async () => dist((await state(page)).curves[0].anchors[1], moved(CURVE[1]))).toBeLessThan(1e-4);
  await drag(ids.mark, MARK);
  await expect.poll(async () => dist((await state(page)).landmarks[0].point, moved(MARK))).toBeLessThan(0.02);
  // the landmark tool: back to where it was
  await page.keyboard.press('k');
  const s = await toScreen(page, moved(MARK));
  await pressAndDrag(page, { x: s.x - 4, y: s.y + 4 }, { x: s.x - 4 - dx, y: s.y + 4 - dy });
  await expect.poll(async () => dist((await state(page)).landmarks[0].point, MARK)).toBeLessThan(0.02);
  // one step each
  for (let k = 0; k < 4; k++) await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => undoable(page)).toBe(false);
  expect(dist((await state(page)).landmarks[0].point, MARK)).toBeLessThan(1e-9);
});

test('a point the model covers is not taken hold of: the press turns the model', async ({ page }) => {
  const ids = await openBox(page);
  const before = await annotations(page);
  await select(page, ids.through);
  // its start underneath is drawn fainter from above, its end from below
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.arrowHandles())).toEqual([0.35, 0.95]);
  await look(page, [0, 0, -1], [0, 1, 0]);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.arrowHandles())).toEqual([0.95, 0.35]);

  // from below, everything on the top lies behind the box
  const turns = async (p: Vec3) => {
    await look(page, [0, 0, -1], [0, 1, 0]);
    const s = await toScreen(page, p), was = await facing(page);
    await pressAndDrag(page, { x: s.x + 2, y: s.y }, { x: s.x + 80, y: s.y + 30 });
    expect(closeAt(await facing(page), was)).toBe(false);
  };
  await turns(THROUGH[1]);
  await select(page, ids.arrow);
  await turns(ARROW[0]);
  await turns(ARROW[1]);
  await select(page, ids.curve);
  for (const p of CURVE) await turns(p);
  await select(page, null);
  await turns(MARK);
  await page.keyboard.press('k');
  await turns(MARK);
  expect(await annotations(page)).toBe(before);
  expect(await undoable(page)).toBe(false);
});

test('the technological axis: a click leaves its ends, a press from the other side turns the flake', async ({ page }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t1Ply());
  await drawAxis(page);
  await page.keyboard.press('v');
  await select(page, null);
  const before = await annotations(page), { axis } = (await state(page)).flake;
  // seen as it was drawn, the end in the middle of the ventral face: neither selected nor moved before, now selected
  const s = await toScreen(page, T1.A);
  await pressAndDrag(page, { x: s.x + 4, y: s.y + 3 }, { x: s.x + 6, y: s.y + 1 });
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(axis!.id);
  expect(await annotations(page)).toBe(before);
  // from the dorsal side
  for (const id of [axis!.id, null]) {
    await select(page, id);
    await look(page, [0, 0, 1], [0, 1, 0]);
    const at = await toScreen(page, axis!.end), was = await facing(page);
    await pressAndDrag(page, at, { x: at.x + 60, y: at.y - 40 });
    expect(closeAt(await facing(page), was)).toBe(false);
  }
  expect(await annotations(page)).toBe(before);
});

test('the ends of a working edge likewise', async ({ page }) => {
  await openApp(page);
  await annotatedDome(page);
  // half its rim, by the tool
  await look(page, [0, 0, 1], [0, 1, 0]);
  await page.keyboard.press('w');
  for (const x of [T4.radius, -T4.radius]) {
    const s = await toScreen(page, [x, 0, 0]);
    await page.mouse.move(s.x, s.y);
    await page.mouse.click(s.x, s.y);
    if (x > 0) await expect.poll(() => page.evaluate(() => window.lithicanalyst.workingEdges().pending)).not.toBeNull();
  }
  await expect.poll(async () => (await state(page)).workingEdges.length).toBe(1);
  await page.keyboard.press('v');
  await select(page, null);
  const before = await annotations(page), [made] = (await state(page)).workingEdges;
  const at = await toScreen(page, made.start);
  await pressAndDrag(page, { x: at.x + 3, y: at.y + 3 }, { x: at.x + 5, y: at.y + 1 });
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(made.id);
  expect(await annotations(page)).toBe(before);
  // across the dome, low over its base: that end is behind it
  const [x, y] = [made.start[0], made.start[1]], r = Math.hypot(x, y);
  await look(page, [-x / r, -y / r, 0.1], [0, 0, 1]);
  const behind = await toScreen(page, made.start), was = await facing(page);
  await pressAndDrag(page, behind, { x: behind.x + 60, y: behind.y - 40 });
  expect(closeAt(await facing(page), was)).toBe(false);
  expect(await annotations(page)).toBe(before);
});
