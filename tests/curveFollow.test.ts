import { describe, expect, it } from 'vitest';
import { CURVE_FOLLOW_EDGES, CURVE_FOLLOW_MIN_EDGES, CURVE_FOLLOW_SIZE_PCT, CurveRails, followCurves, followedPoints, railsFor, type FollowSurface } from '../src/compute/curveFollow';
import { projectLayersSteps } from '../src/compute/projectRegions';
import { runSync } from '../src/compute/steps';
import { addRegion } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { arrowOf, byHand, filling, lengthsOf, numbers, penOn, projectOf, type Pen } from './drawing';
import { discoid, type Discoid } from './meshes';

/** Vertices one apart on a plane; ways go along x and y, diagonals first. */
const W = 101;
const v = (x: number, y: number) => y * W + x;
const plane: FollowSurface = {
  point: (k) => [k % W, Math.floor(k / W), 0],
  vertexOf: (p) => v(Math.round(p[0]), Math.round(p[1])),
  way: (a, b) => {
    const out = [a];
    for (let [x, y] = [a % W, Math.floor(a / W)]; v(x, y) !== b; out.push(v(x, y))) {
      x += Math.sign((b % W) - x);
      y += Math.sign(Math.floor(b / W) - y);
    }
    return out;
  },
};
const way = (a: number, b: number): number[] => Array.from(plane.way(a, b)!);
const row = (y: number, from: number, to: number): number[] => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => v(from + i * Math.sign(to - from), y));
const at = (chain: number[]): Vec3[] => chain.map((k) => plane.point(k));
const curve = (id: string, chain: number[], closed = false, type = '') => ({ id, points: at(chain), closed, attributes: { type } });
const rails = (...curves: ReturnType<typeof curve>[]) => new CurveRails(curves, 1);
/** The line a chain becomes, as its vertices. */
const drawn = (chain: number[], on: CurveRails, leave: string | null = null): number[] | null => {
  const parts = followCurves(chain, on, plane, leave);
  return parts && followedPoints(parts, on, plane, (own) => at(own)).map((p) => plane.vertexOf(p));
};

describe('a line that runs along a curve', () => {
  it('goes on the curve while it is within two mean edges, its own way before and after', () => {
    // two away from the curve from x = 20 to 60, further off elsewhere
    const line = [...way(v(10, 40), v(22, 28)), ...row(28, 23, 60), ...way(v(61, 28), v(72, 40))];
    const to = drawn(line, rails(curve('A', row(30, 0, 100))))!;
    expect(to[0]).toBe(line[0]);
    expect(to[to.length - 1]).toBe(line[line.length - 1]);
    // it meets the curve where it crosses it (x = 20) and leaves where it crosses it again (62)
    expect(to.slice(to.indexOf(v(20, 30)), to.indexOf(v(62, 30)) + 1)).toEqual(row(30, 20, 62));
    expect(new Set(to).size).toBe(to.length);
  });

  it('comes to it and leaves it over a few edges when they do not cross, and goes on the same stretch drawn from the other end', () => {
    const line = row(28, 0, 100);
    const A = rails(curve('A', row(30, 20, 80)));
    const to = drawn(line, A)!;
    const along = (l: number[]) => l.filter((k) => Math.floor(k / W) === 30);
    const on = along(to);
    expect(on).toEqual(row(30, on[0] % W, on[on.length - 1] % W));
    expect(on[0] % W).toBeLessThanOrEqual(24);
    expect(on[on.length - 1] % W).toBeGreaterThanOrEqual(76);
    expect(new Set(to).size).toBe(to.length);
    // never a step back
    to.slice(1).forEach((k, i) => expect(k % W).toBeGreaterThanOrEqual(to[i] % W));
    expect(along(drawn([...line].reverse(), A)!).reverse()).toEqual(expect.arrayContaining(on.slice(4, -4)));
  });

  it('crosses it as before: straight across, aslant, and beside it for less than six edges', () => {
    const A = rails(curve('A', row(30, 0, 100)));
    expect(drawn(Array.from({ length: 41 }, (_, i) => v(50, 10 + i)), A)).toBeNull();
    expect(drawn(way(v(30, 10), v(70, 50)), A)).toBeNull();
    expect(CURVE_FOLLOW_MIN_EDGES).toBe(6);
    // in reach over five edges only: up to it, along, away
    const beside = [...Array.from({ length: 20 }, (_, i) => v(40, 8 + i)), ...row(28, 40, 45), ...Array.from({ length: 20 }, (_, i) => v(45, 27 - i))];
    expect(drawn(beside, A)).toBeNull();
  });

  it('three mean edges off it is a line of its own', () => {
    expect(CURVE_FOLLOW_EDGES).toBe(2);
    expect(drawn(row(27, 0, 100), rails(curve('A', row(30, 0, 100))))).toBeNull();
  });

  it('goes round a closed curve past the point it starts at, either way', () => {
    const square = [...row(20, 20, 60), ...Array.from({ length: 40 }, (_, i) => v(60, 21 + i)), ...row(60, 59, 20), ...Array.from({ length: 39 }, (_, i) => v(20, 59 - i))];
    const A = rails(curve('A', square, true));
    // one outside it, round the corner where it starts
    const line = [...Array.from({ length: 21 }, (_, i) => v(19, 40 - i)), v(19, 19), ...row(19, 20, 40)];
    const to = drawn(line, A)!;
    expect(to).toContain(v(20, 20));
    const along = (l: number[]) => l.filter((k) => square.includes(k));
    expect(along(to).length).toBeGreaterThan(36);
    expect(new Set(to).size).toBe(to.length);
    expect(along(drawn([...line].reverse(), A)!).reverse()).toEqual(expect.arrayContaining(along(to).slice(4, -4)));
  });

  it('goes from one curve to the next where they meet', () => {
    // two sides of a scar, drawn as two lines that share a corner
    const a = curve('A', row(30, 0, 50)), b = curve('B', Array.from({ length: 51 }, (_, i) => v(50, 30 + i)));
    const line = [...row(31, 0, 49), ...Array.from({ length: 50 }, (_, i) => v(49, 32 + i))];
    const to = drawn(line, rails(a, b))!;
    expect(to).toContain(v(50, 30));
    expect(to.filter((k) => k === v(50, 30))).toHaveLength(1);
    const on = to.slice(to.indexOf(v(45, 30)), to.indexOf(v(50, 40)) + 1);
    expect(on).toEqual([...row(30, 45, 50), ...Array.from({ length: 10 }, (_, i) => v(50, 31 + i))]);
  });

  it('leaves out a spur of the curve, and never follows the curve being changed', () => {
    const spur = [...row(30, 0, 40), v(40, 31), v(40, 32), v(40, 31), ...row(30, 40, 100)];
    const to = drawn(row(29, 0, 100), rails(curve('A', spur)))!;
    expect(new Set(to).size).toBe(to.length);
    expect(to).not.toContain(v(40, 32));
    expect(to).toContain(v(40, 30));
    expect(drawn(row(29, 0, 100), rails(curve('A', spur)), 'A')).toBeNull();
  });
});

describe('a line on a mesh whose edges are short for the size of the specimen', () => {
  const A = curve('A', row(30, 0, 100));
  /** The curve A where S is this many mean edge lengths. */
  const on = (size: number | null) => new CurveRails([A], 1, size);
  const along = (chain: number[] | null) => (chain ?? []).filter((k) => Math.floor(k / W) === 30).length;

  it('goes on the curve within 3 % of S, or within two edges where that is more or there is no S', () => {
    expect(CURVE_FOLLOW_SIZE_PCT).toBe(3);
    // 3 % of 200 is six edges
    expect(on(200).reach).toBeCloseTo(6, 9);
    expect(along(drawn(row(36, 0, 100), on(200)))).toBeGreaterThan(75);
    expect(drawn(row(37, 0, 100), on(200))).toBeNull();
    for (const size of [60, null]) {
      expect(on(size).reach).toBe(2);
      expect(along(drawn(row(32, 0, 100), on(size)))).toBeGreaterThan(90);
      expect(drawn(row(33, 0, 100), on(size))).toBeNull();
    }
  });

  it('on a generic specimen within two edges, however large it is: lines side by side stay apart; a flake’s lines follow none', () => {
    const beside = row(33, 0, 100);
    const drawnOn = (specimen: 'core' | 'generic', chain = beside) => drawn(chain, railsFor(specimen, [A], 1, 200)!);
    expect(railsFor('core', [A], 1, 200)!.reach).toBeCloseTo(6, 9);
    expect(along(drawnOn('core'))).toBeGreaterThan(75);
    for (const size of [200, 2000, null]) expect(railsFor('generic', [A], 1, size)!.reach).toBe(2);
    expect(drawnOn('generic')).toBeNull();
    // (nearer than that it goes on the curve there too)
    expect(along(drawnOn('generic', row(32, 0, 100)))).toBeGreaterThan(90);
    expect(railsFor('flake', [A], 1, 200)).toBeNull();
    // the mesh not measured yet
    for (const type of ['core', 'generic'] as const) expect(railsFor(type, [A], 0, null)).toBeNull();
  });

  it('in the same proportions: for three times that distance at least, and across as before', () => {
    // up to six from it, along for so long, and away
    const beside = (n: number) => [...Array.from({ length: 20 }, (_, i) => v(30, 4 + i)), ...row(24, 30, 30 + n), ...Array.from({ length: 20 }, (_, i) => v(30 + n, 23 - i))];
    expect(drawn(beside(17), on(200))).toBeNull();
    const to = drawn(beside(40), on(200))!;
    expect(along(to)).toBeGreaterThan(15);
    expect(new Set(to).size).toBe(to.length);
    expect(drawn(Array.from({ length: 41 }, (_, i) => v(50, 10 + i)), on(200))).toBeNull();
    expect(drawn(way(v(30, 10), v(70, 50)), on(200))).toBeNull();
  });
});

describe('scars of a discoid core outlined one after the other by hand', () => {
  const c = discoid(35, 25, 0.8, 1.2);
  const layersOf = (s: ProjectStore, m: Discoid) => runSync(projectLayersSteps(s.state, { positions: m.positions, index: m.index, offset: [0, 0, 0] }));
  /** Two loops about the middle of a scar, side by side by half their width: they cross, and lie nowhere near one another along a stretch. */
  const crossing = (s: ProjectStore, m: Discoid, pen: Pen) => {
    const o = m.scars[0].outline, [a, b, d] = [0, 1, 2].map((i) => o[(i * o.length) / 3]);
    const at = (n: number, l: number): Vec3 => [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * n + (d[k] - a[k]) * l) / 40) as Vec3;
    pen.draw(s, [at(6, 4), at(20, 4), at(20, 14), at(6, 14)], true);
    pen.draw(s, [at(13, 8), at(28, 8), at(26, 10), at(13, 10)], true);
  };
  /** The pieces the curves cut the surface into, and those with none of the scars in them. */
  const pieces = (s: ProjectStore) => {
    for (const k of c.scars) addRegion(s, k.seed, 'scar', null);
    const { lower, lowerComponent } = layersOf(s, c);
    const rest = [...lower.areas].filter((_, p) => !lowerComponent.includes(p));
    return { count: lower.count, apart: new Set(lowerComponent).size, slivers: rest.length, sliverArea: rest.reduce((a, b) => a + b, 0) / lower.areas.reduce((a, b) => a + b, 0) };
  };
  /** As clicked: every few points of the outline, half a millimetre off at most. */
  const clicks = (outline: Vec3[], random: () => number, from = 0) => byHand(outline, 0.5, random).filter((_, i) => i % 5 === from);

  it('two neighbours: no sliver between them, whatever the hand does; the first stays as it was', async () => {
    const pen = await penOn(c);
    const random = numbers(11);
    let without = 0;
    for (let trial = 0; trial < 12; trial++) {
      const first = c.scars[0].outline.filter((_, i) => i % 5 === 0), second = clicks(c.scars[1].outline, random, trial % 3);
      for (const along of [true, false]) {
        const s = projectOf(c, 'core');
        const kept = structuredClone(pen.draw(s, first, true, along));
        pen.draw(s, second, true, along);
        expect(s.state.curves[0]).toEqual(kept);
        const p = pieces(s);
        if (along) expect(p).toMatchObject({ count: 3, slivers: 0 });
        else without += p.slivers;
      }
    }
    // (drawn each for itself, there are some)
    expect(without).toBeGreaterThan(5);
  });

  it('all eighteen: eighteen pieces, and next to nothing between them', async () => {
    const pen = await penOn(c);
    const random = numbers(11);
    const s = projectOf(c, 'core');
    for (const k of c.scars) pen.draw(s, clicks(k.outline, random), true);
    const p = pieces(s);
    expect(p.apart).toBe(18);
    expect(p.sliverArea).toBeLessThan(0.0005);
  });

  it('one that crosses another crosses it: the overlap is a piece of its own', async () => {
    const s = projectOf(c, 'core');
    crossing(s, c, await penOn(c, 'off'));
    expect(layersOf(s, c).lower.count).toBe(4);
  });

  describe('scanned four times finer, each outline a millimetre off at most', () => {
    let made: Discoid | null = null;
    const fine = () => (made ??= discoid(35, 25, 0.8, 1.2, 160));
    /** All of them outlined and filled: how many pieces are left to the user, and how much surface is in no scar, to that in one. */
    const outlined = (pen: Pen, along: boolean) => {
      const f = fine(), s = projectOf(f, 'core'), random = numbers(11);
      // (every fourth point of an outline is one of the coarser core's: the same hand)
      for (const k of f.scars) pen.draw(s, byHand(k.outline.filter((_, i) => i % 4 === 0), 1, random).filter((_, i) => i % 5 === 0), true, along);
      const ids = f.scars.map((k) => arrowOf(s, k.start, k.end));
      const { plan } = filling(s, f);
      const scars = plan.filter((p) => p.verdict === 'fill'), rest = plan.filter((p) => p.verdict !== 'fill'), area = (l: typeof plan) => l.reduce((a, p) => a + p.area, 0);
      expect(scars.map((p) => p.scarId)).toEqual(ids);
      return { pending: rest.filter((p) => p.verdict === 'pending').length, between: area(rest) / area(scars) };
    };

    it('snapping on: the eighteen are filled, nothing is left to the user and next to nothing between them', async () => {
      const { meanEdge, size } = lengthsOf(fine());
      // two edges are 0.37 mm, 3 % of S is 0.88
      expect([fine().index.length / 3, 2 * meanEdge < 0.4, size! * 0.03 > 0.85]).toEqual([460_800, true, true]);
      const on = outlined(await penOn(fine()), true);
      expect(on.pending).toBe(0);
      expect(on.between).toBeLessThan(0.005);
    }, 30_000);

    it('snapping off, which follows nothing: the eighteen are filled and nothing is left to the user; the surface between them is all narrow', async () => {
      const off = outlined(await penOn(fine(), 'off'), false);
      expect(off.pending).toBe(0);
      expect(off.between).toBeLessThan(0.05);
    }, 30_000);

    it('followed where no ridge brings them together: nothing is left to the user either, the one gap wider than 3 % of S being less than 4; a crossing is one', async () => {
      const pen = await penOn(fine(), 'off');
      const followed = outlined(pen, true);
      expect(followed.pending).toBe(0);
      expect(followed.between).toBeLessThan(0.005);
      const s = projectOf(fine(), 'core');
      crossing(s, fine(), pen);
      expect(layersOf(s, fine()).lower.count).toBe(4);
    }, 30_000);
  });
});
