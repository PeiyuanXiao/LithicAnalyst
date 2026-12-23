import type { Vec3 } from '../core/types';
import { edgeId, partitionFacesSteps, type EdgeTable } from './meshGeometry';
import { YIELD_EVERY, type Steps } from './steps';

export interface VolumeSplit {
  upper: number;
  lower: number;
  /** upper / lower (null when the lower part is empty). */
  ratio: number | null;
}

/**
 * What a split was made along, for drawing it, in the coordinates of the positions; never stored. `upper[t]` says on which
 * side triangle t lies (as computed, before any swap): by a plane, a triangle it crosses goes with the side holding more of its corners.
 */
export type SplitParts =
  | { kind: 'plane'; point: Vec3; normal: Vec3; upper: Uint8Array }
  /** `segments`: the chain of mesh edges, two points each; `reference`: the point the volumes are summed from. */
  | { kind: 'loop'; segments: Vec3[]; reference: Vec3; upper: Uint8Array };

/** `areas`: the surface on either side (a triangle the plane crosses is cut, each part to its side). */
export type SplitResult = VolumeSplit & { areas: { upper: number; lower: number }; parts: SplitParts };

const triArea = (a: Vec3, b: Vec3, c: Vec3): number => {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
};

const tet = (o: Vec3, p: ArrayLike<number>, a: number, b: number, c: number): number => {
  const ax = p[3 * a] - o[0], ay = p[3 * a + 1] - o[1], az = p[3 * a + 2] - o[2];
  const bx = p[3 * b] - o[0], by = p[3 * b + 1] - o[1], bz = p[3 * b + 2] - o[2];
  const cx = p[3 * c] - o[0], cy = p[3 * c + 1] - o[1], cz = p[3 * c + 2] - o[2];
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
};

const tetPts = (o: Vec3, a: Vec3, b: Vec3, c: Vec3): number => {
  const ax = a[0] - o[0], ay = a[1] - o[1], az = a[2] - o[2];
  const bx = b[0] - o[0], by = b[1] - o[1], bz = b[2] - o[2];
  const cx = c[0] - o[0], cy = c[1] - o[1], cz = c[2] - o[2];
  return (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
};

/**
 * Split a closed mesh by a plane: the volume on the side `normal` points to
 * and the rest. Each part is closed by the section of the plane; with the
 * reference point on the plane those caps add no volume (divergence theorem),
 * so only the triangles (clipped at the plane) are summed.
 */
export function* splitByPlaneSteps(positions: ArrayLike<number>, index: ArrayLike<number>, point: Vec3, normal: Vec3): Steps<SplitResult> {
  const n = Math.floor(positions.length / 3);
  const d = new Float64Array(n);
  for (let v = 0; v < n; v++) {
    if (v % YIELD_EVERY === 0) yield;
    d[v] = (positions[3 * v] - point[0]) * normal[0] + (positions[3 * v + 1] - point[1]) * normal[1] + (positions[3 * v + 2] - point[2]) * normal[2];
  }
  const P = (v: number): Vec3 => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
  const cut = (a: number, b: number): Vec3 => {
    const t = d[a] / (d[a] - d[b]);
    return [positions[3 * a] + t * (positions[3 * b] - positions[3 * a]), positions[3 * a + 1] + t * (positions[3 * b + 1] - positions[3 * a + 1]), positions[3 * a + 2] + t * (positions[3 * b + 2] - positions[3 * a + 2])];
  };
  const side = new Uint8Array(Math.floor(index.length / 3));
  let upper = 0, total = 0, upperArea = 0, totalArea = 0;
  for (let t = 0; t + 2 < index.length; t += 3) {
    if (t % YIELD_EVERY === 0) yield;
    const tri = [index[t], index[t + 1], index[t + 2]];
    total += tet(point, positions, tri[0], tri[1], tri[2]);
    const area = triArea(P(tri[0]), P(tri[1]), P(tri[2]));
    totalArea += area;
    const up = tri.map((v) => d[v] >= 0);
    const count = up.filter(Boolean).length;
    if (count >= 2) side[t / 3] = 1;
    if (count === 3) {
      upper += tet(point, positions, tri[0], tri[1], tri[2]);
      upperArea += area;
    } else if (count > 0) {
      // the part of the triangle on the upper side, keeping its winding
      const poly: Vec3[] = [];
      for (let k = 0; k < 3; k++) {
        const a = tri[k], b = tri[(k + 1) % 3];
        if (up[k]) poly.push(P(a));
        if (up[k] !== up[(k + 1) % 3]) poly.push(cut(a, b));
      }
      for (let k = 1; k + 1 < poly.length; k++) {
        upper += tetPts(point, poly[0], poly[k], poly[k + 1]);
        upperArea += triArea(poly[0], poly[k], poly[k + 1]);
      }
    }
  }
  // triangles may face inward: measure along the mesh's own orientation
  const sign = total < 0 ? -1 : 1;
  const u = upper * sign, all = total * sign;
  return { upper: u, lower: all - u, ratio: all - u > 0 ? u / (all - u) : null, areas: { upper: upperArea, lower: Math.max(0, totalArea - upperArea) }, parts: { kind: 'plane', point, normal, upper: side } };
}

/**
 * A curve runs along the mesh's edges, and now and then round a few triangles, which are then a piece of their own beside its two
 * sides. Such a piece of at most this share of the whole surface belongs to the side it lies on; a larger one is no slip of the curve: it crosses itself.
 */
export const LOOP_FRAGMENT_SHARE = 0.001;

/** What a closed curve makes of a surface: two sides; `curve_crosses`: it crosses itself, so there are more than two; null: it does not part the surface. */
export type LoopSplit = SplitResult | 'curve_crosses' | null;

/**
 * Which side (0, the larger, or 1) each piece belongs to where a closed curve leaves more than two: the sides are the two largest along
 * the curve; any other, of at most LOOP_FRAGMENT_SHARE of the surface, joins the side it shares more of the curve's edges with (as many
 * with both, or none at all: the larger side), and one lying among such pieces joins once they have.
 */
function* sidesOfPiecesSteps(edges: EdgeTable, chain: readonly number[], region: Uint32Array, area: Float64Array): Steps<number[] | 'curve_crosses' | null> {
  const along = new Map<number, Set<number>>();
  const marked = new Uint8Array(edges.v0.length);
  for (let i = 0; i + 1 < chain.length; i += 2) {
    const e = edgeId(edges, chain[i], chain[i + 1]);
    if (e < 0) continue;
    along.set(e, new Set());
    marked[e] = 1;
  }
  for (let s = 0; s < 3 * region.length; s++) {
    if (s % YIELD_EVERY === 0) yield;
    const e = edges.ofSide[s];
    if (marked[e]) along.get(e)!.add(region[Math.floor(s / 3)]);
  }
  // how many of the curve's edges each piece shares with each other one
  const shared = new Map<number, Map<number, number>>();
  for (const pieces of along.values())
    for (const p of pieces)
      for (const q of pieces) {
        if (p === q) continue;
        const of = shared.get(p) ?? new Map<number, number>();
        of.set(q, (of.get(q) ?? 0) + 1);
        shared.set(p, of);
      }
  const beside = [...shared.keys()].sort((p, q) => area[q] - area[p] || p - q);
  if (beside.length < 2) return null;
  const most = LOOP_FRAGMENT_SHARE * area.reduce((s, x) => s + x, 0);
  const [large, small] = beside;
  if (beside.slice(2).some((p) => area[p] > most)) return 'curve_crosses';
  // (a large piece the curve does not touch: another body in the file, on neither side)
  if (area.some((x, p) => x > most && !shared.has(p))) return null;
  const side: number[] = new Array(area.length).fill(-1);
  side[large] = 0;
  side[small] = 1;
  let left = beside.slice(2);
  while (left.length) {
    // all of a round at once: the order of the pieces does not matter
    const joins = left.flatMap((p) => {
      const n = [0, 0];
      for (const [q, k] of shared.get(p)!) if (side[q] >= 0) n[side[q]] += k;
      return n[0] + n[1] > 0 ? [{ p, to: n[1] > n[0] ? 1 : 0 }] : [];
    });
    if (!joins.length) break;
    for (const j of joins) side[j.p] = j.to;
    left = left.filter((p) => side[p] < 0);
  }
  return side.map((s) => Math.max(0, s));
}

/**
 * Split a closed mesh along a closed chain of mesh edges (a closed curve): the
 * two sides are the pieces of surface it separates (small ones it goes round
 * besides: see LOOP_FRAGMENT_SHARE), each closed by a fan from the centre of
 * the chain (which adds no volume with the centre as the reference point).
 * `normal` picks the upper side.
 */
export function* splitByLoopSteps(positions: ArrayLike<number>, index: ArrayLike<number>, edges: EdgeTable, chain: number[], normal: Vec3): Steps<LoopSplit> {
  const { region, count } = yield* partitionFacesSteps(index, chain, edges);
  if (count < 2) return null;
  const verts = new Set(chain);
  const o: Vec3 = [0, 0, 0];
  for (const v of verts) for (let k = 0; k < 3; k++) o[k] += positions[3 * v + k] / verts.size;
  // of each piece
  const vols = new Float64Array(count), leans = new Float64Array(count), areas = new Float64Array(count);
  const P = (v: number): Vec3 => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]];
  for (let t = 0; 3 * t + 2 < index.length; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const a = index[3 * t], b = index[3 * t + 1], c = index[3 * t + 2];
    const r = region[t];
    vols[r] += tet(o, positions, a, b, c);
    areas[r] += triArea(P(a), P(b), P(c));
    // which way the piece lies from the chain's centre, along the normal
    for (const v of [a, b, c]) leans[r] += (positions[3 * v] - o[0]) * normal[0] + (positions[3 * v + 1] - o[1]) * normal[1] + (positions[3 * v + 2] - o[2]) * normal[2];
  }
  const sides = count === 2 ? [0, 1] : yield* sidesOfPiecesSteps(edges, chain, region, areas);
  if (!Array.isArray(sides)) return sides;
  const bySide = (x: Float64Array): [number, number] => {
    const s: [number, number] = [0, 0];
    x.forEach((v, r) => (s[sides[r]] += v));
    return s;
  };
  const vol = bySide(vols), lean = bySide(leans), area = bySide(areas);
  const sign = vol[0] + vol[1] < 0 ? -1 : 1;
  const up = lean[0] >= lean[1] ? 0 : 1;
  const upper = vol[up] * sign, lower = vol[1 - up] * sign;
  const side = new Uint8Array(region.length);
  for (let t = 0; t < region.length; t++) if (sides[region[t]] === up) side[t] = 1;
  const segments = chain.map((v): Vec3 => [positions[3 * v], positions[3 * v + 1], positions[3 * v + 2]]);
  return { upper, lower, ratio: lower > 0 ? upper / lower : null, areas: { upper: area[up], lower: area[1 - up] }, parts: { kind: 'loop', segments, reference: o, upper: side } };
}

/** The volumes (only: nothing to draw with), upper and lower exchanged when `swap` is set. */
export const swappedSplit = (v: VolumeSplit, swap: boolean): VolumeSplit =>
  swap ? { upper: v.lower, lower: v.upper, ratio: v.upper > 0 ? v.lower / v.upper : null } : { upper: v.upper, lower: v.lower, ratio: v.ratio };
