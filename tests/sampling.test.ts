import { describe, expect, it } from 'vitest';
import { EDGE_ANGLE_METHODS, edgeAngles, type EdgeAngleResult } from '../src/compute/edgeAngle';
import { EPA_METHODS, FLAKE_ANGLES, flakeAngles, flakeWalksSteps, type FlakeResult } from '../src/compute/flake';
import { surfaceMeasures } from '../src/compute/measure';
import { expectedSweepRows, projectAnglesSteps, type ProjectAngles } from '../src/compute/projectAngles';
import { allPcts, parsePct, SAMPLING_MAX_VALUES, specimenSize, SWEEP_MAX_VALUES, sweepCount, sweepValues, tooCoarseFor } from '../src/compute/sampling';
import { runSync } from '../src/compute/steps';
import { technologicalFrame } from '../src/compute/technologicalFrame';
import { edgeLabels } from '../src/compute/workingEdge';
import { addCurve, addSamplingValue, addWorkingEdge, removeSamplingValue, setCurveAttribute, setCurveEdgeAngle, setSamplingSweep, setSharpEdge } from '../src/core/actions';
import { fmtPct } from '../src/core/format';
import { parseProjectFile, parseSampling, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import { defaultSampling, SAMPLING_KINDS, type Vec3 } from '../src/core/types';
import { edgeAngleMeansCsv, edgeAnglesCsv, edgeAngleSweepCsv, edgeSharpCsv, flakeAnglesCsv } from '../src/io/csv';
import { bicone, box, extrudedProfile, facesFacing, flakeT1, mapped, sphere, T1, type Mesh } from './meshes';

const plain = { excelBom: false };
const table = (text: string): Array<Record<string, string>> => {
  const [head, ...rows] = text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
};
const headOf = (text: string): string => text.split('\n')[0];
const sizeOf = (m: Mesh): number | null => specimenSize(surfaceMeasures(m.positions, m.index).volume);

const SEGMENTS = 96;
const core = () => bicone(30, 8, 5, SEGMENTS, 12);
const rimOf = (m: Mesh & { rim: number }): Vec3[] => Array.from({ length: SEGMENTS }, (_, j) => [m.positions[3 * (m.rim + j)], m.positions[3 * (m.rim + j) + 1], m.positions[3 * (m.rim + j) + 2]]);

/** A section walked 20 from its corner, along Y toward the one face and along Z toward the other. */
const WALKS: Pick<FlakeResult, 'walks' | 'walksEmpty'> = { walks: { lineDir: [0, 0, 1], epa: [[0, 0, 0], [0, 20, 0]], bulb: [[0, 0, 0], [0, 0, -20]] }, walksEmpty: null };

describe('the size S', () => {
  it('the cube root of the volume: a cube\'s side, a sphere\'s radius times the cube root of 4π/3', () => {
    expect(sizeOf(box([20, 20, 20], 2))).toBeCloseTo(20, 4);
    const subdivided = sizeOf(sphere(10, 4))!, want = 10 * Math.cbrt((4 / 3) * Math.PI);
    expect(subdivided).toBeLessThan(want);
    expect(subdivided / want).toBeGreaterThan(0.998);
    // ten times as large: ten times S
    expect(sizeOf(box([200, 200, 200], 2))! / sizeOf(box([20, 20, 20], 2))!).toBeCloseTo(10, 4);
  });

  it('an open mesh has none, and nothing is measured on it, with the reason', () => {
    const open = box([20, 20, 20], 4, ['+z']);
    expect(surfaceMeasures(open.positions, open.index).volume).toBeNull();
    expect(sizeOf(open)).toBeNull();
    const r = edgeAngles({ positions: open.positions, index: open.index, points: Array.from({ length: 21 }, (_, i): Vec3 => [i - 10, 10, -10]), closed: false, unit: 'mm', meanEdge: 5, size: null, pcts: [5, 10] })!;
    expect(r.empty).toBe('not_closed');
    expect(r.distances).toEqual([null, null]);
    for (const s of r.stations) for (const m of EDGE_ANGLE_METHODS) expect(s[m]).toEqual([null, null]);
    const flake = flakeAngles(WALKS, null, 'mm', { epa: [5], bulb: [5] });
    for (const k of FLAKE_ANGLES) {
      for (const m of EPA_METHODS) expect(flake[k][m]).toEqual([null]);
      expect(Object.values(flake[k].reasons[0])).toEqual(['not_closed', 'not_closed']);
    }
  });
});

describe('the same shape at another size', () => {
  /** How far two sizes of one shape may be apart at one percentage: the step, the smoothing, the chord and the slab stay in millimetres. */
  const TOLERANCE_DEG = 1;
  const PCTS = [10, 20, 30];

  /** The largest difference of a method between the stations of the small one and those at the same place of the large one, how many have it in one only, and the spread of its angles. */
  function compare(a: EdgeAngleResult, b: EdgeAngleResult, method: (typeof EDGE_ANGLE_METHODS)[number]): { compared: number; unlike: number; worst: number; spread: number } {
    let compared = 0, unlike = 0, worst = 0, lo = Infinity, hi = -Infinity;
    for (const s of a.stations) {
      const at = s.position / a.length;
      const t = b.stations.reduce((x, y) => (Math.abs(y.position / b.length - at) < Math.abs(x.position / b.length - at) ? y : x));
      PCTS.forEach((_, i) => {
        const x = s[method][i], y = t[method][i];
        if ((x === null) !== (y === null)) unlike++;
        if (x === null || y === null) return;
        worst = Math.max(worst, Math.abs(x - y));
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
        compared++;
      });
    }
    return { compared, unlike, worst, spread: hi - lo };
  }

  it('edge angles: a model and the same ten times as large agree at the same percentages, station by station, by each method', () => {
    // a wedge with curved faces, thicker toward one end: its angle differs along the edge and with the distance. Its triangles are 0.1 mm
    // along the edge, so that at ten times the size the surface average's slab (1 mm) still has triangles in it
    const W = 8, L = 20;
    const upper = Array.from({ length: 80 }, (_, i): [number, number] => [((i + 1) * L) / 80, 5 * (1 - (1 - (i + 1) / 80) ** 4)]);
    const profile: Array<[number, number]> = [[0, 0], ...upper, ...upper.map(([y, z]): [number, number] => [y, -0.6 * z]).reverse()];
    const small = mapped(extrudedProfile(profile, W, 0.1), (p) => [p[0], p[1], p[2] * (1 + (0.4 * p[0]) / W)]);
    const large = mapped(small, (p) => [p[0] * 10, p[1] * 10, p[2] * 10]);
    const edge = (k: number): Vec3[] => Array.from({ length: 2 * W + 1 }, (_, j) => [k * (j - W), 0, 0]);
    const run = (m: Mesh, k: number, size = sizeOf(m)) => edgeAngles({ positions: m.positions, index: m.index, points: edge(k), closed: false, unit: 'mm', meanEdge: surfaceMeasures(m.positions, m.index).meanEdge, size, pcts: PCTS })!;
    const a = run(small, 1), b = run(large, 10);
    b.distances.forEach((d, i) => expect(d! / a.distances[i]!).toBeCloseTo(10, 4));
    const got = Object.fromEntries(EDGE_ANGLE_METHODS.map((m) => [m, compare(a, b, m)]));
    const millimetres = run(large, 10, sizeOf(small));
    for (const m of EDGE_ANGLE_METHODS) {
      expect(got[m].compared, m).toBeGreaterThanOrEqual(45);
      expect(got[m].unlike, m).toBe(0);
      expect(got[m].worst, m).toBeLessThan(TOLERANCE_DEG);
      expect(got[m].spread, m).toBeGreaterThan(20);
      // at the small one's millimetres the large one is another matter
      expect(compare(a, millimetres, m).worst, m).toBeGreaterThan(5 * TOLERANCE_DEG);
    }
  });

  it('a flake\'s EPA and bulb angle: the same at ten times the size', () => {
    const of = (k: number) => {
      const m = mapped(flakeT1(), (p) => [p[0] * k, p[1] * k, p[2] * k]);
      const P = T1.P.map((x) => x * k) as Vec3, A = T1.A.map((x) => x * k) as Vec3;
      const { meanEdge } = surfaceMeasures(m.positions, m.index);
      const fr = technologicalFrame({ positions: m.positions, index: m.index, meanEdge }, P, A);
      if (!fr.ok) throw new Error('no frame');
      const e: Vec3 = [T1.E[0] - T1.P[0], T1.E[1] - T1.P[1], T1.E[2] - T1.P[2]];
      const l = Math.hypot(...e);
      // the platform: the faces that look away from the body, across the line from P to E
      const w = runSync(flakeWalksSteps({ positions: m.positions, index: m.index, matrix: fr.matrix, P, platformFaces: facesFacing(m, [0, -e[2] / l, e[1] / l], 0.9), unit: 'mm', meanEdge }));
      return flakeAngles(w, sizeOf(m), 'mm', { epa: [2, 5, 10], bulb: [2, 5, 10] });
    };
    const a = of(1), b = of(10);
    let compared = 0;
    for (const k of FLAKE_ANGLES)
      for (const m of EPA_METHODS)
        a[k][m].forEach((x, i) => {
          expect(x, `${k} ${m}`).not.toBeNull();
          expect(Math.abs(x! - b[k][m][i]!)).toBeLessThan(TOLERANCE_DEG);
          compared++;
        });
    expect(compared).toBe(12);
  });
});

describe('the values', () => {
  it('a percentage: over 0, at most 100, two decimals, the decimal comma too', () => {
    expect([0, -1, 100.01, NaN, 'x', '', null, 0.001].map(parsePct)).toEqual(new Array(8).fill(null));
    expect([100, 0.01, 2.345, '2,5', ' 7 '].map(parsePct)).toEqual([100, 0.01, 2.35, 2.5, 7]);
    expect([2, 2.5, 12.25].map(fmtPct)).toEqual(['2 %', '2.5 %', '12.25 %']);
  });

  it('a sweep: from its start to its end by its step, two decimals; none when too long, off, or ending before it starts', () => {
    const on = (start: number, end: number, step: number) => ({ on: true, start, end, step });
    expect(sweepValues(on(2, 30, 2))).toEqual([2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]);
    // the end only where a step lands on it
    expect(sweepValues(on(1, 2, 0.3))).toEqual([1, 1.3, 1.6, 1.9]);
    expect(sweepValues(on(0.1, 0.7, 0.1))).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
    expect(sweepValues(on(5, 5, 1))).toEqual([5]);
    expect(sweepValues(on(1, SWEEP_MAX_VALUES, 1))).toHaveLength(50);
    expect(sweepCount(on(1, SWEEP_MAX_VALUES + 1, 1))).toBe(51);
    expect(sweepValues(on(1, SWEEP_MAX_VALUES + 1, 1))).toEqual([]);
    expect(sweepCount(on(10, 5, 1))).toBe(0);
    expect(sweepValues(on(10, 5, 1))).toEqual([]);
    expect(sweepValues({ ...on(2, 30, 2), on: false })).toEqual([]);
    expect(allPcts({ values: [3, 4], sweep: on(2, 6, 2) })).toEqual([2, 3, 4, 6]);
  });

  it('a distance under three mean edge lengths is too short for the mesh', () => {
    expect(tooCoarseFor(0.89, 0.3)).toBe(true);
    expect(tooCoarseFor(0.91, 0.3)).toBe(false);
  });
});

describe('the settings as data', () => {
  it('nothing to begin with; each of the three has its own; in order, each once, four at most', () => {
    const s = new ProjectStore(emptyProject());
    for (const k of SAMPLING_KINDS) expect(s.state.sampling[k]).toEqual({ values: [], sweep: { on: false, start: 2, end: 30, step: 2 } });
    expect([10, 5, 5, 0, 101, 2.5].map((v) => addSamplingValue(s, 'edge', v))).toEqual([true, true, true, false, false, true]);
    expect(s.state.sampling.edge.values).toEqual([2.5, 5, 10]);
    expect(addSamplingValue(s, 'edge', 20)).toBe(true);
    expect(s.state.sampling.edge.values).toHaveLength(SAMPLING_MAX_VALUES);
    expect(addSamplingValue(s, 'edge', 30)).toBe(false);
    expect(s.state.sampling.epa.values).toEqual([]);
    expect(addSamplingValue(s, 'epa', 30)).toBe(true);
    expect(s.state.sampling.bulb.values).toEqual([]);
  });

  it('adding, deleting and the sweep are undone and redone one by one', () => {
    const s = new ProjectStore(emptyProject());
    addSamplingValue(s, 'epa', 3);
    addSamplingValue(s, 'epa', 6);
    removeSamplingValue(s, 'epa', 3);
    setSamplingSweep(s, 'epa', { on: true });
    setSamplingSweep(s, 'epa', { end: 12.345, step: 0 });
    // (a value that cannot be leaves what was)
    expect(s.state.sampling.epa).toEqual({ values: [6], sweep: { on: true, start: 2, end: 12.35, step: 2 } });
    s.history.undo();
    expect(s.state.sampling.epa.sweep).toEqual({ on: true, start: 2, end: 30, step: 2 });
    s.history.undo();
    expect(s.state.sampling.epa.sweep.on).toBe(false);
    s.history.undo();
    expect(s.state.sampling.epa.values).toEqual([3, 6]);
    s.history.undo();
    s.history.undo();
    expect(s.state.sampling).toEqual(defaultSampling());
    for (let i = 0; i < 5; i++) s.history.redo();
    expect(s.state.sampling.epa).toEqual({ values: [6], sweep: { on: true, start: 2, end: 12.35, step: 2 } });
  });

  it('kept in the project file; a file without them has none; what cannot be is left out', () => {
    const s = new ProjectStore(emptyProject());
    addSamplingValue(s, 'edge', 2.5);
    setSamplingSweep(s, 'bulb', { on: true, start: 1, end: 5, step: 0.5 });
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, 'test')));
    expect(file.sampling).toEqual(s.state.sampling);
    expect(parseProjectFile(file).sampling).toEqual(s.state.sampling);
    delete file.sampling;
    expect(parseProjectFile(file).sampling).toEqual(defaultSampling());
    expect(parseSampling({ edge: { values: [10, 'x', 10, 0, 300, 2, 4, 6, 8], sweep: { on: 'yes', start: -1, end: 20 } } }).edge).toEqual({ values: [2, 4, 6, 8], sweep: { on: false, start: 2, end: 20, step: 2 } });
    expect(parseSampling('x')).toEqual(defaultSampling());
  });
});

describe('which curves are measured', () => {
  /** A bicone as a specimen of this type, its rim drawn three times over, as curves of these types. */
  function specimen(type: 'core' | 'flake' | 'generic', types: string[]): { store: ProjectStore; mesh: { positions: Float32Array; index: Uint32Array; offset: Vec3 } } {
    const m = core(), points = rimOf(m);
    const store = new ProjectStore(emptyProject());
    Object.assign(store.state.specimen, { id: 'K1', type, unit: 'mm' });
    for (const t of types) addCurve(store, { anchors: [points[0], points[32], points[64]], points, anchorIndex: [0, 32, 64], closed: true, attributes: { type: t } });
    addSamplingValue(store, 'edge', 10);
    return { store, mesh: { positions: m.positions, index: m.index, offset: [0, 0, 0] } };
  }

  it('by themselves a core\'s edge, a flake\'s edge, and none of a generic specimen; a box ticked and cleared, undone and redone', () => {
    const types = ['core_edge', 'edge', 'scar_boundary'];
    for (const [type, own] of [['core', ['C1']], ['flake', ['C1', 'C2']], ['generic', []]] as const) {
      const { store, mesh } = specimen(type, types);
      const measured = () => runSync(projectAnglesSteps(store.state, mesh)).values.edge.map((r) => store.curve(r.curveId)!.label);
      expect(measured()).toEqual(own);
      const [first, , third] = store.state.curves;
      setCurveEdgeAngle(store, third.id, true);
      expect(measured()).toEqual([...own, 'C3']);
      store.history.undo();
      expect(measured()).toEqual(own);
      store.history.redo();
      expect(measured()).toEqual([...own, 'C3']);
      setCurveEdgeAngle(store, third.id, false);
      setCurveEdgeAngle(store, first.id, false);
      expect(measured()).toEqual(own.filter((l) => l !== 'C1'));
      store.history.undo();
      expect(measured()).toEqual(own);
      store.history.undo();
      expect(measured()).toEqual([...own, 'C3']);
    }
  });

  it('a generic specimen: angles as a core\'s and their rows in the tables, no working edge and no sharp edge', () => {
    const { store, mesh } = specimen('generic', ['my rim']);
    const c = store.state.curves[0];
    setCurveEdgeAngle(store, c.id, true);
    setSamplingSweep(store, 'edge', { on: true, start: 5, end: 15, step: 5 });
    setSharpEdge(store, { distance_pct: 10, threshold: 60 });
    const got = runSync(projectAnglesSteps(store.state, mesh));
    const asCore = specimen('core', ['core_edge']);
    expect(got.values.edge[0].stations).toEqual(runSync(projectAnglesSteps(asCore.store.state, asCore.mesh)).values.edge[0].stations);
    expect(got.values.flake).toBeNull();
    const n = got.values.edge[0].stations.length;
    expect(n).toBeGreaterThan(150);
    const rows = table(edgeAnglesCsv(store.state, got.values.edge, plain));
    expect(rows).toHaveLength(3 * n);
    expect(rows.every((r) => r.curve_type === 'my rim' && r.working_edge === '' && r.angle_deg !== '')).toBe(true);
    expect(table(edgeAngleMeansCsv(store.state, got.values.edge, plain)).map((r) => [r.curve_id, r.working_edge, r.method])).toEqual(EDGE_ANGLE_METHODS.map((m) => ['C1', '', m]));
    expect(table(edgeAngleSweepCsv(store.state, got.sweep.edge, plain))).toHaveLength(3 * 3 * n);
    expect(expectedSweepRows(store.state, got.values.edge)).toEqual({ edge: 3 * 3 * n, flake: 0 });
    expect(addWorkingEdge(store, { curveId: c.id, start: c.points[0], end: c.points[24] }).refused).toEqual({ reason: 'not_measured' });
    expect(edgeLabels(store.state)(c.id, 3)).toBe('');
    expect(table(edgeSharpCsv(store.state, got.values.edge, plain))).toEqual([]);
  });
});

describe('the tables', () => {
  /** A core with its edge all round, measured at the values added and at a sweep that has them among its own. */
  function measured(): { store: ProjectStore; angles: ProjectAngles; size: number } {
    const m = core();
    const store = new ProjectStore(emptyProject());
    Object.assign(store.state.specimen, { id: 'K1', type: 'core', unit: 'mm' });
    const points = rimOf(m);
    addCurve(store, { anchors: [points[0], points[32], points[64]], points, anchorIndex: [0, 32, 64], closed: true, attributes: { type: 'core_edge' } });
    addSamplingValue(store, 'edge', 10);
    addSamplingValue(store, 'edge', 20);
    setSamplingSweep(store, 'edge', { on: true, start: 5, end: 25, step: 5 });
    return { store, angles: runSync(projectAnglesSteps(store.state, { positions: m.positions, index: m.index, offset: [0, 0, 0] })), size: sizeOf(m)! };
  }
  const { store, angles, size } = measured();
  const st = store.state;

  it('edge_angles.csv and edge_angle_sweep.csv: the values added in the one, the sweep\'s in the other, the percentage before its distance', () => {
    const a = edgeAnglesCsv(st, angles.values.edge, plain), b = edgeAngleSweepCsv(st, angles.sweep.edge, plain);
    expect(headOf(a)).toBe('specimen_id,curve_id,curve_type,station,position,distance_pct,distance,method,angle_deg,working_edge');
    expect(headOf(b)).toBe('specimen_id,curve_id,curve_type,station,position,distance_pct,distance,method,angle_deg');
    expect([...new Set(table(a).map((r) => r.distance_pct))]).toEqual(['10', '20']);
    expect([...new Set(table(b).map((r) => r.distance_pct))]).toEqual(['5', '10', '15', '20', '25']);
    for (const r of table(b)) expect(Number(r.distance)).toBeCloseTo((Number(r.distance_pct) / 100) * size, 3);
    // as many rows as the dialog says beforehand: stations × distances × methods
    const { stations } = angles.values.edge[0];
    expect(table(b)).toHaveLength(stations.length * 5 * 3);
    expect(expectedSweepRows(st, angles.values.edge)).toEqual({ edge: stations.length * 5 * 3, flake: 0 });
    const guess = expectedSweepRows(st, []).edge;
    expect(Math.abs(guess - stations.length * 15) / guess).toBeLessThan(0.02);
    // what both have is the same
    const key = (r: Record<string, string>) => [r.station, r.distance_pct, r.method, r.angle_deg].join();
    const sweep = new Set(table(b).map(key));
    expect(table(a).every((r) => sweep.has(key(r)))).toBe(true);
  });

  it('the example in R (docs/project-format.md): the sweep\'s means by specimen, method and percentage are the software\'s', () => {
    const groups = new Map<string, number[]>();
    for (const r of table(edgeAngleSweepCsv(st, angles.sweep.edge, plain))) {
      if (r.angle_deg === '') continue;
      const k = [r.specimen_id, r.method, r.distance_pct].join();
      groups.set(k, [...(groups.get(k) ?? []), Number(r.angle_deg)]);
    }
    const text = edgeAngleMeansCsv(st, angles.values.edge, plain);
    expect(headOf(text)).toBe('specimen_id,curve_id,working_edge,method,distance_pct,distance,mean_deg');
    const means = table(text);
    expect(means).toHaveLength(2 * 3);
    for (const r of means) {
      const v = groups.get([r.specimen_id, r.method, r.distance_pct].join())!;
      expect(Math.abs(v.reduce((s, x) => s + x, 0) / v.length - Number(r.mean_deg))).toBeLessThanOrEqual(1e-9);
    }
  });

  it('flake_angles.csv: EPA and bulb angle, a row for each distance and method; a core has none', () => {
    const f = flakeAngles(WALKS, 50, 'mm', { epa: [4, 10], bulb: [4] });
    const flake = new ProjectStore(emptyProject());
    Object.assign(flake.state.specimen, { id: 'F1', type: 'flake', unit: 'mm' });
    const text = flakeAnglesCsv(flake.state, f, plain);
    expect(headOf(text)).toBe('specimen_id,angle,method,distance_pct,distance,angle_deg');
    expect(table(text).map((r) => [r.angle, r.method, r.distance_pct, r.distance])).toEqual([
      ['epa', 'three_points', '4', '2'], ['epa', 'two_lines', '4', '2'], ['epa', 'three_points', '10', '5'], ['epa', 'two_lines', '10', '5'],
      ['bulb', 'three_points', '4', '2'], ['bulb', 'two_lines', '4', '2'],
    ]);
    expect(flakeAnglesCsv(flake.state, null, plain).trim()).toBe(headOf(text));
    expect(angles.values.flake).toBeNull();
    expect(angles.sweep.flake).toBeNull();
  });

  it('edge_sharp.csv: judged at a percentage; its value deleted, nothing is judged until another is chosen', () => {
    const flake = new ProjectStore(structuredClone(st));
    flake.state.specimen.type = 'flake';
    flake.state.curves[0].attributes.type = 'edge';
    setSharpEdge(flake, { distance_pct: 10, threshold: 60 });
    const text = () => edgeSharpCsv(flake.state, angles.values.edge, plain);
    expect(headOf(text())).toBe('specimen_id,curve_id,method,distance_pct,distance,threshold_deg,segment,start_position,end_position,length,working_edge');
    const [row] = table(text());
    expect([row.method, row.distance_pct, row.threshold_deg]).toEqual(['three_points', '10', '60']);
    expect(Number(row.distance)).toBeCloseTo(size / 10, 3);
    removeSamplingValue(flake, 'edge', 10);
    const left = angles.values.edge.map((r) => ({ ...r, pcts: [20], distances: [r.distances[1]], stations: r.stations.map((s) => ({ ...s, three_points: [s.three_points[1]], two_lines: [s.two_lines[1]], surface_average: [s.surface_average[1]] })) }));
    expect(table(edgeSharpCsv(flake.state, left, plain))).toEqual([]);
    // the rule itself stands: the value back, it judges again
    expect(flake.state.sharpEdge).toEqual({ method: 'three_points', distance_pct: 10, threshold: 60 });
    flake.history.undo();
    expect(table(text())).toHaveLength(1);
  });

  it('the means of a flake\'s working edges, and of the curve\'s stations on none', () => {
    const flake = new ProjectStore(structuredClone(st));
    flake.state.specimen.type = 'flake';
    flake.state.curves[0].attributes.type = 'edge';
    const c = flake.state.curves[0];
    addWorkingEdge(flake, { curveId: c.id, start: c.points[0], end: c.points[24] });
    const means = () => table(edgeAngleMeansCsv(flake.state, angles.values.edge, plain));
    expect(means().map((r) => r.working_edge)).toEqual(new Array(6).fill('E1'));
    // a curve of another type, measured all the same: its angles alone, the whole of it
    setCurveAttribute(flake, c.id, 'type', 'scar_boundary');
    setCurveEdgeAngle(flake, c.id, true);
    expect(means().map((r) => r.working_edge)).toEqual(new Array(6).fill(''));
    expect(table(edgeAnglesCsv(flake.state, angles.values.edge, plain)).every((r) => r.working_edge === '' && r.curve_type === 'scar_boundary')).toBe(true);
  });
});
