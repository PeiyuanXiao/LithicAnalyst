import { FACE_OUTLINE, type SpecimenType } from '../core/fields';
import type { Curve, Vec3 } from '../core/types';
import { distanceAt } from './sampling';

/**
 * A line drawn along a curve there already is goes on that curve: two neighbouring scars outlined one after the other, each along the
 * ridge they share, would otherwise leave slivers of surface between their lines. The line comes as traced, a chain of mesh vertices;
 * what comes back says where it goes its own way and where it goes on a curve, point for point, so that both take the same mesh
 * edges. Pure functions (no DOM, no three.js); the tools draw the result.
 */

/** A line no further than this from a curve (mean edge lengths) goes on it… */
export const CURVE_FOLLOW_EDGES = 2;
/**
 * …or no further than this share of the specimen's size S (%), when that is more: a hand is no steadier on a fine mesh, where two edges
 * are next to nothing. The other lengths here grow with it (`CurveRails.unit`).
 */
export const CURVE_FOLLOW_SIZE_PCT = 3;
/**
 * It does where it stays that near for at least this long, along the line and along the curve (mean edge lengths): one that only crosses it
 * does not. A stretch from one point of the curve to another that never leaves its side goes on it however short.
 */
export const CURVE_FOLLOW_MIN_EDGES = 6;
/** A line comes to a curve, or leaves it, over this much of its way (mean edge lengths), unless they meet sooner. */
const EASE_EDGES = 3;
/** From one of the line's points to the next, the nearest place on the curve does not jump further than this (mean edge lengths): the curve's other side is another run. */
const JUMP_EDGES = 6;

export interface RailCurve {
  id: string;
  points: readonly Vec3[];
  closed: boolean;
}

/** A point of a curve near a place: which curve, which of its points, how far. */
export interface RailPoint {
  curve: number;
  k: number;
  d: number;
}

/** The curves a new line may go on, their points found by place. */
export class CurveRails {
  private readonly cells = new Map<number, number[]>();
  /** Every point of every curve: the curve, and which of its points. */
  private readonly owner: Int32Array;
  private readonly at: Int32Array;
  /** How far along its curve each point lies, and (at the end) the curve's length, the way back to its start counted when closed. */
  private readonly arcs: Float64Array[];
  /** What the lengths given in mean edge lengths are taken in: the mesh's, or longer on a fine one (`CURVE_FOLLOW_SIZE_PCT`). */
  readonly unit: number;

  /** `meanEdge`: the mesh's; `size`: the specimen's S, null without one. Both in the curves' unit. */
  constructor(
    readonly curves: readonly RailCurve[],
    readonly meanEdge: number,
    size: number | null = null,
  ) {
    this.unit = Math.max(meanEdge, (distanceAt(size, CURVE_FOLLOW_SIZE_PCT) ?? 0) / CURVE_FOLLOW_EDGES);
    const n = curves.reduce((s, c) => s + c.points.length, 0);
    this.owner = new Int32Array(n);
    this.at = new Int32Array(n);
    this.arcs = curves.map((c) => {
      const arc = new Float64Array(c.points.length + 1);
      for (let k = 1; k < c.points.length; k++) arc[k] = arc[k - 1] + dist(c.points[k - 1], c.points[k]);
      const last = c.points.length - 1;
      arc[last + 1] = last < 0 ? 0 : arc[last] + (c.closed ? dist(c.points[last], c.points[0]) : 0);
      return arc;
    });
    let q = 0;
    curves.forEach((c, i) =>
      c.points.forEach((p, k) => {
        this.owner[q] = i;
        this.at[q] = k;
        const key = this.key(this.cell(p[0]), this.cell(p[1]), this.cell(p[2]));
        const cell = this.cells.get(key);
        if (cell) cell.push(q);
        else this.cells.set(key, [q]);
        q++;
      }),
    );
  }

  /** How near a line has to be to a curve to go on it. */
  get reach(): number {
    return CURVE_FOLLOW_EDGES * this.unit;
  }

  private cell(x: number): number {
    return Math.floor(x / this.reach);
  }

  /** Cells far apart may share a key; that costs a look at points too far away, no more. */
  private key(x: number, y: number, z: number): number {
    return Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  }

  /** The nearest point of each curve within reach of `p` (none of the curve `leave`). */
  near(p: Vec3, leave: string | null = null): RailPoint[] {
    const out: RailPoint[] = [];
    const cx = this.cell(p[0]), cy = this.cell(p[1]), cz = this.cell(p[2]);
    const within = this.reach * this.reach;
    for (let x = cx - 1; x <= cx + 1; x++)
      for (let y = cy - 1; y <= cy + 1; y++)
        for (let z = cz - 1; z <= cz + 1; z++) {
          const cell = this.cells.get(this.key(x, y, z));
          if (!cell) continue;
          for (const q of cell) {
            const curve = this.owner[q], k = this.at[q], a = this.curves[curve].points[k];
            const d2 = (a[0] - p[0]) ** 2 + (a[1] - p[1]) ** 2 + (a[2] - p[2]) ** 2;
            if (d2 > within || this.curves[curve].id === leave) continue;
            const d = Math.sqrt(d2);
            const had = out.find((r) => r.curve === curve);
            if (!had) out.push({ curve, k, d });
            else if (d < had.d) {
              had.k = k;
              had.d = d;
            }
          }
        }
    return out;
  }

  /** The nearest point of any curve within reach of `p` (none of the curve `leave`), or null. */
  nearest(p: Vec3, leave: string | null = null): Vec3 | null {
    let best: RailPoint | null = null;
    for (const r of this.near(p, leave)) if (!best || r.d < best.d) best = r;
    return best ? this.point(best.curve, best.k) : null;
  }

  point(curve: number, k: number): Vec3 {
    return this.curves[curve].points[k] as Vec3;
  }

  /** The curve's point `n` after `k` (before it when negative), round a closed one; null past an end. */
  step(curve: number, k: number, n: number): number | null {
    const c = this.curves[curve], count = c.points.length;
    if (c.closed) return (((k + n) % count) + count) % count;
    return k + n >= 0 && k + n < count ? k + n : null;
  }

  /** How far along the curve from its point `a` to `b`, negative against its direction: round a closed one, the shorter way. */
  along(curve: number, a: number, b: number): number {
    const arc = this.arcs[curve];
    const d = arc[b] - arc[a];
    if (!this.curves[curve].closed) return d;
    const whole = arc[arc.length - 1];
    return d > whole / 2 ? d - whole : d <= -whole / 2 ? d + whole : d;
  }
}

/**
 * The curves a line drawn on a specimen of this type goes on where it runs along them. On a generic specimen within `CURVE_FOLLOW_EDGES` alone, whatever its
 * size S: lines side by side there, as engraved ones are, may lie closer than that share of it. On a flake none (null), whose retouch curves run close beside its edge.
 * The outline of a core's face leads no line: it may be drawn roughly, and what is drawn after it goes by the ridges.
 */
export const railsFor = (specimen: SpecimenType, curves: ReadonlyArray<RailCurve & Pick<Curve, 'attributes'>>, meanEdge: number, size: number | null): CurveRails | null =>
  specimen === 'flake' || !(meanEdge > 0) ? null : new CurveRails(curves.filter((c) => c.attributes.type !== FACE_OUTLINE), meanEdge, specimen === 'generic' ? null : size);

/** A stretch of a line: its own way over mesh vertices (`chain`), or on a curve, by these of its points in turn (`ks`). */
export type LinePart = { chain: number[] } | { curve: number; ks: number[] };

/** What following needs of the mesh the line is traced on. */
export interface FollowSurface {
  /** Where a mesh vertex lies. */
  point: (v: number) => Vec3;
  /** The mesh vertex a point of a curve goes by. */
  vertexOf: (p: Vec3) => number;
  /** The way between two vertices over the mesh, both included; null: none. */
  way: (from: number, to: number) => ArrayLike<number> | null;
}

/** The line's points `from` to `to` lie within reach of a curve: the nearest of its points at each, and how far along it that is from the first. */
interface Run {
  curve: number;
  from: number;
  to: number;
  ks: number[];
  s: number[];
}

const dist = (a: Vec3, b: Vec3): number => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

/** Where a line keeps near a curve for long enough, on each curve by itself. `goesThrough`: whether a run's curve goes through the line's point `i`. */
function runsOf(line: readonly Vec3[], arc: Float64Array, rails: CurveRails, leave: string | null, goesThrough: (r: Run, i: number) => boolean): Run[] {
  const least = CURVE_FOLLOW_MIN_EDGES * rails.unit, jump = JUMP_EDGES * rails.unit;
  const out: Run[] = [];
  const open = new Map<number, Run>();
  const close = (r: Run) => {
    open.delete(r.curve);
    const long = arc[r.to] - arc[r.from] >= least && Math.abs(r.s[r.s.length - 1]) >= least;
    if (long || (r.from === 0 && r.to === line.length - 1 && r.s[r.s.length - 1] !== 0 && goesThrough(r, 0) && goesThrough(r, r.to))) out.push(r);
  };
  line.forEach((p, i) => {
    for (const { curve, k } of rails.near(p, leave)) {
      const r = open.get(curve);
      const on = r ? rails.along(curve, r.ks[r.ks.length - 1], k) : 0;
      if (r && Math.abs(on) <= jump) {
        r.to = i;
        r.ks.push(k);
        r.s.push(r.s[r.s.length - 1] + on);
        continue;
      }
      if (r) close(r);
      open.set(curve, { curve, from: i, to: i, ks: [k], s: [0] });
    }
    for (const r of [...open.values()]) if (r.to < i) close(r);
  });
  for (const r of [...open.values()]) close(r);
  return out;
}

/** Of the runs, those to go by, one after the other: the one that starts first, then of those there before it ends the one that goes furthest beyond. */
function chosenRuns(runs: readonly Run[], arc: Float64Array, reach: number): Run[] {
  const out: Run[] = [];
  for (;;) {
    const last = out[out.length - 1];
    const end = last ? last.to : -1;
    // (going over to another curve for the last bit of the way is not worth it)
    const on = last ? runs.filter((r) => r.from <= end && r.to > end && arc[r.to] - arc[end] >= reach) : [];
    const next = on.length ? on : runs.filter((r) => r.from > end);
    if (!next.length) return out;
    out.push(next.reduce((a, b) => (on.length ? (b.to > a.to ? b : a) : b.from < a.from || (b.from === a.from && b.to > a.to) ? b : a)));
  }
}

/** A place on a run's curve: one of its points, and how far along the run that is. */
interface Mark {
  k: number;
  s: number;
}

/** Where the line goes over between its own way and a curve: the line's point its own way goes to, and the place on the curve; `met`: the curve goes through that point of the line. */
interface Joint {
  own: number;
  mark: Mark;
  met: boolean;
}

/** A run the line goes by, from one place on its curve to another; a joint where it comes from its own way, or goes back to it. */
interface Leg {
  run: Run;
  from: Joint | Mark;
  to: Joint | Mark;
}

const isJoint = (x: Joint | Mark): x is Joint => 'mark' in x;
const markOf = (x: Joint | Mark): Mark => (isJoint(x) ? x.mark : x);

/**
 * Where a traced line goes when it keeps to the curves it runs along (`CURVE_FOLLOW_EDGES`, `CURVE_FOLLOW_MIN_EDGES`): its parts in
 * order, or null when it runs along none. `chain`: the line's mesh vertices; `leave`: a curve not to go on (the one being changed).
 */
export function followCurves(chain: ArrayLike<number>, rails: CurveRails, on: FollowSurface, leave: string | null = null): LinePart[] | null {
  const n = chain.length;
  if (n < 2 || !rails.curves.length) return null;
  const line = Array.from({ length: n }, (_, i) => on.point(chain[i]));
  const arc = new Float64Array(n);
  for (let i = 1; i < n; i++) arc[i] = arc[i - 1] + dist(line[i - 1], line[i]);
  /** An edge of the mesh, which tells whether two curves meet; and how long a line takes from its own way onto a curve. */
  const e = rails.meanEdge, ease = EASE_EDGES * rails.unit;
  const vertex = (r: Run, m: Mark): number => on.vertexOf(rails.point(r.curve, m.k));
  /** The run's curve at the line's point `i`, and `n` of the curve's points from there (null past its end). */
  const markAt = (r: Run, i: number, n = 0): Mark | null => {
    const k = r.ks[i - r.from], at = rails.step(r.curve, k, n);
    return at === null ? null : { k: at, s: r.s[i - r.from] + rails.along(r.curve, k, at) };
  };
  /** The place about there where the run's curve goes through the line's point `i` (its vertex); null when it does not. */
  const through = (r: Run, i: number): Mark | null => {
    for (const n of [0, 1, -1]) {
      const mark = markAt(r, i, n);
      if (mark && vertex(r, mark) === chain[i]) return mark;
    }
    return null;
  };
  let runs = chosenRuns(runsOf(line, arc, rails, leave, (r, i) => through(r, i) !== null), arc, rails.reach);
  if (!runs.length) return null;

  /** Where the line comes onto the run's curve (`dir` 1, from its start), or leaves it (−1, back from its end). */
  const joint = (r: Run, dir: 1 | -1): Joint => {
    const first = dir === 1 ? r.from : r.to, last = dir === 1 ? r.to : r.from;
    for (let i = first; ; i += dir) {
      const mark = through(r, i);
      if (mark) return { own: i, mark, met: true };
      if (i === last || Math.abs(arc[i] - arc[first]) >= ease) return { own: first, mark: markAt(r, i)!, met: false };
    }
  };
  /** Where the line goes over from one curve to the next, the two runs overlapping: where the curves are nearest each other there, when that is within an edge; else a little apart. */
  const crossover = (a: Run, b: Run): [Mark, Mark] => {
    const marks = (r: Run): Mark[] => {
      const out: Mark[] = [];
      const add = (m: Mark | null) => m && !out.some((x) => x.k === m.k) && out.push(m);
      for (let n = -3; n < 0; n++) add(markAt(r, b.from, n));
      for (let i = b.from; i <= a.to; i++) add(markAt(r, i));
      for (let n = 1; n <= 3; n++) add(markAt(r, a.to, n));
      return out;
    };
    let best: [Mark, Mark] | null = null, least = e;
    const others = marks(b);
    for (const p of marks(a))
      for (const q of others) {
        const d = dist(rails.point(a.curve, p.k), rails.point(b.curve, q.k));
        if (d >= least) continue;
        least = d;
        best = [p, q];
      }
    if (best) return best;
    const middle = (arc[b.from] + arc[a.to]) / 2;
    let i = a.to, j = b.from;
    while (i > a.from && arc[i] > middle - ease / 2) i--;
    while (j < b.to && arc[j] < middle + ease / 2) j++;
    return [markAt(a, i)!, markAt(b, j)!];
  };
  const way = (r: Run): number => Math.sign(r.s[r.s.length - 1]);

  // the runs with where each begins and ends on its curve; one with hardly anything left between its two joints goes
  let legs: Leg[];
  for (;;) {
    const over = runs.map((r, m) => (m + 1 < runs.length && runs[m + 1].from <= r.to ? crossover(r, runs[m + 1]) : null));
    legs = runs.map((run, m) => ({ run, from: over[m - 1]?.[1] ?? joint(run, 1), to: over[m]?.[0] ?? joint(run, -1) }));
    const short = legs.findIndex((l) => {
      const whole = isJoint(l.from) && isJoint(l.to) && l.from.met && l.to.met && l.from.own === 0 && l.to.own === n - 1;
      return way(l.run) * (markOf(l.to).s - markOf(l.from).s) < (whole ? Number.EPSILON : rails.reach);
    });
    if (short < 0) break;
    runs = runs.filter((_, m) => m !== short);
    if (!runs.length) return null;
  }

  const parts: LinePart[] = [];
  /** Its own way since the last curve it was on, and the line's point that goes on from. */
  let own: number[] = [chain[0]], at = 0;
  const goOn = (to: number) => {
    for (at++; at <= to; at++) own.push(chain[at]);
    at = to;
  };
  /** Its own way goes over the mesh to a vertex. */
  const goTo = (v: number) => {
    const from = own[own.length - 1];
    const steps = from === v ? [] : on.way(from, v);
    if (steps) for (let i = 1; i < steps.length; i++) own.push(steps[i]);
  };
  legs.forEach(({ run, from, to }, m) => {
    if (isJoint(from)) {
      goOn(from.own);
      if (!from.met) goTo(vertex(run, from.mark));
      parts.push({ chain: own });
    } else {
      // from the curve before: straight on where they meet
      const before = legs[m - 1];
      const a = markOf(before.to);
      if (dist(rails.point(before.run.curve, a.k), rails.point(run.curve, from.k)) > e) {
        own = [vertex(before.run, a)];
        goTo(vertex(run, from));
        parts.push({ chain: own });
      }
    }
    const ks: number[] = [];
    for (let k: number | null = markOf(from).k; k !== null; k = rails.step(run.curve, k, way(run))) {
      ks.push(k);
      if (k === markOf(to).k || ks.length > rails.curves[run.curve].points.length) break;
    }
    parts.push({ curve: run.curve, ks });
    if (!isJoint(to)) return;
    own = [vertex(run, to.mark)];
    if (!to.met) goTo(chain[to.own]);
    at = to.own;
  });
  goOn(n - 1);
  parts.push({ chain: own });
  return parts;
}

/** How many of a curve's points either side of the place a line comes to it, and how many of the line's before that place, are looked at for one they share; more on a fine mesh, as the way there is longer (`CurveRails.unit`). */
const ABOUT_POINTS = 5;
const TAIL_POINTS = 12;

/**
 * A line's own way that ends on a curve, at its point `ks[0]`, cut where it first goes through a vertex the curve goes through about
 * there: the curve is taken from there on, or a sliver would be left between the two.
 */
function metSooner(pts: Vec3[], ks: number[], curve: number, rails: CurveRails, on: FollowSurface): { pts: Vec3[]; ks: number[] } {
  const way = ks.length > 1 && rails.step(curve, ks[0], 1) !== ks[1] ? -1 : 1;
  const finer = rails.unit / rails.meanEdge, about = Math.ceil(ABOUT_POINTS * finer), tail = Math.ceil(TAIL_POINTS * finer);
  const before: number[] = [];
  for (let n = 1; n <= about; n++) {
    const k = rails.step(curve, ks[0], -n * way);
    if (k === null || ks.includes(k)) break;
    before.unshift(k);
  }
  const rail = [...before, ...ks];
  const vertices = rail.slice(0, before.length + about).map((k) => on.vertexOf(rails.point(curve, k)));
  for (let i = Math.max(1, pts.length - tail); i < pts.length - 1; i++) {
    const j = vertices.lastIndexOf(on.vertexOf(pts[i]));
    if (j >= 0) return { pts: [...pts.slice(0, i), rails.point(curve, rail[j])], ks: rail.slice(j) };
  }
  return { pts, ks };
}

/**
 * The points of a line that goes on curves for some of its way (`followCurves`): a curve's points as they are, and its own way as
 * `lay` draws it from its vertices, between the curves' points it comes from and goes to (null: an end of the line, which stays).
 */
export function followedPoints(parts: readonly LinePart[], rails: CurveRails, on: FollowSurface, lay: (chain: number[], from: Vec3 | null, to: Vec3 | null) => Vec3[]): Vec3[] {
  const onCurve = parts.map((p) => ('curve' in p ? { curve: p.curve, ks: p.ks } : null));
  const ownWay = parts.map((p, i) => {
    if ('curve' in p) return null;
    const before = onCurve[i - 1], after = onCurve[i + 1];
    let pts = lay(p.chain, before ? rails.point(before.curve, before.ks[before.ks.length - 1]) : null, after ? rails.point(after.curve, after.ks[0]) : null);
    if (after && pts.length > 1) ({ pts, ks: after.ks } = metSooner(pts, after.ks, after.curve, rails, on));
    if (before && pts.length > 1) {
      const back = metSooner([...pts].reverse(), [...before.ks].reverse(), before.curve, rails, on);
      pts = back.pts.reverse();
      before.ks = back.ks.reverse();
    }
    return pts;
  });
  const line: { p: Vec3; onCurve: boolean }[] = [];
  parts.forEach((_, i) => {
    const way = ownWay[i], rail = onCurve[i];
    // where an own way meets a curve the point is the curve's; but an end of the line on a curve stays where it was put (both go by one vertex)
    if (way) for (const p of way.length > 1 ? way.slice(onCurve[i - 1] ? 1 : 0, onCurve[i + 1] ? -1 : undefined) : way) line.push({ p, onCurve: false });
    if (rail) for (const k of rail.ks.slice(ownWay[i - 1]?.length === 1 ? 1 : 0, ownWay[i + 1]?.length === 1 ? -1 : undefined)) line.push({ p: rails.point(rail.curve, k), onCurve: true });
  });
  return withoutSpurs(line, on);
}

/** The line without going out and back: where it comes to a vertex it went through before, by way of a curve, what lies between is left out. */
function withoutSpurs(line: readonly { p: Vec3; onCurve: boolean }[], on: FollowSurface): Vec3[] {
  const out: { p: Vec3; onCurve: boolean; v: number }[] = [];
  /** Where in `out` a vertex was first gone through. */
  const first = new Map<number, number>();
  for (const q of line) {
    const v = on.vertexOf(q.p), at = first.get(v), last = out[out.length - 1];
    if (at === undefined) first.set(v, out.length);
    else if (last.v === v) {
      // (from one curve to another at a vertex they share: one point of it does)
      if (q.onCurve && last.onCurve) continue;
    } else if (q.onCurve || out.slice(at).some((o) => o.onCurve)) {
      for (const o of out.splice(at + 1)) if (first.get(o.v)! > at) first.delete(o.v);
      continue;
    }
    out.push({ ...q, v });
  }
  // (the line's end stays the one put)
  if (out.length > 1) out[out.length - 1].p = line[line.length - 1].p;
  return out.map((o) => o.p);
}
