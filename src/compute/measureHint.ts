import { fmtQuantity, fmtShare, quantityUnit, type Quantity } from '../core/format';
import type { Vec3 } from '../core/types';
import { onPlane } from './bulb';
import { angleDeg, VI_MEASURES, type BulbConstruction, type EpaMethod, type FlakeAngleKind, type FlakeAngles, type FlakeMeasure, type FlakeResult, type IpaConstruction, type MorphConstruction, type ProfileConstruction, type TechConstruction } from './flake';
import { placePoints, type EdgeOnMesh } from './edgeRing';
import { edgeWaves, runsOf, type EdgeSinuosity } from './sinuosity';
import type { SplitParts } from './split';

/**
 * What the measure mode draws to show how a number was made. Only what the measuring functions returned (their
 * `construction`, the box, the split's parts, the stations) goes in, turned into lines, dots, arcs and pieces of surface; nothing is measured again.
 * No three.js: `render/hintLayer.ts` draws these, the tests read them.
 */

/** How the hints look, apart from the theme's colours. */
export const MEASURE_HINT_PARAMETERS = {
  /** How long the pointer stays on a row before its hint is drawn, in ms. */
  HOVER_MS: 150,
  /** Points of an arc. */
  ARC_SEGMENTS: 32,
  /** An angle's arc, as a share of its shorter side. */
  ARC_SHARE: 0.35,
  /** The arrow head of the technological axis, as a share of its length. */
  AXIS_HEAD_SHARE: 0.06,
};

/** `current`: the measure the row is about; `second`: a line it is measured from, in a colour of its own; `other`: what else belongs to the drawing. */
export type HintRole = 'current' | 'second' | 'other';

/** How the parts of a drawing stand apart: only the current one is the accent and carries its value. */
export const HINT_LOOK = {
  /** The other lines, the box's edges and their dots, and the blunt stretches of an edge: this share of the current one's opacity, and no value on them. */
  OTHER_OPACITY: 0.35,
} as const;

export interface HintLine {
  kind: 'line';
  /** What this is, for the tests. */
  part: string;
  role: HintRole;
  points: readonly Vec3[];
  /** The points go by twos (the edges of a box, a chain of mesh edges), not one after another. */
  segments?: boolean;
  closed?: boolean;
  /** A stretch the value leaves out: as faint as the others, whatever its role. */
  faint?: boolean;
  /** The value, written at `labelAt`. */
  label?: string;
  labelAt?: Vec3;
}

export interface HintDots {
  kind: 'dots';
  part: string;
  role: HintRole;
  points: Vec3[];
}

export interface HintArc {
  kind: 'arc';
  part: string;
  role: HintRole;
  /** The vertex of the angle and the two unit directions: the angle between them is the value. */
  at: Vec3;
  from: Vec3;
  to: Vec3;
  /** The arc itself. */
  points: Vec3[];
  label?: string;
  labelAt?: Vec3;
}

/** Part of the surface, in the triangles of the mesh; `through`: shown even where the model hides it. */
export interface HintFaces {
  kind: 'faces';
  part: string;
  /** `excluded`: what was left out of a fit, fainter. */
  tint: 'current' | 'upper' | 'lower' | 'excluded';
  faces: 'all' | ArrayLike<number>;
  through: boolean;
}

/** A flat piece of a plane, by its corners in order, tinted (the reference plane of the BSA). */
export interface HintPatch {
  kind: 'patch';
  part: string;
  points: Vec3[];
}

export type HintPrim = HintLine | HintDots | HintArc | HintFaces | HintPatch;
export type MeasureHint = HintPrim[];

/**
 * How a part is drawn: its opacity as a share of the current part's, and whether its value is written on it. The current
 * part as it is, with its value; the line it is measured from as strong, without one; the others and what a value leaves out at
 * HINT_LOOK.OTHER_OPACITY. Pieces of surface and of a plane keep their own tints.
 */
export function hintLook(prim: HintPrim): { opacity: number; label: boolean } {
  if (prim.kind === 'faces' || prim.kind === 'patch') return { opacity: 1, label: false };
  const strong = prim.role !== 'other' && !(prim.kind === 'line' && prim.faint);
  return { opacity: strong ? 1 : HINT_LOOK.OTHER_OPACITY, label: strong && prim.role === 'current' && prim.kind !== 'dots' && !!prim.label && !!prim.labelAt };
}

const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const unit3 = (a: Vec3): Vec3 => {
  const l = size(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const middle = (a: Vec3, b: Vec3): Vec3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** What an edge's row can be drawn from. */
export type SinuosityItem = 'waviness' | 'roughness' | 'sharp';

/** A value as the interface writes it, with its unit. */
function written(kind: Quantity, value: number, unit: string): string {
  const u = quantityUnit(kind, unit);
  return `${fmtQuantity(kind, value, unit)}${u === '°' || u === '%' || !u ? u : ` ${u}`}`;
}

const dimension = (part: string, role: HintRole, a: Vec3, b: Vec3, kind: Quantity, value: number, unit: string): HintLine => ({ kind: 'line', part, role, points: [a, b], label: written(kind, value, unit), labelAt: middle(a, b) });

/** Halfway along a polyline. */
function halfway(points: readonly Vec3[]): Vec3 {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += size(sub(points[i], points[i - 1]));
  let left = total / 2;
  for (let i = 1; i < points.length; i++) {
    const l = size(sub(points[i], points[i - 1]));
    if (l >= left) return add(points[i - 1], sub(points[i], points[i - 1]), l > 0 ? left / l : 0);
    left -= l;
  }
  return points[points.length - 1];
}

/** The points of an arc from one unit direction to another, round the vertex. */
export function arcPoints(at: Vec3, from: Vec3, to: Vec3, radius: number): Vec3[] {
  const c = Math.max(-1, Math.min(1, dot(from, to)));
  const angle = Math.acos(c);
  const across = unit3(add(to, from, -c));
  const n = MEASURE_HINT_PARAMETERS.ARC_SEGMENTS;
  return Array.from({ length: n + 1 }, (_, k) => {
    const t = (angle * k) / n;
    const d = add(add([0, 0, 0], from, Math.cos(t)), across, Math.sin(t));
    return add(at, d, radius);
  });
}

function angleArc(part: string, role: HintRole, at: Vec3, from: Vec3, to: Vec3, radius: number, value: number): HintArc {
  const points = arcPoints(at, from, to, radius);
  // the label a little outside the arc's middle
  const mid = points[Math.floor(points.length / 2)];
  return { kind: 'arc', part, role, at, from, to, points, label: written('angle', value, ''), labelAt: add(at, sub(mid, at), 1.25) };
}

// ---------------------------------------------------------------- a box

/** A box: its corners in the frame (x, y, z in min..max), put into original coordinates. */
interface HintBox {
  at: (x: number, y: number, z: number) => Vec3;
  min: Vec3;
  max: Vec3;
}

function boxEdges(b: HintBox, part: string): HintLine {
  const { min: l, max: h } = b;
  const points: Vec3[] = [];
  const edge = (p: [number, number, number], q: [number, number, number]) => points.push(b.at(...p), b.at(...q));
  for (const [y, z] of [[l[1], l[2]], [l[1], h[2]], [h[1], l[2]], [h[1], h[2]]]) edge([l[0], y, z], [h[0], y, z]);
  for (const [x, z] of [[l[0], l[2]], [l[0], h[2]], [h[0], l[2]], [h[0], h[2]]]) edge([x, l[1], z], [x, h[1], z]);
  for (const [x, y] of [[l[0], l[1]], [l[0], h[1]], [h[0], l[1]], [h[0], h[1]]]) edge([x, y, l[2]], [x, y, h[2]]);
  return { kind: 'line', part, role: 'other', points, segments: true };
}

type Side = 'length' | 'width' | 'thickness';

/** Three dimension lines along the box's edges, from one corner. */
function boxDimensions(b: HintBox, current: Side, values: Record<Side, number>, unit: string): HintLine[] {
  const { min: l, max: h } = b;
  const corner = b.at(h[0], l[1], h[2]);
  const role = (s: Side): HintRole => (s === current ? 'current' : 'other');
  const lines = {
    length: dimension('length', role('length'), corner, b.at(h[0], h[1], h[2]), 'length', values.length, unit),
    width: dimension('width', role('width'), b.at(l[0], l[1], h[2]), corner, 'length', values.width, unit),
    thickness: dimension('thickness', role('thickness'), b.at(h[0], l[1], l[2]), corner, 'length', values.thickness, unit),
  };
  // the current one is drawn last, over the others
  return (['length', 'width', 'thickness'] as const).filter((s) => s !== current).map((s) => lines[s]).concat(lines[current]);
}

const frameBox = (origin: Vec3, axes: readonly [Vec3, Vec3, Vec3], min: Vec3, max: Vec3): HintBox => ({
  min,
  max,
  at: (x, y, z) => add(add(add(origin, axes[0], x), axes[1], y), axes[2], z),
});

// ---------------------------------------------------------------- a flake

function techHint(current: Side, c: TechConstruction, values: Record<Side, number>, unit: string): MeasureHint {
  const b = frameBox(c.origin, c.axes, c.min, c.max);
  const [x, y] = c.axes;
  const reach = c.max[1];
  const tip = add(c.origin, y, reach);
  const head = reach * MEASURE_HINT_PARAMETERS.AXIS_HEAD_SHARE;
  const e = c.extremes;
  const reached = { length: [e.yMax], width: [e.xMin, e.xMax], thickness: [e.zMin, e.zMax] };
  return [
    boxEdges(b, 'box'),
    { kind: 'line', part: 'axis', role: 'other', points: [c.origin, tip] },
    { kind: 'line', part: 'axis-head', role: 'other', points: [add(add(tip, y, -head), x, head / 2), tip, add(add(tip, y, -head), x, -head / 2)] },
    ...boxDimensions(b, current, values, unit),
    { kind: 'dots', part: 'extremes', role: 'other', points: (['length', 'width', 'thickness'] as const).filter((s) => s !== current).flatMap((s) => reached[s]) },
    { kind: 'dots', part: 'extremes', role: 'current', points: reached[current] },
  ];
}

function morphHint(current: Side, c: MorphConstruction, values: Record<Side, number>, unit: string): MeasureHint {
  const role = (s: Side): HintRole => (s === current ? 'current' : 'other');
  const lines = {
    length: dimension('length', role('length'), c.length[0], c.length[1], 'length', values.length, unit),
    width: dimension('width', role('width'), c.width[0], c.width[1], 'length', values.width, unit),
    thickness: dimension('thickness', role('thickness'), c.thickness[0], c.thickness[1], 'length', values.thickness, unit),
  };
  const reached = { length: c.length, width: c.widthVertices, thickness: c.thicknessVertices };
  const others = (['length', 'width', 'thickness'] as const).filter((s) => s !== current);
  return [
    ...others.map((s) => lines[s]),
    lines[current],
    { kind: 'dots', part: 'extremes', role: 'other', points: others.flatMap((s) => reached[s]) },
    { kind: 'dots', part: 'extremes', role: 'current', points: [...reached[current]] },
  ];
}

/** A core's or a generic specimen's length, width and thickness: taken as a flake's morphological ones, and drawn so. */
export const dimensionsHint = (current: Side, c: MorphConstruction, values: Record<Side, number>, unit: string): MeasureHint => morphHint(current, c, values, unit);

/** A specimen's length, width or thickness along its frame: the box along the frame's axes (`min`, `max`: the model's ranges along X, Y and Z, not from the frame's origin). */
export function frameHint(current: Side, axes: readonly [Vec3, Vec3, Vec3], min: Vec3, max: Vec3, unit: string): MeasureHint {
  const b = frameBox([0, 0, 0], axes, min, max);
  return [boxEdges(b, 'box'), ...boxDimensions(b, current, { length: max[1] - min[1], width: max[0] - min[0], thickness: max[2] - min[2] }, unit)];
}

/** The straight distance and the way over the surface between two points, one of them the measure; the points as dots. */
function chordAndPath(current: 'chord' | 'path', a: Vec3, b: Vec3, path: Vec3[] | null, chord: number | null, along: number | null, unit: string): MeasureHint {
  const out: MeasureHint = [];
  const line = chord !== null ? dimension('chord', current === 'chord' ? 'current' : 'other', a, b, 'length', chord, unit) : null;
  const way: HintLine | null = path && along !== null ? { kind: 'line', part: 'path', role: current === 'path' ? 'current' : 'other', points: path, label: written('length', along, unit), labelAt: halfway(path) } : null;
  // the current one last, over the other
  for (const l of current === 'chord' ? [way, line] : [line, way]) if (l) out.push(l);
  out.push({ kind: 'dots', part: 'ends', role: 'current', points: [a, b] });
  return out;
}

const sectionLine = (p: ProfileConstruction): HintLine => ({ kind: 'line', part: 'section', role: 'other', points: p.section, closed: p.closed });

/**
 * EPA or the bulb angle at one of its distances on the section: the platform line, the line to the point there (three points) or the
 * chord there (two lines), and the angle at the corner, for EPA from the platform line back toward P, for the bulb angle from it on.
 * Null when the angle is empty.
 */
export function flakeAngleHint(kind: FlakeAngleKind, method: EpaMethod, i: number, angles: FlakeAngles, p: ProfileConstruction | null): MeasureHint | null {
  const set = angles[kind];
  const value = set[method][i] ?? null;
  const Q = set.at[i], chord = set.chords[i], { corner } = set;
  if (value === null || !p?.lineDir || !p.platformLine || !corner) return null;
  const { lineDir, platformLine, E, P } = p;
  const base: Vec3 = kind === 'epa' ? [-lineDir[0], -lineDir[1], -lineDir[2]] : lineDir;
  const others = set.at.filter((q, k): q is Vec3 => k !== i && !!q);
  const toward = method === 'three_points' ? Q : chord && chord[1];
  if (!toward) return null;
  const side = size(sub(toward, corner));
  const radius = Math.min(side, size(sub(platformLine[0], platformLine[1]))) * MEASURE_HINT_PARAMETERS.ARC_SHARE * (kind === 'epa' ? 1 : 1.5);
  const out: MeasureHint = [sectionLine(p)];
  if (others.length) out.push({ kind: 'dots', part: 'other-distances', role: 'other', points: others });
  out.push({ kind: 'line', part: 'platform-line', role: 'current', points: platformLine });
  if (method === 'three_points') {
    out.push({ kind: 'line', part: 'to-q', role: 'current', points: [corner, toward] });
    out.push(angleArc('arc', 'current', corner, base, unit3(sub(toward, corner)), radius, value));
  } else {
    const dir = unit3(sub(chord![1], chord![0]));
    // the chord where it was taken, and its direction from the corner, where the angle is shown
    out.push({ kind: 'line', part: 'chord', role: 'current', points: chord! });
    out.push({ kind: 'line', part: 'chord-direction', role: 'other', points: [corner, add(corner, dir, side)] });
    out.push(angleArc('arc', 'current', corner, base, dir, radius, value));
  }
  out.push({ kind: 'dots', part: 'points', role: 'current', points: [P, E, ...(Q ? [Q] : [])] });
  return out;
}

/**
 * IPA: the triangles of the band its plane was fitted to, and those left out (the bulb's, retouch and damage, the trimmed), fainter; the
 * plane over the band; where it meets the section, and that direction carried to P; the platform line; the angle at P.
 */
function ipaHint(c: IpaConstruction, p: ProfileConstruction | null, value: number): MeasureHint {
  const { P, E, lineDir, dir, line } = c;
  const start = dot(sub(line[0], P), dir);
  const radius = Math.min(size(sub(E, P)), Math.max(start, 0) || Infinity) * MEASURE_HINT_PARAMETERS.ARC_SHARE;
  const ends = [c.from, c.to].filter((x): x is Vec3 => !!x);
  return [
    ...(p ? [sectionLine(p)] : []),
    { kind: 'faces', part: 'band', tint: 'current', faces: c.fitted, through: false },
    ...(c.excluded.length ? [{ kind: 'faces', part: 'left-out', tint: 'excluded', faces: c.excluded, through: false } as HintFaces] : []),
    { kind: 'patch', part: 'band-plane', points: c.patch },
    { kind: 'line', part: 'platform-line', role: 'current', points: c.platformLine ?? [P, E] },
    { kind: 'line', part: 'band-line', role: 'current', points: line },
    { kind: 'line', part: 'band-direction', role: 'other', points: [P, add(P, dir, start)] },
    angleArc('arc', 'current', P, lineDir, dir, radius, value),
    ...(ends.length ? [{ kind: 'dots', part: 'band-ends', role: 'other', points: ends } as HintDots] : []),
    { kind: 'dots', part: 'points', role: 'other', points: [P, E] },
  ];
}

/** PSIA: the lines from P to the two platform ends, and the angle between them. */
function psiaHint(c: { P: Vec3; ends: [Vec3, Vec3] }, value: number): MeasureHint {
  const { P, ends } = c;
  const radius = Math.min(size(sub(ends[0], P)), size(sub(ends[1], P))) * MEASURE_HINT_PARAMETERS.ARC_SHARE;
  return [
    { kind: 'line', part: 'to-end', role: 'current', points: [P, ends[0]] },
    { kind: 'line', part: 'to-end', role: 'current', points: [P, ends[1]] },
    angleArc('arc', 'current', P, unit3(sub(ends[0], P)), unit3(sub(ends[1], P)), radius, value),
    { kind: 'dots', part: 'points', role: 'current', points: [P, ends[0], ends[1]] },
  ];
}

/**
 * The BSA: a square of the reference plane round P (as wide as the bulb reaches from P), the bulb's outline at the level, the lines on
 * the plane from P to the two ends and the angle between them; the ends on the surface as dots.
 */
/** Corners of the disc that stands for a plane round a point: so many round. */
const DISC_CORNERS = 64;

function bsaHint(b: BulbConstruction, value: number): MeasureHint | null {
  if (!b.ends || !b.extent) return null;
  const { plane, P0 } = b;
  // the reference plane: a disc round P, as far as it was fitted
  const disc = Array.from({ length: DISC_CORNERS }, (_, i) => {
    const a = (2 * Math.PI * i) / DISC_CORNERS;
    return add(add(P0, plane.x, b.radius * Math.cos(a)), plane.y, b.radius * Math.sin(a));
  });
  const e0 = onPlane(plane, b.ends[0]), e1 = onPlane(plane, b.ends[1]);
  const radius = Math.min(size(sub(e0, P0)), size(sub(e1, P0))) * MEASURE_HINT_PARAMETERS.ARC_SHARE;
  return [
    { kind: 'patch', part: 'reference-plane', points: disc },
    ...b.contour.map((c): HintLine => ({ kind: 'line', part: 'outline', role: 'other', points: c.points, closed: c.closed })),
    { kind: 'line', part: 'to-end', role: 'current', points: [P0, e0] },
    { kind: 'line', part: 'to-end', role: 'current', points: [P0, e1] },
    angleArc('arc', 'current', P0, unit3(sub(e0, P0)), unit3(sub(e1, P0)), radius, value),
    { kind: 'dots', part: 'ends', role: 'current', points: [b.ends[0], b.ends[1]] },
    { kind: 'dots', part: 'points', role: 'other', points: [b.P] },
  ];
}

/** A vertical interval: its strip on the plane, and where its highest and lowest samples lie on the surface. */
function viHint(b: BulbConstruction, i: number, value: number, unit: string): MeasureHint | null {
  const s = b.vi?.[i];
  if (!s?.high || !s.low) return null;
  return [
    ...(b.vi ?? []).flatMap((x, k): HintLine[] => (k === i ? [] : [{ kind: 'line', part: 'other-strip', role: 'other', points: x.corners, closed: true }])),
    { kind: 'line', part: 'strip', role: 'current', points: s.corners, closed: true, label: written('length', value, unit), labelAt: middle(s.corners[1], s.corners[2]) },
    { kind: 'line', part: 'interval', role: 'current', points: [s.low, onPlane({ ...b.plane, point: s.high }, s.low)] },
    { kind: 'dots', part: 'high-low', role: 'current', points: [s.high, s.low] },
    { kind: 'dots', part: 'points', role: 'other', points: [b.P, ...(b.apex ? [b.apex] : [])] },
  ];
}

/** The drawing of one of a flake's measures; null when it is empty, or what it was taken from is not known. */
export function flakeHint(key: FlakeMeasure, r: FlakeResult, unit: string): MeasureHint | null {
  const value = r.measures[key];
  if (value === null) return null;
  const c = r.construction;
  const m = r.measures;
  switch (key) {
    case 'tech_length':
    case 'tech_width':
    case 'tech_thickness':
      return c.tech && m.tech_length !== null && m.tech_width !== null && m.tech_thickness !== null ? techHint(key.slice(5) as Side, c.tech, { length: m.tech_length, width: m.tech_width, thickness: m.tech_thickness }, unit) : null;
    case 'morph_length':
    case 'morph_width':
    case 'morph_thickness':
      return c.morph && m.morph_length !== null && m.morph_width !== null && m.morph_thickness !== null ? morphHint(key.slice(6) as Side, c.morph, { length: m.morph_length, width: m.morph_width, thickness: m.morph_thickness }, unit) : null;
    case 'morph_tech_angle_deg': {
      const a = c.angle;
      if (!a) return null;
      return [
        { kind: 'line', part: 'technological-axis', role: 'current', points: [a.origin, add(a.origin, a.tech, a.reach)] },
        { kind: 'line', part: 'morphological-axis', role: 'current', points: [a.origin, add(a.origin, a.morph, a.reach)] },
        angleArc('arc', 'current', a.origin, a.tech, a.morph, a.reach * MEASURE_HINT_PARAMETERS.ARC_SHARE, value),
      ];
    }
    case 'platform_width_chord':
    case 'platform_width_path':
      return c.width ? chordAndPath(key.endsWith('chord') ? 'chord' : 'path', c.width.ends[0], c.width.ends[1], c.width.path, m.platform_width_chord, m.platform_width_path, unit) : null;
    case 'platform_depth_chord':
    case 'platform_depth_path':
      return c.depth ? chordAndPath(key.endsWith('chord') ? 'chord' : 'path', c.depth.S, c.depth.E, c.depth.path, m.platform_depth_chord, m.platform_depth_path, unit) : null;
    case 'platform_area':
      return c.platformFaces ? [{ kind: 'faces', part: 'platform', tint: 'current', faces: c.platformFaces, through: true }] : null;
    case 'ipa':
      return c.ipa ? ipaHint(c.ipa, c.profile, value) : null;
    case 'psia':
      return c.psia ? psiaHint(c.psia, value) : null;
    case 'bsa':
      return c.bulb ? bsaHint(c.bulb, value) : null;
    case 'vi_0_5mm':
    case 'vi_1_0mm':
    case 'vi_1_5mm':
      return c.bulb ? viHint(c.bulb, VI_MEASURES.indexOf(key), value, unit) : null;
    case 'pop_mesh_edge':
      return c.popEdges
        ? [
            { kind: 'line', part: 'edges', role: 'current', points: c.popEdges.segments, segments: true },
            { kind: 'dots', part: 'points', role: 'other', points: [c.popEdges.P] },
          ]
        : null;
  }
}

// ---------------------------------------------------------------- others

/** The surface area or the volume: all of the model. */
export const wholeModelHint = (): MeasureHint => [{ kind: 'faces', part: 'model', tint: 'current', faces: 'all', through: false }];

/** The triangles on each side of a split, as lists. */
function splitFaces(flags: Uint8Array): { on: Uint32Array; off: Uint32Array } {
  let n = 0;
  for (let t = 0; t < flags.length; t++) if (flags[t]) n++;
  const on = new Uint32Array(n), off = new Uint32Array(flags.length - n);
  let a = 0, b = 0;
  for (let t = 0; t < flags.length; t++) {
    if (flags[t]) on[a++] = t;
    else off[b++] = t;
  }
  return { on, off };
}

/**
 * The line along which an edge parts a symmetry reference's sides (none: the plane parts them). Where no curve was drawn it is faint
 * (`filled`: 1 for each such stretch from one vertex to the next; null: a curve was drawn all round).
 */
export function partingLineHint(parts: SplitParts, offset: Vec3, filled: ArrayLike<number> | null): MeasureHint {
  if (parts.kind === 'plane') return [];
  const drawn: Vec3[] = [], between: Vec3[] = [];
  parts.segments.forEach((p, i) => (filled?.[i >> 1] ? between : drawn).push(add(p, offset)));
  return [
    ...(between.length ? [{ kind: 'line', part: 'symmetry-curve-filled', role: 'current', points: between, segments: true, faint: true } as const] : []),
    ...(drawn.length ? [{ kind: 'line', part: 'symmetry-curve', role: 'current', points: drawn, segments: true } as const] : []),
  ];
}

/**
 * A symmetry reference's sides: side A in a light colour and, parted along an edge, that line (the plane, its disc and
 * where it cuts the model are drawn as a fitted plane's). `parts` are in the mesh's coordinates (relative to `offset`); `swap`: A and
 * B are exchanged.
 */
export function symmetryHint(parts: SplitParts, swap: boolean, offset: Vec3, filled: ArrayLike<number> | null = null): MeasureHint {
  const { on, off } = splitFaces(parts.upper);
  return [{ kind: 'faces', part: 'side-a', tint: 'upper', faces: swap ? off : on, through: false }, ...partingLineHint(parts, offset, filled)];
}

/** A curve measured for edge angles and its stations. */
export function stationsHint(line: { points: readonly Vec3[]; closed: boolean }, stations: ReadonlyArray<{ point: Vec3 | null }>): MeasureHint {
  return [
    { kind: 'line', part: 'curve', role: 'current', points: line.points, closed: line.closed },
    { kind: 'dots', part: 'stations', role: 'current', points: stations.flatMap((s) => (s.point ? [s.point] : [])) },
  ];
}

/** The place halfway along the longest sharp stretch, of `n` places round the edge (null: there is none). */
function middleOfLongest(stretches: EdgeSinuosity['stretches'], n: number): number | null {
  const all = [...stretches], first = all[0], last = all[all.length - 1];
  // (one across the curve's start is two in the list)
  if (all.length > 1 && first[0] === 0 && last[1] === n - 1) {
    all.pop();
    all[0] = [last[0] - n, first[1]];
  }
  if (!all.length) return null;
  const [from, to] = all.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  return (Math.floor((from + to) / 2) + n) % n;
}

/**
 * What an edge's waviness or roughness is measured between: the line with the more harmonics, with the value, and the one with fewer in
 * the second colour. Its sharp part: the edge itself, as it was measured. All round it, what counts for none of them is faint: the blunt
 * stretches, and those between open curves.
 */
export function sinuosityHint(item: SinuosityItem, edge: EdgeOnMesh, r: Pick<EdgeSinuosity, 'waviness' | 'roughness' | 'sharp'>): MeasureHint {
  const on = edge.sharp.map((x, i) => x & edge.drawn[i]), n = on.length, at = middleOfLongest(runsOf(on), n);
  const value = r[item];
  const label = value === null ? undefined : item === 'sharp' ? fmtShare(value) : written('percent', value, '');
  const drawn = (part: string, role: HintRole, points: readonly Vec3[]): HintLine[] => {
    const sharp: Vec3[] = [], blunt: Vec3[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      (on[i] && on[j] ? sharp : blunt).push(points[i], points[j]);
    }
    return [
      ...(blunt.length ? [{ kind: 'line', part: `${part}-blunt`, role, points: blunt, segments: true, faint: true } as const] : []),
      ...(sharp.length ? [{ kind: 'line', part, role, points: sharp, segments: true, ...(role === 'current' && label && at !== null ? { label, labelAt: points[at] } : {}) } as const] : []),
    ];
  };
  if (item === 'sharp') return drawn('edge', 'current', placePoints(edge.places, edge.shift));
  const w = edgeWaves(edge.places, edge.shift);
  return item === 'waviness' ? [...drawn('low', 'second', w.low), ...drawn('high', 'current', w.high)] : [...drawn('high', 'second', w.high), ...drawn('full', 'current', w.full)];
}

/**
 * The surface average at one station and distance: the two groups of triangles it took, in two tints, and the point on the
 * edge. The groups are those `surfaceAverageStation` returned.
 */
export function surfaceAverageHint(faces: { one: ArrayLike<number>; other: ArrayLike<number> }, point: Vec3): MeasureHint {
  return [
    { kind: 'faces', part: 'side-one', tint: 'upper', faces: faces.one, through: false },
    { kind: 'faces', part: 'side-other', tint: 'lower', faces: faces.other, through: false },
    { kind: 'dots', part: 'edge-point', role: 'current', points: [point] },
  ];
}

/** The angle an arc shows (for tests). */
export const arcAngle = (a: HintArc): number | null => angleDeg(a.from, a.to);
