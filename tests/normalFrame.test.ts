import { describe, expect, it } from 'vitest';
import { meshTopology, vertexPca } from '../src/compute/meshGeometry';
import { NORMAL_FRAME, normalTensorFrame, normalTensorFrameSteps, vertexPlaneFrame } from '../src/compute/normalFrame';
import { computePlane } from '../src/compute/planes';
import { runSync } from '../src/compute/steps';
import { addPlane } from '../src/core/actions';
import { frameAxes } from '../src/core/frame';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { box, halfCone, lathe, mapped, rigid, welded, type Mesh } from './meshes';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Half an ellipsoid: the dome toward +Z (semi-axes a, b, c), the flat face at z = 0. */
const halfEllipsoid = (a: number, b: number, c: number) =>
  welded(lathe([0, 0, c], (t, f) => [a * Math.sin((t * Math.PI) / 2) * Math.cos(f), b * Math.sin((t * Math.PI) / 2) * Math.sin(f), c * Math.cos((t * Math.PI) / 2)], [0, 0, 0], 0, 2 * Math.PI, 32, 96));

/** An elliptic cone, its point at y = h, its base (semi-axes a along X, c along Z) at y = 0. */
const ellipticCone = (a: number, c: number, h: number) => welded(lathe([0, h, 0], (t, f) => [a * t * Math.cos(f), h * (1 - t), c * t * Math.sin(f)], [0, 0, 0], 0, 2 * Math.PI, 24, 96));

/** A drop turned about Y: a ball below, drawn out to a point above. */
const teardrop = (): Mesh => welded(lathe([0, 30, 0], (t, f) => {
  const y = 30 - 40 * t;
  const r = t < 0.6 ? (t / 0.6) ** 1.5 * 9 : 9 * Math.sqrt(Math.max(0, 1 - ((t - 0.6) / 0.41) ** 2));
  return [r * Math.cos(f), y, 0.7 * r * Math.sin(f)];
}, [0, -10, 0], 0, 2 * Math.PI, 40, 96));

/** The same surface with its triangles wound the other way. */
const reversed = (m: Mesh): Mesh => ({ positions: m.positions, index: m.index.map((_, i) => m.index[i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1]) });

/** The triangles whose centroid `keep` holds of. */
function part(m: Mesh, keep: (p: Vec3) => boolean): Mesh {
  const index: number[] = [];
  for (let i = 0; i < m.index.length; i += 3) {
    const c = [0, 1, 2].map((k) => (m.positions[3 * m.index[i] + k] + m.positions[3 * m.index[i + 1] + k] + m.positions[3 * m.index[i + 2] + k]) / 3) as Vec3;
    if (keep(c)) index.push(m.index[i], m.index[i + 1], m.index[i + 2]);
  }
  return { positions: m.positions, index: Uint32Array.from(index) };
}

const closed = (m: Mesh) => meshTopology(m.index, m.positions.length / 3).closed;
const frameOf = (m: Mesh) => normalTensorFrame(m.positions, m.index, closed(m))!;
const parallel = (a: Vec3, b: Vec3) => expect(Math.abs(dot(a, b))).toBeCloseTo(1, 5);

const MOVES: Array<[Vec3, number, Vec3]> = [
  [[1, 2, 3], 37, [5, -4, 100]],
  [[-2, 0.5, 1], 123, [-30, 0, 2]],
  [[1, 0, 0], 180, [0, 0, 0]],
  [[0, 1, 0], 180, [0, 0, 0]],
  [[1, 1, 0], 70, [100, 200, -50]],
  [[0.3, -1, 2], 200, [-1, 2, 3]],
];

/** However the shape lies, and whichever way its triangles are wound, its frame is the same, carried along. */
function carriedAlong(shape: Mesh): void {
  const f = frameOf(shape);
  expect(f.tie).toEqual({ y: false, z: false });
  for (const [axis, deg, t] of MOVES) {
    const move = rigid(axis, deg, t);
    const o = move([0, 0, 0]);
    const turn = (v: Vec3): Vec3 => {
      const p = move(v);
      return [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    };
    const lying = mapped(shape, move);
    for (const g of [frameOf(lying), frameOf(reversed(lying))]) {
      expect(g.centroid).toBe(f.centroid);
      for (const k of ['x', 'y', 'z'] as const) {
        const want = turn(f[k]);
        for (let i = 0; i < 3; i++) expect(g[k][i]).toBeCloseTo(want[i], 4);
      }
    }
  }
}

describe('orientation by the surface normals', () => {
  it('lays a 10 × 6 × 2 box, however it lies, with Y along its length, X its width and Z its thickness', () => {
    const plain = frameOf(box([10, 6, 2], 3));
    // eigenvalues: the faces' areas, twice over (along Z, X, Y)
    expect(plain.values[0]).toBeCloseTo(120, 3);
    expect(plain.values[1]).toBeCloseTo(40, 3);
    expect(plain.values[2]).toBeCloseTo(24, 3);
    for (const [axis, deg, t] of MOVES) {
      const move = rigid(axis, deg, t);
      const turn = (v: Vec3) => {
        const o = move([0, 0, 0]);
        const p = move(v);
        return [p[0] - o[0], p[1] - o[1], p[2] - o[2]] as Vec3;
      };
      const f = frameOf(mapped(box([10, 6, 2], 3), move));
      parallel(f.y, turn([1, 0, 0]));
      parallel(f.x, turn([0, 1, 0]));
      parallel(f.z, turn([0, 0, 1]));
      // right-handed, unit
      expect(dot(cross(f.x, f.y), f.z)).toBeCloseTo(1, 9);
    }
  });

  it('decides a symmetric box by the rule of a tie, the same every time', () => {
    for (const [axis, deg, t] of MOVES) {
      const m = mapped(box([60, 8, 3], 4), rigid(axis, deg, t));
      const f = frameOf(m);
      expect(f.tie).toEqual({ y: true, z: true });
      for (const v of [f.y, f.z]) expect(v.find((c) => Math.abs(c) > NORMAL_FRAME.COMPONENT)!).toBeGreaterThan(0);
      expect(frameOf(m)).toEqual(f);
      // the way the triangles are wound is not the shape's
      const r = frameOf(reversed(m));
      for (const k of ['x', 'y', 'z'] as const) for (let i = 0; i < 3; i++) expect(r[k][i]).toBeCloseTo(f[k][i], 9);
    }
  });

  it('turns a half cone with its curved face toward the viewer and its tip up', () => {
    for (const [a, c, h] of [[10, 10, 40], [8, 3, 40], [9, 5, 45]]) {
      const shape = halfCone(a, c, h);
      expect(closed(shape)).toBe(true);
      const f = frameOf(shape);
      expect(f.centroid).toBe('volume');
      expect(f.y[1]).toBeGreaterThan(0.95);
      expect(f.z[2]).toBeGreaterThan(0.95);
      expect(f.below).toBeGreaterThan(0.1);
      expect(f.facing).toBeGreaterThan(NORMAL_FRAME.AREA_TIE);
      carriedAlong(shape);
    }
  });

  it('turns a flat-based half ellipsoid with its dome toward the viewer', () => {
    const shape = halfEllipsoid(20, 12, 5);
    expect(closed(shape)).toBe(true);
    const f = frameOf(shape);
    expect(f.z[2]).toBeGreaterThan(0.999);
    expect(f.tie.z).toBe(false);
    // the length along X, its centroid in the middle: the rule puts its first component positive
    expect(f.y[0]).toBeGreaterThan(0.999);
    expect(f.tie.y).toBe(true);
    for (const [axis, deg, t] of MOVES) {
      const move = rigid(axis, deg, t);
      const o = move([0, 0, 0]), p = move([0, 0, 1]);
      expect(dot(frameOf(mapped(shape, move)).z, [p[0] - o[0], p[1] - o[1], p[2] - o[2]])).toBeGreaterThan(0.999);
    }
  });

  it('puts the narrow end up: the tip of a cone, the point of a drop', () => {
    for (const shape of [ellipticCone(8, 2, 40), teardrop()]) {
      expect(closed(shape)).toBe(true);
      expect(frameOf(shape)).toMatchObject({ centroid: 'volume', tie: { y: false } });
      for (const [axis, deg, t] of [[[0, 0, 1], 0, [0, 0, 0]] as [Vec3, number, Vec3], ...MOVES]) {
        const move = rigid(axis, deg, t);
        const o = move([0, 0, 0]), p = move([0, 1, 0]);
        expect(dot(frameOf(mapped(shape, move)).y, [p[0] - o[0], p[1] - o[1], p[2] - o[2]])).toBeGreaterThan(0.999);
      }
    }
  });

  it('takes the centroid of the volume, not of the vertices: a finely meshed tip does not turn it over', () => {
    // the same cone with its rings crowded toward the point
    const h = 40;
    const dense = welded(lathe([0, h, 0], (t, f) => [8 * t ** 2 * Math.cos(f), h * (1 - t ** 2), 2 * t ** 2 * Math.sin(f)], [0, 0, 0], 0, 2 * Math.PI, 40, 96));
    const f = frameOf(dense);
    expect(f.y[1]).toBeGreaterThan(0.999);
    // a cone's centroid is a quarter of its height above the base
    expect(f.below).toBeCloseTo(0.25, 3);
  });

  it('falls back to the centroid of the surface on an open mesh, still the same however it lies', () => {
    // the half cone without its base
    const open = part(halfCone(10, 10, 40), (p) => p[1] > 1e-3);
    expect(closed(open)).toBe(false);
    const f = frameOf(open);
    expect(f.centroid).toBe('surface');
    expect(f.y[1]).toBeGreaterThan(0.95);
    expect(f.z[2]).toBeGreaterThan(0.95);
    carriedAlong(open);
    // a cone without its base: the centroid of its surface a third of the way up (its volume's: a quarter)
    const g = frameOf(part(ellipticCone(8, 2, 40), (p) => p[1] > 1e-3));
    expect(g.centroid).toBe('surface');
    expect(g.below).toBeCloseTo(1 / 2 - 1 / 3, 3);
  });

  it('runs in slices, and gives nothing for a surface without area', () => {
    const m = box([10, 6, 2], 2);
    const steps = normalTensorFrameSteps(m.positions, m.index, true);
    expect(runSync(steps)).toEqual(normalTensorFrame(m.positions, m.index, true));
    expect(normalTensorFrame(new Float32Array(9), new Uint32Array([0, 1, 2]), false)).toBeNull();
  });
});

describe('the frame of the plane fitted to all the vertices', () => {
  const at = (m: Mesh) => vertexPlaneFrame(m.positions, m.index, vertexPca(m.positions))!;

  it('is that plane’s own, with the side of more area toward the viewer', () => {
    const m = halfEllipsoid(20, 12, 5), f = frameAxes(at(m)), pca = vertexPca(m.positions);
    // the dome, and X along the longest axis (its largest component positive), the origin at the vertices' mean
    f.z.forEach((x, k) => expect(x).toBeCloseTo([0, 0, 1][k], 5));
    f.x.forEach((x, k) => expect(x).toBeCloseTo([1, 0, 0][k], 5));
    f.origin.forEach((x, k) => expect(x).toBeCloseTo(pca.mean[k], 9));
    const s = new ProjectStore(emptyProject());
    for (const up of [[0, 0, 1], [0, 0, -1]] as Vec3[]) {
      const own = computePlane(addPlane(s, { method: 'all_vertices' }, up), s.state, pca).matrix!;
      if (up[2] > 0) own.forEach((x, i) => expect(at(m)[i]).toBeCloseTo(x, 9));
      else expect(own[10]).toBeCloseTo(-1, 5);
    }
    // the same triangles wound the other way
    at(reversed(m)).forEach((x, i) => expect(x).toBeCloseTo(at(m)[i], 9));
  });

  it('its Z goes along with the model, however it lies', () => {
    const m = halfEllipsoid(20, 12, 5);
    for (const [axis, deg, t] of MOVES) {
      const move = rigid(axis, deg, t), o = move([0, 0, 0]), z = move([0, 0, 1]).map((x, k) => x - o[k]);
      frameAxes(at(mapped(m, move))).z.forEach((x, k) => expect(x).toBeCloseTo(z[k], 4));
    }
  });

  it('as much area on both sides: the first component that is not zero is positive', () => {
    expect(frameAxes(at(box([10, 6, 2], 4))).z.map((x) => Math.round(x * 1e6) / 1e6 + 0)).toEqual([0, 0, 1]);
    const f = frameAxes(at(mapped(box([10, 6, 2], 4), rigid([0, 1, 0], -120, [3, 4, 5]))));
    expect(f.z[0]).toBeGreaterThan(0);
    expect(vertexPlaneFrame(new Float32Array(9), Uint32Array.from([0, 1, 2]), vertexPca(new Float32Array(9)))).toBeNull();
  });
});
