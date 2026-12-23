import type { Vec3 } from '../core/types';
import { cross, dot, normalize, sub } from '../core/vec';
import { fitPlane } from './meshGeometry';
import { YIELD_EVERY, type Steps } from './steps';

/**
 * How a closed edge winds: its waviness (the wide bends) and its roughness (the fine ones), after Muller, Sharon & Grosman 2025
 * (Journal of Archaeological Method and Theory 32: 35; the steps are those of their code, Zenodo 14534846, CC BY 4.0, written anew here;
 * what is not the same is told in docs/project-format.md). The edge is taken at places evenly apart as it is seen square to the plane
 * fitted to it, smoothed, and written as a Fourier series of the way along it. What the harmonics 5 to 8 add to the first four is its
 * waviness, what those up to 100 add to the first eight its roughness: the mean length of either over the places where the edge is
 * sharp, in % of how far the edge extends.
 */
export const SINUOSITY_PARAMETERS = {
  /** Places along the edge. */
  SINUOSITY_POINTS: 1000,
  /** The moving average that smooths it takes so many places in a row. */
  SINUOSITY_SMOOTH_POINTS: 11,
  /** How many harmonics each of the three lines keeps, besides the constant term. */
  LOW_HARMONICS: 4,
  HIGH_HARMONICS: 8,
  ALL_HARMONICS: 100,
  /** A place is sharp where the mean of |vertex normal · normal of the edge's plane| over the vertices beside it is above this. */
  SHARP_LEAN: 0.35,
  /** Beside it: nearer, seen square to the plane, than this share of its distance to the farthest place of the edge. */
  SHARP_REACH: 1 / 50,
} as const;

const { SINUOSITY_POINTS: N, SINUOSITY_SMOOTH_POINTS, LOW_HARMONICS, HIGH_HARMONICS, ALL_HARMONICS, SHARP_LEAN, SHARP_REACH } = SINUOSITY_PARAMETERS;

/** What a closed curve gives by itself, at the N places along it (k: the place k / N of the way round, as seen square to its plane). */
export interface EdgeWaves {
  /** The plane fitted to the curve's points: their mean, its unit normal and two axes across it. */
  centre: Vec3;
  normal: Vec3;
  axes: [Vec3, Vec3];
  /** The places on the curve itself, and the three lines through them, by how many harmonics they keep; original coordinates. */
  places: Vec3[];
  low: Vec3[];
  high: Vec3[];
  full: Vec3[];
  /** How far the second line lies from the first, and the third from the second. */
  waviness: Float64Array;
  roughness: Float64Array;
  /** The places seen square to the plane (two numbers each, from its centre), and how far from each the farthest one lies there. */
  flat: Float64Array;
  far: Float64Array;
  /** The greatest distance between two places, seen the same way. */
  extent: number;
  /** Where each of the curve's own points lies among the places (0 ≤ x < N). */
  at: Float64Array;
}

/** The places, the lines and the distances between them of a closed curve (a few ms); null for one without a length. */
export function edgeWaves(points: readonly Vec3[]): EdgeWaves | null {
  const fit = fitPlane(points as Vec3[]);
  if (!fit) return null;
  const centre = fit.centroid, normal = normalize(fit.normal);
  const a = normalize(cross(normal, Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), b = cross(normal, a);
  const count = points.length;
  // how far along each point lies as the curve is seen square to its plane: up and down does not count
  const along = new Float64Array(count + 1);
  for (let j = 0; j < count; j++) {
    const d = sub(points[(j + 1) % count], points[j]);
    along[j + 1] = along[j] + Math.hypot(dot(d, a), dot(d, b));
  }
  const total = along[count];
  if (!(total > 0)) return null;
  // N places at even steps of that, from the plane's centre
  const own = new Float64Array(3 * N);
  for (let i = 0, j = 0; i < N; i++) {
    const s = (i * total) / N;
    while (j < count - 1 && along[j + 1] <= s) j++;
    const p = points[j], q = points[(j + 1) % count], f = (s - along[j]) / (along[j + 1] - along[j]);
    for (let k = 0; k < 3; k++) own[3 * i + k] = p[k] - centre[k] + f * (q[k] - p[k]);
  }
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
  const flat = new Float64Array(2 * N), far = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    const p: Vec3 = [own[3 * i], own[3 * i + 1], own[3 * i + 2]];
    flat[2 * i] = dot(p, a);
    flat[2 * i + 1] = dot(p, b);
  }
  for (let i = 0; i < N; i++) {
    const x = flat[2 * i], y = flat[2 * i + 1];
    for (let j = 0; j < i; j++) {
      const dx = x - flat[2 * j], dy = y - flat[2 * j + 1], d = dx * dx + dy * dy;
      if (d > far[i]) far[i] = d;
      if (d > far[j]) far[j] = d;
    }
  }
  for (let i = 0; i < N; i++) far[i] = Math.sqrt(far[i]);
  return {
    centre,
    normal,
    axes: [a, b],
    places: line(own),
    low: line(low),
    high: line(low, wide),
    full: line(low, wide, fine),
    waviness: lengths(wide),
    roughness: lengths(fine),
    flat,
    far,
    extent: far.reduce((x, d) => Math.max(x, d), 0),
    at: Float64Array.from({ length: count }, (_, j) => ((along[j] / total) * N) % N),
  };
}

/** The mesh the edge lies on: its vertices (relative to `offset`) and their unit normals. */
export interface SinuosityMesh {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  offset: Vec3;
}

/**
 * Where the edge is sharp (1) or blunt (0), at each place: by the vertices beside it as the edge is seen square to its plane, those of
 * both faces alike. Along a sharp edge the two faces lie more or less in the plane there, and their normals along its own; round a
 * blunt one the surface stands up, and they do not. Where no vertex is that near, the nearest one says.
 */
export function* sharpPlacesSteps(w: EdgeWaves, mesh: SinuosityMesh): Steps<Uint8Array> {
  const { positions: pos, normals: nor, offset } = mesh;
  const { flat, far, normal: n, axes: [a, b] } = w;
  const count = Math.floor(pos.length / 3);
  const shift = sub(offset, w.centre);
  // the places by squares as wide as the widest reach: each stands in the nine it may reach a vertex in
  const cell = SHARP_REACH * w.extent;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < N; i++) {
    x0 = Math.min(x0, flat[2 * i]);
    x1 = Math.max(x1, flat[2 * i]);
    y0 = Math.min(y0, flat[2 * i + 1]);
    y1 = Math.max(y1, flat[2 * i + 1]);
  }
  // (more than one square of room, so that rounding cannot put a place on the border)
  x0 -= 1.5 * cell;
  y0 -= 1.5 * cell;
  const nx = Math.floor((x1 - x0) / cell) + 2, ny = Math.floor((y1 - y0) / cell) + 2;
  const inCell: number[][] = Array.from({ length: nx * ny }, () => []);
  for (let i = 0; i < N; i++) {
    const cx = Math.floor((flat[2 * i] - x0) / cell), cy = Math.floor((flat[2 * i + 1] - y0) / cell);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) inCell[(cy + dy) * nx + cx + dx].push(i);
  }
  const start = new Int32Array(nx * ny + 1);
  inCell.forEach((l, c) => (start[c + 1] = start[c] + l.length));
  const items = Int32Array.from(inCell.flat());
  const reach2 = Float64Array.from(far, (d) => (SHARP_REACH * d) ** 2);
  const sum = new Float64Array(N), found = new Uint32Array(N);
  const lean = (v: number) => Math.abs(nor[3 * v] * n[0] + nor[3 * v + 1] * n[1] + nor[3 * v + 2] * n[2]);
  for (let v = 0; v < count; v++) {
    if (v % YIELD_EVERY === 0) yield;
    const px = pos[3 * v] + shift[0], py = pos[3 * v + 1] + shift[1], pz = pos[3 * v + 2] + shift[2];
    const x = px * a[0] + py * a[1] + pz * a[2], y = px * b[0] + py * b[1] + pz * b[2];
    const cx = Math.floor((x - x0) / cell), cy = Math.floor((y - y0) / cell);
    if (cx < 0 || cy < 0 || cx >= nx || cy >= ny) continue;
    const c = cy * nx + cx;
    if (start[c] === start[c + 1]) continue;
    const l = lean(v);
    for (let j = start[c]; j < start[c + 1]; j++) {
      const i = items[j], dx = x - flat[2 * i], dy = y - flat[2 * i + 1];
      if (dx * dx + dy * dy < reach2[i]) {
        sum[i] += l;
        found[i]++;
      }
    }
  }
  // those without a vertex beside them (a mesh too coarse for that)
  const alone: number[] = [];
  for (let i = 0; i < N; i++) if (!found[i]) alone.push(i);
  if (alone.length) {
    const least = new Float64Array(alone.length).fill(Infinity);
    for (let v = 0, done = 0; v < count; v++) {
      if ((done += alone.length) >= YIELD_EVERY) {
        done = 0;
        yield;
      }
      const px = pos[3 * v] + shift[0], py = pos[3 * v + 1] + shift[1], pz = pos[3 * v + 2] + shift[2];
      const x = px * a[0] + py * a[1] + pz * a[2], y = px * b[0] + py * b[1] + pz * b[2];
      alone.forEach((i, k) => {
        const d = (x - flat[2 * i]) ** 2 + (y - flat[2 * i + 1]) ** 2;
        if (d >= least[k]) return;
        least[k] = d;
        sum[i] = lean(v);
        found[i] = 1;
      });
    }
  }
  return Uint8Array.from(sum, (s, i) => (s / found[i] > SHARP_LEAN ? 1 : 0));
}

/** Why a curve has no waviness and roughness: it is open; or no place along it is sharp. */
export type SinuosityReason = 'not_closed' | 'no_sharp';

/** A curve's waviness and roughness, as stored. */
export interface EdgeSinuosity {
  /** How far the edge extends: the greatest distance between two of its places, seen square to its plane (coordinate unit). */
  extent: number | null;
  /** % of the extent. */
  waviness: number | null;
  roughness: number | null;
  /** The sharp places, in % of all. */
  sharp: number | null;
  empty: SinuosityReason | null;
  /** The sharp stretches, each by its first and last place (0 … SINUOSITY_POINTS − 1); one across the curve's start is two. */
  stretches: Array<[number, number]>;
}

/** The runs of ones. */
function stretchesOf(on: Uint8Array): Array<[number, number]> {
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

/** The waviness and roughness of a curve. Without a mesh every place counts as sharp. */
export function* edgeSinuositySteps(curve: { points: readonly Vec3[]; closed: boolean }, mesh: SinuosityMesh | null): Steps<EdgeSinuosity> {
  const none: EdgeSinuosity = { extent: null, waviness: null, roughness: null, sharp: null, empty: null, stretches: [] };
  if (!curve.closed) return { ...none, empty: 'not_closed' };
  const w = edgeWaves(curve.points);
  yield;
  if (!w) return none;
  const on = mesh ? yield* sharpPlacesSteps(w, mesh) : new Uint8Array(N).fill(1);
  let wave = 0, rough = 0, count = 0;
  for (let i = 0; i < N; i++) {
    if (!on[i]) continue;
    wave += w.waviness[i];
    rough += w.roughness[i];
    count++;
  }
  if (!count) return { ...none, extent: w.extent, sharp: 0, empty: 'no_sharp' };
  return { extent: w.extent, waviness: ((wave / count) * 100) / w.extent, roughness: ((rough / count) * 100) / w.extent, sharp: (100 * count) / N, empty: null, stretches: stretchesOf(on) };
}

/** What the values are means of, at each of the curve's own points (coordinate unit; along the way in the plane between two places), and whether the edge is sharp at the place nearest it; null for a curve without a length. */
export function sinuosityAtPoints(points: readonly Vec3[], stretches: EdgeSinuosity['stretches']): Array<{ waviness: number; roughness: number; sharp: boolean }> | null {
  const w = edgeWaves(points);
  if (!w) return null;
  const on = sharpPlaces(stretches);
  return Array.from(w.at, (x) => {
    const i = Math.floor(x), f = x - i;
    const between = (v: Float64Array) => v[i] * (1 - f) + v[(i + 1) % N] * f;
    return { waviness: between(w.waviness), roughness: between(w.roughness), sharp: on[Math.round(x) % N] === 1 };
  });
}
