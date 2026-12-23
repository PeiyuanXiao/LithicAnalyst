import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { vertexNormalsSteps } from '../src/compute/meshGeometry';
import { projectResultsSteps } from '../src/compute/projectResults';
import { edgeOnMeshSteps, edgePlaces, placePoints, type EdgeMesh, type EdgeOnMesh } from '../src/compute/edgeRing';
import { edgeSinuositySteps, edgeWaves, SINUOSITY_PARAMETERS, sinuosityAtPoints, sharpPlaces, type EdgeSinuosity } from '../src/compute/sinuosity';
import { runSync } from '../src/compute/steps';
import { addCurve, setCurveEdgeAngle, updateSpecimen } from '../src/core/actions';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { curveCsv, edgeSinuosityCsv } from '../src/io/csv';
import { numbers } from './drawing';
import { flakeT1, handaxe, mapped, moved, rigid, sphere, type Mesh } from './meshes';
import { bluntEdge, bluntLine, bluntMesh, exampleEdge } from './sinuosity/files';

const N = SINUOSITY_PARAMETERS.SINUOSITY_POINTS;
const TAU = 2 * Math.PI;
const ring = (at: (t: number) => Vec3, n = 2000): Vec3[] => Array.from({ length: n }, (_, i) => at((TAU * i) / n));
const circle = (z: (t: number) => number = () => 0) => ring((t) => [50 * Math.cos(t), 50 * Math.sin(t), z(t)]);
const onMesh = (m: Mesh, offset: Vec3 = [0, 0, 0]): EdgeMesh => ({ positions: m.positions, normals: runSync(vertexNormalsSteps(m.positions, m.index)), offset });
const measure = (points: Vec3[], mesh: EdgeMesh | null = null, closed = true): EdgeSinuosity => runSync(edgeSinuositySteps({ curves: [{ points }], closed }, mesh));
const values = (s: EdgeSinuosity) => [s.waviness!, s.roughness!, s.sharp!];

/** Within `by` of what is expected, one by one. */
const near = (got: readonly number[], want: readonly number[], by: number | readonly number[]) =>
  got.forEach((x, i) => expect(Math.abs(x - want[i]), `${i}: ${x}, not ${want[i]}`).toBeLessThan(typeof by === 'number' ? by : by[i]));

describe('waviness and roughness, against the reference script', () => {
  it('curves alone: every place is sharp', () => {
    const cases: Array<[string, Vec3[], number, number, number]> = [
      ['a circle', circle(), 0, 0, 100],
      ['six waves round it', circle((t) => 0.2 * Math.sin(6 * t)), 0.1264194, 0, 100],
      ['twelve', circle((t) => 0.2 * Math.sin(12 * t)), 0, 0.1237287, 100],
      ['an ellipse', ring((t) => [80 * Math.cos(t), 50 * Math.sin(t), 0]), 0.3670775, 0.0220332, 160],
      ['the example', exampleEdge(), 0.4527548, 0.1586813, 125.3257816],
    ];
    for (const [name, points, waviness, roughness, extent] of cases) {
      const s = measure(points);
      expect(s, name).toMatchObject({ empty: null, sharp: 100, stretches: [[0, N - 1]] });
      near([s.waviness!, s.roughness!, s.extent!], [waviness, roughness, extent], 1e-6);
    }
  });

  it('on a handaxe with a blunt stretch: only the sharp places count', () => {
    const s = measure(bluntEdge(), onMesh(bluntMesh()));
    near([...values(s), s.extent!], [0.9294097, 0.2782726, 88.9, 161.8724064], [1e-6, 1e-6, 1e-9, 1e-6]);
    // (as the stage asks for it, the normals weighted otherwise)
    near(values(s), [0.931, 0.275, 87], [0.01, 0.01, 3]);
    expect(sharpPlaces(s.stretches).reduce((x, y) => x + y, 0)).toBe(889);
    expect(s.empty).toBeNull();
    // with the blunt stretch in, as the curve alone
    near(values(measure(bluntEdge())), [0.9309211, 0.2867924, 100], 1e-6);
  });
});

describe('what the values do not depend on', () => {
  const edge = bluntEdge(), mesh = bluntMesh();
  const plain = measure(edge, onMesh(mesh));
  const same = (s: EdgeSinuosity, scale = 1) => {
    near(values(s), values(plain), [0.005, 0.005, 0.6]);
    expect(s.extent! / scale / plain.extent!).toBeCloseTo(1, 3);
  };

  it('where the curve starts and which way it goes', () => {
    for (const k of [1, 77, 200]) same(measure([...edge.slice(k), ...edge.slice(0, k)], onMesh(mesh)));
    same(measure([...edge].reverse(), onMesh(mesh)));
    const e = exampleEdge(), alone = values(measure(e));
    for (const k of [13, 400]) near(values(measure([...e.slice(k), ...e.slice(0, k)])), alone, 0.002);
    near(values(measure([...e].reverse())), alone, 0.002);
  });

  it('where the specimen lies and how it is turned', () => {
    const f = rigid([1, -2, 0.5], 71, [30, -12, 5]);
    same(measure(edge.map(f), onMesh(mapped(mesh, f))));
    // far from the origin, the mesh kept about its own centre as the app keeps it
    const far: Vec3 = [512000, -4100000, 1200];
    same(measure(edge.map((p): Vec3 => [p[0] + far[0], p[1] + far[1], p[2] + far[2]]), onMesh(mesh, far)));
  });

  it('its size: ten times as large, the same shares', () => {
    const f = (p: Vec3): Vec3 => [10 * p[0], 10 * p[1], 10 * p[2]];
    same(measure(edge.map(f), onMesh(mapped(mesh, f))), 10);
  });

  it('which way its triangles are wound, and whether it is closed', () => {
    const inward = mesh.index.slice();
    for (let t = 0; t < inward.length; t += 3) [inward[t + 1], inward[t + 2]] = [inward[t + 2], inward[t + 1]];
    expect(measure(edge, onMesh({ ...mesh, index: inward }))).toEqual(plain);
    // without the triangles in the middle of a face
    const keep: number[] = [];
    for (let t = 0; t < mesh.index.length; t += 3) {
      const [x, y, z] = [0, 1, 2].map((k) => mesh.positions[3 * mesh.index[t] + k]);
      if (!(z > 0 && Math.hypot(x, y) < 15)) keep.push(mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]);
    }
    expect(keep.length).toBeLessThan(mesh.index.length);
    expect(measure(edge, onMesh({ positions: mesh.positions, index: Uint32Array.from(keep) }))).toEqual(plain);
  });
});

/** A closed cylinder of radius r and height h, its edges about `step` long. */
function cylinder(r: number, h: number, step: number): Mesh {
  const around = Math.round((TAU * r) / step), up = Math.round(h / step), inward = Math.round(r / step);
  const pos: number[] = [], idx: number[] = [];
  const row = (rad: number, z: number) => {
    for (let j = 0; j < around; j++) pos.push(rad * Math.cos((TAU * j) / around), rad * Math.sin((TAU * j) / around), z);
  };
  pos.push(0, 0, -h / 2);
  for (let i = 1; i < inward; i++) row((r * i) / inward, -h / 2);
  for (let i = 0; i <= up; i++) row(r, -h / 2 + (h * i) / up);
  for (let i = inward - 1; i >= 1; i--) row((r * i) / inward, h / 2);
  pos.push(0, 0, h / 2);
  const rows = (pos.length / 3 - 2) / around, top = pos.length / 3 - 1;
  const at = (i: number, j: number) => 1 + i * around + (j % around);
  for (let j = 0; j < around; j++) {
    idx.push(0, at(0, j + 1), at(0, j), top, at(rows - 1, j), at(rows - 1, j + 1));
    for (let i = 0; i + 1 < rows; i++) idx.push(at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i + 1, j));
  }
  return { positions: Float32Array.from(pos), index: Uint32Array.from(idx) };
}

describe('sharp and blunt', () => {
  it('round the middle of a cylinder nothing is sharp: no values, and it says so', () => {
    const s = measure(circle(), onMesh(cylinder(50, 20, 1)));
    expect(s).toMatchObject({ extent: expect.closeTo(100, 3), waviness: null, roughness: null, sharp: 0, empty: 'no_sharp', stretches: [] });
  });

  it('round a lens all of it is; on a mesh too coarse for a vertex beside every place the nearest one says', () => {
    const lens = (n: number) => mapped(sphere(1, n), (p) => [50 * p[0], 50 * p[1], 6 * p[2]]);
    expect(measure(circle(), onMesh(lens(5)))).toMatchObject({ sharp: 100, empty: null });
    const coarse = measure(circle(), onMesh(lens(1)));
    expect(coarse.sharp).toBeGreaterThan(0);
    expect(coarse.sharp).toBeLessThanOrEqual(100);
  });

  // what the reference script gives for the same model and lines (waviness, roughness, sharp part)
  it.each([
    ['blunt-edge', true, [0.929, 0.278, 88.9]],
    ['blunt-upper', true, [0.917, 0.283, 88.8]],
    ['blunt-middle', true, [0.942, 0.277, 88.9]],
    ['blunt-lower', true, [0.957, 0.285, 89.3]],
    ['blunt-open', false, [0.91, 0.291, 88.3]],
    ['blunt-open-2', false, [0.904, 0.289, 86.3]],
  ] as const)('a handaxe with a blunt stretch, %s (closed: %s)', (name, closed, want) => {
    const by = closed ? 0.005 : 0.01;
    near(values(measure(bluntLine(name), onMesh(bluntMesh()), closed)), want, [by, by, 2]);
    // the other way round: the same
    if (!closed) near(values(measure([...bluntLine(name)].reverse(), onMesh(bluntMesh()), closed)), values(measure(bluntLine(name), onMesh(bluntMesh()), closed)), 1e-9);
  });

  it('open curves in two pieces, whichever comes first and runs which way: as the reference has them; too short or overlapping: none', () => {
    const line = bluntLine('blunt-open'), mesh = onMesh(bluntMesh()), n = line.length;
    const [a, b] = [line.slice(0, Math.floor(0.5 * n)), line.slice(Math.floor(0.6 * n))];
    const both = (...curves: Vec3[][]) => runSync(edgeSinuositySteps({ curves: curves.map((points) => ({ points })), closed: false }, mesh));
    const s = both(a, b);
    expect(s.empty).toBe(null);
    near(values(s), [0.8818753, 0.2949202, 79.8], 1e-6);
    expect(s.ring.map((p) => p.curve).sort()).toEqual([0, 1]);
    for (const other of [both(b, a), both([...a].reverse(), b), both([...b].reverse(), a)]) near(values(other), values(s), 1e-9);
    expect(both(line.slice(0, Math.floor(0.15 * n)))).toMatchObject({ empty: 'too_short', waviness: null, sharp: null, ring: [] });
    expect(both(line.slice(0, Math.floor(0.6 * n)), line.slice(Math.floor(0.4 * n)))).toMatchObject({ empty: 'overlap', roughness: null, sharp: null, ring: [] });
  });
});

describe('open curves', () => {
  it('an edge sharp all round, drawn half: as the whole edge has it over the same stretch', () => {
    const off = { waviness: [] as number[], roughness: [] as number[] };
    for (let seed = 1; seed <= 8; seed++) {
      const axe = handaxe(numbers(seed)), mesh = onMesh(axe), n = axe.rim.length;
      const half = (50 * seed) % n;
      const line = Array.from({ length: n / 2 + 1 }, (_, i) => axe.rim[(half + i) % n]);
      const open = measure(line, mesh, false);
      expect(Math.abs(open.sharp! - 50)).toBeLessThan(20);
      // the closed edge, over the places between the same two points
      const whole = runSync(edgeOnMeshSteps({ curves: [{ points: [...axe.rim.slice(half), ...axe.rim.slice(0, half)] }], closed: true }, mesh)) as EdgeOnMesh;
      expect(whole.sharp.every((x) => x === 1)).toBe(true);
      // (with no blunt place the closed one is measured as its line alone is)
      expect(whole.shift.every((x) => x === 0)).toBe(true);
      const all = measure(axe.rim, mesh), alone = measure(axe.rim);
      expect([all.waviness, all.roughness, all.sharp, all.extent]).toEqual([alone.waviness, alone.roughness, 100, alone.extent]);
      const w = edgeWaves(whole.places, whole.shift), to = whole.places.at[n / 2];
      const mean = (v: Float64Array) => (100 * v.subarray(0, Math.floor(to) + 1).reduce((s, x) => s + x, 0)) / (Math.floor(to) + 1) / whole.places.extent;
      off.waviness.push(Math.abs(open.waviness! / mean(w.waviness) - 1));
      off.roughness.push(Math.abs(open.roughness! / mean(w.roughness) - 1));
    }
    expect(Math.max(...off.waviness)).toBeLessThan(0.05);
    expect(Math.max(...off.roughness)).toBeLessThan(0.1);
  });

  it('neither the way the curve goes, nor where the specimen lies, nor its size makes a difference of 2 %', () => {
    const line = bluntLine('blunt-open'), mesh = bluntMesh(), plain = measure(line, onMesh(mesh), false);
    const same = (s: EdgeSinuosity) => {
      for (const what of ['waviness', 'roughness'] as const) expect(Math.abs(s[what]! / plain[what]! - 1), what).toBeLessThan(0.02);
      expect(Math.abs(s.sharp! - plain.sharp!)).toBeLessThan(1);
    };
    same(measure([...line].reverse(), onMesh(mesh), false));
    const f = rigid([1, -2, 0.5], 71, [30, -12, 5]);
    same(measure(line.map(f), onMesh(mapped(mesh, f)), false));
    const large = (p: Vec3): Vec3 => [10 * p[0], 10 * p[1], 10 * p[2]];
    same(measure(line.map(large), onMesh(mapped(mesh, large)), false));
    const far: Vec3 = [512000, -4100000, 1200];
    same(measure(line.map((p): Vec3 => [p[0] + far[0], p[1] + far[1], p[2] + far[2]]), onMesh(mesh, far), false));
  });
});

describe('at the curve\'s own points', () => {
  it('the sharp ones averaged by their stretch of the curve give the two values again, within 2 %', () => {
    const edge = bluntEdge(), s = measure(edge, onMesh(bluntMesh()));
    const at = sinuosityAtPoints({ curves: [{ points: edge }], closed: true }, s)![0];
    expect(at).toHaveLength(edge.length);
    const step = (i: number) => Math.hypot(...edge[(i + 1) % edge.length].map((x, k) => x - edge[i][k]));
    let sum = 0, wave = 0, rough = 0;
    at.forEach((x, i) => {
      if (!x.sharp) return;
      const l = (step((i + edge.length - 1) % edge.length) + step(i)) / 2;
      sum += l;
      wave += l * x.waviness;
      rough += l * x.roughness;
    });
    expect(Math.abs((100 * wave) / sum / s.extent! / s.waviness! - 1)).toBeLessThan(0.02);
    expect(Math.abs((100 * rough) / sum / s.extent! / s.roughness! - 1)).toBeLessThan(0.02);
    expect(at.some((x) => !x.sharp)).toBe(true);
  });

  it('between two places by the way along the plane; the flag of the nearest place', () => {
    // points where the places are: each has its place's own values
    const own = placePoints(edgePlaces(circle())!, new Float64Array(N));
    const places = edgePlaces(own)!, again = edgeWaves(places, new Float64Array(N));
    places.at.forEach((x, i) => expect(Math.abs(x - i)).toBeLessThan(1e-6));
    const at = sinuosityAtPoints({ curves: [{ points: own }], closed: true }, { ...measure(own), stretches: [[0, 9], [990, 999]] })![0];
    expect(at.map((x, i) => (x.sharp ? i : -1)).filter((i) => i >= 0)).toEqual([...Array(10).keys(), ...Array.from({ length: 10 }, (_, k) => 990 + k)]);
    at.forEach((x, i) => near([x.waviness, x.roughness], [again.waviness[i], again.roughness[i]], 1e-9));
  });

  it('the three lines: what lies between them is what is measured, and the last one keeps to the edge', () => {
    const places = edgePlaces(bluntEdge())!, still = new Float64Array(N), w = edgeWaves(places, still), at = placePoints(places, still);
    const gap = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    for (let i = 0; i < N; i += 37) {
      expect(gap(w.high[i], w.low[i])).toBeCloseTo(w.waviness[i], 9);
      expect(gap(w.full[i], w.high[i])).toBeCloseTo(w.roughness[i], 9);
      expect(gap(w.full[i], at[i])).toBeLessThan(1);
    }
  });
});

describe('the tables', () => {
  const plain = { excelBom: false };
  const rowsOf = (text: string): Array<Record<string, string>> => {
    const [head, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
    return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
  };
  const edge = bluntEdge(), mesh = bluntMesh();
  const s = new ProjectStore(emptyProject());
  updateSpecimen(s, { id: 'axe', unit: '' });
  const drawn = (points: Vec3[], type: string, closed = true) => addCurve(s, { anchors: [points[0], points[1], points[2]], points, anchorIndex: [0, 1, 2], closed, attributes: { type } });
  // the edge, one not measured, and an open one that is too short
  const whole = drawn(edge, 'core_edge');
  drawn(edge.slice(0, 40), 'scar_boundary', false);
  const open = drawn(edge.slice(0, 40), 'core_edge', false);
  const results = runSync(projectResultsSteps(s.state, { positions: mesh.positions, index: mesh.index, offset: [0, 0, 0] }, { angles: false, measures: false, retouch: false, regions: false, sinuosity: true })).sinuosity!;

  it('edge_sinuosity.csv: a row for each edge measured, also without a unit or for one that has no values', () => {
    expect(results.map((r) => [r.curveIds, r.empty])).toEqual([[[whole.id], null], [[open.id], 'too_short']]);
    const text = edgeSinuosityCsv(s.state, results, plain);
    expect(text.split('\n')[0]).toBe('specimen_id,curve_id,curve_type,closed,length,extent,waviness_pct,roughness_pct,sharp_pct,unit');
    const [a, b, ...rest] = rowsOf(text);
    expect(rest).toEqual([]);
    expect(a).toEqual({ specimen_id: 'axe', curve_id: 'C1', curve_type: 'core_edge', closed: 'true', length: expect.any(String), extent: '161.872406', waviness_pct: '0.92941', roughness_pct: '0.278273', sharp_pct: '88.9', unit: '' });
    expect(b).toEqual({ specimen_id: 'axe', curve_id: 'C3', curve_type: 'core_edge', closed: 'false', length: expect.any(String), extent: '', waviness_pct: '', roughness_pct: '', sharp_pct: '', unit: '' });
    // one with no sharp part has its extent, and 0
    const blunt = { ...results[0], waviness: null, roughness: null, sharp: 0, empty: 'no_sharp' as const, stretches: [] };
    expect(rowsOf(edgeSinuosityCsv(s.state, [blunt], plain))[0]).toMatchObject({ extent: '161.872406', waviness_pct: '', roughness_pct: '', sharp_pct: '0' });
    expect(new Set(rowsOf(curveCsv(s.state, plain, [blunt])).filter((r) => r.curve_id === 'C1').map((r) => `${r.waviness !== ''} ${r.sharp}`))).toEqual(new Set(['true false']));
    // not measured, not in it
    setCurveEdgeAngle(s, whole.id, false);
    expect(rowsOf(edgeSinuosityCsv(s.state, results, plain)).map((r) => r.curve_id)).toEqual(['C3']);
    s.history.undo();
  });

  it('curves.csv: the sharp points averaged by their stretch of the curve come to the values of edge_sinuosity.csv, within 2 %', () => {
    const rows = rowsOf(curveCsv(s.state, plain, results));
    const of = (id: string) => rows.filter((r) => r.curve_id === id);
    for (const id of ['C2', 'C3']) expect(of(id).every((r) => r.waviness === '' && r.roughness === '' && r.sharp === '')).toBe(true);
    const own = of('C1'), n = own.length;
    expect(n).toBe(edge.length);
    const arc = own.map((r) => Number(r.arc_length)), total = Number(own[0].length);
    const weight = arc.map((x, i) => ((i ? x - arc[i - 1] : total - arc[n - 1]) + (i < n - 1 ? arc[i + 1] - x : total - x)) / 2);
    expect(weight.reduce((x, y) => x + y, 0)).toBeCloseTo(total, 3);
    const [row] = rowsOf(edgeSinuosityCsv(s.state, results, plain));
    for (const what of ['waviness', 'roughness'] as const) {
      const mean = (on: (r: Record<string, string>) => boolean) => own.reduce((x, r, i) => x + (on(r) ? weight[i] * Number(r[what]) : 0), 0) / own.reduce((x, r, i) => x + (on(r) ? weight[i] : 0), 0);
      const want = (Number(row[`${what}_pct`]) * Number(row.extent)) / 100;
      expect(Math.abs(mean((r) => r.sharp === 'true') / want - 1), what).toBeLessThan(0.02);
      // with the blunt part in: another number
      expect(Math.abs(mean(() => true) / want - 1), what).toBeGreaterThan(0.001);
    }
  });
});

describe('the tables, of an edge drawn in two pieces', () => {
  const plain = { excelBom: false };
  const rowsOf = (text: string): Array<Record<string, string>> => {
    const [head, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
    return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
  };
  const line = bluntLine('blunt-open'), mesh = bluntMesh(), n = line.length;
  const s = new ProjectStore(emptyProject());
  updateSpecimen(s, { id: 'axe', unit: 'mm' });
  const drawn = (points: Vec3[], type = 'core_edge') => addCurve(s, { anchors: [points[0], points[1], points[2]], points, anchorIndex: [0, 1, 2], closed: false, attributes: { type } });
  // the second runs the other way; between them a boundary, which is of no edge
  const first = drawn(line.slice(0, Math.floor(0.5 * n)));
  drawn(line.slice(0, 20), 'scar_boundary');
  const second = drawn(line.slice(Math.floor(0.6 * n)).reverse());
  const resultsNow = () => runSync(projectResultsSteps(s.state, { positions: mesh.positions, index: mesh.index, offset: [0, 0, 0] }, { angles: false, measures: false, retouch: false, regions: false, sinuosity: true })).sinuosity!;
  const results = resultsNow();

  it('edge_sinuosity.csv: one row, its curves joined and their lengths added', () => {
    expect(results.map((r) => r.curveIds)).toEqual([[first.id, second.id]]);
    near(values(results[0]), [0.8818753, 0.2949202, 79.8], 1e-6);
    const rows = rowsOf(edgeSinuosityCsv(s.state, results, plain));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ curve_id: 'C1+C3', curve_type: 'core_edge', closed: 'false', waviness_pct: '0.881875', roughness_pct: '0.29492', sharp_pct: '79.8' });
    const length = (id: string) => Number(rowsOf(curveCsv(s.state, plain)).find((r) => r.curve_id === id)!.length);
    expect(Number(rows[0].length)).toBeCloseTo(length('C1') + length('C3'), 4);
    // one of the two is measured: the same row
    setCurveEdgeAngle(s, first.id, false);
    expect(rowsOf(edgeSinuosityCsv(s.state, resultsNow(), plain))).toEqual(rows);
    // neither: none
    setCurveEdgeAngle(s, second.id, false);
    expect([resultsNow(), rowsOf(edgeSinuosityCsv(s.state, results, plain))]).toEqual([[], []]);
    s.history.undo();
    s.history.undo();
  });

  it('curves.csv: either curve has its points\' values from the whole edge; their sharp ones averaged give the row again, within 3 %', () => {
    const rows = rowsOf(curveCsv(s.state, plain, results));
    expect(rows.filter((r) => r.curve_id === 'C2').every((r) => r.waviness === '' && r.sharp === '')).toBe(true);
    const sum = { waviness: 0, roughness: 0, length: 0 };
    for (const id of ['C1', 'C3']) {
      const own = rows.filter((r) => r.curve_id === id), arc = own.map((r) => Number(r.arc_length));
      expect(own.every((r) => r.waviness !== '' && r.roughness !== '')).toBe(true);
      own.forEach((r, i) => {
        if (r.sharp !== 'true') return;
        const l = (arc[Math.min(i + 1, arc.length - 1)] - arc[Math.max(i - 1, 0)]) / 2;
        sum.length += l;
        sum.waviness += l * Number(r.waviness);
        sum.roughness += l * Number(r.roughness);
      });
    }
    for (const what of ['waviness', 'roughness'] as const) expect(Math.abs((100 * sum[what]) / sum.length / results[0].extent! / results[0][what]! - 1), what).toBeLessThan(0.03);
  });
});

describe('the normals without a view', () => {
  it('are three.js\'s to the last bit', () => {
    for (const m of [moved(flakeT1(2), [0.1, -7.3, 3]), bluntMesh()]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
      g.setIndex(new THREE.BufferAttribute(m.index, 1));
      g.computeVertexNormals();
      expect(runSync(vertexNormalsSteps(m.positions, m.index))).toEqual(g.getAttribute('normal').array);
    }
  });
});
