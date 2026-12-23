import { box, type Mesh } from './meshes';
import type { Vec3 } from '../src/core/types';

/**
 * A 2 × 2 × 2 cube about the origin whose faces are grids of `n` × `n` squares, two triangles each, and closed curves along the lines of
 * the grid: places are given in squares, 0 … n along each axis. One square is 1 / (6 n²) of the surface.
 */
export function gridCube(n: number, mesh: Mesh = box([2, 2, 2], n)) {
  const place = (p: ArrayLike<number>) => [0, 1, 2].map((k) => Math.round(((p[k] + 1) * n) / 2)).join();
  const at = (v: number): Vec3 => [mesh.positions[3 * v], mesh.positions[3 * v + 1], mesh.positions[3 * v + 2]];
  const vertex = new Map<string, number>();
  for (let v = 0; 3 * v < mesh.positions.length; v++) vertex.set(place(at(v)), v);
  /** The mesh edges along straight stretches from place to place, as pairs of vertices. */
  const path = (places: readonly Vec3[]): number[] =>
    places.slice(1).flatMap((b, i) => {
      const a = places[i];
      const steps = Math.max(...a.map((x, k) => Math.abs(b[k] - x)));
      const on = (j: number) => vertex.get(a.map((x, k) => x + ((b[k] - x) * j) / steps).join())!;
      return Array.from({ length: steps }, (_, j) => [on(j), on(j + 1)]).flat();
    });
  return {
    mesh,
    path,
    /** Round the cube at the height z. */
    ring: (z: number) => path([[0, 0, z], [n, 0, z], [n, n, z], [0, n, z], [0, 0, z]]),
    /** Round the squares y0 … y1 by z0 … z1 of the face +x. */
    block: (y0: number, y1: number, z0: number, z1: number) => path([[n, y0, z0], [n, y1, z0], [n, y1, z1], [n, y0, z1], [n, y0, z0]]),
    /** The two triangles of the square (y, z) of the face +x. */
    square: (y: number, z: number): number[] => {
      const out: number[] = [];
      for (let t = 0; 3 * t < mesh.index.length; t++) {
        const [a, b, c] = [0, 1, 2].map((k) => at(mesh.index[3 * t + k]));
        const m = [0, 1, 2].map((k) => (((a[k] + b[k] + c[k]) / 3 + 1) * n) / 2);
        if (Math.abs(m[0] - n) < 1e-3 && Math.floor(m[1]) === y && Math.floor(m[2]) === z) out.push(t);
      }
      return out;
    },
  };
}
