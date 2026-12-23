import { describe, expect, it } from 'vitest';
import { surfaceMeasures } from '../src/compute/measure';
import { signedVolume } from '../src/compute/meshGeometry';
import { againstReference, computePlane, planeChoices, referencePlane, type PlaneResult, type RegionFit } from '../src/compute/planes';
import { regionFitsSteps } from '../src/compute/projectRegions';
import { projectResultsSteps } from '../src/compute/projectResults';
import { runSync } from '../src/compute/steps';
import { addPlane, addRegion, addScarVector, addSymmetry, deleteCurve, deletePlane, deleteRegion, setPlaneCurve, setPlaneReference, setPlaneRegion, setRegionType, setSpecimenType } from '../src/core/actions';
import { computeDerived } from '../src/core/derived';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import type { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { storedMeshResults } from '../src/io/batch';
import { planesCsv, regionsCsv, scarVectorCsv } from '../src/io/csv';
import { arrowOf, curveOf, drawLoops, filling, projectOf } from './drawing';
import { discoid, movedDiscoid, type Discoid, type Mesh } from './meshes';

/** Stage 34n: planes fitted region by region, and their angles with a reference. */

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const N: Vec3 = [0, 0, 1];

/** The specimen's bounding box, for what goes by its size. */
function boxed(s: ProjectStore, m: Mesh): ProjectStore {
  const lo: Vec3 = [Infinity, Infinity, Infinity], hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  m.positions.forEach((x, i) => {
    lo[i % 3] = Math.min(lo[i % 3], x);
    hi[i % 3] = Math.max(hi[i % 3], x);
  });
  Object.assign(s.state.mesh!, { bboxMin: lo, bboxMax: hi });
  return s;
}

/** A discoid core with every scar a region: the first ones by their arrows, in their order, the others put there by hand. With its edge, or not. */
function filled(c: Discoid, arrows = c.scars.length, edge = true): ProjectStore {
  const s = boxed(projectOf(c, 'core'), c);
  if (edge) curveOf(s, c.rim, 'core_edge');
  drawLoops(s, c);
  for (const k of c.scars.slice(0, arrows)) arrowOf(s, k.start, k.end);
  filling(s, c).fill();
  for (const k of c.scars.slice(arrows)) addRegion(s, k.seed, 'scar', null);
  return s;
}

const fitsOf = (s: ProjectStore, m: Mesh): Map<string, RegionFit[]> =>
  runSync(regionFitsSteps(s.state, filling(s, m).layers, { positions: m.positions, index: m.index, offset: [0, 0, 0] }, signedVolume(m.positions, m.index) < 0 ? -1 : 1));
const planesOf = (s: ProjectStore, m: Mesh, fits = fitsOf(s, m)): PlaneResult[] => {
  const { vertices } = surfaceMeasures(m.positions, m.index);
  return s.state.planes.map((p) => computePlane(p, s.state, vertices, fits.get(p.id) ?? null));
};
const rowsOf = (text: string): Array<Record<string, string>> => {
  const [head, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};
const exported = (s: ProjectStore, m: Mesh) => rowsOf(planesCsv(s.state, planesOf(s, m), { excelBom: false }));

/** Turned about a skew axis and set down far from the origin. */
function turned(p: Vec3): Vec3 {
  const [a, b, c] = [0.7, -1.1, 2.3];
  const rz: Vec3 = [Math.cos(a) * p[0] - Math.sin(a) * p[1], Math.sin(a) * p[0] + Math.cos(a) * p[1], p[2]];
  const rx: Vec3 = [rz[0], Math.cos(b) * rz[1] - Math.sin(b) * rz[2], Math.sin(b) * rz[1] + Math.cos(b) * rz[2]];
  const ry: Vec3 = [Math.cos(c) * rx[0] + Math.sin(c) * rx[2], rx[1], -Math.sin(c) * rx[0] + Math.cos(c) * rx[2]];
  return [ry[0] + 140, ry[1] - 60, ry[2] + 85];
}

const [UP, DOWN] = [35, 25];
const FLAT = discoid(UP, DOWN, 0, 0, 16);

describe('a plane for each region of a type', () => {
  it('a discoid of flat scars, 35° on one side of its edge and 25° on the other: the exported angles are those, however it is turned', () => {
    for (const c of [FLAT, movedDiscoid(FLAT, turned)]) {
      const s = filled(c);
      expect(s.state.regions).toHaveLength(18);
      addPlane(s, planeChoices(s.state).find((x) => x.key === 'core_edge')!, [0, 0, -1]);
      addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
      const rows = exported(s, c), group = rows.filter((r) => r.method === 'each_region');
      expect(rows.map((r) => r.plane_id)).toEqual(['P1', ...new Array(18).fill('P2')]);
      expect(group.map((r) => r.region_id)).toEqual(s.state.regions.map((r) => r.label));
      const middle = c.scars.reduce<Vec3>((a, k) => [0, 1, 2].map((i) => a[i] + k.seed[i] / 18) as Vec3, [0, 0, 0]);
      const sides: Record<string, Set<string>> = { up: new Set(), down: new Set() };
      for (const [i, r] of group.entries()) {
        const k = c.scars[i], center = [r.center_x, r.center_y, r.center_z].map(Number) as Vec3, normal = [r.normal_x, r.normal_y, r.normal_z].map(Number) as Vec3;
        expect(Math.abs(Number(r.reference_angle_deg) - (k.side === 'up' ? UP : DOWN)), r.region_id).toBeLessThan(0.1);
        expect(r.reference_plane).toBe('P1');
        sides[k.side].add(r.reference_side);
        // out of the core
        expect(dot(normal, center.map((x, j) => x - middle[j]) as Vec3)).toBeGreaterThan(0);
        expect(Number(r.rms)).toBeLessThan(1e-4);
      }
      expect([...sides.up, ...sides.down].sort()).toEqual(['negative', 'positive']);
    }
  });

  it('each has its region’s own area and its scar, drawn with an arrow or not', () => {
    const c = FLAT, s = filled(c, 4, false);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const rows = exported(s, c);
    const pieces = filling(s, c).layers;
    expect(rows.map((r) => r.scar_id)).toEqual(s.state.regions.map((r) => s.state.scars.find((x) => x.id === r.scarId)?.label ?? ''));
    expect(new Set(rows.map((r) => r.scar_id)).size).toBe(18);
    expect(rows.every((r) => r.scar_id && !r.curve_ids)).toBe(true);
    rows.forEach((r, i) => expect(Number(r.area)).toBeCloseTo(pieces.lower.areas[pieces.lowerComponent[i]], 5));
    // (as the table of the regions has them)
    const { results } = runSync(projectResultsSteps(s.state, { positions: c.positions, index: c.index, offset: [0, 0, 0] }, { angles: false, measures: false, retouch: false, regions: true, sinuosity: false })).regions!;
    expect(rowsOf(regionsCsv(s.state, results, { excelBom: false })).map((r) => r.area)).toEqual(rows.map((r) => r.area));
    // no reference: none of the three
    expect(referencePlane(s.state)).toBeNull();
    for (const r of rows) expect([r.reference_plane, r.reference_angle_deg, r.reference_side]).toEqual(['', '', '']);
  });

  it('hollow scars: the distance from the plane is that of their vertices, each by the surface it stands for', () => {
    const c = discoid(UP, DOWN, 1.5, 1, 24);
    const s = filled(c);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const { layers } = filling(s, c), [group] = planesOf(s, c);
    for (const i of [0, 7, 12]) {
      const p = group.regions![i], piece = layers.lowerComponent[i];
      // over again, from the triangles
      const weight = new Map<number, number>();
      const at = (v: number): Vec3 => [c.positions[3 * v], c.positions[3 * v + 1], c.positions[3 * v + 2]];
      let area = 0;
      for (let t = 0; t < layers.lower.region.length; t++) {
        if (layers.lower.region[t] !== piece) continue;
        const vs = [0, 1, 2].map((k) => c.index[3 * t + k]), [a, b, d] = vs.map(at);
        const u = [0, 1, 2].map((k) => b[k] - a[k]), v = [0, 1, 2].map((k) => d[k] - a[k]);
        const w = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
        area += w;
        for (const x of vs) weight.set(x, (weight.get(x) ?? 0) + w / 3);
      }
      const total = [...weight.values()].reduce((x, y) => x + y, 0);
      const mean = [0, 1, 2].map((k) => [...weight].reduce((x, [v, w]) => x + w * at(v)[k], 0) / total) as Vec3;
      const rms = Math.sqrt([...weight].reduce((x, [v, w]) => x + w * dot(at(v).map((q, k) => q - mean[k]) as Vec3, p.normal!) ** 2, 0) / total);
      expect(p.rms).toBeCloseTo(rms, 9);
      expect(p.rms).toBeGreaterThan(0.2);
      expect(p.area).toBeCloseTo(area, 6);
      p.center!.forEach((x, k) => expect(x).toBeCloseTo(mean[k], 6));
    }
  });

  it('a mesh wound the other way gives the same planes; the drawing’s outline goes round the region', () => {
    const inward: Discoid = { ...FLAT, index: Uint32Array.from(FLAT.index, (_, i) => FLAT.index[3 * Math.floor(i / 3) + [0, 2, 1][i % 3]]) };
    const [a, b] = [FLAT, inward].map((c) => {
      const s = filled(c);
      addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
      return { s, fits: [...fitsOf(s, c).values()][0] };
    });
    for (const [i, f] of a.fits.entries()) {
      f.normal.forEach((x, k) => expect(b.fits[i].normal[k]).toBeCloseTo(x, 9));
      // (a triangle)
      const k = FLAT.scars[i];
      for (const corner of [k.outline[0], k.outline[16], k.outline[32]]) expect(Math.min(...f.outline!.map((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1], p[2] - corner[2])))).toBeLessThan(1e-4);
      for (const p of f.outline!) expect(Math.abs(dot(p.map((x, j) => x - f.centroid[j]) as Vec3, f.normal))).toBeLessThan(1e-6);
    }
  });

  it('follows the regions: one added, deleted or of another type; a region without a place on the mesh has a row and no plane', () => {
    const s = filled(FLAT);
    const group = addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const labels = () => planesOf(s, FLAT)[0].regions!.map((r) => s.state.regions.find((x) => x.id === r.regionId)!.label);
    expect(labels()).toHaveLength(18);
    const [first, second] = s.state.regions;
    deleteRegion(s, first.id);
    setRegionType(s, second.id, 'cortex', null);
    expect(labels()).toHaveLength(16);
    addRegion(s, FLAT.scars[0].seed, 'scar', null);
    expect(labels()).toHaveLength(17);
    s.history.undo();
    s.history.undo();
    s.history.undo();
    expect(labels()).toHaveLength(18);
    // before the regions are known: a group with nothing in it yet
    const none = computePlane(s.plane(group.id)!, s.state, null, null);
    expect([none.valid, none.regions!.length, none.regions!.some((r) => r.valid)]).toEqual([false, 18, false]);
    const rows = rowsOf(planesCsv(s.state, [none], { excelBom: false }));
    expect(rows).toHaveLength(18);
    expect([rows[0].region_id, rows[0].area, rows[0].center_x, rows[0].m33]).toEqual([s.state.regions[0].label, '', '', '']);
    // none of the type left: no row
    for (const r of [...s.state.regions]) deleteRegion(s, r.id);
    expect(exported(s, FLAT)).toEqual([]);
  });

  it('is saved with its type, and with every plane; a file of before has none and an automatic reference', () => {
    const s = filled(FLAT);
    const edge = addPlane(s, { method: 'curves', curveIds: [s.state.curves[0].id] }, N);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    setPlaneReference(s, 'none');
    const fits = fitsOf(s, FLAT), { vertices } = surfaceMeasures(FLAT.positions, FLAT.index);
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, 'test', { ...storedMeshResults({}, s.state), vertices, regionFits: fits })));
    expect(file.annotations.planes[1]).toMatchObject({ method: 'each_region', regionType: 'scar' });
    expect(file.planeReference).toBe('none');
    expect(file.derived.planes[1].regions).toHaveLength(18);
    expect(file.derived.planes[1].regions[4]).toMatchObject({ regionId: s.state.regions[4].id, valid: true, area: fits.get(s.state.planes[1].id)![4].area });
    const read = parseProjectFile(file);
    expect(read.planes).toEqual(s.state.planes);
    expect(read.planeReference).toBe('none');
    setPlaneReference(s, edge.id);
    expect(parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, 'test')))).planeReference).toBe(edge.id);
    delete file.planeReference;
    file.annotations.planes = file.annotations.planes.slice(0, 1).map(({ regionType: _, ...p }: Record<string, unknown>) => p);
    const old = parseProjectFile(file);
    expect([old.planeReference, old.planes[0].regionType]).toEqual(['auto', null]);
    expect(referencePlane(old)?.id).toBe(edge.id);
  });

  it('a project file that names its model and says nothing of its size has the same rows', () => {
    const s = filled(FLAT);
    addPlane(s, { method: 'curves', curveIds: [s.state.curves[0].id] }, N);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const rows = exported(s, FLAT);
    const { fileName, sha256 } = s.state.mesh!;
    Object.assign(s.state, { mesh: { fileName, sha256 } });
    expect(exported(s, FLAT)).toEqual(rows);
  });

  it('is no plane to take a symmetry from', () => {
    const s = filled(FLAT);
    const group = addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    addSymmetry(s, { kind: 'plane', planeId: group.id }, N);
    expect(computeDerived(s.state).planes[0].valid).toBe(false);
  });
});

describe('the region of the upper layer an arrow starts in', () => {
  /** The two sides of the core as regions of the upper layer, and a scar on one of them. */
  const sides = (type: 'core' | 'generic' = 'core') => {
    const s = boxed(projectOf(FLAT, type), FLAT);
    curveOf(s, FLAT.rim, 'core_edge');
    drawLoops(s, FLAT);
    const at = (side: string) => FLAT.scars.find((k) => k.side === side)!.seed;
    addRegion(s, at('up'), 'scar', null);
    addRegion(s, at('up'), 'flaking_surface', null);
    addRegion(s, at('down'), 'platform', null);
    return s;
  };
  const starts = (s: ProjectStore) => {
    const r = runSync(projectResultsSteps(s.state, { positions: FLAT.positions, index: FLAT.index, offset: [0, 0, 0] }, { angles: false, measures: false, retouch: false, regions: true, sinuosity: false })).regions!;
    return rowsOf(scarVectorCsv(s.state, { excelBom: false }, null, r.startRegions)).map((x) => x.start_region);
  };

  it('its label, from a start on the core’s edge too; the region of a scar is not one', () => {
    const s = sides();
    const up = FLAT.scars[2], down = FLAT.scars[11];
    arrowOf(s, up.start, up.end);
    arrowOf(s, down.start, down.end);
    // from the rim itself, and from an end of a scar on it
    arrowOf(s, FLAT.rim[5], up.end);
    arrowOf(s, down.outline[16], down.end);
    expect([up.side, down.side]).toEqual(['up', 'down']);
    const [flaking, platform] = [s.state.regions[1].label, s.state.regions[2].label];
    expect(starts(s)).toEqual([flaking, platform, expect.any(String), platform]);
    // the platform taken away: the arrows on it start in none
    deleteRegion(s, s.state.regions[2].id);
    expect(starts(s).filter((x) => x === platform)).toEqual([]);
    expect(starts(s)[0]).toBe(flaking);
  });

  it('empty on a generic specimen, and without the results', () => {
    const s = sides('generic');
    arrowOf(s, FLAT.scars[2].start, FLAT.scars[2].end);
    expect(starts(s)).toEqual(['']);
    const core = sides();
    arrowOf(core, FLAT.scars[2].start, FLAT.scars[2].end);
    expect(rowsOf(scarVectorCsv(core.state, { excelBom: false })).map((x) => x.start_region)).toEqual(['']);
  });
});

describe('what a plane can be fitted to', () => {
  it('a core: its edge, the whole of it, each type of its regions, curves, regions and scars; only what there is', () => {
    const s = projectOf(FLAT, 'core');
    const keys = () => planeChoices(s.state).map((c) => (c.regionType === undefined ? c.key : `${c.regionType} ${c.count}`));
    expect(keys()).toEqual(['all_vertices']);
    const rim = curveOf(s, FLAT.rim, 'scar_boundary');
    expect(keys()).toEqual(['all_vertices', 'curves']);
    const edge = curveOf(s, FLAT.rim, 'core_edge');
    for (const type of ['cortex', 'scar', 'my type', 'scar']) addRegion(s, FLAT.scars[0].seed, type, null);
    addScarVector(s, { start: FLAT.scars[0].start, end: FLAT.scars[0].end, startNormal: N, endNormal: N });
    expect(keys()).toEqual(['core_edge', 'all_vertices', 'scar 2', 'cortex 1', 'my type 1', 'curves', 'region', 'scar_directions', 'scar_starts']);
    expect(planeChoices(s.state)[0].curveIds).toEqual([edge.id]);
    // (a plane of the curves to choose starts with none)
    const p = addPlane(s, planeChoices(s.state).find((c) => c.key === 'curves')!, N);
    expect(p.curveIds).toEqual([]);
    expect(rim.id).not.toBe(edge.id);
  });

  it('a flake: its regions and curves', () => {
    const s = projectOf(FLAT, 'core');
    setSpecimenType(s, 'flake');
    curveOf(s, FLAT.rim, 'edge');
    addScarVector(s, { start: FLAT.scars[0].start, end: FLAT.scars[0].end, startNormal: N, endNormal: N });
    addRegion(s, FLAT.scars[0].seed, 'ventral', null);
    expect(planeChoices(s.state).map((c) => c.key)).toEqual(['each_region', 'curves', 'region']);
  });
});

describe('the reference', () => {
  it('by itself the first plane fitted to core edges only; one chosen instead; none; back to the automatic one; a deleted one is as none chosen', () => {
    const s = projectOf(FLAT, 'core');
    const other = curveOf(s, FLAT.rim, 'scar_boundary'), edge = curveOf(s, FLAT.rim, 'core_edge');
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const whole = addPlane(s, { method: 'all_vertices' }, N);
    const mixed = addPlane(s, { method: 'curves', curveIds: [edge.id, other.id] }, N);
    expect(referencePlane(s.state)).toBeNull();
    const own = addPlane(s, { method: 'curves', curveIds: [edge.id] }, N);
    expect(referencePlane(s.state)?.id).toBe(own.id);
    setPlaneCurve(s, mixed.id, other.id, false);
    expect(referencePlane(s.state)?.id).toBe(mixed.id);
    s.history.undo();
    setPlaneReference(s, whole.id);
    expect(referencePlane(s.state)?.id).toBe(whole.id);
    setPlaneReference(s, 'none');
    expect(referencePlane(s.state)).toBeNull();
    setPlaneReference(s, 'auto');
    expect(referencePlane(s.state)?.id).toBe(own.id);
    s.history.undo();
    s.history.undo();
    expect(referencePlane(s.state)?.id).toBe(whole.id);
    deletePlane(s, whole.id);
    expect(referencePlane(s.state)?.id).toBe(own.id);
    deleteCurve(s, edge.id);
    expect(referencePlane(s.state)).toBeNull();
  });

  it('an outward normal’s angle goes from 0 to 180° on either side; any other plane’s is the acute one', () => {
    const at = (deg: number, z: number) => ({ center: [3, 0, z] as Vec3, normal: [Math.sin((deg * Math.PI) / 180), 0, Math.cos((deg * Math.PI) / 180)] as Vec3 });
    for (const n of [N, [0, 0, -1] as Vec3]) {
      const reference = { center: [0, 0, 0] as Vec3, normal: n };
      for (const deg of [0, 20, 90, 130, 180]) {
        const above = againstReference(at(deg, 2), reference, 10, true), below = againstReference(at(180 - deg, -2), reference, 10, true);
        expect(above.angle).toBeCloseTo(deg, 9);
        expect(below.angle).toBeCloseTo(deg, 9);
        expect([above.side, below.side]).toEqual(n[2] > 0 ? ['positive', 'negative'] : ['negative', 'positive']);
        expect(againstReference(at(deg, 2), reference, 10, false).angle).toBeCloseTo(Math.min(deg, 180 - deg), 9);
      }
      // its centre on the reference: on neither side
      expect(againstReference(at(130, 1e-9), reference, 10, true)).toEqual({ angle: expect.closeTo(50, 9), side: null });
    }
  });

  it('a plane of several regions together is a single one: the acute angle, their labels, the area of them all', () => {
    const s = filled(FLAT);
    addPlane(s, planeChoices(s.state)[0], N);
    const both = addPlane(s, { method: 'region' }, N);
    for (const i of [0, 1]) setPlaneRegion(s, both.id, s.state.regions[i].id, true);
    // looked at from below
    const one = addPlane(s, { method: 'region' }, [0, 0, -1]);
    setPlaneRegion(s, one.id, s.state.regions[0].id, true);
    addPlane(s, { method: 'each_region', regionType: 'scar' }, N);
    const [edge, two, single, first, second] = exported(s, FLAT);
    expect([edge.curve_ids, edge.region_id, edge.area, edge.reference_plane, edge.reference_angle_deg]).toEqual(['C1', '', '', '', '']);
    expect([two.method, two.region_type, two.region_id, two.scar_id, two.curve_ids]).toEqual(['region', '', `${first.region_id} ${second.region_id}`, '', '']);
    expect(Number(two.area)).toBeCloseTo(Number(first.area) + Number(second.area), 4);
    expect(Number(single.normal_z)).toBeCloseTo(-Number(first.normal_z), 5);
    expect(Number(single.reference_angle_deg)).toBeCloseTo(UP, 3);
    expect([first.region_type, first.curve_ids]).toEqual(['scar', '']);
    expect(first.region_id).toBe('R1');
  });
});
