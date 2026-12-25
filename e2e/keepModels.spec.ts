import type { Page } from '@playwright/test';
import { DEFAULT_FRAME_FILE } from '../src/io/workspace';
import { sampleIges } from '../tests/igesFiles';
import { boxInfo, boxMesh, boxOfHeight, boxPoint, toBinaryPly, toBinaryStl, type Vec3 } from './fixtures/meshes';
import { beginMockFolder, expect, exported, exportFolder, fileMenu, folderPaths, folderText, mockFolder, openApp, openMockFolder, openSection, parseCsv, putInFolder, settled, state, test, toScreen, viewFromTop, waitForMesh } from './helpers';
import { annotated, backupsAmong, held, projectOn, projectPath, sha256 } from './projectFiles';

/** Models that are no longer the ones annotated, or no longer where they were: the user is asked, and the annotations are kept whatever the answer. */

const box = (h: number): Buffer => toBinaryPly(boxOfHeight(h));
const arrows = async (page: Page) => (await state(page)).scars.length;
const inFolder = async (page: Page, model: string) => held(await folderText(page, projectPath(model)));
const backups = async (page: Page, model = '') => backupsAmong(await folderPaths(page), model);
const backedUp = async (page: Page) => Promise.all((await backups(page)).map((p) => folderText(page, p)));
const dialog = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('.modal-title') });
const primary = (page: Page) => page.locator('.modal .btn-primary');
const answer = (page: Page, id: string) => page.locator(`.modal [data-choice="${id}"]`).click();
const frameOf = async (page: Page) => (await state(page)).specimen.frame;
const autosaves = (page: Page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('lithicanalyst:autosave:')).sort());

async function landmark(page: Page, x: number): Promise<void> {
  const n = (await state(page)).landmarks.length;
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('landmark'));
  const s = await toScreen(page, boxPoint(x, 4, 5));
  await page.mouse.click(s.x, s.y);
  await expect.poll(async () => (await state(page)).landmarks.length).toBe(n + 1);
}

/** The box as STL, as another run of an exporter writes it: its header says something else, the triangles are the same. */
function exportedAgain(): [Buffer, Buffer] {
  const first = toBinaryStl(boxMesh()), again = Buffer.from(first);
  again.write('exported once more on another day', 0, 'ascii');
  return [first, again];
}

test('a model exported anew: its annotations are offered, and nothing is written before the answer', async ({ page }) => {
  const [first, again] = exportedAgain();
  const project = projectOn('core.stl', first, annotated(12, 3), { format: 'stl', ...boxInfo() })[projectPath('core.stl')];
  await mockFolder(page, 'cores', { 'core.stl': again, [projectPath('core.stl')]: project });
  await openApp(page, 'core');
  const open = async () => {
    await putInFolder(page, projectPath('core.stl'), project);
    for (const p of await backups(page)) await putInFolder(page, p, null);
    await beginMockFolder(page);
    await waitForMesh(page, 'core.stl');
    await expect(dialog(page)).toContainText('This model differs from the one annotated');
    expect(await folderText(page, projectPath('core.stl'))).toBe(project.toString());
  };
  await open();
  for (const text of ['12 arrow(s) · 3 landmark(s)', 'Size unchanged: 40.000 × 20.000 × 10.000 mm', 'Triangles unchanged: 768']) await expect(dialog(page)).toContainText(text);
  await expect(dialog(page)).not.toContainText('may not lie on the surface');
  await expect(primary(page)).toHaveText('Keep the annotations');

  // kept: on this model from now on, measured on it, the old file in the backups
  await answer(page, 'keep');
  await expect.poll(() => arrows(page)).toBe(12);
  await expect.poll(() => inFolder(page, 'core.stl')).toMatchObject({ arrows: 12, landmarks: 3, sha256: sha256(again) });
  expect(await backedUp(page)).toEqual([project.toString()]);
  await settled(page);
  const { derived } = JSON.parse((await folderText(page, projectPath('core.stl')))!);
  expect(derived.unfinished).toBeUndefined();
  expect(derived.measurements.volume).toBeCloseTo(8000, 1);

  // anew: nothing on the screen; the old file stays until there is something to write, then goes into the backups
  await open();
  await answer(page, 'new');
  await settled(page);
  expect(await arrows(page)).toBe(0);
  expect(await folderText(page, projectPath('core.stl'))).toBe(project.toString());
  await landmark(page, 0);
  await expect.poll(() => inFolder(page, 'core.stl')).toMatchObject({ arrows: 0, landmarks: 1, sha256: sha256(again) });
  expect(await backedUp(page)).toEqual([project.toString()]);

  // put off: nothing taken up, nothing written, and what is drawn afterwards costs nothing either
  await open();
  await page.keyboard.press('Escape');
  await settled(page);
  expect(await arrows(page)).toBe(0);
  expect(await folderText(page, projectPath('core.stl'))).toBe(project.toString());
  expect(await backups(page)).toEqual([]);
  await landmark(page, 5);
  await expect.poll(async () => (await inFolder(page, 'core.stl'))?.landmarks).toBe(1);
  expect(await backedUp(page)).toEqual([project.toString()]);
});

test('a model that came back in another place or size: starting fresh is what is proposed', async ({ page }) => {
  const now = box(10);
  /** Annotated when it lay elsewhere, was larger, had more triangles. */
  const [min, max] = [boxInfo().bboxMin, boxInfo().bboxMax];
  const by = (d: number) => (p: Vec3): Vec3 => [p[0] + d, p[1], p[2]];
  const was = { moved: { ...boxInfo(), bboxMin: by(30)(min), bboxMax: by(30)(max) }, larger: { ...boxInfo(), bboxMax: by(4)(max), triangleCount: 5000 } };
  const files = Object.fromEntries(Object.entries(was).flatMap(([name, about]) => [[`${name}.ply`, now], ...Object.entries(projectOn(`${name}.ply`, box(12), annotated(2), about))]));
  await mockFolder(page, 'cores', files);
  await openApp(page, 'core');
  await beginMockFolder(page);
  await waitForMesh(page, 'larger.ply');
  for (const text of ['Size changed: 44.000 × 20.000 × 10.000 mm → 40.000 × 20.000 × 10.000 mm', 'Triangles changed: 5,000 → 768', 'The annotations may not lie on the surface']) await expect(dialog(page)).toContainText(text);
  await expect(primary(page)).toHaveText('Start fresh');
  await page.keyboard.press('Escape');
  await page.keyboard.press('PageDown');
  await waitForMesh(page, 'moved.ply');
  for (const text of ['Size unchanged', 'Position changed', 'The annotations may not lie on the surface']) await expect(dialog(page)).toContainText(text);
  await expect(primary(page)).toHaveText('Start fresh');
  await page.keyboard.press('Escape');
  await settled(page);
  for (const name of ['larger.ply', 'moved.ply']) expect(await folderText(page, projectPath(name))).toBe(files[projectPath(name)].toString());
});

test('the folder’s default frame is written over nobody’s annotations', async ({ page }) => {
  const [first, again] = exportedAgain();
  const project = projectOn('core.stl', first, annotated(12), { format: 'stl', ...boxInfo() });
  await mockFolder(page, 'cores', { 'core.stl': again, 'new.ply': box(12), ...project, [DEFAULT_FRAME_FILE]: Buffer.from('{ "source": "vertices" }') });
  await openApp(page, 'core');
  await beginMockFolder(page);
  await waitForMesh(page, 'core.stl');
  await expect(dialog(page)).toContainText('This model differs from the one annotated');
  await page.keyboard.press('Escape');
  await settled(page);
  expect(await folderText(page, projectPath('core.stl'))).toBe(project[projectPath('core.stl')].toString());
  // a specimen with no annotations is given it, as before
  await page.keyboard.press('PageDown');
  await waitForMesh(page, 'new.ply');
  await expect.poll(() => frameOf(page)).toMatchObject({ checked: false });
  expect(await backups(page)).toEqual([]);
});

test('a model renamed or moved finds its annotations, which move with it', async ({ page }) => {
  const [a, b] = [box(10), box(12)];
  const project = projectOn('box.ply', a, annotated(12))[projectPath('box.ply')], other = projectOn('old/core.ply', b, annotated(5, 0, 12))[projectPath('old/core.ply')];
  await mockFolder(page, 'cores', { 'EXP01_core.ply': a, 'site 2/core.ply': b, [projectPath('box.ply')]: project, [projectPath('old/core.ply')]: other });
  await openApp(page, 'core');
  await beginMockFolder(page);
  await waitForMesh(page, 'EXP01_core.ply');
  await expect(dialog(page)).toContainText('Annotations of this model found');
  await expect(dialog(page)).toContainText('box.ply');
  await expect(dialog(page)).toContainText('12 arrow(s)');
  expect(await folderText(page, projectPath('EXP01_core.ply'))).toBeNull();
  await answer(page, 'use');
  await expect.poll(() => arrows(page)).toBe(12);
  await expect.poll(() => inFolder(page, 'EXP01_core.ply')).toMatchObject({ arrows: 12, sha256: sha256(a) });
  await expect.poll(() => folderText(page, projectPath('box.ply'))).toBeNull();
  expect(await backedUp(page)).toEqual([project.toString()]);

  // into another subfolder; begun anew instead: the old file moves out of the way with the first thing written
  await page.keyboard.press('PageDown');
  await waitForMesh(page, 'core.ply');
  await expect(dialog(page)).toContainText('old/core.ply');
  await answer(page, 'new');
  await settled(page);
  expect(await arrows(page)).toBe(0);
  expect(await folderText(page, projectPath('old/core.ply'))).toBe(other.toString());
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('landmark'));
  const s = await toScreen(page, boxPoint(0, 4, 6));
  await page.mouse.click(s.x, s.y);
  await expect.poll(() => inFolder(page, 'site 2/core.ply')).toMatchObject({ arrows: 0, landmarks: 1 });
  await expect.poll(() => folderText(page, projectPath('old/core.ply'))).toBeNull();
  expect((await backedUp(page)).sort()).toEqual([project.toString(), other.toString()].sort());

  // one set of rows for each model
  const csv = await exportFolder(page);
  expect(parseCsv(await csv('measurements.csv')).map((r) => r.file)).toEqual(['EXP01_core.ply', 'site 2/core.ply']);
});

test('two files with the same contents are two specimens: neither is asked about the other’s annotations', async ({ page }) => {
  const a = box(10), files: Record<string, Buffer> = { 'IM_discoid.ply': a, 'IM_discoid_unifacial.ply': a, ...projectOn('IM_discoid.ply', a, annotated(7)) };
  await mockFolder(page, 'cores', files);
  await openApp(page, 'core');
  await openMockFolder(page);
  // (the first of the list is the one not annotated)
  await waitForMesh(page, 'IM_discoid_unifacial.ply');
  await settled(page);
  await expect(dialog(page)).toHaveCount(0);
  expect(await arrows(page)).toBe(0);
  await page.keyboard.press('PageDown');
  await expect.poll(() => arrows(page)).toBe(7);
  await page.keyboard.press('PageUp');
  await waitForMesh(page, 'IM_discoid_unifacial.ply');
  await settled(page);
  await expect(dialog(page)).toHaveCount(0);
  await landmark(page, 0);
  await expect.poll(() => inFolder(page, 'IM_discoid_unifacial.ply')).toMatchObject({ arrows: 0, landmarks: 1 });
  expect(await inFolder(page, 'IM_discoid.ply')).toMatchObject({ arrows: 7, landmarks: 0 });
  expect(await backups(page)).toEqual([]);
});

test('subfolders annotated by themselves: copied on the user’s word, where the folder has none, their own files left alone', async ({ page }) => {
  const [a, b, c] = [box(10), box(12), box(14)];
  const inside = (site: string, files: Record<string, Buffer>) => Object.fromEntries(Object.entries(files).map(([p, d]) => [`${site}/${p}`, d]));
  const site1: Record<string, Buffer> = { 'a.ply': a, 'b.ply': b, ...projectOn('a.ply', a, annotated(4)), ...projectOn('b.ply', b, annotated(5, 0, 12)) };
  const site2: Record<string, Buffer> = { 'deep/c.ply': c, ...projectOn('deep/c.ply', c, annotated(6, 0, 14)) };
  const files: Record<string, Buffer> = { ...inside('site1', site1), ...inside('site 2', site2), ...projectOn('site1/b.ply', b, annotated(9, 0, 12)) };
  await mockFolder(page, 'finds', files);
  await openApp(page, 'core');
  await beginMockFolder(page);
  await expect(dialog(page)).toContainText('Copy the annotations of the subfolders?');
  await expect(dialog(page)).toContainText('2');
  await answer(page, 'no');
  await waitForMesh(page, 'c.ply');
  await settled(page);
  expect(await folderPaths(page)).toEqual(Object.keys(files).sort());

  await beginMockFolder(page);
  await expect(dialog(page)).toContainText('Copy the annotations of the subfolders?');
  await answer(page, 'yes');
  // each opens with them
  await expect.poll(() => arrows(page)).toBe(6);
  const now = async (p: string) => (await folderText(page, p)) ?? null;
  expect(await now(projectPath('site1/a.ply'))).toBe(site1[projectPath('a.ply')].toString());
  expect(await now(projectPath('site 2/deep/c.ply'))).toBe(site2[projectPath('deep/c.ply')].toString());
  // (there already: not replaced)
  expect((await inFolder(page, 'site1/b.ply'))?.arrows).toBe(9);
  for (const [p, d] of Object.entries(files)) expect(await page.evaluate((q) => [...((window as unknown as { __folder: Map<string, Uint8Array> }).__folder.get(q) ?? [])].length, p)).toBe(d.length);
  // and nothing is asked again
  await openMockFolder(page);
  await expect.poll(() => arrows(page)).toBe(6);
  await expect(dialog(page)).toHaveCount(0);
});

test('runs over the whole folder ask and write nothing: models whose project cannot be used are listed as failed', async ({ page }) => {
  const [a, b, c, d, e] = [box(10), box(11), box(12), box(13), box(14)];
  const files: Record<string, Buffer> = {
    'a.ply': a,
    'b exported anew.ply': b,
    'c broken.ply': c,
    'd newer.ply': d,
    'e untouched.ply': e,
    ...projectOn('a.ply', a, annotated(10), boxInfo()),
    ...projectOn('b exported anew.ply', box(20), annotated(11, 0, 11), boxInfo()),
    [projectPath('c broken.ply')]: Buffer.from('{ "formatVersion": 3,'),
    [projectPath('d newer.ply')]: Buffer.from('{ "formatVersion": 99 }'),
    [DEFAULT_FRAME_FILE]: Buffer.from('{ "source": "vertices" }'),
  };
  await mockFolder(page, 'cores', files);
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => arrows(page)).toBe(10);
  await settled(page);
  // annotations of the last one that a crash left in the browser alone
  await page.evaluate(
    ([key, text]) => localStorage.setItem(key, JSON.stringify({ savedAt: '2026-12-24T08:00:00.000Z', path: 'e untouched.ply', base: null, file: JSON.parse(text) })),
    [`lithicanalyst:autosave:${sha256(e)}:e untouched.ply`, projectOn('e untouched.ply', e, annotated(2, 0, 14))[projectPath('e untouched.ply')].toString()] as const,
  );
  const kept = await autosaves(page);
  const projects = async () => Object.fromEntries(await Promise.all((await folderPaths(page)).filter((p) => !/\/(exports|figures)\//.test(p)).map(async (p) => [p, await folderText(page, p)])));
  const before = await projects();
  const failed = [
    ['b exported anew.ply', 'The project file was made on another model: b exported anew.ply'],
    ['c broken.ply', `${projectPath('c broken.ply')}: `],
    ['d newer.ply', `${projectPath('d newer.ply')}: `],
  ];
  const expectFailures = (text: string) => {
    const rows = parseCsv(text);
    expect(rows.map((r) => r.file)).toEqual(failed.map(([f]) => f));
    rows.forEach((r, i) => expect(r.reason).toContain(failed[i][1]));
  };

  // the figures
  await page.locator('#app-mode-present').click();
  await openSection(page, 'figure');
  await page.locator('#fig-folder').check();
  await page.locator('#fig-svg').click();
  await expect(page.locator('.toast').filter({ hasText: '2 done, 3 failed' })).toBeVisible({ timeout: 60_000 });
  const figures = (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/figures/'));
  expect(figures.filter((p) => p.endsWith('.svg')).map((p) => p.split('/').pop())).toEqual(['a_figure.svg', 'e_untouched_figure.svg']);
  expectFailures((await folderText(page, figures.find((p) => p.endsWith('/failures.csv'))!))!);
  await expect(dialog(page)).toHaveCount(0);
  await settled(page);
  expect(await projects()).toEqual(before);
  expect(await autosaves(page)).toEqual(kept);
  // the open one is back as it was
  expect((await state(page)).mesh?.fileName).toBe('a.ply');
  expect(await arrows(page)).toBe(10);

  // the tables
  await page.locator('#app-mode-annotate').click();
  const csv = await exportFolder(page);
  expectFailures(await csv('failures.csv'));
  expect(parseCsv(await csv('measurements.csv')).map((r) => r.file)).toEqual(['a.ply', 'e untouched.ply']);
  expect(parseCsv(await csv('scar_vectors.csv'))).toHaveLength(10);
  await expect(page.locator('.toast').filter({ hasText: '2 done, 3 failed' }).last()).toBeVisible();
  expect(await projects()).toEqual(before);
  expect(await autosaves(page)).toEqual(kept);
  expect(await exported(page, 'failures.csv')).not.toBeNull();

  // what the crash left is still offered
  await page.locator('.ws-row[data-index="4"]').click();
  await expect(dialog(page)).toContainText('2 arrow(s)');
  await answer(page, 'yes');
  await expect.poll(async () => (await inFolder(page, 'e untouched.ply'))?.arrows).toBe(2);
});

test('IGES files imported into a whole folder leave the projects that cannot be used alone, and add to the others', async ({ page }) => {
  const [a, b, c] = [box(10), box(11), box(12)];
  const lines = Array.from({ length: 10 }, (_, i): [Vec3, Vec3] => [boxPoint(-15 + 5 * (i % 5), i < 5 ? -5 : 5, 5), boxPoint(-12.5 + 5 * (i % 5), i < 5 ? -2.5 : 7.5, 5)]);
  const igs = Buffer.from(sampleIges(lines), 'latin1');
  const note = (s: Parameters<ReturnType<typeof annotated>>[0]) => {
    annotated(12)(s);
    s.state.specimen.notes = 'from the first season';
  };
  const files: Record<string, Buffer> = {
    'a.ply': a,
    'a.igs': igs,
    'b.ply': b,
    'b.igs': igs,
    'c.ply': c,
    'c.igs': igs,
    ...projectOn('a.ply', a, note, boxInfo()),
    ...projectOn('b.ply', box(20), note, boxInfo()),
    [projectPath('c.ply')]: Buffer.from('{ "formatVersion": 99 }'),
  };
  await mockFolder(page, 'cores', files);
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(() => arrows(page)).toBe(12);
  await settled(page);
  await fileMenu(page, '#btn-import-folder-iges');
  await expect(page.locator('#import-folder-summary')).toContainText('1 aligned, ready to import');
  await expect(page.locator('#import-folder-failures li')).toHaveText([/^b\.igs: The project file was made on another model: b\.ply$/, /^c\.igs: LithicAnalyst\/projects\/c\.ply/]);
  await answer(page, 'import');
  await expect.poll(async () => (await inFolder(page, 'a.ply'))?.arrows).toBe(22);
  expect((await inFolder(page, 'a.ply'))?.notes).toBe('from the first season');
  await settled(page);
  for (const m of ['b.ply', 'c.ply']) expect(await folderText(page, projectPath(m))).toBe(files[projectPath(m)].toString());
  expect(await backups(page)).toEqual([]);
});
