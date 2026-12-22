import type { SamplingKind, SamplingSet, SamplingSweep } from '../core/types';

/**
 * Lengths that go by the specimen's size: d = k × S, with S the cube root of its volume (in the coordinate unit) and k a percentage the
 * user gives (`Sampling`, core/types.ts). The angles taken at a distance along the section have two sets of them, one for the edge angles
 * and a flake's exterior platform angle, one for its bulb angle; beside each a sweep: a run of values at a step, worked out only when it
 * is exported. The length the retouch indices fit the original surface lines to is another.
 */

/** The set of distances each of a flake's angles is taken at: EPA is the angle of the edge between the platform and the dorsal face, so it takes the edges'. */
export const FLAKE_ANGLE_SAMPLING = { epa: 'edge', bulb: 'bulb' } as const satisfies Record<string, SamplingKind>;

/** The most values added one by one, for either set. */
export const SAMPLING_MAX_VALUES = 4;
/** The most values of a sweep: a longer one takes none. */
export const SWEEP_MAX_VALUES = 50;
/** A distance shorter than this many mean edge lengths of the mesh is too short for it. */
export const COARSE_DISTANCE_EDGES = 3;

/** The parameters of the sampling, as stored in the manifest. */
export const SAMPLING_PARAMETERS = { SAMPLING_MAX_VALUES, SWEEP_MAX_VALUES, COARSE_DISTANCE_EDGES };

/** A specimen's size S: the cube root of its volume; null without one (a mesh that is not closed). */
export const specimenSize = (volume: number | null | undefined): number | null => (volume != null && volume > 0 ? Math.cbrt(volume) : null);

const twoDecimals = (v: number): number => Math.round(v * 100) / 100;

/** A percentage as it counts: over 0, at most 100, to two decimals (a decimal comma read as a point); null: none. */
export function parsePct(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.trim().replace(',', '.')) : NaN;
  if (!Number.isFinite(n)) return null;
  const k = twoDecimals(n);
  return k > 0 && k <= 100 ? k : null;
}

/** The distance of a percentage, in the unit of `size`; null without a size. */
export const distanceAt = (size: number | null, pct: number): number | null => (size === null ? null : (pct / 100) * size);

/** Whether the mesh is too coarse for a distance (both in one unit). */
export const tooCoarseFor = (d: number, meanEdge: number): boolean => d < COARSE_DISTANCE_EDGES * meanEdge;

/** How many values a sweep has, going by its start, end and step alone (0: its end lies before its start). */
export const sweepCount = (s: SamplingSweep): number => (s.end < s.start || !(s.step > 0) ? 0 : Math.floor((s.end - s.start) / s.step + 1e-9) + 1);

/** The values of a sweep, smallest first, each to two decimals: none while it is off, ends before it starts, or has more than `SWEEP_MAX_VALUES`. */
export function sweepValues(s: SamplingSweep): number[] {
  const n = s.on ? sweepCount(s) : 0;
  return n > SWEEP_MAX_VALUES ? [] : Array.from({ length: n }, (_, i) => twoDecimals(s.start + i * s.step));
}

/** Every distance a set asks for, as percentages: the values added and the sweep's. */
export const allPcts = (s: Readonly<SamplingSet>): number[] => [...new Set([...s.values, ...sweepValues(s.sweep)])].sort((a, b) => a - b);
