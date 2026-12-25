import { PLATFORM_OUTLINE } from '../core/fields';
import { frameAxes, type FrameAxes } from '../core/frame';
import type { SpecimenType } from '../core/fields';
import type { Curve, GmConfig, ProjectState, Vec3 } from '../core/types';
import { resampleEven } from './flake';
import { frameGridSteps, frameGridTotal, type FrameGridSet } from './frameGrid';
import { GM_LIST_PARAMETERS } from './gmLists';
import { GM_TEMPLATE_PARAMETERS } from './gmTemplate';
import { arcLengths, nearestArc, platformSides, pointAtArc, type LandmarkRow } from './landmarks';
import { regionPlaneSteps } from './planes';
import { runSync, type Steps } from './steps';
import { anchorWarpSteps } from './tps';
import type { TriangleBvh } from './triangleBvh';

/**
 * The points of a specimen for geometric morphometrics, by a configuration shared by every specimen. A flake: fixed landmarks,
 * curve semilandmarks along the edge and the platform outline, surface semilandmarks in grids over the ventral and
 * dorsal faces and the platform, or by a template; and the landmarks and curves the lists of the configuration name besides. A core or a generic
 * specimen: the lists and the template, or a grid in the specimen's frame (`frameGrid.ts`), which needs no annotation.
 * They follow from the annotations; none of them can be moved on its own. Sliding happens in R.
 */

/** The landmarks of a flake's own, which curves begin and end on. */
export const GM_ANCHORS = ['pop', 'platform_left', 'platform_right'] as const;
export type GmAnchor = (typeof GM_ANCHORS)[number];

/** Why a specimen cannot have all its points. These codes are written to the manifest; keep them. */
export const GM_MISSING = ['technological_axis', 'platform_ends', 'edge', 'platform_outline', 'platform_region', 'ventral_miss', 'dorsal_miss', 'platform_miss', 'point_count', 'landmark_missing', 'landmark_ambiguous', 'curve_missing', 'curve_ambiguous', 'curve_ends', 'landmark_far', 'region_missing', 'region_ambiguous', 'no_template', 'template_missing', 'template_stale', 'too_few_anchors', 'no_fit', 'no_frame', 'front_miss', 'back_miss', 'outline_miss'] as const;
export type GmMissing = (typeof GM_MISSING)[number];

/** The three stretches of the platform outline, in their order. */
export const GM_OUTLINE_SETS = ['platform_left_pop', 'platform_pop_right', 'platform_right_left'] as const;

/** As in the landmark exports (`setId`: the curve or grid it belongs to). */
export type GmRow = LandmarkRow;

/** What lacks: by name, for the codes that go with a thing of the specimen's; how many points (`n`), for those of a grid's part; the type of the curve a landmark is too far from (`curve`). */
export interface GmDetail {
  code: GmMissing;
  name: string;
  n?: number;
  curve?: string;
}

export interface GmResult {
  /** How the points on the surface were made (`template`: rows may be missing, and the rows say more). Absent in results from before there was a choice: the grid. */
  method?: 'grid' | 'template';
  complete: boolean;
  missing: GmMissing[];
  details?: GmDetail[];
  /** Closed curves (their types) that may run either way: nothing but a landmark about half-way round says so. To be looked at. */
  uncertain?: string[];
  rows: GmRow[];
  /** One row per sliding curve semilandmark, by point number: before, slide, after. */
  curves: Array<[number, number, number]>;
  /** The surface semilandmarks, by point number. */
  surfaces: number[];
  /** Surface semilandmarks the check put on the list, by point number. */
  flagged?: number[];
  /** What it was made from (`gmCacheKey`): while that is the same, what is stored can stand for it. */
  key?: string;
}

/** Where the points by a template go on a specimen: the one region of a type. */
export interface GmRegionSource {
  find(type: string): { reason: 'region_missing' | 'region_ambiguous' } | { faces: ArrayLike<number>; area: number; bvh: () => Steps<TriangleBvh> };
}

/** The items of a list that count. */
export const ticked = <T extends { on: boolean }>(list: readonly T[]): T[] => list.filter((x) => x.on);

/** The points each item of a flake's configuration asks for. A curve's count holds both its ends. */
export function gmCounts(c: GmConfig): { fixed: number; edge: number; platformOutline: number; ventral: number; dorsal: number; platform: number } {
  return {
    fixed: GM_ANCHORS.filter((a) => c.fixed[a]).length,
    edge: c.edge.on ? c.edge.points : 0,
    platformOutline: c.platformOutline.on ? 3 * c.platformOutline.points : 0,
    ventral: c.ventral.on ? c.ventral.rows * c.ventral.cols : 0,
    dorsal: c.dorsal.on ? c.dorsal.rows * c.dorsal.cols : 0,
    platform: c.platform.on ? c.platform.rows * c.platform.cols : 0,
  };
}

/**
 * How many points a specimen of this type has by a configuration. A curve's ends are single points, which the fixed landmarks and the other curves share: written once (a loop's two ends
 * are one). `pointPlatform`: a flake without platform ends, whose edge begins and ends at the point of percussion.
 */
export function gmTotal(c: GmConfig, type: SpecimenType, pointPlatform = false): number {
  const flake = type === 'flake';
  if (!flake && c.coreMethod === 'grid') return frameGridTotal(c.coreGrid.rows, c.coreGrid.cols);
  const single = new Set<string>(ticked(c.landmarks).map((l) => l.name));
  let between = 0;
  if (flake) {
    for (const a of GM_ANCHORS) if (c.fixed[a] || c.platformOutline.on) single.add(a);
    if (c.edge.on) for (const a of pointPlatform ? (['pop'] as const) : (['platform_left', 'platform_right'] as const)) single.add(a);
    between += (c.edge.on ? c.edge.points - 2 : 0) + (c.platformOutline.on ? 3 * (c.platformOutline.points - 2) : 0);
  }
  for (const q of ticked(c.curves)) {
    single.add(q.start);
    if (!q.closed) single.add(q.end);
    between += q.count - 2;
  }
  const n = gmCounts(c);
  const surfaces = flake && c.surfaceMethod !== 'template' ? n.ventral + n.dorsal + n.platform : ticked(c.patches).reduce((s, p) => s + p.count, 0);
  return single.size + between + surfaces;
}

/** The triangles a line may cross (the app's come from the BVH); all of them when there is none. */
export type RayCandidates = (origin: Vec3, direction: Vec3, visit: (triangle: number) => void) => void;

export interface GmMesh {
  /** Positions relative to `offset`; the annotations are in original coordinates. */
  positions: ArrayLike<number>;
  index: ArrayLike<number>;
  offset?: Vec3;
  /** The platform region's triangles (null: none). */
  platformFaces: ArrayLike<number> | null;
  candidates?: RayCandidates | null;
  /** The middle of the flake, relative to `offset` (the vertices' mean when not given). */
  centroid?: Vec3;
  /** Where the points by a template go (none: no region can be found). */
  regions?: GmRegionSource | null;
  /**
   * How much of a curve (its length) has a region of this type on its left, and on its right, as the curve runs, seen from outside. Without it
   * a closed curve that is to go by a region runs as it was drawn: enough to see whether the annotations changed, not for the points themselves.
   */
  sides?: ((curve: Pick<Curve, 'id' | 'points' | 'closed'>, regionType: string) => Steps<{ left: number; right: number }>) | null;
  /** The template's model is in the folder (false: nothing is passed on from it). */
  templateAvailable?: boolean;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const along = (o: Vec3, d: Vec3, t: number): Vec3 => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
/** Where a point stands that is not there. */
const NOWHERE = (): Vec3 => [NaN, NaN, NaN];

/**
 * A landmark a curve begins, ends or goes by has to stand on it: no further from it than NEAR_SHARE of its length, as where the lists are made (gmLists.ts). From one further off a straight line would lead to the
 * curve, with points of the curve laid along it.
 */
function offCurve(curve: Pick<Curve, 'points' | 'closed'>, p: Vec3): boolean {
  const cum = arcLengths(curve.points, curve.closed);
  const nearest = pointAtArc(curve.points, curve.closed, cum, nearestArc(curve.points, curve.closed, cum, p));
  return Math.hypot(...sub(p, nearest)) > GM_LIST_PARAMETERS.NEAR_SHARE * cum[cum.length - 1];
}

/** The stretch of a polyline from arc length `from` to `to`, going forward; on a closed one it may go past the start. */
function arcSlice(points: readonly Vec3[], closed: boolean, cum: readonly number[], from: number, to: number): Vec3[] {
  const L = cum[cum.length - 1];
  const end = closed && to <= from ? to + L : to;
  const out: Vec3[] = [pointAtArc(points, closed, cum, from)];
  for (let lap = 0; lap < (closed ? 2 : 1); lap++) {
    for (let i = 0; i < points.length; i++) {
      const s = cum[i] + lap * L;
      if (s > from && s < end) out.push(points[i]);
    }
  }
  out.push(pointAtArc(points, closed, cum, end));
  return out;
}

const techX = (f: FrameAxes, p: Vec3): number => dot(sub(p, f.origin), f.x);
const techY = (f: FrameAxes, p: Vec3): number => dot(sub(p, f.origin), f.y);

/** Twice the signed area in the frame's XY plane: negative is clockwise, seen with the dorsal face toward the viewer. */
function signedArea(line: readonly Vec3[], f: FrameAxes): number {
  let s = 0;
  for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[(i + 1) % line.length];
    s += techX(f, a) * techY(f, b) - techX(f, b) * techY(f, a);
  }
  return s;
}

/**
 * The edge from the platform's left end, by the distal end, to its right end; without ends, from the point of percussion round to it,
 * clockwise. A closed curve is cut at the points nearest the ends: of the two parts, the one away from the platform (reaching further distally).
 */
function edgeLine(edge: Pick<Curve, 'points' | 'closed'>, f: FrameAxes, pop: Vec3, left: Vec3 | null, right: Vec3 | null): Vec3[] {
  const pts = edge.points;
  const cum = arcLengths(pts, edge.closed);
  if (left && right) {
    const a = nearestArc(pts, edge.closed, cum, left), b = nearestArc(pts, edge.closed, cum, right);
    let middle: Vec3[];
    if (edge.closed) {
      const one = arcSlice(pts, true, cum, a, b), other = arcSlice(pts, true, cum, b, a).reverse();
      const reach = (l: Vec3[]) => Math.max(...l.map((p) => techY(f, p)));
      middle = reach(one) >= reach(other) ? one : other;
    } else middle = a <= b ? arcSlice(pts, false, cum, a, b) : arcSlice(pts, false, cum, b, a).reverse();
    return [left, ...middle, right];
  }
  const loop = edge.closed ? arcSlice(pts, true, cum, nearestArc(pts, true, cum, pop), nearestArc(pts, true, cum, pop)) : [...pts];
  const line = [pop, ...loop, pop];
  return signedArea(line, f) > 0 ? line.reverse() : line;
}

/** The platform outline as left end → point of percussion → right end (its inner rim) → left end (its outer rim); each stretch ends on its landmark. A landmark off the outline goes by the point of it nearest the landmark. */
function outlineStretches(outline: Pick<Curve, 'points'>, left: Vec3, pop: Vec3, right: Vec3): [Vec3[], Vec3[], Vec3[]] {
  let pts = [...outline.points];
  let cum = arcLengths(pts, true);
  const L = cum[cum.length - 1];
  const place = () => [left, pop, right].map((p) => nearestArc(pts, true, cum, p));
  let [a, b, c] = place();
  // going forward from the left end, the point of percussion must come before the right end
  if ((b - a + L) % L > (c - a + L) % L) {
    pts = pts.reverse();
    cum = arcLengths(pts, true);
    [a, b, c] = place();
  }
  return [[left, ...arcSlice(pts, true, cum, a, b), pop], [pop, ...arcSlice(pts, true, cum, b, c), right], [right, ...arcSlice(pts, true, cum, c, a), left]];
}

/** Where a line (`origin` + t `direction`) crosses a triangle: its t, or null. */
function crossing(pos: ArrayLike<number>, idx: ArrayLike<number>, t: number, o: Vec3, d: Vec3): number | null {
  const a = 3 * idx[3 * t], b = 3 * idx[3 * t + 1], c = 3 * idx[3 * t + 2];
  const e1: Vec3 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]];
  const e2: Vec3 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
  const p = cross(d, e2);
  const det = dot(e1, p);
  if (Math.abs(det) < 1e-14) return null;
  const s: Vec3 = [o[0] - pos[a], o[1] - pos[a + 1], o[2] - pos[a + 2]];
  const u = dot(s, p) / det;
  if (u < -1e-9 || u > 1 + 1e-9) return null;
  const q = cross(s, e1);
  const v = dot(d, q) / det;
  if (v < -1e-9 || u + v > 1 + 1e-9) return null;
  return dot(e2, q) / det;
}

/** The first and last places a line crosses the mesh, by t along it. */
function lineExtent(mesh: GmMesh, o: Vec3, d: Vec3): { min: number; max: number } | null {
  let min = Infinity, max = -Infinity;
  const visit = (t: number) => {
    const at = crossing(mesh.positions, mesh.index, t, o, d);
    if (at === null) return;
    if (at < min) min = at;
    if (at > max) max = at;
  };
  if (mesh.candidates) mesh.candidates(o, d, visit);
  else for (let t = 0; 3 * t < mesh.index.length; t++) visit(t);
  return min <= max ? { min, max } : null;
}

/** Where a polygon's or polyline's sides cross a line of constant `coord`: the other coordinate at each crossing. */
function crossings(line: ReadonlyArray<[number, number]>, closed: boolean, at: number): number[] {
  const out: number[] = [];
  const n = line.length - (closed ? 0 : 1);
  for (let i = 0; i < n; i++) {
    const [a0, a1] = line[i], [b0, b1] = line[(i + 1) % line.length];
    if (a1 === b1 ? a1 !== at : (a1 - at) * (b1 - at) > 0) continue;
    if (a1 === b1) out.push(a0, b0);
    else out.push(a0 + ((b0 - a0) * (at - a1)) / (b1 - a1));
  }
  return out;
}

type GmState = Pick<ProjectState, 'gm' | 'landmarks' | 'curves' | 'flake' | 'specimen'> & Partial<Pick<ProjectState, 'mesh'>>;

const isAnchor = (name: string): name is GmAnchor => (GM_ANCHORS as readonly string[]).includes(name);

/** The curves an item of the lists may mean. */
const curvesOf = (state: Pick<GmState, 'curves'>, q: GmConfig['curves'][number]): Curve[] => state.curves.filter((x) => x.attributes.type === q.curveType && (!q.closed || x.closed) && x.points.length > 1);

/** Where a flake's own landmarks are (null: not there, or which end of the platform is which cannot be told). */
function anchorPoints(state: Pick<GmState, 'flake' | 'landmarks'>): Record<GmAnchor, Vec3 | null> {
  const axis = state.flake.axis;
  const sides = platformSides(axis?.matrix, state.landmarks);
  const pointOf = (id: string | null) => state.landmarks.find((l) => l.id === id)?.point ?? null;
  return { pop: axis?.matrix ? axis.start : null, platform_left: pointOf(sides.left), platform_right: pointOf(sides.right) };
}

/** A flake's own curves: whether the configuration needs them, the curve (null: not there), and which of the landmarks it is cut at stand too far from it. */
function flakeCurves(state: Pick<GmState, 'gm' | 'landmarks' | 'curves' | 'flake'>): Record<'edge' | 'outline', { needed: boolean; curve: Curve | null; far: GmAnchor[] }> {
  const c = state.gm, at = anchorPoints(state);
  // (by a template the surfaces go by regions)
  const grids = c.surfaceMethod !== 'template', faces = grids && (c.ventral.on || c.dorsal.on);
  const ends = state.landmarks.filter((l) => l.code === 'platform_end').length;
  const edge = state.curves.find((x) => x.attributes.type === 'edge') ?? null;
  const outline = state.curves.find((x) => x.attributes.type === PLATFORM_OUTLINE && x.closed) ?? null;
  const far = (curve: Curve | null, names: GmAnchor[]) => (curve && curve.points.length > 1 ? names.filter((a) => at[a] && offCurve(curve, at[a])) : []);
  return {
    // (without ends an open edge stops at the platform, and the line goes on across it to the point of percussion: as far from it as the platform is wide)
    edge: { needed: c.edge.on || faces, curve: edge, far: far(edge, ends ? ['platform_left', 'platform_right'] : edge?.closed ? ['pop'] : []) },
    outline: { needed: c.platformOutline.on || (grids && c.platform.on) || (faces && ends > 0), curve: outline, far: far(outline, ['platform_left', 'pop', 'platform_right']) },
  };
}

/** What of a specimen's annotations a configuration needs and it has not; the rest can only be told on the mesh. */
export function gmMissingInputs(state: Pick<GmState, 'gm' | 'landmarks' | 'curves' | 'flake'> & Partial<Pick<GmState, 'specimen'>>): GmMissing[] {
  const c = state.gm;
  const out = new Set<GmMissing>();
  const flake = !state.specimen || state.specimen.type === 'flake';
  if (!flake && c.coreMethod === 'grid') return state.specimen!.frame ? [] : ['no_frame'];
  // the lists: landmarks by name, curves by type
  const own = state.landmarks.filter((l) => !l.code);
  const anchors = flake ? anchorPoints(state) : null;
  /** The landmarks of a flake's own that curves of the lists end on. */
  const ending = new Set<GmAnchor>();
  /** Where the landmark of a name is (null: it lacks, which this notes). */
  const look = (name: string): Vec3 | null => {
    if (anchors && isAnchor(name)) {
      ending.add(name);
      return anchors[name];
    }
    const found = own.filter((l) => l.name === name);
    if (found.length === 1) return found[0].point;
    out.add(found.length ? 'landmark_ambiguous' : 'landmark_missing');
    return null;
  };
  for (const l of ticked(c.landmarks)) look(l.name);
  for (const q of ticked(c.curves)) {
    const found = curvesOf(state, q);
    if (found.length !== 1) out.add(found.length ? 'curve_ambiguous' : 'curve_missing');
    // (which way round a closed one runs may be told by a region instead)
    for (const name of q.closed ? [q.start, ...(q.leftRegion ? [] : [q.via])] : [q.start, q.end]) {
      const at = name ? look(name) : null;
      if (!name) out.add('curve_ends');
      else if (at && found.length === 1 && offCurve(found[0], at)) out.add('landmark_far');
    }
  }
  if (!flake) return GM_MISSING.filter((m) => out.has(m));
  const byTemplate = c.surfaceMethod === 'template';
  const wants = GM_ANCHORS.some((a) => c.fixed[a]) || ending.size > 0 || c.edge.on || c.platformOutline.on || (!byTemplate && (c.ventral.on || c.dorsal.on || c.platform.on));
  if (wants && !state.flake.axis?.matrix) out.add('technological_axis');
  const ends = state.landmarks.filter((l) => l.code === 'platform_end').length;
  const grid = !byTemplate && (c.ventral.on || c.dorsal.on);
  const platform = !byTemplate && c.platform.on;
  const needEnds = c.fixed.platform_left || c.fixed.platform_right || ending.has('platform_left') || ending.has('platform_right') || c.platformOutline.on || platform;
  if ((needEnds && ends !== 2) || ((c.edge.on || grid) && ends === 1)) out.add('platform_ends');
  const lines = flakeCurves(state);
  if (lines.edge.needed && !lines.edge.curve) out.add('edge');
  if (lines.outline.needed && !lines.outline.curve) out.add('platform_outline');
  if ([lines.edge, lines.outline].some((x) => x.needed && x.far.length)) out.add('landmark_far');
  return GM_MISSING.filter((m) => out.has(m));
}

/** The rows as they are made, and what is told with them. */
interface RowSink {
  rows: GmRow[];
  curves: GmResult['curves'];
  surfaces: number[];
  missing: Set<GmMissing>;
  details: GmDetail[];
  uncertain: string[];
  /** A landmark is a single point, whatever ends on it: the number it stands under, by its name. */
  numbered: Map<string, number>;
  /** Where the landmark of a name is; null when there is none or more than one, which it notes. */
  landmark: (name: string) => Vec3 | null;
}

const newSink = (landmark: (sink: RowSink) => (name: string) => Vec3 | null): RowSink => {
  const sink: RowSink = { rows: [], curves: [], surfaces: [], missing: new Set(), details: [], uncertain: [], numbered: new Map(), landmark: () => null };
  sink.landmark = landmark(sink);
  return sink;
};

function note(sink: RowSink, code: GmMissing, name: string, curve?: string): void {
  sink.missing.add(code);
  if (!sink.details.some((d) => d.code === code && d.name === name && d.curve === curve)) sink.details.push({ code, name, ...(curve === undefined ? {} : { curve }) });
}

/** A row more (`point` null: the specimen has no such point); its number. */
function addRow(sink: RowSink, name: string, kind: GmRow['kind'], setId: string, point: Vec3 | null): number {
  sink.rows.push({ index: sink.rows.length + 1, name, kind, setId, point: point ? [point[0], point[1], point[2]] : NOWHERE(), ...(point ? {} : { missing: true }) });
  return sink.rows.length;
}

/** The user's landmark of a name. */
const ownLandmark = (state: Pick<GmState, 'landmarks'>, sink: RowSink) => {
  const own = state.landmarks.filter((l) => !l.code);
  return (name: string): Vec3 | null => {
    const found = own.filter((l) => l.name === name);
    if (found.length === 1) return found[0].point;
    note(sink, found.length ? 'landmark_ambiguous' : 'landmark_missing', name);
    return null;
  };
};

const sinkResult = (sink: RowSink): Pick<GmResult, 'complete' | 'missing' | 'rows' | 'curves' | 'surfaces'> & Pick<GmResult, 'uncertain'> => {
  const missing = GM_MISSING.filter((m) => sink.missing.has(m));
  return { complete: missing.length === 0, missing, ...(sink.uncertain.length ? { uncertain: sink.uncertain } : {}), rows: sink.rows, curves: sink.curves, surfaces: sink.surfaces };
};

/** The landmarks of the lists, each written once. */
function listedLandmarks(state: GmState, sink: RowSink): void {
  for (const l of ticked(state.gm.landmarks)) if (!sink.numbered.has(l.name)) sink.numbered.set(l.name, addRow(sink, l.name, 'fixed', '', sink.landmark(l.name)));
}

/**
 * The curves of the lists, in their order. Their points are named after the curve's type and their place on it (`ridge_1` is the start, though a landmark that is there already keeps its own
 * name). `taken`: the numbers a type's points have so far, which those of another item of the type go on from; null: by the type alone (`numberWithinSets` numbers them).
 */
function* listedCurvesSteps(state: GmState, mesh: GmMesh, sink: RowSink, taken: Map<string, number> | null): Steps<void> {
  for (const q of ticked(state.gm.curves)) {
    yield;
    const set = q.curveType;
    const from = taken?.get(set) ?? 0;
    taken?.set(set, from + q.count);
    const nameAt = (k: number) => (taken ? `${set}_${from + k}` : set);
    const endAt = (name: string, k: number, p: Vec3 | null): number => {
      let i = sink.numbered.get(name);
      if (i === undefined) {
        // (a landmark of a flake's own keeps its name)
        i = addRow(sink, taken && isAnchor(name) ? name : nameAt(k), 'curve', set, p);
        sink.numbered.set(name, i);
      } else if (p && sink.rows[i - 1].missing) {
        // (too far from the curve that came to it first)
        const { missing: _, ...row } = sink.rows[i - 1];
        sink.rows[i - 1] = { ...row, point: [p[0], p[1], p[2]] };
      }
      return i;
    };
    const found = curvesOf(state, q);
    if (found.length !== 1) note(sink, found.length ? 'curve_ambiguous' : 'curve_missing', set);
    const curve = found.length === 1 ? found[0] : null;
    if (!q.start || (q.closed ? !q.leftRegion && !q.via : !q.end)) note(sink, 'curve_ends', set);
    /** The landmark of a name; one too far from the curve counts as lacking. */
    const onCurve = (name: string): Vec3 | null => {
      const p = name ? sink.landmark(name) : null;
      if (!p || !curve || !offCurve(curve, p)) return p;
      note(sink, 'landmark_far', name, set);
      return null;
    };
    const start = onCurve(q.start);
    let line: Vec3[] | null = null, end: Vec3 | null = null;
    if (q.closed) {
      let way: 1 | -1 | null = null;
      if (curve && q.leftRegion) {
        const { left, right } = mesh.sides ? yield* mesh.sides(curve, q.leftRegion) : { left: 1, right: 0 };
        if (left !== right) way = left > right ? 1 : -1;
        // (a region on both its sides says little)
        if (way !== null && Math.abs(left - right) < GM_WAY_ROUND_SHARE * (left + right)) sink.uncertain.push(set);
      }
      // by the landmark on the way round only when no region says it
      if (way === null && curve && q.leftRegion && !q.via) note(sink, 'curve_ends', set);
      const via = way === null ? onCurve(q.via) : null;
      if (curve && start && (way !== null || via)) {
        const loop = loopFrom(curve, start, way ?? via!);
        line = loop.points;
        if (loop.uncertain) sink.uncertain.push(set);
      }
    } else {
      end = onCurve(q.end);
      if (curve && start && end) line = curveBetween(curve, start, end);
    }
    const pts = line ? resampleEven(line, q.count) : null;
    const first = endAt(q.start, 1, start);
    const between = Array.from({ length: q.count - 2 }, (_, k) => addRow(sink, nameAt(k + 2), 'curve', set, pts ? pts[k + 1] : null));
    const last = q.closed ? first : endAt(q.end, q.count, end);
    const chain = [first, ...between, last];
    for (let k = 1; k + 1 < chain.length; k++) sink.curves.push([chain[k - 1], chain[k], chain[k + 1]]);
  }
}

/**
 * The points of the patches, by the template: on the template its points as laid, on another specimen carried by the anchors (the rows already written) and brought onto
 * the region of the patch's type. What cannot be had stays in the rows as missing, so every specimen has the same rows. A point is flagged that moved far onto the surface or came too near another.
 */
function* templatePointsSteps(state: GmState, mesh: GmMesh, sink: RowSink): Steps<number[]> {
  const t = state.gm.template;
  const patches = ticked(state.gm.patches);
  const { rows, surfaces, missing, details } = sink;
  const flagged: number[] = [];
  const add = (name: string, k: number, p: Vec3 | null, flag = false) => {
    rows.push({ index: rows.length + 1, name, kind: 'surface', setId: name, point: p ? [p[0], p[1], p[2]] : NOWHERE(), ...(p ? {} : { missing: true }), setIndex: k + 1, ...(flag ? { flagged: true } : {}) });
    surfaces.push(rows.length);
    if (flag) flagged.push(rows.length);
  };
  const blank = (name: string, count: number) => {
    for (let k = 0; k < count; k++) add(name, k, null);
  };
  if (!patches.length) return flagged;
  const fails = (code: GmMissing) => {
    missing.add(code);
    for (const p of patches) blank(p.regionType, p.count);
    return flagged;
  };
  if (!t) return fails('no_template');
  const isTemplate = state.mesh?.sha256 === t.sha256;
  if (!isTemplate && mesh.templateAvailable === false) return fails('template_missing');
  const laid = patches.map((p) => t.patches.find((q) => q.regionType === p.regionType && q.points.length === p.count));
  if (laid.some((q) => !q)) return fails('template_stale');
  if (isTemplate) {
    patches.forEach((p, i) => laid[i]!.points.forEach((q, k) => add(p.regionType, k, q.point)));
    return flagged;
  }
  const own = rows.filter((r) => r.kind !== 'surface');
  if (own.length !== t.anchors.length) return fails('template_stale');
  const pairs = own.flatMap((r, i) => (r.missing ? [] : [i]));
  if (pairs.length < GM_TEMPLATE_PARAMETERS.MIN_ANCHORS) return fails('too_few_anchors');
  const warp = yield* anchorWarpSteps(pairs.map((i) => t.anchors[i]), pairs.map((i) => own[i].point));
  if (!warp) return fails('no_fit');
  const o: Vec3 = mesh.offset ?? [0, 0, 0];
  for (const [i, p] of patches.entries()) {
    const found = mesh.regions ? mesh.regions.find(p.regionType) : ({ reason: 'region_missing' } as const);
    if ('reason' in found) {
      missing.add(found.reason);
      details.push({ code: found.reason, name: p.regionType });
      blank(p.regionType, p.count);
      continue;
    }
    const bvh = yield* found.bvh();
    const spacing = Math.sqrt(found.area / p.count);
    const moves = new Float64Array(p.count);
    const placed: Vec3[] = [];
    for (let k = 0; k < p.count; k++) {
      if (k % 64 === 0) yield;
      const q = warp(laid[i]!.points[k].point);
      const hit = bvh.closest([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
      if (!hit) {
        placed.push(NOWHERE());
        moves[k] = Infinity;
        continue;
      }
      moves[k] = hit.distance;
      placed.push([hit.point[0] + o[0], hit.point[1] + o[1], hit.point[2] + o[2]]);
    }
    const near = (GM_TEMPLATE_PARAMETERS.CROWD_SHARE * spacing) ** 2;
    for (let k = 0; k < p.count; k++) {
      if (k % 64 === 0) yield;
      let crowded = false;
      const a = placed[k];
      for (let j = 0; j < p.count && !crowded; j++) {
        if (j === k) continue;
        const b = placed[j];
        crowded = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2 < near;
      }
      add(p.regionType, k, Number.isNaN(a[0]) ? null : a, crowded || moves[k] > GM_TEMPLATE_PARAMETERS.MOVE_LIMIT_SHARE * spacing);
    }
  }
  return flagged;
}

/** The numbers within each curve; what a template's rows say of them. */
function numberWithinSets(rows: GmRow[]): void {
  const seen = new Map<string, number>();
  for (const r of rows) {
    if (r.kind !== 'curve') continue;
    const set = r.setId || r.name;
    const n = (seen.get(set) ?? 0) + 1;
    seen.set(set, n);
    r.name = set;
    r.setIndex = n;
  }
}

/** The points of a core or a generic specimen: the lists of the configuration, in their order, and the template's. */
function* gmOfListsSteps(state: GmState, mesh: GmMesh): Steps<GmResult> {
  const sink = newSink((s) => ownLandmark(state, s));
  listedLandmarks(state, sink);
  yield* listedCurvesSteps(state, mesh, sink, null);
  numberWithinSets(sink.rows);
  const flagged = yield* templatePointsSteps(state, mesh, sink);
  return { method: 'template', ...sinkResult(sink), details: sink.details, flagged };
}

/**
 * The points of a core or a generic specimen by the grid in its frame: all of them follow from the frame and the model's shape, so none slides. A point that finds nothing (the model has a hole
 * there) keeps its row, so every specimen has the same ones; how many lack is told for the front, the back and the outline.
 */
function* gmOfFrameSteps(state: GmState, mesh: GmMesh): Steps<GmResult> {
  const matrix = state.specimen.frame?.matrix;
  if (!matrix) return { method: 'grid', complete: false, missing: ['no_frame'], rows: [], curves: [], surfaces: [] };
  const o: Vec3 = mesh.offset ?? [0, 0, 0];
  const axes = frameAxes(matrix);
  const { rows: R, cols: C } = state.gm.coreGrid;
  const found = yield* frameGridSteps(mesh.positions, mesh.index, { ...axes, origin: sub(axes.origin, o) }, R, C);
  const lost = new Map<GmMissing, number>();
  const partOf = (set: FrameGridSet): GmMissing => (set === 'front' ? 'front_miss' : set === 'back' ? 'back_miss' : 'outline_miss');
  const rows = found.map(({ set, row, col, point }, i): GmRow => {
    if (!point) lost.set(partOf(set), (lost.get(partOf(set)) ?? 0) + 1);
    return {
      index: i + 1,
      name: [set, ...(row === null ? [] : [row]), ...(col === null ? [] : [col])].join('_'),
      kind: 'fixed',
      setId: set,
      point: point ? [point[0] + o[0], point[1] + o[1], point[2] + o[2]] : NOWHERE(),
      ...(point ? {} : { missing: true }),
      ...(row === null ? {} : { row }),
      ...(col === null ? {} : { col }),
    };
  });
  const missing = GM_MISSING.filter((m) => lost.has(m));
  return { method: 'grid', complete: missing.length === 0, missing, ...(missing.length ? { details: missing.map((code) => ({ code, name: '', n: lost.get(code)! })) } : {}), rows, curves: [], surfaces: [] };
}

/** The stretch of a curve between two landmarks that stand on it (`offCurve`), ending on them; on a closed one the shorter way. */
function curveBetween(curve: Pick<Curve, 'points' | 'closed'>, a: Vec3, b: Vec3): Vec3[] {
  const pts = curve.points;
  const cum = arcLengths(pts, curve.closed);
  const L = cum[cum.length - 1];
  const s = nearestArc(pts, curve.closed, cum, a), e = nearestArc(pts, curve.closed, cum, b);
  if (!curve.closed) return [a, ...(s <= e ? arcSlice(pts, false, cum, s, e) : arcSlice(pts, false, cum, e, s).reverse()), b];
  return [a, ...(((e - s + L) % L) <= ((s - e + L) % L) ? arcSlice(pts, true, cum, s, e) : arcSlice(pts, true, cum, e, s).reverse()), b];
}

/** A closed curve's way round is a guess when what is to tell it does so by less than this share: a landmark about half-way (of the curve), or a region about as much on its right as on its left (of what lies along it). */
export const GM_WAY_ROUND_SHARE = 0.1;

/** A closed curve from the landmark `a` once round, back to it: as it was drawn (`way` 1) or against it (−1), or the way that reaches a landmark sooner. */
function loopFrom(curve: Pick<Curve, 'points'>, a: Vec3, way: 1 | -1 | Vec3): { points: Vec3[]; uncertain: boolean } {
  const pts = curve.points;
  const cum = arcLengths(pts, true);
  const s = nearestArc(pts, true, cum, a);
  const loop = arcSlice(pts, true, cum, s, s);
  if (typeof way === 'number') return { points: [a, ...(way > 0 ? loop : loop.reverse()), a], uncertain: false };
  const L = cum[cum.length - 1];
  const e = nearestArc(pts, true, cum, way);
  const forward = (e - s + L) % L, back = (s - e + L) % L;
  return { points: [a, ...(forward <= back ? loop : loop.reverse()), a], uncertain: Math.abs(forward - back) < GM_WAY_ROUND_SHARE * L };
}

/** The points of a specimen (in slices). */
export function* gmSteps(state: GmState, mesh: GmMesh): Steps<GmResult> {
  const c = state.gm;
  if (state.specimen.type !== 'flake') return yield* (c.coreMethod === 'grid' ? gmOfFrameSteps(state, mesh) : gmOfListsSteps(state, mesh));
  const byTemplate = c.surfaceMethod === 'template';
  const o: Vec3 = mesh.offset ?? [0, 0, 0];
  const axis = state.flake.axis;
  const f = axis?.matrix ? frameAxes(axis.matrix) : null;
  const anchors = anchorPoints(state);
  const sink = newSink((s) => {
    const own = ownLandmark(state, s);
    return (name) => (isAnchor(name) ? anchors[name] : own(name));
  });
  const { rows, curves, surfaces, missing, numbered } = sink;
  for (const m of gmMissingInputs(state)) missing.add(m);
  const add = (name: string, kind: GmRow['kind'], setId: string, point: Vec3): number => addRow(sink, name, kind, setId, point);
  // a curve's end is a single point: the fixed landmark, or else written where it is first needed
  const anchorAt = (a: GmAnchor, setId: string): number => {
    let i = numbered.get(a);
    if (i === undefined) {
      i = addRow(sink, a, 'curve', setId, anchors[a]);
      numbered.set(a, i);
    }
    return i;
  };

  // fixed landmarks: the flake's own, then those of the lists (by a template every specimen has the same rows, and what is not there says so)
  for (const a of GM_ANCHORS) if (c.fixed[a] && (anchors[a] || byTemplate)) numbered.set(a, addRow(sink, a, 'fixed', '', anchors[a]));
  listedLandmarks(state, sink);

  // curve semilandmarks
  const writeCurve = (line: readonly Vec3[], count: number, setId: string, start: GmAnchor, end: GmAnchor) => {
    const pts = resampleEven(line, count);
    const first = anchorAt(start, setId);
    const between = pts.slice(1, -1).map((p, k) => add(`${setId}_${k + 2}`, 'curve', setId, p));
    const last = anchorAt(end, setId);
    const chain = [first, ...between, last];
    for (let k = 1; k + 1 < chain.length; k++) curves.push([chain[k - 1], chain[k], chain[k + 1]]);
  };
  const left = anchors.platform_left, right = anchors.platform_right, pop = anchors.pop;
  const ends = state.landmarks.filter((l) => l.code === 'platform_end').length;
  const own = flakeCurves(state), edge = own.edge.curve, outline = own.outline.curve;
  // (a landmark too far from its curve counts as lacking)
  if (own.edge.needed) for (const a of own.edge.far) note(sink, 'landmark_far', a, 'edge');
  if (own.outline.needed) for (const a of own.outline.far) note(sink, 'landmark_far', a, PLATFORM_OUTLINE);
  const hasEnds = !!left && !!right;
  const line = f && pop && edge && edge.points.length > 1 && !own.edge.far.length && (hasEnds || ends === 0) ? edgeLine(edge, f, pop, left, right) : null;
  const stretches = pop && hasEnds && outline && outline.points.length > 2 && !own.outline.far.length ? outlineStretches(outline, left!, pop, right!) : null;
  /** By a template a curve that is not there still has its rows. */
  const blankCurve = (count: number, setId: string, start: GmAnchor, end: GmAnchor) => {
    const first = anchorAt(start, setId);
    const between = Array.from({ length: count - 2 }, (_, k) => addRow(sink, `${setId}_${k + 2}`, 'curve', setId, null));
    const last = anchorAt(end, setId);
    const chain = [first, ...between, last];
    for (let k = 1; k + 1 < chain.length; k++) curves.push([chain[k - 1], chain[k], chain[k + 1]]);
  };
  if (c.edge.on && line) writeCurve(line, c.edge.points, 'edge', hasEnds ? 'platform_left' : 'pop', hasEnds ? 'platform_right' : 'pop');
  else if (c.edge.on && byTemplate) blankCurve(c.edge.points, 'edge', 'platform_left', 'platform_right');
  if (c.platformOutline.on && stretches) {
    writeCurve(stretches[0], c.platformOutline.points, GM_OUTLINE_SETS[0], 'platform_left', 'pop');
    writeCurve(stretches[1], c.platformOutline.points, GM_OUTLINE_SETS[1], 'pop', 'platform_right');
    writeCurve(stretches[2], c.platformOutline.points, GM_OUTLINE_SETS[2], 'platform_right', 'platform_left');
  } else if (c.platformOutline.on && byTemplate) {
    blankCurve(c.platformOutline.points, GM_OUTLINE_SETS[0], 'platform_left', 'pop');
    blankCurve(c.platformOutline.points, GM_OUTLINE_SETS[1], 'pop', 'platform_right');
    blankCurve(c.platformOutline.points, GM_OUTLINE_SETS[2], 'platform_right', 'platform_left');
  }
  // the curves of the lists
  yield* listedCurvesSteps(state, mesh, sink, byTemplate ? null : new Map(c.edge.on ? [['edge', c.edge.points]] : []));

  if (byTemplate) {
    numberWithinSets(rows);
    const flagged = yield* templatePointsSteps(state, mesh, sink);
    return { method: 'template', ...sinkResult(sink), details: sink.details, flagged };
  }

  /** A point of a grid, by its row and column. */
  const addToGrid = (set: 'ventral' | 'dorsal' | 'platform', row: number, col: number, p: Vec3): void => {
    surfaces.push(add(`${set}_${row}_${col}`, 'surface', set, p));
    Object.assign(rows[rows.length - 1], { row, col });
  };
  // surface semilandmarks: the faces, by lines along the frame's Z over the outline in its XY plane
  const grid = c.ventral.on || c.dorsal.on;
  if (f && line && grid && (ends === 0 || stretches)) {
    const ring = hasEnds ? [...line, ...[...stretches![1]].reverse(), ...[...stretches![0]].reverse()] : line;
    const flat = ring.map((p): [number, number] => [techX(f, p), techY(f, p)]);
    const ys = flat.map((p) => p[1]);
    const yMin = Math.min(...ys), yMax = Math.max(...ys);
    const origin = sub(f.origin, o);
    for (const face of ['ventral', 'dorsal'] as const) {
      const g = c[face];
      if (!g.on) continue;
      for (let i = 1; i <= g.rows; i++) {
        const y = yMin + (i / (g.rows + 1)) * (yMax - yMin);
        const xs = crossings(flat, true, y);
        const xl = Math.min(...xs), xr = Math.max(...xs);
        for (let j = 1; j <= g.cols; j++) {
          yield;
          const x = xl + (j / (g.cols + 1)) * (xr - xl);
          const from = along(along(origin, f.x, x), f.y, y);
          const hit = xs.length ? lineExtent(mesh, from, f.z) : null;
          if (!hit) {
            missing.add(`${face}_miss`);
            continue;
          }
          const at = along(from, f.z, face === 'ventral' ? hit.min : hit.max);
          addToGrid(face, i, j, [at[0] + o[0], at[1] + o[1], at[2] + o[2]]);
        }
      }
    }
  }

  // the platform: a grid in the plane fitted to its region, across from the inner rim to the outer
  if (c.platform.on && stretches) {
    const faces = mesh.platformFaces;
    const fit = faces && faces.length ? yield* regionPlaneSteps(mesh.positions, mesh.index, faces, [0, 0, 0]) : null;
    if (!faces || !fit) missing.add('platform_region');
    else {
      const centroid = mesh.centroid ?? meanVertex(mesh.positions);
      let n = fit.normal;
      // outward: away from the middle of the flake
      if (dot(sub(fit.centroid, centroid), n) < 0) n = [-n[0], -n[1], -n[2]];
      const local = (p: Vec3) => sub(p, o);
      const across = sub(local(right!), local(left!));
      const inPlane = sub(across, along([0, 0, 0], n, dot(across, n)));
      const len = Math.hypot(...inPlane);
      if (!(len > 0)) missing.add('platform_miss');
      else {
        const u: Vec3 = [inPlane[0] / len, inPlane[1] / len, inPlane[2] / len];
        let v = cross(n, u);
        const coords = (p: Vec3): [number, number] => {
          const d = sub(local(p), fit.centroid);
          return [dot(d, u), dot(d, v)];
        };
        const inner = [...stretches[0], ...stretches[1]];
        const outer = stretches[2];
        const mean = (l: readonly Vec3[]) => l.reduce((s, p) => s + coords(p)[1], 0) / l.length;
        // from the inner rim to the outer
        if (mean(outer) < mean(inner)) v = [-v[0], -v[1], -v[2]];
        const flatInner = inner.map((p): [number, number] => { const q = coords(p); return [q[1], q[0]]; });
        const flatOuter = outer.map((p): [number, number] => { const q = coords(p); return [q[1], q[0]]; });
        const uL = coords(left!)[0], uR = coords(right!)[0];
        const g = c.platform;
        const columns = Array.from({ length: g.cols }, (_, k) => {
          const at = uL + ((k + 1) / (g.cols + 1)) * (uR - uL);
          const a = crossings(flatInner, false, at), b = crossings(flatOuter, false, at);
          return a.length && b.length ? { at, from: Math.min(...a), to: Math.max(...b) } : null;
        });
        const height = Math.hypot(...sub(fit.centroid, centroid)) + 2 * Math.max(len, 1);
        for (let i = 1; i <= g.rows; i++) {
          for (const [j, col] of columns.entries()) {
            yield;
            if (!col) {
              missing.add('platform_miss');
              continue;
            }
            const w = col.from + (i / (g.rows + 1)) * (col.to - col.from);
            const q = along(along(fit.centroid, u, col.at), v, w);
            const start = along(q, n, height);
            const down: Vec3 = [-n[0], -n[1], -n[2]];
            let first = Infinity;
            for (let k = 0; k < faces.length; k++) {
              const t = crossing(mesh.positions, mesh.index, faces[k], start, down);
              if (t !== null && t < first) first = t;
            }
            if (first === Infinity) {
              missing.add('platform_miss');
              continue;
            }
            const at = along(start, down, first);
            addToGrid('platform', i, j + 1, [at[0] + o[0], at[1] + o[1], at[2] + o[2]]);
          }
        }
      }
    }
  }
  return { method: 'grid', ...sinkResult(sink), ...(sink.details.length ? { details: sink.details } : {}) };
}

/**
 * The points by a grid in left–right pairs, by point number (as gm_landmarks.csv and gm_curves.csv), the left one first. A flake:
 * the platform's two ends; along the edge (from its left end) the i-th point and the i-th from its right end; the outline's stretch
 * from the left end to the point of percussion against the one from it to the right end, reversed; its outer rim against itself,
 * reversed; in each row of the ventral, dorsal and platform grids (columns across the technological X) the j-th column and the j-th from
 * the other side. A core or a generic specimen: the two ends of each row; in each row of the front and the back, and along the top and the bottom, the j-th column and
 * the j-th from the other side. What lies on the middle (the point of percussion, a middle point or column) has no pair, nor have the landmarks and curves of a flake's
 * lists. For a bilateral object symmetry analysis (Klingenberg et al. 2002) in R.
 */
export function gmLandPairs(r: Pick<GmResult, 'rows'>, c: Pick<GmConfig, 'edge' | 'platformOutline'>): Array<[number, number]> {
  const byName = new Map<string, number>();
  for (const x of r.rows) if (!byName.has(x.name)) byName.set(x.name, x.index);
  const out: Array<[number, number]> = [];
  const seen = new Set<string>();
  const pair = (left: number | undefined, right: number | undefined) => {
    if (left === undefined || right === undefined || left === right) return;
    const key = left < right ? `${left},${right}` : `${right},${left}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push([left, right]);
  };
  /** A curve's points in their order, its ends among them; null when it has none between them. (Written before any curve of the lists, which may be of the same type.) */
  const curve = (item: GmConfig['edge'], setId: string, start: string, end: string): Array<number | undefined> | null => {
    const between = r.rows
      .filter((x) => x.kind === 'curve' && x.setId === setId && x.name.startsWith(`${setId}_`))
      .slice(0, item.on ? item.points - 2 : 0)
      .map((x) => x.index);
    return between.length ? [byName.get(start), ...between, byName.get(end)] : null;
  };
  pair(byName.get('platform_left'), byName.get('platform_right'));
  // the edge: from the left end (or the point of percussion, without platform ends) round to the right
  const ends = byName.has('platform_left') && byName.has('platform_right');
  const edge = curve(c.edge, 'edge', ends ? 'platform_left' : 'pop', ends ? 'platform_right' : 'pop');
  if (edge) for (let k = 0; 2 * k < edge.length - 1; k++) pair(edge[k], edge[edge.length - 1 - k]);
  const [a, b, d] = GM_OUTLINE_SETS;
  const inner = [curve(c.platformOutline, a, 'platform_left', 'pop'), curve(c.platformOutline, b, 'pop', 'platform_right')];
  if (inner[0] && inner[1] && inner[0].length === inner[1].length) for (let k = 0; k < inner[0].length; k++) pair(inner[0][k], inner[1][inner[1].length - 1 - k]);
  // the outer rim runs from the right end to the left
  const outer = curve(c.platformOutline, d, 'platform_right', 'platform_left');
  if (outer) for (let k = 0; 2 * k < outer.length - 1; k++) pair(outer[outer.length - 1 - k], outer[k]);
  // row by row: the columns from the left against those from the right (the top and the bottom of an outline: one row each)
  for (const set of ['ventral', 'dorsal', 'platform', 'front', 'back', 'outline_top', 'outline_bottom']) {
    const grid = new Map<number, Map<number, number>>();
    for (const x of r.rows) {
      if (x.setId !== set || x.col === undefined) continue;
      const row = x.row ?? 0;
      if (!grid.has(row)) grid.set(row, new Map());
      grid.get(row)!.set(x.col, x.index);
    }
    for (const [, cols] of [...grid].sort((p, q) => p[0] - q[0])) {
      const n = Math.max(...cols.keys());
      for (let j = 1; 2 * j < n + 1; j++) pair(cols.get(j), cols.get(n + 1 - j));
    }
  }
  for (const x of r.rows) if (x.setId === 'outline_left') pair(x.index, byName.get(`outline_right_${x.row}`));
  return out;
}

function meanVertex(p: ArrayLike<number>): Vec3 {
  const m: Vec3 = [0, 0, 0];
  const n = Math.floor(p.length / 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) m[k] += p[3 * i + k];
  return [m[0] / n, m[1] / n, m[2] / n];
}

export const gmPoints = (state: GmState, mesh: GmMesh): GmResult => runSync(gmSteps(state, mesh));

/** The rows that are not on a surface, and what lacks of them: the anchors of the points by a template. `sides`: which way closed curves run that go by a region (see `GmMesh`). */
export const gmAnchorsSteps = (state: GmState, sides: GmMesh['sides']): Steps<GmResult> => gmSteps({ ...state, gm: { ...state.gm, surfaceMethod: 'template', coreMethod: 'template', patches: [] } }, { positions: [], index: [], platformFaces: null, sides });

/** The same from the annotations alone, closed curves as they were drawn: a change of the annotations shows in them (`anchorsHashOf`). */
export const gmAnchorRows = (state: GmState): GmResult => runSync(gmAnchorsSteps(state, null));
