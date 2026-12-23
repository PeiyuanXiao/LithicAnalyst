import type { Vec3 } from '../core/types';
import { drawnPlaces, EDGE_RING_PARAMETERS, edgeOnMeshSteps, edgePlaces, measuredPlaces, ringPoints, type EdgeCurves, type EdgeMesh, type EdgeOnMesh, type EdgePlaces, type RingFailure, type RingPart } from './edgeRing';
import type { Steps } from './steps';

/**
 * How an edge winds: its waviness (the wide bends) and its roughness (the fine ones), after Muller, Sharon & Grosman 2025
 * (Journal of Archaeological Method and Theory 32: 35; the steps are those of their code, Zenodo 14534846, CC BY 4.0, written anew here;
 * what is not the same is told in docs/project-format.md). The edge goes all round (`edgeRing.ts`: open curves are joined by the model's
 * outline) and is taken at places evenly apart as it is seen square to its plane, the blunt ones at the mean height of the surface beside
 * them; they are smoothed, and written as a Fourier series of the way along. What the harmonics 5 to 8 add to the first four is its
 * waviness, what those up to 100 add to the first eight its roughness: the mean length of either over the places that were drawn and
 * are sharp, in % of how far the edge extends.
 */
export const SINUOSITY_PARAMETERS = {
  /** The moving average that smooths the edge takes so many places in a row. */
  SINUOSITY_SMOOTH_POINTS: 11,
  /** How many harmonics each of the three lines keeps, besides the constant term. */
  LOW_HARMONICS: 4,
  HIGH_HARMONICS: 8,
  ALL_HARMONICS: 100,
  /** The places along the edge, how they are told sharp from blunt, and how open curves and blunt places are dealt with. */
  ...EDGE_RING_PARAMETERS,
} as const;

const { SINUOSITY_POINTS: N, SINUOSITY_SMOOTH_POINTS, LOW_HARMONICS, HIGH_HARMONICS, ALL_HARMONICS } = SINUOSITY_PARAMETERS;

/** The three lines through an edge's places, by how many harmonics they keep (original coordinates), and how far the second lies from the first at each place, and the third from the second. */
export interface EdgeWaves {
  low: Vec3[];
  high: Vec3[];
  full: Vec3[];
  waviness: Float64Array;
  roughness: Float64Array;
}

/** The lines through an edge's places and the distances between them (a few ms). */
export function edgeWaves(places: EdgePlaces, shift: ArrayLike<number>): EdgeWaves {
  const { centre } = places, own = measuredPlaces(places, shift);
  // smoothed all round
  const half = (SINUOSITY_SMOOTH_POINTS - 1) / 2;
  const smooth = new Float64Array(3 * N);
  for (let i = 0; i < N; i++)
    for (let h = -half; h <= half; h++) for (let k = 0; k < 3; k++) smooth[3 * i + k] += own[3 * ((i + h + N) % N) + k] / SINUOSITY_SMOOTH_POINTS;
  // each coordinate's series: the places being evenly apart, a coefficient is a sum over them
  const cos = Float64Array.from({ length: N }, (_, i) => Math.cos((2 * Math.PI * i) / N));
  const sin = Float64Array.from({ length: N }, (_, i) => Math.sin((2 * Math.PI * i) / N));
  const low = new Float64Array(3 * N), wide = new Float64Array(3 * N), fine = new Float64Array(3 * N);
  for (let k = 0; k < 3; k++) {
    let mean = 0;
    for (let i = 0; i < N; i++) mean += smooth[3 * i + k] / N;
    for (let i = 0; i < N; i++) low[3 * i + k] = mean;
    for (let h = 1; h <= ALL_HARMONICS; h++) {
      let c = 0, s = 0;
      for (let i = 0, m = 0; i < N; i++, m = (m + h) % N) {
        c += (2 * smooth[3 * i + k] * cos[m]) / N;
        s += (2 * smooth[3 * i + k] * sin[m]) / N;
      }
      const into = h <= LOW_HARMONICS ? low : h <= HIGH_HARMONICS ? wide : fine;
      for (let i = 0, m = 0; i < N; i++, m = (m + h) % N) into[3 * i + k] += c * cos[m] + s * sin[m];
    }
  }
  const line = (...parts: Float64Array[]): Vec3[] =>
    Array.from({ length: N }, (_, i) => [0, 1, 2].map((k) => parts.reduce((x, part) => x + part[3 * i + k], centre[k])) as Vec3);
  const lengths = (part: Float64Array) => Float64Array.from({ length: N }, (_, i) => Math.hypot(part[3 * i], part[3 * i + 1], part[3 * i + 2]));
  return { low: line(low), high: line(low, wide), full: line(low, wide, fine), waviness: lengths(wide), roughness: lengths(fine) };
}

/** Why an edge has no waviness and roughness: its open curves make no ring; or no place of what was drawn is sharp. */
export type SinuosityReason = RingFailure | 'no_sharp';

/** An edge's waviness and roughness, as stored. */
export interface EdgeSinuosity {
  /** How far the edge extends: the greatest distance between two of its places, seen square to its plane (coordinate unit). */
  extent: number | null;
  /** % of the extent. */
  waviness: number | null;
  roughness: number | null;
  /** The places that count, those drawn and sharp, in % of all round the edge. */
  sharp: number | null;
  empty: SinuosityReason | null;
  /** What the lines are made of again without the mesh: the curves in the order they go round, with the outline's points between them (none: they make no ring); */
  ring: RingPart[];
  /** the unit normal of its plane (null: that of the plane fitted to the closed curve); */
  normal: Vec3 | null;
  /** the sharp stretches, drawn or not, each by its first and last place (0 … SINUOSITY_POINTS − 1; one across the ring's start is two); */
  stretches: Array<[number, number]>;
  /** and the blunt places, each stretch by its first place, with how far each of them is moved along the normal. */
  shifts: Array<[number, number[]]>;
}

/** The runs of ones, each by its first and last place. */
export function runsOf(on: ArrayLike<number>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i]) continue;
    const from = i;
    while (on[i + 1]) i++;
    out.push([from, i]);
  }
  return out;
}

/** Which places are sharp, from the stretches stored. */
export function sharpPlaces(stretches: ReadonlyArray<readonly [number, number]>): Uint8Array {
  const on = new Uint8Array(N);
  for (const [from, to] of stretches) on.fill(1, from, to + 1);
  return on;
}

const NONE: EdgeSinuosity = { extent: null, waviness: null, roughness: null, sharp: null, empty: null, ring: [], normal: null, stretches: [], shifts: [] };

/** The waviness and roughness of an edge on its mesh (or why it has none). `closed`: its curve is. */
export function edgeSinuosity(e: EdgeOnMesh | RingFailure | null, closed: boolean): EdgeSinuosity {
  if (!e || typeof e === 'string') return { ...NONE, empty: e };
  const { ring, places, drawn, sharp, shift } = e;
  const w = edgeWaves(places, shift);
  let wave = 0, rough = 0, count = 0;
  for (let i = 0; i < N; i++) {
    if (!drawn[i] || !sharp[i]) continue;
    wave += w.waviness[i];
    rough += w.roughness[i];
    count++;
  }
  const { extent } = places;
  const how: Pick<EdgeSinuosity, 'ring' | 'normal' | 'stretches' | 'shifts'> = {
    ring,
    normal: closed ? null : places.normal,
    stretches: runsOf(sharp),
    shifts: runsOf(sharp.map((x) => 1 - x)).map(([from, to]) => [from, Array.from(shift.subarray(from, to + 1))]),
  };
  if (!count) return { extent, waviness: null, roughness: null, sharp: 0, empty: 'no_sharp', ...how };
  return { extent, waviness: ((wave / count) * 100) / extent, roughness: ((rough / count) * 100) / extent, sharp: (100 * count) / N, empty: null, ...how };
}

/** The same from its curves. Without a mesh (closed curves alone) every place counts as sharp. */
export function* edgeSinuositySteps(edge: EdgeCurves, mesh: EdgeMesh | null): Steps<EdgeSinuosity> {
  if (mesh) return edgeSinuosity(yield* edgeOnMeshSteps(edge, mesh), edge.closed);
  const places = edge.closed ? edgePlaces(edge.curves[0].points) : null;
  return edgeSinuosity(places && { ring: [{ curve: 0, reversed: false, filled: [] }], places, drawn: new Uint8Array(N).fill(1), sharp: new Uint8Array(N).fill(1), shift: new Float64Array(N) }, true);
}

/** An edge again from what is stored of it, without the mesh: its places, and at each whether it was drawn, whether it is sharp and how far it was moved. Null without a ring. */
export function storedEdge(edge: EdgeCurves, r: Pick<EdgeSinuosity, 'ring' | 'normal' | 'stretches' | 'shifts'>): (EdgeOnMesh & { at: Array<{ curve: number; index: number }> }) | null {
  if (!r.ring.length) return null;
  const { points, of } = ringPoints(r.ring, edge.curves);
  const places = edgePlaces(points, r.normal);
  if (!places) return null;
  const shift = new Float64Array(N);
  for (const [from, by] of r.shifts) shift.set(by, from);
  // which point of which curve each point of the ring is
  const at: Array<{ curve: number; index: number }> = [];
  for (const { curve, reversed, filled } of r.ring) {
    const n = edge.curves[curve].points.length;
    for (let j = 0; j < n; j++) at.push({ curve, index: reversed ? n - 1 - j : j });
    for (let j = 0; j < filled.length; j++) at.push({ curve: -1, index: j });
  }
  return { ring: r.ring, places, drawn: drawnPlaces(places, of, edge.closed), sharp: sharpPlaces(r.stretches), shift, at };
}

export interface PointSinuosity {
  waviness: number;
  roughness: number;
  sharp: boolean;
}

/** What the values are means of, at each point of the edge's curves (coordinate unit; along the way in the plane between two places), and whether the edge is sharp at the place nearest it; a list for each curve, null without a ring. */
export function sinuosityAtPoints(edge: EdgeCurves, r: EdgeSinuosity): PointSinuosity[][] | null {
  const e = storedEdge(edge, r);
  if (!e) return null;
  const w = edgeWaves(e.places, e.shift);
  const out = edge.curves.map(({ points }) => new Array<PointSinuosity>(points.length));
  e.at.forEach(({ curve, index }, j) => {
    if (curve < 0) return;
    const x = e.places.at[j], i = Math.floor(x), f = x - i;
    const between = (v: Float64Array) => v[i] * (1 - f) + v[(i + 1) % N] * f;
    out[curve][index] = { waviness: between(w.waviness), roughness: between(w.roughness), sharp: e.sharp[Math.round(x) % N] === 1 };
  });
  return out;
}
