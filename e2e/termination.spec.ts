import type { Page } from '@playwright/test';
import { addRegion } from '../src/core/actions';
import { toBinaryPly, boxOfHeight, boxPoint } from './fixtures/meshes';
import { exportHere, expect, folderText, mockFolder, openApp, openMockFolder, openSection, parseCsv, settled, state, test, waitForMesh } from './helpers';
import { annotated, projectOn, projectPath } from './projectFiles';
import { setType } from './retouchSetup';

/** The terminations a file of before 34w left empty: counted in the card of the arrows, and filled in at once. */

const terminations = async (page: Page) => (await state(page)).scars.map((s) => s.attributes.termination);
const row = (page: Page) => page.locator('#scar-fill-row');
const EMPTY = [null, null, 'hinge', null, 'na', 'feather', null];
const FILLED = ['feather', 'feather', 'hinge', 'na', 'na', 'feather', null];

test('an older file: how many are empty, filled in with one press and one undo', async ({ page, pageErrors }) => {
  const box = toBinaryPly(boxOfHeight(10));
  const project = projectOn('box.ply', box, (s) => {
    annotated(6)(s);
    // a scar with a region and no arrow
    addRegion(s, boxPoint(15, 8, 5), 'scar', null);
    const at = s.state.scars.map((x) => x.attributes);
    at[0].termination = null;
    delete at[1].termination;
    at[2].termination = 'hinge';
    Object.assign(at[3], { completeness: 'point_truncated', termination: null });
    Object.assign(at[4], { completeness: 'both_missing', termination: 'na' });
    at[6].termination = null;
  });
  await mockFolder(page, 'cores', { 'box.ply': box, ...project });
  await openApp(page, 'core');
  await openMockFolder(page);
  await waitForMesh(page, 'box.ply');
  await expect.poll(() => terminations(page)).toEqual(EMPTY);
  await settled(page);
  await openSection(page, 'arrows');
  await expect(row(page)).toBeVisible();
  await expect(page.locator('#scar-fill-count')).toHaveText('Termination empty: 2');
  await expect(page.locator('#scar-fill')).toHaveText('Set to feather');
  // in the export as it is: empty is not a feather
  const csv = async () => parseCsv(Object.entries(await exportHere(page, 'scar-vectors')).find(([name]) => name.endsWith('scar_vectors.csv'))![1]).map((r) => r.termination);
  expect(await csv()).toEqual(['', '', 'hinge', '', 'na', 'feather']);

  // the annotations hidden: they come back with it
  await page.keyboard.press('Shift+H');
  expect(await page.evaluate(() => window.lithicanalyst.annotationsHidden())).toBe(true);
  await page.locator('#scar-fill').click();
  expect(await page.evaluate(() => window.lithicanalyst.annotationsHidden())).toBe(false);
  expect(await terminations(page)).toEqual(FILLED);
  await expect(row(page)).toBeHidden();
  await settled(page);
  expect(JSON.parse((await folderText(page, projectPath('box.ply')))!).annotations.scars.map((s: { attributes: { termination: unknown } }) => s.attributes.termination)).toEqual(FILLED);
  expect(await csv()).toEqual(FILLED.slice(0, 6));

  await page.keyboard.press('Control+z');
  expect(await terminations(page)).toEqual(EMPTY);
  await expect(page.locator('#scar-fill-count')).toHaveText('Termination empty: 2');
  await expect(page.locator('#btn-undo')).toBeDisabled();
  // one of them given by hand
  await page.locator('#scar-list li').nth(0).click();
  await page.keyboard.press('Shift+2');
  await expect(page.locator('#scar-fill-count')).toHaveText('Termination empty: 1');
  // a generic specimen's arrows have none
  await setType(page, 'generic');
  await expect(row(page)).toBeHidden();
  expect(pageErrors).toEqual([]);
});
