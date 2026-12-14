import type { Vec3 } from '../core/types';
import { symmetricEigen3 } from './linalg';
import { runSync, YIELD_EVERY, type Steps } from './steps';

/**
 * Orientation by the surface normals (Artifact3-D's Normal Positioning; Grosman et al. 2022, PLoS ONE 17: e0268401).
 * `SKEW_TIE`: below this |skewness| along an axis (third central moment / σ³ of the surface along it) the sign of that axis
 * is a tie, and the rule of `normalTensorFrameSteps` decides it. `COMPONENT`: a component smaller than this (of a unit
 * vector) counts as zero for that rule.
 */
export const NORMAL_FRAME = { SKEW_TIE: 1e-6, COMPONENT: 1e-6 } as const;

export interface NormalTensorFrame {
  /** Unit axes, a right-handed frame: Y the length, X the width, Z the thickness (and the direction of view). */
  x: Vec3;
  y: Vec3;
  z: Vec3;
  /** The tensor's eigenvalues along Z, X and Y (largest to smallest; area units). */
  values: [number, number, number];
  /** Skewness of the surface along the axes as returned (so ≥ 0 unless a tie). */
  skew: { y: number; z: number };
  /** Whether the sign of Y or Z was a tie (|skewness| < SKEW_TIE), decided by the first clearly non-zero component being positive. */
  tie: { y: boolean; z: boolean };
}

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];

/** The sign rule for a tie: the first component that is clearly not zero is positive. */
function firstPositive(v: Vec3): Vec3 {
  for (const c of v) if (Math.abs(c) > NORMAL_FRAME.COMPONENT) return c > 0 ? v : neg(v);
  return v;
}

/**
 * The frame of a surface from its normals. T = Σ aᵢ nᵢ nᵢᵀ over the triangles (area aᵢ, unit normal nᵢ); its eigenvector of
 * the largest eigenvalue is Z (a flat piece has its normals on its two large faces: the thickness), of the smallest Y (a long
 * piece has its sides' normals across it: the length), and X = Y × Z. (A box 10 × 6 × 2: T has 24, 40 and 120 along the
 * length, width and thickness.)
 *
 * Signs, so that the result is the same for the same surface however it lies: Y and Z each point to where the surface's
 * third central moment along them is positive (its long tail: the narrower end up, as a handaxe's point; the more convex
 * face toward the viewer, as a flake's dorsal face). The moments are exact over each triangle (a linear function f with
 * values a, b, c at its corners: ∫f² = A/6 · h₂, ∫f³ = A/10 · h₃, h the complete homogeneous symmetric polynomials), about
 * the area-weighted centroid. When |skewness| < SKEW_TIE the sign is a tie: the axis's first component above COMPONENT is
 * made positive. Degenerate triangles add nothing. `positions` and `index` as the mesh has them (a shift changes nothing).
 */
export function* normalTensorFrameSteps(positions: ArrayLike<number>, index: ArrayLike<number>): Steps<NormalTensorFrame | null> {
  const t = [0, 0, 0, 0, 0, 0]; // xx, xy, xz, yy, yz, zz
  let area = 0;
  const centroid = [0, 0, 0];
  const n = Math.floor(index.length / 3);
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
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
    for (let k = 0; k < 3; k++) centroid[k] += (s * (positions[a + k] + positions[b + k] + positions[c + k])) / 3;
  }
  if (!(area > 0)) return null;
  const m: Vec3 = [centroid[0] / area, centroid[1] / area, centroid[2] / area];
  const eig = symmetricEigen3([t[0], t[1], t[2], t[1], t[3], t[4], t[2], t[4], t[5]]);
  const z0 = eig.vectors[0];
  const y0 = eig.vectors[2];

  // the surface's second and third central moments along Y and Z
  const dirs = [y0, z0];
  const m2 = [0, 0];
  const m3 = [0, 0];
  for (let f = 0; f < n; f++) {
    if (f % YIELD_EVERY === 0) yield;
    const a = 3 * index[3 * f], b = 3 * index[3 * f + 1], c = 3 * index[3 * f + 2];
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const s = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    if (!(s > 0)) continue;
    for (let k = 0; k < 2; k++) {
      const d = dirs[k];
      const pa = (positions[a] - m[0]) * d[0] + (positions[a + 1] - m[1]) * d[1] + (positions[a + 2] - m[2]) * d[2];
      const pb = (positions[b] - m[0]) * d[0] + (positions[b + 1] - m[1]) * d[1] + (positions[b + 2] - m[2]) * d[2];
      const pc = (positions[c] - m[0]) * d[0] + (positions[c + 1] - m[1]) * d[1] + (positions[c + 2] - m[2]) * d[2];
      const h2 = pa * pa + pb * pb + pc * pc + pa * pb + pb * pc + pc * pa;
      const h3 = pa * pa * pa + pb * pb * pb + pc * pc * pc + pa * pa * (pb + pc) + pb * pb * (pa + pc) + pc * pc * (pa + pb) + pa * pb * pc;
      m2[k] += (s * h2) / 6;
      m3[k] += (s * h3) / 10;
    }
  }
  const skewOf = (k: number) => {
    const sd = Math.sqrt(Math.max(m2[k], 0) / area);
    return sd > 0 ? m3[k] / area / (sd * sd * sd) : 0;
  };
  // the sign each axis takes: toward the long tail, or by the rule for a tie
  const signOf = (v: Vec3, g: number) => (Math.abs(g) >= NORMAL_FRAME.SKEW_TIE ? Math.sign(g) : firstPositive(v) === v ? 1 : -1);
  const gy = skewOf(0), gz = skewOf(1);
  const sy = signOf(y0, gy), sz = signOf(z0, gz);
  const y: Vec3 = sy > 0 ? y0 : neg(y0);
  const z: Vec3 = sz > 0 ? z0 : neg(z0);
  return {
    x: cross(y, z),
    y,
    z,
    values: [eig.values[0], eig.values[1], eig.values[2]],
    skew: { y: sy * gy, z: sz * gz },
    tie: { y: Math.abs(gy) < NORMAL_FRAME.SKEW_TIE, z: Math.abs(gz) < NORMAL_FRAME.SKEW_TIE },
  };
}

export const normalTensorFrame = (positions: ArrayLike<number>, index: ArrayLike<number>): NormalTensorFrame | null => runSync(normalTensorFrameSteps(positions, index));
