import type { Vec3 } from '../core/types';
import { cross, dot, normalize, sub } from '../core/vec';
import { fitPlane } from './meshGeometry';
import { YIELD_EVERY, type Steps } from './steps';

/**
 * An edge as a ring round the model: what its waviness and roughness are taken from, and what its symmetry parts the model along.
 * A closed curve is one as it stands. Open curves are drawn along the edge alone, not over the cortex or the blunt stretches between
 * its parts: the ring is made of them and, over the gaps, of the model's outline, as the model is seen square to the ring's own plane.
 * Along the ring lie places evenly apart; those where it is blunt are put at the mean height of the surface beside them, so that it
 * does not matter how high up a wide blunt stretch the line runs. (After what Muller, Sharon & Grosman 2025 do with the outline their
 * code finds by itself: Zenodo 14534846, CC BY 4.0, written anew here.)
 */
export const EDGE_RING_PARAMETERS = {
  /** Places along the edge. */
  SINUOSITY_POINTS: 1000,
  /** A place is sharp where the mean of |vertex normal · normal of the edge's plane| over the vertices beside it is above this. */
  SHARP_LEAN: 0.35,
  /** Beside it: nearer, seen square to the plane, than this share of its distance to the farthest place of the edge. */
  SHARP_REACH: 1 / 50,
  /** A gap between open curves is filled in with a vertex of the model's outline for each so many degrees round the vertices' mean. */
  RING_STEP_DEG: 2,
  /** Open curves that go less far round it than this, all together, are too short to say where the edge's plane lies. */
  RING_MIN_TURN_DEG: 90,
  /** A blunt place goes to the mean height of the vertices outside the edge's outline shrunk to this share about its middle… */
  BLUNT_RIM: 0.9,
  /** …and nearer, seen square to the plane, than this share of its distance to the farthest place of the edge. */
  BLUNT_REACH: 1 / 10,
} as const;

const { SINUOSITY_POINTS: N, SHARP_LEAN, SHARP_REACH, RING_STEP_DEG, RING_MIN_TURN_DEG, BLUNT_RIM, BLUNT_REACH } = EDGE_RING_PARAMETERS;

/** The ring's plane is that of the whole ring: found from the curves, then again from the ring they make, so many times. */
const ROUNDS = 2;
/** Two curves with an end in the same point do not overlap, whatever the last digit of the angles says (degrees). */
const MEET_DEG = 0.01;

const TAU = 2 * Math.PI;
const RAD = Math.PI / 180;
/** An angle's difference the short way round, −π to π. */
export const wrap = (a: number): number => a - TAU * Math.round(a / TAU);
/** An angle from 0 to 2π. */
const positive = (a: number): number => a - TAU * Math.floor(a / TAU);

// ---------------------------------------------------------------- the model's outline

/** The mean of the vertices. */
export function* vertexMeanSteps(pos: ArrayLike<number>): Steps<Vec3> {
  const count = Math.floor(pos.length / 3);
  const ref: Vec3 = [pos[0], pos[1], pos[2]];
  const sum = [0, 0, 0];
  for (let v = 0; v < count; v++) {
    if (v % YIELD_EVERY === 0) yield;
    for (let k = 0; k < 3; k++) sum[k] += pos[3 * v + k] - ref[k];
  }
  return [0, 1, 2].map((k) => sum[k] / count + ref[k]) as Vec3;
}

/** A stretch of the way round a centre: `turn` radians on from the angle `from`, counted up (`dir` 1) or down (−1). */
export interface OutlineGap {
  from: number;
  turn: number;
  dir: number;
}

/** A vertex of the outline: which of its gap's steps it lies in, and how far from the centre. */
export interface OutlineVertex {
  k: number;
  v: number;
  r: number;
}

/**
 * The model's outline over some gaps, as it is seen along the normal of `e1` and `e2`: in each step of about `step` radians the vertex
 * farthest from the centre `o` (none where no vertex lies). The steps are centred every so far from the gap's start, its two ends
 * left out: a gap of less than a step and a half has none.
 */
export function* outlineSteps(pos: ArrayLike<number>, o: Vec3, e1: Vec3, e2: Vec3, gaps: readonly OutlineGap[], step: number): Steps<OutlineVertex[][]> {
  const all = gaps.map(({ from, turn, dir }) => {
    const bins = Math.max(0, Math.round(turn / step));
    return { from, dir, bins, width: bins > 0 ? turn / bins : 0, best: new Int32Array(bins).fill(-1), far: new Float64Array(bins) };
  });
  const open = all.filter((g) => g.bins > 1);
  const count = open.length ? Math.floor(pos.length / 3) : 0;
  for (let v = 0; v < count; v++) {
    if (v % YIELD_EVERY === 0) yield;
    const dx = pos[3 * v] - o[0], dy = pos[3 * v + 1] - o[1], dz = pos[3 * v + 2] - o[2];
    const x = dx * e1[0] + dy * e1[1] + dz * e1[2], y = dx * e2[0] + dy * e2[1] + dz * e2[2];
    const a = Math.atan2(y, x), r = x * x + y * y;
    for (const g of open) {
      const k = Math.round(positive(g.dir * (a - g.from)) / g.width);
      if (k < 1 || k >= g.bins) continue;
      if (g.best[k] < 0 || r > g.far[k]) {
        g.best[k] = v;
        g.far[k] = r;
      }
    }
  }
  return all.map((g) => Array.from(g.best, (v, k) => ({ k, v, r: Math.sqrt(g.far[k]) })).filter((p) => p.v >= 0));
}

// ---------------------------------------------------------------- the ring

/** The curves that make up an edge: one closed one, or open ones (`core/edgeRings.ts`). */
export interface EdgeCurves {
  curves: ReadonlyArray<{ readonly points: readonly Vec3[] }>;
  closed: boolean;
}

/** The mesh the edge lies on: its vertices (relative to `offset`) and their unit normals. */
export interface EdgeMesh {
  positions: ArrayLike<number>;
  normals: ArrayLike<number>;
  offset: Vec3;
}

/** A curve in its ring. */
export interface RingPart {
  /** Which of the edge's curves. */
  curve: number;
  /** The ring takes it from its last point to its first. */
  reversed: boolean;
  /** The outline's points between its end and the start of the ring's next curve (original coordinates). */
  filled: Vec3[];
}

/** Why open curves make no ring: together they go less than RING_MIN_TURN_DEG round the model; or one goes over a stretch another (or it itself) has been over. */
export type RingFailure = 'too_short' | 'overlap';

/** Two axes across a unit normal. */
const axesAcross = (n: Vec3): [Vec3, Vec3] => {
  const a = normalize(cross(n, Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return [a, cross(n, a)];
};

/** Open curves in the order they go round the vertices' mean, seen along `n`, and the outline between them. */
function* ringOnceSteps(curves: EdgeCurves['curves'], mesh: Pick<EdgeMesh, 'positions' | 'offset'>, mean: Vec3, n: Vec3): Steps<RingPart[] | RingFailure> {
  const { positions: pos, offset } = mesh;
  const [e1, e2] = axesAcross(n);
  const centre: Vec3 = [mean[0] + offset[0], mean[1] + offset[1], mean[2] + offset[2]];
  const angle = (p: Vec3) => {
    const d = sub(p, centre);
    return Math.atan2(dot(d, e2), dot(d, e1));
  };
  // each turned to go the same way round, from the angle it starts at
  const parts = curves.map(({ points }, curve) => {
    let turn = 0;
    for (let i = 1; i < points.length; i++) turn += wrap(angle(points[i]) - angle(points[i - 1]));
    const reversed = turn < 0;
    return { curve, reversed, start: positive(angle(points[reversed ? points.length - 1 : 0])), turn: Math.abs(turn) };
  });
  parts.sort((p, q) => p.start - q.start);
  const drawn = parts.reduce((s, p) => s + p.turn, 0);
  if (drawn < RING_MIN_TURN_DEG * RAD) return 'too_short';
  const gaps = parts.map((p, i) => {
    const turn = positive(parts[(i + 1) % parts.length].start - (p.start + p.turn));
    return { from: p.start + p.turn, turn: TAU - turn < MEET_DEG * RAD ? 0 : turn, dir: 1 };
  });
  // (curves and gaps come to once round; to twice or more where curves overlap)
  if (gaps.reduce((s, g) => s + g.turn, drawn) > TAU + RAD) return 'overlap';
  const outline = yield* outlineSteps(pos, mean, e1, e2, gaps, RING_STEP_DEG * RAD);
  return parts.map(({ curve, reversed }, i) => ({
    curve,
    reversed,
    filled: outline[i].map(({ v }): Vec3 => [pos[3 * v] + offset[0], pos[3 * v + 1] + offset[1], pos[3 * v + 2] + offset[2]]),
  }));
}

/** The ring of some open curves and the normal of its plane. Neither which curve comes first nor which way each runs makes a difference. */
function* ringSteps(curves: EdgeCurves['curves'], mesh: Pick<EdgeMesh, 'positions' | 'offset'>): Steps<{ ring: RingPart[]; normal: Vec3 } | RingFailure> {
  const first = fitPlane(curves.flatMap((c) => c.points));
  if (!first) return 'too_short';
  let normal = normalize(first.normal), ring: RingPart[] = [];
  const mean = yield* vertexMeanSteps(mesh.positions);
  for (let i = 0; i < ROUNDS; i++) {
    const found = yield* ringOnceSteps(curves, mesh, mean, normal);
    if (!Array.isArray(found)) return found;
    ring = found;
    const along = evenlyAlong(ringPoints(ring, curves).points, normal);
    const fit = along && fitPlane(along.own);
    if (!fit) return 'too_short';
    normal = normalize(fit.normal);
  }
  return { ring, normal };
}

/** A ring's points in order, and which of its parts each is of (−1: filled in). */
export function ringPoints(ring: readonly RingPart[], curves: EdgeCurves['curves']): { points: Vec3[]; of: Int32Array } {
  const points: Vec3[] = [], of: number[] = [];
  ring.forEach((part, i) => {
    const own = curves[part.curve].points;
    for (let j = 0; j < own.length; j++) {
      points.push(own[part.reversed ? own.length - 1 - j : j]);
      of.push(i);
    }
    for (const p of part.filled) {
      points.push(p);
      of.push(-1);
    }
  });
  return { points, of: Int32Array.from(of) };
}

// ---------------------------------------------------------------- the places along it

/** The places at even steps along a ring, as it is seen along `normal`. */
interface Along {
  /** The mean of the ring's points; the places are kept from it. */
  centre: Vec3;
  axes: [Vec3, Vec3];
  /** xyz of each. */
  own: Float64Array;
  /** The point of the ring each comes after (or lies at). */
  after: Int32Array;
  /** Where each of the ring's points lies among the places (0 ≤ x < N). */
  at: Float64Array;
}

function evenlyAlong(points: readonly Vec3[], normal: Vec3): Along | null {
  const fit = fitPlane(points as Vec3[]);
  if (!fit) return null;
  const centre = fit.centroid, axes = axesAcross(normal), [a, b] = axes;
  const count = points.length;
  // how far along each point lies as the ring is seen square to its plane: up and down does not count
  const along = new Float64Array(count + 1);
  for (let j = 0; j < count; j++) {
    const d = sub(points[(j + 1) % count], points[j]);
    along[j + 1] = along[j] + Math.hypot(dot(d, a), dot(d, b));
  }
  const total = along[count];
  if (!(total > 0)) return null;
  const own = new Float64Array(3 * N), after = new Int32Array(N);
  for (let i = 0, j = 0; i < N; i++) {
    const s = (i * total) / N;
    while (j < count - 1 && along[j + 1] <= s) j++;
    const p = points[j], q = points[(j + 1) % count], f = (s - along[j]) / (along[j + 1] - along[j]);
    for (let k = 0; k < 3; k++) own[3 * i + k] = p[k] - centre[k] + f * (q[k] - p[k]);
    after[i] = j;
  }
  return { centre, axes, own, after, at: Float64Array.from({ length: count }, (_, j) => ((along[j] / total) * N) % N) };
}

/** The N places along a ring (k: the place k / N of the way round, as seen square to its plane). */
export interface EdgePlaces extends Along {
  /** The unit normal of its plane. */
  normal: Vec3;
  /** The places seen square to the plane (two numbers each, from the centre), and how far from each the farthest one lies there. */
  flat: Float64Array;
  far: Float64Array;
  /** The greatest distance between two places, seen the same way. */
  extent: number;
}

/** The places along a ring; its plane is that fitted to its points, unless given. Null for one without a length. */
export function edgePlaces(points: readonly Vec3[], given: Vec3 | null = null): EdgePlaces | null {
  const fit = given ?? fitPlane(points as Vec3[])?.normal;
  if (!fit) return null;
  const normal = given ?? normalize(fit);
  const along = evenlyAlong(points, normal);
  if (!along) return null;
  const { own, axes: [a, b] } = along;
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
  return { ...along, normal, flat, far, extent: far.reduce((x, d) => Math.max(x, d), 0) };
}

/** The places as they are measured, from their centre: the blunt ones moved along the plane's normal (`shift`). */
export function measuredPlaces({ own, normal }: EdgePlaces, shift: ArrayLike<number>): Float64Array {
  const out = own.slice();
  for (let i = 0; i < N; i++) if (shift[i]) for (let k = 0; k < 3; k++) out[3 * i + k] += shift[i] * normal[k];
  return out;
}

/** The same in original coordinates. */
export function placePoints(places: EdgePlaces, shift: ArrayLike<number>): Vec3[] {
  const at = measuredPlaces(places, shift), c = places.centre;
  return Array.from({ length: N }, (_, i): Vec3 => [c[0] + at[3 * i], c[1] + at[3 * i + 1], c[2] + at[3 * i + 2]]);
}

/** The plane of a ring: through the mean of its places, with their normal. */
export function ringPlane({ own, centre, normal }: EdgePlaces): { point: Vec3; normal: Vec3 } {
  const point: Vec3 = [...centre];
  for (let i = 0; i < 3 * N; i++) point[i % 3] += own[i] / N;
  return { point, normal: [...normal] };
}

/** Which places lie on a curve (1), between two of its points; the others lie in a gap (`of`: the ring's points' parts). All of them on a closed curve. */
export function drawnPlaces(places: Pick<EdgePlaces, 'after'>, of: Int32Array, closed: boolean): Uint8Array {
  return Uint8Array.from(places.after, (j) => (closed || (j + 1 < of.length && of[j] >= 0 && of[j] === of[j + 1]) ? 1 : 0));
}

/** Some of the places by the squares of a grid, `reach` wide, each in the nine it may reach a vertex in. */
function gridOf(w: EdgePlaces, places: readonly number[], reach: number): { cell: (x: number, y: number) => number; start: Int32Array; items: Int32Array } {
  const { flat } = w;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of places) {
    x0 = Math.min(x0, flat[2 * i]);
    x1 = Math.max(x1, flat[2 * i]);
    y0 = Math.min(y0, flat[2 * i + 1]);
    y1 = Math.max(y1, flat[2 * i + 1]);
  }
  // (more than one square of room, so that rounding cannot put a place on the border)
  x0 -= 1.5 * reach;
  y0 -= 1.5 * reach;
  const nx = Math.floor((x1 - x0) / reach) + 2, ny = Math.floor((y1 - y0) / reach) + 2;
  const cell = (x: number, y: number) => {
    const cx = Math.floor((x - x0) / reach), cy = Math.floor((y - y0) / reach);
    return cx < 0 || cy < 0 || cx >= nx || cy >= ny ? -1 : cy * nx + cx;
  };
  const inCell: number[][] = Array.from({ length: nx * ny }, () => []);
  for (const i of places) {
    const c = cell(flat[2 * i], flat[2 * i + 1]);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) inCell[c + dy * nx + dx].push(i);
  }
  const start = new Int32Array(nx * ny + 1);
  inCell.forEach((l, c) => (start[c + 1] = start[c] + l.length));
  return { cell, start, items: Int32Array.from(inCell.flat()) };
}

/** Where a vertex lies as the edge is seen square to its plane: x and y from the centre, and its height over the plane. */
function vertexFrom(w: EdgePlaces, mesh: Pick<EdgeMesh, 'positions' | 'offset'>): (v: number, out: Float64Array) => void {
  const { positions: pos, offset } = mesh;
  const { axes: [a, b], normal: n } = w, shift = sub(offset, w.centre);
  return (v, out) => {
    const x = pos[3 * v] + shift[0], y = pos[3 * v + 1] + shift[1], z = pos[3 * v + 2] + shift[2];
    out[0] = x * a[0] + y * a[1] + z * a[2];
    out[1] = x * b[0] + y * b[1] + z * b[2];
    out[2] = x * n[0] + y * n[1] + z * n[2];
  };
}

/**
 * Where the edge is sharp (1) or blunt (0), at each place: by the vertices beside it as the edge is seen square to its plane, those of
 * both faces alike. Along a sharp edge the two faces lie more or less in the plane there, and their normals along its own; round a
 * blunt one the surface stands up, and they do not. Where no vertex is that near, the nearest one says.
 */
export function* sharpPlacesSteps(w: EdgePlaces, mesh: EdgeMesh): Steps<Uint8Array> {
  const { normals: nor } = mesh;
  const { flat, far, normal: n } = w;
  const count = Math.floor(mesh.positions.length / 3);
  const { cell, start, items } = gridOf(w, Array.from({ length: N }, (_, i) => i), SHARP_REACH * w.extent);
  const reach2 = Float64Array.from(far, (d) => (SHARP_REACH * d) ** 2);
  const sum = new Float64Array(N), found = new Uint32Array(N);
  const lean = (v: number) => Math.abs(nor[3 * v] * n[0] + nor[3 * v + 1] * n[1] + nor[3 * v + 2] * n[2]);
  const from = vertexFrom(w, mesh), p = new Float64Array(3);
  for (let v = 0; v < count; v++) {
    if (v % YIELD_EVERY === 0) yield;
    from(v, p);
    const c = cell(p[0], p[1]);
    if (c < 0 || start[c] === start[c + 1]) continue;
    const l = lean(v);
    for (let j = start[c]; j < start[c + 1]; j++) {
      const i = items[j], dx = p[0] - flat[2 * i], dy = p[1] - flat[2 * i + 1];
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
      from(v, p);
      alone.forEach((i, k) => {
        const d = (p[0] - flat[2 * i]) ** 2 + (p[1] - flat[2 * i + 1]) ** 2;
        if (d >= least[k]) return;
        least[k] = d;
        sum[i] = lean(v);
        found[i] = 1;
      });
    }
  }
  return Uint8Array.from(sum, (s, i) => (s / found[i] > SHARP_LEAN ? 1 : 0));
}

/** Whether a point lies inside the places' outline shrunk to `share` about its middle, as it is seen square to the plane (even-odd). */
function insideOutline(w: EdgePlaces, share: number): (x: number, y: number) => boolean {
  const { flat } = w;
  let cx = 0, cy = 0;
  for (let i = 0; i < N; i++) {
    cx += flat[2 * i] / N;
    cy += flat[2 * i + 1] / N;
  }
  const xs = Float64Array.from({ length: N + 1 }, (_, i) => (flat[2 * (i % N)] - cx) * share + cx);
  const ys = Float64Array.from({ length: N + 1 }, (_, i) => (flat[2 * (i % N) + 1] - cy) * share + cy);
  // its sides by strips of y, so that a point is held against the few that pass its height
  const strips = 256, low = ys.reduce((m, y) => Math.min(m, y), Infinity), high = ys.reduce((m, y) => Math.max(m, y), -Infinity);
  const strip = (y: number) => Math.min(strips - 1, Math.floor(((y - low) / (high - low)) * strips));
  const sides: number[][] = Array.from({ length: strips }, () => []);
  for (let i = 0; i < N; i++) {
    if (ys[i] === ys[i + 1]) continue;
    for (let s = strip(Math.min(ys[i], ys[i + 1])); s <= strip(Math.max(ys[i], ys[i + 1])); s++) sides[s].push(i);
  }
  return (x, y) => {
    if (!(y >= low && y <= high)) return false;
    let inside = false;
    for (const i of sides[strip(y)]) {
      const ax = xs[i], ay = ys[i], bx = xs[i + 1], by = ys[i + 1];
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
    }
    return inside;
  };
}

/**
 * How far each blunt place is moved along the plane's normal (0 for the sharp ones, and for a blunt one without a vertex near it): to
 * the mean height of the vertices beside it, seen square to the plane, that lie on the rim (outside the outline shrunk to BLUNT_RIM).
 */
export function* bluntShiftSteps(w: EdgePlaces, sharp: Uint8Array, mesh: Pick<EdgeMesh, 'positions' | 'offset'>): Steps<Float64Array> {
  const { own, flat, far, normal: n } = w;
  const shift = new Float64Array(N);
  const blunt = Array.from({ length: N }, (_, i) => i).filter((i) => !sharp[i]);
  if (!blunt.length) return shift;
  const { cell, start, items } = gridOf(w, blunt, BLUNT_REACH * w.extent);
  const reach2 = Float64Array.from(far, (d) => (BLUNT_REACH * d) ** 2);
  const inside = insideOutline(w, BLUNT_RIM);
  const sum = new Float64Array(N), found = new Uint32Array(N);
  const from = vertexFrom(w, mesh), p = new Float64Array(3);
  const count = Math.floor(mesh.positions.length / 3);
  for (let v = 0, done = 0; v < count; v++) {
    if (++done >= YIELD_EVERY) {
      done = 0;
      yield;
    }
    from(v, p);
    const c = cell(p[0], p[1]);
    if (c < 0 || start[c] === start[c + 1]) continue;
    done += start[c + 1] - start[c];
    // (whether it is on the rim is asked once, of a vertex near a blunt place)
    let onRim: boolean | null = null;
    for (let j = start[c]; j < start[c + 1]; j++) {
      const i = items[j], dx = p[0] - flat[2 * i], dy = p[1] - flat[2 * i + 1];
      if (dx * dx + dy * dy >= reach2[i]) continue;
      onRim ??= !inside(p[0], p[1]);
      if (!onRim) break;
      sum[i] += p[2];
      found[i]++;
    }
  }
  for (const i of blunt) if (found[i]) shift[i] = sum[i] / found[i] - (own[3 * i] * n[0] + own[3 * i + 1] * n[1] + own[3 * i + 2] * n[2]);
  return shift;
}

// ---------------------------------------------------------------- all of it

/** An edge on its mesh. */
export interface EdgeOnMesh {
  ring: RingPart[];
  places: EdgePlaces;
  /** At each place: on a curve (1) or in a gap; sharp (1) or blunt; how far a blunt one is moved along the plane's normal. */
  drawn: Uint8Array;
  sharp: Uint8Array;
  shift: Float64Array;
}

/** The ring of an edge, the places along it, where it is sharp, and how high its blunt places go; why there is none; null for a closed curve without a length. */
export function* edgeOnMeshSteps({ curves, closed }: EdgeCurves, mesh: EdgeMesh): Steps<EdgeOnMesh | RingFailure | null> {
  let ring: RingPart[] = [{ curve: 0, reversed: false, filled: [] }], normal: Vec3 | null = null;
  if (!closed) {
    const found = yield* ringSteps(curves, mesh);
    if (typeof found === 'string') return found;
    ({ ring, normal } = found);
  }
  const { points, of } = ringPoints(ring, curves);
  const places = edgePlaces(points, normal);
  if (!places) return null;
  yield;
  const sharp = yield* sharpPlacesSteps(places, mesh);
  return { ring, places, drawn: drawnPlaces(places, of, closed), sharp, shift: yield* bluntShiftSteps(places, sharp, mesh) };
}

/** The ring all round, by its curves: each one's points as the ring goes along it, and the places over the gap after it (the blunt ones at the height they are measured at). */
export function ringStretches({ curves }: EdgeCurves, { ring, places, drawn, shift }: Omit<EdgeOnMesh, 'sharp'>): Array<{ points: Vec3[]; gap: Vec3[] }> {
  const at = placePoints(places, shift);
  let first = 0, i = 0;
  return ring.map(({ curve, reversed, filled }) => {
    const points = [...curves[curve].points], gap: Vec3[] = [];
    if (reversed) points.reverse();
    first += points.length + filled.length;
    for (; i < N && places.after[i] < first; i++) if (!drawn[i]) gap.push(at[i]);
    return { points, gap };
  });
}
