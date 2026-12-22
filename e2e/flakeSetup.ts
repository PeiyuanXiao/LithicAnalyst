import type { Page } from '@playwright/test';
import { T1, type Vec3 } from './fixtures/meshes';
import { addDistances, curveClick, expect, nextFrames, state, toScreen } from './helpers';

/** T1 annotated as a flake, as the flake tests and the hints' use it. */

/** Draw the technological axis on T1: from the ventral side, the start snapped onto the ridge at P. */
export async function drawAxis(page: Page): Promise<void> {
  await page.evaluate(() => window.lithicanalyst.view([0, 0, -1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('t');
  await expect(page.locator('#mode-axis')).toHaveAttribute('aria-checked', 'true');
  // a little beside P, on the ventral face
  const s = await toScreen(page, [0, 0.4, 0]);
  const e = await toScreen(page, T1.A);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(e.x, e.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.flake()?.axis?.matrix ?? null)).not.toBeNull();
}

/** Draw the platform outline round the P–E face, seen square on, and give it its type (key 5). */
export async function drawOutline(page: Page): Promise<void> {
  await page.evaluate(() => window.lithicanalyst.view([0, -0.98, 0.196], [0, 0.196, 0.98]));
  await nextFrames(page);
  // the profile panel, open since the axis, lies over the face's right-hand corners: folded while the outline is drawn
  const profile = page.locator('#profile-panel');
  const fold = (await profile.isVisible()) && !(await profile.evaluate((e) => e.classList.contains('is-collapsed')));
  if (fold) {
    await page.locator('#profile-fold').click();
    await expect(page.locator('#profile-body')).toBeHidden();
  }
  await page.keyboard.press('p');
  const corner = (x: number, f: number): Vec3 => [x, -2 * f, 10 * f];
  // Shift: no snapping; a little inside the corners
  const a = await toScreen(page, corner(-14.8, 0.02)), b = await toScreen(page, corner(14.8, 0.02));
  const c = await toScreen(page, corner(14.8, 0.98)), d = await toScreen(page, corner(-14.8, 0.98));
  for (const at of [a, b, c, d]) await curveClick(page, at, { shift: true });
  await page.mouse.move(a.x, a.y, { steps: 3 });
  await page.keyboard.down('Shift');
  await page.mouse.click(a.x, a.y);
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
  expect((await state(page)).curves[0].closed).toBe(true);
  await page.keyboard.press('v');
  await page.keyboard.press('5');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('platform_outline');
  if (fold) await page.locator('#profile-fold').click();
}

/** The two platform ends placed by hand, beside the outline's corners, with no edge yet to give them (as a file from before they followed the curves has them). */
export async function placeEnds(page: Page): Promise<void> {
  for (const x of [-14.9, 14.9]) await page.evaluate((p) => window.lithicanalyst.placePlatformEnd(p), [x, -0.02, 0.1] as Vec3);
  expect((await state(page)).landmarks.filter((l) => l.code === 'platform_end')).toHaveLength(2);
}

/** Along the boundary of T1's ventral face, from one platform end round to the other, typed an edge (key 2): it gives the ventral and dorsal faces. */
export async function drawEdge(page: Page): Promise<void> {
  // the flake lying across the view, nothing over its corners
  if (await page.locator('#profile-panel').isVisible()) await page.locator('#profile-close').click();
  await page.evaluate(() => window.lithicanalyst.view([0, 0, -1], [-1, 0, 0]));
  await nextFrames(page);
  await page.keyboard.press('p');
  for (const p of [[-14.7, 0.3, 0], [-14.7, 59.7, 0], [14.7, 59.7, 0], [14.7, 0.3, 0]] as Vec3[]) await curveClick(page, await toScreen(page, p), { shift: true });
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).curves.length).toBe(2);
  await page.keyboard.press('v');
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[1].attributes.type).toBe('edge');
}

/** An EPA of T1 at 5, 10 and 15 % (S is 20.8 mm: 1.0, 2.1 and 3.1 mm) and a bulb angle at 5 %. */
export async function addFlakeDistances(page: Page): Promise<void> {
  await addDistances(page, 'edge', [5, 10, 15]);
  await addDistances(page, 'bulb', [5]);
}

/** A flake's EPA (three points) at a percentage, or null. */
export const epaAt = (page: Page, pct: number) =>
  page.evaluate((p) => {
    const a = window.lithicanalyst.flakeAngles()?.epa;
    return a?.three_points[a.pcts.indexOf(p)] ?? null;
  }, pct);

export async function annotate(page: Page): Promise<void> {
  await drawAxis(page);
  await drawOutline(page);
  await placeEnds(page);
  await page.keyboard.press('v');
}
