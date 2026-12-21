import { describe, expect, it } from 'vitest';
import { coarseMeshMm, edgeAngleMeans, edgeAngles, edgeSectionsSteps, SLAB_MIN_EDGES, SURFACE_SLAB_MM, surfaceAverageAt, surfaceAverageStation, surfaceSlabMm, type EdgeAngleResult } from '../src/compute/edgeAngle';
import { buildEdges } from '../src/compute/meshGeometry';
import { runSync } from '../src/compute/steps';
import type { Vec3 } from '../src/core/types';
import { bicone, mapped, rigid, wedge, wedgeTip, type Mesh } from './meshes';

const deg = (r: number) => (r * 180) / Math.PI;

const meanEdge = (m: Mesh): number => {
  const e = buildEdges(m.index, m.positions.length / 3);
  let s = 0;
  for (let i = 0; i < e.v0.length; i++) {
    const a = 3 * e.v0[i], b = 3 * e.v1[i];
    s += Math.hypot(m.positions[a] - m.positions[b], m.positions[a + 1] - m.positions[b + 1], m.positions[a + 2] - m.positions[b + 2]);
  }
  return s / e.v0.length;
};

/** At 2, 5 and 10 mm: 2, 5 and 10 % of a size of 100 mm. */
const run = (m: Mesh, points: Vec3[], closed: boolean, unit = 'mm', size = 100): EdgeAngleResult | null => edgeAngles({ positions: m.positions, index: m.index, points, closed, unit, meanEdge: meanEdge(m), size, pcts: [2, 5, 10] });

/** The edge of a wedge from x = −8 to 8 (away from its ends). */
const edgeLine = (tip = 0, f: (p: Vec3) => Vec3 = (p) => p): Vec3[] => Array.from({ length: 17 }, (_, i) => f([-8 + i, tip, 0]));

describe('the surface average (Valletta et al. 2020, by station)', () => {
  for (const alpha of [60, 90])
    it(`a wedge of ${alpha}°: all three methods at every distance`, () => {
      const r = run(wedge(alpha), edgeLine(), false)!;
      const inner = r.stations.filter((s) => s.point && Math.abs(s.point[0]) <= 7);
      expect(inner.length).toBeGreaterThanOrEqual(14);
      for (const s of inner)
        for (const m of ['three_points', 'two_lines', 'surface_average'] as const)
          for (const a of s[m]) {
            expect(a).not.toBeNull();
            expect(Math.abs(a! - alpha)).toBeLessThanOrEqual(0.05);
          }
    });

  it('a stretch: the plain mean of its stations, as of the other methods', () => {
    const r = run(wedge(75), edgeLine(), false)!;
    const scope = r.stations.flatMap((s, k) => (s.point && Math.abs(s.point[0]) <= 7 ? [k] : []));
    const m = edgeAngleMeans(r, scope);
    for (let i = 0; i < 3; i++) {
      expect(Math.abs(m.surface_average[i].mean! - 75)).toBeLessThanOrEqual(0.05);
      expect(m.surface_average[i].n).toBe(scope.length);
      expect(m.surface_average[i].sd!).toBeLessThan(1e-6);
    }
    // of stations that differ, each counted once; one without a value is left out
    const of = (surface_average: Array<number | null>) => ({ three_points: [null, null, null], two_lines: [null, null, null], surface_average });
    expect(edgeAngleMeans({ pcts: [2, 5, 10], stations: [of([40, 50, null]), of([60, null, null]), of([80, 70, null])] }).surface_average).toEqual([
      { mean: 60, sd: 20, n: 3 },
      { mean: 60, sd: Math.sqrt(200), n: 2 },
      { mean: null, sd: null, n: 0 },
    ]);
  });

  it('a rounded edge (radius 0.25 mm): at 10 mm the surface average is near the wedge, between the other two methods', () => {
    // the round's normals tilt each side's sum toward the other: about 1.4° here at 10 mm (more nearer the edge), as the three points
    // see it from A on the round; the two lines, taken away from the round, are the wedge's
    const alpha = 60, rho = 0.25;
    const r = run(wedge(alpha, 16, 15, 0.25, rho), edgeLine(wedgeTip(alpha, rho)), false)!;
    const inner = r.stations.filter((s) => s.point && Math.abs(s.point[0]) <= 7);
    expect(inner.length).toBeGreaterThanOrEqual(14);
    for (const s of inner) {
      const [sfa, three, two] = [s.surface_average[2]!, s.three_points[2]!, s.two_lines[2]!];
      expect(Math.abs(two - alpha)).toBeLessThanOrEqual(0.05);
      expect(Math.abs(sfa - alpha)).toBeLessThanOrEqual(1.5);
      expect(sfa).toBeGreaterThanOrEqual(Math.min(two, three) - 0.1);
      expect(sfa).toBeLessThanOrEqual(Math.max(two, three) + 0.1);
      expect(Math.abs(sfa - three)).toBeLessThanOrEqual(0.25);
      // nearer the edge the round weighs more
      expect(s.surface_average[0]! - alpha).toBeGreaterThan(s.surface_average[1]! - alpha);
      expect(s.surface_average[1]! - alpha).toBeGreaterThan(sfa - alpha);
    }
  });

  it('empty where one side has no triangles (a flat sheet), and without a stated unit', () => {
    // a flat sheet: every normal along m, none to either side
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= 40; j++) for (let i = 0; i <= 40; i++) pos.push(-10 + i * 0.5, -10 + j * 0.5, 0);
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) idx.push(j * 41 + i, j * 41 + i + 1, (j + 1) * 41 + i + 1, j * 41 + i, (j + 1) * 41 + i + 1, (j + 1) * 41 + i);
    const sheet: Mesh = { positions: new Float32Array(pos), index: new Uint32Array(idx) };
    const at = surfaceAverageAt(sheet, [0, 0, 0], [1, 0, 0], [2, 5, 10], 1);
    expect(at.angles).toEqual([null, null, null]);
    // nor when it lies any way in space: rounding does not make two sides of it
    const f = rigid([1, 2, 3], 35, [52, -37, 40]);
    const o = f([0, 0, 0]), x = f([1, 0, 0]);
    expect(surfaceAverageAt(mapped(sheet, f), o, [x[0] - o[0], x[1] - o[1], x[2] - o[2]], [2, 5, 10], 1).angles).toEqual([null, null, null]);
    // no triangle near at all
    expect(surfaceAverageAt(sheet, [0, 0, 50], [1, 0, 0], [2, 5, 10], 1).angles).toEqual([null, null, null]);
    expect(run(wedge(60), edgeLine(), false, '')).toBeNull();
  });

  it('a curved edge: round the bicone the stations hold as on a straight one, and the whole edge too', () => {
    const SEG = 192;
    const m = bicone(30, 8, 5, SEG, 16);
    const want = deg(Math.atan(8 / 30)) + deg(Math.atan(5 / 30));
    const rim: Vec3[] = Array.from({ length: SEG }, (_, j) => [m.positions[3 * (m.rim + j)], m.positions[3 * (m.rim + j) + 1], m.positions[3 * (m.rim + j) + 2]]);
    const r = run(m, rim, true)!;
    const values = r.stations.map((s) => s.surface_average[2]);
    expect(values.every((v) => v !== null)).toBe(true);
    const off = values.map((v) => v! - want);
    expect(Math.max(...off.map(Math.abs))).toBeLessThanOrEqual(0.5);
    // no drift with the curvature: the spread no larger than on the straight wedge's facets allow
    const mean = off.reduce((a, b) => a + b, 0) / off.length;
    expect(Math.abs(mean)).toBeLessThanOrEqual(0.25);
    // the whole closed edge as one stretch
    const all = edgeAngleMeans(r);
    for (let i = 0; i < 3; i++) expect(Math.abs(all.surface_average[i].mean! - want)).toBeLessThanOrEqual(0.5);
  });

  it('a rigid movement changes nothing; the station again gives the same value and its two sides', () => {
    const f = rigid([1, -2, 0.7], 61, [40, 15, -90]);
    const a = run(wedge(60), edgeLine(), false)!;
    const moved = mapped(wedge(60), f);
    const b = run(moved, edgeLine(0, f), false)!;
    a.stations.forEach((s, k) => {
      if (!s.point || Math.abs(s.point[0]) > 7) return;
      s.surface_average.forEach((x, i) => expect(Math.abs(b.stations[k].surface_average[i]! - x!)).toBeLessThanOrEqual(0.05));
    });
    const k = 8;
    const input = { positions: moved.positions, index: moved.index, points: edgeLine(0, f), closed: false, unit: 'mm', meanEdge: meanEdge(moved) };
    const normal = runSync(edgeSectionsSteps(input, 10))!.stations[k].normal;
    let last = 0;
    b.distances.forEach((d, i) => {
      const again = surfaceAverageStation(input, normal, b.stations[k].point!, d!)!;
      expect(again.angles[0]).toBeCloseTo(b.stations[k].surface_average[i]!, 6);
      expect(again.faces![0].other.length).toBeGreaterThan(0);
      // the further, the more
      expect(again.faces![0].one.length).toBeGreaterThan(last);
      last = again.faces![0].one.length;
    });
  });

  it('the distances follow the unit', () => {
    const cm = mapped(wedge(60), (p) => [p[0] / 10, p[1] / 10, p[2] / 10]);
    const r = run(cm, edgeLine(0, (p) => [p[0] / 10, p[1] / 10, p[2] / 10]), false, 'cm', 10)!;
    expect(r.distances.map((d) => Math.round(d! * 100) / 100)).toEqual([0.2, 0.5, 1]);
    for (const a of r.stations[8].surface_average) expect(Math.abs(a! - 60)).toBeLessThanOrEqual(0.05);
  });
});

describe('the slab of the surface average', () => {
  const by = (m: Mesh, x: number, y: number, z: number): Mesh => mapped(m, (p) => [p[0] * x, p[1] * y, p[2] * z]);
  /** Every station again, with a slab of this many mm. */
  const inSlab = (m: Mesh, slab: number): Array<Array<number | null>> => {
    const input = { positions: m.positions, index: m.index, points: edgeLine(), closed: false, unit: 'mm', meanEdge: meanEdge(m) };
    return runSync(edgeSectionsSteps(input, 10))!.stations.map((s) => surfaceAverageAt(input, s.edge!, s.normal!, [2, 5, 10], slab).angles);
  };

  it('is 1 mm, or two mean edges of the mesh where that is more', () => {
    expect([SURFACE_SLAB_MM, SLAB_MIN_EDGES]).toEqual([1, 2]);
    expect([0.1, 0.5, 0.75, 1.5].map(surfaceSlabMm)).toEqual([1, 1, 1.5, 3]);
  });

  it('a mean edge up to 0.5 mm: 1 mm, and the angles of a slab of 1 mm to the last digit', () => {
    const fine = by(wedge(60, 16, 25), 0.4, 1, 1);
    expect(meanEdge(fine)).toBeLessThanOrEqual(0.5);
    const r = run(fine, edgeLine(), false)!;
    expect(r.slab_mm).toBe(1);
    expect(r.stations.map((s) => s.surface_average)).toEqual(inSlab(fine, 1));
  });

  it('a mean edge of 1.5 mm: 3 mm, and no station empty that a slab of 1 mm leaves empty', () => {
    // rows wider along the edge than across it, so that a slab of 1 mm falls between the centres of some
    const wide = by(wedge(60, 20, 15, 0.75), 1.8, 1, 1), k = 1.5 / meanEdge(wide);
    const mesh = by(wide, k, k, k);
    expect(meanEdge(mesh)).toBeCloseTo(1.5, 5);
    const r = run(mesh, edgeLine(), false)!;
    expect(r.slab_mm).toBeCloseTo(3, 5);
    expect(inSlab(mesh, SURFACE_SLAB_MM).some((a) => a[0] === null)).toBe(true);
    expect(r.stations.length).toBeGreaterThanOrEqual(16);
    for (const s of r.stations) for (const a of s.surface_average) expect(Math.abs(a! - 60)).toBeLessThanOrEqual(0.05);
    // the station again, by itself: the same slab
    const input = { positions: mesh.positions, index: mesh.index, points: edgeLine(), closed: false, unit: 'mm', meanEdge: meanEdge(mesh) };
    const normal = runSync(edgeSectionsSteps(input, 10))!.stations[8].normal;
    expect(surfaceAverageStation(input, normal, r.stations[8].point!, 5)!.angles[0]).toBeCloseTo(r.stations[8].surface_average[1]!, 6);
  });
});

describe('a mesh too coarse for the surface average', () => {
  it('is one whose slab was made thicker, in mm whatever the unit', () => {
    expect(coarseMeshMm(0.5, 'mm')).toBeNull();
    expect(coarseMeshMm(0.51, 'mm')).toBe(0.51);
    expect(coarseMeshMm(0.25, 'cm')).toBeCloseTo(2.5, 9);
    expect(coarseMeshMm(0.0004, 'm')).toBeNull();
    // without a unit nothing is measured
    expect(coarseMeshMm(5, '')).toBeNull();
  });

  it('leaves stations with a side empty at a small distance even in the thicker slab, which a fine mesh does not', () => {
    // (its centres lie a third of a row off the edge: none within 2 mm of it, some within 10 mm)
    const coarse = wedge(60, 24, 15, 12);
    const r = run(coarse, edgeLine(), false)!;
    expect(coarseMeshMm(meanEdge(coarse), 'mm')).not.toBeNull();
    expect(r.slab_mm).toBeCloseTo(2 * meanEdge(coarse), 9);
    const inner = r.stations.filter((s) => s.point);
    expect(inner.length).toBeGreaterThan(10);
    expect(inner.some((s) => s.surface_average[0] === null)).toBe(true);
    expect(run(wedge(60), edgeLine(), false)!.stations.filter((s) => s.point && Math.abs(s.point[0]) <= 7).every((s) => s.surface_average[0] !== null)).toBe(true);
  });
});
