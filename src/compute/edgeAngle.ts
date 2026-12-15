import { mmPerUnit } from '../core/format';
import type { Vec3 } from '../core/types';
import { angleDeg, TWO_LINES_LENGTH_MM } from './flake';
import { arcLengths, pointAtArc } from './landmarks';
import { sectionByPlane, type PlaneCandidates, type SectionLine } from './meshSection';
import { resampleCurve } from './planes';
import { runSync, type Steps } from './steps';

/**
 * Edge angles along a curve, after Schunk et al. 2023 (3D-EdgeAngle): at stations along a smoothed
 * copy of the curve, the mesh is cut square to the curve, and the angle at the curve is taken
 * in that section from points at several distances along it. The surface average, after Valletta et al. 2020
 * (Artifact3-D's angle between surfaces), takes the same stations and the same point on the edge, and the
 * triangles round it instead of the section: see `surfaceAverageAt`.
 */

/** The window of the moving average that smooths the reference curve; it only sets the sections' direction. */
export const SMOOTH_WINDOW_MM = 5;
/** Spacing of the points the reference curve is averaged over. */
const REFERENCE_SPACING_MM = 1;
/** One station every so far along the reference curve. */
export const EDGE_ANGLE_STEP_MM = 1;
/** How far from the edge along the section the angle is taken. */
export const EDGE_ANGLE_DISTANCES_MM = [2, 5, 10] as const;
/** The section is looked for within this many times the largest distance of the reference point. */
const SECTION_REACH = 1.5;
/** The curve further than this many mean edge lengths from the section line: no angle at this station. */
export const LINE_REACH_EDGES = 3;

/** The surface average: the triangles whose centres lie within half of this of the station's plane, along the curve (one station's stretch). */
export const SURFACE_SLAB_MM = EDGE_ANGLE_STEP_MM;

export const EDGE_ANGLE_METHODS = ['three_points', 'two_lines', 'surface_average'] as const;
export type EdgeAngleMethod = (typeof EDGE_ANGLE_METHODS)[number];

/** The parameters of the edge angles, as stored with the results and in the manifest. */
export const EDGE_ANGLE_PARAMETERS = {
  SMOOTH_WINDOW_MM,
  EDGE_ANGLE_STEP_MM,
  EDGE_ANGLE_DISTANCES_MM: [...EDGE_ANGLE_DISTANCES_MM],
  TWO_LINES_LENGTH_MM,
  LINE_REACH_EDGES,
  SURFACE_SLAB_MM,
};

/** A mesh too coarse for the surface average: its mean edge length in mm when the slab is no thicker than that (a side may then have no triangle's centre in it); null: fine enough, or no unit. */
export function coarseMeshMm(meanEdge: number, unit: string): number | null {
  const mm = mmPerUnit(unit);
  return mm !== null && meanEdge * mm >= SURFACE_SLAB_MM ? meanEdge * mm : null;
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
}

export interface EdgeAngleResult {
  /** The distances in the coordinate unit. */
  distances: number[];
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

/** Per method, the means in the order of `EDGE_ANGLE_DISTANCES_MM`. */
export type EdgeAngleMeans = Record<EdgeAngleMethod, EdgeAngleMean[]>;

/** The methods as the columns of the exports name them (`flakes.csv`'s EPA columns, `working_edges.csv`'s means). */
export const EDGE_ANGLE_METHOD_SHORT: Record<EdgeAngleMethod, string> = { three_points: '3pt', two_lines: '2ln', surface_average: 'sfa' };

/** The columns of the means in `working_edges.csv`: each method, then each distance (`edge_angle_3pt_2mm`, …). */
export const EDGE_ANGLE_MEAN_COLUMNS = EDGE_ANGLE_METHODS.flatMap((m) => EDGE_ANGLE_DISTANCES_MM.map((d) => `edge_angle_${EDGE_ANGLE_METHOD_SHORT[m]}_${d}mm`));

/** What a mean is taken from: the angles (a file stored before the surface average has none of it). */
export type MeanStation = Pick<EdgeAngleStation, 'three_points' | 'two_lines'> & Partial<Pick<EdgeAngleStation, 'surface_average'>>;

/**
 * The mean edge angle of the stations in scope (indices into `result.stations`; all of them when left out), for each method and
 * distance apart: the plain arithmetic mean of the stations that have a value there, each counted once, unweighted.
 */
export function edgeAngleMeans(result: { stations: ReadonlyArray<MeanStation> }, stationsInScope?: readonly number[]): EdgeAngleMeans {
  const scope = stationsInScope ?? result.stations.map((_, k) => k);
  const of = (m: EdgeAngleMethod, i: number): EdgeAngleMean => {
    const values: number[] = [];
    for (const k of scope) {
      const v = result.stations[k]?.[m]?.[i];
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
  const all = (m: EdgeAngleMethod) => EDGE_ANGLE_DISTANCES_MM.map((_, i) => of(m, i));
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

/** The angles at A on its section line, for each distance: three points, and two lines (chords of length `chord` at the two points, pointing away from A). */
function anglesAt(line: SectionLine, seg: number, A: Vec3, distances: readonly number[], chord: number): { three: Array<number | null>; two: Array<number | null> } {
  const [one, other] = twoWays(line, seg, A);
  const c1 = arcLengths(one, false), c2 = arcLengths(other, false);
  const l1 = c1[c1.length - 1], l2 = c2[c2.length - 1];
  // round a closed line, the two ways must not meet
  const whole = line.closed ? l1 : Infinity;
  const three: Array<number | null> = [], two: Array<number | null> = [];
  const half = chord / 2;
  for (const d of distances) {
    if (d > l1 || d > l2 || 2 * d > whole) {
      three.push(null);
      two.push(null);
      continue;
    }
    three.push(angleDeg(away(A, pointAtArc(one, false, c1, d)), away(A, pointAtArc(other, false, c2, d))));
    const fits = d + half <= l1 && d + half <= l2 && 2 * (d + half) <= whole;
    two.push(fits ? angleDeg(away(pointAtArc(one, false, c1, d - half), pointAtArc(one, false, c1, d + half)), away(pointAtArc(other, false, c2, d - half), pointAtArc(other, false, c2, d + half))) : null);
  }
  return { three, two };
}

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
export type SurfaceMesh = Pick<EdgeAngleInput, 'positions' | 'index' | 'candidates'>;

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

export interface EdgeAngleInput {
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

/** The edge angles along a curve; null without a stated unit, or for a curve too short for a station. */
export function* edgeAnglesSteps(input: EdgeAngleInput): Steps<EdgeAngleResult | null> {
  const mm = mmPerUnit(input.unit);
  if (mm === null || input.points.length < 2) return null;
  const o: Vec3 = input.offset ?? [0, 0, 0];
  const curve = input.points.map((p): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
  const plan = stationPlan(curve, input.closed, mm);
  if (!plan) return null;
  const distances = EDGE_ANGLE_DISTANCES_MM.map((d) => d / mm);
  const reach = SECTION_REACH * Math.max(...distances);
  const chord = TWO_LINES_LENGTH_MM / mm;
  const slab = SURFACE_SLAB_MM / mm;
  const stations: EdgeAngleStation[] = [];
  for (let k = 0; k < plan.count; k++) {
    yield;
    const s = plan.at(k);
    const position = s.position;
    const none = () => distances.map(() => null);
    const empty: EdgeAngleStation = { position, point: null, three_points: none(), two_lines: none(), surface_average: none() };
    if (!s.normal || !s.crossing) {
      stations.push(empty);
      continue;
    }
    const lines = sectionByPlane(input.positions, input.index, s.reference, s.normal, input.candidates ?? null, { center: s.reference, radius: reach });
    const near = nearestOnLines(lines, s.crossing);
    if (!near || near.distance > LINE_REACH_EDGES * input.meanEdge) {
      stations.push(empty);
      continue;
    }
    const { three, two } = anglesAt(near.line, near.seg, near.point, distances, chord);
    // the same A, the curve's direction there
    const surface = surfaceAverageAt(input, near.point, s.normal, distances, slab);
    stations.push({ position, point: [near.point[0] + o[0], near.point[1] + o[1], near.point[2] + o[2]], three_points: three, two_lines: two, surface_average: surface.angles });
  }
  return { distances, length: plan.length, stations };
}

export const edgeAngles = (input: EdgeAngleInput): EdgeAngleResult | null => runSync(edgeAnglesSteps(input));

/**
 * The surface average at station `k` of a curve again, with the triangles of its two sides, for drawing it: `at` is the station's
 * point on the edge as its result has it (original coordinates). Null without a stated unit or where the station has no direction.
 */
export function surfaceAverageStation(input: EdgeAngleInput, k: number, at: Vec3): SurfaceAverage | null {
  const mm = mmPerUnit(input.unit);
  if (mm === null || input.points.length < 2) return null;
  const o: Vec3 = input.offset ?? [0, 0, 0];
  const plan = stationPlan(input.points.map((p): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]), input.closed, mm);
  const s = plan && k >= 0 && k < plan.count ? plan.at(k) : null;
  if (!s?.normal) return null;
  return surfaceAverageAt(input, [at[0] - o[0], at[1] - o[1], at[2] - o[2]], s.normal, EDGE_ANGLE_DISTANCES_MM.map((d) => d / mm), SURFACE_SLAB_MM / mm, true);
}
