import { describe, expect, it } from 'vitest';
import { meshFinderSteps } from '../src/compute/projectRegions';
import { closestOnTriangle } from '../src/compute/regionPath';
import { runSync } from '../src/compute/steps';
import type { Vec3 } from '../src/core/types';
import { centredMesh, type RawMesh } from '../src/io/readMesh';
import { bvhFaceAt } from '../src/render/bvhPlane';
import { penOn } from './drawing';
import { box, discoid, reordered, sphere, type Mesh } from './meshes';
import { bluntEdge, bluntMesh } from './sinuosity/files';

/**
 * The triangle a point of a curve lies on (34q). The page looks for it in the view's tree, which puts the triangles in an order of its own, a folder's
 * summary in one of its own over the file's order; where a point is as near to several triangles, both take the one whose vertices come first.
 */

/** A triangle by its vertices, whatever its place among the triangles: their numbers in order of size. */
const named = (index: ArrayLike<number>, t: number): number[] => (t < 0 ? [] : [index[3 * t], index[3 * t + 1], index[3 * t + 2]].sort((a, b) => a - b));
const before = (a: number[], b: number[]): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** Where the page and the summary find a point (original coordinates) on a model, and all the triangles that are as near to it as any (`asNear`, by looking at each); `corner`: a vertex, as the model is read. */
async function lookups(m: Mesh) {
  const { loaded, snap } = await penOn(m);
  const read = centredMesh({ positions: Float32Array.from(m.positions), index: Uint32Array.from(m.index) } as RawMesh);
  const finder = runSync(meshFinderSteps(read));
  const { positions: pos, index, offset: o } = read, onPage = loaded.geometry.index!.array;
  const P = (v: number): Vec3 => [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]];
  const diagonal = Math.hypot(...[0, 1, 2].map((k) => read.max[k] - read.min[k]));
  const at = (p: Vec3) => {
    const q: Vec3 = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const asNear = (): number[][] => {
      const distances = Float64Array.from({ length: index.length / 3 }, (_, t) => {
        const x = closestOnTriangle(q, P(index[3 * t]), P(index[3 * t + 1]), P(index[3 * t + 2]));
        return Math.hypot(x[0] - q[0], x[1] - q[1], x[2] - q[2]);
      });
      const least = distances.reduce((a, b) => Math.min(a, b));
      return [...distances.keys()].filter((t) => distances[t] <= least + 1e-12 * diagonal).map((t) => named(index, t)).sort(before);
    };
    return {
      page: { face: named(onPage, bvhFaceAt(loaded.geometry, q)), vertex: snap.nearestVertex(p) },
      summary: { face: named(index, finder.faceAt(p)), vertex: finder.nearestVertex(p) },
      asNear,
    };
  };
  const corner = (v: number): Vec3 => [pos[3 * v] + o[0], pos[3 * v + 1] + o[1], pos[3 * v + 2] + o[2]];
  return { at, corner };
}

describe('the triangle a point lies on', { timeout: 30_000 }, () => {
  it('a curve from a file: each of its points on the same triangle and at the same vertex for the page and for the summary', async () => {
    const { at } = await lookups(bluntMesh());
    let several = 0;
    for (const p of bluntEdge()) {
      const { page, summary, asNear } = at(p);
      expect(page).toEqual(summary);
      // (points on an edge or at a corner: it is they that tell)
      if (several < 6 && asNear().length > 1) several++;
    }
    expect(several).toBe(6);
  });

  const MODELS: Array<[string, () => Mesh]> = [
    ['a ball', () => sphere(30, 3)],
    ['a box', () => box([40, 20, 10], 8)],
    ['a discoid', () => discoid(35, 25, 1.2, 1, 8)],
  ];
  for (const [name, make] of MODELS)
    it(`${name}: of the triangles that meet at a vertex or along an edge, the one whose vertices come first, in whatever order the file has them`, async () => {
      const m = make(), own = await lookups(m), other = await lookups(reordered(m));
      /** The middle of a triangle's first corners: one itself, two the middle of an edge, three the triangle's. */
      const middle = (t: number, corners: number): Vec3 => {
        const c = Array.from({ length: corners }, (_, k) => own.corner(m.index[3 * t + k]));
        return [0, 1, 2].map((k) => c.reduce((s, p) => s + p[k], 0) / corners) as Vec3;
      };
      const triangles = Array.from({ length: 60 }, (_, i) => Math.floor((i * m.index.length) / 3 / 60));
      for (const { p, least } of triangles.flatMap((t) => [{ p: middle(t, 1), least: 3 }, { p: middle(t, 2), least: 2 }, { p: middle(t, 3), least: 1 }])) {
        const a = own.at(p), b = other.at(p), asNear = a.asNear();
        expect(asNear.length).toBeGreaterThanOrEqual(least);
        for (const found of [a.page, a.summary, b.page, b.summary]) expect(found.face).toEqual(asNear[0]);
        for (const found of [a.summary, b.page, b.summary]) expect(found.vertex).toBe(a.page.vertex);
      }
    });
});
