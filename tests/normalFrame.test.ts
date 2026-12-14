import { describe, expect, it } from 'vitest';
import { NORMAL_FRAME, normalTensorFrame, normalTensorFrameSteps } from '../src/compute/normalFrame';
import { runSync } from '../src/compute/steps';
import type { Vec3 } from '../src/core/types';
import { box, mapped, rigid, type Mesh } from './meshes';

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** A triangle soup (each triangle its own three vertices): what the frame takes needs no welding. */
function soup(tris: Array<[Vec3, Vec3, Vec3]>): Mesh {
  return { positions: new Float32Array(tris.flat(2)), index: Uint32Array.from({ length: 3 * tris.length }, (_, i) => i) };
}

/** Rings from an apex down to a base, each ring `ring(t, φ)` at t = k / rings (t = 0 the apex); closed by a fan to `centre`. */
function lathe(apex: Vec3, ring: (t: number, phi: number) => Vec3, centre: Vec3, phi0: number, phi1: number, rings: number, segs: number): Array<[Vec3, Vec3, Vec3]> {
  const tris: Array<[Vec3, Vec3, Vec3]> = [];
  const at = (k: number, j: number): Vec3 => (k === 0 ? apex : ring(k / rings, phi0 + ((phi1 - phi0) * j) / segs));
  for (let k = 0; k < rings; k++)
    for (let j = 0; j < segs; j++) {
      if (k === 0) tris.push([apex, at(1, j), at(1, j + 1)]);
      else tris.push([at(k, j), at(k + 1, j), at(k + 1, j + 1)], [at(k, j), at(k + 1, j + 1), at(k, j + 1)]);
    }
  for (let j = 0; j < segs; j++) tris.push([centre, at(rings, j + 1), at(rings, j)]);
  return tris;
}

/** Half an ellipsoid: the dome toward +Z (semi-axes a, b, c), the flat face at z = 0. */
const halfEllipsoid = (a: number, b: number, c: number) =>
  soup(lathe([0, 0, c], (t, f) => [a * Math.sin((t * Math.PI) / 2) * Math.cos(f), b * Math.sin((t * Math.PI) / 2) * Math.sin(f), c * Math.cos((t * Math.PI) / 2)], [0, 0, 0], 0, 2 * Math.PI, 32, 96));

/** An elliptic cone, its point at y = h, its base (semi-axes a along X, c along Z) at y = 0. */
const ellipticCone = (a: number, c: number, h: number) => soup(lathe([0, h, 0], (t, f) => [a * t * Math.cos(f), h * (1 - t), c * t * Math.sin(f)], [0, 0, 0], 0, 2 * Math.PI, 24, 96));

/** The half of that cone with z ≥ 0, closed by its flat face at z = 0: pointed toward +Y, convex toward +Z. */
function halfCone(a: number, c: number, h: number): Mesh {
  const tris = lathe([0, h, 0], (t, f) => [a * t * Math.cos(f), h * (1 - t), c * t * Math.sin(f)], [0, 0, 0], 0, Math.PI, 24, 64);
  tris.push([[0, h, 0], [-a, 0, 0], [a, 0, 0]]);
  return soup(tris);
}

const frameOf = (m: Mesh) => normalTensorFrame(m.positions, m.index)!;
const parallel = (a: Vec3, b: Vec3) => expect(Math.abs(dot(a, b))).toBeCloseTo(1, 5);

describe('orientation by the surface normals', () => {
  it('lays a 10 × 6 × 2 box, however it lies, with Y along its length, X its width and Z its thickness', () => {
    const plain = frameOf(box([10, 6, 2], 3));
    // eigenvalues: the faces' areas, twice over (along Z, X, Y)
    expect(plain.values[0]).toBeCloseTo(120, 3);
    expect(plain.values[1]).toBeCloseTo(40, 3);
    expect(plain.values[2]).toBeCloseTo(24, 3);
    for (const [axis, deg, t] of [
      [[1, 2, 3], 37, [5, -4, 100]],
      [[-2, 0.5, 1], 123, [-30, 0, 2]],
      [[0, 0, 1], 90, [0, 0, 0]],
    ] as Array<[Vec3, number, Vec3]>) {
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
      // a symmetric box: both signs are ties, decided by the first clear component
      expect(f.tie).toEqual({ y: true, z: true });
      for (const v of [f.y, f.z]) expect(v.find((c) => Math.abs(c) > NORMAL_FRAME.COMPONENT)!).toBeGreaterThan(0);
    }
  });

  it('turns the more convex face toward the viewer: Z points to the dome of a half-ellipsoid', () => {
    const f = frameOf(halfEllipsoid(20, 12, 5));
    parallel(f.z, [0, 0, 1]);
    expect(f.z[2]).toBeGreaterThan(0.999);
    expect(f.tie.z).toBe(false);
    expect(f.skew.z).toBeGreaterThan(0);
    // the length along X (no tail either way: the rule puts its first component positive)
    expect(f.y[0]).toBeGreaterThan(0.999);
    expect(f.tie.y).toBe(true);
  });

  it('puts the point up: Y points to the tip of a cone', () => {
    const f = frameOf(ellipticCone(8, 2, 40));
    expect(f.y[1]).toBeGreaterThan(0.999);
    expect(f.tie.y).toBe(false);
    expect(f.skew.y).toBeGreaterThan(0);
    parallel(f.z, [0, 0, 1]);
    // turned over, the point still is up
    const over = frameOf(mapped(ellipticCone(8, 2, 40), rigid([1, 0, 0], 180, [0, 0, 0])));
    expect(over.y[1]).toBeLessThan(-0.999);
  });

  it('gives the same frame, carried along, for the same surface moved and turned', () => {
    const shape = halfCone(8, 3, 40);
    const f = frameOf(shape);
    // pointed toward +Y; Z across the flat face, tilted a little toward the point (the slanted side couples Y and Z).
    // (Along that tilted Z the long Y spread outweighs the convexity: its third moment is positive toward the flat
    // face, so the flat face is the one toward the viewer here, though along +Z itself the skewness is +0.73.)
    expect(f.y[1]).toBeGreaterThan(0.99);
    expect(f.z[2]).toBeLessThan(-0.99);
    expect(f.tie).toEqual({ y: false, z: false });
    expect(f.skew.y).toBeGreaterThan(0);
    expect(f.skew.z).toBeGreaterThan(0);
    for (const [axis, deg, t] of [
      [[1, 1, 0], 70, [100, 200, -50]],
      [[0.3, -1, 2], 200, [-1, 2, 3]],
    ] as Array<[Vec3, number, Vec3]>) {
      const move = rigid(axis, deg, t);
      const o = move([0, 0, 0]);
      const turn = (v: Vec3): Vec3 => {
        const p = move(v);
        return [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
      };
      const g = frameOf(mapped(shape, move));
      for (const k of ['x', 'y', 'z'] as const) {
        const want = turn(f[k]);
        for (let i = 0; i < 3; i++) expect(g[k][i]).toBeCloseTo(want[i], 4);
      }
    }
  });

  it('runs in slices, and gives nothing for a surface without area', () => {
    const m = box([10, 6, 2], 2);
    const steps = normalTensorFrameSteps(m.positions, m.index);
    expect(runSync(steps)).toEqual(normalTensorFrame(m.positions, m.index));
    expect(normalTensorFrame(new Float32Array(9), new Uint32Array([0, 1, 2]))).toBeNull();
  });
});
