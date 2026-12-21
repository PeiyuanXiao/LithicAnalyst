import { mmPerUnit } from '../core/format';
import type { Vec3 } from '../core/types';
import { angleDeg, TWO_LINES_LENGTH_MM } from './flake';
import { arcLengths, pointAtArc } from './landmarks';
import { sectionByPlane, type PlaneCandidates, type SectionLine } from './meshSection';
import { resampleCurve } from './planes';
import { distanceAt } from './sampling';
import { runSync, type Steps } from './steps';

/**
 * Edge angles along a curve, after Schunk et al. 2023 (3D-EdgeAngle): at stations along a smoothed
 * copy of the curve, the mesh is cut square to the curve, and the angle at the curve is taken
 * in that section from points at distances along it which the user sets as percentages of the specimen's size
 * (`compute/sampling.ts`). The surface average, after Valletta et al. 2020 (Artifact3-D's angle between surfaces),
 * takes the same stations and the same point on the edge, and the triangles round it instead of the section: see
 * `surfaceAverageAt`. A station's section is cut once; every distance is taken on it, and drawn from it.
 */

/** The window of the moving average that smooths the reference curve; it only sets the sections' direction. */
export const SMOOTH_WINDOW_MM = 5;
/** Spacing of the points the reference curve is averaged over. */
const REFERENCE_SPACING_MM = 1;
/** One station every so far along the reference curve. */
export const EDGE_ANGLE_STEP_MM = 1;
/** The curve further than this many mean edge lengths from the section line: no angle at this station. */
export const LINE_REACH_EDGES = 3;

/** The surface average takes the triangles whose centres lie within half a slab of the station's plane, along the curve. The slab is this thick (one station's stretch)… */
export const SURFACE_SLAB_MM = EDGE_ANGLE_STEP_MM;
/** … or this many mean edge lengths of the mesh where that is more, so that a coarse mesh has triangles in it. */
export const SLAB_MIN_EDGES = 2;

export const EDGE_ANGLE_METHODS = ['three_points', 'two_lines', 'surface_average'] as const;
export type EdgeAngleMethod = (typeof EDGE_ANGLE_METHODS)[number];

/** The parameters of the edge angles, as stored with the results and in the manifest. */
export const EDGE_ANGLE_PARAMETERS = {
  SMOOTH_WINDOW_MM,
  EDGE_ANGLE_STEP_MM,
  TWO_LINES_LENGTH_MM,
  LINE_REACH_EDGES,
  SURFACE_SLAB_MM,
  SLAB_MIN_EDGES,
};

/** The slab of the surface average on a mesh, in mm; `meanEdgeMm`: the mesh's mean edge length in mm. */
export const surfaceSlabMm = (meanEdgeMm: number): number => Math.max(SURFACE_SLAB_MM, SLAB_MIN_EDGES * meanEdgeMm);

/** The mean edge length in mm of a mesh so coarse that the slab was made thicker for it: a side with no triangles even so has none for that. Null: the slab is as it is on a fine mesh, or no unit. */
export function coarseMeshMm(meanEdge: number, unit: string): number | null {
  const mm = mmPerUnit(unit);
  return mm !== null && surfaceSlabMm(meanEdge * mm) > SURFACE_SLAB_MM ? meanEdge * mm : null;
}

/** The angles at one station, by distance (null where the section ends before it, or for the surface average where one side has no triangles). */
export interface EdgeAngleStation {
  /** Along the reference curve from its start. */
  position: number;
  /** Where the edge is at this station, original coordinates (null: the section misses the curve). */
  point: Vec3 | null;
  three_points: Array<number | null>;
  two_lines: Array<number | null>;
  surface_average: Array<number | null>;
  /** The points the angles were taken at, one on each side, original coordinates: for drawing them (not stored, so absent in a file's). */
  at?: Array<[Vec3 | null, Vec3 | null]>;
}

export interface EdgeAngleResult {
  /** The specimen's size S, in the coordinate unit; null: the mesh is not closed, and every angle is empty for it (`empty`). */
  size: number | null;
  empty: 'not_closed' | null;
  /** The distances: in % of S, and in the coordinate unit. */
  pcts: number[];
  distances: Array<number | null>;
  /** The surface average's slab on this mesh, in mm (`surfaceSlabMm`). */
  slab_mm: number;
  /** Of the reference curve. */
  length: number;
  stations: EdgeAngleStation[];
}

/** The mean of one method at one distance over some stations: plain, of the stations with a value; `sd` the sample standard deviation (null for fewer than two). */
export interface EdgeAngleMean {
  mean: number | null;
  sd: number | null;
  /** The stations with a value. */
  n: number;
}

/** Per method, the means in the order of the result's distances. */
export type EdgeAngleMeans = Record<EdgeAngleMethod, EdgeAngleMean[]>;

/** What a mean is taken from: the angles. */
export type MeanStation = Pick<EdgeAngleStation, EdgeAngleMethod>;

/**
 * The mean edge angle of the stations in scope (indices into `result.stations`; all of them when left out), for each method and
 * distance apart: the plain arithmetic mean of the stations that have a value there, each counted once, unweighted.
 */
export function edgeAngleMeans(result: { pcts: readonly number[]; stations: ReadonlyArray<MeanStation> }, stationsInScope?: readonly number[]): EdgeAngleMeans {
  const scope = stationsInScope ?? result.stations.map((_, k) => k);
  const of = (m: EdgeAngleMethod, i: number): EdgeAngleMean => {
    const values: number[] = [];
    for (const k of scope) {
      const v = result.stations[k]?.[m][i];
      if (v !== null && v !== undefined && Number.isFinite(v)) values.push(v);
    }
    const n = values.length;
    if (!n) return { mean: null, sd: null, n: 0 };
    let sum = 0;
    for (const v of values) sum += v;
    const mean = sum / n;
    if (n < 2) return { mean, sd: null, n };
    let ss = 0;
    for (const v of values) ss += (v - mean) ** 2;
    return { mean, sd: Math.sqrt(ss / (n - 1)), n };
  };
  const all = (m: EdgeAngleMethod) => result.pcts.map((_, i) => of(m, i));
  return { three_points: all('three_points'), two_lines: all('two_lines'), surface_average: all('surface_average') };
}

/**
 * What to colour: the curve itself, with a point at least every half station, each with the value of the
 * station nearest it. The straight lines from station to station would cut through the mesh where it turns.
 */
export function valuesAlongCurve(
  points: readonly Vec3[],
  closed: boolean,
  stations: ReadonlyArray<{ position: number; point: Vec3 | null; value: number | null }>,
): Array<{ point: Vec3; value: number | null }> {
  const placed = stations.filter((s) => s.point);
  if (!placed.length) return [];
  const value = (p: Vec3): number | null => {
    let best = placed[0], least = Infinity;
    for (const s of placed) {
      const a = s.point!, d = (a[0] - p[0]) ** 2 + (a[1] - p[1]) ** 2 + (a[2] - p[2]) ** 2;
      if (d < least) {
        least = d;
        best = s;
      }
    }
    return best.value;
  };
  const piece = stations.length > 1 ? (stations[1].position - stations[0].position) / 2 : Infinity;
  const out: Array<{ point: Vec3; value: number | null }> = [];
  points.forEach((a, i) => {
    out.push({ point: a, value: value(a) });
    if (i === points.length - 1 && !closed) return;
    const b = points[(i + 1) % points.length];
    const k = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / piece);
    for (let j = 1; j < k; j++) {
      const p: Vec3 = [a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k, a[2] + ((b[2] - a[2]) * j) / k];
      out.push({ point: p, value: value(p) });
    }
  });
  return out;
}

/**
 * The reference curve: the curve at equal spacing, then a moving average of `window` length, as
 * many points on each side (a closed curve goes round, an open one takes fewer near its ends, which stay).
 */
export function referenceCurve(points: readonly Vec3[], closed: boolean, spacing: number, window: number): Vec3[] {
  const pts = resampleCurve([...points], closed, spacing);
  const n = pts.length;
  const half = Math.max(0, Math.round((window / spacing - 1) / 2));
  return pts.map((_, i) => {
    const h = closed ? Math.min(half, Math.floor((n - 1) / 2)) : Math.min(half, i, n - 1 - i);
    const m: Vec3 = [0, 0, 0];
    for (let k = -h; k <= h; k++) {
      const q = pts[closed ? (i + k + n) % n : i + k];
      m[0] += q[0];
      m[1] += q[1];
      m[2] += q[2];
    }
    return [m[0] / (2 * h + 1), m[1] / (2 * h + 1), m[2] / (2 * h + 1)];
  });
}

/** The reference curve of the edge angles for a curve, at the spacing and window they use. `mm`: millimetres per coordinate unit. */
export const referenceOf = (curve: readonly Vec3[], closed: boolean, mm: number): Vec3[] => referenceCurve(curve, closed, REFERENCE_SPACING_MM / mm, SMOOTH_WINDOW_MM / mm);

/** Where the plane through `at` with normal `n` crosses the curve, nearest `at`; null when it does not. */
function curveCrossing(points: readonly Vec3[], closed: boolean, at: Vec3, n: Vec3): Vec3 | null {
  const dist = (p: Vec3) => (p[0] - at[0]) * n[0] + (p[1] - at[1]) * n[1] + (p[2] - at[2]) * n[2];
  let best: Vec3 | null = null, bd = Infinity;
  const count = points.length + (closed ? 1 : 0);
  let da = dist(points[0]);
  for (let i = 1; i < count; i++) {
    const a = points[i - 1], b = points[i % points.length];
    const db = dist(b);
    if ((da <= 0 && db >= 0) || (da >= 0 && db <= 0)) {
      const s = da === db ? 0 : da / (da - db);
      const q: Vec3 = [a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1]), a[2] + s * (b[2] - a[2])];
      const d = Math.hypot(q[0] - at[0], q[1] - at[1], q[2] - at[2]);
      if (d < bd) {
        bd = d;
        best = q;
      }
    }
    da = db;
  }
  return best;
}

/** The point of the section lines nearest `p`: which line, which stretch, and the point. */
export function nearestOnLines(lines: readonly SectionLine[], p: Vec3): { line: SectionLine; seg: number; point: Vec3; distance: number } | null {
  let out: { line: SectionLine; seg: number; point: Vec3; distance: number } | null = null;
  for (const line of lines) {
    const n = line.points.length;
    for (let i = 0; i < n - (line.closed ? 0 : 1); i++) {
      const a = line.points[i], b = line.points[(i + 1) % n];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const l2 = dx * dx + dy * dy + dz * dz;
      const s = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy + (p[2] - a[2]) * dz) / l2)) : 0;
      const q: Vec3 = [a[0] + s * dx, a[1] + s * dy, a[2] + s * dz];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (!out || d < out.distance) out = { line, seg: i, point: q, distance: d };
    }
  }
  return out;
}

/** The two ways along a section line from a point on it, each as a polyline starting there. */
function twoWays(line: SectionLine, seg: number, at: Vec3): [Vec3[], Vec3[]] {
  const pts = line.points, n = pts.length;
  const forward: Vec3[] = [at], back: Vec3[] = [at];
  if (line.closed) {
    for (let k = 1; k <= n; k++) forward.push(pts[(seg + k) % n]);
    for (let k = 0; k < n; k++) back.push(pts[(seg - k + n) % n]);
  } else {
    for (let i = seg + 1; i < n; i++) forward.push(pts[i]);
    for (let i = seg; i >= 0; i--) back.push(pts[i]);
  }
  return [forward, back];
}

const away = (from: Vec3, to: Vec3): Vec3 => [to[0] - from[0], to[1] - from[1], to[2] - from[2]];

/** A station of a curve: its section's plane, and where that crosses the curve (null where it cannot be told). */
export interface StationPlane {
  position: number;
  reference: Vec3;
  normal: Vec3 | null;
  crossing: Vec3 | null;
}

/** Where the stations of a curve lie; null for a curve too short for one. `mm`: millimetres per coordinate unit. */
export function stationPlan(curve: readonly Vec3[], closed: boolean, mm: number): { length: number; count: number; at: (k: number) => StationPlane } | null {
  const reference = referenceOf(curve, closed, mm);
  if (reference.length < 2) return null;
  const step = EDGE_ANGLE_STEP_MM / mm;
  const cum = arcLengths(reference, closed);
  const length = cum[cum.length - 1];
  const count = closed ? Math.ceil(length / step - 1e-9) : Math.floor(length / step + 1e-9) + 1;
  const on = (s: number) => pointAtArc(reference, closed, cum, s);
  const at = (k: number): StationPlane => {
    const position = k * step;
    const ref = on(position);
    const t = away(on(position - step), on(position + step));
    const tl = Math.hypot(t[0], t[1], t[2]);
    if (!(tl > 0)) return { position, reference: ref, normal: null, crossing: null };
    const normal: Vec3 = [t[0] / tl, t[1] / tl, t[2] / tl];
    return { position, reference: ref, normal, crossing: curveCrossing(curve, closed, ref, normal) };
  };
  return { length, count, at };
}

/** The surface average at one station: by distance, the angle (null: a side has no triangles); the triangles of each side when asked for. */
export interface SurfaceAverage {
  angles: Array<number | null>;
  /** The side across (+t × m) and the other, by distance; only from `surfaceAverageStation`. */
  faces?: Array<{ one: number[]; other: number[] }>;
}

/** The least sine of the angle between a triangle's normal and m for it to be on a side: above what rounding the positions to 32 bits gives. */
const ON_SIDE = 1e-4;

/** The triangles a station's surface average may take (all of them without candidates). */
export type SurfaceMesh = Pick<EdgeCurveInput, 'positions' | 'index' | 'candidates'>;

/**
 * The surface average at the point A on the edge, the curve going along unit `t` there (after Valletta et al. 2020, Artifact3-D's
 * angle between surfaces, which takes the triangles round a line through two points the user picks): the triangles whose centres lie
 * within half the slab of A along t, and within d of the line through A along t (a slice of a cylinder round the edge). m, the sum of
 * their area-weighted normals, and t span a plane; a triangle is on one side or the other by the sign of n · (t × m). Each side's
 * area-weighted normals add up to N₁ and N₂; the angle is 180° less the angle between them. Positions as `mesh` has them, A too.
 */
export function surfaceAverageAt(mesh: SurfaceMesh, A: Vec3, t: Vec3, distances: readonly number[], slab: number, keepFaces = false): SurfaceAverage {
  const pos = mesh.positions, idx = mesh.index;
  const half = slab / 2;
  const far = Math.max(...distances), far2 = far * far;
  const [ax, ay, az] = A, [tx, ty, tz] = t;
  // the triangles taken: which, their area-weighted normals and how far from the line
  const taken: number[] = [];
  const normals: number[] = [];
  const radii: number[] = [];
  const visit = (f: number) => {
    const a = 3 * idx[3 * f], b = 3 * idx[3 * f + 1], c = 3 * idx[3 * f + 2];
    const cx = (pos[a] + pos[b] + pos[c]) / 3 - ax, cy = (pos[a + 1] + pos[b + 1] + pos[c + 1]) / 3 - ay, cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3 - az;
    const along = cx * tx + cy * ty + cz * tz;
    if (along > half || along < -half) return;
    const rx = cx - along * tx, ry = cy - along * ty, rz = cz - along * tz;
    const r2 = rx * rx + ry * ry + rz * rz;
    if (r2 > far2) return;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    taken.push(f);
    normals.push((uy * vz - uz * vy) / 2, (uz * vx - ux * vz) / 2, (ux * vy - uy * vx) / 2);
    radii.push(Math.sqrt(r2));
  };
  if (mesh.candidates) mesh.candidates(A, t, visit, { center: A, radius: Math.hypot(far, half), slab: half });
  else for (let f = 0; f < idx.length / 3; f++) visit(f);
  const out: SurfaceAverage = { angles: [], ...(keepFaces ? { faces: [] } : {}) };
  for (const d of distances) {
    // m, square to t; across both, e3 says the side
    let mx = 0, my = 0, mz = 0;
    for (let j = 0; j < taken.length; j++) {
      if (radii[j] > d) continue;
      mx += normals[3 * j];
      my += normals[3 * j + 1];
      mz += normals[3 * j + 2];
    }
    const mt = mx * tx + my * ty + mz * tz;
    mx -= mt * tx;
    my -= mt * ty;
    mz -= mt * tz;
    const ml = Math.hypot(mx, my, mz);
    const faces = { one: [] as number[], other: [] as number[] };
    out.faces?.push(faces);
    if (!(ml > 0)) {
      out.angles.push(null);
      continue;
    }
    const e2: Vec3 = [mx / ml, my / ml, mz / ml];
    const e3: Vec3 = [ty * e2[2] - tz * e2[1], tz * e2[0] - tx * e2[2], tx * e2[1] - ty * e2[0]];
    const n1: Vec3 = [0, 0, 0], n2: Vec3 = [0, 0, 0];
    let k1 = 0, k2 = 0;
    for (let j = 0; j < taken.length; j++) {
      if (radii[j] > d) continue;
      const nx = normals[3 * j], ny = normals[3 * j + 1], nz = normals[3 * j + 2];
      const side = nx * e3[0] + ny * e3[1] + nz * e3[2];
      // (a triangle along m is on neither side: on a flat surface rounding alone would say which)
      if (Math.abs(side) <= ON_SIDE * Math.hypot(nx, ny, nz)) continue;
      const into = side > 0 ? n1 : n2;
      into[0] += nx;
      into[1] += ny;
      into[2] += nz;
      if (side > 0) {
        k1++;
        if (keepFaces) faces.one.push(taken[j]);
      } else {
        k2++;
        if (keepFaces) faces.other.push(taken[j]);
      }
    }
    const between = k1 && k2 ? angleDeg(n1, n2) : null;
    out.angles.push(between === null ? null : 180 - between);
  }
  return out;
}

export interface EdgeCurveInput {
  /** Positions relative to `offset`; the curve is in original coordinates. */
  positions: ArrayLike<number>;
  index: ArrayLike<number>;
  offset?: Vec3;
  points: readonly Vec3[];
  closed: boolean;
  /** The coordinate unit: without one nothing is measured. */
  unit: string;
  meanEdge: number;
  candidates?: PlaneCandidates | null;
}

/** What the angles are taken at: the specimen's size S (coordinate unit; null: the mesh is not closed), and the distances in % of it. */
export interface EdgeAngleInput extends EdgeCurveInput {
  size: number | null;
  pcts: readonly number[];
}

// ---------------------------------------------------------------- sections

/** One way along a section from the point on the edge (which is its first point): as far as the section was cut, or as the surface goes. */
export interface SectionWay {
  points: Vec3[];
  /** How far along each point lies. */
  along: number[];
}

/** A station's section, in the coordinates of the positions. */
export interface EdgeSection {
  position: number;
  /** The curve's direction there (the section lies across it). */
  normal: Vec3 | null;
  /** Where the edge is (null: the section misses the curve). */
  edge: Vec3 | null;
  /** The surface's mean normal beside the edge, square to the curve: out of the specimen. */
  out: Vec3 | null;
  /** The two ways, the first on the side normal × out: the sides of one station go with those of the next. */
  ways: [SectionWay, SectionWay] | null;
  /** All round, when the section closes on itself within its reach: there the two ways meet. */
  around: number | null;
}

/** The sections of a curve's stations, cut once; every distance is taken on them, and what is drawn of it. */
export interface EdgeSections {
  /** Each section goes at least this far both ways along the surface, where the surface does. */
  reach: number;
  /** Of the reference curve. */
  length: number;
  closed: boolean;
  stations: EdgeSection[];
}

/** The surface's normal beside the edge is the mean over this many mean edge lengths each way. */
const SIDE_EDGES = 5;

/** How far sections must go for these distances (all in the coordinate unit): the chord of the two lines goes half its length past them. */
export const reachFor = (distances: readonly number[], mm: number): number => (distances.length ? Math.max(...distances) + TWO_LINES_LENGTH_MM / mm / 2 : 0);

/** A way as far as `reach`, and the point next after it. */
function wayTo(points: Vec3[], reach: number): SectionWay {
  const along = [0];
  let n = 1;
  while (n < points.length && along[n - 1] < reach) {
    const a = points[n - 1], b = points[n];
    along.push(along[n - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
    n++;
  }
  return { points: points.slice(0, n), along };
}

/** The sections along a curve, cut square to it as far as `reach` from the edge; null without a stated unit, or for a curve too short for a station. */
export function* edgeSectionsSteps(input: EdgeCurveInput, reach: number): Steps<EdgeSections | null> {
  const { positions: pos, index: idx, meanEdge } = input;
  const mm = mmPerUnit(input.unit);
  if (mm === null || input.points.length < 2) return null;
  const o: Vec3 = input.offset ?? [0, 0, 0];
  const curve = input.points.map((p): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
  const plan = stationPlan(curve, input.closed, mm);
  if (!plan) return null;
  const off = LINE_REACH_EDGES * meanEdge;
  const beside = SIDE_EDGES * meanEdge;
  const far = Math.max(reach, beside);
  /** Adds the normals of the triangles a way goes over beside the edge, each by the length of its stretch; the stretches go along the line from `seg` by `step`. */
  const addNormals = (line: SectionLine, way: readonly Vec3[], seg: number, step: 1 | -1, into: Vec3) => {
    const n = line.faces.length;
    for (let j = 0, s = 0; j + 1 < way.length && s < beside; j++) {
      const a = way[j], b = way[j + 1];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      s += l;
      const f = line.faces[(((seg + step * j) % n) + n) % n];
      const u = 3 * idx[3 * f], v = 3 * idx[3 * f + 1], w = 3 * idx[3 * f + 2];
      const px = pos[v] - pos[u], py = pos[v + 1] - pos[u + 1], pz = pos[v + 2] - pos[u + 2];
      const qx = pos[w] - pos[u], qy = pos[w + 1] - pos[u + 1], qz = pos[w + 2] - pos[u + 2];
      const nx = py * qz - pz * qy, ny = pz * qx - px * qz, nz = px * qy - py * qx;
      const nl = Math.hypot(nx, ny, nz);
      if (!(nl > 0)) continue;
      into[0] += (l * nx) / nl;
      into[1] += (l * ny) / nl;
      into[2] += (l * nz) / nl;
    }
  };
  const stations: EdgeSection[] = [];
  for (let k = 0; k < plan.count; k++) {
    yield;
    const s = plan.at(k);
    const t = s.normal;
    const none: EdgeSection = { position: s.position, normal: t, edge: null, out: null, ways: null, around: null };
    if (!t || !s.crossing) {
      stations.push(none);
      continue;
    }
    // (round the point on the curve: the edge is within `off` of it, so all of both ways as far as `reach` is there, whatever the reach)
    const lines = sectionByPlane(pos, idx, s.reference, t, input.candidates ?? null, { center: s.crossing, radius: far + off });
    const near = nearestOnLines(lines, s.crossing);
    if (!near || near.distance > off) {
      stations.push(none);
      continue;
    }
    const A = near.point;
    const [forward, back] = twoWays(near.line, near.seg, A);
    const m: Vec3 = [0, 0, 0];
    addNormals(near.line, forward, near.seg, 1, m);
    addNormals(near.line, back, near.seg, -1, m);
    const mt = m[0] * t[0] + m[1] * t[1] + m[2] * t[2];
    const sq: Vec3 = [m[0] - mt * t[0], m[1] - mt * t[1], m[2] - mt * t[2]];
    const ml = Math.hypot(sq[0], sq[1], sq[2]);
    const out: Vec3 | null = ml > 0 ? [sq[0] / ml, sq[1] / ml, sq[2] / ml] : null;
    const f = wayTo(forward, far), b = wayTo(back, far);
    let swap = false;
    if (out) {
      const e3: Vec3 = [t[1] * out[2] - t[2] * out[1], t[2] * out[0] - t[0] * out[2], t[0] * out[1] - t[1] * out[0]];
      const p = pointAtArc(f.points, false, f.along, beside), q = pointAtArc(b.points, false, b.along, beside);
      swap = (p[0] - q[0]) * e3[0] + (p[1] - q[1]) * e3[1] + (p[2] - q[2]) * e3[2] < 0;
    }
    const around = near.line.closed ? arcLengths(near.line.points, true)[near.line.points.length] : null;
    stations.push({ position: s.position, normal: t, edge: A, out, ways: swap ? [b, f] : [f, b], around });
  }
  return { reach, length: plan.length, closed: input.closed, stations };
}

/** The points of a section at `d` along the surface from the edge, one each way (null: the surface ends before it, or the two ways have met). */
export function sectionPointsAt(s: EdgeSection, d: number): [Vec3 | null, Vec3 | null] {
  if (!s.ways || (s.around !== null && 2 * d > s.around)) return [null, null];
  const on = (w: SectionWay): Vec3 | null => (d <= w.along[w.along.length - 1] ? pointAtArc(w.points, false, w.along, d) : null);
  return [on(s.ways[0]), on(s.ways[1])];
}

/** The chords of the two lines at `d`: on each side the stretch of the section half of `chord` either way of the point there, pointing away from the edge; null where either does not fit. */
export function sectionChordsAt(s: EdgeSection, d: number, chord: number): [[Vec3, Vec3], [Vec3, Vec3]] | null {
  const half = chord / 2;
  if (d < half) return null;
  const [a1, a2] = sectionPointsAt(s, d + half);
  if (!a1 || !a2) return null;
  const [b1, b2] = sectionPointsAt(s, d - half);
  return b1 && b2 ? [[b1, a1], [b2, a2]] : null;
}

/** A way along a section from the edge to `d`, or as far as it goes. */
export function wayWithin(w: SectionWay, d: number): Vec3[] {
  const end = Math.min(d, w.along[w.along.length - 1]);
  const out = w.points.filter((_, j) => w.along[j] < end);
  return [...out, pointAtArc(w.points, false, w.along, end)];
}

/** What the surface average takes of a section: on each side as far as the surface lies within the straight distance `d` of the edge. */
export function sectionBallAt(s: EdgeSection, d: number): [Vec3[], Vec3[]] | null {
  const A = s.edge;
  if (!s.ways || !A) return null;
  const within = (w: SectionWay): Vec3[] => {
    const out: Vec3[] = [A];
    for (let j = 1; j < w.points.length; j++) {
      const p = w.points[j], r = Math.hypot(p[0] - A[0], p[1] - A[1], p[2] - A[2]);
      if (r <= d) {
        out.push(p);
        continue;
      }
      // the crossing of the last stretch with the ball
      const q = w.points[j - 1], r0 = Math.hypot(q[0] - A[0], q[1] - A[1], q[2] - A[2]);
      const k = r > r0 ? (d - r0) / (r - r0) : 0;
      out.push([q[0] + k * (p[0] - q[0]), q[1] + k * (p[1] - q[1]), q[2] + k * (p[2] - q[2])]);
      break;
    }
    return out;
  };
  return [within(s.ways[0]), within(s.ways[1])];
}

/** Where a distance lies on the surface along a curve: on each side its line through the stations, and what lies between it and the edge. */
export interface EdgeCoverage {
  /** One point per station and side; null: the surface ends before it. */
  lines: [Array<Vec3 | null>, Array<Vec3 | null>];
  /** The same stations' sections from the edge to the distance, `rows` + 1 points each, evenly along the surface (null as in `lines`). */
  strips: [Array<Vec3[] | null>, Array<Vec3[] | null>] | null;
}

/** The coverage of a distance `d` on a curve's sections; `rows`: with the strips, in so many rows (0: the lines alone). */
export function edgeCoverage(sections: EdgeSections, d: number, rows = 0): EdgeCoverage {
  const lines: EdgeCoverage['lines'] = [[], []];
  const strips: NonNullable<EdgeCoverage['strips']> = [[], []];
  for (const s of sections.stations) {
    const at = sectionPointsAt(s, d);
    for (const side of [0, 1] as const) {
      const p = at[side];
      lines[side].push(p);
      if (!rows) continue;
      const w = s.ways?.[side];
      strips[side].push(p && w ? Array.from({ length: rows + 1 }, (_, j) => pointAtArc(w.points, false, w.along, (j / rows) * d)) : null);
    }
  }
  return { lines, strips: rows ? strips : null };
}

// ---------------------------------------------------------------- angles

/** The angles along a curve at these distances, on its sections (which must go as far as `reachFor` them). */
export function* edgeAnglesOnSteps(input: EdgeAngleInput, sections: EdgeSections): Steps<EdgeAngleResult> {
  const mm = mmPerUnit(input.unit) ?? 1;
  const o: Vec3 = input.offset ?? [0, 0, 0];
  const original = (p: Vec3 | null): Vec3 | null => (p ? [p[0] + o[0], p[1] + o[1], p[2] + o[2]] : null);
  const distances = input.pcts.map((k) => distanceAt(input.size, k));
  const taken = distances.filter((d): d is number => d !== null);
  const slab_mm = surfaceSlabMm(input.meanEdge * mm);
  const chord = TWO_LINES_LENGTH_MM / mm, slab = slab_mm / mm;
  const stations: EdgeAngleStation[] = [];
  for (const s of sections.stations) {
    if (taken.length) yield;
    const none = (): Array<number | null> => distances.map(() => null);
    const station: Required<EdgeAngleStation> = { position: s.position, point: original(s.edge), three_points: none(), two_lines: none(), surface_average: none(), at: distances.map(() => [null, null]) } satisfies EdgeAngleStation;
    stations.push(station);
    const A = s.edge;
    if (!A || !s.normal || !taken.length) continue;
    distances.forEach((d, i) => {
      if (d === null) return;
      const [p, q] = sectionPointsAt(s, d);
      station.at[i] = [original(p), original(q)];
      if (!p || !q) return;
      station.three_points[i] = angleDeg(away(A, p), away(A, q));
      const lines = sectionChordsAt(s, d, chord);
      if (lines) station.two_lines[i] = angleDeg(away(lines[0][0], lines[0][1]), away(lines[1][0], lines[1][1]));
    });
    // the same A, the curve's direction there; one pass over the triangles for all the distances
    station.surface_average = surfaceAverageAt(input, A, s.normal, taken, slab).angles;
  }
  return { size: input.size, empty: input.size === null ? 'not_closed' : null, pcts: [...input.pcts], distances, slab_mm, length: sections.length, stations };
}

/** The edge angles along a curve; null without a stated unit, or for a curve too short for a station. */
export function* edgeAnglesSteps(input: EdgeAngleInput): Steps<EdgeAngleResult | null> {
  const mm = mmPerUnit(input.unit);
  if (mm === null) return null;
  const reach = input.size === null ? 0 : reachFor(input.pcts.map((k) => distanceAt(input.size, k)!), mm);
  const sections = yield* edgeSectionsSteps(input, reach);
  return sections ? yield* edgeAnglesOnSteps(input, sections) : null;
}

export const edgeAngles = (input: EdgeAngleInput): EdgeAngleResult | null => runSync(edgeAnglesSteps(input));

/** The angles at just these distances, each from the first of these results of one curve (the same stations) that has it; null when one is in none of them. */
export function pickPcts(results: readonly EdgeAngleResult[], pcts: readonly number[]): EdgeAngleResult | null {
  const from = pcts.map((k) => {
    const r = results.find((x) => x.pcts.includes(k));
    return r ? { r, i: r.pcts.indexOf(k) } : null;
  });
  const base = results[0];
  if (!base || from.some((x) => !x)) return null;
  const of = from as Array<{ r: EdgeAngleResult; i: number }>;
  return {
    ...base,
    pcts: [...pcts],
    distances: of.map((x) => x.r.distances[x.i]),
    stations: base.stations.map((s, k) => {
      const every = <T>(take: (s: EdgeAngleStation, i: number) => T): T[] => of.map((x) => take(x.r.stations[k], x.i));
      return { position: s.position, point: s.point, three_points: every((x, i) => x.three_points[i]), two_lines: every((x, i) => x.two_lines[i]), surface_average: every((x, i) => x.surface_average[i]), at: every((x, i) => x.at?.[i] ?? [null, null]) };
    }),
  };
}

/** How many stations of a curve have their surface end (or go right round) before `d`: none of the angles can be taken there. */
export const stationsBeyond = (sections: EdgeSections, d: number): number =>
  sections.stations.reduce((n, s) => {
    if (!s.edge) return n;
    const [p, q] = sectionPointsAt(s, d);
    return p && q ? n : n + 1;
  }, 0);

/**
 * The surface average at a station again, at one distance, with the triangles of its two sides, for drawing it: `at` is the station's
 * point on the edge as its result has it (original coordinates). Null without a stated unit or where the station has no direction.
 */
export function surfaceAverageStation(input: EdgeCurveInput, normal: Vec3 | null, at: Vec3, distance: number): SurfaceAverage | null {
  const mm = mmPerUnit(input.unit);
  if (mm === null || !normal) return null;
  const o: Vec3 = input.offset ?? [0, 0, 0];
  return surfaceAverageAt(input, [at[0] - o[0], at[1] - o[1], at[2] - o[2]], normal, [distance], surfaceSlabMm(input.meanEdge * mm) / mm, true);
}
