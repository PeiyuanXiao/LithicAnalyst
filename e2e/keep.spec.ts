import type { Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { updateSpecimen } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { boxOfHeight, boxPoint, toBinaryPly } from './fixtures/meshes';
import { dragArrow, dropFiles, enterModule, expect, exportFile, exportHere, fileMenu, folderPaths, folderText, folderTrouble, holdRead, letRead, loadMesh, mockFilePickers, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, pickerLog, putInFolder, readsHeld, setAnnotator, setPickers, settled, SharedFolder, state, test, unzip, viewFromTop, waitForMesh } from './helpers';
import { annotated, backupsAmong, held, projectOn, projectPath, sha256 } from './projectFiles';

/** Annotations are written into their own model's file only, and no file goes without a copy: looked at on the disk, not on the screen. */

const box = (h: number): Buffer => toBinaryPly(boxOfHeight(h));
const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const arrows = async (page: Page) => (await state(page)).scars.length;
const onScreen = async (page: Page) => (await state(page)).mesh?.sha256 ?? null;
const inFolder = async (page: Page, model: string) => held(await folderText(page, projectPath(model)));
const backups = async (page: Page, model = '') => backupsAmong(await folderPaths(page), model);
const chosenRow = (page: Page) => page.locator('#workspace-list .ws-row[aria-selected="true"] .ws-path');
const toast = (page: Page, text: string) => page.locator('.toast').filter({ hasText: text });
/** Counts a message from now on, each time it comes up, however soon it goes again. */
async function timesSaid(page: Page, text: string): Promise<() => Promise<number>> {
  const seen = await page.evaluateHandle((said) => {
    const count = { times: 0 };
    new MutationObserver((changes) => {
      for (const c of changes) for (const n of c.addedNodes) if (n.textContent?.includes(said)) count.times++;
    }).observe(document.querySelector('.toast-host')!, { childList: true });
    return count;
  }, text);
  return () => seen.evaluate((s) => s.times);
}
const dialog = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('.modal-title') });
const answer = (page: Page, id: string) => page.locator(`.modal [data-choice="${id}"]`).click();
/** A press beside the dialog, on what lies over the rest of the page. */
const besideDialog = (page: Page) => page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });
/** What a page being left does: an autosave still waiting for its moment is written now. */
const leavePage = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('pagehide')));
const autosaved = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lithicanalyst:autosave:')).map((k) => JSON.parse(localStorage.getItem(k)!).file.annotations.scars.length as number));

/** An arrow across the top of a box of height `h`, `y` along it. */
async function arrow(page: Page, y = 0, h = 10): Promise<void> {
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, boxPoint(0, y, h / 2), boxPoint(12, y + 1, h / 2));
}

async function openFolder(page: Page, first: string): Promise<void> {
  await openMockFolder(page);
  await waitForMesh(page, first);
}

// ------------------------------------------------------------------ into its own file

test('a model opened from elsewhere is none of the folder’s, whatever its name: nothing of it is written there', async ({ page }) => {
  const [own, other] = [box(10), box(12)];
  await mockFolder(page, 'cores', { 'box.ply': own, ...projectOn('box.ply', own, annotated(12)) });
  await mockFilePickers(page);
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await expect.poll(() => arrows(page)).toBe(12);
  await settled(page);
  const before = await folderText(page, projectPath('box.ply'));

  await loadMesh(page, file('box.ply', other));
  await expect.poll(() => onScreen(page)).toBe(sha256(other));
  expect(await arrows(page)).toBe(0);
  await expect(page.locator('#workspace-list .ws-row')).toHaveCount(1);
  await expect(chosenRow(page)).toHaveCount(0);
  await arrow(page, 0, 12);
  await settled(page);
  expect(await folderText(page, projectPath('box.ply'))).toBe(before);
  expect(await folderPaths(page)).toEqual(['box.ply', projectPath('box.ply')].sort());
  // Save asks where, as without a folder
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(async () => (await pickerLog(page)).writes).toBe(1);
  expect(held((await pickerLog(page)).files['box.lithicanalyst.json'])).toMatchObject({ arrows: 1, sha256: sha256(other) });
  expect(await folderText(page, projectPath('box.ply'))).toBe(before);

  // the folder's own again, as it was
  await page.locator('#workspace-list .ws-row').click();
  await expect.poll(() => arrows(page)).toBe(12);
  await expect(chosenRow(page)).toHaveText('box.ply');
  await arrow(page, 5);
  await expect.poll(() => inFolder(page, 'box.ply')).toMatchObject({ arrows: 13, sha256: sha256(own) });
});

test('the tables name the file of the model on the screen: one from elsewhere is exported as without a folder', async ({ page }) => {
  const [own, other] = [box(10), box(12)];
  await mockFolder(page, 'cores', { 'site/box.ply': own, ...projectOn('site/box.ply', own, annotated(2)) });
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await loadMesh(page, file('box.ply', other));
  await expect.poll(() => onScreen(page)).toBe(sha256(other));
  await settled(page);
  await page.locator('#app-mode-measure').click();
  const before = await folderPaths(page);
  const [away] = parseCsv((await exportFile(page, 'measurements')).text);
  expect([away.file, Number(away.volume)]).toEqual(['box.ply', 40 * 20 * 12]);
  expect(await folderPaths(page)).toEqual(before);

  await page.locator('#workspace-list .ws-row').click();
  await expect.poll(() => arrows(page)).toBe(2);
  await settled(page);
  const files = await exportHere(page, 'measurements');
  const [there] = parseCsv(files['box_measurements.csv']);
  expect([there.file, Number(there.volume)]).toEqual(['site/box.ply', 40 * 20 * 10]);
  expect(JSON.parse(files['manifest.json']).specimens).toMatchObject([{ file: 'site/box.ply', sha256: sha256(own), project: projectPath('site/box.ply') }]);
});

test('the next model cannot be read: the one on the screen stays, in the list too, and is worked on in its own file', async ({ page }) => {
  const [a, b] = [box(10), box(12)];
  await mockFolder(page, 'cores', { 'a/box.ply': a, 'b/box.ply': b, ...projectOn('a/box.ply', a, annotated(3)), ...projectOn('b/box.ply', b, annotated(9, 0, 12)) });
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await expect.poll(() => arrows(page)).toBe(3);
  const before = await folderText(page, projectPath('b/box.ply'));
  const stays = async (n: number, y: number) => {
    await expect(toast(page, 'b/box.ply: ').last()).toBeVisible();
    expect(await onScreen(page)).toBe(sha256(a));
    await expect(chosenRow(page)).toHaveText('a/box.ply');
    await arrow(page, y);
    await expect.poll(() => inFolder(page, 'a/box.ply')).toMatchObject({ arrows: n, sha256: sha256(a) });
    expect(await folderText(page, projectPath('b/box.ply'))).toBe(before);
  };
  // in the way of another program
  await folderTrouble(page, { unreadable: ['b/box.ply'] });
  await page.keyboard.press('PageDown');
  await stays(4, 2);
  // broken
  await folderTrouble(page, { unreadable: [] });
  await putInFolder(page, 'b/box.ply', b.subarray(0, 300));
  await page.locator('.ws-row[data-index="1"]').click();
  await stays(5, 4);
  // gone
  await putInFolder(page, 'b/box.ply', null);
  await page.locator('.ws-row[data-index="1"]').click();
  await stays(6, 6);
  // and back
  await putInFolder(page, 'b/box.ply', b);
  await page.locator('.ws-row[data-index="1"]').click();
  await expect.poll(() => arrows(page)).toBe(9);
  expect(await folderText(page, projectPath('b/box.ply'))).toBe(before);
  expect(await backups(page)).toEqual([]);
});

test('models that take long to read: the last one asked for is opened, and what is done meanwhile stays with the one on the screen', async ({ page }) => {
  const [a, b, c] = [box(10), box(12), box(14)];
  await mockFolder(page, 'cores', { 'a/box.ply': a, 'b/box.ply': b, 'c/box.ply': c, ...projectOn('a/box.ply', a, annotated(3)), ...projectOn('b/box.ply', b, annotated(9, 0, 12)) });
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await expect.poll(() => arrows(page)).toBe(3);
  const before = await folderText(page, projectPath('b/box.ply'));
  await holdRead(page, 'b/box.ply');
  await page.keyboard.press('PageDown');
  await expect.poll(() => readsHeld(page, 'b/box.ply')).toBe(1);
  // the first is still the one shown, and is what an arrow is taken from
  await expect(chosenRow(page)).toHaveText('a/box.ply');
  await page.evaluate(() => window.lithicanalyst.selectForTest(window.lithicanalyst.state().scars[0].id));
  await page.keyboard.press('Delete');
  await expect.poll(() => inFolder(page, 'a/box.ply')).toMatchObject({ arrows: 2, sha256: sha256(a) });
  // on to the third, which is there at once; the second comes too late
  await page.keyboard.press('PageDown');
  await expect.poll(() => onScreen(page)).toBe(sha256(c));
  await letRead(page, 'b/box.ply');
  await settled(page);
  expect(await onScreen(page)).toBe(sha256(c));
  await expect(chosenRow(page)).toHaveText('c/box.ply');
  await arrow(page, 0, 14);
  await expect.poll(() => inFolder(page, 'c/box.ply')).toMatchObject({ arrows: 1, sha256: sha256(c) });
  // back to the first while the second is being read: that is given up
  await page.locator('.ws-row[data-index="0"]').click();
  await expect.poll(() => onScreen(page)).toBe(sha256(a));
  await holdRead(page, 'b/box.ply');
  await page.keyboard.press('PageDown');
  await expect.poll(() => readsHeld(page, 'b/box.ply')).toBe(1);
  await page.keyboard.press('PageUp');
  await letRead(page, 'b/box.ply');
  await settled(page);
  expect(await onScreen(page)).toBe(sha256(a));
  await expect(page.locator('.busy')).toBeHidden();
  expect(await arrows(page)).toBe(2);
  expect(await folderText(page, projectPath('b/box.ply'))).toBe(before);
  expect(await backups(page)).toEqual([]);
});

test('a question still open about one model is answered for no other', async ({ page }) => {
  const [a, b] = [box(10), box(12)];
  await openApp(page, 'core');
  await loadMesh(page, file('a.ply', a));
  await arrow(page);
  await arrow(page, 4);
  await leavePage(page);
  await page.reload();
  await page.waitForFunction(() => !!window.lithicanalyst);
  await enterModule(page, 'core');
  await dropFiles(page, file('a.ply', a));
  await expect(dialog(page)).toContainText('Restore your last session?');
  // another model takes its place: with the question
  await dropFiles(page, file('b.ply', b));
  await expect.poll(() => onScreen(page)).toBe(sha256(b));
  await expect(dialog(page)).toHaveCount(0);
  await settled(page);
  expect(await arrows(page)).toBe(0);
  // which is asked again with the first
  await dropFiles(page, file('a.ply', a));
  await expect(dialog(page)).toContainText('2 arrow(s)');
  await answer(page, 'yes');
  await expect.poll(() => arrows(page)).toBe(2);
});

// ------------------------------------------------------------------ the file on the disk

test('two windows on one folder: neither writes over what the other has done; the user says which stays', async ({ page, context }) => {
  const a = box(10);
  const folder = new SharedFolder({ 'box.ply': a });
  const second = await context.newPage();
  const errors: string[] = [];
  second.on('pageerror', (e) => errors.push(e.message));
  for (const p of [page, second]) {
    await mockFolder(p, 'cores', folder);
    await openApp(p, 'core');
    await openFolder(p, 'box.ply');
  }
  const disk = () => held(folder.text(projectPath('box.ply')))?.arrows ?? null;
  const kept = () => backupsAmong([...folder.files.keys()]).map((p) => held(folder.text(p))!.arrows).sort();
  for (const y of [-6, -4, -2, 0]) await arrow(page, y);
  await expect.poll(disk).toBe(4);
  const four = folder.text(projectPath('box.ply'));

  // the other window opened the folder before: its one arrow is not written over the four
  await arrow(second, 4);
  await expect(dialog(second)).toContainText('The annotations on disk have changed');
  await expect(dialog(second)).toContainText('On disk: 4 arrow(s)');
  await expect(dialog(second)).toContainText('In this window: 1 arrow(s)');
  expect(folder.text(projectPath('box.ply'))).toBe(four);
  expect(kept()).toEqual([]);
  // what is on its screen is in the browser meanwhile
  expect(await autosaved(second)).toContain(1);
  // it comes by itself, in the middle of the work: what was meant for that, a press beside it or Enter, is no answer
  const notYet = toast(second, 'Annotations not written to the folder yet');
  await besideDialog(second);
  await second.keyboard.press('Enter');
  await nextFrames(second);
  await expect(dialog(second)).toHaveCount(1);
  await expect(notYet).toHaveCount(0);
  // put off, which it says: still nothing is written, and it is not asked at every stroke, but when it is saved
  await second.keyboard.press('Escape');
  await expect(notYet).toHaveCount(1);
  await arrow(second, 6);
  await settled(second);
  await expect(dialog(second)).toHaveCount(0);
  expect(folder.text(projectPath('box.ply'))).toBe(four);
  await second.keyboard.press('ControlOrMeta+s');
  await expect(dialog(second)).toContainText('In this window: 2 arrow(s)');
  await besideDialog(second);
  await answer(second, 'mine');
  await expect.poll(disk).toBe(2);
  expect(backupsAmong([...folder.files.keys()]).map((p) => folder.text(p))).toEqual([four]);

  // now the first window is behind: it takes up what is there, and its own five go into the backups
  await arrow(page, 8);
  await expect(dialog(page)).toContainText('On disk: 2 arrow(s)');
  await besideDialog(page);
  await answer(page, 'disk');
  await expect.poll(() => arrows(page)).toBe(2);
  await settled(page);
  expect(disk()).toBe(2);
  expect(kept()).toEqual([4, 5]);
  // and goes on from there with no more questions, nor backups
  await arrow(page, -8);
  await expect.poll(disk).toBe(3);
  await arrow(page, -9);
  await expect.poll(disk).toBe(4);
  await expect(dialog(page)).toHaveCount(0);
  expect(kept()).toEqual([4, 5]);
  expect(errors).toEqual([]);
});

test('the same annotations written anew, or a later date, are no change', async ({ page }) => {
  const a = box(10);
  await mockFolder(page, 'cores', { 'box.ply': a, ...projectOn('box.ply', a, annotated(3)) });
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await expect.poll(() => arrows(page)).toBe(3);
  await settled(page);
  // as a synchronised folder or another version of the app would leave it
  const now = JSON.parse((await folderText(page, projectPath('box.ply')))!);
  // (the settings are the folder's: a project has a copy of them, as they were when it was written)
  const settings = { sampling: { ...now.sampling, edge: { ...now.sampling.edge, values: [3, 6] } }, gm: { ...now.gm, edge: { on: true, points: 7 } } };
  expect(settings).not.toEqual({ sampling: now.sampling, gm: now.gm });
  await putInFolder(page, projectPath('box.ply'), JSON.stringify({ ...now, ...settings, savedAt: '2027-01-01T00:00:00.000Z', modifiedAt: '2027-01-01T00:00:00.000Z', derived: {} }));
  await arrow(page, 6);
  await expect.poll(async () => (await inFolder(page, 'box.ply'))?.arrows).toBe(4);
  await expect(dialog(page)).toHaveCount(0);
  expect(await backups(page)).toEqual([]);
});

for (const [what, broken] of [
  ['broken', (text: string) => text.slice(0, -40)],
  ['written by a newer version', (text: string) => JSON.stringify({ ...JSON.parse(text), formatVersion: 99 })],
] as const)
  test(`a project file that is ${what}: opening leaves it as it is, and the first stroke puts it into the backups`, async ({ page }) => {
    const a = box(10), project = projectOn('box.ply', a, annotated(12));
    const text = broken(project[projectPath('box.ply')].toString());
    await mockFolder(page, 'cores', { 'box.ply': a, [projectPath('box.ply')]: Buffer.from(text) });
    await openApp(page, 'core');
    await openFolder(page, 'box.ply');
    await expect(toast(page, 'Could not open the project file').first()).toBeVisible();
    await settled(page);
    expect(await folderText(page, projectPath('box.ply'))).toBe(text);
    expect(await backups(page)).toEqual([]);

    await arrow(page);
    await expect.poll(async () => (await backups(page)).length).toBe(1);
    const [at] = await backups(page);
    expect(at).toMatch(/^LithicAnalyst\/backups\/box\.ply\.\d{4}-\d{2}-\d{2}[^/]*\.json$/);
    expect(await folderText(page, at)).toBe(text);
    await expect(toast(page, `Backed up: ${at}`)).toHaveCount(1);
    await expect.poll(() => inFolder(page, 'box.ply')).toMatchObject({ arrows: 1, sha256: sha256(a) });
    // once: the next stroke goes on from the file written
    await arrow(page, 4);
    await expect.poll(async () => (await inFolder(page, 'box.ply'))?.arrows).toBe(2);
    expect(await backups(page)).toEqual([at]);
  });

test('a folder that cannot be written to for a while: said once, tried again, and all is in it afterwards', async ({ page }) => {
  await mockFolder(page, 'cores', { 'a.ply': box(10), 'b.ply': box(12) });
  await openApp(page, 'core');
  await openFolder(page, 'a.ply');
  await arrow(page);
  await expect.poll(async () => (await inFolder(page, 'a.ply'))?.arrows).toBe(1);
  await folderTrouble(page, { unwritable: true });
  const said = toast(page, 'Could not save to the folder');
  const times = await timesSaid(page, 'Could not save to the folder');
  await arrow(page, 3);
  await expect.poll(times).toBe(1);
  await arrow(page, 6);
  await settled(page);
  // on to the next one, and back: the arrows not written are still there
  await page.keyboard.press('PageDown');
  await waitForMesh(page, 'b.ply');
  await arrow(page, 0, 12);
  await settled(page);
  await page.keyboard.press('PageUp');
  await waitForMesh(page, 'a.ply');
  await expect.poll(() => arrows(page)).toBe(3);
  await expect(dialog(page)).toHaveCount(0);
  expect((await inFolder(page, 'a.ply'))?.arrows).toBe(1);
  // (it stands for some seconds only: on a slow machine it may be gone by now)
  expect(await times()).toBe(1);
  // it can be again: written by itself within a few seconds, without a word
  await expect(said).toHaveCount(0);
  await folderTrouble(page, { unwritable: false });
  await expect.poll(async () => [(await inFolder(page, 'a.ply'))?.arrows, (await inFolder(page, 'b.ply'))?.arrows], { timeout: 15_000 }).toEqual([3, 1]);
  expect(await page.locator('.toast-error, .toast-warn').count()).toBe(0);
  expect(await backups(page)).toEqual([]);
  // and closing tries at once, too
  await folderTrouble(page, { unwritable: true });
  await arrow(page, 8);
  await expect(said).toHaveCount(1);
  await folderTrouble(page, { unwritable: false });
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('#start-page')).toBeVisible();
  expect((await inFolder(page, 'a.ply'))?.arrows).toBe(4);
});

test('the ZIP of a read-only folder has the files in it that unpacking it would write over', async ({ page }, info) => {
  const dir = info.outputPath('cores'), a = box(10), b = box(12);
  const broken = '{ "formatVersion": 3, "annotations": {';
  await mkdir(join(dir, 'LithicAnalyst/projects'), { recursive: true });
  const project = projectOn('b.ply', b, annotated(5, 0, 12))[projectPath('b.ply')].toString();
  for (const [p, data] of Object.entries({ 'a.ply': a, 'b.ply': b, 'c.ply': box(14), [projectPath('a.ply')]: broken, [projectPath('b.ply')]: project })) await writeFile(join(dir, p), data);
  await page.addInitScript(() => Object.defineProperty(window, 'showDirectoryPicker', { value: undefined }));
  await openApp(page, 'core');
  const chooser = page.waitForEvent('filechooser');
  await fileMenu(page, '#btn-open-folder');
  await (await chooser).setFiles(dir);
  await waitForMesh(page, 'a.ply');
  for (const [name, h] of [['a.ply', 10], ['b.ply', 12], ['c.ply', 14]] as const) {
    if (name !== 'a.ply') await page.keyboard.press('PageDown');
    await waitForMesh(page, name);
    if (name === 'b.ply') await expect.poll(() => arrows(page)).toBe(5);
    await arrow(page, 5, h);
  }
  await settled(page);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#workspace-download').click()]);
  const zip = unzip(await readFile(await dl.path()));
  const projects = Object.keys(zip).filter((p) => p.startsWith('LithicAnalyst/projects/')).sort();
  expect(projects.map((p) => [p, held(zip[p])!.arrows])).toEqual([['a.ply', 1], ['b.ply', 6], ['c.ply', 1]].map(([m, n]) => [projectPath(m as string), n]));
  expect(backupsAmong(Object.keys(zip), 'a.ply.').map((p) => zip[p])).toEqual([broken]);
  expect(backupsAmong(Object.keys(zip), 'b.ply.').map((p) => zip[p])).toEqual([project]);
  expect(backupsAmong(Object.keys(zip))).toHaveLength(2);
});

test('saved twice into a slow file: what was saved last is what it holds', async ({ page }) => {
  await mockFilePickers(page);
  await openApp(page, 'core');
  await loadMesh(page, file('box.ply', box(10)));
  await arrow(page);
  await setPickers(page, { slow: true });
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(async () => (await pickerLog(page)).save).toBe(1);
  await arrow(page, 3);
  await arrow(page, 6);
  await page.keyboard.press('ControlOrMeta+s');
  await nextFrames(page);
  await setPickers(page, { slow: false });
  await expect.poll(async () => (await pickerLog(page)).writes).toBe(2);
  expect(held((await pickerLog(page)).files['box.lithicanalyst.json'])!.arrows).toBe(3);
  await expect(page.locator('#btn-save-project')).toHaveAttribute('data-dirty', 'false');
});

// ------------------------------------------------------------------ another project file

test('a project opened in a folder takes the place of the model’s own only on the user’s word, and that goes into the backups', async ({ page }) => {
  const [a, b] = [box(10), box(12)];
  const own = projectOn('box.ply', a, annotated(12, 2)), theirs = projectOn('box.ply', a, annotated(3))[projectPath('box.ply')];
  await mockFolder(page, 'cores', { 'box.ply': a, ...own });
  await openApp(page, 'core');
  await openFolder(page, 'box.ply');
  await expect.poll(() => arrows(page)).toBe(12);
  await settled(page);
  const before = (await folderText(page, projectPath('box.ply')))!;
  const openProject = async (buffer: Buffer) => {
    const chooser = page.waitForEvent('filechooser');
    await fileMenu(page, '#btn-open-project');
    await (await chooser).setFiles({ name: 'theirs.lithicanalyst.json', mimeType: 'application/json', buffer });
  };
  await openProject(theirs);
  await expect(dialog(page)).toContainText('Replace the current annotations?');
  await expect(dialog(page)).toContainText('Current: 12 arrow(s) · 2 landmark(s)');
  await expect(dialog(page)).toContainText('Opened: 3 arrow(s)');
  await answer(page, 'cancel');
  await settled(page);
  expect(await arrows(page)).toBe(12);
  expect(await folderText(page, projectPath('box.ply'))).toBe(before);

  await openProject(theirs);
  await answer(page, 'replace');
  await expect.poll(() => arrows(page)).toBe(3);
  await expect.poll(async () => (await inFolder(page, 'box.ply'))?.arrows).toBe(3);
  expect(await Promise.all((await backups(page)).map((p) => folderText(page, p)))).toEqual([before]);

  // another model's project, loaded anyway: the same question
  await openProject(projectOn('other.ply', b, annotated(1))[projectPath('other.ply')]);
  await expect(dialog(page)).toContainText('Model mismatch');
  await answer(page, 'load');
  await expect(dialog(page)).toContainText('Current: 3 arrow(s)');
  await answer(page, 'replace');
  await expect.poll(async () => (await inFolder(page, 'box.ply'))?.arrows).toBe(1);
  expect((await Promise.all((await backups(page)).map(async (p) => held(await folderText(page, p))!.arrows))).sort((x, y) => x - y)).toEqual([3, 12]);
  // the folder's own again: nothing is lost, so nothing is asked
  await openProject(Buffer.from((await folderText(page, projectPath('box.ply')))!));
  await expect(toast(page, 'Project').or(toast(page, '1 arrow(s)')).first()).toBeVisible();
  await expect(dialog(page)).toHaveCount(0);
  expect(await backups(page)).toHaveLength(2);
});

test('without a folder, unsaved annotations can be saved before another project takes their place; saved ones are not asked about', async ({ page }) => {
  const a = box(10), theirs = projectOn('box.ply', a, annotated(3))[projectPath('box.ply')].toString();
  await mockFilePickers(page);
  await openApp(page, 'core');
  await loadMesh(page, file('box.ply', a));
  await arrow(page);
  await arrow(page, 4);
  await setPickers(page, { openName: 'theirs.lithicanalyst.json', files: { 'theirs.lithicanalyst.json': theirs } });
  await fileMenu(page, '#btn-open-project');
  await expect(dialog(page)).toContainText('Current: 2 arrow(s)');
  await expect(page.locator('.modal .btn-primary')).toHaveText('Save first');
  // dismissed: as it was
  await page.keyboard.press('Escape');
  expect(await arrows(page)).toBe(2);
  // the save dialog closed without saving: likewise
  await fileMenu(page, '#btn-open-project');
  await setPickers(page, { cancel: true });
  await answer(page, 'save');
  await expect.poll(async () => (await pickerLog(page)).save).toBe(1);
  await setPickers(page, { cancel: false });
  await settled(page);
  expect(await arrows(page)).toBe(2);
  // saved, then replaced
  await setPickers(page, { saveName: 'mine.lithicanalyst.json' });
  await fileMenu(page, '#btn-open-project');
  await answer(page, 'save');
  await expect.poll(() => arrows(page)).toBe(3);
  expect(held((await pickerLog(page)).files['mine.lithicanalyst.json'])!.arrows).toBe(2);
  expect((await pickerLog(page)).files['theirs.lithicanalyst.json']).toBe(theirs);
  // all in files by now: another project opens straight away
  await setPickers(page, { openName: 'mine.lithicanalyst.json' });
  await fileMenu(page, '#btn-open-project');
  await expect.poll(() => arrows(page)).toBe(2);
  await expect(dialog(page)).toHaveCount(0);
});

// ------------------------------------------------------------------ recovery

test('what was only in the browser is offered whatever it is: landmarks alone, a note alone', async ({ page }) => {
  await openApp(page, 'core');
  const again = async () => {
    await leavePage(page);
    await page.reload();
    await page.waitForFunction(() => !!window.lithicanalyst);
    await enterModule(page, 'core');
    await loadMesh(page, file('box.ply', box(10)));
  };
  await loadMesh(page, file('box.ply', box(10)));
  // nothing done: nothing asked
  await again();
  await settled(page);
  await expect(dialog(page)).toHaveCount(0);

  await viewFromTop(page);
  await page.keyboard.press('k');
  for (let i = 0; i < 5; i++) {
    const s = await page.evaluate((p) => window.lithicanalyst.project(p)!, boxPoint(-10 + 5 * i, 3, 5));
    await page.mouse.click(s.x, s.y);
    await expect.poll(async () => (await state(page)).landmarks.length).toBe(i + 1);
  }
  await again();
  await expect(dialog(page)).toContainText('Restore your last session?');
  await expect(dialog(page)).toContainText('5 landmark(s)');
  await answer(page, 'yes');
  await expect.poll(async () => (await state(page)).landmarks.length).toBe(5);
  // (still only in the browser: they count as unsaved)
  await expect(page.locator('#btn-save-project')).toHaveAttribute('data-dirty', 'true');
  await again();
  await answer(page, 'no');
  await settled(page);
  expect((await state(page)).landmarks).toHaveLength(0);

  await setAnnotator(page, '');
  await page.locator('#specimen-more').click();
  await page.locator('#specimen-notes').fill('chert, broken in the sieve');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await again();
  await expect(dialog(page)).toContainText('Other changes');
  await answer(page, 'yes');
  await expect.poll(async () => (await state(page)).specimen.notes).toBe('chert, broken in the sieve');
});

/** As with storage blocked for sites. */
const blockStorage = (page: Page) =>
  page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Access is denied for this document.', 'SecurityError');
      },
    }),
  );
/** Whether closing the tab now would be asked about. */
const closingAsks = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));

test('where the browser keeps nothing, closing the model and the tab both ask before annotations in no file are gone', async ({ page }) => {
  await blockStorage(page);
  await mockFilePickers(page);
  await openApp(page, 'core');
  await loadMesh(page, file('box.ply', box(10)));
  const wouldAsk = () => closingAsks(page);
  expect(await wouldAsk()).toBe(false);
  await arrow(page);
  await expect.poll(wouldAsk).toBe(true);
  await fileMenu(page, '#btn-close-model');
  await expect(dialog(page)).toContainText('the changes will be lost');
  await answer(page, 'no');
  expect(await arrows(page)).toBe(1);
  // another model in its place would lose them too
  await dropFiles(page, file('b.ply', box(12)));
  await expect(dialog(page)).toContainText('the changes will be lost');
  await answer(page, 'no');
  expect(await arrows(page)).toBe(1);
  // saved to a file: nothing to ask about
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(async () => (await pickerLog(page)).writes).toBe(1);
  await expect.poll(wouldAsk).toBe(false);
  await fileMenu(page, '#btn-close-model');
  await expect(page.locator('#start-page')).toBeVisible();
});

test('where the browser keeps nothing, a batch run asks nothing and puts back what was on the screen; closing the tab meanwhile asks', async ({ page }) => {
  await blockStorage(page);
  const framed = (s: ProjectStore) => {
    annotated(1)(s);
    updateSpecimen(s, { frame: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], source: 'view', checked: true } });
  };
  const [a, b] = [box(10), box(11)];
  await mockFolder(page, 'cores', { 'a.ply': a, 'b.ply': b, ...projectOn('a.ply', a, framed), ...projectOn('b.ply', b, framed) });
  await openApp(page, 'core');
  await openFolder(page, 'a.ply');
  await loadMesh(page, file('away.ply', box(12)));
  await arrow(page, 0, 12);
  await arrow(page, 5, 12);
  expect(await arrows(page)).toBe(2);
  await holdRead(page, 'b.ply');
  await page.locator('#app-mode-present').click();
  await openSection(page, 'figure');
  await page.locator('#fig-folder').check();
  await page.locator('#fig-svg').click();
  await expect.poll(() => readsHeld(page, 'b.ply')).toBeGreaterThan(0);
  await expect(dialog(page)).toHaveCount(0);
  expect(await closingAsks(page)).toBe(true);
  await letRead(page, 'b.ply');
  await expect(toast(page, '2 done, 0 failed')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await state(page)).mesh?.fileName).toBe('away.ply');
  expect(await arrows(page)).toBe(2);
  expect(await closingAsks(page)).toBe(true);
});

test('a model and its project file dropped together are both opened', async ({ page }) => {
  const a = box(10), project = projectOn('box.ply', a, annotated(4))[projectPath('box.ply')];
  await openApp(page, 'core');
  await dropFiles(page, { name: 'box.lithicanalyst.json', buffer: project }, file('box.ply', a));
  await expect.poll(() => arrows(page)).toBe(4);
  expect(await onScreen(page)).toBe(sha256(a));
  await expect(dialog(page)).toHaveCount(0);
  // a project of another model: that is asked about, as with the menu
  await dropFiles(page, file('b.ply', box(12)), { name: 'box.lithicanalyst.json', buffer: project });
  await expect(dialog(page)).toContainText('Model mismatch');
  await answer(page, 'cancel');
  expect(await arrows(page)).toBe(0);
  expect(await onScreen(page)).toBe(sha256(box(12)));
});
