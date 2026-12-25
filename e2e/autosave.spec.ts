import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { boxPly, boxPoint, roofPly, roofPoint } from './fixtures/meshes';
import { download, dragArrow, enterModule, expect, fileMenu, folderText, loadMesh, mockFilePickers, mockFolder, openApp, openMockFolder, pickerLog, state, test, viewFromTop } from './helpers';

const PREFIX = 'lithicanalyst:autosave:';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
const autosaves = (page: Page) => page.evaluate((p) => Object.keys(localStorage).filter((k) => k.startsWith(p)).sort(), PREFIX);
/** What a page being left does: an autosave still waiting for its moment is written now. */
const leavePage = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('pagehide')));
const projectPath = (mesh: string) => `LithicAnalyst/projects/${mesh}.lithicanalyst.json`;
const arrowsIn = async (page: Page, mesh: string) => JSON.parse((await folderText(page, projectPath(mesh))) ?? '{}').annotations?.scars?.length ?? 0;

async function arrowOnBox(page: Page, y = 0): Promise<void> {
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, boxPoint(-10, y, 5), boxPoint(10, y + 3, 5));
}

/** The autosaves of other models that `fillStorage` leaves, by their number: 1 is the oldest. */
const others = (...days: number[]) => days.map((d) => `${PREFIX}other-0${d}`);

/** Fill the browser's storage to the last character: an old autosave of another model for each of `downloaded` (whether it was, since), then a preference. */
async function fillStorage(page: Page, downloaded: boolean[]): Promise<void> {
  await page.evaluate(
    ([prefix, of]: [string, boolean[]]) => {
      for (const [i, downloaded] of of.entries()) {
        const day = String(i + 1).padStart(2, '0');
        localStorage.setItem(`${prefix}other-${day}`, JSON.stringify({ savedAt: `2026-01-${day}T00:00:00.000Z`, path: null, ...(downloaded && { downloaded }), file: { modifiedAt: `2026-01-${day}T00:00:00.000Z`, pad: 'x'.repeat(400_000) } }));
      }
      let pad = '';
      for (let step = 4_000_000; step >= 1; step = Math.floor(step / 2)) {
        for (;;) {
          try {
            localStorage.setItem('lithicanalyst:pref:filler', JSON.stringify(pad + 'x'.repeat(step)));
            pad += 'x'.repeat(step);
          } catch {
            break;
          }
        }
      }
    },
    [PREFIX, downloaded] as [string, boolean[]],
  );
}

test('in a writable folder a model written to its project file leaves no autosave behind', async ({ page }) => {
  await mockFolder(page, 'cores', { 'a.ply': boxPly().buffer, 'b.ply': roofPly().buffer, 'c.ply': boxPly().buffer });
  // (which autosaves were written, for those gone again a moment later)
  await page.addInitScript((prefix) => {
    const written: string[] = ((window as unknown as { __autosaved: string[] }).__autosaved = []);
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k: string, v: string) {
      set.call(this, k, v);
      if (k.startsWith(prefix) && !k.endsWith('__probe')) written.push(k.split(':').pop()!);
    };
  }, PREFIX);
  const autosaved = () => page.evaluate(() => [...new Set((window as unknown as { __autosaved: string[] }).__autosaved)]);
  await openApp(page);
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a.ply');

  // the autosave comes first (600 ms), the folder's copy after it (800 ms)
  await arrowOnBox(page);
  await expect.poll(() => arrowsIn(page, 'a.ply')).toBe(1);
  expect(await autosaved()).toEqual(['a.ply']);
  await expect.poll(() => autosaves(page)).toEqual([]);

  await page.keyboard.press('PageDown');
  await expect.poll(() => meshName(page)).toBe('b.ply');
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, roofPoint(12, 30), roofPoint(9, 42));
  await expect.poll(() => arrowsIn(page, 'b.ply')).toBe(1);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.folderSavePending())).toBe(false);
  await leavePage(page);
  expect(await autosaves(page)).toEqual([]);

  // the folder's copy first: stepping on writes it at once, with the autosave still to come
  await page.keyboard.press('PageDown');
  await expect.poll(() => meshName(page)).toBe('c.ply');
  await arrowOnBox(page);
  await page.keyboard.press('PageUp');
  await expect.poll(() => meshName(page)).toBe('b.ply');
  expect(await arrowsIn(page, 'c.ply')).toBe(1);
  await leavePage(page);
  expect(await autosaves(page)).toEqual([]);
});

test('the autosave goes once the project is saved to a file, and stays with a download', async ({ page }) => {
  await mockFilePickers(page);
  await openApp(page);
  await loadMesh(page, boxPly());
  const own = `${PREFIX}${sha(boxPly().buffer)}`;
  await arrowOnBox(page);
  await expect.poll(() => autosaves(page)).toEqual([own]);
  await page.locator('#btn-save-project').click();
  await expect.poll(async () => (await pickerLog(page)).writes).toBe(1);
  await expect.poll(() => autosaves(page)).toEqual([]);

  // an edit, then saved before its autosave was due: none is written after
  await arrowOnBox(page, -5);
  await page.locator('#btn-save-project').click();
  await expect.poll(async () => (await pickerLog(page)).writes).toBe(2);
  await leavePage(page);
  expect(await autosaves(page)).toEqual([]);

  // a browser that can only download: whether the file arrived cannot be known
  await page.evaluate(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true }));
  await fileMenu(page, '#btn-close-model');
  await enterModule(page);
  await loadMesh(page, boxPly());
  await arrowOnBox(page);
  await download(page, () => page.locator('#btn-save-project').click());
  await expect.poll(() => autosaves(page)).toEqual([own]);
});

test('a full storage: of the other models’ autosaves those in a file make room, the oldest first, without a word', async ({ page }) => {
  await openApp(page);
  await fillStorage(page, [false, true, true, false]);
  expect(await autosaves(page)).toEqual(others(1, 2, 3, 4));
  const filler = await page.evaluate(() => localStorage.getItem('lithicanalyst:pref:filler')!.length);
  await loadMesh(page, boxPly());
  await arrowOnBox(page);
  // one of them is room enough: not the oldest of all, which is in no file
  const own = `${PREFIX}${sha(boxPly().buffer)}`;
  await expect.poll(() => autosaves(page)).toEqual([own, ...others(1, 3, 4)].sort());
  expect(await page.evaluate((k) => JSON.parse(localStorage.getItem(k)!).file.annotations.scars.length, own)).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('lithicanalyst:pref:filler')!.length)).toBe(filler);
  await expect(page.locator('.toast', { hasText: 'autosave storage is full' })).toHaveCount(0);
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('#start-page')).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0);
});

test('a storage nothing can be cleared from: only edits that are in no file are asked about', async ({ page }) => {
  await mockFolder(page, 'cores', { 'a.ply': boxPly().buffer });
  await openApp(page);
  // other models' autosaves that are in no file: they may be the only copy, and stay
  await fillStorage(page, [false, false]);
  const kept = () => page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)?.length ?? null), others(1, 2));
  const before = await kept();
  // full from the start of the session, too
  await page.reload();
  await page.waitForFunction(() => !!window.lithicanalyst);
  await enterModule(page);
  const full = page.locator('.toast', { hasText: 'autosave storage is full' });

  // a writable folder: closed right after the edit, and a moment later
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a.ply');
  await arrowOnBox(page);
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('#start-page')).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0);
  expect(await arrowsIn(page, 'a.ply')).toBe(1);
  await enterModule(page);
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).scars.length).toBe(1);
  await arrowOnBox(page, -5);
  await expect.poll(() => arrowsIn(page, 'a.ply')).toBe(2);
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('#start-page')).toBeVisible();
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(full).toHaveCount(0);

  // a model on its own: its edits would be lost, and it says so
  await enterModule(page);
  await loadMesh(page, boxPly());
  await arrowOnBox(page);
  await expect(full).toBeVisible();
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('.modal')).toContainText('the changes will be lost');
  await page.locator('.modal [data-choice="no"]').click();
  expect((await state(page)).scars).toHaveLength(1);
  expect(await autosaves(page)).toEqual(others(1, 2));
  expect(await kept()).toEqual(before);
});

test('an autosave not taken up in a folder: the model’s project file opens, never an empty project over it', async ({ page }) => {
  await mockFolder(page, 'cores', { 'a.ply': boxPly().buffer, 'b.ply': roofPly().buffer });
  await openApp(page);
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a.ply');
  await arrowOnBox(page);
  await expect.poll(() => arrowsIn(page, 'a.ply')).toBe(1);
  const written = await folderText(page, projectPath('a.ply'));

  /** With b.ply open, leave an autosave of a.ply later than its project file; then open a.ply. */
  const openWithAutosave = async (kind: 'two arrows' | 'nothing in it' | 'not a project') => {
    await page.keyboard.press('PageDown');
    await expect.poll(() => meshName(page)).toBe('b.ply');
    await page.evaluate(
      ([key, text, what]) => {
        const file = { ...JSON.parse(text), modifiedAt: new Date(Date.now() + 60_000).toISOString() };
        const s = file.annotations.scars;
        if (what === 'two arrows') s.push({ ...structuredClone(s[0]), id: 'later', label: 'S2' });
        if (what === 'nothing in it') s.length = 0;
        if (what === 'not a project') file.annotations = 'broken';
        localStorage.setItem(key, JSON.stringify({ savedAt: file.modifiedAt, path: 'a.ply', file }));
      },
      [`${PREFIX}${sha(boxPly().buffer)}:a.ply`, written!, kind],
    );
    await page.keyboard.press('PageUp');
    await expect.poll(() => meshName(page)).toBe('a.ply');
  };
  const arrows = async () => (await state(page)).scars.length;
  const dialog = page.getByRole('dialog');

  // declined: the project file, and that is what the button says
  await openWithAutosave('two arrows');
  await expect(dialog).toContainText('Restore your last session?');
  await dialog.getByRole('button', { name: 'Open project file' }).click();
  await expect.poll(arrows).toBe(1);
  expect(await folderText(page, projectPath('a.ply'))).toBe(written);
  // taken up: the autosave, and the project file has it at once
  await openWithAutosave('two arrows');
  await dialog.getByRole('button', { name: 'Restore' }).click();
  await expect.poll(arrows).toBe(2);
  await expect.poll(() => arrowsIn(page, 'a.ply')).toBe(2);
  // nothing to offer, or not readable: the project file, with no question
  await openWithAutosave('nothing in it');
  await expect.poll(arrows).toBe(2);
  await openWithAutosave('not a project');
  await expect.poll(arrows).toBe(2);
  await expect(dialog).toBeHidden();

  // the next edit adds to the project
  await arrowOnBox(page, 4);
  await expect.poll(() => arrowsIn(page, 'a.ply')).toBe(3);
});

test('in a read-only folder two models with the same bytes are each offered their own autosave', async ({ page }, info) => {
  const dir = info.outputPath('cores');
  await mkdir(dir, { recursive: true });
  for (const name of ['one.ply', 'two.ply']) await writeFile(join(dir, name), boxPly().buffer);
  await page.addInitScript(() => Object.defineProperty(window, 'showDirectoryPicker', { value: undefined }));
  const openFolder = async () => {
    const chooser = page.waitForEvent('filechooser');
    await fileMenu(page, '#btn-open-folder');
    await (await chooser).setFiles(dir);
    await expect.poll(() => meshName(page)).toBe('one.ply');
  };
  await openApp(page);
  await openFolder();
  await arrowOnBox(page);
  // (stepping on keeps the edits in memory before the autosave is due: it is written all the same)
  await page.keyboard.press('PageDown');
  await expect.poll(() => meshName(page)).toBe('two.ply');
  await arrowOnBox(page, -5);
  await arrowOnBox(page, 4);
  const keys = ['one.ply', 'two.ply'].map((n) => `${PREFIX}${sha(boxPly().buffer)}:${n}`);
  await expect.poll(() => page.evaluate((ks) => ks.map((k) => JSON.parse(localStorage.getItem(k) ?? 'null')?.file.annotations.scars.length ?? null), keys)).toEqual([1, 2]);

  // the page is gone without a download: each model has its own
  await page.reload();
  await page.waitForFunction(() => !!window.lithicanalyst);
  await enterModule(page);
  await openFolder();
  const dialog = page.getByRole('dialog');
  for (const [name, n] of [['one.ply', 1], ['two.ply', 2]] as const) {
    if (name !== 'one.ply') {
      await page.keyboard.press('PageDown');
      await expect.poll(() => meshName(page)).toBe(name);
    }
    await expect(dialog).toContainText('Restore your last session?');
    await dialog.getByRole('button', { name: 'Restore' }).click();
    await expect.poll(async () => (await state(page)).scars.length).toBe(n);
  }
});
