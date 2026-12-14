import { describe, expect, it } from 'vitest';
import { flipFrame, frameAxes, frameFromView, frameWithVertical, modelFileFrame, rotateFrame, rotateFrameAbout, turnedSource } from '../src/core/frame';
import type { Vec3 } from '../src/core/types';

const apply = (m: number[], p: Vec3): Vec3 => [0, 1, 2].map((r) => m[4 * r] * p[0] + m[4 * r + 1] * p[1] + m[4 * r + 2] * p[2] + m[4 * r + 3]) as Vec3;
const round = (v: number[]) => v.map((x) => +x.toFixed(9) + 0);

describe('specimen frame', () => {
  it('is built from a view: +Z toward the viewer, +Y up, origin at the centre', () => {
    const o: Vec3 = [100, 50, -20];
    const m = frameFromView([0, -2, 0], [0, 0.3, 1], o)!;
    expect(round(apply(m, o))).toEqual([0, 0, 0]);
    // a point toward the viewer, one above, one to the right (viewer at −Y looking along +Y, up +Z → right is +X)
    expect(round(apply(m, [100, 40, -20]))).toEqual([0, 0, 10]);
    expect(round(apply(m, [100, 50, -10]))).toEqual([0, 10, 0]);
    expect(round(apply(m, [110, 50, -20]))).toEqual([10, 0, 0]);
    expect(round(frameAxes(m).origin)).toEqual(o);
    expect(frameFromView([0, 0, 1], [0, 0, 5], o)).toBeNull();
  });

  it('turns on the page and takes its vertical from a direction', () => {
    const m = frameFromView([0, 0, 1], [0, 1, 0], [0, 0, 0])!;
    // +90°: what was to the right is now up
    const r = rotateFrame(m, 90);
    expect(round(apply(r, [1, 0, 0]))).toEqual([0, 1, 0]);
    expect(round(apply(rotateFrame(r, -90), [1, 0, 0]))).toEqual([1, 0, 0]);
    // an arrow pointing to +X (with a component toward the viewer): +X becomes up, the front view stays
    const v = frameWithVertical(m, [3, 0, 1])!;
    expect(round(apply(v, [1, 0, 0]))).toEqual([0, 1, 0]);
    expect(round(frameAxes(v).z)).toEqual([0, 0, 1]);
    expect(frameWithVertical(m, [0, 0, 2])).toBeNull();
  });
});

describe('turning the specimen frame about its own axes', () => {
  const start = frameFromView([1, 2, -0.5], [0.3, -0.2, 1], [4, -7, 2])!;
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 9));
  /** Rows orthonormal, a right-handed frame (X × Y = Z), the bottom row 0 0 0 1. */
  const rigidFrame = (m: number[]) => {
    const f = frameAxes(m);
    for (const [a, b] of [[f.x, f.x], [f.y, f.y], [f.z, f.z]] as Array<[Vec3, Vec3]>) expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeCloseTo(1, 12);
    for (const [a, b] of [[f.x, f.y], [f.y, f.z], [f.z, f.x]] as Array<[Vec3, Vec3]>) expect(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]).toBeCloseTo(0, 12);
    near([f.x[1] * f.y[2] - f.x[2] * f.y[1], f.x[2] * f.y[0] - f.x[0] * f.y[2], f.x[0] * f.y[1] - f.x[1] * f.y[0]], f.z);
    expect(m.slice(12)).toEqual([0, 0, 0, 1]);
  };

  it('comes back after four quarter turns about X or Y, and after two flips; stays rigid; keeps the origin', () => {
    for (const axis of ['x', 'y', 'z'] as const)
      for (const deg of [90, -90]) {
        let m = start;
        for (let k = 0; k < 4; k++) {
          m = rotateFrameAbout(m, axis, deg);
          rigidFrame(m);
          near(frameAxes(m).origin, [4, -7, 2]);
        }
        near(m, start);
      }
    const once = flipFrame(start);
    rigidFrame(once);
    expect(round(once)).not.toEqual(round(start));
    near(flipFrame(once), start);
    // a turn about Z is the turn on the page
    near(rotateFrameAbout(start, 'z', 30), rotateFrame(start, 30));
  });

  it('tips the top toward the viewer about +X, sends the right side back about +Y, and flips the face', () => {
    const m = frameFromView([0, 0, 1], [0, 1, 0], [0, 0, 0])!;
    // +90° about X: what was up (+Y) is toward the viewer (+Z)
    expect(round(apply(rotateFrameAbout(m, 'x', 90), [0, 1, 0]))).toEqual([0, 0, 1]);
    // +90° about Y: what was to the right (+X) has gone back (−Z), the front (+Z) is to the right
    const y = rotateFrameAbout(m, 'y', 90);
    expect(round(apply(y, [1, 0, 0]))).toEqual([0, 0, -1]);
    expect(round(apply(y, [0, 0, 1]))).toEqual([1, 0, 0]);
    // the flip: the back toward the viewer, up still up, left and right changed
    const f = flipFrame(m);
    expect(round(apply(f, [0, 0, -1]))).toEqual([0, 0, 1]);
    expect(round(apply(f, [0, 1, 0]))).toEqual([0, 1, 0]);
    expect(round(apply(f, [1, 0, 0]))).toEqual([-1, 0, 0]);
  });

  it("takes the model file's axes as they are, the origin at the model's centre", () => {
    const c: Vec3 = [12.5, -3, 40];
    const m = modelFileFrame(c);
    expect([m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    expect(round(frameAxes(m).origin)).toEqual(c);
    expect(round(apply(m, c))).toEqual([0, 0, 0]);
    expect(round(apply(m, [13.5, -1, 43]))).toEqual([1, 2, 3]);
  });
});

describe('the source of a turned frame', () => {
  it('says "turned" once a turn makes the source no longer say how the matrix was made', () => {
    // on the page: a view's or a plane's frame stays what it was, a computed one is turned
    expect(turnedSource('view', 'z')).toBe('view');
    expect(turnedSource('plane:P1; vertical:S1', 'z')).toBe('plane:P1; vertical:S1');
    expect(turnedSource('technological_axis', 'z')).toBe('technological_axis; turned');
    expect(turnedSource('model', 'z')).toBe('model; turned');
    expect(turnedSource('normals', 'z')).toBe('normals; turned');
    // about X or Y (and the flip): the front changes, whatever gave it
    expect(turnedSource('view', 'x')).toBe('view; turned');
    expect(turnedSource('plane:P1', 'y')).toBe('plane:P1; turned');
    // once
    expect(turnedSource('normals; turned', 'x')).toBe('normals; turned');
    expect(turnedSource('model; vertical:S2; turned', 'y')).toBe('model; vertical:S2; turned');
  });
});
