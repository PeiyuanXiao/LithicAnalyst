import type { Page } from '@playwright/test';
import { t8Ply } from './fixtures/meshes';
import { displayPanel, expect, folderPaths, folderText, mockFolder, openApp, openMockFolder, openSection, parseCsv, settled, state, test } from './helpers';
import { retouch } from './retouchSetup';
import { openT8 } from './t8Setup';

/** Stage 34l: the fitted length w and the BSA level are settings a folder shares, beside the sampling distances. */

const SHOTS = 'test-results/34l';
const SETTINGS = 'LithicAnalyst/sampling.json';
const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);
const measures = (page: Page) => page.evaluate(() => window.lithicanalyst.flake()?.measures ?? null);
const exported = async (page: Page, name: string) => (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith(`/${name}`)).at(-1) ?? null;

test('set on one piece, they are the next one\'s too; the summary goes by them for a piece not opened since, whatever its file has stored', async ({ page, pageErrors }) => {
  test.setTimeout(150_000);
  // two flakes with their results, as the app writes them, at the defaults
  const files: Record<string, Buffer> = {};
  const stored: Array<{ erp: number; bsa: number; ipa: number; removed: number }> = [];
  for (const [name, variant] of [['a.ply', {}], ['b.ply', { bend: true }]] as const) {
    await openT8(page, { name, variant, retouch: 14 });
    await settled(page);
    const file = await page.evaluate(() => window.lithicanalyst.projectJson());
    expect(file.sampling).toMatchObject({ retouch_fit_pct: 15, bsa_level_mm: 0.1 });
    const r = file.derived.retouchIndices!, m = (await measures(page))!;
    expect(r.fitPct).toBe(15);
    expect(file.derived.flake!.bsaLevel).toBe(0.1);
    stored.push({ erp: r.erp!, bsa: m.bsa!, ipa: m.ipa!, removed: r.stations.reduce((a, s) => a + (s.removed_area ?? 0), 0) });
    files[name] = t8Ply(variant).buffer;
    files[`LithicAnalyst/projects/${name}.lithicanalyst.json`] = Buffer.from(JSON.stringify(file));
  }
  // another day: nothing kept in the browser
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('another-day')) localStorage.clear();
    sessionStorage.setItem('another-day', '1');
  });
  await mockFolder(page, 'dig', files);
  await openApp(page, 'flake');
  await openMockFolder(page);
  await expect.poll(() => meshName(page)).toBe('a.ply');

  // on the first: the fitted length in its card, the level on the bulb page
  await page.locator('#app-mode-retouch').click();
  await openSection(page, 'retouch-params');
  const w = page.locator('#retouch-fit-value');
  await expect(w).toHaveValue('15');
  await w.fill('30');
  await w.press('Enter');
  await expect.poll(async () => (await retouch(page))?.fitPct).toBe(30);
  await page.locator('#app-mode-measure').click();
  await displayPanel(page);
  await page.locator('#profile-show').check();
  await page.keyboard.press('Escape');
  await page.locator('#profile-page-bulb').click();
  await page.locator('#bulb-level').fill('0.3');
  await page.locator('#bulb-level').press('Enter');
  await settled(page);
  expect(Math.abs((await measures(page))!.bsa! - stored[0].bsa)).toBeGreaterThan(1);
  await expect.poll(async () => JSON.parse((await folderText(page, SETTINGS)) ?? '{}')).toMatchObject({ retouch_fit_pct: 30, bsa_level_mm: 0.3 });

  // the summary at once: the other has not been opened
  await page.locator('#btn-export').click();
  await page.locator('#export-scope-folder').click();
  await page.locator('.modal [data-choice="export"]').click();
  await expect.poll(() => exported(page, 'manifest.json'), { timeout: 90_000 }).not.toBeNull();
  expect(await exported(page, 'failures.csv')).toBeNull();
  const table = async (name: string) => parseCsv((await folderText(page, (await exported(page, name))!))!);
  const flakes = await table('flakes.csv'), stations = await table('retouch_stations.csv'), edges = await table('working_edges.csv');
  expect(flakes.map((r) => r.specimen_id)).toEqual(['a', 'b']);
  expect((JSON.parse((await folderText(page, (await exported(page, 'manifest.json'))!))!)).parameters.sampling.settings).toMatchObject({ retouch_fit_pct: 30, bsa_level_mm: 0.3 });
  const removed = (id: string) => stations.filter((r) => r.specimen_id === id).reduce((a, r) => a + Number(r.removed_area), 0);
  const S = await page.evaluate(() => window.lithicanalyst.sampling().size!);
  expect(Number(flakes[0].retouch_fit_length)).toBeCloseTo(0.3 * S, 4);
  for (const [i, r] of flakes.entries()) {
    expect(r).toMatchObject({ retouch_fit_pct: '30', bsa_level_mm: '0.3' });
    expect(Number(r.erp) / stored[i].erp, `ERP of ${r.specimen_id}`).toBeGreaterThan(1.2);
    expect(Number(r.bsa), `BSA of ${r.specimen_id}`).toBeLessThan(stored[i].bsa - 1);
    expect(Number(r.ipa), `IPA of ${r.specimen_id}`).not.toBeCloseTo(stored[i].ipa, 3);
    expect(removed(r.specimen_id) / stored[i].removed, `missing areas of ${r.specimen_id}`).toBeGreaterThan(1.2);
  }

  // the other now: the settings are there, and its values those of the summary
  await page.locator('#workspace-next').click();
  await expect.poll(() => meshName(page)).toBe('b.ply');
  expect((await state(page)).sampling).toMatchObject({ retouch_fit_pct: 30, bsa_level_mm: 0.3 });
  await expect(page.locator('#bulb-level')).toHaveValue('0.30');
  await settled(page);
  expect((await retouch(page))?.fitPct).toBe(30);
  const r = (await retouch(page))!, m = (await measures(page))!, row = flakes[1];
  expect(Number(row.erp)).toBeCloseTo(r.erp!, 5);
  expect(Number(row.bsa)).toBeCloseTo(m.bsa!, 4);
  expect(Number(row.vi_1_0mm)).toBeCloseTo(m.vi_1_0mm!, 5);
  expect(Number(row.ipa)).toBeCloseTo(m.ipa!, 4);
  expect(removed('b')).toBeCloseTo(r.stations.reduce((a, s) => a + (s.removed_area ?? 0), 0), 2);
  const own = (await page.evaluate(() => window.lithicanalyst.projectJson())).derived.workingEdges!;
  expect(edges.filter((e) => e.specimen_id === 'b').map((e) => [e.working_edge, Number(e.erp)])).toEqual([['E1', expect.closeTo(own.edges[0].erp!, 5)]]);
  await page.locator('#app-mode-retouch').click();
  await expect(w).toHaveValue('30');
  await page.screenshot({ path: `${SHOTS}/next-piece.png` });
  expect(pageErrors).toEqual([]);
});
