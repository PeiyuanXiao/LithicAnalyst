import type { Page } from '@playwright/test';
import { updateSpecimen } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { boxOfHeight, boxPly, boxPoint, toBinaryPly } from './fixtures/meshes';
import { dragArrow, expect, folderPaths, folderText, folderTrouble, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, settled, state, test, viewFromTop, waitForMesh } from './helpers';
import { annotated, held, projectOn, projectPath } from './projectFiles';

/** What goes wrong in a folder, on the disk or in the names given: said, and nothing else is lost by it. */

const box = (h: number): Buffer => toBinaryPly(boxOfHeight(h));
const toast = (page: Page, text: string) => page.locator('.toast').filter({ hasText: text });

test('the export of the current specimen cannot be written: said as for the whole folder', async ({ page }) => {
  const a = box(10);
  await mockFolder(page, 'cores', { 'a.ply': a, ...projectOn('a.ply', a, annotated(2)) });
  await openApp(page, 'core');
  await openMockFolder(page);
  await waitForMesh(page, 'a.ply');
  // (a write of the model just opened may still be to come, which would have a notice of its own)
  await settled(page);
  const before = await folderPaths(page);
  await folderTrouble(page, { unwritable: true });
  const said = page.locator('.toast', { hasText: /^The folder cannot be written to\.$/ });
  const run = async (scope: 'specimen' | 'folder') => {
    await expect(said).toHaveCount(0);
    await page.locator('#btn-export').click();
    await page.locator(`#export-scope-${scope}`).click();
    await page.locator('.modal [data-choice="export"]').click();
    await expect(said).toHaveCount(1);
  };
  await run('specimen');
  await run('folder');
  expect(await folderPaths(page)).toEqual(before);
});

test('two specimens of one ID: a figure of each, with their models’ file names', async ({ page }) => {
  const named = (id: string) => (s: ProjectStore) => {
    updateSpecimen(s, { id, frame: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], source: 'view', checked: true } });
    annotated(1)(s);
  };
  const models = { 'a.ply': box(10), 'b.ply': box(11), 'c.ply': box(12), 'site/d.ply': box(13) };
  const ids: Record<keyof typeof models, string> = { 'a.ply': 'SDG-1', 'b.ply': 'SDG-2', 'c.ply': 'sdg-1', 'site/d.ply': 'SDG-1' };
  await mockFolder(page, 'cores', { ...models, ...Object.assign({}, ...Object.entries(models).map(([path, m]) => projectOn(path, m, named(ids[path as keyof typeof models])))) });
  await openApp(page, 'core');
  await openMockFolder(page);
  await waitForMesh(page, 'a.ply');
  await page.locator('#app-mode-present').click();
  await openSection(page, 'figure');
  await page.locator('#fig-folder').check();
  await page.locator('#fig-svg').click();
  await expect(toast(page, '4 done, 0 failed')).toBeVisible({ timeout: 40_000 });
  const figures = (await folderPaths(page)).filter((p) => p.endsWith('.svg')).map((p) => p.replace(/^LithicAnalyst\/figures\/[^/]+\//, ''));
  expect(figures.sort()).toEqual(['SDG-1_a.ply_figure.svg', 'SDG-2_figure.svg', 'sdg-1_c.ply_figure.svg', 'site/SDG-1_figure.svg']);
});

test('a subfolder that cannot be read is passed over and named; the others open, and are written to', async ({ page }) => {
  const [a, b] = [box(10), box(11)];
  await mockFolder(page, 'cores', { 'a.ply': a, 'locked/x.ply': box(12), 'open/b.ply': b, ...projectOn('a.ply', a, annotated(2)) });
  await openApp(page, 'core');
  await folderTrouble(page, { unreadable: ['locked'] });
  await openMockFolder(page);
  await waitForMesh(page, 'a.ply');
  await expect(toast(page, 'Subfolders that could not be read: locked')).toBeVisible();
  await expect(page.locator('#workspace-list .ws-path')).toHaveText(['a.ply', 'open/b.ply']);
  await expect.poll(async () => (await state(page)).scars.length).toBe(2);
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, boxPoint(0, 0, 5), boxPoint(12, 1, 5));
  await expect.poll(async () => held(await folderText(page, projectPath('a.ply')))).toMatchObject({ arrows: 3 });
});

test('the graphics card is reset: the picture comes back by itself', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, boxPly());
  await viewFromTop(page);
  await nextFrames(page);
  const shot = () => page.locator('.viewport-canvas').screenshot();
  const before = await shot();
  await page.evaluate(() => {
    const gl = document.querySelector<HTMLCanvasElement>('.viewport-canvas')!;
    const lose = (gl.getContext('webgl2') as WebGL2RenderingContext).getExtension('WEBGL_lose_context')!;
    (window as unknown as { __lose: typeof lose }).__lose = lose;
    lose.loseContext();
  });
  await nextFrames(page);
  const lost = await shot();
  await page.evaluate(() => (window as unknown as { __lose: WEBGL_lose_context }).__lose.restoreContext());
  await expect.poll(async () => (await shot()).equals(before)).toBe(true);
  expect(lost.equals(before)).toBe(false);
});
