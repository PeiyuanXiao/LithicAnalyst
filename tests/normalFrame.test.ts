import { describe, expect, it } from 'vitest';
import { meshTopology, vertexPca } from '../src/compute/meshGeometry';
import { seeded } from '../src/compute/gmTemplate';
import { evidenceAlong, frameEvidence, NORMAL_FRAME, normalTensorFrame, normalTensorFrameSteps, vertexPlaneFrame } from '../src/compute/normalFrame';
import { computePlane } from '../src/compute/planes';
import { runSync } from '../src/compute/steps';
import { addPlane } from '../src/core/actions';
import { frameAxes } from '../src/core/frame';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { box, curvedBlade, domedHandaxe, ellipsoid, halfCone, lathe, mapped, rigid, roughened, twoFaced, welded, type Mesh } from './meshes';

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
      expect(g.evidence.centroid).toBe(f.evidence.centroid);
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
      expect(f.evidence.centroid).toBe('volume');
      expect(f.y[1]).toBeGreaterThan(0.95);
      expect(f.z[2]).toBeGreaterThan(0.95);
      expect(f.evidence.below).toBeGreaterThan(0.1);
      expect(f.evidence.convexity).toBeGreaterThan(NORMAL_FRAME.CONVEXITY_SMALL);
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
      expect(frameOf(shape)).toMatchObject({ evidence: { centroid: 'volume' }, tie: { y: false } });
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
    expect(f.evidence.below).toBeCloseTo(0.25, 3);
  });

  it('falls back to the centroid of the surface on an open mesh, still the same however it lies', () => {
    // the half cone without its base
    const open = part(halfCone(10, 10, 40), (p) => p[1] > 1e-3);
    expect(closed(open)).toBe(false);
    const f = frameOf(open);
    expect(f.evidence.centroid).toBe('surface');
    expect(f.y[1]).toBeGreaterThan(0.95);
    expect(f.z[2]).toBeGreaterThan(0.95);
    carriedAlong(open);
    // a cone without its base: the centroid of its surface a third of the way up (its volume's: a quarter)
    const g = frameOf(part(ellipticCone(8, 2, 40), (p) => p[1] > 1e-3));
    expect(g.evidence.centroid).toBe('surface');
    expect(g.evidence.below).toBeCloseTo(1 / 2 - 1 / 3, 3);
  });

  it('runs in slices, and gives nothing for a surface without area', () => {
    const m = box([10, 6, 2], 2);
    const steps = normalTensorFrameSteps(m.positions, m.index, true);
    expect(runSync(steps)).toEqual(normalTensorFrame(m.positions, m.index, true));
    expect(normalTensorFrame(new Float32Array(9), new Uint32Array([0, 1, 2]), false)).toBeNull();
  });
});

describe('which face is the more convex', () => {
  const AXES = { x: [1, 0, 0] as Vec3, y: [0, 1, 0] as Vec3, z: [0, 0, 1] as Vec3 };
  const of = (m: Mesh, axes = AXES) => frameEvidence(m.positions, m.index, axes, closed(m))!;
  /** Standard deviations of the roughness on the front and on the back, mm. */
  const ROUGH = [[0, 0], [0.03, 0.1], [0.05, 0.15], [0.05, 0.25]];
  /** The rule of before: the area facing +Z less the area facing −Z, as a share of the whole. */
  const facing = (m: Mesh) => {
    let [up, all] = [0, 0];
    for (let i = 0; i < m.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [0, 1, 2].map((d) => m.positions[3 * m.index[i + k] + d]) as Vec3);
      const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      up += Math.sign(n[2]) * Math.hypot(...n);
      all += Math.hypot(...n);
    }
    return up / all;
  };

  it('is told by their shape, however rough either of them is; by their areas it would come out wrong', () => {
    let wrong = 0;
    for (const [k, shape] of [domedHandaxe(16, 13), domedHandaxe(14, 13), curvedBlade()].entries())
      for (const [j, [up, down]] of ROUGH.entries())
        for (const seed of j ? [1, 2] : [1]) {
          const m = roughened(shape, up, down, seeded(100 * k + 10 * j + seed));
          expect(closed(m)).toBe(true);
          const f = frameOf(m);
          expect(f.z[2]).toBeGreaterThan(0.99);
          expect(f.tie.z).toBe(false);
          if (facing(m) < 0) wrong++;
        }
    // all of the rough ones
    expect(wrong).toBe(18);
  }, 30_000);

  it('comes to what the reference script finds, to the last digits', () => {
    // (Claude outputs/34m-参考/正面-凸度-参考.py on the same meshes; their triangles are smaller than a cell)
    expect(of(domedHandaxe(16, 13)).convexity).toBeCloseTo(0.018386475740637055, 9);
    expect(of(domedHandaxe(14, 13)).convexity).toBeCloseTo(0.005862945352847377, 9);
  });

  it('a mesh of large triangles comes out as the same shape in small ones: a wedge with a ridge along its front', () => {
    // a roof 6 high over a base 40 × 60 that is 2 thick: its two slopes against the flat back
    const roof = (cut: number): Mesh => {
      const at = (x: number, y: number): Vec3 => [x, y, 2 + 6 * (1 - Math.abs(x) / 20)];
      const tris: Array<[Vec3, Vec3, Vec3]> = [];
      const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => tris.push([a, b, c], [a, c, d]);
      const xs = Array.from({ length: 2 * cut + 1 }, (_, i) => -20 + (20 * i) / cut), ys = Array.from({ length: 3 * cut + 1 }, (_, i) => -30 + (20 * i) / cut);
      for (let i = 0; i < xs.length - 1; i++) {
        for (let j = 0; j < ys.length - 1; j++) {
          quad(at(xs[i], ys[j]), at(xs[i + 1], ys[j]), at(xs[i + 1], ys[j + 1]), at(xs[i], ys[j + 1]));
          quad([xs[i], ys[j], 0], [xs[i], ys[j + 1], 0], [xs[i + 1], ys[j + 1], 0], [xs[i + 1], ys[j], 0]);
        }
        for (const [y, s] of [[-30, 1], [30, -1]]) {
          const [a, b] = s > 0 ? [i, i + 1] : [i + 1, i];
          quad([xs[a], y, 0], [xs[b], y, 0], at(xs[b], y), at(xs[a], y));
        }
      }
      for (let j = 0; j < ys.length - 1; j++) {
        quad([20, ys[j], 0], [20, ys[j + 1], 0], at(20, ys[j + 1]), at(20, ys[j]));
        quad([-20, ys[j + 1], 0], [-20, ys[j], 0], at(-20, ys[j]), at(-20, ys[j + 1]));
      }
      return welded(tris);
    };
    const [coarse, fine] = [roof(1), roof(40)];
    expect(closed(coarse) && closed(fine)).toBe(true);
    // slopes of 0.3 against 0: √1.09 to 1, but for the one cell in 40 at the ridge
    const want = (Math.sqrt(1.09) - 1) / (Math.sqrt(1.09) + 1);
    for (const m of [coarse, fine]) expect(of(m).convexity).toBeCloseTo(want, 2);
    expect(of(coarse).convexity).toBeCloseTo(of(fine).convexity!, 2);
    expect(frameOf(coarse).z[2]).toBeCloseTo(1, 6);
  });

  it('two faces alike: the rule of a tie', () => {
    for (const m of [domedHandaxe(13, 13), ellipsoid(20, 40, 10), box([60, 8, 3], 4)]) {
      const f = frameOf(m);
      expect(Math.abs(of(m).convexity!)).toBeLessThan(NORMAL_FRAME.CONVEXITY_TIE);
      expect(f.tie.z).toBe(true);
      expect(f.z.find((c) => Math.abs(c) > NORMAL_FRAME.COMPONENT)!).toBeGreaterThan(0);
    }
  });

  it('is the same moved and ten times as large; turned over or upside down only the signs change', () => {
    const m = roughened(domedHandaxe(16, 13), 0.03, 0.1, seeded(5));
    const e = of(m);
    for (const [axis, deg, t] of MOVES)
      for (const k of [1, 10]) {
        const move = rigid(axis, deg, t), o = move([0, 0, 0]);
        const turn = (v: Vec3) => move(v).map((x, i) => x - o[i]) as Vec3;
        const g = of(mapped(m, (p) => move(p).map((x) => k * x) as Vec3), { x: turn(AXES.x), y: turn(AXES.y), z: turn(AXES.z) });
        expect(g.convexity).toBeCloseTo(e.convexity!, 6);
        expect(g.below).toBeCloseTo(e.below, 6);
      }
    for (const [y, z] of [[1, -1], [-1, 1], [-1, -1]]) {
      const axes = { x: [y * z, 0, 0] as Vec3, y: [0, y, 0] as Vec3, z: [0, 0, z] as Vec3 };
      expect(of(m, axes)).toMatchObject({ convexity: z * e.convexity!, below: y * e.below });
      expect(evidenceAlong(AXES, e, axes)).toMatchObject({ convexity: z * e.convexity!, below: y * e.below });
    }
    expect(evidenceAlong(AXES, e, { ...AXES, y: [0.01, Math.sqrt(1 - 1e-4), 0] })).toBeNull();
  });

  it('an open mesh too, its cells by its box; of one face alone there is nothing to compare', () => {
    const whole = domedHandaxe(16, 13);
    // (a hole of 10 mm in its back)
    const open = part(whole, (p) => p[2] > 0 || Math.hypot(p[0], p[1]) > 5);
    expect(closed(open)).toBe(false);
    expect(of(open).convexity).toBeCloseTo(of(whole).convexity!, 2);
    expect(frameOf(open).z[2]).toBeGreaterThan(0.99);
    const front = part(twoFaced((f) => [30 * Math.cos(f), 50 * Math.sin(f)], (t) => 9 * (1 - t * t), () => 0), (p) => p[2] > 1e-6);
    expect(of(front).convexity).toBeNull();
    // the side it has is the front
    expect(frameOf(front).z[2]).toBeGreaterThan(0.99);
  });
});

describe('the frame of the plane fitted to all the vertices', () => {
  const at = (m: Mesh) => vertexPlaneFrame(m.positions, m.index, vertexPca(m.positions), closed(m))!.matrix;

  it('is that plane’s own, with the more convex face toward the viewer', () => {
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

  it('says what it rests on, along the frame as it is', () => {
    const m = domedHandaxe(16, 13);
    for (const shape of [m, mapped(m, rigid([1, 0, 0], 180, [0, 0, 0]))]) {
      const { matrix, evidence } = vertexPlaneFrame(shape.positions, shape.index, vertexPca(shape.positions), true)!;
      expect(evidence.convexity).toBeGreaterThan(0.015);
      expect(evidence).toEqual(expect.objectContaining({ centroid: 'volume' }));
      const again = frameEvidence(shape.positions, shape.index, frameAxes(matrix), true)!;
      expect(again.convexity).toBeCloseTo(evidence.convexity!, 12);
      expect(again.below).toBeCloseTo(evidence.below, 12);
    }
  });

  it('both faces as convex: the first component that is not zero is positive', () => {
    expect(frameAxes(at(box([10, 6, 2], 4))).z.map((x) => Math.round(x * 1e6) / 1e6 + 0)).toEqual([0, 0, 1]);
    const f = frameAxes(at(mapped(box([10, 6, 2], 4), rigid([0, 1, 0], -120, [3, 4, 5]))));
    expect(f.z[0]).toBeGreaterThan(0);
    expect(vertexPlaneFrame(new Float32Array(9), Uint32Array.from([0, 1, 2]), vertexPca(new Float32Array(9)), false)).toBeNull();
  });
});
