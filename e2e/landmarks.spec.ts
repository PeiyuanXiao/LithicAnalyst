import type { Page } from '@playwright/test';
import { boxPly, boxPoint, spherePly, SPHERE, type Vec3 } from './fixtures/meshes';
import { counts, curveClick, dist, download, expect, exportFile, fileMenu, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, parseCsv, state, test, toScreen, viewFromTop, waitForMesh } from './helpers';

const table = (page: Page) => page.evaluate(() => window.lithicanalyst.landmarkTable());
const names = async (page: Page) => (await state(page)).landmarks.map((l) => l.name);

/** Landmark tool: place a landmark exactly where clicked (Shift: no snapping). */
async function place(page: Page, p: Vec3): Promise<void> {
  const before = (await state(page)).landmarks.length;
  const s = await toScreen(page, p);
  await page.mouse.move(s.x, s.y, { steps: 2 });
  await page.keyboard.down('Shift');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.up('Shift');
  await expect.poll(async () => (await state(page)).landmarks.length).toBe(before + 1);
}

test('places, names, orders and moves landmarks; exports agree', async ({ page, browser }) => {
  const ply = boxPly();
  await openApp(page);
  await loadMesh(page, ply);
  await viewFromTop(page);
  // a straight curve along the top face, 30 long
  await page.keyboard.press('p');
  for (const p of [boxPoint(-15, -5, 5), boxPoint(15, -5, 5)]) await curveClick(page, await toScreen(page, p), { shift: true });
  await page.keyboard.press('Enter');
  await expect.poll(() => counts(page)).toEqual({ arrows: 0, curves: 1 });

  await page.keyboard.press('k');
  await expect(page.locator('#mode-landmark')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#snap-control')).toBeVisible();
  for (const p of [boxPoint(-15, -5, 5), boxPoint(15, -5, 5), boxPoint(0, 5, 5)]) await place(page, p);
  let st = await state(page);
  expect(st.landmarks.map((l) => l.name)).toEqual(['LM1', 'LM2', 'LM3']);
  expect(dist(st.landmarks[2].point, boxPoint(0, 5, 5))).toBeLessThan(0.2);
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBe(st.landmarks[2].id);
  await expect(page.locator('#landmark-list .landmark-row')).toHaveCount(3);

  // name it; drag it to the top of the list; undo, redo
  await page.locator('#landmark-name').fill('apex');
  await page.keyboard.press('Enter');
  await page.locator('#landmark-list .landmark-row', { hasText: 'apex' }).dragTo(page.locator('#landmark-list .landmark-row', { hasText: 'LM1' }));
  await expect.poll(() => names(page)).toEqual(['apex', 'LM1', 'LM2']);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => names(page)).toEqual(['LM1', 'LM2', 'apex']);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => names(page)).toEqual(['apex', 'LM1', 'LM2']);
  await page.locator('#landmark-list .landmark-row', { hasText: 'LM2' }).click();
  await page.locator('#landmark-up').click();
  await expect.poll(() => names(page)).toEqual(['apex', 'LM2', 'LM1']);
  await page.keyboard.press('ControlOrMeta+z');

  // the card has the landmarks alone: points along a curve are asked for in the GM configuration
  await expect(page.locator('#sec-landmarks select, #sec-landmarks input[type="number"]')).toHaveCount(0);

  // drag LM1 along the curve
  await page.keyboard.press('k');
  const from = await toScreen(page, boxPoint(-15, -5, 5));
  const to = await toScreen(page, boxPoint(-10, -5, 5));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect.poll(async () => dist((await state(page)).landmarks[1].point, boxPoint(-10, -5, 5))).toBeLessThan(0.2);
  expect((await state(page)).landmarks).toHaveLength(3);
  // exports: the same three points everywhere
  const tb = await table(page);
  expect(tb.rows.map((r) => [r.index, r.name, r.kind])).toEqual([[1, 'apex', 'fixed'], [2, 'LM1', 'fixed'], [3, 'LM2', 'fixed']]);
  const tps = await exportFile(page, 'landmarks-tps');
  expect(tps.name).toBe('box_landmarks.tps');
  const lines = tps.text.trim().split('\n');
  expect([lines[0], lines[4], lines.length]).toEqual(['LM3=3', 'ID=box', 5]);
  expect(lines[1].split(' ').map(Number)).toEqual(tb.rows[0].point.map((v) => +v.toFixed(6)));
  const fcsv = await exportFile(page, 'landmarks-fcsv');
  expect(fcsv.name).toBe('box_landmarks.fcsv');
  expect(fcsv.text.split('\n')[1]).toBe('# CoordinateSystem = LPS');
  expect(fcsv.text.split('\n')[3]).toMatch(/^1,[-\d.]+,[-\d.]+,[-\d.]+,0,0,0,1,1,1,0,apex,,$/);
  const csv = await exportFile(page, 'landmarks-csv');
  const rows = parseCsv(csv.text);
  expect(Object.keys(rows[0])).toEqual(['specimen_id', 'index', 'name', 'x', 'y', 'z', 'note']);
  expect(rows.map((r) => [r.index, r.name])).toEqual(tb.rows.map((r) => [String(r.index), r.name]));
  await page.locator('#btn-export').click();
  await expect(page.locator('.export-list input[data-key="landmarks-csv"]')).toHaveCount(1);
  await expect(page.locator('.export-list input[data-key="sliders"]')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // figure: landmarks drawn as dots in the view from the top
  await page.keyboard.press('Shift+M');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#fig-landmarks')).toBeChecked();
  const fig = await page.evaluate(() => window.lithicanalyst.figure('svg'));
  const front = /<g id="view-front"[\s\S]*?<\/g>\n<\/g>/.exec(fig!.data)?.[0] ?? '';
  expect(front.match(/<circle class="fixed"/g)).toHaveLength(3);
  await page.locator('#app-mode-annotate').click();

  // save, reopen
  st = await state(page);
  const saved = await download(page, () => page.locator('#btn-save-project').click());
  expect(JSON.parse(saved.text).derived.landmarks).toEqual({ rows: tb.rows });
  const context = await browser.newContext();
  const fresh = await context.newPage();
  await openApp(fresh);
  await loadMesh(fresh, ply);
  const chooser = fresh.waitForEvent('filechooser');
  await fileMenu(fresh, '#btn-open-project');
  await (await chooser).setFiles({ name: saved.name, mimeType: 'application/json', buffer: Buffer.from(saved.text) });
  await waitForMesh(fresh, 'box.ply');
  await expect.poll(async () => (await state(fresh)).landmarks).toEqual(st.landmarks);
  expect(await table(fresh)).toEqual(tb);
  await context.close();
});

test('names landmarks of the next specimen from the last one, with skipping', async ({ page }) => {
  await openApp(page);
  await loadMesh(page, boxPly());
  await viewFromTop(page);
  await expect(page.locator('#landmark-reuse-names')).toHaveCount(0);
  await page.keyboard.press('k');
  for (const p of [boxPoint(-10, 0, 5), boxPoint(10, 0, 5)]) await place(page, p);
  for (const [i, name] of ['apex', 'base'].entries()) {
    await page.locator('#landmark-list .landmark-row').nth(i).click();
    await page.locator('#landmark-name').fill(name);
  }
  await expect.poll(() => names(page)).toEqual(['apex', 'base']);

  await loadMesh(page, spherePly());
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.locator('#landmark-reuse-names').click();
  await expect(page.locator('#landmark-next-name')).toHaveText('apex');
  await page.locator('#landmark-skip-name').click();
  await expect(page.locator('#landmark-next-name')).toHaveText('base');
  await page.keyboard.press('k');
  const top: Vec3 = [SPHERE.center[0], SPHERE.center[1], SPHERE.center[2] + SPHERE.radius];
  await place(page, top);
  await expect(page.locator('#landmark-next-name')).toHaveText('–');
  await place(page, [top[0] + 3, top[1], top[2] - 0.3]);
  expect(await names(page)).toEqual(['base', 'LM1']);
  // undo the named one: its name is next again
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#landmark-next-name')).toHaveText('base');
  await page.locator('#landmark-stop-names').click();
  await expect(page.locator('#landmark-reuse-names')).toBeEnabled();
});

test('after one renamed to a name ending in a number the next goes on from it: undone, redone, and from one specimen of a folder to the other', async ({ page }) => {
  await mockFolder(page, 'site', { 'a.ply': boxPly().buffer, 'b.ply': spherePly().buffer });
  await openApp(page);
  await openMockFolder(page);
  await waitForMesh(page, 'a.ply');
  await viewFromTop(page);
  await page.keyboard.press('k');
  await place(page, boxPoint(-15, -5, 5));
  expect(await names(page)).toEqual(['LM1']);
  // (the one placed is selected)
  await page.locator('#landmark-name').fill('platform1');
  await page.keyboard.press('Enter');
  await place(page, boxPoint(0, -5, 5));
  await place(page, boxPoint(15, -5, 5));
  expect(await names(page)).toEqual(['platform1', 'platform2', 'platform3']);
  // undone, its number is free again; redone, it is taken
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => names(page)).toEqual(['platform1', 'platform2']);
  await place(page, boxPoint(15, 5, 5));
  expect(await names(page)).toEqual(['platform1', 'platform2', 'platform3']);
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => names(page)).toEqual(['platform1', 'platform2', 'platform3']);
  await place(page, boxPoint(0, 5, 5));
  await page.locator('#landmark-name').fill('edge_09');
  await page.keyboard.press('Enter');
  await place(page, boxPoint(-15, 5, 5));
  const first = ['platform1', 'platform2', 'platform3', 'edge_09', 'edge_10'];
  expect(await names(page)).toEqual(first);

  // the other specimen begins anew; the names of the last one come before the number that would be next
  await page.locator('.ws-row[data-index="1"]').click();
  await waitForMesh(page, 'b.ply');
  await viewFromTop(page);
  await page.keyboard.press('k');
  const on = (dx: number, dy: number): Vec3 => [SPHERE.center[0] + dx, SPHERE.center[1] + dy, SPHERE.center[2] + Math.sqrt(SPHERE.radius ** 2 - dx ** 2 - dy ** 2)];
  const r = SPHERE.radius / 2;
  await place(page, on(0, 0));
  expect(await names(page)).toEqual(['LM1']);
  await page.locator('#landmark-name').fill('spur1');
  await page.keyboard.press('Enter');
  await page.locator('#landmark-reuse-names').click();
  await place(page, on(r, 0));
  expect(await names(page)).toEqual(['spur1', 'platform1']);
  await page.locator('#landmark-stop-names').click();
  await place(page, on(-r, 0));
  expect(await names(page)).toEqual(['spur1', 'platform1', 'platform2']);

  // back on the first, it goes on where it was
  await page.locator('.ws-row[data-index="0"]').click();
  await waitForMesh(page, 'a.ply');
  await expect.poll(() => names(page)).toEqual(first);
  await viewFromTop(page);
  await page.keyboard.press('k');
  await place(page, boxPoint(-10, 0, 5));
  expect(await names(page)).toEqual([...first, 'edge_11']);
});
