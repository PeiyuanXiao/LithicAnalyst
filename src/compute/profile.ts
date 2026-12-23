import { frameAxes, type FrameAxes } from '../core/frame';
import type { ProjectState, Vec3 } from '../core/types';
import { axisExtents } from './extents';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/** The heights the profile is taken at: every this many % of the length, from the first above the lower end to the last below the upper. */
export const PROFILE_PARAMETERS = { STEP_PCT: 1 } as const;

/** How far the model reaches at one height: coordinates along the frame's axes, from its origin; null where nothing of it is at that height. */
export interface ProfileRow {
  /** The height, in % of the length from the lower end (the lowest Y) to the upper. */
  position_pct: number;
  y: number;
  left: number | null;
  right: number | null;
  back: number | null;
  front: number | null;
}

/** A model's size along a frame: its ranges along Y (length), X (width) and Z (thickness). Turned the other way round the frame, it is another. */
export interface FrameSize {
  length: number;
  width: number;
  thickness: number;
}

/** The model's size along a frame (`matrix`: row-major, 4 × 4, from original coordinates), over its vertices (`offset` is added to the positions). */
export function frameSize(positions: ArrayLike<number>, matrix: readonly number[], offset: Vec3 = [0, 0, 0]): FrameSize {
  const { lo, hi } = axisExtents(positions, offset, frameAxes(matrix));
  return { length: hi.y - lo.y, width: hi.x - lo.x, thickness: hi.z - lo.z };
}

/** The frame a specimen's profile goes by: a flake's technological frame, any other's specimen frame; null: it has none. */
export function profileFrame(state: Pick<ProjectState, 'specimen' | 'flake'>): { frame: 'technological' | 'specimen'; matrix: readonly number[] } | null {
  const flake = state.specimen.type === 'flake';
  const matrix = flake ? state.flake.axis?.matrix : state.specimen.frame?.matrix;
  return matrix ? { frame: flake ? 'technological' : 'specimen', matrix } : null;
}

/**
 * The model's width and thickness along its length: at every PROFILE_PARAMETERS.STEP_PCT % of its range along the frame's Y the plane across Y
 * cuts it, and the row holds the lowest and highest X and Z of all that is cut there, in however many pieces. In one pass over the
 * triangles: each gives to every height it reaches across the places where its sides cross it (vertices at the height count as above it, as in
 * `sectionByPlane`). `frame`: its origin in the coordinates of the positions.
 */
export function* profileSteps(positions: ArrayLike<number>, index: ArrayLike<number>, frame: FrameAxes): Steps<ProfileRow[]> {
  const [ox, oy, oz] = frame.origin;
  const [xx, xy, xz] = frame.x, [yx, yy, yz] = frame.y, [zx, zy, zz] = frame.z;
  // every vertex's height
  const count = Math.floor(positions.length / 3);
  const height = new Float64Array(count);
  let lo = Infinity, hi = -Infinity;
  for (let v = 0; v < count; v++) {
    if (v % YIELD_EVERY === 0) yield;
    const h = (height[v] = (positions[3 * v] - ox) * yx + (positions[3 * v + 1] - oy) * yy + (positions[3 * v + 2] - oz) * yz);
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const n = Math.round(100 / PROFILE_PARAMETERS.STEP_PCT) - 1;
  const step = (hi - lo) / (n + 1);
  if (!(step > 0)) return [];
  const at = Float64Array.from({ length: n }, (_, k) => lo + (k + 1) * step);
  const left = new Float64Array(n).fill(Infinity), right = new Float64Array(n).fill(-Infinity);
  const back = new Float64Array(n).fill(Infinity), front = new Float64Array(n).fill(-Infinity);
  /** Where the side from vertex a to b crosses height k. */
  const cross = (k: number, a: number, b: number) => {
    const da = height[a] - at[k], db = height[b] - at[k];
    if (da >= 0 === db >= 0) return;
    const s = da / (da - db);
    const px = positions[3 * a] + s * (positions[3 * b] - positions[3 * a]) - ox, py = positions[3 * a + 1] + s * (positions[3 * b + 1] - positions[3 * a + 1]) - oy, pz = positions[3 * a + 2] + s * (positions[3 * b + 2] - positions[3 * a + 2]) - oz;
    const x = px * xx + py * xy + pz * xz, z = px * zx + py * zy + pz * zz;
    if (x < left[k]) left[k] = x;
    if (x > right[k]) right[k] = x;
    if (z < back[k]) back[k] = z;
    if (z > front[k]) front[k] = z;
  };
  const triangles = Math.floor(index.length / 3);
  for (let t = 0; t < triangles; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const a = index[3 * t], b = index[3 * t + 1], c = index[3 * t + 2];
    const ha = height[a], hb = height[b], hc = height[c];
    const low = ha < hb ? (ha < hc ? ha : hc) : hb < hc ? hb : hc, high = ha > hb ? (ha > hc ? ha : hc) : hb > hc ? hb : hc;
    // the heights above its lowest corner, up to its highest
    let k = Math.max(0, Math.floor((low - lo) / step) - 1);
    while (k < n && at[k] <= low) k++;
    for (; k < n && at[k] <= high; k++) {
      cross(k, a, b);
      cross(k, b, c);
      cross(k, c, a);
    }
  }
  return Array.from({ length: n }, (_, k): ProfileRow => {
    const cut = right[k] >= left[k];
    return { position_pct: (k + 1) * PROFILE_PARAMETERS.STEP_PCT, y: at[k], left: cut ? left[k] : null, right: cut ? right[k] : null, back: cut ? back[k] : null, front: cut ? front[k] : null };
  });
}

export const profile = (positions: ArrayLike<number>, index: ArrayLike<number>, frame: FrameAxes): ProfileRow[] => runSync(profileSteps(positions, index, frame));

/** The frames of a project its model is measured along for an export (row-major, from original coordinates; null: it has none). */
export interface FramesAsked {
  size: readonly number[] | null;
  profile: readonly number[] | null;
}

/** The model's size along the specimen frame, and its profile. */
export interface AlongFrames {
  size: FrameSize | null;
  profile: ProfileRow[] | null;
}

export const framesAsked = (state: Pick<ProjectState, 'specimen' | 'flake'>): FramesAsked => ({ size: state.specimen.frame?.matrix ?? null, profile: profileFrame(state)?.matrix ?? null });

/** What an export writes of a model along a project's frames (`offset` is added to the positions). */
export function* alongFramesSteps(positions: ArrayLike<number>, index: ArrayLike<number>, offset: Vec3, asked: FramesAsked): Steps<AlongFrames> {
  const size = asked.size ? frameSize(positions, asked.size, offset) : null;
  if (!asked.profile) return { size, profile: null };
  const axes = frameAxes(asked.profile);
  const origin: Vec3 = [axes.origin[0] - offset[0], axes.origin[1] - offset[1], axes.origin[2] - offset[2]];
  return { size, profile: yield* profileSteps(positions, index, { ...axes, origin }) };
}
