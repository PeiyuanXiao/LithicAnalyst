import type { Page } from '@playwright/test';
import { boxPly, boxPoint, T4, t1Ply, t4Ply, type Vec3 } from './fixtures/meshes';
import { annotate } from './flakeSetup';
import { closeDraftToward, counts, curveClick, displayPanel, dragArrow, expect, loadMesh, mockFolder, nextFrames, openApp, openMockFolder, openSection, specimenPanel, state, test, toScreen, viewFromTop } from './helpers';

/** Stage 34e: what the interface says about why something is not computed, and the small behaviours that came with it. */

const selection = (page: Page) => page.evaluate(() => window.lithicanalyst.selection());

async function setType(page: Page, type: 'core' | 'flake'): Promise<void> {
  await specimenPanel(page);
  await page.locator('#specimen-type').selectOption(type);
  await page.keyboard.press('Escape');
}

test('the axis start dragged off the platform without selecting the axis first: selected, the distance by the cursor, and the empty measures say how far', async ({ page, pageErrors }) => {
  await openApp(page);
  await loadMesh(page, t1Ply());
  await setType(page, 'flake');
  await annotate(page);
  if (await page.locator('#profile-panel').isVisible()) await page.locator('#profile-close').click();
  await page.evaluate(() => window.lithicanalyst.view([0, 0, -1], [0, 1, 0]));
  await nextFrames(page);
  await page.keyboard.press('v');
  await page.keyboard.press('Escape');
  await expect.poll(() => selection(page)).toBeNull();
  const axis = (await state(page)).flake.axis!;
  const p = await toScreen(page, axis.start);
  const to = await toScreen(page, [0, 8, 0]);
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  // beside the cursor while dragged: how far from the platform region, in the warning colour (past the tolerance)
  const live = page.locator('.tip.tip-warn');
  await expect(live).toBeVisible();
  await expect(live).toContainText('from the platform region; tolerance');
  await page.mouse.up();
  await expect(live).toBeHidden();
  expect(await selection(page)).toBe(axis.id);
  await expect.poll(async () => (await page.evaluate(() => window.lithicanalyst.flake()))?.reasons?.platform_depth_chord ?? null).toBe('pop_off_platform');
  // the empty measure says how far P is and how far it may be
  await page.locator('#app-mode-measure').click();
  await page.locator('#flake-platform_depth_chord').hover();
  await expect(page.locator('.tip')).toContainText(/^P is .+ from the platform region; tolerance .+/);
  expect(pageErrors).toEqual([]);
});

test('the retouch mode without retouch regions: one line, and its panels open only when asked for', async ({ page, pageErrors }) => {
  await openApp(page);
  await loadMesh(page, t1Ply());
  await setType(page, 'flake');
  await page.locator('#app-mode-retouch').click();
  await expect(page.locator('#retouch-empty')).toBeVisible();
  await expect(page.locator('#retouch-empty')).toHaveText('—No retouch regions marked; the indices are 0, as for an unretouched flake');
  await expect(page.locator('#retouch-scores')).toBeHidden();
  await expect(page.locator('#retouch-section-panel')).toBeHidden();
  await expect(page.locator('#retouch-plan-panel')).toBeHidden();
  // the display panel says they are off; turned on, one opens
  await displayPanel(page);
  await expect(page.locator('#retouch-section-show')).not.toBeChecked();
  await page.locator('#retouch-plan-show').check();
  await expect(page.locator('#retouch-plan-panel')).toBeVisible();
  await expect(page.locator('#retouch-section-panel')).toBeHidden();
  expect(pageErrors).toEqual([]);
});

test('greyed options say why: the shadings that need what is not there, the termination of a scar without one', async ({ page, pageErrors }) => {
  await openApp(page);
  await loadMesh(page, t1Ply());
  await setType(page, 'flake');
  await displayPanel(page);
  for (const [id, text] of [
    ['#shading-height', 'Height: needs the technological axis and the ventral face, or a fitted plane'],
    ['#shading-symmetry', 'Symmetry: needs a symmetry reference'],
    ['#shading-scan', 'Scan colour: the model file has no colours'],
  ]) {
    await expect(page.locator(id)).toBeDisabled();
    await page.locator(id).hover();
    await expect(page.locator('.tip')).toHaveText(text);
    await page.mouse.move(0, 0);
  }
  // a choice that can be made says nothing
  await page.locator('#shading-curvature').hover();
  await page.waitForTimeout(450);
  await expect(page.locator('.tip')).toHaveCount(0);
  await page.keyboard.press('Escape');

  // a scar whose termination is missing: the termination's options other than NA greyed, and why
  await viewFromTop(page);
  await page.keyboard.press('a');
  await dragArrow(page, [-5, 30, 0], [5, 32, 0]);
  await openSection(page, 'arrows');
  await page.locator('#field-completeness-both_missing').click();
  await expect(page.locator('#field-termination-feather')).toBeDisabled();
  await expect(page.locator('#field-termination-na')).toBeEnabled();
  await page.locator('#field-termination-feather').hover();
  await expect(page.locator('.tip')).toHaveText('Termination is NA when Completeness is “Both ends missing”');
  expect(pageErrors).toEqual([]);
});

test('a region takes the arrow that starts on its border and points into it; a scar made by a region is tagged, listed after the candidates, and goes when the region takes another', async ({ page, pageErrors }) => {
  await openApp(page);
  await loadMesh(page, boxPly());
  await viewFromTop(page);
  // a closed rectangle on the top face
  await page.keyboard.press('p');
  for (const p of [boxPoint(-10, -5, 5), boxPoint(10, -5, 5), boxPoint(10, 5, 5), boxPoint(-10, 5, 5)]) await curveClick(page, await toScreen(page, p), { shift: true });
  const first = await toScreen(page, boxPoint(-10, -5, 5));
  await page.mouse.move(first.x, first.y, { steps: 3 });
  await page.keyboard.down('Shift');
  await page.mouse.click(first.x, first.y);
  await page.keyboard.up('Shift');
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.regionCount())).toBe(2);
  // an arrow from the rectangle's left side (on the curve) into it
  await page.keyboard.press('a');
  await dragArrow(page, boxPoint(-10, 0, 5), boxPoint(19, 0, 5));
  const arrow = (await state(page)).scars[0].id;
  // inside: the arrow's scar, no new one
  await page.keyboard.press('r');
  const inside = await toScreen(page, boxPoint(3, -2.5, 5));
  await page.mouse.click(inside.x, inside.y);
  await expect.poll(async () => (await state(page)).regions.length).toBe(1);
  expect((await state(page)).regions[0].scarId).toBe(arrow);
  expect((await counts(page)).arrows).toBe(1);
  // outside: no arrow starts there, a scar without a direction
  const outside = await toScreen(page, boxPoint(15, 7, 5));
  await page.mouse.click(outside.x, outside.y);
  await expect.poll(async () => (await state(page)).regions.length).toBe(2);
  const st = await state(page);
  const made = st.regions[1].scarId!;
  expect(st.scars.find((s) => s.id === made)?.vector).toBeNull();
  await openSection(page, 'arrows');
  const tag = page.locator(`#scar-list li[data-id="${made}"] .tag-no-direction`);
  await expect(tag).toHaveText('No direction');
  await expect(page.locator(`#scar-list li[data-id="${arrow}"] .tag-no-direction`)).toHaveCount(0);
  // scrolled to first: the scroll, which comes a frame later, takes a tooltip away
  await tag.scrollIntoViewIfNeeded();
  await nextFrames(page);
  await tag.hover();
  await expect(page.locator('.tip')).toHaveText('Created by a region');
  // the inside region's scars: the one starting in it first, a line, then the others
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), st.regions[0].id);
  await openSection(page, 'regions');
  expect(await page.locator('#region-scar').evaluate((s) => [...s.children].map((c) => (c.tagName === 'HR' ? '—' : (c as HTMLOptionElement).value)))).toEqual([arrow, '—', made]);
  // the outside region goes to the arrow's scar: the one it made goes in the same step
  await page.evaluate((id) => window.lithicanalyst.selectForTest(id), st.regions[1].id);
  await page.locator('#region-scar').selectOption(arrow);
  await expect.poll(async () => (await state(page)).scars.map((s) => s.id)).toEqual([arrow]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await state(page)).scars.map((s) => s.id).sort()).toEqual([arrow, made].sort());
  expect((await state(page)).regions[1].scarId).toBe(made);
  expect(pageErrors).toEqual([]);
});

test('a core: its whole face, cut out by the edge alone, is a flaking surface without a scar; the upper types set apart in the list', async ({ page, pageErrors }) => {
  await openApp(page);
  await loadMesh(page, t4Ply());
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
  await page.evaluate(() => window.lithicanalyst.snap.prepare('ridge'));
  await page.keyboard.press('p');
  const rim = (deg: number): Vec3 => [0.97 * T4.radius * Math.cos((deg * Math.PI) / 180), 0.97 * T4.radius * Math.sin((deg * Math.PI) / 180), 0.03 * T4.upper];
  for (const d of [0, 90, 180, 270]) await curveClick(page, await toScreen(page, rim(d)));
  await closeDraftToward(page, [0, 0, T4.upper]);
  await expect.poll(async () => (await state(page)).curves[0]?.closed ?? false).toBe(true);
  await page.keyboard.press('v');
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('core_edge');
  await page.keyboard.press('r');
  const top = await toScreen(page, [5, 5, T4.upper * (1 - Math.hypot(5, 5) / T4.radius)]);
  await page.mouse.click(top.x, top.y);
  await expect.poll(async () => (await state(page)).regions.length).toBe(1);
  expect((await state(page)).regions[0]).toMatchObject({ type: 'flaking_surface', scarId: null });
  expect((await counts(page)).arrows).toBe(0);
  // a number key still makes it the platform
  await page.keyboard.press('6');
  await expect.poll(async () => (await state(page)).regions[0].type).toBe('platform');
  // the list: a thin line before and after the upper types; the keys as they were
  await openSection(page, 'regions');
  const list = await page.locator('#region-inspector .opt-list').first().evaluate((l) => [...l.children].map((c) => (c.classList.contains('opt-sep') ? '|' : (c.textContent ?? ''))));
  expect(list).toEqual(['1Scar', '2Cortex', '3Joint surface', '4Damage', '|', '5Flaking surface', '6Platform', '|', '7Retouch', '8Custom']);
  expect(pageErrors).toEqual([]);
});

test('the folder: what new models become, a row of its own above the list', async ({ page, pageErrors }) => {
  await mockFolder(page, 'cores', { 'a.ply': boxPly().buffer, 'b.ply': boxPly().buffer });
  await openApp(page);
  await openMockFolder(page);
  await expect(page.locator('#workspace-new-type-core')).toHaveAttribute('aria-checked', 'true');
  await page.locator('#workspace-new-type-flake').click();
  await expect(page.locator('#workspace-new-type-flake')).toHaveAttribute('aria-checked', 'true');
  expect(await page.evaluate(() => localStorage.getItem('lithicanalyst:pref:specimenType'))).toBe('"flake"');
  // the specimen panel sets the same choice
  await specimenPanel(page);
  await page.locator('#specimen-type').selectOption('generic');
  await page.keyboard.press('Escape');
  await expect(page.locator('#workspace-new-type-generic')).toHaveAttribute('aria-checked', 'true');
  // apart from the list's type filter
  await expect(page.locator('#workspace-type')).toBeVisible();
  expect(await page.locator('#sec-workspace .workspace-new-type').evaluate((e, f) => e.compareDocumentPosition(document.querySelector(f)!) & Node.DOCUMENT_POSITION_FOLLOWING, '#workspace-type')).toBeTruthy();
  expect(pageErrors).toEqual([]);
});
