import { describe, expect, it } from 'vitest';
import { EDGE_ANGLE_METHODS, edgeAngleMeans, edgeAngles, type EdgeAngleMethod, type EdgeAngleStation } from '../src/compute/edgeAngle';
import { buildEdges } from '../src/compute/meshGeometry';
import { workingEdgeDetails } from '../src/compute/workingEdge';
import { addCurve, addWorkingEdge } from '../src/core/actions';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { edgeAngleMeansCsv, edgeAnglesCsv, workingEdgesCsv } from '../src/io/csv';
import { mapped, retouchPrism, type Mesh } from './meshes';

/** Stations with known angles (null: none at that distance), as `three_points` and `two_lines` by distance (2, 5, 10 mm). */
const station = (three_points: Array<number | null>, two_lines: Array<number | null>): Pick<EdgeAngleStation, EdgeAngleMethod> => ({ three_points, two_lines, surface_average: [null, null, null] });
const STATIONS = [station([10, 20, null], [12, null, null]), station([20, null, null], [14, null, null]), station([30, 40, null], [null, null, null]), station([null, 60, null], [16, null, null])];

describe('mean edge angles', () => {
  it('all the stations: the plain mean of those with a value, the sample SD, how many', () => {
    const m = edgeAngleMeans({ pcts: [2, 5, 10], stations: STATIONS });
    expect(m.three_points).toEqual([
      { mean: 20, sd: 10, n: 3 },
      { mean: 40, sd: 20, n: 3 },
      { mean: null, sd: null, n: 0 },
    ]);
    expect(m.two_lines).toEqual([
      { mean: 14, sd: 2, n: 3 },
      { mean: null, sd: null, n: 0 },
      { mean: null, sd: null, n: 0 },
    ]);
  });

  it('the stations in scope only; one value has no SD; none in scope, nothing', () => {
    const m = edgeAngleMeans({ pcts: [2, 5, 10], stations: STATIONS }, [0, 2]);
    expect(m.three_points[0].mean).toBe(20);
    expect(m.three_points[0].sd).toBeCloseTo(Math.SQRT2 * 10, 12);
    expect(m.three_points[0].n).toBe(2);
    expect(m.three_points[1]).toMatchObject({ mean: 30, n: 2 });
    expect(m.two_lines[0]).toEqual({ mean: 12, sd: null, n: 1 });
    const none = edgeAngleMeans({ pcts: [2, 5, 10], stations: STATIONS }, []);
    expect([...none.three_points, ...none.two_lines].every((x) => x.mean === null && x.sd === null && x.n === 0)).toBe(true);
  });
});

function meanEdgeOf(m: Mesh): number {
  const e = buildEdges(m.index, m.positions.length / 3);
  let s = 0;
  for (let i = 0; i < e.v0.length; i++) {
    const a = 3 * e.v0[i], b = 3 * e.v1[i];
    s += Math.hypot(m.positions[a] - m.positions[b], m.positions[a + 1] - m.positions[b + 1], m.positions[a + 2] - m.positions[b + 2]);
  }
  return s / e.v0.length;
}

/** A table of CSV text (no quoted cells in these files) by column name. */
const table = (text: string): Array<Record<string, string>> => {
  const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
};

describe('edge_angle_means.csv: the means are those of edge_angles.csv grouped by curve, working edge, method and distance', () => {
  // T7 bent and widened along its length, so the angles change from station to station
  const bend = (p: Vec3): Vec3 => [p[0] * (1 + 0.012 * p[1]) + 0.002 * p[1] * p[1], p[1], p[2] * (1 + 0.006 * p[1])];
  const mesh = mapped(retouchPrism('unifacial'), bend);
  const edge = Array.from({ length: 61 }, (_, i) => bend([4, 5 + i / 2, 0]));
  const result = edgeAngles({ positions: mesh.positions, index: mesh.index, points: edge, closed: false, unit: 'mm', meanEdge: meanEdgeOf(mesh), size: 25, pcts: [8, 20, 40] })!;

  const check = (edges: Array<[Vec3, Vec3]>) => {
    const store = new ProjectStore(emptyProject());
    store.state.specimen.type = 'flake';
    store.state.specimen.id = 'T7';
    const c = addCurve(store, { anchors: [edge[0], edge[60]], points: edge, anchorIndex: [0, 60], closed: false, attributes: { type: 'edge' } });
    for (const [start, end] of edges) expect(addWorkingEdge(store, { curveId: c.id, start, end }).refused).toBeNull();
    const curves = [{ curveId: c.id, ...result }];
    const rows = workingEdgeDetails({ curves: [{ id: c.id, points: edge, closed: false, stations: result.stations, sharp: null }], edges: store.state.workingEdges, unit: 'mm', retouch: null, volume: null }).map((d) => d.row);
    const angles = table(edgeAnglesCsv(store.state, curves, { excelBom: false }));
    const edgesCsv = table(workingEdgesCsv(store.state, rows, curves, { excelBom: false }));
    expect(edgesCsv.length).toBe(Math.max(1, edges.length));
    // (the means have a file of their own)
    expect(Object.keys(edgesCsv[0]).some((k) => k.startsWith('edge_angle'))).toBe(false);
    const means = table(edgeAngleMeansCsv(store.state, rows, curves, { excelBom: false }));
    expect(means.length).toBe(edgesCsv.length * EDGE_ANGLE_METHODS.length * 3);
    let compared = 0;
    const methods = new Set<string>();
    for (const row of means) {
      // in R: aggregate(angle_deg ~ curve_id + working_edge + method + distance_pct, edge_angles, mean)
      const values = angles.filter((a) => a.curve_id === row.curve_id && a.working_edge === row.working_edge && a.method === row.method && a.distance_pct === row.distance_pct && a.angle_deg !== '').map((a) => Number(a.angle_deg));
      expect(Number(row.distance)).toBe((Number(row.distance_pct) / 100) * 25);
      if (!values.length) {
        expect(row.mean_deg).toBe('');
        continue;
      }
      const mean = values.reduce((s, v) => s + v, 0) / values.length;
      expect(Math.abs(Number(row.mean_deg) - mean)).toBeLessThanOrEqual(1e-9);
      compared++;
      methods.add(row.method);
    }
    expect([...methods]).toEqual([...EDGE_ANGLE_METHODS]);
    return { compared, edgesCsv, means };
  };

  it('two working edges: each its own stations', () => {
    const { compared, edgesCsv, means } = check([
      [bend([4, 5, 0]), bend([4, 20, 0])],
      [bend([4, 20, 0]), bend([4, 35, 0])],
    ]);
    expect(edgesCsv.map((r) => r.working_edge)).toEqual(['E1', 'E2']);
    expect(compared).toBeGreaterThanOrEqual(8);
    // the angles do change along the edge: the two edges' means differ
    const of = (edge: string) => means.find((r) => r.working_edge === edge && r.method === 'three_points' && r.distance_pct === '8')!.mean_deg;
    expect(of('E1')).not.toBe(of('E2'));
  });

  it('no working edge: the whole curve, its row with working_edge empty', () => {
    const { compared, edgesCsv } = check([]);
    expect(edgesCsv.map((r) => r.working_edge)).toEqual(['']);
    expect(compared).toBeGreaterThanOrEqual(4);
  });
});
