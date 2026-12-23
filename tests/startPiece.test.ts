import { describe, expect, it } from 'vitest';
import { projectResultsSteps } from '../src/compute/projectResults';
import { ARROW_START_SHARE, ARROW_START_SIZE_PCT, scarCandidates, startPiece } from '../src/compute/regions';
import { runSync } from '../src/compute/steps';
import { addRegion, setCurveAttribute } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { arrowOf, byHand, numbers, penOn, piecesOf, projectOf, type Pen } from './drawing';
import { discoid } from './meshes';

/** Stage 34n, as corrected: which piece of surface an arrow is of, when it starts on a core's edge or beside it. */

describe('the piece an arrow starts in, on a line of pieces', () => {
  /**
   * Pieces side by side along x, parted by lines at these places (0.05 to either side of a line: on it, in no piece). Where an arrow from 0
   * to `end` starts, and how many points of it were looked at; `size`: the specimen's S, null without one.
   */
  const starting = (end: number, lines: number[], { size = null, meanEdge = 0.5 }: { size?: number | null; meanEdge?: number } = {}) => {
    let asked = 0;
    const piece = startPiece({ start: [0, 0, 0], end: [end, 0, 0] }, { meanEdge, size }, ([x]) => {
      asked++;
      return lines.some((l) => Math.abs(x - l) <= 0.05) ? -1 : lines.filter((l) => l < x).length;
    });
    return { piece, asked };
  };

  it('is that of its start when a tenth of the arrow lies there, else the one it runs in the longest', () => {
    expect(ARROW_START_SHARE).toBe(0.1);
    // 2 of 20
    expect(starting(20, [2.1]).piece).toBe(0);
    expect(starting(20, [1.8]).piece).toBe(1);
    // not the next one, but the longest of them
    expect(starting(20, [1.5, 4, 14]).piece).toBe(2);
  });

  it('or 3 % of the specimen’s size where that is more; without one, two mean edges', () => {
    expect(ARROW_START_SIZE_PCT).toBe(3);
    // 3 of an arrow of 20
    expect(starting(20, [2.1], { size: 100 }).piece).toBe(1);
    expect(starting(20, [3.1], { size: 100 }).piece).toBe(0);
    expect(starting(20, [2.1], { size: 60 }).piece).toBe(0);
    // 2.5 of it
    expect(starting(20, [2.1], { meanEdge: 1.25 }).piece).toBe(1);
    expect(starting(20, [2.6], { meanEdge: 1.25 }).piece).toBe(0);
    // (with a size the mesh's edges do not count)
    expect(starting(20, [2.1], { size: 60, meanEdge: 1.25 }).piece).toBe(0);
  });

  it('of an arrow shorter than that: the one it runs in the longest, and that of its start when as long in both', () => {
    for (const size of [100, null]) {
      const by = { size, meanEdge: 1.5 };
      expect(starting(2, [], by).piece).toBe(0);
      expect(starting(2, [1], by).piece).toBe(0);
      expect(starting(2, [0.9], by).piece).toBe(1);
    }
  });

  it('of a scar a later one cuts through the middle: that of its start, though more of the arrow lies in the later one', () => {
    expect(starting(20, [4, 16], { size: 60 }).piece).toBe(0);
    expect(starting(20, [2.1, 19], { size: 60 }).piece).toBe(0);
  });

  it('of a start on a line: the first piece within a tenth of the arrow and four mean edges; with none so near, the one it runs in the longest', () => {
    // 1 to the first line's far side, then pieces of 2 and 17: 4 × 0.25 reach the first, 4 × 0.2 do not
    const on = (meanEdge: number) => startPiece({ start: [0, 0, 0], end: [20, 0, 0] }, { meanEdge, size: 60 }, ([x]) => (x < 0.95 ? -1 : x < 3.1 ? 1 : 2));
    expect(on(0.25)).toBe(1);
    expect(on(0.2)).toBe(2);
    // all of it on lines: in none
    expect(startPiece({ start: [0, 0, 0], end: [20, 0, 0] }, { meanEdge: 1, size: 60 }, () => -1)).toBe(-1);
    // a line on the way is in no piece: 4 of 10 before it, 3.5 after
    expect(startPiece({ start: [0, 0, 0], end: [10, 0, 0] }, { meanEdge: 1, size: 200 }, ([x]) => (x < 4 ? 0 : x < 6.5 ? -1 : 1))).toBe(0);
  });

  it('no more of the arrow is looked at than settles it', () => {
    // the start, and an eightieth of the arrow at a time: a tenth, then 3 of 20
    expect(starting(20, []).asked).toBe(1 + 8);
    expect(starting(20, [], { size: 100 }).asked).toBe(1 + 12);
    expect(starting(20, [1.8]).asked).toBe(1 + 80);
  });
});

const toward = (a: Vec3, b: Vec3, t: number): Vec3 => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as Vec3;

describe('the scars of a core drawn by hand, a millimetre off at most', () => {
  const c = discoid(35, 25, 0, 0, 80);
  /** Every few points, as they are clicked. */
  const clicks = (line: Vec3[], closed = true) => line.filter((_, i) => i % 3 === 0 || (!closed && i === line.length - 1));
  /** A ridge, up to a millimetre to either side of where it should be. */
  const besideRidge = (line: Vec3[], random: () => number): Vec3[] => {
    const a = 6 * random(), b = 6 * random(), end = line[line.length - 1], l = Math.hypot(end[0], end[1]);
    return line.map((p, j) => {
      const w = 0.6 * Math.sin(a + j / 5) + 0.4 * Math.sin(b + j / 11);
      return [p[0] - (end[1] / l) * w, p[1] + (end[0] / l) * w, p[2]];
    });
  };
  const loops = (s: ProjectStore, pen: Pen, random: () => number, along: boolean) => {
    for (const k of c.scars) pen.draw(s, clicks(byHand(k.outline, 1, random)), true, along);
  };
  const ridges = (s: ProjectStore, pen: Pen, random: () => number, along: boolean) => {
    setCurveAttribute(s, pen.draw(s, clicks(byHand(c.rim, 1, random)), true, along).id, 'type', 'core_edge');
    for (const k of c.scars) pen.draw(s, clicks(besideRidge(k.ridge, random), false), false, along);
  };
  /** The two ends of a scar's side on the core's edge, and the far corner. */
  const corners = (o: Vec3[]) => [o[0], o[o.length / 3], o[(2 * o.length) / 3]] as const;
  /** `d` from `a` on the way to `b`. */
  const onward = (a: Vec3, b: Vec3, d: number) => toward(a, b, d / Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));

  for (const [name, draw] of [['each outlined by itself', loops], ['the edge and the ridges', ridges]] as const)
    for (const snap of ['off', 'ridge'] as const)
      it(`${name}, snapping ${snap === 'off' ? 'off' : 'on'}: every arrow is of its own scar, from the edge itself and from a little inside it`, async () => {
        const pen = await penOn(c, snap);
        const right = new Map<number, number[]>();
        for (const seed of [11, 29, 47]) {
          const random = numbers(seed), s = projectOf(c, 'core');
          draw(s, pen, random, snap !== 'off');
          const pieces = piecesOf(s, c), own = c.scars.map((k) => pieces.at(k.seed));
          // the eighteen filled, each with its own arrow; nothing else filled, nothing left to the user
          for (const inward of [0, 0.3, 0.6, 1]) {
            const drawn = projectOf(c, 'core');
            const ids = c.scars.map((k) => {
              const [a, b, pole] = corners(k.outline), edge = toward(a, b, 0.12 + 0.76 * random());
              return arrowOf(drawn, onward(edge, pole, inward), toward(edge, toward(pole, k.seed, 0.25), 0.8));
            });
            const { scars } = drawn.state, plan = pieces.plan(scars).filter((p) => p.verdict !== 'strip');
            expect(plan.map((p) => [p.verdict, p.scarId, p.piece])).toEqual(ids.map((id, i) => ['fill', id, own[i]]));
            // the arrow a region made in the piece by hand takes
            expect(c.scars.map((_, i) => scarCandidates(scars, own[i], pieces.startOf).sole)).toEqual(ids);
          }
          // short ones
          for (const long of [3, 5, 8, 15])
            for (const inward of [0, 0.3, 0.6, 1])
              for (let r = 0; r < 4; r++)
                c.scars.forEach((k, i) => {
                  const [a, b, pole] = corners(k.outline), edge = toward(a, b, 0.15 + 0.7 * random());
                  const at = pieces.startOf({ start: onward(edge, pole, inward), end: onward(edge, pole, inward + long) });
                  right.set(long, [...(right.get(long) ?? []), at === own[i] ? 1 : 0]);
                });
        }
        for (const [long, hits] of right) expect(hits.reduce((x, y) => x + y, 0) / hits.length, `${long} mm`).toBeGreaterThanOrEqual(0.99);
      }, 30_000);

  it('the region of the upper layer an arrow starts in, by the same rule: the side it runs on, the edge drawn beside where it is', async () => {
    const s = projectOf(c, 'core'), random = numbers(11);
    s.state.specimen.unit = 'mm';
    setCurveAttribute(s, (await penOn(c, 'off')).draw(s, clicks(byHand(c.rim, 1, random)), true, false).id, 'type', 'core_edge');
    const [up, down] = ['up', 'down'].map((side) => c.scars.find((k) => k.side === side)!);
    const flaking = addRegion(s, up.seed, 'flaking_surface', null), platform = addRegion(s, down.seed, 'platform', null);
    for (const k of c.scars) {
      const [a, b, pole] = corners(k.outline), edge = toward(a, b, 0.12 + 0.76 * random());
      arrowOf(s, edge, onward(edge, pole, 8));
    }
    const { startRegions } = runSync(projectResultsSteps(s.state, { positions: c.positions, index: c.index, offset: [0, 0, 0] }, { angles: false, measures: false, retouch: false, regions: true, sinuosity: false })).regions!;
    expect(startRegions.map((x) => x.regionId)).toEqual(c.scars.map((k) => (k.side === 'up' ? flaking.id : platform.id)));
  });
});
