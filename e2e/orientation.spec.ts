import type { Page } from '@playwright/test';
import { boxPly, boxPoint } from './fixtures/meshes';
import { addPlane, dragArrow, expect, loadMesh, nextFrames, openApp, state, test, unfold } from './helpers';

type V = [number, number, number];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const frame = async (page: Page) => (await state(page)).specimen.frame;
const auto = (page: Page) => page.evaluate(() => window.lithicanalyst.autoMeasurements());
const camera = (page: Page) => page.evaluate(() => [window.lithicanalyst.towardViewer()!, window.lithicanalyst.cameraUp()!] as const);
const row = (m: number[], r: number): V => [m[4 * r], m[4 * r + 1], m[4 * r + 2]];

test('sets the specimen frame from the view, a plane and an arrow; turns it; length, width and thickness stay', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, boxPly());
  // an arrow along +X on the top face, and a plane (all vertices: normal +Z)
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.keyboard.press('a');
  await dragArrow(page, boxPoint(-10, 0, 5), boxPoint(10, 0, 5));
  await page.keyboard.press('Shift+M');
  await addPlane(page, 'all-vertices');
  await expect.poll(async () => (await auto(page))?.length ?? null).not.toBeNull();
  const before = await auto(page);

  await page.keyboard.press('Shift+M');
  await expect(page.locator('#sec-orientation')).toBeVisible();
  await expect(page.locator('#frame-none')).toHaveText('Not set');
  await expect(page.locator('#frame-checked')).toBeHidden();
  await unfold(page, 'frame-turning');
  await expect(page.locator('#frame-rot-cw')).toBeDisabled();

  // looking at the top face from the front-left, up = +Y on screen
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.locator('#frame-from-view').click();
  await expect(page.locator('#frame-status')).toHaveText('Current view');
  await expect(page.locator('#frame-none')).toBeHidden();
  // by hand: nothing to check
  await expect(page.locator('#frame-checked')).toHaveText('Checked');
  await expect(page.locator('#frame-confirm')).toBeDisabled();
  let f = (await frame(page))!;
  expect(dot(row(f.matrix, 2), [0, 0, 1])).toBeCloseTo(1, 6);
  expect(dot(row(f.matrix, 1), [0, 1, 0])).toBeCloseTo(1, 6);
  // length, width and thickness do not follow the frame
  expect(await auto(page)).toEqual(before);

  // turn left 90°: what was to the right is up
  await page.locator('#frame-rot-ccw').click();
  f = (await frame(page))!;
  expect(dot(row(f.matrix, 1), [1, 0, 0])).toBeCloseTo(1, 6);
  expect(await auto(page)).toEqual(before);
  // the camera follows the frame
  const [toward, up] = await camera(page);
  expect(dot(toward, [0, 0, 1])).toBeCloseTo(1, 6);
  expect(dot(up, [1, 0, 0])).toBeCloseTo(1, 6);

  // front view from the plane; vertical from the arrow (origin at the bottom)
  await page.evaluate(() => window.lithicanalyst.view([1, -1, 0.2], [0, 0, 1]));
  await page.locator('#frame-from-plane').click();
  await page.locator('#frame-from-plane-P1').click();
  await expect(page.locator('#frame-status')).toHaveText('Plane P1');
  f = (await frame(page))!;
  expect(dot(row(f.matrix, 2), [0, 0, 1])).toBeCloseTo(1, 6);
  await page.locator('#frame-vertical').click();
  await page.locator('#frame-vertical-S1').click();
  await expect(page.locator('#frame-status')).toHaveText('Plane P1 · Arrow S1');
  expect((await frame(page))!.source).toBe('plane:P1; vertical:S1');
  f = (await frame(page))!;
  expect(dot(row(f.matrix, 1), [1, 0, 0])).toBeCloseTo(1, 6);

  // fine turning, then undo it
  const fine = page.locator('#frame-fine');
  await fine.fill('10');
  f = (await frame(page))!;
  expect(dot(row(f.matrix, 1), [1, 0, 0])).toBeCloseTo(Math.cos(Math.PI / 18), 6);
  await expect(fine).toHaveValue('0');

  await page.locator('#frame-clear').click();
  await expect(page.locator('#frame-none')).toBeVisible();
  await expect(page.locator('#frame-status')).toBeHidden();
  expect(await auto(page)).toEqual(before);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#frame-none')).toBeHidden();
  await expect(page.locator('#frame-status')).toBeVisible();

  // the frame is saved; the model and the annotations keep their coordinates
  const saved = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(saved.specimen.frame!.matrix).toHaveLength(16);
  expect(saved.annotations.scars[0].vector!.start[0]).toBeCloseTo(boxPoint(-10, 0, 5)[0], 1);
});
