import { describe, expect, it } from 'vitest';
import type { SurfaceHit } from '../src/render/viewer';
import { CLICK_PX, Grab } from '../src/tools/grab';

/** A view that shows x and y as they are, ten pixels to a unit, of a model that ends at x = 50. */
const viewer = {
  project: (p: { x: number; y: number }) => ({ x: 10 * p.x, y: 10 * p.y, visible: true }),
  pickSurface: (x: number, y: number) => (x > 500 ? null : ({ point: { x: x / 10, y: y / 10, z: 0 } } as unknown as SurfaceHit)),
};
const at = (g: Grab, x: number, y: number) => {
  const p = g.hit(x, y)?.point;
  return p ? [p.x, p.y] : null;
};

describe('a press on a point that can be dragged', () => {
  it('stays a click up to four pixels, and moves nothing', () => {
    const g = new Grab(viewer, 203, 100, [20, 10, 0]);
    expect(at(g, 203, 100)).toBeNull();
    expect(at(g, 203 + CLICK_PX, 100)).toBeNull();
    expect(at(g, 201, 97)).toBeNull();
  });

  it('further, the point goes along as far from the pointer as it was pressed, and back again too', () => {
    // pressed 3 px right of the point and 2 px above it
    const g = new Grab(viewer, 203, 98, [20, 10, 0]);
    expect(at(g, 263, 98)).toEqual([26, 10]);
    expect(at(g, 263, 138)).toEqual([26, 14]);
    // near where it began: still being dragged, and exactly there it is where it was
    expect(at(g, 204, 98)).toEqual([20.1, 10]);
    expect(at(g, 203, 98)).toEqual([20, 10]);
  });

  it('goes nowhere past the edge of the model', () => {
    const g = new Grab(viewer, 200, 100, [20, 10, 0]);
    expect(at(g, 600, 100)).toBeNull();
    expect(at(g, 400, 100)).toEqual([40, 10]);
  });
});
