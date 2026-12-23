import type { Page } from '@playwright/test';
import { frameAxes } from '../src/core/frame';
import { boxPly, HANDAXE, handaxePly, t1Ply } from './fixtures/meshes';
import { exported, exportFolder, expect, folderText, loadMesh, mockFolder, openApp, openMockFolder, openSection, parseCsv, settled, state, test, unfold } from './helpers';

const frame = async (page: Page) => (await state(page)).specimen.frame;
const axes = async (page: Page) => frameAxes((await frame(page))!.matrix);
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mode = (page: Page, m: 'annotate' | 'measure' | 'present') => page.locator(`#app-mode-${m}`).click();
const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
const checked = async (page: Page) => (await frame(page))?.checked ?? null;
/** Length, width and thickness along the frame, as the card shows them. */
const along = (page: Page) => page.evaluate(() => ['length', 'width', 'thickness'].map((k) => document.getElementById(`auto-frame-${k}`)!.textContent));

/** The handaxe in the present mode with its automatic frame. */
async function automatic(page: Page): Promise<void> {
  await mode(page, 'present');
  await openSection(page, 'orientation');
  await page.locator('#frame-from-normals').click();
  await expect.poll(async () => (await frame(page))?.source).toBe('normals');
}

test('a core’s sizes along its frame: none and why without one; to check by the automatic one; upside down they stay, turned a quarter length and width change places', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, handaxePly());
  await mode(page, 'measure');
  await expect(page.locator('#auto-length')).not.toHaveText('—');
  expect(await along(page)).toEqual(['—', '—', '—']);
  await expect(page.locator('#auto-frame-to-check')).toBeHidden();
  await page.locator('#auto-frame-length').hover();
  await expect(page.locator('.tip')).toContainText('No specimen frame');

  await automatic(page);
  // its point is up and its higher face in front, as it lies in its file
  let a = await axes(page);
  expect(dot(a.y, HANDAXE.tip)).toBeGreaterThan(0.999);
  expect(dot(a.z, HANDAXE.front)).toBeGreaterThan(0.999);
  await mode(page, 'measure');
  const size = await along(page);
  expect(Number(size[0])).toBeCloseTo(110, 1);
  expect(Number(size[2])).toBeCloseTo(29, 1);
  expect(Number(size[1])).toBeGreaterThan(65);
  await expect(page.locator('#auto-frame-to-check')).toHaveText('To check');
  // the box they are of, along the frame
  await page.locator('#auto-frame-width').hover();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.measureHint().key)).toBe('frame:width');
  await page.mouse.move(5, 5);

  // upside down: the same
  await mode(page, 'present');
  await page.locator('#frame-top-wide').click();
  a = await axes(page);
  expect(dot(a.y, HANDAXE.tip)).toBeLessThan(-0.999);
  expect(dot(a.z, HANDAXE.front)).toBeGreaterThan(0.999);
  await mode(page, 'measure');
  expect(await along(page)).toEqual(size);
  // a quarter turn on the page
  await mode(page, 'present');
  await unfold(page, 'frame-turning');
  await page.locator('#frame-rot-cw').click();
  await mode(page, 'measure');
  expect(await along(page)).toEqual([size[1], size[0], size[2]]);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await along(page)).toEqual(size);
});

test('the automatic frame: what it rests on, the other face and the other end a click away, one step to undo; Enter says it is right', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, handaxePly());
  await automatic(page);
  const evidence = page.locator('#frame-evidence'), pill = page.locator('#frame-checked');
  await expect(evidence).toHaveText(/^Convexity difference \d\.\d% · Centroid \d\.\d% below the middle$/);
  await expect(pill).toHaveText('To check');
  await expect(page.locator('#frame-front-more')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#frame-top-narrow')).toHaveAttribute('aria-checked', 'true');
  for (const id of ['#frame-flip', '#frame-upside-down']) await expect(page.locator(id)).toBeHidden();
  // 16 against 13 mm high: a difference below 3%, the centroid well below the middle
  await expect(page.locator('#frame-convexity')).toHaveClass(/is-small/);
  await expect(page.locator('#frame-centroid')).not.toHaveClass(/is-small/);
  await page.locator('#frame-convexity').hover();
  await expect(page.locator('.tip')).toContainText('Small difference: check');

  // the one that is in front already: nothing
  const first = (await frame(page))!;
  await page.locator('#frame-front-more').click();
  expect(await frame(page)).toEqual(first);
  // the other face: what is pressed follows the frame, the numbers and the mark stay; one step to undo
  await page.locator('#frame-front-less').click();
  let a = await axes(page);
  expect(dot(a.z, HANDAXE.front)).toBeLessThan(-0.999);
  expect(dot(a.y, HANDAXE.tip)).toBeGreaterThan(0.999);
  await expect(page.locator('#frame-front-less')).toHaveAttribute('aria-checked', 'true');
  await expect(evidence).toHaveText(/^Convexity difference \d\.\d% · Centroid \d\.\d% below the middle$/);
  await expect(pill).toHaveText('To check');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await frame(page)).toEqual(first);
  await expect(page.locator('#frame-front-more')).toHaveAttribute('aria-checked', 'true');
  // the other end
  await page.locator('#frame-top-wide').click();
  a = await axes(page);
  expect(dot(a.z, HANDAXE.front)).toBeGreaterThan(0.999);
  expect(dot(a.y, HANDAXE.tip)).toBeLessThan(-0.999);
  await expect(page.locator('#frame-top-wide')).toHaveAttribute('aria-checked', 'true');
  await expect(evidence).toContainText('above the middle');
  await page.locator('#frame-top-narrow').click();

  // Enter: checked, one step to undo; turned over it stays checked
  await page.keyboard.press('Enter');
  await expect(pill).toHaveText('Checked');
  await expect(page.locator('#frame-confirm')).toBeDisabled();
  expect(await checked(page)).toBe(true);
  await page.keyboard.press('ControlOrMeta+z');
  expect(await checked(page)).toBe(false);
  await page.locator('#frame-confirm').click();
  expect(await checked(page)).toBe(true);
  await page.locator('#frame-front-less').click();
  expect(await checked(page)).toBe(true);
  // made anew it is to be checked again; from the view it is as the user looks at it, and there is nothing to go by
  await page.locator('#frame-from-normals').click();
  await expect(pill).toHaveText('To check');
  await page.locator('#frame-from-view').click();
  await expect(pill).toHaveText('Checked');
  await expect(evidence).toBeHidden();
  for (const id of ['#frame-flip', '#frame-upside-down']) await expect(page.locator(id)).toBeVisible();
  // Enter on a button is that button's
  await page.locator('#frame-from-model').click();
  await expect(pill).toHaveText('To check');
  await page.locator('#frame-view').focus();
  await page.keyboard.press('Enter');
  expect(await checked(page)).toBe(false);
});

test('the sizes and widths along the length are exported, of one specimen and of a folder; frames to check are marked in the list and counted', async ({ page }) => {
  const axe = handaxePly(), box = boxPly(), flake = t1Ply();
  await mockFolder(page, 'dig', { 'a-axe.ply': axe.buffer, 'b-box.ply': box.buffer, 'c-axe.ply': handaxePly(20, 9).buffer, 'd-flake.ply': flake.buffer });
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a-axe.ply');
  await page.locator('#workspace-default-frame').selectOption('normals');
  const marks = () => page.locator('.ws-row').evaluateAll((rows) => rows.map((r) => !!r.querySelector('.ws-frame')));
  const open = async (i: number, name: string) => {
    await page.locator(`.ws-row[data-index="${i}"]`).click();
    await expect.poll(() => meshName(page)).toBe(name);
    await expect.poll(() => page.evaluate(() => window.lithicanalyst.autoMeasurements() !== null)).toBe(true);
  };

  // without a frame there is nothing to measure along: the file cannot be chosen, and why
  await mode(page, 'measure');
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-profile')).toBeDisabled();
  await expect(page.locator('label[for="export-file-profile"]')).toContainText('No specimen frame');
  await expect(page.locator('#export-frames-to-check')).toBeHidden();
  await page.keyboard.press('Escape');

  // the folder's own frames are to be checked
  await open(1, 'b-box.ply');
  await expect.poll(async () => (await frame(page))?.source).toBe('normals');
  expect(await checked(page)).toBe(false);
  await open(2, 'c-axe.ply');
  await expect.poll(async () => (await frame(page))?.source).toBe('normals');
  await expect.poll(marks).toEqual([false, true, true, false]);
  await expect(page.locator('.ws-row[data-index="2"] .ws-frame')).toHaveAttribute('title', 'Specimen frame to check');
  // said to be right: no mark
  await mode(page, 'present');
  await page.keyboard.press('Enter');
  await expect.poll(marks).toEqual([false, true, false, false]);

  // one specimen's files
  await mode(page, 'measure');
  await page.locator('#btn-export').click();
  await expect(page.locator('#export-file-profile')).toBeChecked();
  await expect(page.locator('#export-frames-to-check')).toBeHidden();
  await page.locator('#export-scope-folder').click();
  await expect(page.locator('#export-frames-to-check')).toHaveText('1 specimen frame to check');
  await page.locator('#export-scope-specimen').click();
  await expect(page.locator('#export-file-frames')).toBeChecked();
  await page.locator('.modal [data-choice="export"]').click();
  await expect.poll(() => exported(page, 'c-axe_profile.csv')).not.toBeNull();
  await settled(page);
  const one = async (name: string) => (await folderText(page, (await exported(page, name))!))!;
  const sizeRow = parseCsv(await one('c-axe_frames.csv'))[0];
  expect(sizeRow).toMatchObject({ specimen_id: 'c-axe', source: 'normals', unit: 'mm', checked: '1' });
  expect(Number(sizeRow.length)).toBeCloseTo(110, 1);
  expect(Number(sizeRow.thickness)).toBeCloseTo(29, 1);
  const rows = parseCsv(await one('c-axe_profile.csv'));
  expect(Object.keys(rows[0])).toEqual(['specimen_id', 'frame', 'position_pct', 'y', 'left', 'right', 'back', 'front', 'unit']);
  expect(rows.map((r) => Number(r.position_pct))).toEqual(Array.from({ length: 99 }, (_, i) => i + 1));
  expect(rows[0]).toMatchObject({ specimen_id: 'c-axe', frame: 'specimen', unit: 'mm' });
  // the wide end is below, the higher face in front
  const width = (r: Record<string, string>) => Number(r.right) - Number(r.left);
  expect(width(rows[19])).toBeGreaterThan(2 * width(rows[89]));
  expect(Math.max(...rows.map((r) => Number(r.front)))).toBeGreaterThan(-1.5 * Math.min(...rows.map((r) => Number(r.back))));

  // the folder's: the same rows; the box's frame to check; those without a frame have a row in frames.csv and none in profile.csv
  const text = await exportFolder(page);
  const frames = parseCsv(await text('frames.csv'));
  expect(frames.map((r) => [r.specimen_id, r.checked, r.length === ''])).toEqual([['a-axe', '', true], ['b-box', '0', false], ['c-axe', '1', false], ['d-flake', '', true]]);
  expect(['length', 'width', 'thickness'].map((k) => frames[2][k])).toEqual(['length', 'width', 'thickness'].map((k) => sizeRow[k]));
  expect(['length', 'width', 'thickness'].map((k) => Number(frames[1][k]))).toEqual([40, 20, 10]);
  const all = parseCsv(await text('profile.csv'));
  expect([...new Set(all.map((r) => r.specimen_id))]).toEqual(['b-box', 'c-axe']);
  expect(all.filter((r) => r.specimen_id === 'c-axe').map(({ annotator: _, ...r }) => r)).toEqual(rows);
  const manifest = JSON.parse(await text('manifest.json'));
  expect(manifest.framesToCheck.map((s: { id: string }) => s.id)).toEqual(['b-box']);
  expect(manifest.parameters.profile).toEqual({ STEP_PCT: 1 });
  expect(manifest.files).toContain('profile.csv');
  expect(await folderText(page, 'LithicAnalyst/projects/c-axe.ply.lithicanalyst.json')).toContain('"checked": true');
});
