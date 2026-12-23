import { describe, expect, it } from 'vitest';
import { axisExtents, extentAlong } from '../src/compute/extents';
import { intersectPlane, type Polyline } from '../src/compute/meshGeometry';
import { sectionByPlane } from '../src/compute/meshSection';
import {
  alongLine,
  angleAbout,
  freePlaces,
  handleCentre,
  keepSide,
  orientPlane,
  planeThroughRays,
  pointAtDistance,
  pointAtPct,
  samePlane,
  SECTION_DIRECTIONS,
  SECTION_QUARTERS,
  sectionPlace,
  slidePlane,
  snapPlane,
  standardPlane,
  tiltDirection,
  tiltPlane,
  TILT_AXES,
  type SectionDirection,
  type SectionPlane,
} from '../src/compute/sectionPlane';
import { frameAxes, frameMatrix, rotateFrameAbout, type FrameAxes } from '../src/core/frame';
import type { Vec3 } from '../src/core/types';
import { add, cross, distance, dot, length, negate, normalize, scale, sub } from '../src/core/vec';
import { buildLoadedMesh } from '../src/io/loadMesh';
import { bvhPlaneCandidates } from '../src/render/bvhPlane';
import { sectionBasis } from '../src/render/sectionLayer';
import { box, mapped, merge, moved, rigid, sphere, type Mesh } from './meshes';

const RAD = Math.PI / 180;
const close = (a: Vec3, b: Vec3, digits = 9) => a.forEach((x, k) => expect(x).toBeCloseTo(b[k], digits));

/** The frame of the file's own axes, and one turned every way and moved away. */
const PLAIN: FrameAxes = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], origin: [0, 0, 0] };
const TURNED: FrameAxes = frameAxes(rotateFrameAbout(rotateFrameAbout(rotateFrameAbout(frameMatrix({ ...PLAIN, origin: [310, -42, 17] }), 'x', 37), 'y', -61), 'z', 128));
/** A point given in a frame, in original coordinates. */
const at = (f: FrameAxes, [x, y, z]: Vec3): Vec3 => add(f.origin, add(scale(f.x, x), add(scale(f.y, y), scale(f.z, z))));

const plane = (normal: Vec3, across: Vec3, point: Vec3 = [3, -2, 5]): SectionPlane => {
  const n = normalize(normal);
  return { point, normal: n, across: normalize(sub(across, scale(n, dot(across, n)))) };
};
const PLANES = [plane([0, 1, 0], [1, 0, 0]), plane([1, 2, -0.5], [0, 0.3, 1]), plane([-0.2, 0.1, 0.9], [1, 1, 0], [400, 80, -20])];
const isPlane = (s: SectionPlane) => {
  expect(length(s.normal)).toBeCloseTo(1, 12);
  expect(length(s.across)).toBeCloseTo(1, 12);
  expect(dot(s.normal, s.across)).toBeCloseTo(0, 12);
};

describe('moving and tilting a section', () => {
  it('moves along its normal and keeps its directions', () => {
    for (const s of PLANES)
      for (const d of [-12.5, 0, 0.3, 80]) {
        const m = slidePlane(s, d);
        isPlane(m);
        expect(dot(sub(m.point, s.point), s.normal)).toBeCloseTo(d, 9);
        close(add(s.point, scale(s.normal, d)), m.point);
        expect(m.normal).toEqual(s.normal);
        expect(m.across).toEqual(s.across);
      }
  });

  it('tilts about either direction in its plane, through its point, unit and square', () => {
    for (const s of PLANES)
      for (const about of TILT_AXES)
        for (const deg of [-170, -45, 0.01, 7, 90, 180]) {
          const k = tiltDirection(s, about);
          const m = tiltPlane(s, about, deg * RAD);
          isPlane(m);
          expect(m.point).toEqual(s.point);
          // the axis stays in the plane, and the normal turns by the angle, the right-hand way
          expect(dot(m.normal, k)).toBeCloseTo(0, 12);
          expect(dot(m.normal, s.normal)).toBeCloseTo(Math.cos(deg * RAD), 12);
          expect(dot(m.normal, cross(k, s.normal))).toBeCloseTo(Math.sin(deg * RAD), 12);
        }
    // about the line it was drawn along, that line stays
    close(tiltPlane(PLANES[1], 'across', 1).across, PLANES[1].across);
  });

  it('knows when it is where it was, wherever in the plane its point lies', () => {
    const s = plane([0.6, 0.8, 0], [-0.8, 0.6, 0], [3, 1, -2]);
    expect(samePlane({ ...s, point: add(s.point, add(scale(s.across, 40), [0, 0, 7])) }, s, 100)).toBe(true);
    expect(samePlane(slidePlane(slidePlane(s, 12.3), -12.3), s, 100)).toBe(true);
    expect(samePlane(slidePlane(s, 0.001), s, 100)).toBe(false);
    expect(samePlane(tiltPlane(s, 'square', 1e-4), s, 100)).toBe(false);
    // the same cut, drawn the other way round
    expect(samePlane({ ...s, normal: negate(s.normal) }, s, 100)).toBe(false);
    expect(samePlane({ ...s, across: negate(s.across) }, s, 100)).toBe(false);
  });

  it('stays exact over many small steps', () => {
    let s = PLANES[1];
    for (let i = 0; i < 2000; i++) s = tiltPlane(s, i % 3 ? 'across' : 'square', 0.017);
    isPlane(s);
  });
});

describe('onto the axes of the specimen frame', () => {
  /** A section `deg` away from square to an axis, tilted some way round it, facing either way. */
  const off = (f: FrameAxes, axis: Vec3, side: Vec3, deg: number, flip = false): SectionPlane => {
    const n = add(scale(axis, Math.cos(deg * RAD)), scale(side, Math.sin(deg * RAD)));
    return plane(flip ? negate(n) : n, add(cross(axis, side), scale(f.x, 0.01)), at(f, [4, 5, 6]));
  };

  it('goes onto an axis within 3°, whichever way it faces, and not beyond', () => {
    for (const f of [PLAIN, TURNED]) {
      const diagonal = (a: Vec3, b: Vec3) => normalize(add(a, scale(b, 0.7)));
      const cases: Array<[SectionDirection, Vec3, Vec3]> = [['cross', f.y, diagonal(f.x, f.z)], ['long', f.x, diagonal(f.z, f.y)], ['parallel', f.z, diagonal(f.y, f.x)]];
      for (const [direction, axis, side] of cases)
        for (const flip of [false, true]) {
          const near = off(f, axis, side, 2.9, flip);
          const on = snapPlane(near, f)!;
          expect(on).toEqual(orientPlane(near, direction, f));
          expect(on.point).toEqual(near.point);
          expect(sectionPlace(on, f, { lo: { x: 0, y: 0, z: 0 }, hi: { x: 1, y: 1, z: 1 } }, [0, 0, 0]).direction).toBe(direction);
          expect(snapPlane(off(f, axis, side, 3.1, flip), f)).toBeNull();
        }
    }
  });

  it('keeps the side that was kept', () => {
    const up = standardPlane('cross', 50, PLAIN, { lo: { x: 0, y: 0, z: 0 }, hi: { x: 1, y: 1, z: 1 } }, [0, 0, 0]).normal;
    expect(up).toEqual([0, 1, 0]);
    // a section facing down is turned round: front and back change places
    for (const [keep, kept] of [['front', 'back'], ['back', 'front'], ['both', 'both']] as const) {
      expect(keepSide(keep, [0, -1, 0], up)).toBe(kept);
      expect(keepSide(keep, [0.1, 0.99, 0], up)).toBe(keep);
      // square to what it was there is no same side: left alone
      expect(keepSide(keep, [1, 0, 0], up)).toBe(keep);
    }
  });

  it('says which direction it has, or how far it is tilted', () => {
    const ext = { lo: { x: -10, y: -20, z: -5 }, hi: { x: 10, y: 20, z: 5 } };
    const tilt = (deg: number) => sectionPlace(tiltPlane(orientPlane({ ...PLANES[0], point: [0, 0, 0] }, 'cross', PLAIN), 'across', deg * RAD), PLAIN, ext, [0, 0, 0]);
    expect(tilt(0)).toMatchObject({ direction: 'cross', pct: 50, length: 20 });
    expect(tilt(180)).toMatchObject({ direction: 'cross', pct: 50 });
    expect(tilt(90).direction).toBe('parallel');
    expect(tilt(12)).toMatchObject({ direction: null, pct: null });
    expect(tilt(12).tilt).toBeCloseTo(12, 9);
    expect(tilt(80).tilt).toBeCloseTo(10, 9);
    expect(tilt(0.3)).toMatchObject({ direction: null });
    expect(tilt(0.3).tilt).toBeCloseTo(0.3, 9);
    // no specimen frame: neither, only the distance from the middle
    expect(sectionPlace(slidePlane(PLANES[1], 7), null, null, PLANES[1].point)).toEqual({ direction: null, tilt: null, pct: null, length: expect.closeTo(7, 9) });
  });
});

describe('the standard directions', () => {
  /** A line drawn on the front view, through its middle: seen from in front, 200 away, the specimen's up upward. */
  const drawn = (f: FrameAxes, from: Vec3, to: Vec3): SectionPlane => {
    const eye = at(f, [0, 0, 200]);
    const ray = (p: Vec3) => normalize(sub(at(f, p), eye));
    return planeThroughRays(eye, ray(from), ray(to), f.origin)!;
  };

  it('are what a line drawn on the front view gives, and their drawings lie as they should', () => {
    for (const f of [PLAIN, TURNED]) {
      const cross_ = orientPlane({ ...PLANES[0], point: f.origin }, 'cross', f);
      const fromLine = drawn(f, [-15, 0, 0], [15, 0, 0]);
      close(fromLine.normal, cross_.normal);
      close(fromLine.across, cross_.across);
      close(fromLine.point, cross_.point);
      const long = orientPlane({ ...PLANES[0], point: f.origin }, 'long', f);
      const upward = drawn(f, [0, -20, 0], [0, 20, 0]);
      close(upward.normal, long.normal);
      close(upward.across, long.across);

      // the drawing: right along `across`, up against the basis's second axis (it is drawn turned over)
      const sides = (d: SectionDirection) => {
        const s = orientPlane({ ...PLANES[0], point: f.origin }, d, f);
        isPlane(s);
        const up = negate(sectionBasis(s as never).y);
        close(up, cross(s.across, s.normal));
        return { right: s.across, up };
      };
      const want: Record<SectionDirection, { right: Vec3; up: Vec3 }> = { cross: { right: f.x, up: f.z }, long: { right: f.y, up: f.z }, parallel: { right: f.x, up: f.y } };
      for (const d of SECTION_DIRECTIONS) {
        close(sides(d).right, want[d].right);
        close(sides(d).up, want[d].up);
      }
    }
  });

  it('a line drawn off the middle is a plane through the eye, its point beside the model’s centre', () => {
    const s = drawn(PLAIN, [-15, 30, 0], [15, 30, 0]);
    isPlane(s);
    for (const p of [[0, 0, 200], [-15, 30, 0], [15, 30, 0]] as Vec3[]) expect(dot(sub(p, s.point), s.normal)).toBeCloseTo(0, 9);
    expect(length(cross(s.point, s.normal))).toBeCloseTo(0, 9);
    expect(planeThroughRays([0, 0, 0], [0, 0, 1], [0, 0, 1], [0, 0, 0])).toBeNull();
  });
});

describe('where a section lies', () => {
  /** A box of 40 × 60 × 24, standing in a frame turned and moved every way. */
  const inFrame = (f: FrameAxes): { positions: Float32Array; offset: Vec3 } => {
    const m = mapped(box([40, 60, 24], 2), (p) => sub(at(f, p), f.origin));
    return { positions: m.positions, offset: f.origin };
  };
  const SIZE = { cross: 60, long: 40, parallel: 24 } as const;
  const AXIS = { cross: 'y', long: 'x', parallel: 'z' } as const;

  it('goes from % to a point and back, in any frame', () => {
    for (const f of [PLAIN, TURNED]) {
      const m = inFrame(f);
      const ext = axisExtents(m.positions, m.offset, f);
      for (const d of SECTION_DIRECTIONS)
        for (const pct of [0, 12.5, 25, 50, 99.9, 100]) {
          const s = standardPlane(d, pct, f, ext, f.origin);
          isPlane(s);
          // counted from the lower end, the left side and the back: from the axis's − end
          expect(dot(sub(s.point, f.origin), f[AXIS[d]])).toBeCloseTo(SIZE[d] * (pct / 100 - 0.5), 4);
          const p = sectionPlace(s, f, ext, f.origin);
          expect(p.direction).toBe(d);
          expect(p.pct).toBeCloseTo(pct, 9);
          expect(p.length).toBeCloseTo((SIZE[d] * pct) / 100, 4);
          // moved along the axis alone
          const from = add(s.point, scale(f[AXIS[d] === 'x' ? 'y' : 'x'], 3));
          const to = pointAtPct(from, d, f, ext, 75);
          expect(length(cross(sub(to, from), f[AXIS[d]]))).toBeCloseTo(0, 9);
        }
    }
  });

  it('stops at the ends of the model', () => {
    const m = inFrame(TURNED);
    const ext = axisExtents(m.positions, m.offset, TURNED);
    const s = standardPlane('long', 50, TURNED, ext, TURNED.origin);
    for (const [asked, got] of [[-20, 0], [140, 100]]) expect(sectionPlace({ ...s, point: pointAtPct(s.point, 'long', TURNED, ext, asked) }, TURNED, ext, TURNED.origin).pct).toBeCloseTo(got, 9);
  });

  it('without a direction: the distance from the model’s centre along the normal', () => {
    const m = inFrame(TURNED);
    const s: SectionPlane = { ...tiltPlane(standardPlane('cross', 50, TURNED, axisExtents(m.positions, m.offset, TURNED), TURNED.origin), 'across', 20 * RAD) };
    const extent = extentAlong(m.positions, m.offset, s.normal);
    // the box's half-extent along a normal tilted by 20° in Y and Z
    const half = 30 * Math.cos(20 * RAD) + 12 * Math.sin(20 * RAD);
    expect((extent[1] - extent[0]) / 2).toBeCloseTo(half, 4);
    for (const d of [-7.5, 0, 12]) {
      const to = { ...s, point: pointAtDistance(s, TURNED.origin, d, extent) };
      expect(sectionPlace(to, TURNED, axisExtents(m.positions, m.offset, TURNED), TURNED.origin).length).toBeCloseTo(d, 9);
      expect(length(cross(sub(to.point, s.point), s.normal))).toBeCloseTo(0, 9);
    }
    for (const sign of [-1, 1]) expect(dot(sub(pointAtDistance(s, TURNED.origin, sign * 500, extent), TURNED.origin), s.normal)).toBeCloseTo(sign * half, 4);
  });

  it('measures the extents once per frame, and over again in another', () => {
    const m = inFrame(PLAIN);
    const a = axisExtents(m.positions, m.offset, PLAIN);
    a.lo.x = 99;
    expect(axisExtents(m.positions, m.offset, PLAIN).lo.x).toBeCloseTo(-20, 5);
    expect(axisExtents(m.positions, [0, 0, 5], PLAIN).hi.z).toBeCloseTo(17, 5);
  });

  it('three equal divisions, none where there is a section already', () => {
    const m = inFrame(TURNED);
    const ext = axisExtents(m.positions, m.offset, TURNED);
    const free = (list: SectionPlane[]) => freePlaces(list, 'cross', SECTION_QUARTERS, TURNED, ext);
    const one = (d: SectionDirection, pct: number) => standardPlane(d, pct, TURNED, ext, TURNED.origin);
    expect(free([])).toEqual([25, 50, 75]);
    expect(free([25, 50, 75].map((p) => one('cross', p)))).toEqual([]);
    expect(free([one('cross', 50.4), one('cross', 24.4)])).toEqual([25, 75]);
    // the other directions, and one that is tilted, are elsewhere; one facing the other way is there
    expect(free([one('long', 50), one('parallel', 25), tiltPlane(one('cross', 75), 'across', 2 * RAD)])).toEqual([25, 50, 75]);
    expect(free([tiltPlane(one('cross', 75), 'across', Math.PI)])).toEqual([25, 50]);
  });
});

describe('the handles of a section', () => {
  const square = (cx: number, cy: number, r: number): { points: Vec3[] } => ({ points: [[cx - r, 0, cy - r], [cx + r, 0, cy - r], [cx + r, 0, cy + r], [cx - r, 0, cy + r]] });
  const s = plane([0, 1, 0], [1, 0, 0], [0, 0, 0]);

  it('stand at its point, or in the middle of an outline far from it', () => {
    expect(handleCentre(s, [square(0, 0, 10)], 100)).toEqual([0, 0, 0]);
    // a little out of the outline: still there
    expect(handleCentre(s, [square(14, 0, 10)], 100)).toEqual([0, 0, 0]);
    close(handleCentre(s, [square(30, -8, 10), square(50, -8, 4)], 100), [37, 0, -8]);
    // nothing cut
    expect(handleCentre(s, [], 100)).toEqual([0, 0, 0]);
    // in the plane, whichever way it lies
    const t = tiltPlane({ ...s, point: [2, 3, 4] }, 'square', 0.7);
    const c = handleCentre(t, [{ points: [40, 60].flatMap((u) => [10, 30].map((v) => add(t.point, add(scale(t.across, u), scale(tiltDirection(t, 'square'), v))))) }], 100);
    expect(dot(sub(c, t.point), t.normal)).toBeCloseTo(0, 9);
    close(c, add(t.point, add(scale(t.across, 50), scale(tiltDirection(t, 'square'), 20))));
  });

  it('read a line of sight: how far along a line, and at what angle round an axis', () => {
    const eye: Vec3 = [30, 40, 200];
    const c: Vec3 = [1, 2, 3];
    for (const [dir, zero] of [[[0, 1, 0], [1, 0, 0]], [normalize([1, 2, 0.4]), normalize([2, -1, 0])]] as Array<[Vec3, Vec3]>) {
      for (const d of [-20, 0, 35]) {
        const p = add(c, scale(dir, d));
        expect(alongLine(c, dir, { origin: eye, dir: normalize(sub(p, eye)) })).toBeCloseTo(d, 7);
      }
      for (const deg of [-150, -20, 0, 75]) {
        const p = add(c, add(scale(zero, 9 * Math.cos(deg * RAD)), scale(cross(dir, zero), 9 * Math.sin(deg * RAD))));
        expect(angleAbout(c, dir, zero, { origin: eye, dir: normalize(sub(p, eye)) })).toBeCloseTo(deg * RAD, 7);
      }
    }
    // looking along the line, along the ring's plane, or away from it: nothing to read
    expect(alongLine(c, [0, 0, -1], { origin: eye, dir: [0, 0, -1] })).toBeNull();
    expect(angleAbout(c, [1, 0, 0], [0, 1, 0], { origin: eye, dir: [0, 0, -1] })).toBeNull();
    expect(angleAbout(c, [0, 0, 1], [0, 1, 0], { origin: eye, dir: [0, 0, 1] })).toBeNull();
  });
});

describe('the two ways of cutting', () => {
  const total = (lines: ReadonlyArray<Pick<Polyline, 'points' | 'closed'>>): number =>
    lines.reduce((sum, l) => sum + l.points.reduce((s, p, i) => s + (i ? distance(p, l.points[i - 1]) : 0), 0) + (l.closed ? distance(l.points[0], l.points[l.points.length - 1]) : 0), 0);
  const turnedOver = (m: Mesh): Mesh => ({ positions: m.positions, index: m.index.map((_, i) => m.index[i - (i % 3) + (2 - (i % 3))]) });
  /** The same section by the triangles the BVH gives and by the whole mesh's edges. */
  const both = (m: Mesh, point: Vec3, normal: Vec3) => {
    const loaded = buildLoadedMesh({ positions: Float64Array.from(m.positions) as never, index: Uint32Array.from(m.index), colors: null, fileName: 'm', format: 'ply', fileSize: 0, sha256: 'x' });
    const positions = loaded.geometry.getAttribute('position').array as Float32Array, index = loaded.geometry.index!.array as Uint32Array;
    const local = sub(point, loaded.offset);
    const candidates = bvhPlaneCandidates(loaded.geometry)!;
    let looked = 0;
    const fast = sectionByPlane(positions, index, local, normal, (p, n, visit, within) => candidates(p, n, (t) => (looked++, visit(t)), within));
    const slow = intersectPlane(positions, index, local, normal);
    // (that is what makes it fast)
    if (index.length > 30_000) expect(looked).toBeLessThan(index.length / 3 / 4);
    return { fast, slow };
  };
  const same = (m: Mesh, point: Vec3, normal: Vec3, loops: number) => {
    const { fast, slow } = both(m, point, normal);
    expect(fast.length).toBe(loops);
    expect(slow.length).toBe(loops);
    expect([...fast, ...slow].every((l) => l.closed)).toBe(true);
    expect(Math.abs(total(fast) - total(slow)) / total(slow)).toBeLessThan(0.001);
    return fast;
  };
  const N = normalize([0.3, 1, -0.2]);

  it('agree on a section with a hole', () => {
    // a hollow ball, its hollow off the middle
    const hollow = merge(sphere(20, 5), moved(turnedOver(sphere(8, 5)), [5, 0, 2]));
    const place = rigid([1, 2, 3], 40, [250, -30, 12]);
    const lines = same(mapped(hollow, place), place([4, 0, 1]), sub(place(N), place([0, 0, 0])), 2);
    // the circles they are
    const d = dot([4, 0, 1], N);
    const inner = dot(sub([4, 0, 1], [5, 0, 2]), N);
    expect(total(lines)).toBeCloseTo(2 * Math.PI * (Math.sqrt(400 - d * d) + Math.sqrt(64 - inner * inner)), 0);
  });

  it('agree on a hollowed outline, in one piece and in two', () => {
    // waisted across Y: 30 to either side, 10 up and down
    const waisted = mapped(sphere(20, 6), (p) => scale(p, 1 + (0.5 * (p[0] ** 2 - p[1] ** 2)) / dot(p, p)));
    const [loop] = same(waisted, [0, 0, 1.5], normalize([0.05, 0.02, 1]), 1);
    // (hollowed indeed: the outline turns both ways)
    const turns = loop.points.map((p, i, all) => {
      const a = sub(all[(i + 5) % all.length], p), b = sub(all[(i + 10) % all.length], all[(i + 5) % all.length]);
      return Math.sign(Math.round(cross(a, b)[2] * 1e3));
    });
    expect(new Set(turns.filter((t) => t !== 0)).size).toBe(2);
    same(waisted, [0, 10.8, 0], [0, 1, 0], 2);
  });

  it('agree where the plane goes through vertices', () => {
    same(box([40, 20, 10], 8), [0, 0, 0], [0, 1, 0], 1);
    // on the top face its outline, on the bottom nothing (what lies on the plane counts to the side it faces)
    const top = both(box([40, 20, 10], 8), [0, 10, 0], [0, 1, 0]);
    expect([top.fast.length, top.slow.length]).toEqual([1, 1]);
    expect(total(top.fast)).toBeCloseTo(100, 6);
    const below = both(box([40, 20, 10], 8), [0, -10, 0], [0, 1, 0]);
    expect([below.fast.length, below.slow.length]).toEqual([0, 0]);
  });
});
