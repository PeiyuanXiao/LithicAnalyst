import { createHash } from 'node:crypto';
import type { Page } from '@playwright/test';
import { boxPly, boxPoint, fineBoxPly, T4, twoAnglePly, type Vec3 } from './fixtures/meshes';
import { addDistances, displayPanel, expect, exportFile, fileMenu, loadMesh, openApp, openSection, parseCsv, specimenPanel, state, test, viewFromTop } from './helpers';

const offered = async (page: Page): Promise<string[]> => {
  await page.locator('#btn-export').click();
  const keys = await page.locator('.export-list input[data-key]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key!));
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  return keys;
};

/** A closed curve round the sides of the box, the only thing the checks below need, given in a project file. */
function ringProject(ply: ReturnType<typeof boxPly>, type: 'core' | 'flake' | 'generic', old: boolean, ring?: Vec3[]) {
  const corners: Vec3[] = ring ?? [boxPoint(-20, -10, 2.5), boxPoint(20, -10, 2.5), boxPoint(20, 10, 2.5), boxPoint(-20, 10, 2.5)];
  return {
    format: 'lithicanalyst-project',
    formatVersion: 2,
    specimen: { id: 'box', annotator: '', unit: 'mm', notes: '', frame: null, type },
    mesh: { fileName: ply.name, sha256: createHash('sha256').update(ply.buffer).digest('hex') },
    annotations: { scars: [], curves: [{ id: 'ring', label: 'C1', anchors: corners, points: corners, anchorIndex: corners.map((_, i) => i), closed: true, attributes: { type: type === 'core' ? 'core_edge' : 'edge', note: '' }, ...(old ? { edgeAngle: true } : {}) }] },
    ...(old
      ? {
          workingEdges: [{ id: 'we1', label: 'E1', name: 'kept', curveId: 'ring', start: corners[0], end: corners[2], createdAt: '2026-11-01T00:00:00.000Z', modifiedAt: '2026-11-01T00:00:00.000Z' }],
          nextWorkingEdgeNumber: 2,
          split: { source: 'curve', id: 'ring', upHint: [0, 0, 1], swap: false },
          sampling: { edge: { values: [10] } },
          sharpEdge: { method: 'three_points', distance_pct: 10, threshold: 40 },
        }
      : {}),
  };
}

async function openRing(page: Page, type: 'core' | 'flake' | 'generic', old = false, ply = boxPly(), ring?: Vec3[]): Promise<void> {
  await openApp(page, type);
  await loadMesh(page, ply);
  const chooser = page.waitForEvent('filechooser');
  await fileMenu(page, '#btn-open-project');
  await (await chooser).setFiles({ name: 'ring.lithicanalyst.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(ringProject(ply, type, old, ring))) });
  await expect.poll(async () => (await state(page)).curves.length).toBe(1);
  expect((await state(page)).specimen.type).toBe(type);
  await viewFromTop(page);
}

const setType = async (page: Page, type: 'core' | 'flake' | 'generic'): Promise<void> => {
  await specimenPanel(page);
  await page.locator('#specimen-type').selectOption(type);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await state(page)).specimen.type).toBe(type);
};

const helpText = async (page: Page): Promise<string> => {
  await page.locator('#btn-help').click();
  const text = (await page.getByRole('dialog').textContent()) ?? '';
  await page.keyboard.press('Escape');
  return text;
};

const symmetryA = (page: Page) => page.evaluate(() => window.lithicanalyst.symmetry().values[0]?.volumeA ?? null);

test('a core: its edge angles, and no working edges or sharp edge anywhere; its symmetry references', async ({ page }) => {
  await openRing(page, 'core', false, fineBoxPly());
  await expect(page.locator('#mode-working-edge')).toBeHidden();
  await page.keyboard.press('w');
  await expect(page.locator('#mode-select')).toHaveAttribute('aria-checked', 'true');
  expect(await helpText(page)).not.toContain('Working edge');
  await openSection(page, 'curves');
  await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
  await expect(page.locator('#curve-field-type-core_edge')).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('#sec-working-edges')).toBeHidden();

  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect(page.locator('#sharp-box')).toBeHidden();
  await expect(page.locator('#edge-color-sharp')).toBeHidden();
  // the curve runs along the flat sides: a surface average has no second side there, and says so
  await openSection(page, 'edge-angle');
  await expect(page.locator('#edge-measure-ring')).toBeChecked();
  // (within 2 mm, less than three edges of this mesh, that may be the mesh's fault; within 2.4 mm it is not)
  await addDistances(page, 'edge', [10, 12]);
  await page.locator('#edge-method-surface_average').click();
  await page.locator('#edge-mean-surface_average-12').hover();
  await expect(page.locator('.tip')).toContainText('One side has no triangles within this distance');
  await page.locator('#edge-mean-surface_average-10').hover();
  await expect(page.locator('.tip')).toContainText('Mesh too coarse: mean edge length 0.69 mm');
  await expect(page.locator('#sec-symmetry')).toBeVisible();
  await page.locator('#symmetry-add').click();
  await page.locator('#symmetry-add-curve-ring').click();
  await expect.poll(() => symmetryA(page)).not.toBeNull();
  await expect(page.locator('#symmetry-volume-a')).toBeVisible();
  const keys = await offered(page);
  for (const key of ['retouch-angles', 'edge-sharp', 'flakes']) expect(keys).not.toContain(key);
  expect(keys).not.toContain('working-edges');
  for (const key of ['edge-angles', 'edge-angle-means', 'measurements', 'manual', 'planes', 'symmetry', 'frames']) expect(keys).toContain(key);
  expect(await page.evaluate(() => window.lithicanalyst.edgeAngles('ring')?.stations.length ?? 0)).toBeGreaterThan(50);
  // no working edge: the whole of the curve, for its means in the summary
  expect(await page.evaluate(() => window.lithicanalyst.workingEdges().rows.map((r) => r.label))).toEqual(['']);
});

test('a flake: symmetry too; its edge angles and working edges stay', async ({ page }) => {
  await openRing(page, 'flake');
  await expect(page.locator('#mode-working-edge')).toBeVisible();
  expect(await helpText(page)).toContain('Working edge');
  await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
  await page.locator('#app-mode-measure').click();
  await expect(page.locator('#sec-symmetry')).toBeVisible();
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await openSection(page, 'edge-angle');
  await expect(page.locator('#edge-measure-ring')).toBeChecked();
  // the upper and lower volumes are in symmetry.csv now
  const row = await page.evaluate(() => window.lithicanalyst.exportMeasurementsCsvText());
  const [head] = row.trim().split('\n').map((l) => l.split(','));
  for (const c of ['volume_upper', 'volume_lower', 'volume_ratio']) expect(head).not.toContain(c);
  const keys = await offered(page);
  for (const key of ['edge-angles', 'edge-angle-means', 'edge-sharp', 'working-edges', 'flakes', 'flake-angles', 'measurements']) expect(keys).toContain(key);
});

test('a generic specimen: edge angles of the curves ticked, no working edges; sections, fitted planes and symmetry', async ({ page }) => {
  await openRing(page, 'generic');
  await expect(page.locator('#mode-working-edge')).toBeHidden();
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'edge-angle');
  await expect(page.locator('#edge-measure-ring')).not.toBeChecked();
  await expect(page.locator('#edge-results')).toBeHidden();
  await page.locator('#edge-measure-ring').check();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeAngles('ring')?.stations.length ?? 0)).toBeGreaterThan(50);
  await expect(page.locator('#sharp-box')).toBeHidden();
  const keys = await offered(page);
  for (const key of ['edge-angles', 'edge-angle-means']) expect(keys).toContain(key);
  for (const key of ['retouch-angles', 'edge-sharp', 'flakes', 'flake-angles', 'working-edges']) expect(keys).not.toContain(key);
  await expect(page.locator('#sec-planes')).toBeVisible();
  await page.locator('#plane-add').click();
  await expect.poll(async () => (await state(page)).planes.length).toBe(1);
  await expect(page.locator('#sec-symmetry')).toBeVisible();
  await page.locator('#app-mode-present').click();
  await expect(page.locator('#present-tool-section')).toBeVisible();
  await expect(page.locator('#sec-sections')).toBeVisible();
});

test('a file with what its type no longer has: kept when written again, shown on a flake', async ({ page }) => {
  await openRing(page, 'core', true);
  const kept = async () => {
    const f = await page.evaluate(() => window.lithicanalyst.projectJson());
    return { edge: f.annotations.curves[0].edgeAngle, working: f.workingEdges.map((e) => [e.id, e.label, e.name]), next: f.nextWorkingEdgeNumber, symmetry: f.symmetry.map((s) => ({ label: s.label, source: s.source, upHint: s.upHint, swap: s.swap })), sharp: f.sharpEdge };
  };
  // (the old split: S1 on its curve)
  const want = { edge: true, working: [['we1', 'E1', 'kept']], next: 2, symmetry: [{ label: 'S1', source: { kind: 'curve', curveId: 'ring' }, upHint: [0, 0, 1], swap: false }], sharp: { method: 'three_points', distance_pct: 10, threshold: 40 } };
  expect(await kept()).toEqual(want);
  await expect(page.locator('#sec-working-edges')).toBeHidden();
  await page.locator('#app-mode-measure').click();
  await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
  await openSection(page, 'edge-angle');
  // its edge angles; the rule and the working edge of the file stay unseen
  await expect(page.locator('#edge-mean-table')).toBeVisible();
  await expect(page.locator('#sharp-box')).toBeHidden();
  await expect(page.locator('#sharp-summary')).toBeHidden();
  await expect(page.locator('#edge-chart-threshold')).toHaveCount(0);
  await expect(page.locator('#edge-view-box')).toBeHidden();
  expect((await page.evaluate(() => window.lithicanalyst.drawn())).workingEdges).toEqual([]);
  await expect(page.locator('#sec-symmetry')).toBeVisible();
  await expect.poll(() => symmetryA(page)).not.toBeNull();

  // as a generic specimen: its symmetry as it was
  await setType(page, 'generic');
  await expect(page.locator('#sec-symmetry')).toBeVisible();
  await expect.poll(() => symmetryA(page)).not.toBeNull();
  expect(await kept()).toEqual(want);

  // as a flake: its edge angles as they were; a core's edge has no working edges, and as a flake's edge its own is back
  await setType(page, 'flake');
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeAngles('ring')?.stations.length ?? 0)).toBeGreaterThan(50);
  const labels = () => page.evaluate(() => window.lithicanalyst.workingEdges().rows.map((r) => r.label));
  expect(await labels()).toEqual([]);
  await page.locator('#app-mode-annotate').click();
  await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
  await page.keyboard.press('2');
  await expect.poll(async () => (await state(page)).curves[0].attributes.type).toBe('edge');
  await expect.poll(labels).toEqual(['E1']);
  await expect(page.locator('#sec-working-edges')).toBeVisible();
  await expect(page.locator('#working-edge-list li')).toContainText('kept');
  expect(await kept()).toEqual(want);

  // and back
  await setType(page, 'core');
  await page.locator('#app-mode-measure').click();
  await expect.poll(() => symmetryA(page)).not.toBeNull();
  await expect(page.locator('#sec-edge-angle')).toBeVisible();
  await expect(page.locator('#sharp-box')).toBeHidden();
  expect(await kept()).toEqual(want);
});

test('a core\'s edge angles go by their own name in either language, never EPA; three methods, and their file', async ({ page, pageErrors }) => {
  // the edge of the bicone, about 24° on one half and 65° on the other
  const rim = Array.from({ length: 240 }, (_, i): Vec3 => [T4.radius * Math.cos((2 * Math.PI * i) / 240), T4.radius * Math.sin((2 * Math.PI * i) / 240), 0]);
  await openRing(page, 'core', false, twoAnglePly(), rim);
  await addDistances(page, 'edge', [10, 20, 40]);
  await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
  const texts = async () => [await page.locator('body').evaluate((b) => (b as HTMLElement).innerText), await helpText(page)].join('\n');
  for (const [lang, title, box, file] of [['en', 'Edge angles', 'Measure edge angles', 'Edge angles CSV'], ['zh', '边缘角度', '测边缘角度', '边缘角度 CSV']] as const) {
    if (lang === 'zh') {
      await page.evaluate(() => window.lithicanalyst.selectForTest(null));
      await page.locator('#btn-lang').click();
      await page.locator('#lang-zh').click();
      await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
      await page.evaluate(() => window.lithicanalyst.selectForTest('ring'));
    }
    await page.locator('#app-mode-annotate').click();
    await openSection(page, 'curves');
    expect(await texts()).not.toMatch(/EPA|刃角/);
    await page.locator('#app-mode-measure').click();
    await openSection(page, 'edge-angle');
    await expect(page.locator('#edge-measure-ring')).toHaveAttribute('aria-label', `${box} C1`);
    await expect(page.locator('#sec-edge-angle .panel-title')).toHaveText(title);
    await expect(page.locator('#edge-mean-table')).toBeVisible();
    await expect(page.locator('#edge-chart')).toHaveAttribute('aria-label', title);
    for (const m of ['two_lines', 'surface_average', 'three_points']) {
      await page.locator(`#edge-method-${m}`).click();
      for (const d of [10, 20, 40]) await expect.poll(async () => Number(await page.locator(`#edge-mean-${m}-${d}`).textContent())).toBeGreaterThan(35);
      await expect.poll(() => page.evaluate(() => window.lithicanalyst.edgeColors()?.key ?? '')).toContain(`|${m}|`);
    }
    expect(await texts()).not.toMatch(/EPA|刃角/);
    await page.locator('#btn-export').click();
    await expect(page.locator('label[for="export-file-edge-angles"]')).toContainText(file);
    await expect(page.locator('.modal')).not.toContainText(/EPA|刃角/);
    await page.keyboard.press('Escape');
    await expect(page.locator('.modal')).toHaveCount(0);
    await page.locator('#sec-edge-angle').screenshot({ path: `test-results/34g/core-${lang}.png` });
  }
  // the means' file
  await page.locator('#btn-export').click();
  await expect(page.locator('label[for="export-file-edge-angle-means"]')).toContainText('边缘角度均值 CSV');
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  // the file: every method and distance, no working edge
  const rows = parseCsv((await exportFile(page, 'edge-angles')).text);
  expect(new Set(rows.map((r) => `${r.method} ${r.distance_pct}`)).size).toBe(9);
  expect(new Set(rows.map((r) => `${r.curve_type}|${r.working_edge}`))).toEqual(new Set(['core_edge|']));
  expect(pageErrors).toEqual([]);
});

test('a tool of a type that goes with it: the tool and what is selected let go', async ({ page }) => {
  await openRing(page, 'flake', true);
  await page.keyboard.press('w');
  await expect(page.locator('#mode-working-edge')).toHaveAttribute('aria-checked', 'true');
  await setType(page, 'core');
  await expect(page.locator('#mode-select')).toHaveAttribute('aria-checked', 'true');
  await setType(page, 'flake');
  await page.evaluate(() => window.lithicanalyst.selectForTest('we1'));
  await setType(page, 'generic');
  expect(await page.evaluate(() => window.lithicanalyst.selection())).toBeNull();
  await displayPanel(page);
  await page.keyboard.press('Escape');
});
