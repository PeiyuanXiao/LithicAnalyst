import * as THREE from 'three';
import { INTERSECTED, NOT_INTERSECTED, type HitPointInfo, type MeshBVH } from 'three-mesh-bvh';
import { faceNormal, type SurfaceQuery } from '../compute/igesAlign';
import type { Vec3 } from '../core/types';
import type { RayCandidates } from '../compute/gm';
import type { PlaneCandidates } from '../compute/meshSection';
import { faceNearest } from '../compute/triangleBvh';

/** The triangles a line may cross, from the mesh's BVH (null without one: the line then looks at all of them). */
export function bvhRayCandidates(geometry: THREE.BufferGeometry): RayCandidates | null {
  const bvh = geometry.boundsTree as unknown as MeshBVH | undefined;
  if (!bvh) return null;
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere!;
  const ray = new THREE.Ray();
  const at = new THREE.Vector3();
  return (origin, direction, visit) => {
    // the whole line, either way: from beyond the mesh
    const back = sphere.center.distanceTo(at.set(origin[0], origin[1], origin[2])) + sphere.radius + 1;
    ray.origin.set(origin[0] - direction[0] * back, origin[1] - direction[1] * back, origin[2] - direction[2] * back);
    ray.direction.set(direction[0], direction[1], direction[2]);
    bvh.shapecast({
      intersectsBounds: (box) => (ray.intersectsBox(box) ? INTERSECTED : NOT_INTERSECTED),
      intersectsRange: (offset, count) => {
        for (let t = offset; t < offset + count; t++) visit(t);
        return false;
      },
    });
  };
}

/** The triangles a plane may cut (or that may lie within `within.slab` of it), from the mesh's BVH (null without one: the section then looks at all of them). */
export function bvhPlaneCandidates(geometry: THREE.BufferGeometry): PlaneCandidates | null {
  const bvh = geometry.boundsTree as unknown as MeshBVH | undefined;
  if (!bvh) return null;
  const plane = new THREE.Plane();
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  // a box within the slab: the nearest and the farthest of its corners' distances to the plane straddle it
  const inSlab = (box: THREE.Box3, half: number): boolean => {
    const nn = plane.normal;
    const c = nn.x * (box.min.x + box.max.x) / 2 + nn.y * (box.min.y + box.max.y) / 2 + nn.z * (box.min.z + box.max.z) / 2 + plane.constant;
    const r = (Math.abs(nn.x) * (box.max.x - box.min.x) + Math.abs(nn.y) * (box.max.y - box.min.y) + Math.abs(nn.z) * (box.max.z - box.min.z)) / 2;
    return c - r <= half && c + r >= -half;
  };
  return (point, normal, visit, within) => {
    plane.setFromNormalAndCoplanarPoint(n.set(normal[0], normal[1], normal[2]), p.set(point[0], point[1], point[2]));
    if (within) sphere.set(new THREE.Vector3(within.center[0], within.center[1], within.center[2]), within.radius);
    const slab = within?.slab ?? 0;
    bvh.shapecast({
      intersectsBounds: (box) => ((slab > 0 ? inSlab(box, slab) : plane.intersectsBox(box)) && (!within || sphere.intersectsBox(box)) ? INTERSECTED : NOT_INTERSECTED),
      intersectsRange: (offset, count) => {
        for (let t = offset; t < offset + count; t++) visit(t);
        return false;
      },
    });
  };
}

/** The triangle a point (relative to the mesh's positions) is taken to lie on, from the mesh's BVH, by the rule `TriangleBvh.faceAt` goes by too; −1 without a BVH. */
export function bvhFaceAt(geometry: THREE.BufferGeometry, p: Vec3): number {
  const bvh = geometry.boundsTree as unknown as MeshBVH | undefined;
  if (!bvh || !geometry.index) return -1;
  const q = new THREE.Vector3(p[0], p[1], p[2]);
  const near = bvh.closestPointToPoint(q);
  if (!near) return -1;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  return faceNearest(p, { face: near.faceIndex, distance: near.distance }, min.distanceTo(max), geometry.getAttribute('position').array as ArrayLike<number>, geometry.index.array as ArrayLike<number>, (reach, show) => {
    bvh.shapecast({
      intersectsBounds: (box) => (box.distanceToPoint(q) <= reach ? INTERSECTED : NOT_INTERSECTED),
      intersectsRange: (offset, count) => {
        for (let t = offset; t < offset + count; t++) show(t);
        return false;
      },
    });
  });
}

/**
 * The model's surface for the nearest point (original coordinates), from the mesh's BVH: `offset` is where its positions start,
 * `sign` +1 when its triangles face outward. Null without a BVH.
 */
export function bvhSurface(geometry: THREE.BufferGeometry, offset: Vec3, sign: number, min: Vec3, max: Vec3): SurfaceQuery | null {
  const bvh = geometry.boundsTree as unknown as MeshBVH | undefined;
  if (!bvh || !geometry.index) return null;
  const positions = geometry.getAttribute('position').array as ArrayLike<number>;
  const index = geometry.index.array as ArrayLike<number>;
  const q = new THREE.Vector3();
  const hit = {} as HitPointInfo;
  return {
    min: [...min] as Vec3,
    max: [...max] as Vec3,
    closest: (p) => {
      const h = bvh.closestPointToPoint(q.set(p[0] - offset[0], p[1] - offset[1], p[2] - offset[2]), hit);
      if (!h || h.faceIndex < 0) return null;
      return { point: [h.point.x + offset[0], h.point.y + offset[1], h.point.z + offset[2]], normal: faceNormal(positions, index, h.faceIndex, sign), distance: h.distance };
    },
  };
}
