import { describe, expect, it } from 'vitest';
import { buildEdges } from '../src/compute/meshGeometry';
import { LOOP_FRAGMENT_SHARE, splitByLoopSteps, splitByPlaneSteps, type LoopSplit, type SplitResult } from '../src/compute/split';
import { runSync } from '../src/compute/steps';
import type { Vec3 } from '../src/core/types';
import { gridCube } from './gridCube';
import { box, merge, moved, type Mesh } from './meshes';

/** The split of a curve that has two sides. */
const sides = (s: LoopSplit): SplitResult => {
  if (!s || s === 'curve_crosses') throw new Error(`no two sides: ${s}`);
  return s;
};

describe('volume split', () => {
  const cube = box([2, 2, 2], 4);

  it('halves a cube along its mid-plane, either way up', () => {
    const s = runSync(splitByPlaneSteps(cube.positions, cube.index, [0, 0, 0], [0, 0, 1]));
    expect(s.upper).toBeCloseTo(4, 9);
    expect(s.lower).toBeCloseTo(4, 9);
    expect(s.ratio).toBeCloseTo(1, 9);
    // inward-facing triangles give the same volumes
    const flipped = new Uint32Array(cube.index);
    for (let t = 0; t < flipped.length; t += 3) [flipped[t + 1], flipped[t + 2]] = [flipped[t + 2], flipped[t + 1]];
    expect(runSync(splitByPlaneSteps(cube.positions, flipped, [0, 0, 0.5], [0, 0, 1])).upper).toBeCloseTo(2, 9);
  });

  it('matches the analytic volume for an oblique plane, far from the origin', () => {
    // x + y > 0.5 inside [−1, 1]³: a prism over a right triangle with legs 1.5, height 2
    const far = moved(cube, [500, -300, 80]);
    const n = [Math.SQRT1_2, Math.SQRT1_2, 0] as [number, number, number];
    const s = runSync(splitByPlaneSteps(far.positions, far.index, [500.25, -299.75, 80], n));
    expect(s.upper).toBeCloseTo(2.25, 3);
    expect(s.lower).toBeCloseTo(5.75, 3);
    expect(s.upper + s.lower).toBeCloseTo(8, 3);
  });

  it('splits along a closed loop of mesh edges', () => {
    const vc = cube.positions.length / 3;
    const edges = buildEdges(cube.index, vc);
    const z = (v: number) => cube.positions[3 * v + 2];
    const ring: number[] = [];
    for (let e = 0; e < edges.v0.length; e++) if (z(edges.v0[e]) === 0.5 && z(edges.v1[e]) === 0.5) ring.push(edges.v0[e], edges.v1[e]);
    const s = sides(runSync(splitByLoopSteps(cube.positions, cube.index, edges, ring, [0, 0, 1])));
    expect(s.upper).toBeCloseTo(2, 9);
    expect(s.lower).toBeCloseTo(6, 9);
    // the other way up
    const t = sides(runSync(splitByLoopSteps(cube.positions, cube.index, edges, ring, [0, 0, -1])));
    expect(t.upper).toBeCloseTo(6, 9);
    // a chain that does not close: no split
    expect(runSync(splitByLoopSteps(cube.positions, cube.index, edges, ring.slice(2), [0, 0, 1]))).toBeNull();
  });
});

describe('a closed curve that goes round a few triangles besides', () => {
  // a square is 1/9600 of the surface: nine of them are within LOOP_FRAGMENT_SHARE, ten are not
  const N = 40;
  const { mesh: cube, ring, block, path, square } = gridCube(N);
  const splitter = (m: Mesh) => {
    const edges = buildEdges(m.index, m.positions.length / 3);
    return (chain: number[], normal: Vec3 = [0, 0, 1]) => runSync(splitByLoopSteps(m.positions, m.index, edges, chain, normal));
  };
  const split = splitter(cube);
  /** Whether the square (y, z) of the face +x is on the upper side (both of its triangles, or neither). */
  const above = (s: SplitResult, y: number, z: number): boolean => {
    const on = square(y, z).map((t) => s.parts.upper[t]);
    expect(on).toHaveLength(2);
    expect(on[0]).toBe(on[1]);
    return on[0] === 1;
  };
  const plain = sides(split(ring(30)));
  const whole = (s: SplitResult) => {
    expect(s.upper + s.lower).toBeCloseTo(8, 6);
    expect(s.areas.upper + s.areas.lower).toBeCloseTo(24, 6);
  };

  it('goes with the side it shares more of the curve with; the two sides together stay the whole', () => {
    expect([plain.upper, plain.lower, plain.areas.upper, plain.areas.lower].map((x) => Math.round(x * 1e5) / 1e5)).toEqual([2, 6, 8, 16]);
    // a square above the curve and one below it: three of its edges against one
    for (const [z, upper] of [[30, true], [29, false]] as const) {
      const s = sides(split([...ring(30), ...block(20, 21, z, z + 1)]));
      expect(above(s, 20, z)).toBe(upper);
      expect([above(s, 5, 30), above(s, 5, 29)]).toEqual([true, false]);
      whole(s);
      expect(s.areas.upper).toBeCloseTo(plain.areas.upper, 9);
      // (the volumes are closed to the mean of the curve's points, which the square moves by a hair)
      expect(Math.abs(s.upper - plain.upper)).toBeLessThan(0.002);
    }
  });

  it('as many with both sides: with the larger one, whichever way is up', () => {
    // the curve steps up by one square at y = 20 (and down again at a corner), and goes both ways round the square it steps at
    const chain = [...path([[0, 0, 30], [N, 0, 30], [N, 20, 30], [N, 21, 30], [N, 21, 31], [N, N, 31], [0, N, 31], [0, 0, 31], [0, 0, 30]]), ...path([[N, 20, 30], [N, 20, 31], [N, 21, 31]])];
    for (const up of [1, -1]) {
      const s = sides(split(chain, [0, 0, up]));
      expect(above(s, 20, 30)).toBe(up < 0);
      expect([above(s, 19, 30), above(s, 21, 30)]).toEqual([up > 0, up < 0]);
      whole(s);
    }
  });

  it('one among others of its kind waits for those beside it', () => {
    // nine squares, each by itself
    const lines = [0, 1, 2, 3].flatMap((k) => [...path([[N, 20 + k, 30], [N, 20 + k, 33]]), ...path([[N, 20, 30 + k], [N, 23, 30 + k]])]);
    const s = sides(split([...ring(30), ...lines]));
    // the row on the curve: one edge below, the corners one above as well (as many: the larger side, which is the lower)
    expect([20, 21, 22].map((y) => above(s, y, 30))).toEqual([false, false, false]);
    expect([20, 22].map((y) => above(s, y, 31))).toEqual([true, true]);
    expect([20, 21, 22].map((y) => above(s, y, 32))).toEqual([true, true, true]);
    // the one in the middle: three beside it went up, one down
    expect(above(s, 21, 31)).toBe(true);
    whole(s);
  });

  it('above LOOP_FRAGMENT_SHARE of the surface it is a side of its own: the curve crosses itself', () => {
    expect(LOOP_FRAGMENT_SHARE).toBe(0.001);
    whole(sides(split([...ring(30), ...block(20, 29, 30, 31)])));
    expect(split([...ring(30), ...block(20, 30, 30, 31)])).toBe('curve_crosses');
    // a figure of eight: two loops that meet in a point
    expect(split([...block(5, 15, 5, 15), ...block(15, 25, 15, 25)])).toBe('curve_crosses');
    // the second loop a single square: a slip, and the first is the smaller side
    const s = sides(split([...block(5, 15, 5, 15), ...block(15, 16, 15, 16)], [1, 0, 0]));
    whole(s);
    expect(s.areas.upper).toBeCloseTo(24 / 96, 6);
    expect([above(s, 10, 10), above(s, 15, 15)]).toEqual([true, false]);
  });

  it('a speck the curve does not touch goes with the larger side; another body leaves it without', () => {
    // six faces of s²: 0.06 % and 0.25 % of the surface
    const speck = splitter(merge(cube, moved(box([0.05, 0.05, 0.05], 2), [5, 0, 0])))(ring(30));
    expect(sides(speck).areas.upper).toBeCloseTo(8, 5);
    expect(sides(speck).areas.lower).toBeCloseTo(16.015, 5);
    expect(splitter(merge(cube, moved(box([0.1, 0.1, 0.1], 2), [5, 0, 0])))(ring(30))).toBeNull();
    // and a curve that does not close parts nothing, however many bodies there are
    expect(splitter(merge(cube, moved(cube, [5, 0, 0]), moved(cube, [10, 0, 0])))(ring(30).slice(2))).toBeNull();
  });
});
