import type { Vec3 } from '../core/types';
import { frameAxes, type FrameAxes } from '../core/frame';
import { symmetricEigen3 } from './linalg';
import type { PrincipalAxes } from './meshGeometry';
import { planeFrame } from './planes';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * Orientation by the surface normals (Artifact3-D's Normal Positioning; Grosman et al. 2022, PLoS ONE 17: e0268401), and what tells a
 * specimen's two faces and two ends apart (`frameEvidenceSteps`).
 * `CONVEXITY_CELL`: the side of a cell of the faces' coarse shapes, as a share of the specimen's size S (the cube root of its volume).
 * `OPEN_SIZE`: a mesh that is not closed has no S; this times the cube root of the product of its box's sides stands for it.
 * `CONVEXITY_TIE`: when the faces' convexity differs by less than this, which one is +Z is a tie. `CENTROID_TIE`: when the centroid lies
 * closer to the middle of the length than this share of the length, the sign of Y is a tie. The rule of `normalTensorFrameSteps` decides a
 * tie. `CONVEXITY_SMALL`, `CENTROID_SMALL`: differences below these are shown as small, to be checked. `EDGE_ON`: a triangle whose normal
 * has a smaller component than this along Z is seen edge-on and belongs to neither face (a box's sides, which rounding would give to
 * either). `COMPONENT`: a component smaller than this (of a unit vector) counts as zero for the rule of a tie.
 */
export const NORMAL_FRAME = { CONVEXITY_CELL: 0.05, OPEN_SIZE: 0.8, CONVEXITY_TIE: 1e-3, CENTROID_TIE: 1e-3, CONVEXITY_SMALL: 0.03, CENTROID_SMALL: 0.01, EDGE_ON: 1e-3, COMPONENT: 1e-6 } as const;

/** Which centroid gave Y its sign: the volume's (a closed mesh), else the surface's. */
export type FrameCentroid = 'volume' | 'surface';

/** What tells the two faces and the two ends of a specimen that lies along a frame apart. */
export interface FrameEvidence {
  /** (A₁ − A₂) ÷ (A₁ + A₂), of the areas of the coarse shapes of the faces toward +Z and −Z: above 0 the one toward +Z is the more convex. Null: the mesh has not both faces. */
  convexity: number | null;
  /** The centroid's distance below the middle of the length (along Y), as a share of the length: above 0 the narrower end is up. */
  below: number;
  centroid: FrameCentroid;
}

export interface NormalTensorFrame {
  /** Unit axes, a right-handed frame: Y the length, X the width, Z the thickness (and the direction of view). */
  x: Vec3;
  y: Vec3;
  z: Vec3;
  /** The tensor's eigenvalues along Z, X and Y (largest to smallest; area units). */
  values: [number, number, number];
  /** Along the frame as it is: both ≥ 0 unless a tie. */
  evidence: FrameEvidence;
  /** Whether the sign of Y or Z was a tie, decided by the first clearly non-zero component being positive. */
  tie: { y: boolean; z: boolean };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: Vec3, s: number): Vec3 => [s * a[0], s * a[1], s * a[2]];

/** The sign rule for a tie: the first component that is clearly not zero is positive. */
function tieSign(v: Vec3): 1 | -1 {
  for (const c of v) if (Math.abs(c) > NORMAL_FRAME.COMPONENT) return c > 0 ? 1 : -1;
  return 1;
}

/** At most this many cells along an axis (a sheet of next to no thickness would ask for any number). */
const CELLS_MAX = 512;

/**
 * What tells the two faces and the two ends of a specimen lying along these axes apart; null: it has no surface.
 *
 * The faces: each as its coarse shape, so that small roughness (cortex, a scan's noise) adds nothing. Over the XY plane lies a grid of
 * cells CONVEXITY_CELL × S; a face's height in a cell is the mean of its triangles' (by their centres, weighted by their projected area;
 * one that reaches over more than a cell is halved until its parts do not), its slopes are those from a cell to the next one along X and
 * along Y, and its area is Σ √(1 + sx² + sy²) over the cells where both faces have both slopes. The ends: where the centroid lies between them (`closed`: that of the volume at uniform density, by signed tetrahedra;
 * else the surface's).
 *
 * The grid begins at the lowest X and Y of the specimen as it lies with its centroid below the middle and the face of more area toward +Z:
 * turned over, or upside down, it keeps its numbers and only their signs change. Triangles wound inward are told by the sign of the volume
 * (an open mesh encloses none, but its triangles' about the surface's centroid still tells, where the open part adds least).
 */
export function* frameEvidenceSteps(positions: ArrayLike<number>, index: ArrayLike<number>, { x, y, z }: Pick<FrameAxes, 'x' | 'y' | 'z'>, closed: boolean): Steps<(FrameEvidence & { facing: number }) | null> {
  // sums about the first vertex (far from the origin the tetrahedra would lose their digits)
  const ox = positions[0], oy = positions[1], oz = positions[2];
  const n = Math.floor(index.length / 3);
  let area = 0, volume6 = 0, toward = 0;
  let sx = 0, sy = 0, sz = 0, vx6 = 0, vy6 = 0, vz6 = 0, mx = 0, my = 0, mz = 0;
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ax = positions[a] - ox, ay = positions[a + 1] - oy, az = positions[a + 2] - oz;
    const bx = positions[b] - ox, by = positions[b + 1] - oy, bz = positions[b + 2] - oz;
    const cx = positions[c] - ox, cy = positions[c + 1] - oy, cz = positions[c + 2] - oz;
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(len > 0)) continue;
    const px = ax + bx + cx, py = ay + by + cy, pz = az + bz + cz;
    area += len;
    sx += len * px;
    sy += len * py;
    sz += len * pz;
    mx += nx;
    my += ny;
    mz += nz;
    const v = ax * nx + ay * ny + az * nz;
    volume6 += v;
    vx6 += v * px;
    vy6 += v * py;
    vz6 += v * pz;
    const d = nx * z[0] + ny * z[1] + nz * z[2];
    if (d > NORMAL_FRAME.EDGE_ON * len) toward += len;
    else if (d < -NORMAL_FRAME.EDGE_ON * len) toward -= len;
  }
  if (!(area > 0)) return null;
  const surface: Vec3 = [sx / (3 * area), sy / (3 * area), sz / (3 * area)];
  const outward = volume6 - (surface[0] * mx + surface[1] * my + surface[2] * mz) < 0 ? -1 : 1;
  const facing = (outward * toward) / area;
  const centroid: FrameCentroid = closed && volume6 !== 0 ? 'volume' : 'surface';
  const g: Vec3 = centroid === 'volume' ? [vx6 / (4 * volume6), vy6 / (4 * volume6), vz6 / (4 * volume6)] : surface;

  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    if (i % (3 * YIELD_EVERY) === 0) yield;
    const a = positions[i] - ox, b = positions[i + 1] - oy, c = positions[i + 2] - oz;
    const u = a * x[0] + b * x[1] + c * x[2], v = a * y[0] + b * y[1] + c * y[2], w = a * z[0] + b * z[1] + c * z[2];
    if (u < x0) x0 = u;
    if (u > x1) x1 = u;
    if (v < y0) y0 = v;
    if (v > y1) y1 = v;
    if (w < z0) z0 = w;
    if (w > z1) z1 = w;
  }
  const below = y1 > y0 ? ((y0 + y1) / 2 - (g[0] * y[0] + g[1] * y[1] + g[2] * y[2])) / (y1 - y0) : 0;

  // the way it is measured: the centroid down, the face of more area toward +Z
  const up = Math.abs(below) < NORMAL_FRAME.CENTROID_TIE ? tieSign(y) : Math.sign(below);
  const front = Math.abs(facing) < NORMAL_FRAME.CONVEXITY_TIE ? tieSign(z) : Math.sign(facing);
  const side = up * front;
  const size = closed && volume6 !== 0 ? Math.cbrt(Math.abs(volume6) / 6) : NORMAL_FRAME.OPEN_SIZE * Math.cbrt((x1 - x0) * (y1 - y0) * (z1 - z0));
  const h = Math.max(NORMAL_FRAME.CONVEXITY_CELL * size, Math.max(x1 - x0, y1 - y0) / CELLS_MAX);
  let convexity: number | null = null;
  if (h > 0) {
    const xLow = side > 0 ? x0 : -x1, yLow = up > 0 ? y0 : -y1;
    const nx = Math.floor((x1 - x0) / h) + 1, ny = Math.floor((y1 - y0) / h) + 1;
    // each face's projected area in a cell, and its sum of heights
    const weight = [new Float64Array(nx * ny), new Float64Array(nx * ny)], sum = [new Float64Array(nx * ny), new Float64Array(nx * ny)];
    /** A triangle, or part of one, whose centre is at (u, v) on the grid and w high. */
    const add = (face: 0 | 1, share: number, u: number, v: number, w: number) => {
      const i = Math.floor((u - xLow) / h), j = Math.floor((v - yLow) / h);
      const cell = Math.max(0, Math.min(nx - 1, i)) * ny + Math.max(0, Math.min(ny - 1, j));
      weight[face][cell] += share;
      sum[face][cell] += share * w;
    };
    // the parts of a large triangle still to add: each one's share and its corners' (u, v, w); halved, one stays and one more waits
    const parts = new Float64Array(10 * 128);
    for (let f = 0; f < n; f++) {
      if (f % YIELD_EVERY === 0) yield;
      const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
      const ax = positions[a] - ox, ay = positions[a + 1] - oy, az = positions[a + 2] - oz;
      const bx = positions[b] - ox, by = positions[b + 1] - oy, bz = positions[b + 2] - oz;
      const cx = positions[c] - ox, cy = positions[c + 1] - oy, cz = positions[c + 2] - oz;
      const ux = (by - ay) * (cz - az) - (bz - az) * (cy - ay), uy = (bz - az) * (cx - ax) - (bx - ax) * (cz - az), uz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const d = outward * front * (ux * z[0] + uy * z[1] + uz * z[2]);
      if (!(Math.abs(d) > NORMAL_FRAME.EDGE_ON * Math.sqrt(ux * ux + uy * uy + uz * uz))) continue;
      const face = d > 0 ? 0 : 1;
      const long = Math.max((bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2, (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2, (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2);
      if (long <= h * h) {
        const px = (ax + bx + cx) / 3, py = (ay + by + cy) / 3, pz = (az + bz + cz) / 3;
        add(face, Math.abs(d), side * (px * x[0] + py * x[1] + pz * x[2]), up * (px * y[0] + py * y[1] + pz * y[2]), front * (px * z[0] + py * z[1] + pz * z[2]));
        continue;
      }
      // (the first time by a cell's side, as the others; its parts by half of it, so that none of the cells it covers is left without)
      let most = h * h, last = 0;
      parts[0] = Math.abs(d);
      for (const [k, p, q, r] of [[1, ax, ay, az], [4, bx, by, bz], [7, cx, cy, cz]]) {
        parts[k] = side * (p * x[0] + q * x[1] + r * x[2]);
        parts[k + 1] = up * (p * y[0] + q * y[1] + r * y[2]);
        parts[k + 2] = front * (p * z[0] + q * z[1] + r * z[2]);
      }
      while (last >= 0) {
        const o = 10 * last;
        const au = parts[o + 1], av = parts[o + 2], bu = parts[o + 4], bv = parts[o + 5], cu = parts[o + 7], cv = parts[o + 8];
        const ab = (bu - au) ** 2 + (bv - av) ** 2, bc = (cu - bu) ** 2 + (cv - bv) ** 2, ca = (au - cu) ** 2 + (av - cv) ** 2;
        const longest = Math.max(ab, bc, ca);
        if (longest <= most || last === 127) {
          add(face, parts[o], (au + bu + cu) / 3, (av + bv + cv) / 3, (parts[o + 3] + parts[o + 6] + parts[o + 9]) / 3);
          last--;
          continue;
        }
        most = (h * h) / 4;
        // its longest side in the middle: this part keeps the one half, the next takes the other
        const p = longest === ca ? 7 : longest === bc ? 4 : 1, q = longest === ca ? 1 : longest === bc ? 7 : 4;
        parts[o] /= 2;
        for (let k = 0; k < 10; k++) parts[o + 10 + k] = parts[o + k];
        for (let k = 0; k < 3; k++) parts[o + q + k] = parts[o + 10 + p + k] = (parts[o + p + k] + parts[o + q + k]) / 2;
        last++;
      }
    }
    const areas = [0, 0];
    for (let i = 0; i + 1 < nx; i++)
      for (let j = 0; j + 1 < ny; j++) {
        const at = i * ny + j, cells = [at, at + ny, at + 1];
        if (!cells.every((k) => weight[0][k] > 0 && weight[1][k] > 0)) continue;
        for (const face of [0, 1]) {
          const [p, q, r] = cells.map((k) => sum[face][k] / weight[face][k]);
          areas[face] += Math.sqrt(1 + ((q - p) / h) ** 2 + ((r - p) / h) ** 2);
        }
      }
    if (areas[0] > 0) convexity = (front * (areas[0] - areas[1])) / (areas[0] + areas[1]);
  }
  return { convexity, below, centroid, facing };
}

/** The evidence found along `axes`, along `now`: the same axes or some of them turned round, which changes only signs (null: others). */
export function evidenceAlong(axes: Pick<FrameAxes, 'y' | 'z'>, e: FrameEvidence, now: Pick<FrameAxes, 'y' | 'z'>): FrameEvidence | null {
  const [y, z] = (['y', 'z'] as const).map((k) => axes[k][0] * now[k][0] + axes[k][1] * now[k][1] + axes[k][2] * now[k][2]);
  // (a stored matrix is rounded to 1e-9)
  if (Math.min(Math.abs(y), Math.abs(z)) < 1 - 1e-8) return null;
  return { convexity: e.convexity === null ? null : Math.sign(z) * e.convexity, below: Math.sign(y) * e.below, centroid: e.centroid };
}

export const frameEvidence = (positions: ArrayLike<number>, index: ArrayLike<number>, axes: Pick<FrameAxes, 'x' | 'y' | 'z'>, closed: boolean): FrameEvidence | null => runSync(frameEvidenceSteps(positions, index, axes, closed));

/** The way Z goes for the more convex face to be toward it, and whether it was a tie; of a mesh with one face only, toward that. */
function frontOf(z: Vec3, e: { convexity: number | null; facing: number }): { sign: number; tie: boolean } {
  const d = e.convexity ?? e.facing;
  const tie = Math.abs(d) < NORMAL_FRAME.CONVEXITY_TIE;
  return { sign: tie ? tieSign(z) : Math.sign(d), tie };
}

/**
 * The frame of a surface from its normals. T = Σ aᵢ nᵢ nᵢᵀ over the triangles (area aᵢ, unit normal nᵢ); its eigenvector of
 * the largest eigenvalue is Z (a flat piece has its normals on its two large faces: the thickness), of the smallest Y (a long
 * piece has its sides' normals across it: the length), and X = Y × Z. (A box 10 × 6 × 2: T has 24, 40 and 120 along the
 * length, width and thickness.)
 *
 * Signs, so that the result is the same for the same surface however it lies (`frameEvidenceSteps`):
 * - Y as Artifact3-D sets it (`Ult3Pose_for_GUI.m`): the heavy end down, the narrower end (a handaxe's point) up: the centroid lies below
 *   the middle of the vertices' range along Y.
 * - Z to the more convex of the two faces (LithicAnalyst's own rule; Artifact3-D leaves it open): a flake's dorsal face toward the viewer,
 *   its flatter ventral face behind.
 * A difference under CONVEXITY_TIE or CENTROID_TIE is a tie: the axis's first component above COMPONENT is made positive.
 *
 * Degenerate triangles add nothing. `positions` and `index` as the mesh has them (a shift changes nothing). `closed`: the mesh encloses a volume.
 */
export function* normalTensorFrameSteps(positions: ArrayLike<number>, index: ArrayLike<number>, closed: boolean): Steps<NormalTensorFrame | null> {
  const t = [0, 0, 0, 0, 0, 0]; // xx, xy, xz, yy, yz, zz
  let some = false;
  const n = Math.floor(index.length / 3);
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(len > 0)) continue;
    some = true;
    // a · u uᵀ with a = |n| / 2 and u = n / |n|
    const w = 1 / (2 * len);
    t[0] += nx * nx * w;
    t[1] += nx * ny * w;
    t[2] += nx * nz * w;
    t[3] += ny * ny * w;
    t[4] += ny * nz * w;
    t[5] += nz * nz * w;
  }
  if (!some) return null;
  const eig = symmetricEigen3([t[0], t[1], t[2], t[1], t[3], t[4], t[2], t[4], t[5]]);
  const z0 = eig.vectors[0], y0 = eig.vectors[2];
  const e = yield* frameEvidenceSteps(positions, index, { x: cross(y0, z0), y: y0, z: z0 }, closed);
  if (!e) return null;
  const front = frontOf(z0, e);
  const tie = { y: Math.abs(e.below) < NORMAL_FRAME.CENTROID_TIE, z: front.tie };
  const sy = tie.y ? tieSign(y0) : Math.sign(e.below);
  const y = scale(y0, sy), z = scale(z0, front.sign);
  return { x: cross(y, z), y, z, values: [eig.values[0], eig.values[1], eig.values[2]], evidence: { convexity: e.convexity === null ? null : front.sign * e.convexity, below: sy * e.below, centroid: e.centroid }, tie };
}

export const normalTensorFrame = (positions: ArrayLike<number>, index: ArrayLike<number>, closed: boolean): NormalTensorFrame | null => runSync(normalTensorFrameSteps(positions, index, closed));

/**
 * The frame of the plane fitted to all the vertices, as a matrix (`planeFrame`: the origin at the vertices' mean, X the longest principal
 * axis, along the plane), Z to the more convex face as above, a tie included. `vertices`: the principal axes; the matrix is from the
 * coordinates their mean is in. Null: no surface.
 */
export function* vertexPlaneFrameSteps(positions: ArrayLike<number>, index: ArrayLike<number>, vertices: PrincipalAxes, closed: boolean): Steps<{ matrix: number[]; evidence: FrameEvidence } | null> {
  const z = vertices.axes[2];
  const first = frameAxes(planeFrame(vertices.mean, z, vertices.axes));
  const e = yield* frameEvidenceSteps(positions, index, first, closed);
  if (!e) return null;
  const matrix = planeFrame(vertices.mean, scale(z, frontOf(z, e).sign), vertices.axes);
  return { matrix, evidence: evidenceAlong(first, e, frameAxes(matrix))! };
}

export const vertexPlaneFrame = (positions: ArrayLike<number>, index: ArrayLike<number>, vertices: PrincipalAxes, closed: boolean): { matrix: number[]; evidence: FrameEvidence } | null => runSync(vertexPlaneFrameSteps(positions, index, vertices, closed));
