import type { Page } from '@playwright/test';
import { sphere } from '../tests/meshes';
import { boxInfo, boxMesh, toBinaryPly, toBinaryStl } from './fixtures/meshes';
import { expect, exportFile, fileMenu, loadMesh, mockFolder, openApp, openMockFolder, openSection, parseCsv, setUnit, settled, test, waitForMesh } from './helpers';

/** Models that are not as they should be: what can be used of them is, and the rest is said. */

const file = (name: string, buffer: Buffer) => ({ name, mimeType: 'application/octet-stream', buffer });
const toast = (page: Page, text: string) => page.locator('.toast').filter({ hasText: text });
const text = (page: Page, id: string) => page.locator(`#${id}`);
const COARSE = 'The coordinates are too large to be precise. Move the model near the origin in the scanning software and export it again.';

/** A ball of 5 cm in metres, its triangles' sides 2 mm, its middle this far from the origin along the axes. */
const ballAt = (...at: [number, number, number]) => {
  const m = sphere(0.05, 5);
  return { positions: m.positions.map((v, i) => v + at[i % 3]), index: m.index };
};

test('coordinates too large to be precise: said when the model is opened; one with no triangle left is refused for that', async ({ page }) => {
  await openApp(page, 'core');
  await loadMesh(page, file('near.ply', toBinaryPly(ballAt(1, 2, 3))));
  await settled(page);
  await expect(toast(page, COARSE)).toHaveCount(0);
  await loadMesh(page, file('away.ply', toBinaryPly(ballAt(500, 4000, 30))));
  await expect(toast(page, COARSE)).toHaveClass(/toast-warn/);
  // further still: every corner of a triangle in the same place
  const chooser = page.waitForEvent('filechooser');
  await fileMenu(page, '#btn-open');
  await (await chooser).setFiles(file('gone.stl', toBinaryStl(ballAt(5e7, 4e7, 3e7))));
  await expect(page.locator('.toast-error').filter({ hasText: COARSE })).toBeVisible();
  await waitForMesh(page, 'away.ply');
});

test('a folder’s model with coordinates too large says so too', async ({ page }) => {
  await mockFolder(page, 'site', { 'far.ply': toBinaryPly(ballAt(500, 4000, 30)) });
  await openApp(page, 'core');
  await openMockFolder(page);
  await waitForMesh(page, 'far.ply');
  await expect(toast(page, COARSE)).toHaveClass(/toast-warn/);
});

test('a vertex with an invalid coordinate: the panels say so where the area and the volume are empty', async ({ page, pageErrors }) => {
  const m = boxMesh();
  m.positions[3 * 100 + 1] = NaN;
  for (const type of ['core', 'flake'] as const) {
    await openApp(page, type);
    await loadMesh(page, file('box.ply', toBinaryPly(m)));
    await settled(page);
    await page.locator('#app-mode-measure').click();
    const id = type === 'core' ? 'auto' : 'flake';
    if (type === 'core') await openSection(page, 'measure-auto');
    for (const what of ['area', 'volume']) await expect(text(page, `${id}-${what}`)).toContainText('Invalid vertex coordinates');
  }
  expect(pageErrors).toEqual([]);
});

test('faces of many corners, and a binary STL with bytes after its triangles: read whole', async ({ page }) => {
  await openApp(page, 'core');
  // the box: six corners above and below, four at each of its sides
  const { bboxMin: a, bboxMax: b } = boxInfo();
  const mid = (a[0] + b[0]) / 2;
  const verts = [a[2], b[2]].flatMap((z) => [[a[0], a[1], z], [mid, a[1], z], [b[0], a[1], z], [b[0], b[1], z], [mid, b[1], z], [a[0], b[1], z]]);
  const faces = [[5, 4, 3, 2, 1, 0], [6, 7, 8, 9, 10, 11], ...Array.from({ length: 6 }, (_, i) => [i, (i + 1) % 6, 6 + ((i + 1) % 6), 6 + i])];
  const ply = ['ply', 'format ascii 1.0', `element vertex ${verts.length}`, 'property float x', 'property float y', 'property float z', `element face ${faces.length}`, 'property list uchar int vertex_indices', 'end_header', ...verts.map((v) => v.join(' ')), ...faces.map((f) => [f.length, ...f].join(' '))];
  const tailed = Buffer.concat([toBinaryStl(boxMesh()), Buffer.from([1, 2, 3])]);
  tailed.write('solid of a scanner', 0, 'ascii');
  for (const f of [file('hexagons.ply', Buffer.from(`${ply.join('\n')}\n`)), file('tail.stl', tailed)]) {
    await loadMesh(page, f);
    await settled(page);
    await page.locator('#app-mode-measure').click();
    await openSection(page, 'measure-auto');
    await expect(text(page, 'auto-area')).toHaveText('2800.00');
    await expect(text(page, 'auto-volume')).toHaveText('8000.00');
  }
});

test('a model in metres: as many digits of it on the screen and in the tables as of one in millimetres', async ({ page }) => {
  // (at the origin: it is as precise there as in millimetres)
  const m = boxMesh(), { bboxMin: a, bboxMax: b } = boxInfo();
  await openApp(page, 'core');
  await loadMesh(page, file('box.ply', toBinaryPly({ positions: m.positions.map((v, i) => (v - (a[i % 3] + b[i % 3]) / 2) / 1000), index: m.index })));
  await setUnit(page, 'm');
  await settled(page);
  await page.locator('#app-mode-measure').click();
  await openSection(page, 'measure-auto');
  await expect(text(page, 'auto-area')).toHaveText('0.00280000');
  await expect(text(page, 'auto-volume')).toHaveText('0.00000800000');
  const [row] = parseCsv((await exportFile(page, 'measurements')).text);
  expect([row.surface_area, row.volume, row.size_s].map(Number)).toEqual([0.0028, 0.000008, 0.02]);
});
