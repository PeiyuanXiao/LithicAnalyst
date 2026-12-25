import { describe, expect, it } from 'vitest';
import { seeded } from '../src/compute/gmTemplate';
import { addCurve, addLandmark, addSamplingValue, addScarVector, addSections, applyDefaultFrame, checkFrame, setSpecimenType, setTechnologicalAxis, updateSpecimen } from '../src/core/actions';
import { flipFrame, modelFileFrame, turnedSource } from '../src/core/frame';
import { serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { MeshInfo, Vec3 } from '../src/core/types';
import { cross, normalize } from '../src/core/vec';
import { annotationsText, asRead, judge, modelFit, nothingAnnotated, ProjectFiles, readProjectText, sameAnnotations, withoutGivenFrame, type ProjectSave, type ReadProject } from '../src/io/projectFiles';
import { backupPathFor, modelPathOf, nestedProject, projectPathFor, workspaceFromFiles, workspaceFromHandle } from '../src/io/workspace';
import { memoryFolder, type FolderTrouble } from './folder';

const enc = (t: string) => new TextEncoder().encode(t);
const dec = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : null);

/** A project on the model `sha` with so many landmarks, as the app writes it. */
function project(sha: string | null, landmarks: number, more: Record<string, unknown> = {}): string {
  const state = emptyProject();
  state.mesh = { fileName: 'a.ply', format: 'ply', fileSize: 1, sha256: sha ?? '', vertexCount: 3, triangleCount: 1, bboxMin: [0, 0, 0], bboxMax: [1, 1, 1] };
  const store = new ProjectStore(state);
  for (let i = 0; i < landmarks; i++) addLandmark(store, [i, 0, 0]);
  const file = serializeProject(store.state, '0.1.0');
  if (sha === null) file.mesh = null;
  return JSON.stringify({ ...file, ...more }, null, 2);
}
const count = (text: string | null) => (text === null ? null : (JSON.parse(text) as { annotations: { landmarks: unknown[] } }).annotations.landmarks.length);

const AT = new Date(2026, 11, 24, 15, 30, 12);
const own = projectPathFor('site1/a.ply');
const backup = (n = '') => `LithicAnalyst/backups/site1/a.ply.2026-12-24_153012${n}.json`;

async function folder(files: Record<string, string>, trouble: FolderTrouble = {}) {
  const disk = new Map<string, Uint8Array>(Object.entries({ 'site1/a.ply': 'mesh', ...files }).map(([p, t]) => [p, enc(t)]));
  const ws = await workspaceFromHandle(memoryFolder('cores', disk, trouble));
  return { disk, ws, files: new ProjectFiles(ws, () => AT), at: (p: string) => dec(disk.get(p)), backups: () => [...disk.keys()].filter((p) => p.startsWith('LithicAnalyst/backups/')).sort() };
}
const save = (text: string, sha = 'A', more: Partial<ProjectSave> = {}): ProjectSave => ({ path: 'site1/a.ply', sha256: sha, text, ...more });

describe('paths of the project files', () => {
  it('a model’s project file names its model, and a backup is outside projects/', async () => {
    expect(modelPathOf(own)).toBe('site1/a.ply');
    expect(modelPathOf('site1/a.lithicanalyst.json')).toBeNull();
    expect(modelPathOf('LithicAnalyst/projects/notes.json')).toBeNull();
    expect(await backupPathFor('site1/a.ply', AT, () => false)).toBe(backup());
    expect(await backupPathFor('site1/a.ply', AT, (p) => p === backup() || p === backup('-2'))).toBe(backup('-3'));
  });

  it('a subfolder opened by itself has project files of its own', () => {
    expect(nestedProject('site1/LithicAnalyst/projects/deep/a.ply.lithicanalyst.json')).toEqual({ from: 'site1/LithicAnalyst/projects/deep/a.ply.lithicanalyst.json', to: 'LithicAnalyst/projects/site1/deep/a.ply.lithicanalyst.json' });
    for (const p of [own, 'site1/LithicAnalyst/backups/a.ply.2026-12-24_153012.json', 'site1/LithicAnalyst/projects/notes.json', 'site1/LithicAnalyst/projects', 'x/LithicAnalyst/projects/LithicAnalyst/projects/a.ply.lithicanalyst.json', '.old/LithicAnalyst/projects/a.ply.lithicanalyst.json']) expect(nestedProject(p)).toBeNull();
  });

  it('they are found when the folder above is opened, and are not projects of it until they are copied', async () => {
    const from = 'site1/LithicAnalyst/projects/a.ply.lithicanalyst.json';
    const { ws } = await folder({ [from]: project('A', 2), 'site1/LithicAnalyst/exports/x/measurements.csv': 'x', 'site1/LithicAnalyst/sampling.json': '{}' });
    expect(ws.nested).toEqual([{ from, to: own }]);
    expect(ws.projects).toEqual([]);
    expect(ws.meshes).toEqual(['site1/a.ply']);
    expect(count(await (await ws.read(from)).text())).toBe(2);
  });

  it('a subfolder that cannot be read is left out by name; the rest is open, and can be written to', async () => {
    const { ws, at } = await folder({ 'site2/b.ply': 'b', 'site2/deep/c.ply': 'c', 'd.ply': 'd' }, { read: (p) => p === 'site2/deep' });
    expect(ws.unread).toEqual(['site2/deep']);
    expect(ws.meshes).toEqual(['d.ply', 'site1/a.ply', 'site2/b.ply']);
    await ws.write(own, '{}');
    expect(at(own)).toBe('{}');
    await expect(workspaceFromHandle(memoryFolder('x', new Map([['a.ply', enc('a')]]), { read: (p) => p === '' }))).rejects.toThrow('cannot be listed');
  });
});

describe('what a project file holds', () => {
  it('nothing, something that cannot be read, or a project', () => {
    expect(readProjectText(null).kind).toBe('none');
    expect(readProjectText(enc(' \n')).kind).toBe('none');
    expect(readProjectText(enc('{"format": "lithicanalyst-pro'))).toMatchObject({ kind: 'unreadable' });
    expect(readProjectText(enc(project('A', 1, { formatVersion: 99 })))).toMatchObject({ kind: 'unreadable', reason: expect.stringContaining('newer version') });
    expect(readProjectText(enc(project('A', 1)))).toMatchObject({ kind: 'project', sha256: 'A' });
    expect(readProjectText(enc(project(null, 1)))).toMatchObject({ kind: 'project', sha256: null });
  });

  it('two files with the same annotations are told from ones with others, whatever kind', () => {
    const a = readProjectText(enc(project('A', 2))) as ReadProject;
    const b = readProjectText(enc(project('A', 2, { savedAt: 'later', modifiedAt: 'later', createdAt: 'earlier', derived: { x: 1 }, app: { name: 'LithicAnalyst', version: '9' }, nextLandmarkNumber: 40 }))) as ReadProject;
    expect(sameAnnotations(a.state, b.state)).toBe(true);
    const other = (change: (s: ReadProject['state']) => void) => {
      const s = structuredClone(a.state);
      change(s);
      return sameAnnotations(a.state, s);
    };
    expect(other((s) => void (s.landmarks[0].point = [9, 0, 0]))).toBe(false);
    expect(other((s) => void (s.specimen.notes = 'x'))).toBe(false);
    expect(other((s) => void (s.specimen.annotator = 'x'))).toBe(false);
    // a kind of annotation there is not yet
    expect(other((s) => void ((s as unknown as { spots: number[] }).spots = [1]))).toBe(false);
    // the order the keys came in is no difference
    expect(annotationsText(Object.fromEntries(Object.entries(a.state).reverse()) as never)).toBe(annotationsText(a.state));
    // nor is the copy of the folder's settings, which are in files of their own
    expect(other((s) => void (s.sampling.retouch_fit_pct = 3))).toBe(true);
    expect(other((s) => void (s.gm.edge.points = 7))).toBe(true);
  });

  it('ids and times are none of them: an older version\'s file, read twice, is given another of each', () => {
    // 0.1.0's reference of the bicone, which is read as a symmetry reference
    const old = enc(project('A', 1, { formatVersion: 2, symmetry: undefined, split: { source: 'curve', id: 'c', upHint: [0, 0, 1], swap: true } }));
    const [a, b] = [readProjectText(old), readProjectText(old)] as ReadProject[];
    expect(a.state.symmetry).toHaveLength(1);
    expect(a.state.symmetry[0].id).not.toBe(b.state.symmetry[0].id);
    b.state.symmetry[0].modifiedAt = b.state.landmarks[0].createdAt = 'later';
    expect(annotationsText(a.state)).toBe(annotationsText(b.state));
    b.state.symmetry[0].swap = false;
    expect(sameAnnotations(a.state, b.state)).toBe(false);

    // which one an id stands for is
    const store = new ProjectStore(emptyProject()), n: Vec3 = [0, 0, 1];
    const [first, second] = [0, 1].map((x) => addScarVector(store, { start: [x, 0, 0], end: [x, 9, 0], startNormal: n, endNormal: n }));
    const of = (x: string, y: string) => ({ ...store.state, relations: [{ id: 'r', a: x, b: y, kind: 'cuts', createdAt: '', modifiedAt: '' }] }) as unknown as ReadProject['state'];
    expect(sameAnnotations(of(first.id, second.id), of(first.id, second.id))).toBe(true);
    expect(sameAnnotations(of(first.id, second.id), of(second.id, first.id))).toBe(false);
  });

  it('read and written again, however often, they are the same to the last digit: directions too', () => {
    const random = seeded(34), any = (): Vec3 => [random() - 0.5, random() - 0.5, random() - 0.5], unit = () => normalize(any());
    const store = new ProjectStore(emptyProject());
    setSpecimenType(store, 'flake');
    setTechnologicalAxis(store, { start: any(), end: any(), startNormal: unit(), endNormal: unit(), matrix: null, failure: null });
    for (let i = 0; i < 200; i++) addScarVector(store, { start: any(), end: any(), startNormal: unit(), endNormal: unit() });
    for (let i = 0; i < 50; i++) {
      const normal = unit();
      addSections(store, [{ point: any(), normal, across: normalize(cross(normal, any())) }]);
    }
    const first = asRead(store.state);
    expect(first.scars).toEqual(store.state.scars);
    expect(first.sections).toEqual(store.state.sections);
    expect(first.flake.axis).toEqual(store.state.flake.axis);
    expect(annotationsText(asRead(first))).toBe(annotationsText(first));
    // one that another program wrote longer is made one
    store.state.scars[0].vector!.startNormal = [0, 0, 2];
    expect(asRead(store.state).scars[0].vector!.startNormal).toEqual([0, 0, 1]);
  });
});

describe('whether anything was annotated', () => {
  const made = (change: (s: ProjectStore) => void): boolean => {
    const s = new ProjectStore(emptyProject());
    change(s);
    return !nothingAnnotated(s.state);
  };
  const given = { matrix: modelFileFrame([0, 0, 0]), source: 'model', checked: false };

  it('not by what every specimen is given, nor by the settings it is measured with', () => {
    expect(made(() => {})).toBe(false);
    expect(made((s) => void updateSpecimen(s, { id: 'KH-1', annotator: 'A. N. Other', unit: 'cm', type: 'core' }))).toBe(false);
    expect(made((s) => void addSamplingValue(s, 'edge', 5))).toBe(false);
    expect(made((s) => void applyDefaultFrame(s, given))).toBe(false);
  });

  it('by anything else, of whatever kind', () => {
    expect(made((s) => void addLandmark(s, [0, 0, 0]))).toBe(true);
    expect(made((s) => void addCurve(s, { points: [[0, 0, 0], [1, 0, 0]], anchors: [[0, 0, 0], [1, 0, 0]], anchorIndex: [0, 1], closed: false }))).toBe(true);
    expect(made((s) => void addSections(s, [{ point: [0, 0, 0], normal: [0, 0, 1], across: [1, 0, 0] } as never]))).toBe(true);
    expect(made((s) => void updateSpecimen(s, { notes: 'broken' }))).toBe(true);
    // a frame of the user's own, or the one given once it was looked at or turned
    expect(made((s) => void updateSpecimen(s, { frame: given }))).toBe(true);
    expect(made((s) => void (applyDefaultFrame(s, given), checkFrame(s)))).toBe(true);
    expect(made((s) => void (applyDefaultFrame(s, given), updateSpecimen(s, { frame: { ...given, matrix: flipFrame(given.matrix), source: turnedSource('model', 'y') } })))).toBe(true);
  });

  it('a default frame nobody touched is no difference between two projects; one turned is', () => {
    const plain = emptyProject(), s = new ProjectStore(structuredClone(plain));
    applyDefaultFrame(s, given);
    expect(annotationsText(withoutGivenFrame(s.state))).toBe(annotationsText(plain));
    expect(sameAnnotations(s.state, plain)).toBe(true);
    updateSpecimen(s, { frame: { ...given, source: 'model; turned' } });
    expect(annotationsText(withoutGivenFrame(s.state))).not.toBe(annotationsText(plain));
    expect(sameAnnotations(s.state, plain)).toBe(false);
  });
});

describe('a model exported anew, against the one annotated', () => {
  const box = (lo: number[], hi: number[], n: number) => ({ fileName: 'a.ply', format: 'ply', fileSize: 1, sha256: 'A', vertexCount: n, triangleCount: n, bboxMin: lo, bboxMax: hi }) as unknown as MeshInfo;
  // a diagonal of 70: 0.35 is 0.5 % of it
  const was = box([100, 0, 0], [160, 30, 20], 5000);

  it('the same box and triangles, or fewer of them: the annotations are on it', () => {
    expect(modelFit(was, box([100, 0, 0], [160, 30, 20], 5000))).toEqual({ size: 'same', moved: false, triangles: 'same', fits: true });
    expect(modelFit(was, box([100.2, 0.1, 0], [159.9, 30, 19.8], 1200))).toEqual({ size: 'same', moved: false, triangles: 'changed', fits: true });
  });

  it('another size or another place: they may not be', () => {
    expect(modelFit(was, box([10, 0, 0], [16, 3, 2], 5000))).toEqual({ size: 'changed', moved: false, triangles: 'same', fits: false });
    expect(modelFit(was, box([100, 0, 0], [161, 30, 20], 5000))).toMatchObject({ size: 'changed', fits: false });
    expect(modelFit(was, box([-30, -15, -10], [30, 15, 10], 5000))).toEqual({ size: 'same', moved: true, triangles: 'same', fits: false });
  });

  it('a project file that says nothing of its model says nothing against it', () => {
    for (const none of [null, {}, box([0, 0, 0], [0, 0, 0], 0)]) expect(modelFit(none, was)).toEqual({ size: null, moved: false, triangles: null, fits: true });
  });
});

describe('before a project file is written', () => {
  const read = (t: string | null) => readProjectText(t === null ? null : enc(t));
  const mine = project('A', 3), was = project('A', 1), theirs = project('A', 2);

  it('the one on the disk says whether it is written over, kept first or asked about', () => {
    const base = (text: string, replace = false) => ({ text, replace });
    expect(judge(read(null), 'A', null, mine)).toBe('write');
    expect(judge(read(''), 'A', null, mine)).toBe('write');
    // as this window left it; the same annotations with other results or times
    expect(judge(read(was), 'A', base(was), mine)).toBe('write');
    expect(judge(read(JSON.stringify({ ...JSON.parse(was), derived: { late: 1 }, savedAt: 'x', modifiedAt: 'x' })), 'A', base(was), mine)).toBe('write');
    expect(judge(read(JSON.stringify({ ...JSON.parse(was), sampling: { edge: { values: [3, 6] } }, gm: { edge: { on: true, points: 7 } } })), 'A', base(was), mine)).toBe('write');
    // changed elsewhere, or come up since
    expect(judge(read(theirs), 'A', base(was), mine)).toBe('ask');
    expect(judge(read(theirs), 'A', null, mine)).toBe('ask');
    // (to the very annotations that are to be written)
    expect(judge(read(JSON.stringify({ ...JSON.parse(mine), savedAt: 'x' })), 'A', base(was), mine)).toBe('write');
    // not readable, or another model's: also when it is what this window read
    for (const other of ['{"format":', project('A', 1, { formatVersion: 99 }), project('B', 1), project(null, 1)]) {
      expect(judge(read(other), 'A', null, mine)).toBe('backup');
      expect(judge(read(other), 'A', base(other), mine)).toBe('backup');
    }
    // the user has said it may go, of this one only
    expect(judge(read(was), 'A', base(was, true), mine)).toBe('backup');
    expect(judge(read(theirs), 'A', base(was, true), mine)).toBe('ask');
  });

  it('a file that cannot be read is kept as it is, byte for byte, and only then written over', async () => {
    const broken = new Uint8Array([0xef, 0xbb, 0xbf, 0x7b, 0xff, 0xfe, 0x00, 0x7b]);
    const f = await folder({});
    f.disk.set(own, broken);
    expect(await f.files.write(save(mine))).toEqual({ kind: 'written', backups: [backup()] });
    expect(f.disk.get(backup())).toEqual(broken);
    expect(count(f.at(own))).toBe(3);
    // the next writes find what this window wrote
    expect(await f.files.write(save(project('A', 4)))).toEqual({ kind: 'written', backups: [] });
    expect(f.backups()).toHaveLength(1);
    expect(f.ws.projects).toEqual([own]);
  });

  it('nothing is written when the backup cannot be', async () => {
    const f = await folder({ [own]: project('B', 5) }, { write: (p) => p.includes('/backups/') });
    expect(await f.files.write(save(mine))).toMatchObject({ kind: 'failed' });
    expect(count(f.at(own))).toBe(5);
    expect(f.files.waiting('site1/a.ply')?.text).toBe(mine);
  });

  it('one changed elsewhere is asked about, and either stays', async () => {
    const f = await folder({ [own]: was });
    f.files.took('site1/a.ply', await f.files.look(own));
    f.disk.set(own, enc(theirs));
    const out = await f.files.write(save(mine));
    expect(out).toMatchObject({ kind: 'changed', disk: { text: theirs } });
    expect([f.at(own), f.backups()]).toEqual([theirs, []]);
    expect(f.files.waiting('site1/a.ply')?.text).toBe(mine);
    // it is not tried again by itself
    expect(await f.files.retry()).toEqual([]);
    // the one here: theirs goes into the backups
    f.files.took('site1/a.ply', (out as { disk: ReadProject }).disk, true);
    expect(await f.files.write(save(mine))).toEqual({ kind: 'written', backups: [backup()] });
    expect([f.at(own), f.at(backup())]).toEqual([mine, theirs]);
    expect(f.files.waiting('site1/a.ply')).toBeNull();
    // the next write has nothing to ask
    expect(await f.files.write(save(project('A', 4)))).toMatchObject({ kind: 'written', backups: [] });
  });

  it('annotations taken over from a model renamed since: its file goes into the backups', async () => {
    const old = projectPathFor('site1/old.ply');
    const f = await folder({ [old]: was });
    expect(await f.files.write(save(mine, 'A', { retire: old }))).toEqual({ kind: 'written', backups: ['LithicAnalyst/backups/site1/old.ply.2026-12-24_153012.json'] });
    expect([f.at(old), f.at(own), f.at('LithicAnalyst/backups/site1/old.ply.2026-12-24_153012.json')]).toEqual([null, mine, was]);
    expect(f.ws.projects).toEqual([own]);
  });
});

describe('a folder that cannot be written to for a while', () => {
  it('keeps what is to be written, tries again, and leaves the last there', async () => {
    const trouble: FolderTrouble = { write: () => true };
    const f = await folder({ [own]: project('A', 1) }, trouble);
    f.files.took('site1/a.ply', await f.files.look(own));
    const [one, two] = [save(project('A', 2)), save(project('A', 3))];
    expect(await f.files.write(one)).toMatchObject({ kind: 'failed' });
    expect(await f.files.retry()).toMatchObject([{ save: one, outcome: { kind: 'failed' } }]);
    expect(f.files.waiting('site1/a.ply')).toBe(one);
    trouble.write = undefined;
    // tried again while a later one is being written: that one stays
    const writing = f.files.write(two);
    expect(await f.files.retry()).toEqual([]);
    expect(await writing).toMatchObject({ kind: 'written' });
    expect(count(f.at(own))).toBe(3);
    expect([f.files.waiting('site1/a.ply'), f.files.busy]).toEqual([null, false]);
  });

  it('a backup made is not made again with each try', async () => {
    let locked = true;
    const f = await folder({ [own]: project('B', 5) }, { write: (p) => locked && p === own });
    const s = save(project('A', 1));
    await f.files.write(s);
    await f.files.retry();
    await f.files.retry();
    locked = false;
    expect(await f.files.retry()).toMatchObject([{ outcome: { kind: 'written', backups: [backup()] } }]);
    expect(f.backups()).toEqual([backup()]);
    expect([count(f.at(own)), count(f.at(backup()))]).toEqual([1, 5]);
  });

  it('a write that takes long: what was asked for last is what stays, and a look waits for it', async () => {
    const texts = [1, 2, 3].map((n) => project('A', n));
    const f = await folder({}, { slow: () => (first ? ((first = false), 5) : 0) });
    let first = true;
    for (const t of texts) void f.files.write(save(t));
    expect(f.files.busy).toBe(true);
    expect(await f.files.look(own)).toMatchObject({ kind: 'project', text: texts[2] });
    expect(count(f.at(own))).toBe(3);
  });

  it('what cannot be looked at is not written over', async () => {
    let locked = true;
    const f = await folder({ [own]: project('A', 5) }, { read: (p) => locked && p === own });
    expect(await f.files.write(save(project('A', 1)))).toMatchObject({ kind: 'failed' });
    await expect(f.files.look(own)).rejects.toThrow('cannot be read');
    expect(count(f.at(own))).toBe(5);
    locked = false;
    expect(await f.files.retry()).toMatchObject([{ outcome: { kind: 'changed' } }]);
    expect(count(f.at(own))).toBe(5);
  });
});

describe('a read-only folder', () => {
  const file = (path: string, text: string) => Object.defineProperty(new File([text], path.split('/').pop()!), 'webkitRelativePath', { value: `dig/${path}` });

  it('keeps for the session what is written, in the place of the folder’s own files', async () => {
    const ws = workspaceFromFiles([file('site1/a.ply', 'mesh'), file(own, project('B', 5)), file('site2/LithicAnalyst/projects/b.ply.lithicanalyst.json', '{}')])!;
    expect(ws.nested.map((n) => n.to)).toEqual([projectPathFor('site2/b.ply')]);
    const files = new ProjectFiles(ws, () => AT);
    expect(await files.write(save(project('A', 1)))).toEqual({ kind: 'written', backups: [backup()] });
    expect([...ws.session!.written.keys()].sort()).toEqual([backup(), own].sort());
    expect(count(await (await ws.read(own)).text())).toBe(1);
    expect(count(dec((await ws.session!.original(own))!))).toBe(5);
    expect(ws.projects).toEqual([own]);
    await ws.remove(own);
    expect([ws.has(own), ws.projects, await ws.bytesOf(own)]).toEqual([false, [], null]);
  });
});
