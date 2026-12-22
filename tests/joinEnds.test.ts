import { describe, expect, it } from 'vitest';
import { projectLayersSteps } from '../src/compute/projectRegions';
import { joinOpenEndsSteps } from '../src/compute/regions';
import { runSync } from '../src/compute/steps';
import { addRegion } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import { drawBoth, drawLoops, drawRidges, projectOf } from './drawing';
import { discoid, type Discoid } from './meshes';

/** Vertices one apart on a plane, (n + 1) a side; `v(x, y)` the one there. */
function plane(n: number) {
  const positions = new Float64Array(3 * (n + 1) ** 2);
  const v = (x: number, y: number) => y * (n + 1) + x;
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) positions.set([x, y, 0], 3 * v(x, y));
  return { positions, v };
}
/** A line through these vertices as mesh edges. */
const line = (a: number[]): number[] => a.slice(1).flatMap((x, i) => [a[i], x]);
const straight = (from: number, to: number) => [from, to];

describe('open ends that stop short of one point', () => {
  const { positions, v } = plane(30);
  const join = (chains: number[][], reach: number, boundary: boolean[] = []) => runSync(joinOpenEndsSteps(chains, chains.map(() => true), positions, reach, straight, boundary));
  /** The vertices a curve goes to from its start. */
  const added = (before: number[], after: number[]) => after.slice(before.length);

  it('meet in one vertex when there are three of them: that of the end nearest the others', () => {
    // three lines toward (15, 15), each ending two or three short of it
    const a = line([v(13, 15), v(12, 15), v(5, 15)]), b = line([v(17, 15), v(18, 15), v(25, 15)]), c = line([v(15, 12), v(15, 11), v(15, 5)]);
    const out = join([a, b, c], 4);
    // distances: a–b 4, a–c √13, b–c √13: c has the least sum
    expect(added(a, out.chains[0])).toEqual([v(13, 15), v(15, 12)]);
    expect(added(b, out.chains[1])).toEqual([v(17, 15), v(15, 12)]);
    expect(added(c, out.chains[2])).toEqual([]);
    expect(out.ends.map((e) => e![0].joined)).toEqual([true, true, true]);
    expect(out.ends.map((e) => e![1].joined)).toEqual([false, false, false]);
  });

  it('meet on a curve that passes there, at its vertex nearest them all', () => {
    const a = line([v(13, 14), v(5, 5)]), b = line([v(15, 13), v(15, 5)]), c = line([v(17, 14), v(25, 5)]);
    const by = line(Array.from({ length: 31 }, (_, x) => v(x, 16)));
    const out = join([a, b, c, by], 4);
    for (const [k, from] of [v(13, 14), v(15, 13), v(17, 14)].entries()) expect(added([a, b, c][k], out.chains[k])).toEqual([from, v(15, 16)]);
    expect(out.ends.slice(0, 3).map((e) => e![0])).toEqual([v(13, 14), v(15, 13), v(17, 14)].map(() => expect.objectContaining({ joined: true, curve: 3 })));
    // the curve itself stays as it is
    expect(out.chains[3]).toEqual(by);
  });

  it('two of them go each to the nearest curve, as ever', () => {
    const a = line([v(13, 15), v(5, 15)]), b = line([v(16, 15), v(25, 15)]);
    const out = join([a, b], 4);
    expect(added(a, out.chains[0])).toEqual([v(13, 15), v(16, 15)]);
    expect(added(b, out.chains[1])).toEqual([v(16, 15), v(13, 15)]);
  });

  it('a row of ends does not become one point: no two that meet lie more than twice the reach apart', () => {
    // six ends three apart: from the first to the last 15, more than 2 × 4
    // (their other ends lie far apart)
    const rows = [0, 1, 2, 3, 4, 5].map((k) => line([v(3 * k + 5, 15), v(6 * k, k % 2 ? 0 : 30)]));
    const out = join(rows, 4);
    const to = out.chains.map((c, i) => added(rows[i], c));
    // two groups of three, each at its middle one
    expect(to.map((l) => (l.length ? l[1] : null))).toEqual([v(8, 15), null, v(8, 15), v(17, 15), null, v(17, 15)]);
  });

  it('an end that reaches a boundary curve goes there, not to the others', () => {
    // four ends about (15, 14); the first is a boundary curve's, in reach of another at y = 18
    const edge = line(Array.from({ length: 11 }, (_, x) => v(x + 10, 18)));
    const a = line([v(13, 15), v(5, 8)]), b = line([v(15, 13), v(15, 3)]), c = line([v(17, 14), v(27, 14)]), d = line([v(15, 14), v(24, 5)]);
    const out = join([edge, a, b, c, d], 3.5, [true, true, false, false, false]);
    expect(added(a, out.chains[1])).toEqual([v(13, 15), v(13, 18)]);
    expect(out.ends[1]![0]).toEqual({ joined: true, distance: 3, curve: 0 });
    // the other three meet where the first passes: at its own end, the nearest to them all
    const to = [b, c, d].map((x, k) => added(x, out.chains[2 + k])).map((l) => l[1]);
    expect(to).toEqual([v(13, 15), v(13, 15), v(13, 15)]);
  });
});

describe('the scars of a discoid core, drawn in different ways', () => {
  const c = discoid(35, 25, 0.8, 1.2);
  /** How many pieces the scars lie in, and the area of each scar's piece. */
  const apart = (draw: (s: ProjectStore, c: Discoid) => void) => {
    const s = projectOf(c, 'core');
    draw(s, c);
    for (const k of c.scars) addRegion(s, k.seed, 'scar', null);
    const { lower, lowerComponent } = runSync(projectLayersSteps(s.state, { positions: c.positions, index: c.index, offset: [0, 0, 0] }));
    return { pieces: lower.count, apart: new Set(lowerComponent).size, areas: lowerComponent.map((p) => lower.areas[p]) };
  };
  const loops = apart((s) => drawLoops(s, c));

  it('each outlined by itself, or by the ridges they share, or both: eighteen pieces with the same areas', () => {
    expect(loops).toMatchObject({ pieces: 18, apart: 18 });
    for (const other of [apart((s) => drawRidges(s, c)), apart(drawBoth)]) {
      expect(other).toMatchObject({ pieces: 18, apart: 18 });
      other.areas.forEach((a, i) => expect(Math.abs(a / loops.areas[i] - 1)).toBeLessThan(0.002));
    }
  });

  it('ridges that stop up to three mesh edges short of the point they meet in still part them; eight edges short, they do not', () => {
    expect(apart((s) => drawRidges(s, c, 1)).apart).toBe(18);
    const two = apart((s) => drawRidges(s, c, 2));
    expect(two.apart).toBe(18);
    two.areas.forEach((a, i) => expect(Math.abs(a / loops.areas[i] - 1)).toBeLessThan(0.01));
    expect(apart((s) => drawRidges(s, c, 3)).apart).toBe(18);
    expect(apart((s) => drawRidges(s, c, 8)).apart).toBe(2);
  });
});
