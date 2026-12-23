import type { SpecimenType } from '../core/fields';
import type { Vec3 } from '../core/types';
import type { Adjacency } from './curvature';
import { edgeId, type EdgeTable } from './meshGeometry';
import type { ArrowEnds, Partition } from './regions';
import { distanceAt } from './sampling';
import { YIELD_EVERY, type Steps } from './steps';
import { PathSearch } from './surfacePath';

/**
 * Filling the pieces of surface that have no region yet, all at once: the curves drawn part them, the arrows say which are scars. Each
 * piece gets a verdict here; the interface only shows them, and makes the regions. Pure functions (no DOM, no three.js).
 */

/** A piece no wider than this (twice its area over the length of its border, in mean edge lengths) is a strip between two lines: it is left alone… */
export const FILL_STRIP_EDGES = 2;
/** …or no wider than this share of the specimen's size S (%), when that is more: two lines drawn by hand lie as far apart on a fine mesh as on a coarse one. */
export const FILL_STRIP_SIZE_PCT = 4;
/** A piece larger than this many times the square of its arrow's length is more than that arrow's scar. */
export const FILL_MAX_AREA_RATIO = 4;

/** Why a piece is left for the user to say what it is. */
export type FillReason =
  /** Two arrows or more start in it: it may not be closed all round. */
  | 'many_arrows'
  /** One arrow, and far more surface than its scar would have: what is left over where an outline is not finished. */
  | 'too_large'
  /** One arrow, whose scar has a region already. */
  | 'arrow_linked'
  /** No arrow, and nothing else tells. */
  | 'no_arrow';

export interface FillPiece {
  /** Which piece of the lower layer. */
  piece: number;
  area: number;
  verdict: 'strip' | 'fill' | 'pending';
  /** What it is to be filled with; null: nothing. */
  type: 'cortex' | 'joint' | 'scar' | null;
  /** The scar it is linked to then. */
  scarId: string | null;
  reason: FillReason | null;
  /** The scars whose arrows start in it. */
  arrows: string[];
}

/** The curves that outline cortex or a joint surface, each with its mesh edges (`chains`: one for each curve). */
export const surfaceOutlines = <C>(curves: ReadonlyArray<{ closed: boolean; attributes: Record<string, unknown> }>, chains: readonly C[]): Array<{ type: 'cortex' | 'joint'; chain: C }> =>
  curves.flatMap((c, i) => {
    const type = c.attributes.type;
    return c.closed && (type === 'cortex' || type === 'joint') ? [{ type, chain: chains[i] }] : [];
  });

/** Where the pieces of a layer meet. */
export interface PieceBorders {
  /** How long each piece's border is: along other pieces, and along the mesh's own openings. */
  length: Float64Array;
  /** The mesh edges between two pieces, how long each is, and a piece on each side of each. */
  edge: Uint32Array;
  along: Float64Array;
  a: Uint32Array;
  b: Uint32Array;
}

export function* pieceBordersSteps(partition: Partition, edges: EdgeTable, positions: ArrayLike<number>): Steps<PieceBorders> {
  const n = edges.v0.length, p = positions;
  /** The first piece met at each edge (from 1), and whether it was counted there. */
  const first = new Uint32Array(n), cut = new Uint8Array(n);
  const length = new Float64Array(partition.count);
  const edge: number[] = [], along: number[] = [], a: number[] = [], b: number[] = [];
  const lengthOf = (e: number) => Math.hypot(p[3 * edges.v0[e]] - p[3 * edges.v1[e]], p[3 * edges.v0[e] + 1] - p[3 * edges.v1[e] + 1], p[3 * edges.v0[e] + 2] - p[3 * edges.v1[e] + 2]);
  for (let s = 0; s < 3 * partition.region.length; s++) {
    if (s % YIELD_EVERY === 0) yield;
    const e = edges.ofSide[s], c = partition.region[Math.floor(s / 3)];
    if (!first[e]) {
      first[e] = c + 1;
      if (edges.faces[e] === 1) length[c] += lengthOf(e);
    } else if (first[e] !== c + 1) {
      const l = lengthOf(e);
      length[c] += l;
      if (!cut[e]) length[first[e] - 1] += l;
      cut[e] = 1;
      edge.push(e);
      along.push(l);
      a.push(first[e] - 1);
      b.push(c);
    }
  }
  return { length, edge: Uint32Array.from(edge), along: Float64Array.from(along), a: Uint32Array.from(a), b: Uint32Array.from(b) };
}

/** The pieces of a layer joined across the borders `through` lets by: which of them each piece is in, by the number of one of its pieces. */
export function joinedPieces(count: number, borders: PieceBorders, through: (border: number) => boolean): (piece: number) => number {
  const parent = Uint32Array.from({ length: count }, (_, c) => c);
  const find = (c: number): number => {
    while (parent[c] !== c) c = parent[c] = parent[parent[c]];
    return c;
  };
  for (let i = 0; i < borders.edge.length; i++) if (through(i)) parent[find(borders.a[i])] = find(borders.b[i]);
  return find;
}

/** The parts a curve (`chain` its mesh edges, as vertex pairs) makes of the surface it touches: the pieces of each, and its area. No more than one: it parts nothing. */
export function partsAlong(partition: Partition, borders: PieceBorders, edges: EdgeTable, chain: readonly number[]): Array<{ pieces: number[]; area: number }> {
  const own = new Set<number>();
  for (let i = 0; i + 1 < chain.length; i += 2) own.add(edgeId(edges, chain[i], chain[i + 1]));
  // the pieces joined across every border but the curve's
  const partOf = joinedPieces(partition.count, borders, (i) => !own.has(borders.edge[i]));
  const parts = new Map<number, { pieces: number[]; area: number }>();
  const touched = (c: number) => void (parts.has(partOf(c)) || parts.set(partOf(c), { pieces: [], area: 0 }));
  borders.edge.forEach((e, i) => {
    if (!own.has(e)) return;
    touched(borders.a[i]);
    touched(borders.b[i]);
  });
  for (let c = 0; c < partition.count; c++) {
    const part = parts.get(partOf(c));
    part?.pieces.push(c);
    if (part) part.area += partition.areas[c];
  }
  return [...parts.values()];
}

/** The pieces within a closed curve and how much surface it holds: of the parts it makes the largest is outside. Null when it parts nothing. */
export function piecesWithin(partition: Partition, borders: PieceBorders, edges: EdgeTable, chain: readonly number[]): { pieces: Set<number>; area: number } | null {
  const parts = partsAlong(partition, borders, edges, chain);
  if (parts.length < 2) return null;
  const outside = parts.reduce((x, y) => (y.area > x.area ? y : x)), inside = parts.filter((p) => p !== outside);
  return { pieces: new Set(inside.flatMap((p) => p.pieces)), area: inside.reduce((s, p) => s + p.area, 0) };
}

/** Whether a piece is a strip: no wider than `FILL_STRIP_EDGES` or `FILL_STRIP_SIZE_PCT` (`strip`: whichever is more), by twice its area over the length of its border. */
export const stripWidth = (meanEdge: number, size: number | null): number => Math.max(FILL_STRIP_EDGES * meanEdge, distanceAt(size, FILL_STRIP_SIZE_PCT) ?? 0);
export const isStrip = (area: number, border: number, strip: number): boolean => 2 * area <= strip * border;

/** The two layers of regions, the upper one cut along the boundary curves alone (a core's faces that follow an outline have no part in what is filled): their pieces, the upper piece of each lower one, and the piece of each region in its own layer (−1: none). */
export interface FillLayers {
  lower: Partition;
  upper: Partition;
  over: ArrayLike<number>;
  lowerComponent: readonly number[];
  upperComponent: readonly number[];
}

/** The lower pieces that are not to be filled: those with a region; a part of the specimen not divided further that has one itself; and all of a flake's ventral face and platform. */
export function piecesLeftOut(regions: ReadonlyArray<{ type: string }>, l: FillLayers, specimen: SpecimenType): Set<number> {
  const out = new Set<number>(l.lowerComponent.filter((c) => c >= 0));
  const whole = new Set<number>(l.upperComponent.filter((c) => c >= 0));
  const faces = new Set<number>(specimen === 'flake' ? l.upperComponent.filter((c, i) => c >= 0 && ['ventral', 'platform'].includes(regions[i].type)) : []);
  for (let c = 0; c < l.lower.count; c++) if (faces.has(l.over[c]) || (whole.has(l.over[c]) && Math.abs(l.upper.areas[l.over[c]] - l.lower.areas[c]) <= 1e-9 * l.lower.areas[c])) out.add(c);
  return out;
}

export interface FillInput {
  specimen: SpecimenType;
  /** The lower layer. */
  partition: Partition;
  borders: PieceBorders;
  edges: EdgeTable;
  meanEdge: number;
  /** The specimen's size S; null without one (`specimenSize`). */
  size: number | null;
  /** The pieces that take no part (`piecesLeftOut`). */
  skip: ReadonlySet<number>;
  /** The closed curves that outline a surface of a type: their mesh edges, as vertex pairs. */
  outlines: ReadonlyArray<{ type: 'cortex' | 'joint'; chain: readonly number[] }>;
  scars: ReadonlyArray<{ id: string; vector?: ArrowEnds | null }>;
  /** The scars that have a region. */
  linked: ReadonlySet<string | null>;
  /** The piece an arrow starts in, −1: none (`startPiece`). */
  pieceOf: (v: ArrowEnds) => number;
}

const squaredLength = ({ start, end }: ArrowEnds): number => (end[0] - start[0]) ** 2 + (end[1] - start[1]) ** 2 + (end[2] - start[2]) ** 2;

interface Arrow {
  id: string;
  vector: ArrowEnds;
}

/** The scars whose arrows start in each piece, in the order of the scars; none on a generic specimen, whose arrows are of no scar. */
function arrowsIn(q: Pick<FillInput, 'specimen' | 'scars' | 'pieceOf'>): Map<number, Arrow[]> {
  const out = new Map<number, Arrow[]>();
  if (q.specimen === 'generic') return out;
  for (const { id, vector } of q.scars) {
    const c = vector ? q.pieceOf(vector) : -1;
    if (vector && c >= 0) out.set(c, [...(out.get(c) ?? []), { id, vector }]);
  }
  return out;
}

/** The piece is far more than the scar of this arrow. */
const tooLargeFor = (area: number, arrow: Arrow): boolean => area > FILL_MAX_AREA_RATIO * squaredLength(arrow.vector);

/** Whether the arrows that start in a piece make it a scar: there is one, its scar has no region, and the piece is not much too large for it. */
const isScarBy = (arrows: readonly Arrow[], area: number, linked: ReadonlySet<string | null>): boolean => arrows.length === 1 && !linked.has(arrows[0].id) && !tooLargeFor(area, arrows[0]);

/** The pieces without a region that would be filled as scars, each with its scar, as `fillPlan` says; `parted`: whether a border cuts the piece out at all. */
export function scarsByArrow(q: Pick<FillInput, 'specimen' | 'partition' | 'skip' | 'scars' | 'linked' | 'pieceOf'>, parted: (piece: number) => boolean): Map<number, string> {
  const out = new Map<number, string>();
  for (const [piece, arrows] of arrowsIn(q)) if (parted(piece) && !q.skip.has(piece) && isScarBy(arrows, q.partition.areas[piece], q.linked)) out.set(piece, arrows[0].id);
  return out;
}

/**
 * What each piece without a region is to be filled with. A strip in which no arrow starts is left alone (one in which one does is a narrow
 * scar). The arrows come first: one that starts in the piece, of a scar with no region, the piece no larger than `FILL_MAX_AREA_RATIO` times
 * the square of the arrow, makes it that scar. Within a closed cortex or joint curve (the innermost of them) a piece with no arrow, or with
 * one it is much too large for, is of that type. The rest the user says, with the reason. No piece at all while no curve parts the surface,
 * nor on a flake with neither an arrow nor such a curve: nothing there tells what the pieces are. The scars come in their own order, then
 * the other pieces, the largest first.
 */
export function fillPlan(q: FillInput): FillPiece[] {
  const { partition, borders } = q;
  if (q.specimen === 'flake' && !q.outlines.length && !q.scars.some((s) => s.vector)) return [];
  const strip = stripWidth(q.meanEdge, q.size);
  const cut = new Set<number>([...borders.a, ...borders.b]);
  const within = q.outlines
    .map((o) => ({ type: o.type, in: piecesWithin(partition, borders, q.edges, o.chain) }))
    .filter((o) => o.in)
    .sort((a, b) => a.in!.area - b.in!.area);
  const starting = arrowsIn(q);
  const out: FillPiece[] = [];
  for (let piece = 0; piece < partition.count; piece++) {
    if (!cut.has(piece) || q.skip.has(piece)) continue;
    const area = partition.areas[piece];
    const from = starting.get(piece) ?? [], arrows = from.map((s) => s.id);
    const as = (verdict: FillPiece['verdict'], type: FillPiece['type'] = null, reason: FillReason | null = null) => out.push({ piece, area, verdict, type, scarId: type === 'scar' ? arrows[0] : null, reason, arrows });
    const inside = within.find((o) => o.in!.pieces.has(piece));
    if (isScarBy(from, area, q.linked)) as('fill', 'scar');
    else if (!arrows.length && isStrip(area, borders.length[piece], strip)) as('strip');
    else if (arrows.length > 1) as('pending', null, 'many_arrows');
    else if (inside && (!arrows.length || tooLargeFor(area, from[0]))) as('fill', inside.type);
    else if (!arrows.length) as('pending', null, 'no_arrow');
    else if (q.linked.has(arrows[0])) as('pending', null, 'arrow_linked');
    else as('pending', null, 'too_large');
  }
  const order = new Map(q.scars.map((s, i) => [s.id, i]));
  const at = (p: FillPiece) => (p.scarId ? order.get(p.scarId)! : order.size);
  return out.sort((a, b) => at(a) - at(b) || b.area - a.area || a.piece - b.piece);
}

/** A piece whose faces point all ways, less than this share of its area adding up to one direction, is looked at from where most of it faces. */
const FACES_ONE_WAY = 0.3;

/** How to look at a piece: its middle, how large it is, and which way it faces (by the triangles' winding). Null: no triangle. */
export function pieceView(positions: ArrayLike<number>, index: ArrayLike<number>, partition: Partition, piece: number): { centre: Vec3; size: number; toward: Vec3 } | null {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], sum = [0, 0, 0];
  /** How much of it faces each way along the axes: +x, −x, +y, −y, +z, −z. */
  const facing = [0, 0, 0, 0, 0, 0];
  for (let t = 0; t < partition.region.length; t++) {
    if (partition.region[t] !== piece) continue;
    const at = [0, 1, 2].map((c) => [0, 1, 2].map((k) => positions[3 * index[3 * t + c] + k]));
    for (const p of at)
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], p[k]);
        hi[k] = Math.max(hi[k], p[k]);
      }
    for (let k = 0; k < 3; k++) {
      const i = (k + 1) % 3, j = (k + 2) % 3;
      const n = 0.5 * ((at[1][i] - at[0][i]) * (at[2][j] - at[0][j]) - (at[1][j] - at[0][j]) * (at[2][i] - at[0][i]));
      sum[k] += n;
      facing[2 * k + (n < 0 ? 1 : 0)] += Math.abs(n);
    }
  }
  if (!(hi[0] >= lo[0])) return null;
  const l = Math.hypot(sum[0], sum[1], sum[2]);
  const most = facing.indexOf(Math.max(...facing));
  const toward = l >= FACES_ONE_WAY * partition.areas[piece] ? sum.map((x) => x / l) : [0, 1, 2].map((k) => (k === most >> 1 ? (most % 2 ? -1 : 1) : 0));
  return { centre: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as Vec3, size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), toward: toward as Vec3 };
}

/**
 * Where a region goes in each of these pieces: the middle of the triangle furthest from the piece's border over the surface, so that it
 * stays in the piece when a curve is moved a little. `adjacency`: the mesh's one-ring neighbours.
 */
export function* pieceSeedsSteps(positions: ArrayLike<number>, index: ArrayLike<number>, edges: EdgeTable, adjacency: Adjacency, partition: Partition, borders: PieceBorders, pieces: Iterable<number>): Steps<Map<number, Vec3>> {
  const search = new PathSearch(positions, adjacency);
  const on = new Set<number>();
  for (const e of borders.edge) on.add(edges.v0[e]).add(edges.v1[e]);
  for (let e = 0; e < edges.v0.length; e++) {
    if (e % YIELD_EVERY === 0) yield;
    if (edges.faces[e] === 1) on.add(edges.v0[e]).add(edges.v1[e]);
  }
  search.startAll(on);
  while (!search.settle(YIELD_EVERY >> 3)) yield;
  const best = new Map<number, { t: number; d: number }>([...pieces].map((c) => [c, { t: -1, d: -1 }]));
  for (let t = 0; t < partition.region.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const b = best.get(partition.region[t]);
    if (!b) continue;
    const d = search.distanceTo(index[3 * t]) + search.distanceTo(index[3 * t + 1]) + search.distanceTo(index[3 * t + 2]);
    if (d > b.d) {
      b.t = t;
      b.d = d;
    }
  }
  const middle = (t: number) => [0, 1, 2].map((k) => (positions[3 * index[3 * t] + k] + positions[3 * index[3 * t + 1] + k] + positions[3 * index[3 * t + 2] + k]) / 3) as Vec3;
  return new Map([...best].filter(([, b]) => b.t >= 0).map(([c, b]) => [c, middle(b.t)]));
}
