import { REGION_TYPES, regionsInUse } from '../core/fields';
import type { Curve, Plane, PlaneMethod, ProjectState, RegionType, Vec3 } from '../core/types';
import { planarHullSteps } from './convexHull';
import { symmetricEigen3 } from './linalg';
import { fitPlane, type PrincipalAxes } from './meshGeometry';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/** What a new plane can be fitted to: the method, the curves it starts with, and a group's type of regions with how many there are. */
export interface PlaneChoice {
  key: 'core_edge' | PlaneMethod;
  method: PlaneMethod;
  curveIds?: string[];
  regionType?: RegionType;
  count?: number;
}

const isCoreEdge = (c: Pick<Curve, 'attributes'>): boolean => c.attributes.type === 'core_edge';

/**
 * What a new plane of this specimen can be fitted to, in the order of the menu, and only what there is: a core's edge, the whole model, each
 * type of region (a plane for each of its regions; the preset types in their order, then the user's own), curves or regions to choose, a
 * core's scars. A flake's planes go by part, a generic specimen has no scars to go by.
 */
export function planeChoices(st: Pick<ProjectState, 'specimen' | 'curves' | 'regions' | 'scars'>): PlaneChoice[] {
  const { type } = st.specimen;
  const edges = type === 'core' ? st.curves.filter(isCoreEdge).map((c) => c.id) : [];
  const regions = regionsInUse(st);
  const counts = new Map<RegionType, number>();
  for (const r of regions) counts.set(r.type, (counts.get(r.type) ?? 0) + 1);
  const rank = (t: RegionType) => ((REGION_TYPES as readonly string[]).indexOf(t) + 1 || REGION_TYPES.length + 1);
  const types = [...counts.keys()].sort((a, b) => rank(a) - rank(b));
  const scars = type === 'core' && st.scars.some((s) => s.vector);
  return [
    ...(edges.length ? [{ key: 'core_edge', method: 'curves', curveIds: edges } as const] : []),
    ...(type !== 'flake' ? [{ key: 'all_vertices', method: 'all_vertices' } as const] : []),
    ...types.map((t): PlaneChoice => ({ key: 'each_region', method: 'each_region', regionType: t, count: counts.get(t) })),
    ...(st.curves.length ? [{ key: 'curves', method: 'curves' } as const] : []),
    ...(regions.length ? [{ key: 'region', method: 'region' } as const] : []),
    ...(scars ? [{ key: 'scar_directions', method: 'scar_directions' } as const, { key: 'scar_starts', method: 'scar_starts' } as const] : []),
  ];
}

/** The surface plane of a region, or of several together (`regionId` null). */
export interface RegionFit {
  regionId: string | null;
  centroid: Vec3;
  /** On the outer side of the surface: the way its triangles face on average, each by its area. */
  normal: Vec3;
  /** Vertices it was fitted to. */
  count: number;
  /** Root mean square distance of the vertices from the plane, weighted as in the fit (null: read from a file that did not say, as `area`). */
  rms: number | null;
  /** Area of the surface it was fitted to. */
  area: number | null;
  /** For the drawing (a group's planes): the outline of the region seen along the normal, in the plane. */
  outline?: Vec3[];
}

/** What there is of a plane whichever way it was fitted. */
export interface PlaneFit {
  /** False when the inputs are not enough (fewer than 3 points, fewer than 2 non-parallel directions, no surface). */
  valid: boolean;
  center: Vec3 | null;
  /** Unit normal: on the side of the plane's upHint; of a group's planes, on the outer side of the surface. */
  normal: Vec3 | null;
  /** Row-major 4×4 matrix from original coordinates to the plane frame. */
  matrix: number[] | null;
  /** Points (or directions) the plane was fitted to. */
  inputCount: number;
  /** Root mean square distance of those points from the plane (a region's by the share of the surface each stands for); null: fitted to directions, or not valid. */
  rms: number | null;
  /** Area of the regions it was fitted to; null: fitted to something else, or not valid. */
  area: number | null;
}

/** One plane of a group. */
export interface RegionPlane extends PlaneFit {
  regionId: string;
}

/** A fitted plane, derived from its inputs; or a group of them, which has no plane of its own (`valid` is false) but one for each region of its type. */
export interface PlaneResult extends PlaneFit {
  id: string;
  label: string;
  method: PlaneMethod;
  /** A group's planes (`each_region`), in the order of the project's regions; absent for a single plane. */
  regions?: RegionPlane[];
}

/** Points per plane when curves are resampled at equal arc length. */
export const CURVE_SAMPLES = 256;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => {
  const l = len(a);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const mean = (pts: Vec3[]): Vec3 => {
  const s: Vec3 = [0, 0, 0];
  for (const p of pts) for (let k = 0; k < 3; k++) s[k] += p[k];
  return [s[0] / pts.length, s[1] / pts.length, s[2] / pts.length];
};

/** Points every `spacing` along a polyline, from its start (closed: around the loop, the start not repeated; open: the end kept). */
export function resampleCurve(points: Vec3[], closed: boolean, spacing: number): Vec3[] {
  if (points.length < 2 || !(spacing > 0)) return points.slice();
  const ring = closed ? [...points, points[0]] : points;
  const out: Vec3[] = [ring[0]];
  const arcs = [0];
  let next = spacing;
  let s = 0;
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1], b = ring[i];
    const l = len(sub(b, a));
    while (next <= s + l) {
      const t = l > 0 ? (next - s) / l : 0;
      out.push([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])]);
      arcs.push(next);
      next += spacing;
    }
    s += l;
  }
  const eps = 1e-9 * Math.max(s, 1);
  // closed: a sample at the full length is the start again
  while (closed && out.length > 1 && arcs[arcs.length - 1] > s - eps) {
    out.pop();
    arcs.pop();
  }
  if (!closed && arcs[arcs.length - 1] < s - eps) out.push(ring[ring.length - 1]);
  return out;
}

/**
 * Plane frame: origin at the centre, +Z the normal, +X the model's first
 * principal axis (vertex PCA) projected onto the plane (the second axis when
 * the first is almost along the normal), its largest component positive;
 * +Y = Z × X. Returns the row-major matrix from original to plane coordinates.
 */
export function planeFrame(center: Vec3, normal: Vec3, axes: readonly Vec3[] | null): number[] {
  const z = unit(normal);
  const candidates: Vec3[] = [...(axes ?? []), [1, 0, 0], [0, 1, 0]];
  let x: Vec3 = [1, 0, 0];
  for (const a of candidates) {
    const p = sub(a, [z[0] * dot(a, z), z[1] * dot(a, z), z[2] * dot(a, z)]);
    if (len(p) > 0.1 * len(a)) {
      x = unit(p);
      break;
    }
  }
  const big = [0, 1, 2].reduce((best, k) => (Math.abs(x[k]) > Math.abs(x[best]) ? k : best), 0);
  if (x[big] < 0) x = [-x[0], -x[1], -x[2]];
  const y: Vec3 = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], x[1], x[2], -dot(x, center), y[0], y[1], y[2], -dot(y, center), z[0], z[1], z[2], -dot(z, center), 0, 0, 0, 1];
}

/** A surface plane as fitted, before it is some region's. */
export type SurfacePlane = Omit<RegionFit, 'regionId'>;

/** What `regionPlaneSteps` can be told: which way the mesh's triangles are wound (−1: inward), whether the region's outline is wanted, and room to work in (as many zeros as the mesh has vertices; left as it was). */
export interface RegionPlaneOptions {
  sign?: 1 | -1;
  outline?: boolean;
  scratch?: Float64Array;
}

/**
 * The plane of a surface region: least squares over the region's vertices, each weighted by a third of
 * the area of its triangles in the region (`positions` as the index gives them; `faces`: the region's triangles).
 */
export function* regionPlaneSteps(positions: ArrayLike<number>, index: ArrayLike<number>, faces: ArrayLike<number>, offset: Vec3 = [0, 0, 0], options: RegionPlaneOptions = {}): Steps<SurfacePlane | null> {
  const { sign = 1, outline = false, scratch = new Float64Array(Math.floor(positions.length / 3)) } = options;
  // (a vertex no triangle with an area reaches weighs nothing: it is left out)
  const vertices: number[] = [];
  const facing: Vec3 = [0, 0, 0];
  let area = 0;
  for (let i = 0; i < faces.length; i++) {
    if (i % YIELD_EVERY === 0) yield;
    const t = faces[i];
    const a = index[3 * t], b = index[3 * t + 1], c = index[3 * t + 2];
    const ux = positions[3 * b] - positions[3 * a], uy = positions[3 * b + 1] - positions[3 * a + 1], uz = positions[3 * b + 2] - positions[3 * a + 2];
    const vx = positions[3 * c] - positions[3 * a], vy = positions[3 * c + 1] - positions[3 * a + 1], vz = positions[3 * c + 2] - positions[3 * a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const w = Math.hypot(nx, ny, nz) / 6;
    if (!(w > 0)) continue;
    area += 3 * w;
    facing[0] += nx;
    facing[1] += ny;
    facing[2] += nz;
    for (const v of [a, b, c]) {
      if (scratch[v] === 0) vertices.push(v);
      scratch[v] += w;
    }
  }
  let total = 0;
  const m: Vec3 = [0, 0, 0];
  for (const v of vertices) {
    const w = scratch[v];
    total += w;
    for (let k = 0; k < 3; k++) m[k] += w * positions[3 * v + k];
  }
  if (vertices.length < 3 || !(total > 0)) {
    for (const v of vertices) scratch[v] = 0;
    return null;
  }
  for (let k = 0; k < 3; k++) m[k] /= total;
  const cov = new Array<number>(9).fill(0);
  let n = 0;
  for (const v of vertices) {
    if (n++ % YIELD_EVERY === 0) yield;
    const w = scratch[v];
    const d = [positions[3 * v] - m[0], positions[3 * v + 1] - m[1], positions[3 * v + 2] - m[2]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) cov[3 * i + j] += w * d[i] * d[j];
  }
  const { vectors } = symmetricEigen3(cov);
  const out = sign * dot(vectors[2], facing) < 0 ? -1 : 1;
  const normal: Vec3 = [out * vectors[2][0], out * vectors[2][1], out * vectors[2][2]];
  // how far the vertices lie from it (summed itself: the least eigenvalue has lost its digits on a flat region), and where they lie in it
  let squares = 0;
  const [e1, e2] = vectors;
  const flat = outline ? new Float64Array(2 * vertices.length) : null;
  for (let i = 0; i < vertices.length; i++) {
    if (i % YIELD_EVERY === 0) yield;
    const v = vertices[i];
    const d: Vec3 = [positions[3 * v] - m[0], positions[3 * v + 1] - m[1], positions[3 * v + 2] - m[2]];
    const h = dot(d, normal);
    squares += scratch[v] * h * h;
    scratch[v] = 0;
    if (flat) {
      flat[2 * i] = dot(d, e1);
      flat[2 * i + 1] = dot(d, e2);
    }
  }
  const centroid: Vec3 = [m[0] + offset[0], m[1] + offset[1], m[2] + offset[2]];
  const fit: SurfacePlane = { centroid, normal, count: vertices.length, rms: Math.sqrt(squares / total), area };
  if (flat) fit.outline = (yield* outlineSteps(flat)).map(([x, y]) => [centroid[0] + x * e1[0] + y * e2[0], centroid[1] + x * e1[1] + y * e2[1], centroid[2] + x * e1[2] + y * e2[2]]);
  return fit;
}

/** The convex outline of points in a plane (x, y pairs), going round. Those within the eight-sided figure of the outermost points are left out before the hull is taken: nearly all of a region's. */
function* outlineSteps(flat: Float64Array): Steps<Array<[number, number]>> {
  const DIRECTIONS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const most = DIRECTIONS.map(() => -Infinity), at = DIRECTIONS.map(() => 0);
  const n = flat.length / 2;
  for (let i = 0; i < n; i++) {
    if (i % YIELD_EVERY === 0) yield;
    for (let k = 0; k < 8; k++) {
      const s = DIRECTIONS[k][0] * flat[2 * i] + DIRECTIONS[k][1] * flat[2 * i + 1];
      if (s > most[k]) {
        most[k] = s;
        at[k] = i;
      }
    }
  }
  const corners = at.filter((i, k) => i !== at[(k + 7) % 8]).map((i) => [flat[2 * i], flat[2 * i + 1]]);
  const inside = (x: number, y: number) => corners.length > 2 && corners.every(([ax, ay], k) => {
    const [bx, by] = corners[(k + 1) % corners.length];
    return (bx - ax) * (y - ay) - (by - ay) * (x - ax) > 0;
  });
  const left: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (i % YIELD_EVERY === 0) yield;
    if (!inside(flat[2 * i], flat[2 * i + 1])) left.push([flat[2 * i], flat[2 * i + 1], i]);
  }
  return (yield* planarHullSteps(left)).slice(0, -1).map(([x, y]) => [x, y]);
}

export const regionPlane = (positions: ArrayLike<number>, index: ArrayLike<number>, faces: ArrayLike<number>, offset: Vec3 = [0, 0, 0], options: RegionPlaneOptions = {}) => runSync(regionPlaneSteps(positions, index, faces, offset, options));

/**
 * Compute a plane from its inputs. `vertices`: principal axes of all mesh
 * vertices (original coordinates), or null before the mesh is measured.
 * `fits`: for the region methods, the fits to its regions (they need the mesh; null until known): one of a plane's regions together,
 * one of each region of a group.
 */
export function computePlane(plane: Plane, state: Readonly<ProjectState>, vertices: PrincipalAxes | null, fits: readonly RegionFit[] | null = null): PlaneResult {
  const none = (inputCount: number): PlaneFit => ({ valid: false, center: null, normal: null, matrix: null, inputCount, rms: null, area: null });
  const at = (center: Vec3, normal: Vec3, inputCount: number, rms: number | null, area: number | null = null): PlaneFit => ({ valid: true, center, normal, matrix: planeFrame(center, normal, vertices?.axes ?? null), inputCount, rms, area });
  const named = (fit: PlaneFit): PlaneResult => ({ id: plane.id, label: plane.label, method: plane.method, ...fit });
  const result = (center: Vec3 | null, normal: Vec3 | null, inputCount: number, rms: number | null = null, area: number | null = null): PlaneResult => {
    if (!center || !normal || !(len(normal) > 0)) return named(none(inputCount));
    const n = unit(normal);
    return named(at(center, dot(n, plane.upHint) < 0 ? [-n[0], -n[1], -n[2]] : n, inputCount, rms, area));
  };
  switch (plane.method) {
    case 'all_vertices':
      return vertices ? result(vertices.mean, vertices.axes[2], 0, Math.sqrt(vertices.variances[2])) : result(null, null, 0);
    case 'scar_directions': {
      const scars = state.scars.filter((s) => s.vector && len(sub(s.vector.end, s.vector.start)) > 0);
      if (scars.length < 2) return result(null, null, scars.length);
      // direction tensor T = Σ u uᵀ; the normal is the direction least like any of them
      const t = new Array<number>(9).fill(0);
      for (const s of scars) {
        const u = unit(sub(s.vector!.end, s.vector!.start));
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) t[3 * i + j] += u[i] * u[j];
      }
      const { values, vectors } = symmetricEigen3(t);
      if (!(values[1] > 1e-9 * values[0])) return result(null, null, scars.length);
      const mids = scars.map((s) => {
        const v = s.vector!;
        return [(v.start[0] + v.end[0]) / 2, (v.start[1] + v.end[1]) / 2, (v.start[2] + v.end[2]) / 2] as Vec3;
      });
      return result(mean(mids), vectors[2], scars.length);
    }
    case 'scar_starts': {
      const excluded = new Set(plane.excludeCompleteness);
      const starts = state.scars.filter((s) => s.vector && !excluded.has(String(s.attributes.completeness))).map((s) => s.vector!.start);
      const fit = fitPlane(starts);
      return fit ? result(fit.centroid, fit.normal, starts.length, fit.rms) : result(null, null, starts.length);
    }
    case 'curves': {
      const curves = plane.curveIds.map((id) => state.curves.find((c) => c.id === id)).filter((c) => !!c);
      const lengths = curves.map((c) => {
        let l = 0;
        const n = c.points.length;
        for (let i = 1; i < n + (c.closed ? 1 : 0); i++) l += len(sub(c.points[i % n], c.points[i - 1]));
        return l;
      });
      const total = lengths.reduce((a, b) => a + b, 0);
      if (!(total > 0)) return result(null, null, 0);
      const pts = curves.flatMap((c) => resampleCurve(c.points, c.closed, total / CURVE_SAMPLES));
      const fit = fitPlane(pts);
      return fit ? result(fit.centroid, fit.normal, pts.length, fit.rms) : result(null, null, pts.length);
    }
    case 'region': {
      const fit = fits?.[0];
      return fit ? result(fit.centroid, fit.normal, fit.count, fit.rms, fit.area) : result(null, null, 0);
    }
    case 'each_region': {
      const regions = regionsInUse(state).filter((r) => r.type === plane.regionType).map((r): RegionPlane => {
        const fit = fits?.find((f) => f.regionId === r.id);
        return { regionId: r.id, ...(fit ? at(fit.centroid, fit.normal, fit.count, fit.rms, fit.area) : none(0)) };
      });
      return { ...named(none(regions.length)), regions };
    }
  }
}

/** Whether a plane is fitted to core-edge curves and to nothing else. */
export function onCoreEdge(p: Pick<Plane, 'method' | 'curveIds'>, curves: readonly Curve[]): boolean {
  const own = p.method === 'curves' ? p.curveIds.flatMap((id) => curves.find((c) => c.id === id) ?? []) : [];
  return own.length > 0 && own.every(isCoreEdge);
}

/**
 * The plane the others' exported angles are taken against: the one the user chose, while it is there; `auto`, the first fitted to core-edge
 * curves and to nothing else; null: none. A group has no plane of its own to be one.
 */
export function referencePlane(st: Pick<ProjectState, 'planes' | 'curves' | 'planeReference'>): Plane | null {
  if (st.planeReference === 'none') return null;
  const single = st.planes.filter((p) => p.method !== 'each_region');
  return single.find((p) => p.id === st.planeReference) ?? single.find((p) => onCoreEdge(p, st.curves)) ?? null;
}

/** A plane's centre nearer the reference than this share of the model's size lies on it: on neither side. */
export const REFERENCE_SIDE_TOLERANCE = 1e-9;

/**
 * A plane against the reference: the side of the reference its centre lies on, and the angle of the two (degrees). `outward`: the normal faces
 * out of the model (a group's plane); the reference's is then taken on the side of the plane's centre, so the angle, 0 to 180°, is how far
 * the surface leans over from lying along the reference (past 90° it overhangs). Any other plane's normal says nothing of in and out: the
 * acute angle, as for a plane whose centre lies on the reference. `size`: the model's.
 */
export function againstReference(plane: { center: Vec3; normal: Vec3 }, reference: { center: Vec3; normal: Vec3 }, size: number, outward: boolean): { angle: number; side: 'positive' | 'negative' | null } {
  const n = unit(reference.normal);
  const d = dot(sub(plane.center, reference.center), n);
  const side = Math.abs(d) <= REFERENCE_SIDE_TOLERANCE * size ? null : d > 0 ? 'positive' : 'negative';
  const m = unit(plane.normal);
  const across = len([n[1] * m[2] - n[2] * m[1], n[2] * m[0] - n[0] * m[2], n[0] * m[1] - n[1] * m[0]]);
  const along = dot(n, m);
  return { angle: (Math.atan2(across, outward && side ? (side === 'positive' ? along : -along) : Math.abs(along)) * 180) / Math.PI, side };
}
