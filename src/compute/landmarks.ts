/** The named landmarks of a specimen as they are exported, and arc length along its curves. The points for geometric morphometrics are made in `gm.ts`. */

import { frameAxes } from '../core/frame';
import type { Landmark, ProjectState, Vec3 } from '../core/types';

/** Arc length at each point of a polyline; a closed one gets one more entry (back to the first point). */
export function arcLengths(points: readonly Vec3[], closed: boolean): number[] {
  const out = [0];
  const n = points.length + (closed ? 1 : 0);
  for (let i = 1; i < n; i++) {
    const a = points[i - 1], b = points[i % points.length];
    out.push(out[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
  }
  return out;
}

/** The point at arc length `s` (clamped to the ends; a closed polyline wraps). */
export function pointAtArc(points: readonly Vec3[], closed: boolean, cum: readonly number[], s: number): Vec3 {
  const L = cum[cum.length - 1];
  if (closed && L > 0) s = ((s % L) + L) % L;
  s = Math.max(0, Math.min(L, s));
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const a = points[lo % points.length], b = points[hi % points.length];
  const seg = cum[hi] - cum[lo];
  const t = seg > 0 ? (s - cum[lo]) / seg : 0;
  return [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])];
}

/** Arc length of the point of the polyline nearest to `p`. */
export function nearestArc(points: readonly Vec3[], closed: boolean, cum: readonly number[], p: Vec3): number {
  let best = Infinity, at = 0;
  const n = points.length + (closed ? 1 : 0);
  if (points.length === 1) return 0;
  for (let i = 1; i < n; i++) {
    const a = points[i - 1], b = points[i % points.length];
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / len2)) : 0;
    const q: Vec3 = [a[0] + t * d[0], a[1] + t * d[1], a[2] + t * d[2]];
    const dist = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (dist < best) {
      best = dist;
      at = cum[i - 1] + t * (cum[i] - cum[i - 1]);
    }
  }
  return at;
}

export interface LandmarkRow {
  /** 1-based position in the exports. */
  index: number;
  name: string;
  kind: 'fixed' | 'curve' | 'surface';
  /** The curve, the part of a grid or the patch of surface it belongs to ('': a landmark). */
  setId: string;
  point: Vec3;
  /** Points by a template: there is no such point on this specimen (`point` means nothing then; it is written as NA). */
  missing?: boolean;
  /** Points by a template: its number within its curve or patch of surface. */
  setIndex?: number;
  /** Points by a template: the check put it on the list. */
  flagged?: boolean;
  /** Points of a grid: its row and its column (one alone for a point of an outline). */
  row?: number;
  col?: number;
}

/** The landmarks of a specimen, in their order. */
export interface LandmarkTable {
  rows: LandmarkRow[];
}

/** The platform's two ends as left and right of the technological frame (−X left, +X right; two ends on one side: the one further to that side); ids. */
export function platformSides(matrix: readonly number[] | null | undefined, landmarks: readonly Landmark[]): { left: string | null; right: string | null } {
  const ends = landmarks.filter((l) => l.code === 'platform_end');
  if (!matrix || !ends.length) return { left: null, right: null };
  const f = frameAxes(matrix);
  const xs = ends.map((e) => ({ id: e.id, x: (e.point[0] - f.origin[0]) * f.x[0] + (e.point[1] - f.origin[1]) * f.x[1] + (e.point[2] - f.origin[2]) * f.x[2] }));
  if (xs.length === 1) return xs[0].x < 0 ? { left: xs[0].id, right: null } : { left: null, right: xs[0].id };
  const [a, b] = xs[0].x <= xs[1].x ? [xs[0], xs[1]] : [xs[1], xs[0]];
  return { left: a.id, right: b.id };
}

type TableInput = Pick<ProjectState, 'landmarks'> & Partial<Pick<ProjectState, 'specimen' | 'flake'>>;

/** The landmarks a specimen shows and exports: those of a flake's own (`code`) only on a flake. */
export const shownLandmarks = (state: Pick<TableInput, 'landmarks' | 'specimen'>): Landmark[] => (state.specimen?.type === 'flake' ? [...state.landmarks] : state.landmarks.filter((l) => !l.code));

/** The name a landmark is exported with: a platform end's follows its side of the technological frame. */
export function landmarkName(l: Landmark, sides: { left: string | null; right: string | null }): string {
  return l.id === sides.left ? 'platform_left' : l.id === sides.right ? 'platform_right' : l.name;
}

export function landmarkTable(state: TableInput): LandmarkTable {
  const fixed = shownLandmarks(state);
  const sides = platformSides(state.flake?.axis?.matrix, fixed);
  return { rows: fixed.map((l, i) => ({ index: i + 1, name: landmarkName(l, sides), kind: 'fixed', setId: '', point: [...l.point] as Vec3 })) };
}
