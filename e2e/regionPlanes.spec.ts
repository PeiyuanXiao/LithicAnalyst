import type { Page } from '@playwright/test';
import { addRegion } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { arrowOf, drawRidges, filling } from '../tests/drawing';
import { discoid } from '../tests/meshes';
import type { Vec3 } from './fixtures/meshes';
import { addPlane, dragArrow, expect, exported, exportFolder, folderText, mockFolder, nextFrames, openApp, openMockFolder, openSection, parseCsv, planeChoicesShown, settled, state, test, toScreen, viewFromTop } from './helpers';
import { inFolder } from './projectFiles';

/** Stage 34n: a plane for every region of a type, and what their exported angles are taken against, on a discoid core (tests/meshes.ts): nine scars a side. */

test.describe.configure({ mode: 'parallel' });

const CORE = discoid(35, 25, 1.2, 1, 24);
const rows = (page: Page) => page.locator('#plane-list .plane-row .arrow-meta');
const planesText = (page: Page) => page.evaluate(() => window.lithicanalyst.exportPlanesCsvText());
/** What the group P2's angles are exported against. */
const against = async (page: Page) => [...new Set(parseCsv(await planesText(page)).filter((r) => r.plane_id === 'P2').map((r) => r.reference_plane))];

/** The core in a folder, its scars outlined by their ridges and filled, each with its arrow but for those of `without`; opened in the measure mode. */
async function openCore(page: Page, without: readonly number[] = [], more?: (s: ProjectStore) => void): Promise<void> {
  await mockFolder(page, 'cores', inFolder('D1.ply', CORE, (s) => {
    drawRidges(s, CORE);
    CORE.scars.forEach((k, i) => !without.includes(i) && arrowOf(s, k.start, k.end));
    filling(s, CORE).fill();
    more?.(s);
  }));
  await openApp(page, 'core');
  await openMockFolder(page);
  await expect.poll(async () => (await state(page)).mesh?.fileName ?? null).toBe('D1.ply');
  await settled(page);
  await page.locator('#app-mode-measure').click();
}

/** A place in a scar beside its arrow, on the screen. */
const inScar = (page: Page, i: number) => toScreen(page, [0, 1, 2].map((k) => (CORE.scars[i].seed[k] + CORE.scars[i].outline[0][k]) / 2) as Vec3);

/** Every word on the page, with the tooltips, names and values. */
const words = (page: Page) =>
  page.evaluate(() => [document.body.innerText, ...[...document.querySelectorAll('[title], [aria-label], input, select')].flatMap((e) => [e.getAttribute('title'), e.getAttribute('aria-label'), (e as HTMLInputElement).value])].join('\n'));

test('the core’s edge and every scar: the edge is the reference, a scar filled later has its plane, and the angles are in the files alone', async ({ page, pageErrors }) => {
  test.setTimeout(120_000);
  // (its two faces too: a region of the upper layer on either side of the edge)
  await openCore(page, [3], (s) => {
    addRegion(s, CORE.scars[0].seed, 'flaking_surface', null);
    addRegion(s, CORE.scars[9].seed, 'platform', null);
  });
  expect(await planeChoicesShown(page)).toEqual(['Core edge', 'Whole model', 'Scar · 17', 'Flaking surface · 1', 'Platform · 1', 'Choose curves…', 'Choose regions…', 'Scar directions', 'Scar origins']);
  await addPlane(page, 'core-edge');
  await expect(page.locator('#plane-reference-box')).toBeHidden();
  await addPlane(page, { each: 'scar' });
  await expect(rows(page)).toHaveText(['Core edge', 'Scar · 17']);
  await expect(page.locator('#plane-reference option')).toHaveText(['Auto (P1)', 'None', 'P1 · Core edge']);
  await expect(page.locator('#plane-reference')).toHaveValue('auto');

  // the scar left out: its arrow, and the button of the regions
  await page.locator('#app-mode-annotate').click();
  await viewFromTop(page);
  await page.evaluate(() => window.lithicanalyst.setTool('draw'));
  await dragArrow(page, CORE.scars[3].start, CORE.scars[3].end);
  await settled(page);
  await openSection(page, 'regions');
  await page.locator('#region-fill').click();
  await expect.poll(async () => (await state(page)).regions.length).toBe(20);
  await settled(page);
  /** One of the files the present mode exports of this specimen. */
  const single = async (name: string) => {
    await page.locator('#btn-export').click();
    await page.locator('.modal [data-choice="export"]').click();
    await expect.poll(() => exported(page, `D1_${name}`)).not.toBeNull();
    return parseCsv((await folderText(page, (await exported(page, `D1_${name}`))!))!);
  };
  const starts = await single('scar_vectors.csv');
  await page.locator('#app-mode-measure').click();
  await expect(rows(page)).toHaveText(['Core edge', 'Scar · 18']);
  await settled(page);

  // a row for the edge and one for each scar, those of a side alike
  const one = await single('planes.csv');
  expect(one.map((r) => [r.plane_id, r.method])).toEqual([['P1', 'curves'], ...Array(18).fill(['P2', 'each_region'])]);
  const group = one.slice(1), st = await state(page);
  expect(group.map((r) => r.region_id)).toEqual(st.regions.filter((r) => r.type === 'scar').map((r) => r.label));
  expect(group.map((r) => r.scar_id).sort()).toEqual(st.scars.map((s) => s.label).sort());
  expect(new Set(group.map((r) => r.reference_plane))).toEqual(new Set(['P1']));
  expect(group.filter((r) => r.reference_side === 'positive')).toHaveLength(9);
  const angles = [...new Set(group.map((r) => Number(r.reference_angle_deg).toFixed(1)))];
  // (hollow scars: a little off the 35° and 25° of their outlines)
  for (const a of angles) expect(Math.min(Math.abs(Number(a) - 35), Math.abs(Number(a) - 25))).toBeLessThan(1);
  // the face each arrow starts on
  const faces = st.regions.filter((r) => r.type !== 'scar').map((r) => r.label);
  expect(starts.map((r) => r.start_region)).toEqual([...Array(3).fill(faces[0]), ...Array(5).fill(faces[0]), ...Array(9).fill(faces[1]), faces[0]]);

  // the folder's summary says the same
  const summary = await exportFolder(page);
  const plain = (text: string) => parseCsv(text).map(({ annotator: _, ...r }) => r);
  expect(plain(await summary('planes.csv'))).toEqual(one);
  expect(plain(await summary('scar_vectors.csv'))).toEqual(starts);

  // none of the angles is on the page: with the group selected, a scar pointed at, a scar selected
  const shown = async () => {
    const text = await words(page);
    return angles.filter((a) => new RegExp(`(^|[^\\d.])${a.replace('.', '\\.')}`, 'm').test(text));
  };
  await page.locator('#plane-list .plane-row').nth(1).click();
  await expect(page.locator('#sec-planes')).not.toContainText('°');
  expect(await shown()).toEqual([]);
  const at = await inScar(page, 2);
  await page.mouse.move(at.x, at.y);
  await nextFrames(page);
  expect(await shown()).toEqual([]);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.selection())).toBe(st.regions[2].id);
  await expect(page.locator('#sec-planes')).not.toContainText('°');
  expect(await shown()).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('a group is one row: drawn, hidden and deleted together; the plane of the scar pointed at or selected stands out', async ({ page, pageErrors }) => {
  await openCore(page);
  await addPlane(page, { each: 'scar' });
  await settled(page);
  const st = await state(page), group = st.planes[0].id;
  const styles = () => page.evaluate(([p, ids]) => ids.map((id) => window.lithicanalyst.planeStyle(p, id)), [group, st.regions.map((r) => r.id)] as const);
  const looks = async () => (await styles()).map((s) => s?.look ?? null);
  const all = (look: string | null) => Array(18).fill(look);
  const but = (i: number, look: string) => all(look).map((x, k) => (k === i ? 'selected' : x));
  // each thin and faint, without a grid or a normal; round its own scar, a twentieth of its length wider on every side
  await expect.poll(looks).toEqual(all('group'));
  for (const [i, s] of (await styles()).entries()) {
    expect(s).toMatchObject({ fill: 0.06, edge: 0.95, gridLines: 0, normal: false, from: 'section' });
    const outline = CORE.scars[i].outline, reach = (d: Vec3) => outline.map((p) => p.reduce((a, x, k) => a + (x - s!.center[k]) * d[k], 0));
    const along = reach(s!.u), wide = Math.max(...along) - Math.min(...along);
    expect(s!.halfWidth).toBeGreaterThan(wide / 2);
    expect(s!.halfWidth).toBeLessThan(wide * 0.6);
  }
  // it has no way round and none to look along it: only the button that deletes it
  await expect(page.locator('#plane-inspector button')).toHaveCount(1);
  await expect(page.locator('#plane-reference')).toHaveValue('auto');
  await expect(page.locator('#plane-reference option')).toHaveText(['Auto (none)', 'None']);

  await viewFromTop(page);
  let p = await inScar(page, 2);
  await page.mouse.move(p.x, p.y);
  await expect.poll(looks).toEqual(but(2, 'group'));
  expect((await styles())[2]).toMatchObject({ normal: true });
  p = await inScar(page, 5);
  await page.mouse.move(p.x, p.y);
  await expect.poll(looks).toEqual(but(5, 'group'));
  await page.mouse.click(p.x, p.y);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.selection())).toBe(st.regions[5].id);
  // the cursor elsewhere: the one selected still
  await page.mouse.move(5, 5);
  await expect.poll(looks).toEqual(but(5, 'idle'));
  // a scar selected here is not deleted
  await page.keyboard.press('Delete');
  expect((await state(page)).regions).toHaveLength(18);
  // beside the model: nothing
  const box = (await page.locator('#viewport').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 12);
  await expect.poll(looks).toEqual(all('idle'));

  const row = page.locator('#plane-list .plane-row');
  await row.locator('.plane-eye').uncheck();
  await expect.poll(looks).toEqual(all(null));
  // (nothing to point at: a click on the model selects none)
  await page.mouse.click(p.x, p.y);
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBeNull();
  await row.locator('.plane-eye').check();
  await expect.poll(looks).toEqual(all('idle'));
  // not in the other modes
  await page.locator('#app-mode-annotate').click();
  expect(await looks()).toEqual(all(null));
  await page.locator('#app-mode-measure').click();
  await expect.poll(looks).toEqual(all('idle'));
  await row.click();
  await page.keyboard.press('Delete');
  await expect(row).toHaveCount(0);
  expect(await looks()).toEqual(all(null));
  await page.keyboard.press('Control+z');
  await expect(rows(page)).toHaveText(['Scar · 18']);
  await expect.poll(async () => (await looks()).every((x) => x !== null)).toBe(true);
  expect(pageErrors).toEqual([]);
});

test('the reference: another plane, none, the automatic one again, and back by undo; a group is no source of a frame or of a symmetry reference', async ({ page, pageErrors }) => {
  await openCore(page);
  await addPlane(page, 'core-edge');
  await addPlane(page, { each: 'scar' });
  await addPlane(page, 'all-vertices');
  await settled(page);
  const [edge, , whole] = (await state(page)).planes.map((p) => p.id);
  const choice = page.locator('#plane-reference');
  await expect(choice.locator('option')).toHaveText(['Auto (P1)', 'None', 'P1 · Core edge', 'P3 · Whole model']);
  await expect(choice).toHaveValue('auto');
  expect(await against(page)).toEqual(['P1']);
  await choice.selectOption(whole);
  expect(await against(page)).toEqual(['P3']);
  await choice.selectOption('none');
  expect(await against(page)).toEqual(['']);
  // the first of the list is the way back
  await choice.selectOption('auto');
  expect(await against(page)).toEqual(['P1']);
  for (const v of ['none', whole]) {
    await page.keyboard.press('Control+z');
    await expect(choice).toHaveValue(v);
  }
  // the plane gone, and it is the edge's again
  await page.locator('#plane-list .plane-row', { hasText: 'P3' }).click();
  await page.keyboard.press('Delete');
  await expect(choice).toHaveValue('auto');
  expect(await against(page)).toEqual(['P1']);
  await page.keyboard.press('Control+z');
  await expect(choice).toHaveValue(whole);
  // in the project file
  const file = await page.evaluate(() => window.lithicanalyst.projectJson());
  expect(file.planeReference).toBe(whole);
  expect(file.annotations.planes.map((p) => [p.label, p.method, p.regionType ?? null])).toEqual([['P1', 'curves', null], ['P2', 'each_region', 'scar'], ['P3', 'all_vertices', null]]);
  expect(file.derived.planes!.map((p) => p.regions?.length ?? null)).toEqual([null, 18, null]);
  // without a group there is nothing to choose
  await page.locator('#plane-list .plane-row', { hasText: 'P2' }).click();
  await page.keyboard.press('Delete');
  await expect(page.locator('#plane-reference-box')).toBeHidden();
  await page.keyboard.press('Control+z');
  await expect(choice).toBeVisible();

  await page.locator('#symmetry-add').click();
  await expect(page.locator('#symmetry-add-menu .menu-item')).toHaveText(['P1', 'P3', 'C1', 'Specimen X', 'Specimen Y', 'Specimen Z']);
  await page.locator(`#symmetry-add-plane-${edge}`).click();
  await expect(page.locator('#symmetry-source option')).toHaveText(['P1', 'P3', 'C1', 'Specimen X', 'Specimen Y', 'Specimen Z']);
  await page.locator('#app-mode-present').click();
  await openSection(page, 'orientation');
  await page.locator('#frame-from-plane').click();
  await expect(page.locator('#frame-from-plane-menu .menu-item')).toHaveText(['P1', 'P3']);
  expect(pageErrors).toEqual([]);
});

for (const [lang, theme] of [['en', 'light'], ['zh', 'dark']] as const)
  test(`the card in ${lang}, ${theme}: nothing runs over`, async ({ page }) => {
    // the longest there is: a type of the user's own, and curves of a long name
    const own = 'a surface worked over by water and frost, seen under low light';
    await openCore(page, [0], (s) => addRegion(s, CORE.scars[0].seed, own, null));
    if ((await page.evaluate(() => window.lithicanalyst.theme())) !== theme) await page.locator('#btn-theme').click();
    if (lang === 'zh') {
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
    }
    expect(await planeChoicesShown(page)).toEqual(lang === 'zh' ? ['石核边缘', '整件', '片疤 · 17', `${own} · 1`, '选曲线…', '选区域…', '片疤方向', '片疤起点'] : ['Core edge', 'Whole model', 'Scar · 17', `${own} · 1`, 'Choose curves…', 'Choose regions…', 'Scar directions', 'Scar origins']);
    /** What runs over the card's sides, or is cut off without the ellipsis that says so. */
    const over = () =>
      page.locator('#sec-planes').evaluate((card) => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll<HTMLElement>('*')]
          .filter((e) => e.offsetParent && (e.getBoundingClientRect().right > box.right + 0.5 || e.getBoundingClientRect().left < box.left - 0.5 || (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0 && getComputedStyle(e).textOverflow !== 'ellipsis' && getComputedStyle(e).display !== 'inline')))
          .map((e) => e.id || e.className);
      });
    await page.locator('#plane-add').click();
    expect(await over()).toEqual([]);
    // the card is low in the sidebar: the whole menu is in view all the same
    for (const item of await page.locator('#plane-add-menu .menu-item').all()) await expect(item).toBeInViewport({ ratio: 1 });
    await page.locator('#plane-add-core-edge').click();
    for (const each of ['scar', own]) await addPlane(page, { each });
    await addPlane(page, 'curves');
    await addPlane(page, 'region');
    await expect(rows(page)).toHaveText(lang === 'zh' ? ['石核边缘', '片疤 · 17', `${own} · 1`, '曲线', '表面区域'] : ['Core edge', 'Scar · 17', `${own} · 1`, 'Curves', 'Surface region']);
    await settled(page);
    await expect(page.locator('#plane-reference-box')).toContainText(lang === 'zh' ? '夹角参照' : 'Angle reference');
    await expect(page.locator('#plane-reference option').first()).toHaveText(lang === 'zh' ? '自动（P1）' : 'Auto (P1)');
    for (const row of await page.locator('#plane-list .plane-row').all()) {
      await row.click();
      expect(await over()).toEqual([]);
    }
  });
