import { describe, expect, it } from 'vitest';
import { FRAME_GRID_PARAMETERS, frameGrid, frameGridTotal, type FrameGridPoint } from '../src/compute/frameGrid';
import { gmLandPairs, gmPoints, gmTotal, type GmResult } from '../src/compute/gm';
import { setGmConfig, setSpecimenType, updateSpecimen } from '../src/core/actions';
import { flipFrame, frameAxes, frameMatrix, frameWithVertical, modelFileFrame, rotateFrame } from '../src/core/frame';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { SpecimenFrame, Vec3 } from '../src/core/types';
import { gmExpected, gmOutputs, type BatchSpecimen } from '../src/io/batch';
import { gmCurvesCsv, gmLandmarksCsv, gmLandPairsCsv, gmSurfacesCsv, landmarksTps } from '../src/io/landmarks';
import { domedHandaxe, ellipsoid, mapped, rigid, twoFaced, type Mesh } from './meshes';

const PLAIN = modelFileFrame([0, 0, 0]);
const nameOf = (p: FrameGridPoint) => [p.set, ...(p.row === null ? [] : [p.row]), ...(p.col === null ? [] : [p.col])].join('_');
const gridOf = (m: Mesh, matrix: readonly number[], rows: number, cols: number) => frameGrid(m.positions, m.index, frameAxes(matrix), rows, cols);
const byName = (points: FrameGridPoint[]) => new Map(points.map((p) => [nameOf(p), p.point]));
const gap = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** 36 wide, 72 long, its front 9 high and its back 5.4. */
const EGG = mapped(ellipsoid(18, 36, 9, 160, 200), ([x, y, z]) => [x, y, z < 0 ? 0.6 * z : z]);
const EGG_S = Math.cbrt((2 / 3) * Math.PI * 18 * 36 * (9 + 5.4));

/** A cleaver: 60 wide and 100 long, its upper end a straight edge from side to side, its lower end round. */
const CLEAVER = twoFaced((phi) => {
  const c = Math.cos(phi), s = Math.sin(phi);
  if (s <= 0) return [30 * c, 50 * s];
  const t = Math.min(30 / Math.max(Math.abs(c), 1e-12), 50 / s);
  return [t * c, t * s];
}, (t) => 9 * (1 - t * t), (t) => 7 * (1 - t * t), () => 0, 60, 720);

describe('the grid in a specimen\'s frame', () => {
  it('its points by name and order: the front, the back, the two ends of the rows, the top and the bottom', () => {
    const R = 5, C = 4;
    const names = gridOf(EGG, PLAIN, R, C).map(nameOf);
    const face = (set: string) => Array.from({ length: R * C }, (_, k) => `${set}_${Math.floor(k / C) + 1}_${(k % C) + 1}`);
    const run = (set: string, n: number) => Array.from({ length: n }, (_, k) => `${set}_${k + 1}`);
    expect(names).toEqual([...face('front'), ...face('back'), ...run('outline_left', R), ...run('outline_right', R), ...run('outline_top', C), ...run('outline_bottom', C)]);
    expect(names).toHaveLength(frameGridTotal(R, C));
    expect(frameGridTotal(16, 16)).toBe(576);
    expect(FRAME_GRID_PARAMETERS).toEqual({ MIN: 4, MAX: 50 });
  });

  it('on an ellipsoid whose faces are unlike: rows from below, columns from the left, each point where the formula puts it', () => {
    const R = 9, C = 7, near = 0.005 * EGG_S;
    const at = byName(gridOf(EGG, PLAIN, R, C));
    const half = (y: number) => 18 * Math.sqrt(1 - (y / 36) ** 2);
    const rowAt = (i: number) => -36 + (72 * i) / (R + 1), colAt = (i: number, j: number) => half(rowAt(i)) * (-1 + (2 * j) / (C + 1));
    for (let i = 1; i <= R; i++) {
      for (let j = 1; j <= C; j++) {
        const x = colAt(i, j), y = rowAt(i), rise = Math.sqrt(1 - (y / 36) ** 2 - (x / 18) ** 2);
        expect(gap(at.get(`front_${i}_${j}`)!, [x, y, 9 * rise])).toBeLessThan(near);
        expect(gap(at.get(`back_${i}_${j}`)!, [x, y, -5.4 * rise])).toBeLessThan(near);
      }
      expect(gap(at.get(`outline_left_${i}`)!, [-half(rowAt(i)), rowAt(i), 0])).toBeLessThan(near);
      expect(gap(at.get(`outline_right_${i}`)!, [half(rowAt(i)), rowAt(i), 0])).toBeLessThan(near);
    }
    for (let j = 1; j <= C; j++) {
      const top = colAt(R, j), bottom = colAt(1, j);
      expect(gap(at.get(`outline_top_${j}`)!, [top, 36 * Math.sqrt(1 - (top / 18) ** 2), 0])).toBeLessThan(near);
      expect(gap(at.get(`outline_bottom_${j}`)!, [bottom, -36 * Math.sqrt(1 - (bottom / 18) ** 2), 0])).toBeLessThan(near);
    }
  });

  it('on a cleaver: evenly along its straight end, which a slight turn moves only slightly', () => {
    const R = 16, C = 8;
    const tops = (deg: number) => gridOf(CLEAVER, rotateFrame(PLAIN, deg), R, C).filter((p) => p.set === 'outline_top').map((p) => p.point!);
    const straight = tops(0);
    straight.forEach((p, j) => {
      expect(p[1]).toBeCloseTo(50, 3);
      expect(p[0]).toBeCloseTo(-30 + (60 * (j + 1)) / (C + 1), 2);
    });
    // turned by half a degree either way, where the one highest point of the edge would go from one corner to the other
    const highest = (deg: number) => {
      const { y } = frameAxes(rotateFrame(PLAIN, deg));
      let best = -Infinity, at = 0;
      for (let v = 0; 3 * v < CLEAVER.positions.length; v++) {
        const h = CLEAVER.positions[3 * v] * y[0] + CLEAVER.positions[3 * v + 1] * y[1] + CLEAVER.positions[3 * v + 2] * y[2];
        if (h > best) [best, at] = [h, CLEAVER.positions[3 * v]];
      }
      return at;
    };
    expect(Math.abs(highest(0.5) - highest(-0.5))).toBeGreaterThan(55);
    for (const deg of [-0.5, 0.5]) tops(deg).forEach((p, j) => expect(gap(p, straight[j])).toBeLessThan(1));
  });

  it('go with the model: moved, turned and larger the same points, to a ten-thousandth of its size', () => {
    const R = 12, C = 11;
    for (const m of [EGG, CLEAVER, domedHandaxe(16, 13)]) {
      const here = gridOf(m, PLAIN, R, C);
      const move = rigid([1, 2, 3], 71, [40, -25, 8]), k = 3;
      const f = (p: Vec3) => move(p.map((v) => k * v) as Vec3);
      const o = f([0, 0, 0]);
      const dir = (a: Vec3) => { const b = f(a); return b.map((v, i) => (v - o[i]) / k) as Vec3; };
      const there = gridOf(mapped(m, f), frameMatrix({ x: dir([1, 0, 0]), y: dir([0, 1, 0]), z: dir([0, 0, 1]), origin: o }), R, C);
      expect(there.map(nameOf)).toEqual(here.map(nameOf));
      here.forEach((p, i) => expect(gap(f(p.point!), there[i].point!)).toBeLessThan(1e-4 * k * EGG_S));
    }
  });

  it('turned over the front is the back and left is right; upside down the first row is the last and left is right', () => {
    const R = 6, C = 5;
    const at = byName(gridOf(EGG, PLAIN, R, C)), over = byName(gridOf(EGG, flipFrame(PLAIN), R, C)), down = byName(gridOf(EGG, rotateFrame(PLAIN, 180), R, C));
    const same = (a: Vec3 | null | undefined, b: Vec3 | null | undefined) => expect(gap(a!, b!)).toBeLessThan(1e-4 * EGG_S);
    for (let j = 1; j <= C; j++) {
      for (let i = 1; i <= R; i++) {
        same(over.get(`front_${i}_${j}`), at.get(`back_${i}_${C + 1 - j}`));
        same(over.get(`back_${i}_${j}`), at.get(`front_${i}_${C + 1 - j}`));
        same(down.get(`front_${i}_${j}`), at.get(`front_${R + 1 - i}_${C + 1 - j}`));
        same(down.get(`back_${i}_${j}`), at.get(`back_${R + 1 - i}_${C + 1 - j}`));
        same(over.get(`outline_left_${i}`), at.get(`outline_right_${i}`));
        same(down.get(`outline_left_${i}`), at.get(`outline_right_${R + 1 - i}`));
      }
      same(over.get(`outline_top_${j}`), at.get(`outline_top_${C + 1 - j}`));
      same(down.get(`outline_top_${j}`), at.get(`outline_bottom_${C + 1 - j}`));
      same(down.get(`outline_bottom_${j}`), at.get(`outline_top_${C + 1 - j}`));
    }
  });

  it('a model with a hole in its front lacks the points there and has the others', () => {
    // (the triangles within 8 of the middle of the front are gone)
    const kept: number[] = [];
    for (let t = 0; t < EGG.index.length; t += 3) {
      const c = [0, 1, 2].map((k) => [0, 1, 2].reduce((s, v) => s + EGG.positions[3 * EGG.index[t + v] + k], 0) / 3);
      if (!(c[2] > 0 && Math.hypot(c[0], c[1]) < 8)) kept.push(EGG.index[t], EGG.index[t + 1], EGG.index[t + 2]);
    }
    const holed: Mesh = { positions: EGG.positions, index: Uint32Array.from(kept) };
    const whole = gridOf(EGG, PLAIN, 15, 15), some = gridOf(holed, PLAIN, 15, 15);
    const gone = some.filter((p) => !p.point);
    expect(gone.length).toBeGreaterThan(4);
    expect(new Set(gone.map((p) => p.set))).toEqual(new Set(['front']));
    whole.forEach((p, i) => {
      if (some[i].point) expect(gap(p.point!, some[i].point!)).toBeLessThan(1e-6);
      else expect(Math.hypot(p.point![0], p.point![1])).toBeLessThan(9);
    });
    // which the result tells by part, with how many
    const s = core(PLAIN, { rows: 15, cols: 15 });
    const r = gmPoints(s.state, { positions: holed.positions, index: holed.index, platformFaces: null });
    expect(r.complete).toBe(false);
    expect(r.details).toEqual([{ code: 'front_miss', name: '', n: gone.length }]);
    expect(r.rows).toHaveLength(frameGridTotal(15, 15));
    expect(r.rows.filter((x) => x.missing)).toHaveLength(gone.length);
  });
});

/** A core that goes by the grid, with a frame or without. */
function core(matrix: readonly number[] | null, coreGrid = { rows: 16, cols: 16 }, id = 'K1'): ProjectStore {
  const s = new ProjectStore(emptyProject());
  setSpecimenType(s, 'core');
  updateSpecimen(s, { id });
  if (matrix) updateSpecimen(s, { frame: { matrix: [...matrix], source: 'model', checked: true } as SpecimenFrame });
  setGmConfig(s, { coreMethod: 'grid', coreGrid });
  return s;
}
const pointsOf = (s: ProjectStore, m: Mesh): GmResult => gmPoints(s.state, { positions: m.positions, index: m.index, platformFaces: null });

describe('a core by the grid', () => {
  it('needs its frame and nothing else; every point is a fixed one of a set', () => {
    const none = core(null);
    expect(pointsOf(none, EGG)).toMatchObject({ method: 'grid', complete: false, missing: ['no_frame'], rows: [] });
    const s = core(PLAIN);
    const r = pointsOf(s, EGG);
    expect(r).toMatchObject({ method: 'grid', complete: true, missing: [], curves: [], surfaces: [] });
    expect(r.rows).toHaveLength(576);
    expect(gmTotal(s.state.gm, 'core')).toBe(576);
    expect(new Set(r.rows.map((x) => x.kind))).toEqual(new Set(['fixed']));
    expect(r.rows.map((x) => x.index)).toEqual(Array.from({ length: 576 }, (_, k) => k + 1));
    expect(r.rows[17]).toMatchObject({ name: 'front_2_2', setId: 'front', row: 2, col: 2 });
    // the lists and a template are not asked for, and stay
    setGmConfig(s, { landmarks: [{ on: true, name: 'tip' }], patches: [{ on: true, regionType: 'scar', count: 50 }] });
    expect(pointsOf(s, EGG)).toEqual(r);
    expect(s.state.gm.landmarks).toHaveLength(1);
  });

  it('the pairs left and right: the ends of each row, the columns of each row, the top and the bottom; an odd middle column has none', () => {
    for (const cols of [6, 7]) {
      const rows = 5;
      const s = core(PLAIN, { rows, cols });
      const r = pointsOf(s, EGG);
      const pairs = gmLandPairs(r, s.state.gm);
      const half = Math.floor(cols / 2);
      expect(pairs).toHaveLength(2 * rows * half + rows + 2 * half);
      const used = new Set(pairs.flat());
      expect(used.size).toBe(2 * pairs.length);
      expect(r.rows.filter((x) => !used.has(x.index)).map((x) => x.col)).toEqual(cols % 2 ? new Array(2 * rows + 2).fill(half + 1) : []);
      for (const [l, right] of pairs) {
        const p = r.rows[l - 1], q = r.rows[right - 1];
        expect(p.point[0]).toBeLessThan(q.point[0]);
        expect(p.row).toBe(q.row);
        // (the egg is the same left and right)
        [-q.point[0], q.point[1], q.point[2]].forEach((v, k) => expect(Math.abs(p.point[k] - v)).toBeLessThan(1e-3));
      }
    }
  });

  it('its files: the row and the column, one of them empty on the outline; nothing slides', () => {
    const s = core(PLAIN, { rows: 4, cols: 5 });
    const r = pointsOf(s, EGG);
    const lines = gmLandmarksCsv(s.state, r, { excelBom: false }).trim().split('\n').map((l) => l.split(','));
    expect(lines[0]).toEqual(['specimen_id', 'index', 'name', 'kind', 'set_id', 'x', 'y', 'z', 'row', 'col']);
    expect(lines).toHaveLength(1 + frameGridTotal(4, 5));
    const cell = new Map(lines.slice(1).map((l) => [l[2], l]));
    expect(cell.get('back_3_5')!.filter((_, k) => k < 5 || k > 7)).toEqual(['K1', '35', 'back_3_5', 'fixed', 'back', '3', '5']);
    expect(cell.get('outline_left_2')!.slice(-2)).toEqual(['2', '']);
    expect(cell.get('outline_top_4')!.slice(-2)).toEqual(['', '4']);
    expect(gmCurvesCsv(r).trim().split('\n')).toHaveLength(1);
    expect(gmSurfacesCsv(r).trim().split('\n')).toHaveLength(1);
    expect(gmLandPairsCsv(r, s.state.gm).trim().split('\n')).toHaveLength(1 + 2 * 4 * 2 + 4 + 2 * 2);
    expect(landmarksTps(s.state, r).split('\n')[0]).toBe(`LM3=${frameGridTotal(4, 5)}`);
  });

  it('a folder: those with a frame, under one numbering; one without is named; one with a hole keeps its rows', () => {
    const grid = { rows: 15, cols: 15 };
    const kept: number[] = [];
    for (let t = 0; t < EGG.index.length; t += 3) if (![0, 1, 2].every((v) => EGG.positions[3 * EGG.index[t + v] + 2] < -5)) kept.push(EGG.index[t], EGG.index[t + 1], EGG.index[t + 2]);
    const holed: Mesh = { positions: EGG.positions, index: Uint32Array.from(kept) };
    const spec = (id: string, s: ProjectStore, m: Mesh): BatchSpecimen => ({ file: `${id}.ply`, state: s.state, measurements: null, gm: { config: s.state.gm, ...pointsOf(s, m) } }) as unknown as BatchSpecimen;
    const out = gmOutputs([spec('a', core(PLAIN, grid, 'a'), EGG), spec('b', core(null, grid, 'b'), EGG), spec('c', core(PLAIN, grid, 'c'), holed)], { excelBom: false });
    expect(out.skipped.map((x) => [x.id, x.missing])).toEqual([['b', ['no_frame']]]);
    expect(out.incomplete.map((x) => [x.id, x.missing])).toEqual([['c', ['back_miss']]]);
    const n = frameGridTotal(15, 15);
    const table = out.files.find((f) => f.suffix === 'gm_landmarks.csv')!;
    const rows = table.text.trim().split('\n').slice(1).map((l) => l.split(','));
    expect(rows).toHaveLength(2 * n);
    expect(rows.slice(0, n).every((l, i) => l[0] === 'a' && rows[n + i][0] === 'c')).toBe(true);
    expect(out.files.map((f) => f.suffix)).toEqual(['gm_landmarks.csv', 'gm_land_pairs.csv']);
    expect(gmExpected([core(PLAIN, grid, 'a'), core(null, grid, 'b'), core(PLAIN, grid, 'c')].map((s) => s.state), core(PLAIN, grid).state.gm)).toEqual({ points: n, specimens: 2 });
  });

  it('the upper end of a round one by an arrow: the rows go with it', () => {
    const matrix = frameWithVertical(PLAIN, [12, 0, 3]);
    const r = pointsOf(core(matrix), EGG);
    const mean = (set: string) => { const p = r.rows.filter((x) => x.setId === set); return p.reduce((s, x) => s + x.point[0], 0) / p.length; };
    expect(mean('outline_top')).toBeGreaterThan(5);
    expect(mean('outline_bottom')).toBeLessThan(-5);
  });
});
