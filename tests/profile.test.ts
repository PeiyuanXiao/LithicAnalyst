import { describe, expect, it } from 'vitest';
import { alongFramesSteps, framesAsked, frameSize, PROFILE_PARAMETERS, profile, profileFrame, type ProfileRow } from '../src/compute/profile';
import { crossSectionAt } from '../src/compute/meshSection';
import { runSync } from '../src/compute/steps';
import { setSpecimenType, updateSpecimen } from '../src/core/actions';
import { computeDerived } from '../src/core/derived';
import { flipFrame, frameAxes, frameMatrix, modelFileFrame, rotateFrame, rotateFrameAbout } from '../src/core/frame';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { SpecimenFrame, Vec3 } from '../src/core/types';
import { batchOutputs, batchSpecimens, framesToCheck, storedMeshResults, type BatchProject } from '../src/io/batch';
import { framesCsv, profileCsv } from '../src/io/csv';
import { MeshJobs } from '../src/io/meshJobs';
import { box, curvedBlade, domedHandaxe, ellipsoid, mapped, merge, moved, plyBytes, rigid, type Mesh } from './meshes';

const PLAIN = modelFileFrame([0, 0, 0]);
const along = (m: Mesh, matrix: readonly number[]) => ({ size: frameSize(m.positions, matrix), rows: profile(m.positions, m.index, frameAxes(matrix)) });
const cells = (r: ProfileRow) => [r.left, r.right, r.back, r.front] as number[];

/** 40 long, 24 wide below and 8 above, 10 thick, its middle off the frame's. */
const SLOPED = mapped(box([1, 1, 1], 6), ([x, y, z]) => [3 + x * (16 - 16 * y), 5 + 40 * y, 10 * z - 1]);

const SHAPES: Array<{ name: string; mesh: Mesh; S: number; at: (share: number) => [number, number, number, number, number]; size: [number, number, number] }> = [
  { name: 'a box', mesh: box([20, 50, 8], 5), S: Math.cbrt(8000), size: [50, 20, 8], at: (t) => [-25 + 50 * t, -10, 10, -4, 4] },
  { name: 'a body wider below than above', mesh: SLOPED, S: Math.cbrt(6400), size: [40, 24, 10], at: (t) => [-15 + 40 * t, 3 - (12 - 8 * t), 3 + (12 - 8 * t), -6, 4] },
  {
    name: 'an ellipsoid', mesh: ellipsoid(18, 36, 9, 160, 200), S: Math.cbrt((4 / 3) * Math.PI * 18 * 36 * 9), size: [72, 36, 18],
    at: (t) => {
      const y = -36 + 72 * t, k = Math.sqrt(1 - (y / 36) ** 2);
      return [y, -18 * k, 18 * k, -9 * k, 9 * k];
    },
  },
];

describe('the widths and thicknesses along the length', () => {
  it.each(SHAPES)('of $name are what they are, within half a percent of S, at each of 99 heights', ({ mesh, S, at, size }) => {
    const { size: s, rows } = along(mesh, PLAIN);
    [s.length, s.width, s.thickness].forEach((v, k) => expect(Math.abs(v - size[k])).toBeLessThan(0.005 * S));
    expect(PROFILE_PARAMETERS.STEP_PCT).toBe(1);
    expect(rows.map((r) => r.position_pct)).toEqual(Array.from({ length: 99 }, (_, k) => k + 1));
    for (const r of rows) {
      const want = at(r.position_pct / 100);
      [r.y, ...cells(r)].forEach((v, k) => expect(Math.abs(v - want[k])).toBeLessThan(0.005 * S));
    }
  });

  it('are the extremes of the cut at that height', () => {
    for (const m of [domedHandaxe(16, 13), curvedBlade()])
      for (const matrix of [PLAIN, rotateFrameAbout(rotateFrame(PLAIN, 20), 'x', -13)]) {
        const f = frameAxes(matrix);
        for (const r of profile(m.positions, m.index, f)) {
          const c = crossSectionAt(m.positions, m.index, f, r.y);
          expect(r.right! - r.left!).toBeCloseTo(c.width!, 9);
          expect(r.front! - r.back!).toBeCloseTo(c.thickness!, 9);
        }
      }
  });

  it('go with the model and its frame: moved and turned the same, ten times as large ten times as much', () => {
    const m = domedHandaxe(16, 13), a = along(m, PLAIN);
    const move = rigid([1, 2, 3], 71, [40, -25, 8]);
    const turned = move([0, 0, 0]);
    const dir = (v: Vec3) => move(v).map((c, k) => c - turned[k]) as Vec3;
    const matrix = frameMatrix({ x: dir([1, 0, 0]), y: dir([0, 1, 0]), z: dir([0, 0, 1]), origin: turned });
    const b = along(mapped(m, move), matrix), c = along(mapped(m, (p) => p.map((v) => 10 * v) as Vec3), PLAIN);
    for (const k of ['length', 'width', 'thickness'] as const) {
      expect(b.size[k]).toBeCloseTo(a.size[k], 4);
      expect(c.size[k]).toBeCloseTo(10 * a.size[k], 3);
    }
    a.rows.forEach((r, i) => {
      [r.y, ...cells(r)].forEach((v, k) => {
        expect([b.rows[i].y, ...cells(b.rows[i])][k]).toBeCloseTo(v, 3);
        expect([c.rows[i].y, ...cells(c.rows[i])][k]).toBeCloseTo(10 * v, 2);
      });
    });
  });

  it('the other face first: left and right, back and front change places; upside down the heights run the other way', () => {
    const m = domedHandaxe(16, 13);
    const a = along(m, PLAIN), over = along(m, flipFrame(PLAIN)), down = along(m, rotateFrame(PLAIN, 180));
    for (const k of ['length', 'width', 'thickness'] as const) for (const x of [over, down]) expect(x.size[k]).toBeCloseTo(a.size[k], 6);
    a.rows.forEach((r, i) => {
      const o = over.rows[i], d = down.rows[98 - i];
      [o.y, -o.right!, -o.left!, -o.front!, -o.back!].forEach((v, k) => expect(v).toBeCloseTo([r.y, ...cells(r)][k], 6));
      // row k is row 100 − k of before, its left and right changed
      expect(d.position_pct).toBe(100 - r.position_pct);
      [-d.y, -d.right!, -d.left!, d.back!, d.front!].forEach((v, k) => expect(v).toBeCloseTo([r.y, ...cells(r)][k], 6));
    });
    // turned by 90 degrees on the page length and width change places
    const quarter = along(m, rotateFrame(PLAIN, 90)).size;
    expect([quarter.length, quarter.width]).toEqual([expect.closeTo(a.size.width, 6), expect.closeTo(a.size.length, 6)]);
  });

  it('take in every piece of the cut, are empty where there is none, and need no closed mesh', () => {
    const two = merge(moved(box([4, 20, 4], 2), [-10, 0, 0]), moved(box([4, 20, 6], 2), [12, 0, 1]));
    const wide = profile(two.positions, two.index, frameAxes(PLAIN));
    expect(cells(wide[50])).toEqual([-12, 14, -2, 4].map((v) => expect.closeTo(v, 6)));
    // one above the other, a gap from 25% to 75% between (a corner at the height counts as above it)
    const gap = merge(moved(box([4, 10, 4], 2), [0, -15, 0]), moved(box([4, 10, 4], 2), [0, 15, 0]));
    const rows = profile(gap.positions, gap.index, frameAxes(PLAIN));
    expect(rows.filter((r) => r.left === null).map((r) => r.position_pct)).toEqual(Array.from({ length: 50 }, (_, k) => k + 26));
    expect(cells(rows[49])).toEqual([null, null, null, null]);
    // open: its top and front away
    const open = box([20, 50, 8], 5, ['+z', '+y']);
    expect(cells(profile(open.positions, open.index, frameAxes(PLAIN))[49])).toEqual([-10, 10, -4, 4].map((v) => expect.closeTo(v, 6)));
    // nothing to measure
    expect(profile(new Float32Array(9), Uint32Array.from([0, 1, 2]), frameAxes(PLAIN))).toEqual([]);
  });

  it('yields between slices', () => {
    const m = domedHandaxe(16, 13);
    let n = 0;
    const steps = alongFramesSteps(m.positions, m.index, [0, 0, 0], { size: PLAIN, profile: PLAIN });
    let r = steps.next();
    for (; !r.done; r = steps.next()) n++;
    expect(n).toBeGreaterThan(1);
    expect(r.value.profile).toHaveLength(99);
  });
});

const store = (type: 'core' | 'flake' | 'generic', frame: SpecimenFrame | null = null): ProjectStore => {
  const s = new ProjectStore(emptyProject());
  setSpecimenType(s, type);
  updateSpecimen(s, { id: 'K1', unit: 'mm', frame });
  return s;
};
const tables = (text: string) => text.trim().split('\n').map((l) => l.split(','));

describe('by which frame', () => {
  it('a flake’s by its technological frame, the others’ by the specimen frame; without one no row', () => {
    const frame = { matrix: rotateFrame(PLAIN, 90), source: 'view', checked: true };
    for (const type of ['core', 'generic'] as const) {
      expect(profileFrame(store(type).state)).toBeNull();
      expect(profileFrame(store(type, frame).state)).toEqual({ frame: 'specimen', matrix: frame.matrix });
    }
    const flake = store('flake', frame);
    expect(profileFrame(flake.state)).toBeNull();
    expect(framesAsked(flake.state)).toEqual({ size: frame.matrix, profile: null });
    (flake.state.flake as { axis: unknown }).axis = { id: 'a', start: [0, 0, 0], end: [0, 10, 0], matrix: PLAIN, failure: null };
    expect(profileFrame(flake.state)).toEqual({ frame: 'technological', matrix: PLAIN });
    expect(framesAsked(flake.state)).toEqual({ size: frame.matrix, profile: PLAIN });
    const m = SHAPES[1].mesh;
    const got = runSync(alongFramesSteps(m.positions, m.index, [0, 0, 0], framesAsked(flake.state)));
    // the size along the one, the profile along the other
    expect(got.size!.width).toBeCloseTo(40, 6);
    const [head, first, ...rest] = tables(profileCsv(flake.state, got.profile, { excelBom: false }));
    expect(head).toEqual(['specimen_id', 'frame', 'position_pct', 'y', 'left', 'right', 'back', 'front', 'unit']);
    expect([first[0], first[1], first[2], first[8]]).toEqual(['K1', 'technological', '1', 'mm']);
    expect(rest).toHaveLength(98);
  });

  it('frames.csv has the size, the unit and whether it was checked; nothing without a frame', () => {
    const size = { length: 40.5, width: 20.25, thickness: 7 };
    const none = tables(framesCsv(store('core').state, null, { excelBom: false }));
    expect(none[0].slice(-6)).toEqual(['origin_z', 'length', 'width', 'thickness', 'unit', 'checked']);
    expect(none[1]).toEqual(['K1', ...none[0].slice(1).map(() => '')]);
    for (const checked of [true, false]) {
      const row = tables(framesCsv(store('core', { matrix: PLAIN, source: 'normals', checked }).state, size, { excelBom: false }))[1];
      expect(row.slice(-5)).toEqual(['40.5', '20.25', '7', 'mm', checked ? '1' : '0']);
    }
    expect(tables(profileCsv(store('core').state, null, { excelBom: false }))).toHaveLength(1);
  });
});

describe('in a folder’s summary', () => {
  /** The same model off its origin, as a file. */
  const off: Vec3 = [120, -40, 15];
  const m = moved(domedHandaxe(16, 13), off);
  const file = () => new File([plyBytes(m) as Uint8Array<ArrayBuffer>], 'K1.ply');
  const matrix = rotateFrameAbout(modelFileFrame(off), 'y', 30);

  it('is measured on the model for every project with a frame, whatever its file holds, and comes to what the open one shows', async () => {
    const jobs = new MeshJobs(async (steps) => runSync(steps));
    const sha = await jobs.hash(1, file());
    const s = store('core', { matrix, source: 'normals', checked: false });
    const [got, none] = await jobs.along(1, [framesAsked(s.state), framesAsked(store('core').state)]);
    expect(none).toEqual({ size: null, profile: null });
    // the file is still there for the rest
    const measured = await jobs.measure(1, [s.state.specimen.frame]);
    expect(got.size!.length).toBeCloseTo(measured.boxes[0].max[1] - measured.boxes[0].min[1], 4);
    await expect(jobs.along(1, [framesAsked(s.state)])).rejects.toThrow('not read');
    expect(sha).toHaveLength(64);
    const page = along(m, matrix);
    page.rows.forEach((r, i) => cells(r).forEach((v, k) => expect(cells(got.profile![i])[k]).toBeCloseTo(v, 4)));

    // a project file of before: nothing stored along the frame
    const old: BatchProject = { path: 'LithicAnalyst/projects/K1.ply.lithicanalyst.json', state: s.state, derived: {}, appVersion: '0' };
    const bare: BatchProject = { ...old, path: null, state: store('core').state };
    const of = (p: BatchProject, a: typeof got | null) => batchSpecimens('K1.ply', { project: p, measures: { auto: measured.auto, vertices: measured.vertices, box: measured.boxes[0], along: a } }, []);
    const all = [...of(old, got), ...of(bare, none)];
    const files = new Map(batchOutputs(all, { excelBom: false }).map((f) => [f.suffix, f.text]));
    const frames = tables(files.get('frames.csv')!);
    expect(frames).toHaveLength(3);
    expect(Number(frames[1][frames[0].indexOf('length')])).toBeCloseTo(page.size.length, 4);
    expect(frames[1].slice(-2)).toEqual(['mm', '0']);
    expect(frames[2].slice(2).every((c) => c === '')).toBe(true);
    // the second specimen has no row in the profile
    const rows = tables(files.get('profile.csv')!);
    expect(rows).toHaveLength(100);
    expect(rows[0].slice(0, 4)).toEqual(['specimen_id', 'annotator', 'frame', 'position_pct']);
    // and which are to be checked
    expect(framesToCheck(all)).toEqual([{ file: 'K1.ply', id: 'K1', annotator: '' }]);
    expect(framesToCheck([{ file: 'K1.ply', state: store('core', { matrix, source: 'view', checked: true }).state }])).toEqual([]);
  });

  it('no table where no specimen has a frame', () => {
    const auto = { length: 1, width: 1, thickness: 1, surfaceArea: 6, volume: 1, sizeS: 1, closed: true };
    const s = batchSpecimens('K1.ply', { project: { path: null, state: store('core').state, derived: {}, appVersion: '0' }, measures: { auto, vertices: null, box: null } }, []);
    expect(batchOutputs(s, { excelBom: false }).map((f) => f.suffix)).not.toContain('profile.csv');
  });

  it('the size along the frame is kept with the project’s results, and goes when the frame does', () => {
    const s = store('core', { matrix: PLAIN, source: 'view', checked: true });
    const size = { length: 3, width: 2, thickness: 1 };
    const d = computeDerived(s.state, { measurements: null, vertices: null, frameSize: size });
    expect(d.frameSize).toEqual(size);
    expect(storedMeshResults(JSON.parse(JSON.stringify(d)), s.state).frameSize).toEqual(size);
    expect(computeDerived(store('core').state, { measurements: null, vertices: null, frameSize: size }).frameSize).toBeNull();
    expect(storedMeshResults({}, s.state).frameSize).toBeNull();
  });
});
