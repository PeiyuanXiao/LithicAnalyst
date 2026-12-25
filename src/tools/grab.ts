import * as THREE from 'three';
import type { Vec3 } from '../core/types';
import type { SurfaceHit, Viewer } from '../render/viewer';

/** A press that moves no further than this, in pixels, is a click. */
export const CLICK_PX = 4;

/**
 * A press on a point of the annotations. A click moves nothing; beyond that the point goes along with the pointer,
 * as far from it as it was when it was pressed.
 */
export class Grab {
  private readonly dx: number;
  private readonly dy: number;
  private moved = false;

  constructor(private readonly viewer: Pick<Viewer, 'project' | 'pickSurface'>, private readonly x: number, private readonly y: number, point: Vec3) {
    const at = viewer.project(new THREE.Vector3(point[0], point[1], point[2]));
    this.dx = at.x - x;
    this.dy = at.y - y;
  }

  /** Where the point goes on the screen with the pointer there; null: it stays where it is. */
  to(x: number, y: number): { x: number; y: number } | null {
    if (!this.moved && Math.hypot(x - this.x, y - this.y) <= CLICK_PX) return null;
    this.moved = true;
    return { x: x + this.dx, y: y + this.dy };
  }

  /** The place on the model where the point goes; null: it stays where it is, or there is no model there. */
  hit(x: number, y: number): SurfaceHit | null {
    const at = this.to(x, y);
    return at && this.viewer.pickSurface(at.x, at.y);
  }
}
