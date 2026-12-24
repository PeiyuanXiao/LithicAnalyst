import { describe, expect, it } from 'vitest';
import { BULB_LEVEL_MEASURES, type FlakeResult } from '../src/compute/flake';
import { autoMeasurements, surfaceMeasures } from '../src/compute/measure';
import type { PlaneFit, RegionFit } from '../src/compute/planes';
import { projectResultsSteps, type ProjectResults, type ResultsAsked } from '../src/compute/projectResults';
import { specimenSize } from '../src/compute/sampling';
import { runSync } from '../src/compute/steps';
import { addCurve, addCurveOfType, addPlane, addRegion, addSamplingValue, addScarVector, addSymmetry, addWorkingEdge, setBsaEnds, setBsaLevel, setPlaneRegion, setRetouchFitPct, setRegionRetouchLayer, setSamplingSweep, setSpecimenType, setTechnologicalAxis, updateSpecimen, useBiconeCurve } from '../src/core/actions';
import { frameMatrix } from '../src/core/frame';
import { parseProjectFile, serializeProject, upgradeDerived } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import { defaultSampling, type ProjectState, type Sampling, type Vec3 } from '../src/core/types';
import { batchOutputs, batchSpecimen, resultsToMeasure, savedResultsUsable, storedMeshResults, withResults, withSampling, type BatchProject, type BatchSpecimen, type ModelMeasures } from '../src/io/batch';
import { domeAt, flakeT8, reordered, SEGMENTS, steppedTool, T8, t8Arcs, t8Dorsal, t8Rings, type Mesh } from './meshes';
import { bluntLine, bluntMesh } from './sinuosity/files';

/** Stage 34l: a summary goes by the folder's settings. What a project file stored with others is measured again on its model. */

const ALL: ResultsAsked = { angles: true, measures: true, retouch: true, regions: true, sinuosity: true };
const plain = { excelBom: false };
const resultsOf = (st: ProjectState, m: Mesh, asked = ALL): ProjectResults => runSync(projectResultsSteps(st, { positions: m.positions, index: m.index, offset: [0, 0, 0] }, asked));

const flake = (id: string): ProjectStore => {
  const s = new ProjectStore(emptyProject());
  updateSpecimen(s, { id, unit: 'mm' });
  setSpecimenType(s, 'flake');
  return s;
};
const loop = (points: Vec3[]) => ({ anchors: [points[0], points[Math.floor(points.length / 3)], points[Math.floor((2 * points.length) / 3)]], points, anchorIndex: [0, Math.floor(points.length / 3), Math.floor((2 * points.length) / 3)], closed: true });

/** The dome as a retouched flake: its edge all round with one working edge on half of it, two layers of retouch, its two faces by hand; no technological axis. */
function tool(): { store: ProjectStore; mesh: Mesh } {
  const mesh = steppedTool(domeAt);
  const ring = (r: number): Vec3[] => Array.from({ length: SEGMENTS }, (_, j) => [0, 1, 2].map((k) => mesh.positions[3 * (mesh.ringAt(r, true) + j) + k]) as Vec3);
  const on = (r: number): Vec3 => [r * Math.cos(0.7), r * Math.sin(0.7), domeAt(r)];
  const store = flake('tool');
  const edge = addCurveOfType(store, loop(ring(30)), 'edge');
  for (const r of [24, 12]) addCurve(store, { ...loop(ring(r)), attributes: { type: 'scar_boundary' } });
  addRegion(store, on(27), 'retouch', null);
  setRegionRetouchLayer(store, addRegion(store, on(18), 'retouch', null).id, 2);
  addRegion(store, on(5), 'dorsal', null);
  addRegion(store, [10, 10, 0], 'ventral', null);
  addWorkingEdge(store, { curveId: edge.id, start: edge.points[0], end: edge.points[SEGMENTS / 2] });
  return { store, mesh };
}

/** T8 as a flake: its platform, its edge and its technological axis; a bulb, and no retouch. */
function bulbed(fine = false): { store: ProjectStore; mesh: Mesh } {
  const mesh = flakeT8(fine);
  const rings = t8Rings(fine), arcs = t8Arcs(fine), out = rings.slice(0, -1);
  const store = flake('bulbed');
  const bottom: Vec3[] = [...[...rings].reverse().map((r): Vec3 => [-r, 0, 0]), [0, 0, 0], ...rings.map((r): Vec3 => [r, 0, 0])];
  const top: Vec3[] = [...[...out].reverse().map((r): Vec3 => [r, 0, t8Dorsal(r)]), [0, 0, T8.D], ...out.map((r): Vec3 => [-r, 0, t8Dorsal(r)])];
  addCurveOfType(store, loop([...bottom, ...top]), 'platform_outline');
  const rim = Array.from({ length: arcs + 1 }, (_, j): Vec3 => (j === 0 ? [-T8.R, 0, 0] : j === arcs ? [T8.R, 0, 0] : [T8.R * Math.sin(((-90 + (180 * j) / arcs) * Math.PI) / 180), T8.R * Math.cos(((-90 + (180 * j) / arcs) * Math.PI) / 180), 0]));
  addCurveOfType(store, { anchors: [rim[0], rim[arcs]], points: rim, anchorIndex: [0, arcs], closed: false }, 'edge');
  setTechnologicalAxis(store, { start: [0, 0, 0], end: [0, 15, 0], startNormal: [0, 0, -1], endNormal: [0, 0, -1], matrix: frameMatrix({ x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], origin: [0, 0, 0] }), failure: null });
  return { store, mesh };
}

/** A plane fitted to a region, as the page has it before it is written. */
const fitOf = (p: PlaneFit, regionId: string | null): RegionFit => ({ regionId, centroid: p.center!, normal: p.normal!, count: p.inputCount, rms: p.rms!, area: p.area! });

/** As the app saves it: its project file with the results measured at its own settings, read again for a summary. */
function savedProject({ store, mesh }: { store: ProjectStore; mesh: Mesh }): { project: BatchProject; measures: ModelMeasures } {
  const base = surfaceMeasures(mesh.positions, mesh.index), { auto } = autoMeasurements(mesh.positions, base);
  const r = resultsOf(store.state, mesh);
  const file = JSON.parse(JSON.stringify(serializeProject(store.state, 'test', {
    measurements: auto, vertices: base.vertices, regions: r.regions, startRegions: r.regions!.startRegions, coreFaces: r.regions!.coreFaces, symmetry: r.regions!.symmetry, edgeAngles: r.angles!.edge, stationRegions: r.regions!.stationRegions, edgeSinuosity: r.sinuosity, flakeAngles: r.angles!.flake,
    flake: { measures: r.measures, geometry: {}, ipaBand: null, bsaReference: null, bsaLevel: store.state.sampling.bsa_level_mm } as unknown as FlakeResult,
    retouchIndices: r.retouch?.indices, retouchAngles: r.retouch?.angles, workingEdges: r.workingEdges,
    regionFits: new Map(r.regions!.planes.map((p) => [p.id, p.regions ? p.regions.map((f) => fitOf(f, f.regionId)) : p.method === 'region' ? [fitOf(p, null)] : []])),
  })));
  const project: BatchProject = { path: 'x.json', state: parseProjectFile(file), derived: upgradeDerived(file.derived), appVersion: 'test' };
  return { project, measures: { auto, vertices: base.vertices, box: null } };
}

function saved(x: { store: ProjectStore; mesh: Mesh }): BatchSpecimen {
  return batchSpecimen(`${x.store.state.specimen.id}.ply`, savedProject(x), []);
}

/** The settings of a folder. */
function folder(change: (s: ProjectStore) => void): Sampling {
  const s = new ProjectStore(emptyProject());
  change(s);
  return s.state.sampling;
}

/** A specimen of the summary with the folder's settings: what does not go by them measured again. */
function inFolder(s: BatchSpecimen, mesh: Mesh, sampling: Sampling): { asked: ResultsAsked | null; specimen: BatchSpecimen } {
  const own = withSampling(s, sampling), asked = resultsToMeasure(own);
  return { asked, specimen: asked ? withResults(own, asked, resultsOf(own.state, mesh, asked)) : own };
}

const table = (specimens: BatchSpecimen[], suffix: string): Array<Record<string, string>> => {
  const f = batchOutputs(specimens, plain).find((x) => x.suffix === suffix);
  if (!f) return [];
  const [head, ...rows] = f.text.trim().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};

const T = tool(), B = bulbed();
const toolSaved = saved(T), bulbedSaved = saved(B);
const sizeOf = (m: Mesh) => specimenSize(surfaceMeasures(m.positions, m.index).volume)!;

describe('the settings a folder shares, in its summary', () => {
  it('results stored with the folder\'s settings stand; nothing is measured', () => {
    for (const s of [toolSaved, bulbedSaved]) expect(resultsToMeasure(withSampling(s, defaultSampling()))).toBeNull();
    // (null: a summary of models without a folder, each with its own)
    for (const s of [toolSaved, bulbedSaved]) expect(resultsToMeasure(withSampling(s, null))).toBeNull();
    const [row] = table([toolSaved], 'flakes.csv');
    expect(row).toMatchObject({ retouch_fit_pct: '15', bsa_level_mm: '0.1' });
    expect(Number(row.retouch_fit_length)).toBeCloseTo(0.15 * sizeOf(T.mesh), 4);
    expect(Number(row.erp)).toBeGreaterThan(0.3);
  });

  it('another fitted length: ERP and the rest of it, the stations and the working edges are those measured with it', () => {
    const sampling = folder((s) => setRetouchFitPct(s, 30));
    const { asked, specimen } = inFolder(toolSaved, T.mesh, sampling);
    expect(asked).toEqual({ angles: false, measures: false, retouch: true, regions: false, sinuosity: false });
    const st = { ...T.store.state, sampling };
    const { retouch: want, workingEdges } = resultsOf(st, T.mesh);
    const [row] = table([specimen], 'flakes.csv'), [before] = table([toolSaved], 'flakes.csv');
    expect(row.retouch_fit_pct).toBe('30');
    expect(Number(row.retouch_fit_length)).toBeCloseTo(0.3 * sizeOf(T.mesh), 4);
    expect(Number(row.erp)).toBeCloseTo(want!.indices.erp!, 5);
    expect(Number(row.erp) / Number(before.erp)).toBeGreaterThan(1.1);
    // what does not go by it is as it was
    for (const k of ['giur', 'retouch_perimeter', 'invasiveness_dorsal', 'edge_curvature']) expect(row[k], k).toBe(before[k]);
    const area = (rows: Array<Record<string, string>>) => rows.reduce((a, r) => a + Number(r.removed_area), 0);
    const now = table([specimen], 'retouch_stations.csv'), then = table([toolSaved], 'retouch_stations.csv');
    expect(now).toHaveLength(then.length);
    expect(area(now) / area(then)).toBeGreaterThan(1.1);
    const [edge] = table([specimen], 'working_edges.csv'), [edgeBefore] = table([toolSaved], 'working_edges.csv');
    expect(edge.working_edge).toBe('E1');
    expect(Number(edge.erp)).toBeCloseTo(workingEdges![0].erp!, 5);
    expect(Number(edge.erp) / Number(edgeBefore.erp)).toBeGreaterThan(1.1);
    expect(edge.giur).toBe(edgeBefore.giur);
  });

  it('another level: BSA, VI and IPA are those measured with it; hand-set ends stay this flake\'s own', () => {
    const sampling = folder((s) => setBsaLevel(s, 0.3));
    const { asked, specimen } = inFolder(bulbedSaved, B.mesh, sampling);
    // (it has no retouch, but its row says the fitted length of the folder: the same here)
    expect(asked).toEqual({ angles: false, measures: true, retouch: false, regions: false, sinuosity: false });
    const want = resultsOf({ ...B.store.state, sampling }, B.mesh).measures!;
    const [row] = table([specimen], 'flakes.csv'), [before] = table([bulbedSaved], 'flakes.csv');
    expect([before.bsa_level_mm, row.bsa_level_mm]).toEqual(['0.1', '0.3']);
    for (const k of BULB_LEVEL_MEASURES) expect(Number(row[k]), k).toBeCloseTo(want[k]!, 5);
    expect(Math.abs(Number(row.bsa) - Number(before.bsa))).toBeGreaterThan(0.5);
    expect(row.ipa).not.toBe(before.ipa);
    expect(row.tech_length).toBe(before.tech_length);

    // the ends moved by hand: the same BSA at either level, for this flake alone
    const own = bulbed();
    setBsaEnds(own.store, [[-4, 3, 0], [4, 3, 0]]);
    const moved = saved(own), [a] = table([moved], 'flakes.csv'), [b] = table([inFolder(moved, own.mesh, sampling).specimen], 'flakes.csv');
    expect([a.bsa_ends_moved, b.bsa_ends_moved, b.bsa_level_mm]).toEqual(['true', 'true', '0.3']);
    expect(b.bsa).toBe(a.bsa);
    expect(row.bsa_ends_moved).toBe('false');
  });

  it('results that do not say which settings they were measured with are measured again', () => {
    const older: BatchSpecimen = { ...toolSaved, retouchIndices: { ...toolSaved.retouchIndices!, fitPct: undefined as unknown as number } };
    expect(resultsToMeasure(withSampling(older, defaultSampling()))).toEqual({ angles: false, measures: false, retouch: true, regions: false, sinuosity: false });
    expect(resultsToMeasure(withSampling({ ...bulbedSaved, bsaLevel: null }, defaultSampling()))).toEqual({ angles: false, measures: true, retouch: false, regions: false, sinuosity: false });
  });

  it('one that could not be measured again: what goes by the settings is empty, the rest stays', () => {
    const sampling = folder((s) => {
      setRetouchFitPct(s, 30);
      setBsaLevel(s, 0.3);
    });
    const lost = (s: BatchSpecimen) => {
      const own = withSampling(s, sampling);
      return withResults(own, resultsToMeasure(own)!, null);
    };
    const [b] = table([lost(bulbedSaved)], 'flakes.csv'), [before] = table([bulbedSaved], 'flakes.csv');
    for (const k of BULB_LEVEL_MEASURES) expect(b[k], k).toBe('');
    expect(b.tech_length).toBe(before.tech_length);
    const [t] = table([lost(toolSaved)], 'flakes.csv');
    expect([t.erp, t.removed_volume, t.retouch_fit_length]).toEqual(['', '', '']);
    expect(table([lost(toolSaved)], 'retouch_stations.csv')).toEqual([]);
    const [edge] = table([lost(toolSaved)], 'working_edges.csv');
    expect([edge.working_edge, edge.erp, edge.giur]).toEqual(['E1', '', '']);
    expect(Number(edge.length)).toBeGreaterThan(90);
  });

  it('the edge\'s distances are EPA\'s too: a value added in the folder gives both, the bulb angle its own; a sweep is always measured for the summary', () => {
    const added = folder((s) => {
      addSamplingValue(s, 'edge', 10);
      addSamplingValue(s, 'bulb', 4);
    });
    const { asked, specimen } = inFolder(bulbedSaved, B.mesh, added);
    expect(asked).toEqual({ angles: true, measures: false, retouch: false, regions: false, sinuosity: false });
    const flakeRows = table([specimen], 'flake_angles.csv');
    expect(flakeRows.map((r) => [r.angle, r.method, r.distance_pct, r.angle_deg !== ''])).toEqual([['epa', 'three_points', '10', true], ['epa', 'two_lines', '10', true], ['bulb', 'three_points', '4', true], ['bulb', 'two_lines', '4', true]]);
    expect(new Set(table([specimen], 'edge_angles.csv').map((r) => r.distance_pct))).toEqual(new Set(['10']));
    // the sweep alone
    const swept = folder((s) => setSamplingSweep(s, 'edge', { on: true, start: 5, end: 15, step: 5 }));
    const again = inFolder(bulbedSaved, B.mesh, swept);
    expect(again.asked?.angles).toBe(true);
    expect(new Set(table([again.specimen], 'edge_angles.csv').map((r) => r.distance_pct))).toEqual(new Set(['5', '10', '15']));
    expect(table([again.specimen], 'flake_angles.csv').map((r) => r.distance_pct)).toEqual(['5', '5', '10', '10', '15', '15']);
  });
});

/** The same project file as written while its results were still being computed: those of the annotations before a change, and the mark. */
function early(x: { project: BatchProject; measures: ModelMeasures }, stale: (d: Record<string, any>) => void = () => {}): { project: BatchProject; measures: ModelMeasures } {
  const derived = structuredClone(x.project.derived);
  stale(derived);
  return { project: { ...x.project, derived: upgradeDerived({ ...derived, unfinished: true }) }, measures: x.measures };
}
const texts = (s: BatchSpecimen) => Object.fromEntries(batchOutputs([s], plain).map((f) => [f.suffix, f.text]));

/** A core: its edge, two regions, one of them on a flaking surface, a plane on one of them, one for each region of a type and one on the edge (the reference), a bicone standing on the edge, and two more symmetry references. */
function coreOf(): { store: ProjectStore; mesh: ReturnType<typeof steppedTool> } {
  const mesh = steppedTool(domeAt);
  const ring = (r: number): Vec3[] => Array.from({ length: SEGMENTS }, (_, j) => [0, 1, 2].map((k) => mesh.positions[3 * (mesh.ringAt(r, true) + j) + k]) as Vec3);
  const store = new ProjectStore(emptyProject());
  updateSpecimen(store, { id: 'core', unit: 'mm' });
  const edge = addCurveOfType(store, loop(ring(30)), 'core_edge');
  addCurve(store, { ...loop(ring(12)), attributes: { type: 'scar_boundary' } });
  const top = addRegion(store, [0, 0, domeAt(0)], 'cortex', null);
  addRegion(store, [10, 10, 0], 'joint', null);
  addRegion(store, [0, 0, domeAt(0)], 'flaking_surface', null);
  const plane = addPlane(store, { method: 'region' }, [0, 0, 1]);
  setPlaneRegion(store, plane.id, top.id, true);
  addPlane(store, { method: 'each_region', regionType: 'joint' }, [0, 0, 1]);
  addPlane(store, { method: 'curves', curveIds: [edge.id] }, [0, 0, 1]);
  addScarVector(store, { start: [0, 5, domeAt(5)], end: [0, 25, domeAt(25)], startNormal: [0, 0, 1], endNormal: [0, 0, 1] });
  addScarVector(store, { start: [5, 0, domeAt(5)], end: [25, 0, domeAt(25)], startNormal: [0, 0, 1], endNormal: [0, 0, 1] });
  useBiconeCurve(store, edge.id, [0, 0, 1]);
  addSymmetry(store, { kind: 'plane', planeId: plane.id }, [0, 0, 1]);
  addSymmetry(store, { kind: 'frame', frame: 'specimen', axis: 'x' }, [0, 0, 1]);
  addSamplingValue(store, 'edge', 10);
  return { store, mesh };
}

describe('a project file written before its results were out', { timeout: 30_000 }, () => {
  it('says so, whether there were none yet or some were still due; one that has them all does not', () => {
    const none = serializeProject(T.store.state, 'test');
    expect(none.derived.unfinished).toBe(true);
    const all = storedMeshResults(savedProject(T).project.derived, T.store.state);
    expect(all.unfinished).toBe(false);
    expect(serializeProject(T.store.state, 'test', all).derived).not.toHaveProperty('unfinished');
    const due = serializeProject(T.store.state, 'test', { ...all, unfinished: true });
    expect(due.derived.unfinished).toBe(true);
    // the values there were are in it; none is read from it
    expect(due.derived.regions).toHaveLength(4);
    const read = upgradeDerived(due.derived as unknown as Record<string, unknown>);
    expect(read).toEqual({ unfinished: true });
    // written again without the model (an import into a folder), it stays so
    expect(storedMeshResults(read, T.store.state)).toMatchObject({ unfinished: true, measurements: null, regions: null, retouchIndices: null, gm: null });
    expect(savedResultsUsable({ path: 'x', state: T.store.state, derived: read, appVersion: 'test' }, 'test')).toBe(false);
  });

  it('a flake: all of its results are measured again, and its tables are those of the finished file', () => {
    for (const x of [T, B]) {
      const whole = savedProject(x);
      const cut = batchSpecimen('x.ply', early(whole, (d) => {
        d.flake.measures.tech_length = 1;
        d.retouchIndices.erp = 0;
        d.retouchIndices.stations = [];
        d.regions.forEach((r: { area: number }) => (r.area = 1));
      }), []);
      // nothing of what it stored
      expect([cut.unfinished, cut.regions, cut.regionTotals, cut.symmetry, cut.flake, cut.flakeAngles, cut.edgeAngles, cut.retouchAngles, cut.retouchIndices, cut.workingEdges, cut.gm]).toEqual([true, [], null, [], null, null, [], [], null, [], null]);
      const { asked, specimen } = inFolder(cut, x.mesh, defaultSampling());
      expect(asked).toEqual(ALL);
      expect(texts(specimen)).toEqual(texts(batchSpecimen('x.ply', whole, [])));
      expect(resultsToMeasure(specimen)).toBeNull();
    }
    expect(table([toolSaved], 'retouch_angles.csv').length).toBeGreaterThan(100);
    expect(table([toolSaved], 'regions.csv').map((r) => [r.type, Number(r.area) > 50])).toEqual([['retouch', true], ['retouch', true], ['dorsal', true], ['ventral', true]]);
  });

  it('a core: its regions, planes, symmetry, bicone and measured curves too', () => {
    const C = coreOf(), whole = savedProject(C);
    const finished = batchSpecimen('x.ply', whole, []);
    const cut = batchSpecimen('x.ply', early(whole), []);
    expect([cut.planes.map((p) => [p, ...(p.regions ?? [])].some((f) => f.valid)), cut.configuration]).toEqual([[false, false, true], null]);
    const { asked, specimen } = inFolder(cut, C.mesh, C.store.state.sampling);
    expect(asked).toEqual({ angles: true, measures: false, retouch: false, regions: true, sinuosity: true });
    const now = texts(specimen);
    expect(now).toEqual(texts(finished));
    // (with something in each of them)
    const rows = (f: string) => table([specimen], f);
    expect(rows('regions.csv').map((r) => [r.type, r.area !== ''])).toEqual([['cortex', true], ['joint', true], ['flaking_surface', true]]);
    expect(rows('scar_vectors.csv').map((r) => r.start_region)).toEqual(['R3', 'R3']);
    // the scars have an arrow alone: two on the face, whose surface is cortex inside the outline of a scar and nothing yet round it
    expect(rows('core_faces.csv').map((r) => [r.region_id, r.type, r.n_scars, r.area_scar, Number(r.area_cortex) > 400, Number(r.area_cortex) + Number(r.area_unfilled) - Number(r.area)].slice(0, 5))).toEqual([['R3', 'flaking_surface', '2', '0', true]]);
    expect(rows('planes.csv').map((r) => [r.method, r.region_type, r.region_id, r.curve_ids, r.reference_plane, r.reference_side])).toEqual([
      ['region', '', 'R1', '', 'P3', 'positive'],
      // (the flat underside lies in the plane of the edge: on neither side of it)
      ['each_region', 'joint', 'R2', '', 'P3', ''],
      ['curves', '', '', 'C1', '', ''],
    ]);
    expect(rows('symmetry.csv').map((r) => [r.source, r.volume_symmetry !== ''])).toEqual([['curve', true], ['plane', true], ['frame', false]]);
    expect(rows('configuration.csv')[0].model).toBe('bicone');
    expect(rows('edge_angles.csv').length).toBeGreaterThan(400);
    expect(rows('working_edges.csv')).toHaveLength(1);
  });

  it('a core\'s file of before, without the distance from a region\'s plane, the regions the scars are of or what the faces are made of: its regions are measured again', () => {
    const C = coreOf(), whole = savedProject(C), finished = texts(batchSpecimen('x.ply', whole, []));
    expect(resultsToMeasure(batchSpecimen('x.ply', whole, []))).toBeNull();
    const before = (change: (d: any) => void): BatchSpecimen => { // eslint-disable-line @typescript-eslint/no-explicit-any
      const derived = structuredClone(whole.project.derived);
      change(derived);
      return batchSpecimen('x.ply', { project: { ...whole.project, derived }, measures: whole.measures }, []);
    };
    const cases: Array<(d: any) => void> = [ // eslint-disable-line @typescript-eslint/no-explicit-any
      (d) => d.planes.forEach((p: Record<string, unknown>) => { delete p.rms; delete p.area; }),
      (d) => { delete d.startRegions; },
      (d) => { delete d.coreFaces; },
    ];
    for (const change of cases) {
      const old = before(change), { asked, specimen } = inFolder(old, C.mesh, C.store.state.sampling);
      expect(asked).toEqual({ angles: false, measures: false, retouch: false, regions: true, sinuosity: false });
      expect(texts(specimen)).toEqual(finished);
      // it cannot be: what the file has, the rest empty
      expect(texts(withResults(old, asked!, null))['regions.csv']).toBe(finished['regions.csv']);
    }
    // without arrows no face has a scar, without a face there is nothing to say of either
    const none = structuredClone(whole.project);
    none.state.scars = [];
    delete none.derived.startRegions;
    expect(resultsToMeasure(batchSpecimen('x.ply', { project: none, measures: whole.measures }, []))).toBeNull();
    delete none.derived.coreFaces;
    expect(resultsToMeasure(batchSpecimen('x.ply', { project: none, measures: whole.measures }, []))).toMatchObject({ regions: true });
    none.state.regions = none.state.regions.filter((r) => r.type !== 'flaking_surface');
    expect(resultsToMeasure(batchSpecimen('x.ply', { project: none, measures: whole.measures }, []))).toBeNull();
  });

  it('a core\'s file in which a face with a seed was left in conflict with the outline drawn round it: measured again, it has what the outline leaves', () => {
    const C = coreOf(), ring = (r: number): Vec3[] => Array.from({ length: SEGMENTS }, (_, j) => [0, 1, 2].map((k) => C.mesh.positions[3 * (C.mesh.ringAt(r, true) + j) + k]) as Vec3);
    const line = addCurveOfType(C.store, loop(ring(20)), 'face_outline');
    const whole = savedProject(C), good = batchSpecimen('x.ply', whole, []), finished = texts(good);
    const [face, own] = [C.store.state.regions.find((r) => r.type === 'flaking_surface' && !r.auto)!, C.store.state.regions.find((r) => r.curveId === line.id)!];
    const of = (s: BatchSpecimen, id: string) => s.regions.find((r) => r.id === id)!;
    expect([of(good, face.id).conflict, of(good, own.id).conflict, resultsToMeasure(good)]).toEqual([false, false, null]);
    // as it was written before: both in the outline's piece
    const derived = structuredClone(whole.project.derived) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const at = (id: string) => derived.regions.find((r: { id: string }) => r.id === id);
    Object.assign(at(face.id), { area: at(own.id).area, centroid: at(own.id).centroid, conflict: true });
    at(own.id).conflict = true;
    const old = batchSpecimen('x.ply', { project: { ...whole.project, derived }, measures: whole.measures }, []);
    expect(of(old, face.id).area).toBe(of(good, own.id).area);
    const { asked, specimen } = inFolder(old, C.mesh, C.store.state.sampling);
    expect(asked).toEqual({ angles: false, measures: false, retouch: false, regions: true, sinuosity: false });
    expect(texts(specimen)).toEqual(finished);
    expect(resultsToMeasure(specimen)).toBeNull();
  });

  it('a file of before stage 34p, without the edges\' waviness and roughness, or without where the regions lie and which of them the stations have beside them: measured again', () => {
    for (const x of [T, coreOf()]) {
      const whole = savedProject(x), sampling = folder((s) => addSamplingValue(s, 'edge', 10));
      // (as the folder's distances ask for the angles of either anyway)
      const finished = inFolder(batchSpecimen('x.ply', whole, []), x.mesh, sampling).specimen, want = texts(finished);
      const before = (change: (d: any) => void): BatchSpecimen => { // eslint-disable-line @typescript-eslint/no-explicit-any
        const derived = structuredClone(whole.project.derived);
        change(derived);
        return batchSpecimen('x.ply', { project: { ...whole.project, derived }, measures: whole.measures }, []);
      };
      const noWaves = before((d) => { delete d.edgeSinuosity; });
      const noPlaces = (also: string[] = []) => before((d) => {
        for (const k of ['stationRegions', ...also]) delete d[k];
        d.regions.forEach((r: Record<string, unknown>) => delete r.centroid);
      });
      const asked = (s: BatchSpecimen) => resultsToMeasure(withSampling(s, sampling));
      expect(asked(noWaves)).toMatchObject({ regions: false, sinuosity: true });
      expect(asked(noPlaces())).toMatchObject({ regions: true, sinuosity: false });
      for (const old of [noWaves, noPlaces(['edgeSinuosity'])]) {
        const { specimen } = inFolder(old, x.mesh, sampling);
        expect(texts(specimen)).toEqual(want);
        expect(resultsToMeasure(specimen)).toBeNull();
      }
      // what they are measured again for is in the tables
      const [row] = table([finished], 'edge_sinuosity.csv');
      expect([Number(row.waviness_pct) >= 0, Number(row.sharp_pct) > 0, Number(row.extent) > 55]).toEqual([true, true, true]);
      const beside = table([finished], 'edge_angles.csv');
      expect(beside.length).toBeGreaterThan(100);
      expect(beside.every((r) => r.region_left !== '' || r.region_right !== '')).toBe(true);
      expect(table([finished], 'regions.csv').every((r) => r.centroid_z !== '')).toBe(true);
      expect(table([finished], 'curves.csv').some((r) => r.sharp === 'true')).toBe(true);

      // it cannot be measured: the row is there, without values
      const lost = withResults(withSampling(noWaves, sampling), asked(noWaves)!, null);
      const [empty] = table([lost], 'edge_sinuosity.csv');
      expect([empty.curve_id, empty.extent, empty.waviness_pct, empty.roughness_pct, empty.sharp_pct]).toEqual([row.curve_id, '', '', '', '']);
      expect(table([lost], 'curves.csv').every((r) => r.waviness === '' && r.sharp === '')).toBe(true);
    }
    // a curve that is not closed is measured too, also when it was not before; so is one measured by other rules than the present ones
    const half = flake('half');
    addCurveOfType(half, { anchors: [[0, 0, 0], [5, 0, 0]], points: [[0, 0, 0], [5, 0, 0]], anchorIndex: [0, 1], closed: false }, 'edge');
    const file = savedProject({ store: half, mesh: T.mesh });
    delete (file.project.derived as Record<string, unknown>).edgeSinuosity;
    expect(resultsToMeasure(batchSpecimen('x.ply', file, []))).toMatchObject({ sinuosity: true, regions: false });
    const old = savedProject(T), kept = (old.project.derived as unknown as { edgeSinuosity: { parameters: Record<string, number> } }).edgeSinuosity;
    expect(resultsToMeasure(batchSpecimen('x.ply', old, []))).toBeNull();
    kept.parameters = { ...kept.parameters };
    delete kept.parameters.BLUNT_RIM;
    expect(resultsToMeasure(batchSpecimen('x.ply', old, []))).toMatchObject({ sinuosity: true, regions: false });
  });

  it('an edge drawn open: a flake\'s has its values with its two ends on the platform; those a file of before has of one are not used', () => {
    // (a mesh with vertices beside the edge near enough to say that it is sharp)
    const fine = bulbed(true);
    addSymmetry(fine.store, { kind: 'curve', curveId: fine.store.state.curves[1].id }, [0, 0, 1]);
    const own = saved(fine), [winds] = table([own], 'edge_sinuosity.csv'), [sides] = table([own], 'symmetry.csv');
    expect([winds.curve_id, winds.curve_type, winds.closed]).toEqual(['C2', 'edge', 'false']);
    // (the rim lies in a plane, and winds where it goes over to the middle of the platform)
    for (const k of ['waviness_pct', 'roughness_pct']) expect(Number(winds[k])).toBeGreaterThan(0.1);
    // most of the way round, the platform left out
    expect(Number(winds.sharp_pct)).toBeGreaterThan(45);
    expect(Number(winds.sharp_pct)).toBeLessThan(70);
    expect([sides.source, sides.source_id]).toEqual(['curve', 'C2']);
    // (nearly all of it lies on one side of the edge's plane: its mirror image covers next to nothing of it)
    for (const [k, least] of [['volume_symmetry', 0.1], ['area_symmetry', 0.1], ['shape_symmetry', 0]] as const) expect(Number(sides[k]), k).toBeGreaterThan(least);

    // a core with an edge in two pieces and a closed curve, a reference on each
    const store = new ProjectStore(emptyProject()), axe = bluntMesh(), line = bluntLine('blunt-open'), n = line.length;
    updateSpecimen(store, { id: 'axe', unit: 'mm' });
    const open = (points: Vec3[]) => addCurveOfType(store, { anchors: [points[0], points[points.length - 1]], points, anchorIndex: [0, points.length - 1], closed: false }, 'core_edge');
    const first = open(line.slice(0, Math.floor(0.5 * n)));
    open(line.slice(Math.floor(0.6 * n)));
    const around = addCurve(store, { ...loop(bluntLine('blunt-edge')), attributes: { type: 'cortex' } });
    for (const c of [first, around]) addSymmetry(store, { kind: 'curve', curveId: c.id }, [0, 0, 1]);
    const whole = savedProject({ store, mesh: axe }), finished = batchSpecimen('x.ply', whole, []);
    expect(resultsToMeasure(finished)).toBeNull();
    expect(table([finished], 'symmetry.csv').map((r) => [r.source_id, r.volume_symmetry !== ''])).toEqual([['C1+C2', true], ['C3', true]]);
    // as such a file was: no ring, so neither value; the closed curve's stay as they are stored
    const derived = structuredClone(whole.project.derived) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    for (const k of ['SINUOSITY_POINTS', 'SHARP_LEAN', 'SHARP_REACH', 'RING_STEP_DEG', 'RING_MIN_TURN_DEG', 'BLUNT_RIM', 'BLUNT_REACH']) delete derived.symmetry.parameters[k];
    const [a, b] = derived.symmetry.refs;
    derived.symmetry.refs = [{ ...a, plane: null, volumeSymmetry: null, volumeA: null, volumeB: null, reasons: { volume: 'no_source', area: 'no_source', shape: 'no_source', deviation: 'no_source' } }, { ...b, volumeSymmetry: 0.123 }];
    derived.edgeSinuosity = { parameters: { SINUOSITY_POINTS: 1000 }, curves: [{ curveId: first.id, extent: null, waviness: null, roughness: null, sharp: null, empty: 'not_closed', stretches: [] }] };
    const old = batchSpecimen('x.ply', { project: { ...whole.project, derived }, measures: whole.measures }, []);
    expect(old.symmetry.map((v) => v.volumeSymmetry)).toEqual([0.123]);
    expect(resultsToMeasure(old)).toEqual({ angles: false, measures: false, retouch: false, regions: true, sinuosity: true });
    const again = withResults(old, resultsToMeasure(old)!, resultsOf(old.state, axe, resultsToMeasure(old)!));
    expect(texts(again)).toEqual(texts(finished));
    expect(resultsToMeasure(again)).toBeNull();
    // it cannot be: empty, and not what the file had
    const lost = withResults(old, resultsToMeasure(old)!, null);
    expect(table([lost], 'symmetry.csv').map((r) => [r.source_id, r.volume_symmetry])).toEqual([['C1+C2', ''], ['C3', '0.123']]);
    expect(table([lost], 'edge_sinuosity.csv').map((r) => [r.curve_id, r.waviness_pct])).toEqual([['C1+C2', '']]);
  });

  it('whatever the order of the model\'s triangles: the page\'s tree has another than the file, and the tables are the same', () => {
    // and half an edge that parts nothing: the layer goes all the way round a section, both ways, a vertex of the mesh on the edge or not
    const store = flake('round'), { positions, ringAt } = steppedTool(domeAt);
    const half = Array.from({ length: SEGMENTS / 2 + 1 }, (_, j) => [0, 1, 2].map((k) => positions[3 * (ringAt(30, true) + j) + k]) as Vec3);
    addCurveOfType(store, { anchors: [half[0], half[half.length - 1]], points: half, anchorIndex: [0, half.length - 1], closed: false }, 'edge');
    addRegion(store, half[4].map((x, k) => (k < 2 ? 0.9 * x : domeAt(27))) as Vec3, 'retouch', null);
    for (const x of [T, { store, mesh: T.mesh }]) {
      const cut = batchSpecimen('x.ply', early(savedProject(x)), []);
      const [as, other] = [T.mesh, reordered(T.mesh)].map((m) => texts(inFolder(cut, m, defaultSampling()).specimen));
      expect(as['retouch_angles.csv'].split('\n').length).toBeGreaterThan(50);
      expect(other).toEqual(as);
    }
  });

  it('one that cannot be measured: empty, not as it was stored', () => {
    const cut = withSampling(batchSpecimen('x.ply', early(savedProject(T)), []), defaultSampling());
    const lost = withResults(cut, resultsToMeasure(cut)!, null);
    const [row] = table([lost], 'flakes.csv');
    for (const k of ['erp', 'giur', 'invasiveness', 'length', 'bsa']) expect(row[k] ?? '', k).toBe('');
    for (const f of ['regions.csv', 'retouch_stations.csv', 'retouch_angles.csv', 'working_edges.csv', 'invasiveness.csv']) expect(table([lost], f), f).toEqual([]);
  });

  it('without the mark (a file of before): no station though retouch is marked is measured again, and no retouch marked is not', () => {
    // as an earlier version saved it before the stations were out: 0, not empty
    const zero = { ...toolSaved.retouchIndices!, erp: 0, giur: 0, invasiveness: 0, removed_volume: 0, stations: [], segments: [] };
    const old: BatchSpecimen = { ...toolSaved, retouchIndices: zero };
    for (const sampling of [defaultSampling(), folder((s) => setRetouchFitPct(s, 30))]) {
      const own = withSampling(old, sampling);
      expect(own.retouchIndices!.fitPct).toBe(15);
      expect(resultsToMeasure(own)).toEqual({ angles: false, measures: false, retouch: true, regions: false, sinuosity: false });
    }
    expect(texts(inFolder(old, T.mesh, defaultSampling()).specimen)).toEqual(texts(toolSaved));
    // nothing marked: 0 is what it is, by whatever fitted length
    expect([bulbedSaved.retouchIndices!.erp, bulbedSaved.retouchIndices!.stations]).toEqual([0, []]);
    for (const sampling of [defaultSampling(), folder((s) => setRetouchFitPct(s, 30))]) {
      const own = withSampling(bulbedSaved, sampling);
      expect(own.retouchIndices!.fitPct).toBe(sampling.retouch_fit_pct);
      expect(resultsToMeasure(own)).toBeNull();
    }
  });
});
