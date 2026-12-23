import type { Page } from '@playwright/test';
import { BOX, boxPly, boxPoint } from './fixtures/meshes';
import { dist, download, expect, loadMesh, nextFrames, openApp, openSection, setUnit, state, test, toScreen, unfold, viewFromTop } from './helpers';

/** Drag a line across the box (seen from above) along y = const. */
async function drawSection(page: Page, y: number): Promise<void> {
  const before = (await state(page)).sections.length;
  const a = await toScreen(page, boxPoint(-24, y, 5));
  const b = await toScreen(page, boxPoint(24, y, 5));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await state(page)).sections.length).toBe(before + 1);
}

test('draws a section across the model, cuts it open, and exports the section drawing', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, boxPly());
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.locator('#frame-from-view').click();
  await page.locator('#present-tool-section').click();
  await drawSection(page, 0);

  let sec = (await state(page)).sections[0];
  expect(sec).toMatchObject({ label: 'X1', keep: 'both', fill: 'hatch', inFigure: true });
  // the plane through the line and the view direction: y = 0, its normal pointing up the screen (+y)
  expect(sec.normal[1]).toBeCloseTo(1, 3);
  expect(sec.point[1]).toBeCloseTo(BOX.center[1], 1);
  await expect(page.locator('#section-list .section-row')).toHaveCount(1);
  expect(await page.evaluate(() => window.lithicanalyst.clipping())).toBe(0);

  // keep one side: the model is cut open in the present mode only
  await page.locator('#section-keep-front').click();
  expect(await page.evaluate(() => window.lithicanalyst.clipping())).toBe(1);
  await page.keyboard.press('Shift+M');
  expect(await page.evaluate(() => window.lithicanalyst.clipping())).toBe(0);
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  expect(await page.evaluate(() => window.lithicanalyst.clipping())).toBe(1);

  // the section drawing alone: the box's cross-section, 40 × 10 mm, hatched, with a scale bar
  await openSection(page, 'figure');
  await page.locator('#fig-dpi-300').click();
  await page.locator('#fig-scale-1').click();
  const px = 300 / 25.4;
  sec = (await state(page)).sections[0];
  await expect.poll(() => page.evaluate((id) => window.lithicanalyst.sectionFigure(id, 'svg').then((f) => f?.layout.sections.length ?? 0), sec.id)).toBe(1);
  const only = (await page.evaluate((id) => window.lithicanalyst.sectionFigure(id, 'svg'), sec.id))!;
  expect(only.layout.views).toHaveLength(0);
  expect(only.layout.sections[0].width).toBeCloseTo(40 * px, -0.5);
  expect(only.layout.sections[0].height).toBeCloseTo(10 * px, -0.5);
  expect(only.data).toContain('id="section-X1"');
  expect(only.data).toContain('fill="url(#hatch)"');
  expect(only.data).toContain('id="scale-bar"');
  const file = await download(page, () => page.locator('#section-svg').click());
  expect(file.name).toBe('box_section_X1.svg');

  // in the figure, to the right of the views
  const fig = (await page.evaluate(() => window.lithicanalyst.figure('svg')))!;
  const right = Math.max(...fig.layout.views.map((v) => v.x + v.width));
  expect(fig.layout.sections).toHaveLength(1);
  expect(fig.layout.sections[0].x).toBeGreaterThan(right);
  await page.locator('#section-in-figure').uncheck();
  expect((await page.evaluate(() => window.lithicanalyst.figure('svg')))!.layout.sections).toHaveLength(0);

  // solid fill; a second section; delete and undo; saved with the project
  await page.locator('#section-fill-solid').click();
  expect((await state(page)).sections[0].fill).toBe('solid');
  // switching modes went back to the select tool
  await page.keyboard.press('x');
  await drawSection(page, 5);
  await expect(page.locator('#section-list .section-row')).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(page.locator('#section-list .section-row')).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#section-list .section-row')).toHaveCount(2);
  const saved = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(saved.annotations.sections.map((s) => s.label)).toEqual(['X1', 'X2']);
});

/** The section marks of the figure's SVG: the dashed lines and end labels in a view, the labels over the drawings. */
async function marks(page: Page) {
  const fig = (await page.evaluate(() => window.lithicanalyst.figure('svg')))!;
  const front = fig.layout.views.find((v) => v.view === 'front')!;
  const seen = await page.evaluate((text) => {
    const root = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
    const inView = (id: string) => {
      const g = root.querySelector(`#view-${id}`)!;
      return {
        dashes: Array.from(g.querySelectorAll('polyline.section'), (p) => p.getAttribute('stroke-dasharray')),
        ys: Array.from(g.querySelectorAll('polyline.section'), (p) => (p.getAttribute('points') ?? '').split(' ').map((q) => Number(q.split(',')[1]))).flat(),
        ends: Array.from(g.querySelectorAll('g.section-labels text'), (t) => ({ text: t.textContent, x: Number(t.getAttribute('x')) })),
      };
    };
    return { front: inView('front'), left: inView('left'), titles: Array.from(root.querySelectorAll('#section-titles text'), (t) => t.textContent) };
  }, fig.data);
  return { ...seen, layout: fig.layout, frontView: front };
}

test('marks a section where it cuts the model on the figure’s views, labelled at both ends, and labels its drawing', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, boxPly());
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.locator('#frame-from-view').click();
  await page.locator('#present-tool-section').click();
  // a horizontal section of the specimen: seen edge-on from the front and from the left (the default views)
  await drawSection(page, 0);
  await openSection(page, 'figure');
  await expect(page.locator('#fig-sections')).toBeChecked();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.figure('svg').then((f) => f?.layout.sections.length ?? 0))).toBe(1);

  let m = await marks(page);
  // dashed, 1.5 mm drawn and 0.8 mm left out (600 dpi)
  expect(m.front.dashes.length).toBeGreaterThan(0);
  const [on, off] = m.front.dashes[0]!.split(' ').map(Number);
  expect(on).toBeCloseTo((1.5 * 600) / 25.4, 1);
  expect(off).toBeCloseTo((0.8 * 600) / 25.4, 1);
  // across the middle of the box (y = 0 of its 20 mm)
  for (const y of m.front.ys) expect(Math.abs(y - m.frontView.height / 2)).toBeLessThan(m.frontView.height * 0.03);
  // its label beyond either end, outside the view
  expect(m.front.ends.map((e) => e.text)).toEqual(['X1', 'X1']);
  expect(m.front.ends[0].x).toBeLessThan(0);
  expect(m.front.ends[1].x).toBeGreaterThan(m.frontView.width);
  expect(m.left.ends.map((e) => e.text)).toEqual(['X1', 'X1']);
  // the drawing has it above it
  expect(m.titles).toEqual(['X1']);
  expect(m.layout.sections[0].labelY).toBeLessThan(m.layout.sections[0].y);
  // the PNG draws the same
  expect((await page.evaluate(() => window.lithicanalyst.figure('png')))!.data.length).toBeGreaterThan(0);

  // without the positions: no lines and no end labels; the drawing keeps its label
  await page.locator('#fig-sections').uncheck();
  m = await marks(page);
  expect([m.front.dashes, m.front.ends, m.left.dashes, m.left.ends]).toEqual([[], [], [], []]);
  expect(m.titles).toEqual(['X1']);
  await page.locator('#fig-sections').check();

  // a label of one's own: at both ends, over the drawing and in the list; undone, back
  await page.locator('#section-list .section-row').first().click();
  await page.locator('#section-insp-label').fill('a');
  await expect.poll(async () => (await state(page)).sections[0].label).toBe('a');
  await expect(page.locator('#section-list .section-row .arrow-id')).toHaveText(['a']);
  m = await marks(page);
  expect(m.front.ends.map((e) => e.text)).toEqual(['a', 'a']);
  expect(m.titles).toEqual(['a']);
  await page.locator('#btn-undo').click();
  await expect.poll(async () => (await state(page)).sections[0].label).toBe('X1');
  await expect(page.locator('#section-insp-label')).toHaveValue('X1');
  m = await marks(page);
  expect(m.front.ends.map((e) => e.text)).toEqual(['X1', 'X1']);
  expect(m.titles).toEqual(['X1']);
});

// ---- the handles, the direction and the position

type Handle = 'move' | 'across' | 'square';
interface At {
  x: number;
  y: number;
}

/** The box in the present mode, seen from above, with the specimen frame of that view (X right, Y up, Z toward the viewer) unless told not to. */
async function present(page: Page, frame = true): Promise<void> {
  await openApp(page);
  await loadMesh(page, boxPly());
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await viewFromTop(page);
  if (frame) await page.locator('#frame-from-view').click();
}

async function addSections(page: Page, what: 'cross' | 'long' | 'parallel' | 'quarters'): Promise<void> {
  await page.locator('#section-add').click();
  await page.locator(`#section-add-${what}`).click();
}

const stored = async (page: Page, i = 0) => (await state(page)).sections[i];
/** The section as it is drawn (dragged: where it has come to). */
const drawn = (page: Page, i = 0) =>
  page.evaluate((k) => {
    const app = window.lithicanalyst;
    return app.sectionDrawn(app.state().sections[k].id)!;
  }, i);
const handles = (page: Page) => page.evaluate(() => window.lithicanalyst.sectionHandles());
const outline = (page: Page, handle: Handle): Promise<At[]> => page.evaluate((h) => window.lithicanalyst.sectionHandleOutline(h), handle);
const rowText = (page: Page, i = 0) => page.locator('#section-list .section-row .arrow-meta').nth(i);
const chosen = (page: Page) => page.locator('#section-dir-cross, #section-dir-long, #section-dir-parallel').evaluateAll((all) => all.filter((b) => b.getAttribute('aria-checked') === 'true').map((b) => b.id.replace('section-dir-', '')));

/** Press at one place and move to another; the button stays down. */
async function dragTo(page: Page, from: At, to: At): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await nextFrames(page);
}

/** Places on the ring seen whole from above, by the angle from its right end. */
async function ringPlaces(page: Page): Promise<(deg: number) => At> {
  const ring = (await outline(page, 'square')).slice(1);
  const c = { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
  const r = Math.hypot(ring[0].x - c.x, ring[0].y - c.y);
  return (deg) => ({ x: c.x + r * Math.cos((deg * Math.PI) / 180), y: c.y - r * Math.sin((deg * Math.PI) / 180) });
}

const near = (got: readonly number[], want: readonly number[], digits = 2) => want.forEach((v, k) => expect(got[k]).toBeCloseTo(v, digits));

test('moves a section by its arrow: the outline follows the cursor, one step takes it back, Esc leaves nothing', async ({ page }) => {
  await present(page);
  await addSections(page, 'cross');
  const id = (await stored(page)).id;
  await expect(rowText(page)).toHaveText('Cross-section 50%');
  // one size on the screen: the arrow from tip to tip, the ring's radius
  const [low, high] = await outline(page, 'move');
  expect(Math.hypot(high.x - low.x, high.y - low.y)).toBeCloseTo(56, 0);
  const ring = await outline(page, 'square');
  expect(Math.max(...ring.map((p) => p.x)) - Math.min(...ring.map((p) => p.x))).toBeCloseTo(96, 0);

  const mm = await page.evaluate(([a, b]) => Math.abs(window.lithicanalyst.project(a)!.y - window.lithicanalyst.project(b)!.y), [boxPoint(0, 0, 0), boxPoint(0, 1, 0)] as const);
  await dragTo(page, high, { x: high.x, y: high.y - 4 * mm });
  let s = await drawn(page);
  near(s.point, boxPoint(0, 4, 0), 1);
  expect(s.lines).toHaveLength(1);
  for (const p of s.lines[0].points) expect(p[1]).toBeCloseTo(s.point[1], 3);
  // the handles go with the cursor, the numbers with the section; the project does not have it yet
  expect((await outline(page, 'move'))[1].y).toBeCloseTo(high.y - 4 * mm, 0);
  await expect(page.locator('#section-pos')).toHaveValue(/^(69\.\d|70(\.\d)?)$/);
  await expect(rowText(page)).toHaveText(/^Cross-section (69\.\d|70(\.\d)?)%$/);
  near((await stored(page)).point, boxPoint(0, 0, 0), 6);
  await page.mouse.up();
  await expect.poll(async () => (await stored(page)).point[1]).toBeCloseTo(s.point[1], 6);
  expect(await chosen(page)).toEqual(['cross']);
  await page.keyboard.press('ControlOrMeta+z');
  near((await stored(page)).point, boxPoint(0, 0, 0), 6);
  near((await drawn(page)).point, boxPoint(0, 0, 0), 6);
  await expect(page.locator('#section-pos')).toHaveValue('50');

  // Esc while dragging: where it was, at once; letting go, a click on the handle, and moving it back to where it was change nothing
  await dragTo(page, high, { x: high.x, y: high.y - 40 });
  expect((await drawn(page)).point[1]).toBeGreaterThan(BOX.center[1] + 1);
  await page.keyboard.press('Escape');
  near((await drawn(page)).point, boxPoint(0, 0, 0), 6);
  await page.mouse.move(high.x, high.y - 60);
  await nextFrames(page);
  near((await drawn(page)).point, boxPoint(0, 0, 0), 6);
  await page.mouse.up();
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(id);
  await page.mouse.click(high.x, high.y);
  await dragTo(page, high, { x: high.x, y: high.y - 40 });
  await page.mouse.move(high.x, high.y);
  await page.mouse.up();
  await nextFrames(page);
  near((await stored(page)).point, boxPoint(0, 0, 0), 6);
  // (no step of theirs: the next undo takes the section away)
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#section-list .section-row')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Shift+z');

  // out of the model: stored as well, with nothing cut
  await page.locator('#section-list .section-row').click();
  await dragTo(page, high, { x: high.x, y: high.y - 15 * mm });
  await expect(rowText(page)).toHaveText('Does not cut the model');
  await page.mouse.up();
  expect((await stored(page)).point[1]).toBeCloseTo(BOX.center[1] + 15, 0);
  expect((await drawn(page)).lines).toHaveLength(0);
  await expect(rowText(page)).toHaveText('Does not cut the model');
});

test('tilts a section by its rings, onto the axes of the specimen frame unless Shift is held', async ({ page }) => {
  await present(page);
  await addSections(page, 'cross');
  // from above, the ring round `across` is seen edge on: it is not there to be taken; seen along its normal, none is
  expect(await handles(page)).toEqual(['move', 'square']);
  await page.evaluate(() => window.lithicanalyst.view([0, 1, 0], [0, 0, 1]));
  await nextFrames(page);
  expect(await handles(page)).toEqual([]);
  await page.evaluate(() => window.lithicanalyst.view([1, -1, 1], [0, 0, 1]));
  await nextFrames(page);
  expect(await handles(page)).toEqual(['move', 'across', 'square']);
  await viewFromTop(page);

  const at = await ringPlaces(page);
  await dragTo(page, at(0), at(2));
  near((await drawn(page)).across, [1, 0, 0], 9);
  expect(await chosen(page)).toEqual(['cross']);
  await page.mouse.move(at(12).x, at(12).y);
  await nextFrames(page);
  let s = await drawn(page);
  near(s.across, [Math.cos((12 * Math.PI) / 180), Math.sin((12 * Math.PI) / 180), 0], 1);
  near(s.point, boxPoint(0, 0, 0), 9);
  expect(Math.hypot(...s.normal)).toBeCloseTo(1, 12);
  expect(await chosen(page)).toEqual([]);
  await expect(page.locator('#section-tilt')).toHaveText('Tilted 12°');
  await expect(rowText(page)).toHaveText('Tilted 12°');
  // (its position is then a distance from the model's centre)
  await expect(page.locator('#section-pos')).toHaveValue('0');
  await expect(page.locator('#section-pos-after')).toHaveText('mm · from centre');
  // within 3° of the next axis: onto it, the drawing the standard way up; Shift lets it off, at once
  await page.mouse.move(at(88).x, at(88).y);
  await nextFrames(page);
  s = await drawn(page);
  near(s.normal, [-1, 0, 0], 9);
  near(s.across, [0, 1, 0], 9);
  expect(await chosen(page)).toEqual(['long']);
  await page.keyboard.down('Shift');
  await nextFrames(page);
  s = await drawn(page);
  near(s.across, [Math.cos((88 * Math.PI) / 180), Math.sin((88 * Math.PI) / 180), 0], 1);
  expect(s.across[0]).toBeGreaterThan(0.02);
  expect(await chosen(page)).toEqual([]);
  await expect(page.locator('#section-tilt')).toHaveText(/^Tilted (1\.\d|2(\.\d)?)°$/);
  await page.keyboard.up('Shift');
  await nextFrames(page);
  expect(await chosen(page)).toEqual(['long']);
  await page.mouse.up();
  near((await stored(page)).normal, [-1, 0, 0], 9);
  near((await stored(page)).across, [0, 1, 0], 9);
  await expect(rowText(page)).toHaveText('Longitudinal section 50%');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(rowText(page)).toHaveText('Cross-section 50%');
});

/** How far two colours are apart: the largest difference of a channel. */
const apart = (a: readonly number[], b: readonly number[]) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));

/** The colour of one pixel of the page. */
async function pixel(page: Page, at: At): Promise<number[]> {
  const png = await page.screenshot({ clip: { x: Math.round(at.x), y: Math.round(at.y), width: 1, height: 1 } });
  return page.evaluate(async (data) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const g = new OffscreenCanvas(1, 1).getContext('2d')!;
    g.drawImage(bmp, 0, 0);
    return Array.from(g.getImageData(0, 0, 1, 1).data.slice(0, 3));
  }, png.toString('base64'));
}

test('cuts the model where the section is dragged to, and keeps the same side when the section is turned round', async ({ page }) => {
  await present(page);
  await addSections(page, 'cross');
  await page.locator('#section-keep-front').click();
  // the upper half stays (the normal is +Y); a place in it, away from the handles, and the ground beside the model
  const place = await toScreen(page, boxPoint(14, 3, 5));
  const empty = await pixel(page, { x: (await toScreen(page, boxPoint(26, 3, 5))).x, y: place.y });
  expect(apart(await pixel(page, place), empty)).toBeGreaterThan(20);
  const [, high] = await outline(page, 'move');
  await dragTo(page, high, { x: high.x, y: high.y - 80 });
  const s = await drawn(page);
  expect(s.point[1]).toBeGreaterThan(BOX.center[1] + 4);
  const [plane] = await page.evaluate(() => window.lithicanalyst.clipPlanes());
  near(plane, [0, 1, 0, -s.point[1]], 6);
  for (const p of s.lines[0].points) expect(p[1]).toBeCloseTo(s.point[1], 3);
  expect(apart(await pixel(page, place), empty)).toBeLessThan(4);
  await page.mouse.up();
  await page.keyboard.press('ControlOrMeta+z');
  expect(apart(await pixel(page, place), empty)).toBeGreaterThan(20);

  // turned to face +X, the section takes the standard normal (−X): what stays is still the right-hand side
  const at = await ringPlaces(page);
  await dragTo(page, at(0), at(-60));
  let [now] = await page.evaluate(() => window.lithicanalyst.clipPlanes());
  expect(now[0]).toBeGreaterThan(0.8);
  await page.mouse.move(at(-89).x, at(-89).y);
  await nextFrames(page);
  [now] = await page.evaluate(() => window.lithicanalyst.clipPlanes());
  near(now, [1, 0, 0, -BOX.center[0]], 6);
  await page.mouse.up();
  expect(await stored(page)).toMatchObject({ keep: 'back' });
  near((await stored(page)).normal, [-1, 0, 0], 9);
  await expect(page.locator('#section-keep-back')).toHaveAttribute('aria-checked', 'true');
});

test('puts a section at a number, turns it to a direction, and adds the equal divisions in one step', async ({ page }) => {
  await present(page);
  // the three at once, each with its drawing; one step
  await addSections(page, 'quarters');
  await expect(page.locator('#section-list .section-row .arrow-meta')).toHaveText(['Cross-section 25%', 'Cross-section 50%', 'Cross-section 75%']);
  expect((await page.evaluate(() => window.lithicanalyst.figure('svg')))!.layout.sections).toHaveLength(3);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#section-list .section-row')).toHaveCount(0);
  expect((await page.evaluate(() => window.lithicanalyst.figure('svg')))!.layout.sections).toHaveLength(0);

  // a quarter up from the lower end: 5 of 20 mm
  await addSections(page, 'cross');
  const pos = page.locator('#section-pos'), after = page.locator('#section-pos-after');
  await expect(pos).toHaveValue('50');
  await expect(after).toHaveText('% · 10.0 mm');
  await pos.fill('25');
  await pos.press('Enter');
  near((await stored(page)).point, boxPoint(0, -5, 0), 9);
  await expect(after).toHaveText('% · 5.0 mm');
  const m = await marks(page);
  expect(m.front.ys.length).toBeGreaterThan(0);
  for (const y of m.front.ys) expect(y / m.frontView.height).toBeCloseTo(0.75, 2);
  // beyond the model: its end; what is no number: as it was; Esc: as it was
  for (const [typed, shown, y] of [['140', '100', 10], ['-3', '0', -10], ['33,33', '33.3', -3.34], ['x', '33.3', -3.34]] as const) {
    await pos.fill(typed);
    await pos.press('Enter');
    await expect(pos).toHaveValue(shown);
    expect((await stored(page)).point[1]).toBeCloseTo(BOX.center[1] + y, 6);
  }
  await pos.fill('80');
  await pos.press('Escape');
  await expect(pos).toHaveValue('33.3');
  for (let k = 0; k < 3; k++) await page.keyboard.press('ControlOrMeta+z');
  await expect(pos).toHaveValue('25');

  // the divisions not there yet; asked for again, none
  await addSections(page, 'quarters');
  await expect(page.locator('#section-list .section-row .arrow-meta')).toHaveText(['Cross-section 25%', 'Cross-section 50%', 'Cross-section 75%']);
  await addSections(page, 'quarters');
  await expect(page.locator('#section-list .section-row')).toHaveCount(3);

  // each direction in one step, about the section's point; what is drawn the right way round
  for (const [dir, normal, across, text] of [['long', [-1, 0, 0], [0, 1, 0], 'Longitudinal section 50%'], ['parallel', [0, 0, -1], [1, 0, 0], 'Parallel to the front 50%'], ['cross', [0, 1, 0], [1, 0, 0], 'Cross-section 25%']] as const) {
    await page.locator(`#section-dir-${dir}`).click();
    const s = await stored(page);
    near(s.point, boxPoint(0, -5, 0), 9);
    near(s.normal, normal, 9);
    near(s.across, across, 9);
    expect(await chosen(page)).toEqual([dir]);
    await expect(rowText(page)).toHaveText(text);
  }
  await page.locator('#section-dir-long').click();
  await page.keyboard.press('ControlOrMeta+z');
  expect(await chosen(page)).toEqual(['cross']);
  // the frame turned a quarter: the section stays, its name follows (what was low is now on the right)
  await unfold(page, 'frame-turning');
  await page.locator('#frame-rot-ccw').click();
  await expect(rowText(page)).toHaveText('Longitudinal section 75%');
  near((await stored(page)).normal, [0, 1, 0], 9);
});

test('without a specimen frame a section has no direction, and lies at a distance from the model’s centre', async ({ page }) => {
  await present(page, false);
  await page.locator('#section-add').click();
  await expect(page.locator('#section-add-why')).toHaveText('No specimen frame');
  for (const what of ['cross', 'long', 'parallel', 'quarters']) await expect(page.locator(`#section-add-${what}`)).toBeDisabled();
  await page.keyboard.press('Escape');
  await page.locator('#present-tool-section').click();
  await drawSection(page, 0);
  await page.keyboard.press('v');
  const pos = page.locator('#section-pos'), after = page.locator('#section-pos-after');
  await expect(after).toHaveText('mm · from centre');
  await expect(page.locator('#section-dir-cross')).toHaveAttribute('aria-disabled', 'true');
  await page.locator('#section-dir-long').hover();
  await expect(page.locator('.tip')).toHaveText('No specimen frame');
  const before = await stored(page);
  await page.locator('#section-dir-long').click({ force: true });
  expect(await stored(page)).toEqual(before);
  expect(await chosen(page)).toEqual([]);

  // along the normal, either way; no farther than the model reaches
  await pos.fill('-4');
  await pos.press('Enter');
  let s = await stored(page);
  expect((s.point[1] - BOX.center[1]) * s.normal[1] + (s.point[0] - BOX.center[0]) * s.normal[0] + (s.point[2] - BOX.center[2]) * s.normal[2]).toBeCloseTo(-4, 6);
  await expect(rowText(page)).toHaveText('-4.0 mm from centre');
  await pos.fill('500');
  await pos.press('Enter');
  expect((await stored(page)).point[1]).toBeCloseTo(BOX.center[1] + 10, 0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(pos).toHaveValue('-4');
  await setUnit(page, '');
  await expect(after).toHaveText('units · from centre');

  // and a tilt goes onto no axis
  const at = await ringPlaces(page);
  await dragTo(page, at(0), at(10));
  await page.mouse.move(at(2).x, at(2).y);
  await page.mouse.up();
  s = await stored(page);
  expect(s.across[1]).toBeGreaterThan(0.015);
  expect(s.across[1]).toBeLessThan(0.05);
});

test('leaves the left button to the view and to the other sections where there is no handle', async ({ page }) => {
  await present(page);
  await addSections(page, 'quarters');
  const selection = () => page.evaluate(() => window.lithicanalyst.selection());
  const ids = (await state(page)).sections.map((s) => s.id);
  expect(await handles(page)).toEqual([]);
  // a section is chosen by its outline on the model, which says its name after a pause
  const on = [await toScreen(page, boxPoint(14, -5, 5)), await toScreen(page, boxPoint(14, 0, 5)), await toScreen(page, boxPoint(14, 5, 5))];
  await page.mouse.move(on[0].x, on[0].y);
  await expect(page.locator('.tip')).toHaveText('X1 · Section');
  await page.mouse.click(on[0].x, on[0].y);
  expect(await selection()).toBe(ids[0]);
  expect(await handles(page)).toEqual(['move', 'square']);
  await page.mouse.click(on[2].x, on[2].y);
  expect(await selection()).toBe(ids[2]);

  // between the arrow and the ring, the arrow; beside both, the view
  const [, high] = await outline(page, 'move');
  await dragTo(page, { x: high.x, y: high.y - 10 }, { x: high.x + 30, y: high.y + 20 });
  let s = await drawn(page, 2);
  near(s.normal, [0, 1, 0], 9);
  expect(s.point[1]).toBeLessThan(BOX.center[1] + 4.5);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  const looked = await page.evaluate(() => window.lithicanalyst.towardViewer());
  const kept = (await state(page)).sections;
  await dragTo(page, { x: high.x + 100, y: high.y + 60 }, { x: high.x + 160, y: high.y + 90 });
  await page.mouse.up();
  expect(dist(looked!, (await page.evaluate(() => window.lithicanalyst.towardViewer()))!)).toBeGreaterThan(0.05);
  expect((await state(page)).sections).toEqual(kept);
  expect(await selection()).toBe(ids[2]);

  // none with the section tool, nor in another mode
  await page.keyboard.press('x');
  expect(await handles(page)).toEqual([]);
  await page.keyboard.press('v');
  expect((await handles(page)).length).toBeGreaterThan(0);
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#viewport')).toHaveAttribute('data-mode', 'annotate');
  expect(await handles(page)).toEqual([]);
  expect(await selection()).toBe(ids[2]);
  s = await drawn(page, 2);
  near(s.point, kept[2].point, 9);
});
