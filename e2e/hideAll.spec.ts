import type { Page } from '@playwright/test';
import { arrowOf, drawRidges } from '../tests/drawing';
import { discoid } from '../tests/meshes';
import { boxPly, boxPoint, roofPly, t1Ply, t8Ply } from './fixtures/meshes';
import { boxScene, clickAt } from './boxScene';
import { addPlane, displayPanel, dragArrow, enterModule, expect, exportZip, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, settled, state, test, toScreen, viewFromTop } from './helpers';
import { inFolder } from './projectFiles';
import { look } from './retouchSetup';
import { openT8 } from './t8Setup';

/** Every annotation out of the view at once (Shift+H, 34w): the scan alone, and all as it was when they come back. */

test.describe.configure({ mode: 'parallel' });

const gone = (page: Page) => page.evaluate(() => window.lithicanalyst.annotationsHidden());
const selection = (page: Page) => page.evaluate(() => window.lithicanalyst.selection());
const toward = (page: Page) => page.evaluate(() => window.lithicanalyst.towardViewer());
const button = (page: Page) => page.locator('#btn-hide');

/** Hidden by the key, whatever they were. */
async function hide(page: Page): Promise<void> {
  if (!(await gone(page))) await page.keyboard.press('Shift+H');
  expect(await gone(page)).toBe(true);
}

/** The view between the toolbar and the status, without the pointer's doing. */
async function shot(page: Page): Promise<Buffer> {
  const v = (await page.locator('#viewport').boundingBox())!;
  return page.screenshot({ clip: { x: v.x + 110, y: v.y + 70, width: v.width - 240, height: v.height - 200 } });
}

/**
 * How many pixels of two shots differ by more than rounding. A label drawn again after it was out of the view can come out a level
 * lighter or darker in a pixel or two at the edges of its letters: seen without a GPU on Linux, not on Windows.
 */
const differing = (page: Page, a: Buffer, b: Buffer): Promise<number> =>
  page.evaluate(async (shots) => {
    const [p, q] = await Promise.all(
      shots.map(async (s) => {
        const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), ctx = canvas.getContext('2d')!;
        ctx.drawImage(bitmap, 0, 0);
        return ctx.getImageData(0, 0, bitmap.width, bitmap.height).data;
      }),
    );
    if (p.length !== q.length) return Infinity;
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (Math.max(Math.abs(p[i] - q[i]), Math.abs(p[i + 1] - q[i + 1]), Math.abs(p[i + 2] - q[i + 2])) > 2) n++;
    return n;
  }, [a.toString('base64'), b.toString('base64')]);

/** Shot until it is the same as `as` (the labels are laid out a moment after a frame). */
const becomes = (page: Page, as: Buffer) => expect.poll(async () => differing(page, await shot(page), as), { timeout: 15_000 }).toBe(0);

/** The view once it no longer changes. */
async function still(page: Page): Promise<Buffer> {
  await settled(page);
  let last = await shot(page);
  await expect.poll(async () => {
    await page.waitForTimeout(150);
    const now = await shot(page);
    const same = now.equals(last);
    last = now;
    return same;
  }, { timeout: 15_000 }).toBe(true);
  return last;
}

/** Hidden, the view is the scan's of `clean` (the same model without annotations); shown again, what it was. */
async function goAndComeBack(page: Page, clean: Page): Promise<void> {
  const before = await still(page), scan = await still(clean);
  expect(before.equals(scan)).toBe(false);
  await page.keyboard.press('Shift+H');
  await becomes(page, scan);
  await expect(button(page)).toHaveClass(/is-on/);
  await expect(button(page)).toHaveAttribute('aria-label', 'Show annotations (Shift+H)');
  await page.keyboard.press('Shift+H');
  await becomes(page, before);
  await expect(button(page)).not.toHaveClass(/is-on/);
  await expect(button(page)).toHaveAttribute('aria-label', 'Hide annotations (Shift+H)');
}

test('a core: the scan alone is left, in both modes, and pressed again the view is what it was to the pixel; one hidden by its own eye stays so', async ({ page, context, pageErrors }) => {
  const clean = await context.newPage();
  await openApp(clean, 'core');
  await loadMesh(clean, boxPly());
  await viewFromTop(clean);
  const ids = await boxScene(page);
  await page.mouse.move(5, 5);
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), ids.arrow);
  await goAndComeBack(page, clean);

  // one of them hidden by its eye: neither more nor less of it
  await page.evaluate((id) => window.lithicanalyst.setHidden(id, true), ids.cortex);
  await goAndComeBack(page, clean);
  expect(await page.evaluate(() => window.lithicanalyst.hidden())).toEqual([ids.cortex]);
  expect(await selection(page)).toBe(ids.arrow);

  // measuring: a plane and a measurement with them
  for (const p of [page, clean]) await p.locator('#app-mode-measure').click();
  await addPlane(page, 'curves');
  await page.keyboard.press('d');
  await clickAt(page, boxPoint(-12, -7, 5));
  await clickAt(page, boxPoint(12, 7, 5));
  await expect.poll(async () => (await state(page)).measurements.length).toBe(1);
  await page.keyboard.press('v');
  for (const p of [page, clean]) await p.mouse.move(5, 5);
  await goAndComeBack(page, clean);
  expect(pageErrors).toEqual([]);
});

test('a flake: its axis, edges, angles and what a value was measured on go with the rest; the lines of the height shading stay', async ({ page, context }) => {
  const clean = await context.newPage();
  await openApp(clean, 'flake');
  await loadMesh(clean, t8Ply());
  await openT8(page, { retouch: 14 });
  await settled(page);
  for (const p of [page, clean]) await look(p, [0, 0, 1], [0, 1, 0]);
  await page.mouse.move(5, 5);
  await goAndComeBack(page, clean);

  // the shading is the model's own look: its colours and its lines stay
  const lines = async () => (await page.evaluate(() => window.lithicanalyst.heightShading())).contours;
  const shade = async (how: 'height' | 'plain') => {
    await displayPanel(page);
    await page.locator(`#shading-${how}`).click();
    await page.locator('#btn-display').click();
    await page.mouse.move(5, 5);
  };
  await shade('height');
  await expect.poll(async () => (await lines())?.thin ?? 0).toBeGreaterThan(0);
  await hide(page);
  expect((await lines())!.shown).toBe(true);
  expect((await still(page)).equals(await still(clean))).toBe(false);
  await shade('plain');
  await becomes(page, await still(clean));
  await page.keyboard.press('Shift+H');

  for (const p of [page, clean]) await p.locator('#app-mode-measure').click();
  // a value fixed: its construction on the model
  const row = page.locator('#sidebar [data-hint]').first();
  await row.click();
  for (const p of [page, clean]) await p.mouse.move(5, 5);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.measureHint().key ?? null)).not.toBeNull();
  await goAndComeBack(page, clean);
});

test('hidden, nothing can be taken hold of, chosen or named: a press turns the view', async ({ page }) => {
  const ids = await boxScene(page);
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), ids.arrow);
  await nextFrames(page);
  const before = await state(page);
  const end = await toScreen(page, boxPoint(5, 2, 5));
  const viewport = page.locator('#viewport');
  // (shown, the end is held)
  await page.mouse.move(end.x, end.y, { steps: 2 });
  await expect(viewport).toHaveCSS('cursor', 'grab');
  await page.keyboard.press('Shift+H');
  await expect(viewport).toHaveCSS('cursor', 'default');

  await page.mouse.move(end.x + 1, end.y);
  await page.mouse.move(end.x, end.y);
  await page.waitForTimeout(500);
  await expect(page.locator('.tip')).toBeHidden();
  await expect(viewport).toHaveCSS('cursor', 'default');
  // a click on the arrow, the curve, the landmark, beside them: what is selected stays
  for (const p of [boxPoint(0, 1, 5), boxPoint(10, 0, 5), boxPoint(-15, 7, 5), boxPoint(15, -7, 5)]) {
    await clickAt(page, p);
    expect(await selection(page)).toBe(ids.arrow);
  }
  expect(await gone(page)).toBe(true);
  const from = await toward(page);
  await page.mouse.move(end.x, end.y);
  await page.mouse.down();
  await page.mouse.move(end.x + 90, end.y + 40, { steps: 6 });
  await page.mouse.up();
  expect(await toward(page)).not.toEqual(from);
  expect((await state(page)).scars).toEqual(before.scars);
  expect(await gone(page)).toBe(true);
  expect(await page.evaluate(() => window.lithicanalyst.unsaved())).toBe(true);

  // shown again, the end can be dragged
  await viewFromTop(page);
  await page.keyboard.press('Shift+H');
  await page.mouse.move(end.x, end.y, { steps: 2 });
  await expect(viewport).toHaveCSS('cursor', 'grab');
  await page.mouse.down();
  await page.mouse.move(end.x + 30, end.y + 10, { steps: 6 });
  // (not while something is held)
  await page.keyboard.press('Shift+H');
  expect(await gone(page)).toBe(false);
  await page.mouse.up();
  expect((await state(page)).scars[0].vector!.end).not.toEqual(before.scars[0].vector!.end);
});

test('drawing, choosing, undoing and changing the mode or the model bring them back first; H alone still fits the view', async ({ page }) => {
  const ids = await boxScene(page);
  const back = async (what: string, act: () => Promise<unknown>) => {
    await hide(page);
    await act();
    await expect.poll(() => gone(page), { message: what }).toBe(false);
  };
  // a tool by its key and by its button, the one in use too
  await back('A', () => page.keyboard.press('a'));
  await back('its button again', () => page.locator('#mode-draw').click());
  // beside the model it turns the view, on it it draws
  await hide(page);
  const v = (await page.locator('#viewport').boundingBox())!;
  await page.mouse.move(v.x + v.width / 2, v.y + v.height - 160);
  await page.mouse.down();
  await page.mouse.move(v.x + v.width / 2 + 5, v.y + v.height - 160);
  await page.mouse.up();
  expect(await gone(page)).toBe(true);
  await viewFromTop(page);
  await back('a press with it on the model', async () => {
    const a = await toScreen(page, boxPoint(-5, -3, 5)), b = await toScreen(page, boxPoint(5, -3, 5));
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    // (from the press on: what is drawn is seen)
    expect(await gone(page)).toBe(false);
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
  });
  await expect.poll(async () => (await state(page)).scars.filter((s) => s.vector).length).toBe(2);
  const drawn = await selection(page);
  expect(drawn).not.toBe(ids.arrow);
  // the select tool draws nothing
  await hide(page);
  await page.keyboard.press('v');
  expect(await gone(page)).toBe(true);

  await openSection(page, 'arrows');
  const row = (id: string) => page.locator(`#scar-list li[data-id="${id}"] .arrow-id`);
  await back('a row of a list', () => row(ids.arrow).click());
  await back('the row chosen already', () => row(ids.arrow).click());
  await back(']', () => page.keyboard.press(']'));
  await back('[', () => page.keyboard.press('['));

  const arrows = async () => (await state(page)).scars.filter((s) => s.vector).length;
  await back('Ctrl+Z', () => page.keyboard.press('Control+z'));
  expect(await arrows()).toBe(1);
  await back('Ctrl+Y', () => page.keyboard.press('Control+y'));
  expect(await arrows()).toBe(2);
  await back('the undo button', () => page.locator('#btn-undo').click());
  await back('the redo button', () => page.locator('#btn-redo').click());
  expect(await arrows()).toBe(2);
  // a point of a curve being drawn
  await page.keyboard.press('p');
  await clickAt(page, boxPoint(-15, 0, 5));
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.curveDraft()?.length ?? 0)).toBeGreaterThan(0);
  await back('Ctrl+Z with the curve begun', () => page.keyboard.press('Control+z'));
  await page.keyboard.press('Escape');

  await back('Shift+M', () => page.keyboard.press('Shift+M'));
  await expect(page.locator('#app-mode-measure')).toHaveAttribute('aria-checked', 'true');
  await expect(button(page)).toBeVisible();
  await back('a measuring tool', () => page.keyboard.press('d'));
  await back('a click with it', () => clickAt(page, boxPoint(-15, 0, 5)));
  await page.keyboard.press('Escape');
  await back('the present mode', () => page.locator('#app-mode-present').click());
  // not in the other modes
  for (const mode of ['present', 'compare']) {
    await page.locator(`#app-mode-${mode}`).click();
    await expect(button(page)).toBeHidden();
    await page.keyboard.press('Shift+H');
    expect(await gone(page), mode).toBe(false);
  }

  // H fits the view and hides nothing, Shift+H the other way round
  await page.locator('#app-mode-annotate').click();
  await viewFromTop(page);
  const at = await toScreen(page, boxPoint(10, 5, 5));
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, 400);
  await nextFrames(page, 3);
  const zoomed = await toScreen(page, boxPoint(10, 5, 5)), corner = await toScreen(page, boxPoint(-10, -5, 5));
  await page.keyboard.press('Shift+H');
  await nextFrames(page, 3);
  expect(await toScreen(page, boxPoint(10, 5, 5))).toEqual(zoomed);
  expect(await toScreen(page, boxPoint(-10, -5, 5))).toEqual(corner);
  await page.keyboard.press('h');
  await expect.poll(() => toScreen(page, boxPoint(-10, -5, 5))).not.toEqual(corner);
  expect(await gone(page)).toBe(true);

  await back('another model', () => loadMesh(page, roofPly()));
  await hide(page);
  await page.reload();
  await page.waitForFunction(() => !!window.lithicanalyst);
  await enterModule(page, 'core');
  await loadMesh(page, t1Ply());
  expect(await gone(page)).toBe(false);
});

test('a key that changes or deletes what is selected brings them back first; with nothing selected it does nothing', async ({ page }) => {
  const ids = await boxScene(page);
  const select = (id: string | null) => page.evaluate((x) => window.lithicanalyst.selectForTest(x), id);
  const attributes = async () => (await state(page)).scars.find((s) => s.id === ids.arrow)!.attributes;
  const back = async (id: string, key: string) => {
    await select(id);
    await hide(page);
    await page.keyboard.press(key);
    expect(await gone(page), key).toBe(false);
  };

  await select(null);
  await hide(page);
  const before = await state(page);
  for (const key of ['Delete', 'Backspace', '2', 'Shift+Digit2', 'Numpad3']) {
    await page.keyboard.press(key);
    expect(await gone(page), key).toBe(true);
  }
  expect(await state(page)).toEqual(before);

  // the completeness and the termination of an arrow, the type of a curve and of a region
  await back(ids.arrow, '2');
  expect((await attributes()).completeness).not.toBe(before.scars[0].attributes.completeness);
  await back(ids.arrow, 'Shift+Digit2');
  expect((await attributes()).termination).not.toBe(before.scars[0].attributes.termination);
  await back(ids.curve, '2');
  expect((await state(page)).curves[0].attributes.type).not.toBe(before.curves[0].attributes.type);
  await back(ids.cortex, '3');
  expect((await state(page)).regions[1].type).not.toBe(before.regions[1].type);

  // the relation just recorded, by the keys of its bar
  await page.keyboard.press('a');
  await dragArrow(page, boxPoint(-5, -3, 5), boxPoint(5, -3, 5));
  await expect.poll(async () => (await state(page)).scars.filter((s) => s.vector).length).toBe(2);
  await page.keyboard.press('b');
  await clickAt(page, boxPoint(0, 1, 5));
  await clickAt(page, boxPoint(0, -3, 5));
  await expect.poll(async () => (await state(page)).relations.map((r) => r.kind)).toEqual(['a_cuts_b']);
  await hide(page);
  await page.keyboard.press('3');
  expect(await gone(page)).toBe(false);
  expect((await state(page)).relations.map((r) => r.kind)).toEqual(['indeterminate']);
  await page.keyboard.press('v');

  await back(ids.landmark, 'Delete');
  expect((await state(page)).landmarks).toEqual([]);
  await back(ids.cortex, 'Backspace');
  expect((await state(page)).regions.map((r) => r.id)).toEqual([ids.scar]);

  // measuring: a distance
  await page.locator('#app-mode-measure').click();
  await page.keyboard.press('d');
  await clickAt(page, boxPoint(-12, -7, 5));
  await clickAt(page, boxPoint(12, 7, 5));
  await expect.poll(async () => (await state(page)).measurements.length).toBe(1);
  await page.keyboard.press('v');
  await back((await state(page)).measurements[0].id, 'Delete');
  expect((await state(page)).measurements).toEqual([]);
});

test('filling regions, and looking through those left to the user, bring them back first', async ({ page }) => {
  const core = discoid(35, 25, 0, 0, 24);
  await mockFolder(page, 'cores', inFolder('D1.ply', core, (s) => {
    drawRidges(s, core);
    core.scars.forEach((k, i) => i !== 4 && arrowOf(s, k.start, k.end));
  }));
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('D1.ply');
  await settled(page);
  await openSection(page, 'regions');
  await hide(page);
  await page.locator('#region-fill').click();
  await expect.poll(async () => (await state(page)).regions.length).toBe(17);
  expect(await gone(page)).toBe(false);
  await hide(page);
  await page.locator('#region-fill-pending').click();
  expect(await gone(page)).toBe(false);
});

test('hidden or shown, the tables, the project file and the figures are the same', async ({ page }) => {
  await openT8(page, { retouch: 14 });
  await settled(page);
  await page.locator('#btn-export').click();
  const keys = await page.locator('.export-list input[data-key]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key!));
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  /** Everything there is to export, and the figure, without the times. */
  const all = async () => {
    const files = await exportZip(page, ...keys);
    const svg = (await page.evaluate(() => window.lithicanalyst.figure('svg')))!.data, png = (await page.evaluate(() => window.lithicanalyst.figure('png')))!.data;
    return Object.fromEntries(Object.entries({ ...files, svg, png }).map(([name, text]) => [name, text.replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)/g, '')]));
  };
  const shown = await all();
  expect(Object.keys(shown).length).toBeGreaterThan(7);
  const steps = await page.evaluate(() => window.lithicanalyst.unsaved());
  await hide(page);
  const hidden = await all();
  expect(Object.keys(hidden)).toEqual(Object.keys(shown));
  for (const name of Object.keys(shown)) expect(hidden[name] === shown[name], name).toBe(true);
  // a figure drawn meanwhile leaves the view as it was
  expect(await gone(page)).toBe(true);
  expect(await page.evaluate(() => window.lithicanalyst.unsaved())).toBe(steps);
});

for (const langs of [['en', 'zh', 'de'], ['es', 'fr', 'ko'], ['it', 'vi'], ['ru', 'ja']]) test(`the toolbar has room for it in the narrowest window (${langs.join(', ')})`, async ({ page }) => {
  await openApp(page, 'flake');
  await loadMesh(page, t1Ply());
  for (const lang of langs) {
    await page.setViewportSize({ width: 1280, height: 800 });
    if (lang !== 'en') {
      await page.locator('#btn-lang').click();
      await page.locator(`#lang-${lang}`).click();
    }
    // in a window of the usual width it takes one row, with the curve tool's snapping too (the other languages have longer words):
    // a second one would cover the top of the model
    if (['en', 'zh', 'ja', 'ko'].includes(lang)) {
      await page.keyboard.press('p');
      await expect(page.locator('#snap-control')).toBeVisible();
      await expect.poll(async () => (await page.locator('.vp-toolbar').boundingBox())!.height, { message: lang }).toBeLessThan(60);
    }
    for (const width of [1000, 400, 320]) {
      await page.setViewportSize({ width, height: 800 });
      // (the tool with the longest name of all, by its key)
      for (const key of ['w', 't']) {
        await page.keyboard.press(key);
        await nextFrames(page);
        const at = await page.evaluate(() => {
          const box = (e: Element) => e.getBoundingClientRect().toJSON() as DOMRect;
          return { view: box(document.querySelector('#viewport')!), bar: box(document.querySelector('.vp-toolbar')!), display: box(document.querySelector('#btn-display')!), buttons: [...document.querySelectorAll('.vp-toolbar .tool-btn')].map(box).filter((b) => b.width > 0) };
        });
        const where = `${lang} ${width} ${key}`;
        const inside = (a: DOMRect, b: DOMRect) => a.left >= b.left - 0.5 && a.right <= b.right + 0.5 && a.top >= b.top - 0.5 && a.bottom <= b.bottom + 0.5;
        const apart = (a: DOMRect, b: DOMRect) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
        expect(at.buttons.length, where).toBe(12);
        expect(inside(at.bar, at.view), where).toBe(true);
        expect(apart(at.bar, at.display), where).toBe(true);
        at.buttons.forEach((b, i) => {
          expect(inside(b, at.bar), where).toBe(true);
          for (const c of at.buttons.slice(i + 1)) expect(apart(b, c), where).toBe(true);
        });
      }
    }
  }
});

