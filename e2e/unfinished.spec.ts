import type { Browser, Page } from '@playwright/test';
import { addPlane, addRegion, addSamplingValue, addSymmetry, setPlaneRegion, setSpecimenType } from '../src/core/actions';
import { parseProjectFile, serializeProject, type ProjectFile } from '../src/core/schema';
import { ProjectStore } from '../src/core/store';
import { arrowOf, drawRidges, filling } from '../tests/drawing';
import { discoid } from '../tests/meshes';
import { t8Ply, toBinaryPly } from './fixtures/meshes';
import { expect, folderPaths, folderText, holdRead, letGo, mockFolder, openApp, openMockFolder, parseCsv, readsHeld, settled, test } from './helpers';
import { inFolder, projectOn } from './projectFiles';
import { t8Project } from './t8Setup';

/**
 * A model left before its results were computed: its project file says so (`derived.unfinished`), and the folder's summary measures it
 * again. What it exports is compared, file by file, with the same edit left alone until everything was computed.
 *
 * Reading the next model waits for the view to be drawn a few times. Where that is slow (on GitHub, without a graphics card) the results are out
 * before it is read, and the file has been written again with all of them. So a file has to say that it is unfinished or to have every
 * result; and where the edit waits for the first results anyway, the next model is read before it too, and is there at once.
 */

const PROJECT = (name: string) => `LithicAnalyst/projects/${name}.lithicanalyst.json`;
const SLOW = 8;

/** T8 retouched, with everything a project file stores results of: a plane fitted to the ventral face, a symmetry reference on it and one on the axis, distances for the angles, points for morphometrics. */
function flake(name: string): string {
  const s = new ProjectStore(parseProjectFile(JSON.parse(t8Project('A', { retouch: 14, name }).text)));
  const plane = addPlane(s, { method: 'region' }, [0, 0, 1]);
  setPlaneRegion(s, plane.id, s.state.regions.find((r) => r.type === 'ventral')!.id, true);
  addSymmetry(s, { kind: 'plane', planeId: plane.id }, [0, 0, 1]);
  addSymmetry(s, { kind: 'frame', frame: 'technological', axis: 'x' }, [0, 0, 1]);
  for (const pct of [5, 10]) addSamplingValue(s, 'edge', pct);
  addSamplingValue(s, 'bulb', 5);
  return JSON.stringify(serializeProject(s.state, 'test'));
}

const CORE = discoid(35, 25, 1.2, 1, 40);

/** A discoid core, its scars filled and a plane fitted to each, their angles against the edge's; its two faces, for the arrows to start on. */
const core = (): Record<string, Buffer> =>
  inFolder('a.ply', CORE, (s) => {
    drawRidges(s, CORE);
    for (const k of CORE.scars) arrowOf(s, k.start, k.end);
    filling(s, CORE).fill();
    addRegion(s, CORE.scars[0].seed, 'flaking_surface', null);
    addRegion(s, CORE.scars[9].seed, 'platform', null);
    addPlane(s, { method: 'curves', curveIds: [s.state.curves[0].id] }, [0, 0, 1]);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, [0, 0, 1]);
  });
/** The next model, with a project file (nothing is annotated in it): the last thing read before the model is on the screen. */
const nextModel = (buffer: Buffer): Record<string, Buffer> => ({ 'b.ply': buffer, ...projectOn('b.ply', buffer, (s) => setSpecimenType(s, 'flake')) });
const FLAKE = { files: () => ({ 'a.ply': t8Ply({}).buffer, [PROJECT('a.ply')]: Buffer.from(flake('a.ply')), ...nextModel(t8Ply({ bend: true }).buffer) }), curves: 3 };
const DISCOID = { files: () => ({ ...core(), ...nextModel(toBinaryPly(discoid(30, 30, 1, 1, 24) as never)) }), curves: 19 };

/** What is done to a.ply, in the page: within one turn, with the step to the next model when it is left at once. */
const EDITS = {
  note: () => {
    const notes = document.querySelector<HTMLTextAreaElement>('#specimen-notes')!;
    notes.value = 'left early';
    notes.dispatchEvent(new Event('input', { bubbles: true }));
  },
  outline: () => {
    const c = window.lithicanalyst.state().curves.find((x) => x.attributes.type === 'platform_outline')!;
    window.lithicanalyst.selectForTest(c.id);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
  },
  ridge: () => {
    const c = window.lithicanalyst.state().curves.find((x) => x.attributes.type === 'scar_boundary')!;
    window.lithicanalyst.selectForTest(c.id);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
  },
  edge: () => {
    const c = window.lithicanalyst.state().curves.find((x) => x.attributes.type === 'edge')!;
    window.lithicanalyst.selectForTest(c.id);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true }));
  },
};

const meshName = (page: Page) => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null);

interface Run {
  edit: keyof typeof EDITS;
  /** Before the edit, wait for the results of the model as opened and, when it is to be left early, for the next one to be read. */
  first: boolean;
  /** Left this long after the edit (ms); null: once everything is computed and saved. */
  leave: number | null;
}

type Left = Pick<ProjectFile, 'derived' | 'modifiedAt'>;

/**
 * Open the folder at a.ply, edit it, go to b.ply, export the folder, go back: the export's files, whether a.ply's project said that it is
 * unfinished in the very turn of the edit, and its file as it was left and once it had been opened again.
 */
async function summary(browser: Browser, files: Record<string, Buffer>, curves: number, run: Run): Promise<{ files: Map<string, string>; due: boolean; left: Left; again: Left }> {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'en-US', viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await mockFolder(page, 'dig', files);
  await openApp(page, 'flake');
  const cdp = await context.newCDPSession(page);
  const hurried = run.leave !== null;
  if (hurried && !run.first) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  await openMockFolder(page);
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.state().curves.length), { timeout: 60_000, intervals: [20] }).toBe(curves);
  if (run.first) await settled(page);
  const next = () => document.querySelector<HTMLButtonElement>('#workspace-next')!.click();
  const edit = EDITS[run.edit];
  let leave = `(${next.toString()})()`;
  if (hurried && run.first) {
    // all of the next model is read but its project file: once that is let go it is on the screen
    await holdRead(page, PROJECT('b.ply'));
    await page.evaluate(next);
    await expect.poll(() => readsHeld(page, PROJECT('b.ply')), { timeout: 60_000 }).toBe(1);
    leave = `(${letGo.toString()})('${PROJECT('b.ply')}')`;
  }
  if (hurried) await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOW });
  const due = await page.evaluate<boolean>(`(() => {
    (${edit.toString()})();
    const due = window.lithicanalyst.projectJson().derived.unfinished === true;
    ${run.leave === null ? '' : run.leave === 0 ? leave : `setTimeout(() => ${leave}, ${run.leave})`};
    return due;
  })()`);
  if (run.leave === null) {
    await settled(page);
    await page.evaluate(next);
  }
  await expect.poll(() => meshName(page), { timeout: 60_000 }).toBe('b.ply');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await settled(page);
  // (written by now, and not again before it is opened again)
  const left = JSON.parse((await folderText(page, PROJECT('a.ply')))!) as Left;
  await page.locator('#btn-export').click();
  await page.locator('#export-scope-folder').click();
  await page.locator('.modal [data-choice="export"]').click();
  const out = new Map<string, string>();
  await expect.poll(async () => (await folderPaths(page)).some((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith('/manifest.json')), { timeout: 90_000 }).toBe(true);
  for (const p of await folderPaths(page)) if (p.startsWith('LithicAnalyst/exports/')) out.set(p.split('/').pop()!, (await folderText(page, p))!);
  // opened again: once its results are out they are in its file too, with nothing edited
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('#workspace-prev')!.click());
  await expect.poll(() => meshName(page), { timeout: 60_000 }).toBe('a.ply');
  const kept = async () => JSON.parse((await folderText(page, PROJECT('a.ply')))!) as Left;
  await expect.poll(async () => (await kept()).derived.unfinished, { timeout: 60_000 }).toBeUndefined();
  const again = await kept();
  expect(errors).toEqual([]);
  await context.close();
  return { files: out, due, left, again };
}

// each its own models, folders and pages: at once, as far as there are workers
test.describe.configure({ mode: 'parallel' });

const rowsOf = (files: Map<string, string>, name: string) => parseCsv(files.get(name) ?? '').filter((r) => r.specimen_id === undefined || r.specimen_id === 'a');

for (const [title, on, runs, reference] of [
  ['a note edited as it was opened', FLAKE, [{ edit: 'note', first: false, leave: 0 }, { edit: 'note', first: false, leave: 700 }], { edit: 'note', first: false, leave: null }],
  ['the platform outline deleted', FLAKE, [{ edit: 'outline', first: true, leave: 0 }], { edit: 'outline', first: true, leave: null }],
  ['the edge deleted', FLAKE, [{ edit: 'edge', first: true, leave: 0 }], { edit: 'edge', first: true, leave: null }],
  ['a core’s note edited as it was opened', DISCOID, [{ edit: 'note', first: false, leave: 0 }], { edit: 'note', first: false, leave: null }],
  ['a ridge between two scars of a core deleted', DISCOID, [{ edit: 'ridge', first: true, leave: 0 }], { edit: 'ridge', first: true, leave: null }],
] as Array<[string, typeof FLAKE, Run[], Run]>) {
  test(`${title}, and the model left before its results were there: the summary has the same rows as when they were waited for`, async ({ browser }) => {
    test.setTimeout(240_000);
    const files = on.files();
    const [want, ...early] = await Promise.all([reference, ...runs].map((run) => summary(browser, files, on.curves, run)));
    expect(want.left.derived.unfinished).toBeUndefined();
    expect(want.files.has('failures.csv')).toBe(false);
    if (on === DISCOID) expect(rowsOf(want.files, 'planes.csv').map((r) => [r.plane_id, r.reference_plane])).toEqual([['P1', ''], ...Array(18).fill(['P2', 'P1'])]);
    for (const [i, got] of early.entries()) {
      const run = runs[i];
      if (run.first) expect.soft(got.due, `${run.leave} ms: from the edit on the project says it is unfinished`).toBe(true);
      if (!got.left.derived.unfinished) expect.soft(got.left.derived, `${run.leave} ms: the file does not say it is unfinished, so it has every result`).toEqual(want.left.derived);
      expect.soft(Object.keys(got.again.derived).sort(), `${run.leave} ms: opened again, its file has them all`).toEqual(Object.keys(want.left.derived).sort());
      const [erp, before] = [got.again, want.left].map((f) => f.derived.retouchIndices?.erp ?? null);
      expect.soft(erp).toEqual(before === null ? null : expect.closeTo(before, 9));
      expect.soft([...got.files.keys()].sort()).toEqual([...want.files.keys()].sort());
      for (const name of want.files.keys()) {
        if (!name.endsWith('.csv') && !name.endsWith('.tps')) continue;
        expect.soft(name.endsWith('.csv') ? rowsOf(got.files, name) : got.files.get(name), `${run.leave} ms: ${name}`).toEqual(name.endsWith('.csv') ? rowsOf(want.files, name) : want.files.get(name));
      }
    }
  });
}
