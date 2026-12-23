import type { Vec3 } from './types';

/**
 * The specimen frame as a row-major 4×4 matrix from original to specimen
 * coordinates: rows are the X (right), Y (up on the page) and Z (toward the
 * viewer of the main face) axes, and the origin is the model's centre. Only
 * the matrix is stored; nothing moves the model or the annotations.
 */
export interface FrameAxes {
  x: Vec3;
  y: Vec3;
  z: Vec3;
  /** Origin of the specimen coordinates, in original coordinates. */
  origin: Vec3;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const unit = (a: Vec3): Vec3 | null => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? scale(a, 1 / l) : null;
};

export function frameMatrix(f: FrameAxes): number[] {
  const { x, y, z, origin: o } = f;
  return [x[0], x[1], x[2], -dot(x, o), y[0], y[1], y[2], -dot(y, o), z[0], z[1], z[2], -dot(z, o), 0, 0, 0, 1];
}

export function frameAxes(m: readonly number[]): FrameAxes {
  const x: Vec3 = [m[0], m[1], m[2]];
  const y: Vec3 = [m[4], m[5], m[6]];
  const z: Vec3 = [m[8], m[9], m[10]];
  // origin = −Rᵀ t
  const t = [m[3], m[7], m[11]];
  const origin: Vec3 = [0, 1, 2].map((k) => -(x[k] * t[0] + y[k] * t[1] + z[k] * t[2])) as Vec3;
  return { x, y, z, origin };
}

/**
 * Frame looking along −`toward` (the main face is seen from `toward`) with
 * `up` as close to +Y as possible. Null when `up` is along `toward`.
 */
export function frameFromView(toward: Vec3, up: Vec3, origin: Vec3): number[] | null {
  const z = unit(toward);
  if (!z) return null;
  const y = unit(sub(up, scale(z, dot(up, z))));
  if (!y) return null;
  return frameMatrix({ x: cross(y, z), y, z, origin });
}

/** An axis of the specimen frame. */
export type FrameAxis = 'x' | 'y' | 'z';

/** The two other axes of each, in their cyclic order (x → y → z → x): turning about `k` by a turns the first toward the second. */
const OTHER_AXES: Record<FrameAxis, [FrameAxis, FrameAxis]> = { x: ['y', 'z'], y: ['z', 'x'], z: ['x', 'y'] };

/**
 * Turn the specimen about one of its own axes by `deg` degrees, counter-clockwise as seen from that axis's + end (the
 * right-hand rule): about Z it turns on the page, about X it tips toward or away from the viewer (+: its top comes
 * toward the viewer), about Y it turns left or right (+: its right side goes back). The origin stays.
 */
export function rotateFrameAbout(m: readonly number[], axis: FrameAxis, deg: number): number[] {
  const f = frameAxes(m);
  const [i, j] = OTHER_AXES[axis];
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  // what was along +i is seen at (c, s) in the plane of i and j
  const ni: Vec3 = [0, 1, 2].map((k) => c * f[i][k] - s * f[j][k]) as Vec3;
  const nj: Vec3 = [0, 1, 2].map((k) => s * f[i][k] + c * f[j][k]) as Vec3;
  return frameMatrix({ ...f, [i]: ni, [j]: nj });
}

/** Turn the specimen on the page by `deg` degrees (positive = counter-clockwise as seen from +Z). */
export const rotateFrame = (m: readonly number[], deg: number): number[] => rotateFrameAbout(m, 'z', deg);

/** The other face toward the viewer: turned 180° about the vertical (Y), so up stays up and left and right change places. */
export const flipFrame = (m: readonly number[]): number[] => rotateFrameAbout(m, 'y', 180);

/** Frame sources computed from the model or its annotations alone, so that their code says how to make the matrix again. */
export const COMPUTED_FRAME_SOURCES = ['technological_axis', 'model', 'normals', 'vertices'] as const;

const firstPart = (source: string): string => source.split('; ')[0];

/** Whether a frame of this source puts the more convex face first by a computation (`compute/normalFrame.ts`), so that what it rests on can be shown. */
export const facedByConvexity = (source: string): boolean => ['normals', 'vertices'].includes(firstPart(source));

/** Whether a frame of this source is taken for right as it is set: by hand it is; one that no one has looked at (computed, or the model file's axes) waits to be checked. */
export const checkedWhenSet = (source: string): boolean => !['normals', 'vertices', 'model'].includes(firstPart(source));

/**
 * The source of a frame turned by hand about `axis`: `; turned` is added (once) when the turn makes the source no longer say
 * how the matrix was made — any turn of a computed frame (COMPUTED_FRAME_SOURCES), and a turn about X or Y (a flip too) of
 * any frame, as it changes the front a view or a plane gave. A turn on the page (about Z) of a frame from a view or a plane
 * is part of setting it up and keeps its source.
 */
export function turnedSource(source: string, axis: FrameAxis): string {
  const parts = source.split('; ');
  if (parts.includes('turned')) return source;
  const computed = (COMPUTED_FRAME_SOURCES as readonly string[]).includes(parts[0]);
  return axis !== 'z' || computed ? `${source}; turned` : source;
}

/** The model file's own axes (x, y, z as X, Y, Z: an orientation made in other software), with the origin at `origin` (the model's centre). */
export const modelFileFrame = (origin: Vec3): number[] => frameMatrix({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], origin });

/** Keep the front view, and turn the page so that `direction` (e.g. an arrow, origin → termination) points up. */
export function frameWithVertical(m: readonly number[], direction: Vec3): number[] | null {
  const f = frameAxes(m);
  const y = unit(sub(direction, scale(f.z, dot(direction, f.z))));
  if (!y) return null;
  return frameMatrix({ ...f, x: cross(y, f.z), y });
}
