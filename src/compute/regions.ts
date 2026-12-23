import { isFace } from '../core/fields';
import type { Region, RegionType, ScarVector, Vec3 } from '../core/types';
import { edgeId, partitionFacesSteps, type EdgeTable } from './meshGeometry';
import { distanceAt } from './sampling';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * Mesh edges along a traced line, as vertex pairs (a0, b0, a1, b1, …): each
 * point goes to its nearest vertex, and consecutive vertices that are not
 * neighbours are joined by the shortest path over mesh edges (`path`), found from
 * the higher-numbered of the two: of several equally short ones it is then the same
 * whichever way the line runs, and two lines with a stretch in common share its edges.
 */
export function* polylineEdgesSteps(
  points: Vec3[],
  closed: boolean,
  nearestVertex: (p: Vec3) => number,
  edges: EdgeTable,
  path: (from: number, to: number) => ArrayLike<number> | null,
): Steps<number[]> {
  const verts: number[] = [];
  for (let i = 0; i < points.length; i++) {
    if (i % 64 === 0) yield;
    verts.push(nearestVertex(points[i]));
  }
  if (closed && verts.length > 2) verts.push(verts[0]);
  const out: number[] = [];
  for (let i = 1; i < verts.length; i++) {
    if (i % 64 === 0) yield;
    const a = verts[i - 1], b = verts[i];
    if (a === b) continue;
    if (edgeId(edges, a, b) >= 0) {
      out.push(a, b);
      continue;
    }
    const chain = path(Math.max(a, b), Math.min(a, b));
    yield;
    if (!chain) continue;
    if (a > b) for (let k = 1; k < chain.length; k++) out.push(chain[k - 1], chain[k]);
    else for (let k = chain.length - 1; k > 0; k--) out.push(chain[k], chain[k - 1]);
  }
  return out;
}

/** An open curve's end this near another curve (in mean edge lengths) meets it. */
export const JOIN_REACH_EDGES = 4;
/** Open ends that lie near each other meet in one vertex from this many on; fewer go to the nearest curve, each for itself. */
export const MEETING_ENDS = 3;

/** An arrow's start in no piece (on a boundary curve, as on a core's edge) is walked toward its end at most this share of its length… */
export const START_WALK_SHARE = 0.1;
/** …and at most this many mean edge lengths, to find the piece it starts in. */
export const START_WALK_EDGES = 4;
/** The piece an arrow's start lies in is the arrow's when it runs there for at least this share of its length… */
export const ARROW_START_SHARE = 0.1;
/** …and at least this share of the specimen's size S (%)… */
export const ARROW_START_SIZE_PCT = 3;
/** …or, without S, this many mean edge lengths. */
export const ARROW_START_EDGES = 2;
/** So many places along an arrow, evenly spaced, say how long it runs in each piece. */
export const ARROW_SAMPLES = 80;

/** An arrow, as far as the piece it starts in goes. */
export type ArrowEnds = Pick<ScarVector, 'start' | 'end'>;

/**
 * The piece an arrow starts in. That of its start; or (the start on a curve dividing the surface, as on a core's edge) the first piece
 * met walking from there toward its end, no further than `START_WALK_SHARE` of the arrow and `START_WALK_EDGES` mean edges. But an arrow
 * that hardly runs in that piece (`ARROW_START_SHARE`, `ARROW_START_SIZE_PCT`), or for which there is none, is of the piece it runs in the
 * longest: an outline drawn by hand misses the core's edge by a little, and an arrow drawn from the edge then starts in the gap between two
 * outlines, or on the core's other face. The start comes first all the same: a scar cut through its middle by a later one may
 * have less of its own arrow than that one.
 * `pieceAt` takes a point to the piece of the surface nearest it (so the line keeps to the surface), -1 on a dividing curve, where the
 * arrow is in no piece. `size`: the specimen's S, null without one. -1: none.
 */
export function startPiece({ start, end }: ArrowEnds, { meanEdge, size }: { meanEdge: number; size: number | null }, pieceAt: (p: Vec3) => number): number {
  const at = (s: number): number => pieceAt([start[0] + (end[0] - start[0]) * s, start[1] + (end[1] - start[1]) * s, start[2] + (end[2] - start[2]) * s]);
  const len = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2]);
  let first = pieceAt(start);
  const reach = Math.min(START_WALK_SHARE * len, START_WALK_EDGES * meanEdge);
  if (first < 0 && reach > 0) {
    // a quarter of an edge a step: no piece is stepped over
    const n = Math.max(1, Math.ceil(reach / (meanEdge / 4)));
    for (let k = 1; k <= n && first < 0; k++) first = at((reach * k) / n / len);
  }
  if (!(len > 0)) return first;
  const least = Math.max(ARROW_START_SHARE * len, distanceAt(size, ARROW_START_SIZE_PCT) ?? ARROW_START_EDGES * meanEdge);
  /** How many of the places lie in each piece; that many in the first settle it. */
  const places = new Map<number, number>();
  const enough = Math.ceil((least / len) * ARROW_SAMPLES - 1e-9);
  for (let k = 0; k < ARROW_SAMPLES; k++) {
    const c = at((k + 0.5) / ARROW_SAMPLES);
    if (c < 0) continue;
    const n = (places.get(c) ?? 0) + 1;
    places.set(c, n);
    if (c === first && n >= enough) return first;
  }
  // (as long in another: the first)
  let longest = first;
  for (const [c, n] of places) if (n > (places.get(longest) ?? 0)) longest = c;
  return longest;
}

/**
 * The scars whose arrows start in `piece` (`pieceOf`: the piece an arrow starts in, by `startPiece`), in their order; and the one a new scar
 * region there takes: the only such scar not linked to a region yet (null: none, or more than one: the user says which).
 */
export function scarCandidates(
  scars: ReadonlyArray<{ id: string; vector?: ArrowEnds | null }>,
  piece: number,
  pieceOf: (v: ArrowEnds) => number,
  taken: ReadonlySet<string | null> = new Set(),
): { ids: string[]; sole: string | null } {
  const ids = piece < 0 ? [] : scars.filter((s) => s.vector && pieceOf(s.vector) === piece).map((s) => s.id);
  const free = ids.filter((id) => !taken.has(id));
  return { ids, sole: free.length === 1 ? free[0] : null };
}

/**
 * An open curve's end: whether it is joined, and how far the nearest curve it goes to lies. A curve that goes to the boundary
 * curves first (`toBoundary`) is joined when it reaches one of them, so that the upper layer (or its band) closes; another when it
 * reaches any curve.
 */
export interface CurveEnd {
  /** It lies on such a curve, or was linked to one. */
  joined: boolean;
  /** How far the nearest such curve's nearest vertex lies, in the mesh's units (0: on it); null: there is none. */
  distance: number | null;
  /** That curve (an index into the curves), or −1: none. */
  curve: number;
}

/** The curves' mesh edges with the links of their open ends, and how each open curve's two ends (start, end) stand (null: closed, or too short to have ends). */
export interface JoinedCurves {
  chains: number[][];
  ends: Array<[CurveEnd, CurveEnd] | null>;
}

/**
 * The open ends that are to meet in one point: those within `reach` of each other, and of each other's neighbours, as long as no two
 * of a group lie more than twice as far apart; the nearest are put together first. Only groups of `MEETING_ENDS` and more.
 * `at`: each end's vertex. Indices into `at`.
 */
function meetingEnds(at: readonly number[], reach: number, distance: (a: number, b: number) => number): number[][] {
  const pairs: Array<{ a: number; b: number; d: number }> = [];
  for (let a = 0; a < at.length; a++)
    for (let b = a + 1; b < at.length; b++) {
      const d = distance(at[a], at[b]);
      if (d <= reach) pairs.push({ a, b, d });
    }
  pairs.sort((x, y) => x.d - y.d || x.a - y.a || x.b - y.b);
  const group = at.map((_, i) => [i]);
  for (const { a, b } of pairs) {
    const g = group[a], other = group[b];
    if (g === other || g.some((i) => other.some((j) => distance(at[i], at[j]) > 2 * reach))) continue;
    g.push(...other);
    for (const j of other) group[j] = g;
  }
  return [...new Set(group)].filter((g) => g.length >= MEETING_ENDS);
}

/**
 * Open curves that stop a little short of another curve are joined to it, or the two sides of them would run into
 * each other through the gap: `chains` the curves' mesh edges (vertex pairs), `positions` the mesh's.
 * Where several stop short of the point they should meet in (`meetingEnds`), they all go to one vertex: the end with the least sum of
 * distances to the others, or, where a curve of none of them passes within reach of one, that curve's vertex with the least sum
 * (none further than two of them may lie apart).
 * `boundary`: the curves that also cut the upper layer. An end of one of them goes to another of them when one is within reach,
 * whatever lies nearer: the upper layer is cut along these alone, and a join to any other curve would leave it open.
 * `toBoundary`: the curves that go to them first (these, and a curve that needs to close off a stretch of a face against them).
 * Each open end says whether it is joined and how far the nearest curve it would go to lies, within reach or not (`CurveEnd`).
 */
export function* joinOpenEndsSteps(chains: readonly number[][], open: readonly boolean[], positions: ArrayLike<number>, reach: number, path: (from: number, to: number) => ArrayLike<number> | null, boundary: readonly boolean[] = [], toBoundary: readonly boolean[] = boundary): Steps<JoinedCurves> {
  /** The ways the curves get from their two ends (start, end). */
  const links = chains.map((): [number[], number[]] => [[], []]);
  const ends: JoinedCurves['ends'] = chains.map(() => null);
  /** Among these curves: whether the end lies on one, the vertex of one nearest it within reach, and the nearest of them at all (its distance, its curve). */
  const nearest = (i: number, end: number, among: (j: number) => boolean): { there: boolean; best: number; bestCurve: number; least: number; curve: number } => {
    let best = -1, bestCurve = -1, within = reach * reach, there = false, least = Infinity, curve = -1;
    for (let j = 0; j < chains.length && !there; j++) {
      if (j === i || !among(j)) continue;
      for (const v of chains[j]) {
        if (v === end) {
          there = true;
          least = 0;
          curve = j;
          break;
        }
        const d = (positions[3 * v] - positions[3 * end]) ** 2 + (positions[3 * v + 1] - positions[3 * end + 1]) ** 2 + (positions[3 * v + 2] - positions[3 * end + 2]) ** 2;
        if (d <= within) {
          within = d;
          best = v;
          bestCurve = j;
        }
        if (d < least) {
          least = d;
          curve = j;
        }
      }
    }
    return { there, best, bestCurve, least, curve };
  };
  /** One of a curve's two ends, at a vertex. */
  interface End {
    i: number;
    which: 0 | 1;
    v: number;
    at: CurveEnd;
  }
  /** The curve gets the way over the mesh from its end to `to`; false when there is none. */
  const link = function* (e: End, to: number): Steps<boolean> {
    if (e.v === to) return true;
    const way = path(e.v, to);
    yield;
    if (!way) return false;
    for (let k = 1; k < way.length; k++) links[e.i][e.which].push(way[k - 1], way[k]);
    return true;
  };
  /** An end that lies on no curve yet and goes to no boundary curve: where it would go for itself, and whether it is judged by that. */
  interface Free extends End {
    best: number;
    bestCurve: number;
    judged: boolean;
  }
  const free: Free[] = [];
  for (let i = 0; i < chains.length; i++) {
    yield;
    const chain = chains[i];
    if (!open[i] || chain.length < 2) continue;
    const pair: CurveEnd[] = [];
    for (const which of [0, 1] as const) {
      const v = which === 0 ? chain[0] : chain[chain.length - 1];
      const first = toBoundary[i] ? nearest(i, v, (j) => !!boundary[j]) : null;
      const any = first && (first.there || first.best >= 0) ? first : nearest(i, v, () => true);
      // what it is judged by: the boundary curves for a curve that goes to them first (none of them: any curve)
      const judge = first && first.curve >= 0 ? first : any;
      const at: CurveEnd = { joined: judge.there, distance: judge.curve >= 0 ? Math.sqrt(judge.least) : null, curve: judge.curve };
      pair.push(at);
      if (any.there) continue;
      if (any !== first) free.push({ i, which, v, at, best: any.best, bestCurve: any.bestCurve, judged: any === judge });
      else if (yield* link({ i, which, v, at }, any.best)) {
        at.joined = true;
        at.curve = any.bestCurve;
      }
    }
    ends[i] = [pair[0], pair[1]];
  }
  const distance = (a: number, b: number) => Math.sqrt((positions[3 * a] - positions[3 * b]) ** 2 + (positions[3 * a + 1] - positions[3 * b + 1]) ** 2 + (positions[3 * a + 2] - positions[3 * b + 2]) ** 2);
  const groups = meetingEnds(free.map((e) => e.v), reach, distance).map((g) => g.map((k) => free[k]));
  for (const g of groups) {
    yield;
    const mine = new Set(g.map((e) => e.i));
    const sum = (v: number) => g.reduce((s, e) => s + distance(e.v, v), 0);
    let to = -1, least = Infinity, passing = -1;
    const offer = (v: number, curve: number) => {
      const s = sum(v);
      if (s < least) {
        least = s;
        to = v;
        passing = curve;
      }
    };
    // (within reach of one of them, and no further from any than two of them may lie apart)
    const near = (v: number) => g.some((e) => distance(e.v, v) <= reach) && g.every((e) => distance(e.v, v) <= 2 * reach);
    for (let j = 0; j < chains.length; j++) if (!mine.has(j)) for (const v of new Set(chains[j])) if (near(v)) offer(v, j);
    if (to < 0) for (const e of g) offer(e.v, -1);
    for (const e of g) {
      if (!(yield* link(e, to))) continue;
      // a curve judged by the boundary curves has to meet one of them there
      e.at.joined = e.judged || (passing >= 0 && !!boundary[passing]) || g.some((o) => o !== e && boundary[o.i]);
      if (e.at.joined && passing >= 0) e.at.curve = passing;
    }
  }
  const met = new Set(groups.flat());
  for (const e of free) {
    if (met.has(e) || e.best < 0 || !(yield* link(e, e.best)) || !e.judged) continue;
    e.at.joined = true;
    e.at.curve = e.bestCurve;
  }
  return { chains: chains.map((c, i) => [...c, ...links[i][0], ...links[i][1]]), ends };
}

/** The same at once (tests, small meshes). */
export const polylineEdges = (points: Vec3[], closed: boolean, nearestVertex: (p: Vec3) => number, edges: EdgeTable, path: (from: number, to: number) => ArrayLike<number> | null): number[] =>
  runSync(polylineEdgesSteps(points, closed, nearestVertex, edges, path));

export interface Partition {
  /** Region of each triangle. */
  region: Uint32Array;
  count: number;
  /** Surface area of each region. */
  areas: Float64Array;
  /** Of each region the sum of its triangles' centres, each by its area (three numbers a region, the positions' coordinates): over the area, its centroid. */
  moments: Float64Array;
}

/** Regions of the surface separated by the `barrier` edges, with their areas and where they lie. */
export function* regionsSteps(positions: ArrayLike<number>, index: ArrayLike<number>, edges: EdgeTable, barrier: ArrayLike<number>): Steps<Partition> {
  const { region, count } = yield* partitionFacesSteps(index, barrier, edges);
  const areas = new Float64Array(count), moments = new Float64Array(3 * count);
  const p = positions;
  for (let t = 0; 3 * t + 2 < index.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * t], b = 3 * index[3 * t + 1], c = 3 * index[3 * t + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const r = region[t], area = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    areas[r] += area;
    for (let k = 0; k < 3; k++) moments[3 * r + k] += (area * (p[a + k] + p[b + k] + p[c + k])) / 3;
  }
  return { region, count, areas, moments };
}

/** The pieces a line borders: `barrier` its mesh edges, as vertex pairs (only the pieces the line touches: a mesh may have others apart from it). */
export function* piecesAlongSteps(index: ArrayLike<number>, edges: EdgeTable, barrier: ArrayLike<number>, partition: Partition): Steps<number[]> {
  const onLine = new Uint8Array(edges.v0.length);
  for (let i = 0; i + 1 < barrier.length; i += 2) {
    const e = edgeId(edges, barrier[i], barrier[i + 1]);
    if (e >= 0) onLine[e] = 1;
  }
  const touching = new Uint8Array(partition.count);
  const n = Math.floor(index.length / 3);
  for (let t = 0; t < n; t++) {
    if (t % YIELD_EVERY === 0) yield;
    if (onLine[edges.ofSide[3 * t]] || onLine[edges.ofSide[3 * t + 1]] || onLine[edges.ofSide[3 * t + 2]]) touching[partition.region[t]] = 1;
  }
  const out: number[] = [];
  for (let c = 0; c < partition.count; c++) if (touching[c]) out.push(c);
  return out;
}

/**
 * Where the smaller of the pieces along a closed line lies (a point of the triangle nearest
 * the piece's centre), for the platform outline: `barrier` the line's mesh edges, as
 * vertex pairs, `partition` the pieces it makes. Null when it does not part the surface.
 */
export function* smallerPieceSteps(positions: ArrayLike<number>, index: ArrayLike<number>, edges: EdgeTable, barrier: ArrayLike<number>, partition: Partition): Steps<{ seed: Vec3; area: number } | null> {
  const sides = yield* piecesAlongSteps(index, edges, barrier, partition);
  if (sides.length < 2) return null;
  const piece = sides.reduce((best, c) => (partition.areas[c] < partition.areas[best] ? c : best), sides[0]);
  const seed = yield* pieceSeedSteps(positions, index, partition, piece);
  return { seed, area: partition.areas[piece] };
}

/** A point in a piece of surface: the middle of the triangle nearest the piece's centre. */
export function* pieceSeedSteps(positions: ArrayLike<number>, index: ArrayLike<number>, partition: Partition, piece: number): Steps<Vec3> {
  const n = Math.floor(index.length / 3);
  const sum = [0, 0, 0];
  let weight = 0;
  const p = positions;
  const centre = (t: number): Vec3 => {
    const a = 3 * index[3 * t], b = 3 * index[3 * t + 1], c = 3 * index[3 * t + 2];
    return [(p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3];
  };
  for (let t = 0; t < n; t++) {
    if (t % YIELD_EVERY === 0) yield;
    if (partition.region[t] !== piece) continue;
    const m = centre(t);
    for (let k = 0; k < 3; k++) sum[k] += m[k];
    weight++;
  }
  const at: Vec3 = [sum[0] / weight, sum[1] / weight, sum[2] / weight];
  let best = Infinity, seed = at;
  for (let t = 0; t < n; t++) {
    if (t % YIELD_EVERY === 0) yield;
    if (partition.region[t] !== piece) continue;
    const m = centre(t);
    const d = (m[0] - at[0]) ** 2 + (m[1] - at[1]) ** 2 + (m[2] - at[2]) ** 2;
    if (d < best) {
      best = d;
      seed = m;
    }
  }
  return seed;
}

/**
 * The upper piece each lower piece lies in. The lower layer is cut along every curve and the upper along
 * some of them, so a lower piece always lies wholly in one upper piece.
 */
export function* overPiecesSteps(lower: Partition, upper: Partition): Steps<Int32Array> {
  const over = new Int32Array(lower.count).fill(-1);
  for (let t = 0; t < lower.region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    over[lower.region[t]] = upper.region[t];
  }
  return over;
}

/** The triangles of these pieces, each piece's by themselves as three vertices each (none: an empty list). `region`: the piece of each triangle. */
export function* trianglesOfPiecesSteps(index: ArrayLike<number>, region: Uint32Array, pieces: readonly number[]): Steps<Map<number, Uint32Array>> {
  if (!pieces.length) return new Map();
  const slot = new Int32Array(pieces.reduce((a, b) => Math.max(a, b)) + 1).fill(-1);
  pieces.forEach((c, i) => (slot[c] = i));
  const at = new Uint32Array(pieces.length);
  for (let t = 0; t < region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const c = region[t];
    if (c < slot.length && slot[c] >= 0) at[slot[c]] += 3;
  }
  const lists = Array.from(at, (n) => new Uint32Array(n));
  at.fill(0);
  for (let t = 0; t < region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const c = region[t], i = c < slot.length ? slot[c] : -1;
    if (i < 0) continue;
    const list = lists[i], k = at[i];
    list[k] = index[3 * t];
    list[k + 1] = index[3 * t + 1];
    list[k + 2] = index[3 * t + 2];
    at[i] = k + 3;
  }
  return new Map(pieces.map((c, i) => [c, lists[i]]));
}

/**
 * A flake's faces among the pieces of the upper layer: the ventral face is the piece under the technological axis
 * (`ventral`), the dorsal face the largest other than it and the platform. None when the two are not apart: the edge and
 * the platform outline together leave a way round (nothing else of a size is left, at least 5 % of the surface).
 */
export function flakeFacePieces(part: Partition, platform: number, ventral: number): { ventral: number; dorsal: number } {
  const none = { ventral: -1, dorsal: -1 };
  if (ventral < 0 || ventral === platform) return none;
  let dorsal = -1, total = 0;
  for (let c = 0; c < part.count; c++) {
    total += part.areas[c];
    if (c !== platform && c !== ventral && (dorsal < 0 || part.areas[c] > part.areas[dorsal])) dorsal = c;
  }
  return dorsal >= 0 && part.areas[dorsal] >= 0.05 * total ? { ventral, dorsal } : none;
}

/** The pieces on either side of a curve: those of the triangles with a side on its mesh edges (`chain`, edge indices). */
export function* piecesBesideSteps(part: Partition, edges: EdgeTable, chain: readonly number[]): Steps<Set<number>> {
  const on = new Set(chain);
  const out = new Set<number>();
  if (!on.size) return out;
  for (let t = 0; t < part.region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    if (on.has(edges.ofSide[3 * t]) || on.has(edges.ofSide[3 * t + 1]) || on.has(edges.ofSide[3 * t + 2])) out.add(part.region[t]);
  }
  return out;
}

/** A triangle at a curve, and how much of the curve (its length) it lies at. */
export interface FaceAtCurve {
  face: number;
  length: number;
}

/**
 * The triangles directly on the left and on the right of a curve, seen from outside, as it runs (`chain`: its mesh edges in that order, as vertex pairs; `sign`: −1 when the triangles
 * are wound inward). An edge it goes along there and back again parts nothing, and is left out.
 */
export function* facesAlongSteps(positions: ArrayLike<number>, index: ArrayLike<number>, edges: EdgeTable, chain: readonly number[], sign: 1 | -1): Steps<{ left: FaceAtCurve[]; right: FaceAtCurve[] }> {
  /** How often the curve goes along an edge from its first vertex to its second, less the times it goes back. */
  const runs = new Map<number, number>();
  for (let i = 0; i + 1 < chain.length; i += 2) {
    const e = edgeId(edges, chain[i], chain[i + 1]);
    if (e >= 0) runs.set(e, (runs.get(e) ?? 0) + (chain[i] === edges.v0[e] ? 1 : -1));
  }
  const on = new Uint8Array(edges.v0.length);
  for (const [e, n] of runs) if (n) on[e] = 1;
  const left: FaceAtCurve[] = [], right: FaceAtCurve[] = [];
  for (let t = 0; 3 * t + 2 < index.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    for (let k = 0; k < 3; k++) {
      const e = edges.ofSide[3 * t + k];
      if (!on[e]) continue;
      const a = 3 * edges.v0[e], b = 3 * edges.v1[e];
      const length = Math.hypot(positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]);
      // a triangle wound outward lies on the left of its own sides
      const along = (index[3 * t + k] === edges.v0[e]) === runs.get(e)! > 0;
      (along === sign > 0 ? left : right).push({ face: t, length });
    }
  }
  return { left, right };
}

/**
 * The back of a core-edge flake beside a back ridge: of the pieces on either side of the ridge (`beside`), the one that is none of the
 * flake's other faces (platform, ventral, dorsal) nor taken already; −1 when the ridge parts nothing from them (it does not reach the
 * edge or the outline at both ends, so both its sides are the dorsal face).
 */
export function backPiece(beside: ReadonlySet<number> | undefined, faces: readonly number[], taken: readonly number[]): number {
  if (!beside) return -1;
  for (const p of beside) if (!faces.includes(p) && !taken.includes(p)) return p;
  return -1;
}

/** The triangles of these pieces. */
export function* facesOfPiecesSteps(partition: Partition, pieces: ReadonlySet<number>): Steps<Uint32Array> {
  const out: number[] = [];
  for (let t = 0; t < partition.region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    if (pieces.has(partition.region[t])) out.push(t);
  }
  return Uint32Array.from(out);
}

/** The triangles of each of these pieces, in one pass over the mesh. */
export function* facesByPieceSteps(partition: Partition, pieces: ReadonlySet<number>): Steps<Map<number, Uint32Array>> {
  const lists = new Map<number, number[]>([...pieces].map((p) => [p, []]));
  for (let t = 0; t < partition.region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    lists.get(partition.region[t])?.push(t);
  }
  return new Map([...lists].map(([p, l]) => [p, Uint32Array.from(l)]));
}

export interface RegionResult {
  id: string;
  label: string;
  type: RegionType;
  scarId: string | null;
  /** Area of the piece of surface holding the seed (null when the seed is off the mesh). */
  area: number | null;
  /** The centroid of that piece's triangles by their area, original coordinates (it need not lie on the surface); null as the area is, or for a piece without area. */
  centroid: Vec3 | null;
  /** Another region's seed lies in the same piece (of the same layer). */
  conflict: boolean;
  /** The upper region this one lies in (its id); null in the upper layer, or where there is none. */
  parent: string | null;
  /** The retouch layer (null for other types). */
  retouchLayer: number | null;
}

export interface RegionTotals {
  scar: number;
  cortex: number;
  joint: number;
  damage: number;
  flaking_surface: number;
  platform: number;
  flaking_platform: number;
  ventral: number;
  dorsal: number;
  back: number;
  retouch: number;
  /** Cortex area / total surface area. */
  cortexRatio: number;
}

/** The upper layer of regions: the piece of each upper region (−1 for the others), its partition, and the upper piece of each lower piece. */
export interface UpperLayer {
  component: readonly number[];
  partition: Partition;
  over: ArrayLike<number>;
}

/**
 * Regions from their seeds: `component[i]` is the piece of surface holding the seed of `regions[i]` (−1
 * when none), in the layer the region belongs to. Upper regions go by `upper`, when given; a lower region
 * then knows the upper region it lies in. Within a layer a piece counts once in the totals, for the first
 * region in it; the layers overlap, so an area may count in both. The user's own types have no total. `offset`:
 * from the positions' coordinates to the original ones.
 */
export function resolveRegions(regions: readonly Region[], component: readonly number[], partition: Partition, totalArea: number, upper: UpperLayer | null = null, offset: Vec3 = [0, 0, 0]): { results: RegionResult[]; totals: RegionTotals } {
  const isUp = (r: Region) => !!upper && isFace(r);
  const piece = (i: number) => (isUp(regions[i]) ? upper!.component[i] : component[i]);
  const owner = new Map<number, number>();
  const ownerUp = new Map<number, number>();
  regions.forEach((r, i) => {
    const c = piece(i);
    const map = isUp(r) ? ownerUp : owner;
    if (c >= 0 && !map.has(c)) map.set(c, i);
  });
  const results = regions.map((r, i) => {
    const c = piece(i);
    const up = isUp(r);
    const part = up ? upper!.partition : partition;
    const area = c < 0 ? null : part.areas[c];
    const above = !up && upper && c >= 0 ? ownerUp.get(upper.over[c]) : undefined;
    return {
      id: r.id,
      label: r.label,
      type: r.type,
      scarId: r.scarId,
      area,
      centroid: area ? (offset.map((o, k) => o + part.moments[3 * c + k] / area) as Vec3) : null,
      conflict: c >= 0 && regions.some((o, j) => j !== i && isUp(o) === up && piece(j) === c),
      parent: above === undefined ? null : regions[above].id,
      retouchLayer: r.type === 'retouch' ? r.retouchLayer ?? 1 : null,
    };
  });
  const totals: RegionTotals = { scar: 0, cortex: 0, joint: 0, damage: 0, flaking_surface: 0, platform: 0, flaking_platform: 0, ventral: 0, dorsal: 0, back: 0, retouch: 0, cortexRatio: 0 };
  const add = (type: string, area: number) => {
    if (type in totals && type !== 'cortexRatio') totals[type as Exclude<keyof RegionTotals, 'cortexRatio'>] += area;
  };
  for (const [c, i] of owner) add(regions[i].type, partition.areas[c]);
  if (upper) for (const [c, i] of ownerUp) add(regions[i].type, upper.partition.areas[c]);
  totals.cortexRatio = totalArea > 0 ? totals.cortex / totalArea : 0;
  return { results, totals };
}
