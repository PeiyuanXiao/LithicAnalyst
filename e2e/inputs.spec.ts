import type { Page } from '@playwright/test';
import { boxPly, boxPoint, type Vec3 } from './fixtures/meshes';
import { expect, loadMesh, openApp, openSection, state, test, toScreen, unfold, viewFromTop } from './helpers';

/** Landmark tool: a landmark exactly where clicked (Shift: no snapping). */
async function place(page: Page, p: Vec3): Promise<void> {
  const before = (await state(page)).landmarks.length;
  const s = await toScreen(page, p);
  await page.mouse.move(s.x, s.y, { steps: 2 });
  await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await state(page)).landmarks.length).toBe(before + 1);
}

const focusedId = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.id ?? '');
const selected = (page: Page, id: string) =>
  page.evaluate((id) => {
    const el = document.getElementById(id) as HTMLInputElement;
    return [el.selectionStart, el.selectionEnd, el.value.length];
  }, id);
const names = async (page: Page) => (await state(page)).landmarks.map((l) => l.name);

test('M alone does nothing; Shift+M switches the mode, as the mode buttons say', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, boxPly());
  await page.keyboard.press('m');
  await expect(page.locator('#app-mode-annotate')).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#app-mode-measure')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#app-mode-present').hover();
  await expect(page.locator('.tip kbd')).toHaveText('Shift+M');
});

test('a box: what it holds is selected on entry, Enter leaves it for the keys, Esc puts it back with no step; the notes take Enter', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, boxPly());
  await viewFromTop(page);
  await page.keyboard.press('k');
  await place(page, boxPoint(-10, 0, 5));
  await expect(page.locator('#landmark-name')).toHaveValue('LM1');

  // a click into it selects the name, the release does not undo that
  await page.locator('#landmark-name').click();
  expect(await selected(page, 'landmark-name')).toEqual([0, 3, 3]);
  await page.keyboard.type('east');
  await page.keyboard.press('Enter');
  expect(await focusedId(page)).not.toBe('landmark-name');
  // the keys are the app's again: K and V are tools, not letters of the name
  await page.keyboard.press('v');
  await expect(page.locator('#mode-select')).toHaveAttribute('aria-checked', 'true');
  expect(await names(page)).toEqual(['east']);

  // Esc: the name as it was, and nothing added to undo
  await page.locator('#landmark-name').click();
  await page.keyboard.type('north');
  await expect.poll(() => names(page)).toEqual(['north']);
  await page.keyboard.press('Escape');
  await expect(page.locator('#landmark-name')).toHaveValue('east');
  expect(await names(page)).toEqual(['east']);
  expect(await focusedId(page)).not.toBe('landmark-name');
  await page.locator('#btn-undo').hover();
  await expect(page.locator('.tip')).toContainText('Undo: rename landmark');
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => names(page)).toEqual(['LM1']);

  // the note: Enter is a new line, Ctrl+Enter leaves
  await page.locator('#landmark-note').click();
  await page.keyboard.type('flat');
  await page.keyboard.press('Enter');
  await page.keyboard.type('worn');
  expect(await focusedId(page)).toBe('landmark-note');
  await expect.poll(async () => (await state(page)).landmarks[0].note).toBe('flat\nworn');
  await page.keyboard.press('ControlOrMeta+Enter');
  expect(await focusedId(page)).not.toBe('landmark-note');
  await page.keyboard.press('k');
  await expect(page.locator('#mode-landmark')).toHaveAttribute('aria-checked', 'true');
  expect((await state(page)).landmarks[0].note).toBe('flat\nworn');
});

test('the undo and redo buttons say what they would do, or that there is nothing', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, boxPly());
  await page.locator('#btn-undo').hover();
  await expect(page.locator('.tip')).toContainText('Nothing to undo');
  await page.locator('#btn-redo').hover();
  await expect(page.locator('.tip')).toContainText('Nothing to redo');
  await expect(page.locator('#btn-undo')).toBeDisabled();
  // a press does nothing
  await page.locator('#btn-undo').click({ force: true });
  expect((await state(page)).landmarks).toEqual([]);
  await viewFromTop(page);
  await page.keyboard.press('k');
  await place(page, boxPoint(0, 0, 5));
  await page.locator('#btn-undo').hover();
  await expect(page.locator('.tip')).toContainText('Undo: add landmark');
  // pressed with the pointer staying: it says anew what a press would do now
  await page.locator('#btn-undo').click();
  await expect(page.locator('.tip')).toContainText('Nothing to undo');
  expect((await state(page)).landmarks).toEqual([]);
});

test('a number changed in a box, then a button of the same section pressed at once: the press counts the first time', async ({ page }) => {
  await openApp(page, 'generic');
  await loadMesh(page, boxPly());
  await openSection(page, 'gm');
  await unfold(page, 'gm-more');
  await page.locator('#gm-add-patch').click();
  await expect.poll(async () => (await state(page)).gm.patches.length).toBe(1);
  await page.locator('#gm-patch-0-count').fill('77');
  await page.locator('#gm-add-patch').click();
  await expect.poll(async () => (await state(page)).gm.patches.map((p) => p.count)).toEqual([77, 100]);
  // and a box of the section rebuilt by the change takes the focus the first time
  await page.locator('#gm-patch-0-count').fill('60');
  await page.locator('#gm-patch-1-count').click();
  await expect.poll(() => focusedId(page)).toBe('gm-patch-1-count');
  await expect.poll(async () => (await state(page)).gm.patches.map((p) => p.count)).toEqual([60, 100]);
  expect(await selected(page, 'gm-patch-1-count')).toEqual([null, null, 3]);
  await page.keyboard.type('120');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await state(page)).gm.patches.map((p) => p.count)).toEqual([60, 120]);
});
