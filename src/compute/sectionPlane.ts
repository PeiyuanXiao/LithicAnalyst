import type { FrameAxes, FrameAxis } from '../core/frame';
import type { Section, Vec3 } from '../core/types';
import { add, cross, distance, dot, normalize, scale, sub } from '../core/vec';
import type { AxisExtents } from './extents';

/** Where a section cuts, as it is stored: a point on the plane, its unit normal, and the horizontal of the section drawing, in the plane. */
export type SectionPlane = Pick<Section, 'point' | 'normal' | 'across'>;

/** The standard directions of a section in the specimen frame: across the specimen, along it, parallel to its main face. */
export type SectionDirection = 'cross' | 'long' | 'parallel';
export const SECTION_DIRECTIONS: readonly SectionDirection[] = ['cross', 'long', 'parallel'];

type SignedAxis = readonly [FrameAxis, 1 | -1];

/**
 * The axes of each direction. The first two are what drawing the line on the front view gives (left to right, upward): the
 * normal is the line × the line of sight, −Z there. The drawing's up is across × normal: +Z, the main face, for those two, and
 * +Y, the upper end, for the last; its right is `across`.
 */
export const DIRECTION_AXES: Record<SectionDirection, { across: SignedAxis; normal: SignedAxis }> = {
  cross: { across: ['x', 1], normal: ['y', 1] },
  long: { across: ['y', 1], normal: ['x', -1] },
  parallel: { across: ['x', 1], normal: ['z', -1] },
};

/** Tilted to within this of an axis of the specimen frame (degrees), a section goes onto it. */
export const SECTION_SNAP_DEG = 3;
/** A normal this close to an axis (degrees) is along it: what rounding leaves, too little to see. */
const ALONG_AXIS_DEG = 0.05;
/** Where "+" puts a section (% of the model's extent), and the equal divisions of the length. */
export const SECTION_MIDDLE_PCT = 50;
export const SECTION_QUARTERS: readonly number[] = [25, 50, 75];
/** Two sections of one direction closer than this (% of the model's extent) are in the same place. */
export const SAME_PLACE_PCT = 0.5;
/** The handles stay at a section's point while it is no farther than this out of the box round the outline (a share of the model's diagonal). */
const HANDLE_REACH = 0.05;

const DEG = 180 / Math.PI;
const signed = (axes: Pick<FrameAxes, FrameAxis>, [k, s]: SignedAxis): Vec3 => scale(axes[k], s);

/**
 * The plane through the eye and two rays from it (the ends of a line drawn on the view), so that all of it is seen on that line: `across`
 * runs along the line as drawn, the normal is across × the line of sight, the point is `centre` moved onto the plane. Null for one ray twice.
 */
export function planeThroughRays(eye: Vec3, from: Vec3, to: Vec3, centre: Vec3): SectionPlane | null {
  const across = normalize(sub(to, from));
  const forward = normalize(add(from, to));
  const normal = normalize(cross(across, forward));
  if (!(dot(normal, normal) > 0.5)) return null;
  return { point: sub(centre, scale(normal, dot(sub(centre, eye), normal))), normal, across };
}

/** The plane with its normal a unit and `across` a unit square to it. */
function squared(point: Vec3, normal: Vec3, across: Vec3): SectionPlane {
  const n = normalize(normal);
  return { point, normal: n, across: normalize(sub(across, scale(n, dot(across, n)))) };
}

/** The plane moved by `d` along its normal. */
export const slidePlane = (s: SectionPlane, d: number): SectionPlane => ({ ...s, point: add(s.point, scale(s.normal, d)) });

/** The two directions in its plane a section is tilted about: `across`, and the one square to it. */
export type TiltAxis = 'across' | 'square';
export const TILT_AXES: readonly TiltAxis[] = ['across', 'square'];
export const tiltDirection = (s: Pick<SectionPlane, 'normal' | 'across'>, about: TiltAxis): Vec3 => (about === 'across' ? s.across : cross(s.normal, s.across));

/** The plane turned by `rad` about one of these through its point (right-hand rule); the normal a unit again and `across` square to it. */
export function tiltPlane(s: SectionPlane, about: TiltAxis, rad: number): SectionPlane {
  const k = normalize(tiltDirection(s, about));
  const c = Math.cos(rad), sn = Math.sin(rad);
  const turn = (v: Vec3): Vec3 => add(add(scale(v, c), scale(cross(k, v), sn)), scale(k, dot(k, v) * (1 - c)));
  return squared(s.point, turn(s.normal), turn(s.across));
}

/** Whether two sections cut in the same place and are drawn the same way up (`size`: the model's diagonal). */
export const samePlane = (a: SectionPlane, b: SectionPlane, size: number): boolean =>
  Math.abs(dot(sub(a.point, b.point), b.normal)) <= 1e-9 * size && distance(a.normal, b.normal) + distance(a.across, b.across) <= 1e-12;

/** What stays of the model when a section's normal goes from `from` to `to`: turned round, front and back change places, so that the same side stays. */
export function keepSide(keep: Section['keep'], from: Vec3, to: Vec3): Section['keep'] {
  if (keep === 'both' || dot(from, to) > -1e-9) return keep;
  return keep === 'front' ? 'back' : 'front';
}

/** The axis of the frame a section's normal is nearest to, either way, and the angle between them (degrees). */
function nearestAxis(normal: Vec3, axes: Pick<FrameAxes, FrameAxis>): { axis: FrameAxis; deg: number } {
  let axis: FrameAxis = 'x', most = -1;
  for (const k of ['x', 'y', 'z'] as const) {
    const c = Math.abs(dot(normal, axes[k]));
    if (c > most) [axis, most] = [k, c];
  }
  // (from the part square to the axis: near an axis the cosine hardly changes)
  const off = cross(normal, axes[axis]);
  return { axis, deg: Math.atan2(Math.hypot(off[0], off[1], off[2]), most) * DEG };
}

/** The direction whose plane is square to an axis. */
const directionOf = (axis: FrameAxis): SectionDirection => SECTION_DIRECTIONS.find((d) => DIRECTION_AXES[d].normal[0] === axis)!;

/** The section in a standard direction through the same point, its normal and `across` as in the table above whichever way it faced before. */
export const orientPlane = (s: SectionPlane, direction: SectionDirection, axes: Pick<FrameAxes, FrameAxis>): SectionPlane =>
  squared(s.point, signed(axes, DIRECTION_AXES[direction].normal), signed(axes, DIRECTION_AXES[direction].across));

/** A section tilted to within SECTION_SNAP_DEG of an axis, put onto it; null when it is farther from all three. */
export function snapPlane(s: SectionPlane, axes: Pick<FrameAxes, FrameAxis>): SectionPlane | null {
  const near = nearestAxis(s.normal, axes);
  return near.deg <= SECTION_SNAP_DEG ? orientPlane(s, directionOf(near.axis), axes) : null;
}

/** Where a section lies on the axis its direction is square to: % of the model's extent there, from the end it is counted from (the lower end, the left side, the back), and that length. */
function along(point: Vec3, direction: SectionDirection, axes: Pick<FrameAxes, FrameAxis>, extents: AxisExtents): { pct: number; length: number } {
  const k = DIRECTION_AXES[direction].normal[0];
  const length = dot(point, axes[k]) - extents.lo[k];
  const all = extents.hi[k] - extents.lo[k];
  return { pct: all > 0 ? (100 * length) / all : 0, length };
}

/** `point` moved along a direction's axis to `pct` of the model's extent (0 to 100; what is beyond is the end). */
export function pointAtPct(point: Vec3, direction: SectionDirection, axes: Pick<FrameAxes, FrameAxis>, extents: AxisExtents, pct: number): Vec3 {
  const k = DIRECTION_AXES[direction].normal[0];
  const p = Math.min(100, Math.max(0, pct));
  const to = extents.lo[k] + ((extents.hi[k] - extents.lo[k]) * p) / 100;
  return add(point, scale(axes[k], to - dot(point, axes[k])));
}

/** A new section in a standard direction at `pct` of the model's extent, its point beside `centre`. */
export const standardPlane = (direction: SectionDirection, pct: number, axes: Pick<FrameAxes, FrameAxis>, extents: AxisExtents, centre: Vec3): SectionPlane =>
  orientPlane({ point: pointAtPct(centre, direction, axes, extents, pct), normal: axes.x, across: axes.y }, direction, axes);

/** Of these places (%) in a direction, those without a section yet. */
export function freePlaces(sections: readonly SectionPlane[], direction: SectionDirection, pcts: readonly number[], axes: Pick<FrameAxes, FrameAxis>, extents: AxisExtents): number[] {
  const taken = sections.flatMap((s) => {
    const near = nearestAxis(s.normal, axes);
    return near.deg <= ALONG_AXIS_DEG && directionOf(near.axis) === direction ? [along(s.point, direction, axes, extents).pct] : [];
  });
  return pcts.filter((p) => !taken.some((q) => Math.abs(p - q) < SAME_PLACE_PCT));
}

/** Where a section is, in words: for its card and its row. */
export interface SectionPlace {
  /** The standard direction it has, or none (tilted, or no specimen frame). */
  direction: SectionDirection | null;
  /** The angle between its normal and the nearest axis (degrees); null without a specimen frame. */
  tilt: number | null;
  /** % of the model's extent, for a standard direction alone. */
  pct: number | null;
  /** With `pct`, the length from the end it is counted from; otherwise the distance from the model's centre along the normal (negative: behind it). */
  length: number;
}

/** `axes`: of the specimen frame (null: none is set); `centre`: the model's. */
export function sectionPlace(s: SectionPlane, axes: Pick<FrameAxes, FrameAxis> | null, extents: AxisExtents | null, centre: Vec3): SectionPlace {
  const free = { direction: null, pct: null, length: dot(sub(s.point, centre), s.normal) };
  if (!axes || !extents) return { ...free, tilt: null };
  const near = nearestAxis(s.normal, axes);
  if (near.deg > ALONG_AXIS_DEG) return { ...free, tilt: near.deg };
  const direction = directionOf(near.axis);
  return { direction, tilt: near.deg, ...along(s.point, direction, axes, extents) };
}

/** A section's point moved along its normal to `d` from the model's centre, no farther than the model reaches (`extent`: along the normal, as `extentAlong`). */
export function pointAtDistance(s: SectionPlane, centre: Vec3, d: number, extent: readonly [number, number]): Vec3 {
  const at = Math.min(extent[1], Math.max(extent[0], dot(centre, s.normal) + d));
  return add(s.point, scale(s.normal, at - dot(s.point, s.normal)));
}

/**
 * Where a section's handles stand: its point, unless that is far out of the outline (a tilt can leave it there); then the middle of the box
 * round the outline, in the plane as well. `size`: the model's diagonal.
 */
export function handleCentre(s: SectionPlane, lines: ReadonlyArray<{ points: readonly Vec3[] }>, size: number): Vec3 {
  const up = tiltDirection(s, 'square');
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const l of lines)
    for (const p of l.points) {
      const d = sub(p, s.point);
      const u = dot(d, s.across), v = dot(d, up);
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
    }
  const reach = HANDLE_REACH * size;
  if (!(u1 >= u0) || (u0 - reach <= 0 && u1 + reach >= 0 && v0 - reach <= 0 && v1 + reach >= 0)) return s.point;
  return add(s.point, add(scale(s.across, (u0 + u1) / 2), scale(up, (v0 + v1) / 2)));
}

/** A line of sight: from the eye, its direction a unit. */
export interface SightLine {
  origin: Vec3;
  dir: Vec3;
}

/** How far along the line through `at` along `dir` (unit) it comes nearest to a line of sight; null when the two run side by side. */
export function alongLine(at: Vec3, dir: Vec3, sight: SightLine): number | null {
  const w = sub(at, sight.origin);
  const b = dot(dir, sight.dir);
  const square = 1 - b * b;
  return square > 1e-6 ? (b * dot(sight.dir, w) - dot(dir, w)) / square : null;
}

/** The angle (radians, right-hand rule about `axis`, from `zero` square to it) at which a line of sight meets the plane through `at` square to `axis`; null when it does not. */
export function angleAbout(at: Vec3, axis: Vec3, zero: Vec3, sight: SightLine): number | null {
  const fall = dot(sight.dir, axis);
  if (Math.abs(fall) < 1e-3) return null;
  const t = dot(sub(at, sight.origin), axis) / fall;
  if (!(t > 0)) return null;
  const d = sub(add(sight.origin, scale(sight.dir, t)), at);
  return Math.atan2(dot(d, cross(axis, zero)), dot(d, zero));
}
