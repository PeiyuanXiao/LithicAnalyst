import type { Page } from '@playwright/test';
import { frameAxes } from '../src/core/frame';
import { BOX, boxPly } from './fixtures/meshes';
import { displayPanel, expect, loadMesh, nextFrames, openApp, openSection, state, test, unfold } from './helpers';

type V = [number, number, number];
const frame = async (page: Page) => (await state(page)).specimen.frame;
const auto = (page: Page) => page.evaluate(() => window.lithicanalyst.autoMeasurements());
const gizmo = async (page: Page) => (await page.evaluate(() => window.lithicanalyst.axisGizmo()))!;
const made = async (page: Page) => (await page.evaluate(() => window.lithicanalyst.figurePreview())).made;
const timer = async (page: Page) => (await page.evaluate(() => window.lithicanalyst.figurePreview())).timer;

/** The frame's axes, rounded (the box's are along the model's axes). */
async function axes(page: Page): Promise<{ x: V; y: V; z: V; origin: V }> {
  const f = frameAxes((await frame(page))!.matrix);
  const r = (v: readonly number[]) => v.map((c) => Math.round(c * 1e6) / 1e6 + 0) as V;
  return { x: r(f.x), y: r(f.y), z: r(f.z), origin: r(f.origin) };
}

async function present(page: Page): Promise<void> {
  await openApp(page);
  await loadMesh(page, boxPly());
  await expect.poll(async () => (await auto(page)) !== null).toBe(true);
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#sec-orientation')).toBeVisible();
}

test('shows the axes in the lower left: the model file’s before a frame is set, the specimen’s after; the display can hide them', async ({ page }) => {
  await present(page);
  let g = await gizmo(page);
  expect(g.shown).toBe(true);
  expect(g.letters).toEqual(['x', 'y', 'z']);
  expect(g.caption).toBe('Model file');
  expect(g.frame).toBe('model');
  const box = (await page.locator('#axis-gizmo').boundingBox())!;
  const view = (await page.locator('#viewport').boundingBox())!;
  expect(box.x).toBeLessThan(view.x + view.width / 4);
  expect(box.y).toBeGreaterThan(view.y + (view.height * 3) / 4);
  // large enough to read: about 60 px across as drawn, its letters and the line below at least 12 px, clear of the status pills
  const spread = Math.max(...g.ends.flatMap((a) => g.ends.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1]))));
  expect(spread).toBeGreaterThan(45);
  expect(box.width).toBeGreaterThan(90);
  for (const el of ['#axis-gizmo text', '#axis-gizmo-caption']) expect(await page.locator(el).first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(12);
  for (const pill of await page.locator('.vp-stack > *:not(#axis-gizmo):visible').all()) {
    const p = (await pill.boundingBox())!;
    expect(p.x >= box.x + box.width || p.x + p.width <= box.x || p.y >= box.y + box.height || p.y + p.height <= box.y).toBe(true);
  }

  await page.locator('#frame-from-model').click();
  g = await gizmo(page);
  expect(g.letters).toEqual(['X', 'Y', 'Z']);
  expect(g.caption).toBe('Specimen');
  expect(g.frame).toBe('specimen');

  // a preference, not part of the project
  await displayPanel(page);
  await page.locator('#axes-show').uncheck();
  expect((await gizmo(page)).shown).toBe(false);
  await expect(page.locator('#axis-gizmo')).toBeHidden();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('lithicanalyst:pref:display')!).axes)).toBe(false);
  await page.locator('#axes-show').check();
  expect((await gizmo(page)).shown).toBe(true);
});

test('sets the frame from the model file’s axes and from the surface normals; turns about X and Y and flips; undo restores; measurements stay', async ({ page }) => {
  await present(page);
  const before = await auto(page);
  await unfold(page, 'frame-turning');
  await expect(page.locator('#frame-tilt-forward')).toBeDisabled();
  await expect(page.locator('#frame-flip')).toBeDisabled();

  // the model file's axes, the origin at the model's centre
  await page.locator('#frame-from-model').click();
  await expect(page.locator('#frame-status')).toHaveText('Model file axes');
  expect((await frame(page))!.source).toBe('model');
  expect(await axes(page)).toEqual({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], origin: BOX.center });
  expect(await auto(page)).toEqual(before);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await frame(page)).toBeNull();
  expect((await gizmo(page)).letters).toEqual(['x', 'y', 'z']);

  // the normals: Z across the largest faces (40 × 20), Y along the length (40); the box has no skew, so the signs are by the tie rule
  await page.locator('#frame-from-normals').click();
  await expect(page.locator('#frame-status')).toHaveText('Automatic (surface normals)');
  expect((await frame(page))!.source).toBe('normals');
  expect(await axes(page)).toEqual({ x: [0, -1, 0], y: [1, 0, 0], z: [0, 0, 1], origin: BOX.center });
  expect(await auto(page)).toEqual(before);

  // tilt forward 90°: the top comes toward the viewer
  await page.locator('#frame-tilt-forward').click();
  await expect(page.locator('#frame-status')).toHaveText('Automatic (surface normals) · Turned');
  expect((await frame(page))!.source).toBe('normals; turned');
  expect(await axes(page)).toMatchObject({ x: [0, -1, 0], y: [0, 0, -1], z: [1, 0, 0] });
  // swivel right 90°: the right side goes back
  await page.locator('#frame-swivel-right').click();
  expect(await axes(page)).toMatchObject({ x: [1, 0, 0], y: [0, 0, -1], z: [0, 1, 0] });
  // flip (by the face that is not the front now): up stays up, the other face comes forward
  await page.locator('[id^="frame-front-"][aria-checked="false"]').click();
  expect(await axes(page)).toMatchObject({ x: [-1, 0, 0], y: [0, 0, -1], z: [0, -1, 0], origin: BOX.center });
  expect((await frame(page))!.source).toBe('normals; turned');
  expect(await auto(page)).toEqual(before);

  // each step undoes on its own
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+z');
  expect((await frame(page))!.source).toBe('normals');
  expect(await axes(page)).toMatchObject({ x: [0, -1, 0], y: [1, 0, 0], z: [0, 0, 1] });

  // the fine sliders turn about X and Y from where they started, then go back to 0
  const fineX = page.locator('#frame-fine-x');
  await fineX.fill('30');
  let f = await axes(page);
  expect(f.z[0]).toBeCloseTo(0.5, 6); // +30° about X: the top (+x) comes toward the viewer
  expect(f.z[1]).toBeCloseTo(0, 6);
  expect(f.x).toEqual([0, -1, 0]);
  await expect(fineX).toHaveValue('0');
  await page.keyboard.press('ControlOrMeta+z');
  const fineY = page.locator('#frame-fine-y');
  await fineY.fill('30');
  f = await axes(page);
  expect(f.z[1]).toBeCloseTo(0.5, 6); // +30° about Y: the right side (−y) goes back
  expect(f.y).toEqual([1, 0, 0]);
  await expect(fineY).toHaveValue('0');
  expect((await frame(page))!.source).toBe('normals; turned');
  expect(await auto(page)).toEqual(before);
});

test('draws a preview of the figure in present mode, after a change and once the button is let go; the export has no axes', async ({ page }) => {
  await present(page);
  await openSection(page, 'figure');
  await expect.poll(() => made(page)).toBeGreaterThan(0);
  await expect(page.locator('#fig-preview')).toHaveAttribute('src', /^blob:/);
  // it sits right below the orientation card
  const cards = await page.locator('#sec-orientation').evaluate((el) => [...el.parentElement!.querySelectorAll(':scope > details.panel')].map((d) => d.id));
  expect(cards[cards.indexOf('sec-orientation') + 1]).toBe('sec-figure');

  // a new frame, a view more: a new preview
  let n = await made(page);
  await page.locator('#frame-from-model').click();
  await expect.poll(() => made(page)).toBeGreaterThan(n);
  n = await made(page);
  await page.locator('#fig-view-top').check();
  await expect.poll(() => made(page)).toBeGreaterThan(n);

  // not while a button is held on the view: once it is let go
  n = await made(page);
  const view = (await page.locator('#viewport').boundingBox())!;
  await page.mouse.move(view.x + view.width / 2, view.y + view.height / 2);
  await page.mouse.down();
  await page.locator('#fig-view-top').evaluate((el) => (el as HTMLInputElement).click());
  await expect.poll(() => timer(page)).toBe('held');
  expect(await made(page)).toBe(n);
  await page.mouse.up();
  await expect.poll(() => made(page)).toBeGreaterThan(n);

  // not with the card closed: when it opens
  await page.locator('#sec-figure').evaluate((d) => ((d as HTMLDetailsElement).open = false));
  await nextFrames(page);
  n = await made(page);
  await page.locator('#fig-view-top').evaluate((el) => (el as HTMLInputElement).click());
  await expect.poll(() => timer(page)).toBe('idle');
  expect(await made(page)).toBe(n);
  await openSection(page, 'figure');
  await expect.poll(() => made(page)).toBeGreaterThan(n);

  // the axes are on the view, not in the figure: the PNG is the same with them shown or hidden
  const shown = (await page.evaluate(() => window.lithicanalyst.figure('png')))!.data;
  await displayPanel(page);
  await page.locator('#axes-show').uncheck();
  const hidden = (await page.evaluate(() => window.lithicanalyst.figure('png')))!.data;
  expect(shown).toBe(hidden);
});
