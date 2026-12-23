import type { FrameAxes, FrameAxis } from '../core/frame';
import type { Vec3 } from '../core/types';

/** The smallest and the largest coordinate of the model along each axis of a frame: `dot(p, axis)` in original coordinates (not from the frame's origin). */
export interface AxisExtents {
  lo: Record<FrameAxis, number>;
  hi: Record<FrameAxis, number>;
}

/** The last extents of each mesh's vertices (by its positions, which never change), with the axes and the offset they were taken along. */
const extentCache = new WeakMap<object, AxisExtents & { key: string }>();

/**
 * The model's extent along each axis of a frame, over its vertices (`offset` is added to the positions). The same axes again (the figure,
 * its preview, the size shown, where a section lies) are not measured again.
 */
export function axisExtents(positions: ArrayLike<number>, offset: Vec3, axes: Pick<FrameAxes, FrameAxis>): AxisExtents {
  const key = [axes.x, axes.y, axes.z, offset].join();
  const hit = extentCache.get(positions);
  if (hit?.key === key) return { lo: { ...hit.lo }, hi: { ...hit.hi } };
  // (plain numbers: a million vertices are gone through each time the specimen is turned)
  const [ox, oy, oz] = offset;
  const [xx, xy, xz] = axes.x, [yx, yy, yz] = axes.y, [zx, zy, zz] = axes.z;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const a = positions[i] + ox, b = positions[i + 1] + oy, c = positions[i + 2] + oz;
    const x = a * xx + b * xy + c * xz, y = a * yx + b * yy + c * yz, z = a * zx + b * zy + c * zz;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const lo = { x: x0, y: y0, z: z0 };
  const hi = { x: x1, y: y1, z: z1 };
  extentCache.set(positions, { key, lo: { ...lo }, hi: { ...hi } });
  return { lo, hi };
}

/** The model's extent along one direction (unit): the smallest and the largest `dot(p, dir)` of its vertices, in original coordinates. */
export function extentAlong(positions: ArrayLike<number>, offset: Vec3, dir: Vec3): [number, number] {
  const [ox, oy, oz] = offset;
  const [dx, dy, dz] = dir;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const v = (positions[i] + ox) * dx + (positions[i + 1] + oy) * dy + (positions[i + 2] + oz) * dz;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}
