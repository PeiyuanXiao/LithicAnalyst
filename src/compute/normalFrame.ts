import type { Vec3 } from '../core/types';
import { symmetricEigen3 } from './linalg';
import type { PrincipalAxes } from './meshGeometry';
import { planeFrame } from './planes';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * Orientation by the surface normals (Artifact3-D's Normal Positioning; Grosman et al. 2022, PLoS ONE 17: e0268401).
 * `AREA_TIE`: when the areas facing +Z and −Z differ by less than this share of the whole area, the sign of Z is a tie.
 * `CENTROID_TIE`: when the centroid lies closer to the middle of the length than this share of the length, the sign of Y is
 * a tie. The rule of `normalTensorFrameSteps` decides a tie. `EDGE_ON`: a triangle whose normal has a smaller component than
 * this along Z is seen edge-on and faces neither way (a box's sides, which rounding would give to either). `COMPONENT`: a
 * component smaller than this (of a unit vector) counts as zero for the rule of a tie.
 */
export const NORMAL_FRAME = { AREA_TIE: 1e-3, CENTROID_TIE: 1e-3, EDGE_ON: 1e-3, COMPONENT: 1e-6 } as const;

/** Which centroid gave Y its sign: the volume's (a closed mesh), else the surface's. */
export type FrameCentroid = 'volume' | 'surface';

export interface NormalTensorFrame {
  /** Unit axes, a right-handed frame: Y the length, X the width, Z the thickness (and the direction of view). */
  x: Vec3;
  y: Vec3;
  z: Vec3;
  /** The tensor's eigenvalues along Z, X and Y (largest to smallest; area units). */
  values: [number, number, number];
  centroid: FrameCentroid;
  /** The centroid's distance below the middle of the length, as a share of the length (so ≥ 0 unless a tie). */
  below: number;
  /** The area facing +Z less the area facing −Z, as a share of the whole (so ≥ 0 unless a tie). */
  facing: number;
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

/** The area facing `z` less the area facing the other way, as a share of the whole `area`. An open mesh encloses no volume, but its sign still tells which way its triangles are wound (taken about the surface's `centroid`, where the open part adds least). */
function* facingSteps(positions: ArrayLike<number>, index: ArrayLike<number>, z: Vec3, area: number, centroid: Vec3): Steps<number> {
  let facing = 0;
  let about = 0;
  const n = Math.floor(index.length / 3);
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    const d = nx * z[0] + ny * z[1] + nz * z[2];
    if (Math.abs(d) > NORMAL_FRAME.EDGE_ON * len) facing += (d > 0 ? len : -len) / 2;
    about += (positions[a] - centroid[0]) * nx + (positions[a + 1] - centroid[1]) * ny + (positions[a + 2] - centroid[2]) * nz;
  }
  return facing / (about < 0 ? -area : area);
}

/**
 * The frame of a surface from its normals. T = Σ aᵢ nᵢ nᵢᵀ over the triangles (area aᵢ, unit normal nᵢ); its eigenvector of
 * the largest eigenvalue is Z (a flat piece has its normals on its two large faces: the thickness), of the smallest Y (a long
 * piece has its sides' normals across it: the length), and X = Y × Z. (A box 10 × 6 × 2: T has 24, 40 and 120 along the
 * length, width and thickness.)
 *
 * Signs, so that the result is the same for the same surface however it lies:
 * - Y as Artifact3-D sets it (`Ult3Pose_for_GUI.m`): the heavy end down, the narrower end (a handaxe's point) up. The
 *   centroid of the volume (uniform density; signed tetrahedra, as the exported volume) lies below the middle of the
 *   vertices' range along Y. `closed` false: the mesh encloses no volume, and the surface's area-weighted centroid is used.
 * - Z to the side with more area, by the sign of each triangle's normal along it (LithicAnalyst's own rule; Artifact3-D
 *   leaves it open). Both sides of a closed mesh have the same projected area, so the one with more area is the more curved:
 *   a flake's dorsal face toward the viewer, its flatter ventral face behind.
 * A difference under AREA_TIE or CENTROID_TIE is a tie: the axis's first component above COMPONENT is made positive.
 *
 * Degenerate triangles add nothing. `positions` and `index` as the mesh has them (a shift changes nothing); triangles wound
 * inward are told by the sign of the enclosed volume.
 */
export function* normalTensorFrameSteps(positions: ArrayLike<number>, index: ArrayLike<number>, closed: boolean): Steps<NormalTensorFrame | null> {
  const t = [0, 0, 0, 0, 0, 0]; // xx, xy, xz, yy, yz, zz
  let area = 0;
  const surface: Vec3 = [0, 0, 0];
  // the volume is taken about the first vertex (far from the origin the tetrahedra would lose their digits)
  const ox = positions[0], oy = positions[1], oz = positions[2];
  let volume = 0;
  const inside: Vec3 = [0, 0, 0];
  const n = Math.floor(index.length / 3);
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ax = positions[a] - ox, ay = positions[a + 1] - oy, az = positions[a + 2] - oz;
    const bx = positions[b] - ox, by = positions[b + 1] - oy, bz = positions[b + 2] - oz;
    const cx = positions[c] - ox, cy = positions[c + 1] - oy, cz = positions[c + 2] - oz;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    // a · u uᵀ with a = |n| / 2 and u = n / |n|
    const w = 1 / (2 * len);
    t[0] += nx * nx * w;
    t[1] += nx * ny * w;
    t[2] += nx * nz * w;
    t[3] += ny * ny * w;
    t[4] += ny * nz * w;
    t[5] += nz * nz * w;
    const s = len / 2;
    area += s;
    const sx = ax + bx + cx, sy = ay + by + cy, sz = az + bz + cz;
    surface[0] += (s * sx) / 3;
    surface[1] += (s * sy) / 3;
    surface[2] += (s * sz) / 3;
    // the tetrahedron to the first vertex: a · n / 6, its centroid (a + b + c) / 4
    const v = (ax * nx + ay * ny + az * nz) / 6;
    volume += v;
    inside[0] += (v * sx) / 4;
    inside[1] += (v * sy) / 4;
    inside[2] += (v * sz) / 4;
  }
  if (!(area > 0)) return null;
  const centroid: FrameCentroid = closed && volume !== 0 ? 'volume' : 'surface';
  const m = centroid === 'volume' ? scale(inside, 1 / volume) : scale(surface, 1 / area);
  const eig = symmetricEigen3([t[0], t[1], t[2], t[1], t[3], t[4], t[2], t[4], t[5]]);
  const z0 = eig.vectors[0];
  const y0 = eig.vectors[2];

  // the middle of the vertices' range along Y, and how far below it the centroid lies
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    if (i % YIELD_EVERY === 0) yield;
    const d = (positions[i] - ox) * y0[0] + (positions[i + 1] - oy) * y0[1] + (positions[i + 2] - oz) * y0[2];
    if (d < lo) lo = d;
    if (d > hi) hi = d;
  }
  const below = hi > lo ? ((lo + hi) / 2 - (m[0] * y0[0] + m[1] * y0[1] + m[2] * y0[2])) / (hi - lo) : 0;

  const [gx, gy, gz] = scale(surface, 1 / area);
  const facing = yield* facingSteps(positions, index, z0, area, [ox + gx, oy + gy, oz + gz]);

  const tie = { y: Math.abs(below) < NORMAL_FRAME.CENTROID_TIE, z: Math.abs(facing) < NORMAL_FRAME.AREA_TIE };
  const sy = tie.y ? tieSign(y0) : Math.sign(below);
  const sz = tie.z ? tieSign(z0) : Math.sign(facing);
  const y = scale(y0, sy);
  const z = scale(z0, sz);
  return { x: cross(y, z), y, z, values: [eig.values[0], eig.values[1], eig.values[2]], centroid, below: sy * below, facing: sz * facing, tie };
}

export const normalTensorFrame = (positions: ArrayLike<number>, index: ArrayLike<number>, closed: boolean): NormalTensorFrame | null => runSync(normalTensorFrameSteps(positions, index, closed));

/**
 * The frame of the plane fitted to all the vertices, as a matrix (`planeFrame`: the origin at the vertices' mean, X the longest principal
 * axis, along the plane), Z to the side with more area as above, a tie included. `vertices`: the principal axes; the matrix is from the
 * coordinates their mean is in. Null: no surface.
 */
export function* vertexPlaneFrameSteps(positions: ArrayLike<number>, index: ArrayLike<number>, vertices: PrincipalAxes): Steps<number[] | null> {
  let area = 0;
  const centroid: Vec3 = [0, 0, 0];
  const n = Math.floor(index.length / 3);
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    area += s;
    for (let k = 0; k < 3; k++) centroid[k] += (s * (positions[a + k] + positions[b + k] + positions[c + k])) / 3;
  }
  if (!(area > 0)) return null;
  const z = vertices.axes[2];
  const facing = yield* facingSteps(positions, index, z, area, scale(centroid, 1 / area));
  return planeFrame(vertices.mean, scale(z, Math.abs(facing) < NORMAL_FRAME.AREA_TIE ? tieSign(z) : Math.sign(facing)), vertices.axes);
}

export const vertexPlaneFrame = (positions: ArrayLike<number>, index: ArrayLike<number>, vertices: PrincipalAxes): number[] | null => runSync(vertexPlaneFrameSteps(positions, index, vertices));
