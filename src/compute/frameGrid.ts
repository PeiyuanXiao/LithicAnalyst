import type { FrameAxes } from '../core/frame';
import type { Vec3 } from '../core/types';
import { sectionByPlane, type PlaneCandidates, type SectionLine } from './meshSection';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * Points for geometric morphometrics on a core or a generic specimen that follow from its frame alone: a grid on each of its two faces and a
 * ring round its outline, seen from the front (along −Z, Y up). No annotation is needed, and no point is a semilandmark that slides.
 */

/** The parts of the grid, in the order of the export; a point's name is its part and its number (`front_3_5`: row 3 from below, column 5 from the left; `outline_left_3`). */
export const FRAME_GRID_SETS = ['front', 'back', 'outline_left', 'outline_right', 'outline_top', 'outline_bottom'] as const;
export type FrameGridSet = (typeof FRAME_GRID_SETS)[number];

export interface FrameGridPoint {
  set: FrameGridSet;
  /** From below, 1 to R (null: a point of the top or the bottom). */
  row: number | null;
  /** From the left, 1 to C (null: a point of the left or the right). */
  col: number | null;
  /** In the coordinates of the positions; null: the model has nothing there (a hole). */
  point: Vec3 | null;
}

/** The least and the most rows, and columns, of the grid. */
export const FRAME_GRID_PARAMETERS = { MIN: 4, MAX: 50 } as const;

/** How many points a grid of R rows and C columns gives: R × C on each face, the ends of the rows and those of the outermost rows' columns. */
export const frameGridTotal = (rows: number, cols: number): number => 2 * rows * cols + 2 * rows + 2 * cols;

/** For planes across a direction, at the heights `at` (ascending): the triangles each one may cut, in one pass over the mesh. */
function* trianglesAcross(positions: ArrayLike<number>, index: ArrayLike<number>, dir: Vec3, at: readonly number[]): Steps<number[][]> {
  const out: number[][] = at.map(() => []);
  const [dx, dy, dz] = dir;
  const h = (v: number) => positions[3 * v] * dx + positions[3 * v + 1] * dy + positions[3 * v + 2] * dz;
  const order = at.map((_, k) => k).sort((p, q) => at[p] - at[q]);
  const sorted = Float64Array.from(order, (k) => at[k]);
  // (a height worked out twice may differ in its last digit)
  const slack = 1e-9 * Math.max(1, ...at.map(Math.abs));
  const triangles = Math.floor(index.length / 3);
  for (let t = 0; t < triangles; t++) {
    if (t % YIELD_EVERY === 0) yield;
    const a = h(index[3 * t]), b = h(index[3 * t + 1]), c = h(index[3 * t + 2]);
    const low = Math.min(a, b, c) - slack, high = Math.max(a, b, c) + slack;
    // the first plane at or above its lowest corner
    let lo = 0, hi = sorted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (sorted[mid] < low) lo = mid + 1;
      else hi = mid;
    }
    for (; lo < sorted.length && sorted[lo] <= high; lo++) out[order[lo]].push(t);
  }
  return out;
}

/**
 * The grid's points on a model lying along a frame (its axes, and their origin in the coordinates of the positions).
 *
 * Rows: at i / (R + 1) of the model's range along Y, i = 1 … R. The plane across Y at a row cuts the model; the cut's points of lowest and highest X
 * are the row's two ends (`outline_left_i`, `outline_right_i`), and the columns stand at j / (C + 1) of the way between them. At a column, the point of the cut furthest
 * forward (highest Z) is the front's and the one furthest back the back's. Top and bottom: at the columns of the uppermost and the lowest row, the highest and the lowest
 * point (Y) of the cut across X; not the model's single highest point, which on a straight edge jumps between its corners.
 *
 * A line through a closed model comes out as often as it goes in. Where it meets the surface an odd number of times one of the faces has a hole: the
 * furthest point forward is the front's only when its triangle faces that way, and so with the back.
 */
export function* frameGridSteps(positions: ArrayLike<number>, index: ArrayLike<number>, axes: FrameAxes, rows: number, cols: number): Steps<FrameGridPoint[]> {
  const { x, y, z, origin } = axes;
  const dot = (p: Vec3, a: Vec3) => p[0] * a[0] + p[1] * a[1] + p[2] * a[2];
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    if (i % (3 * YIELD_EVERY) === 0) yield;
    const h = positions[i] * y[0] + positions[i + 1] * y[1] + positions[i + 2] * y[2];
    if (h < lo) lo = h;
    if (h > hi) hi = h;
  }
  const heights = Array.from({ length: rows }, (_, i) => lo + ((i + 1) / (rows + 1)) * (hi - lo));
  /** The cut across `dir` at `at`. */
  const cut = (dir: Vec3, at: number, triangles: readonly number[]): SectionLine[] => {
    const shift = at - dot(origin, dir);
    const through: Vec3 = [origin[0] + shift * dir[0], origin[1] + shift * dir[1], origin[2] + shift * dir[2]];
    const only: PlaneCandidates = (_point, _normal, visit) => triangles.forEach(visit);
    return sectionByPlane(positions, index, through, dir, only);
  };
  /** The point of a cut furthest along `dir` (`sign` −1: against it). */
  const furthest = (lines: readonly SectionLine[], dir: Vec3, sign: 1 | -1): Vec3 | null => {
    let best = -Infinity, at: Vec3 | null = null;
    for (const l of lines) for (const p of l.points) {
      const d = sign * dot(p, dir);
      if (d > best) {
        best = d;
        at = p;
      }
    }
    return at;
  };
  let outward = 0;
  /** Whether a triangle faces +Z (its winding told by the volume, once it is asked). */
  const facesFront = (t: number): boolean => {
    if (!outward) {
      let v = 0;
      for (let f = 0; f + 2 < index.length; f += 3) {
        const a = 3 * index[f], b = 3 * index[f + 1], c = 3 * index[f + 2];
        const [px, py, pz, qx, qy, qz, rx, ry, rz] = [positions[a] - origin[0], positions[a + 1] - origin[1], positions[a + 2] - origin[2], positions[b] - origin[0], positions[b + 1] - origin[1], positions[b + 2] - origin[2], positions[c] - origin[0], positions[c + 1] - origin[1], positions[c + 2] - origin[2]];
        v += px * (qy * rz - qz * ry) + py * (qz * rx - qx * rz) + pz * (qx * ry - qy * rx);
      }
      outward = v < 0 ? -1 : 1;
    }
    const at = (k: number): Vec3 => [positions[3 * index[3 * t + k]], positions[3 * index[3 * t + k] + 1], positions[3 * index[3 * t + k] + 2]];
    const [a, b, c] = [at(0), at(1), at(2)];
    const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    return outward * ((u[1] * v[2] - u[2] * v[1]) * z[0] + (u[2] * v[0] - u[0] * v[2]) * z[1] + (u[0] * v[1] - u[1] * v[0]) * z[2]) > 0;
  };

  const nothing = (): Array<Vec3 | null> => new Array<Vec3 | null>(cols).fill(null);
  const front: Array<Array<Vec3 | null>> = [], back: Array<Array<Vec3 | null>> = [];
  const left: Array<Vec3 | null> = [], right: Array<Vec3 | null> = [];
  /** Each row's columns, along X (none: nothing is cut there). */
  const columns: Array<number[] | null> = [];
  const across = yield* trianglesAcross(positions, index, y, heights);
  for (let i = 0; i < rows; i++) {
    yield;
    const lines = cut(y, heights[i], across[i]);
    const l = furthest(lines, x, -1), r = furthest(lines, x, 1);
    left.push(l);
    right.push(r);
    if (!l || !r) {
      columns.push(null);
      front.push(nothing());
      back.push(nothing());
      continue;
    }
    const xl = dot(l, x), xr = dot(r, x);
    const at = Array.from({ length: cols }, (_, j) => xl + ((j + 1) / (cols + 1)) * (xr - xl));
    columns.push(at);
    // at each column: how often its line meets the cut, and the meetings furthest forward and back
    const met = at.map(() => ({ n: 0, front: null as Vec3 | null, frontZ: -Infinity, frontFace: -1, back: null as Vec3 | null, backZ: Infinity, backFace: -1 }));
    for (const line of lines) {
      const n = line.points.length;
      for (let k = 0; k < n - (line.closed ? 0 : 1); k++) {
        const p = line.points[k], q = line.points[(k + 1) % n];
        const a = dot(p, x), b = dot(q, x);
        if (a === b) continue;
        const from = Math.min(a, b), to = Math.max(a, b);
        // (a side takes in its lower end and leaves out its upper, so a corner is met once)
        for (let j = Math.max(0, Math.floor(((from - xl) / (xr - xl)) * (cols + 1)) - 1); j < cols && at[j] < to; j++) {
          if (at[j] < from) continue;
          const s = (at[j] - a) / (b - a);
          const e: Vec3 = [p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1]), p[2] + s * (q[2] - p[2])];
          const h = dot(e, z), m = met[j];
          m.n++;
          if (h > m.frontZ) Object.assign(m, { front: e, frontZ: h, frontFace: line.faces[k] });
          if (h < m.backZ) Object.assign(m, { back: e, backZ: h, backFace: line.faces[k] });
        }
      }
    }
    const holed = (m: (typeof met)[number]) => m.n % 2 === 1;
    front.push(met.map((m) => (holed(m) && !facesFront(m.frontFace) ? null : m.front)));
    back.push(met.map((m) => (holed(m) && facesFront(m.backFace) ? null : m.back)));
  }
  // the two ends: across X, at the columns of the uppermost and the lowest row
  const ends = [columns[rows - 1], columns[0]];
  const sides = yield* trianglesAcross(positions, index, x, ends.flatMap((c) => c ?? []));
  const end = [nothing(), nothing()];
  let k = 0;
  for (const e of [0, 1])
    for (const [j, at] of (ends[e] ?? []).entries()) {
      yield;
      end[e][j] = furthest(cut(x, at, sides[k++]), y, e === 0 ? 1 : -1);
    }
  const out: FrameGridPoint[] = [];
  for (const [set, face] of [['front', front], ['back', back]] as const) face.forEach((row, i) => row.forEach((point, j) => out.push({ set, row: i + 1, col: j + 1, point })));
  for (const [set, side] of [['outline_left', left], ['outline_right', right]] as const) side.forEach((point, i) => out.push({ set, row: i + 1, col: null, point }));
  for (const [set, side] of [['outline_top', end[0]], ['outline_bottom', end[1]]] as const) side.forEach((point, j) => out.push({ set, row: null, col: j + 1, point }));
  return out;
}

export const frameGrid = (positions: ArrayLike<number>, index: ArrayLike<number>, axes: FrameAxes, rows: number, cols: number): FrameGridPoint[] => runSync(frameGridSteps(positions, index, axes, rows, cols));
