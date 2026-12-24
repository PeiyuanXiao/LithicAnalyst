import { describe, expect, it } from 'vitest';
import { buildAdjacency } from '../src/compute/curvature';
import { buildEdges } from '../src/compute/meshGeometry';
import { polylineEdges, regionsSteps, resolveRegions, scarCandidates, startPiece } from '../src/compute/regions';
import { mergePieces } from '../src/compute/retouchBand';
import { runSync } from '../src/compute/steps';
import { PathSearch } from '../src/compute/surfacePath';
import { addRegion, addScarVector, deleteRegion, setRegionScar, setRegionType, setRelation } from '../src/core/actions';
import { parseProjectFile, serializeProject, upgradeDerived } from '../src/core/schema';
import { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { storedMeshResults } from '../src/io/batch';
import { measurementsCsv, regionsCsv } from '../src/io/csv';
import { box } from './meshes';

describe('regions bounded by curves', () => {
  const b = box([2, 2, 2], 4);
  const vc = b.positions.length / 3;
  const edges = buildEdges(b.index, vc);
  const P = (v: number): Vec3 => [b.positions[3 * v], b.positions[3 * v + 1], b.positions[3 * v + 2]];
  const nearest = (p: Vec3) => {
    let best = 0, bd = Infinity;
    for (let v = 0; v < vc; v++) {
      const d = Math.hypot(P(v)[0] - p[0], P(v)[1] - p[1], P(v)[2] - p[2]);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  };
  const search = new PathSearch(b.positions, buildAdjacency(b.index, vc));
  const path = (a: number, c: number) => {
    search.start(a, null);
    return search.reach(c) ? search.path(c) : null;
  };
  // a closed curve around the box at mid-height, given only by its four corners: the gaps are filled along mesh edges
  const ring: Vec3[] = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0]];
  const faceOf = (p: Vec3) => {
    // the triangle whose centroid is nearest
    let best = 0, bd = Infinity;
    for (let t = 0; t < b.index.length / 3; t++) {
      const c = [0, 1, 2].map((k) => (P(b.index[3 * t])[k] + P(b.index[3 * t + 1])[k] + P(b.index[3 * t + 2])[k]) / 3);
      const d = Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]);
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    return best;
  };

  it('split the surface where curves close, with exact areas', () => {
    const barrier = polylineEdges(ring, true, nearest, edges, path);
    expect(barrier.length / 2).toBe(16);
    const part = runSync(regionsSteps(b.positions, b.index, edges, barrier));
    expect(part.count).toBe(2);
    expect([...part.areas].sort()).toEqual([12, 12]);
    // an open curve does not close anything
    const open = polylineEdges(ring, false, nearest, edges, path);
    expect(runSync(regionsSteps(b.positions, b.index, edges, open)).count).toBe(1);
  });

  it('know where they lie: a face of the box is about its centre, and moves with the mesh; pieces taken together weigh by their areas', () => {
    const face: Vec3[] = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]];
    const part = runSync(regionsSteps(b.positions, b.index, edges, polylineEdges(face, true, nearest, edges, path)));
    const s = new ProjectStore();
    addRegion(s, [0.1, 0.1, 1], 'cortex', null);
    addRegion(s, [0.1, 0.1, -1], 'joint', null);
    // (and one whose place is not on the mesh)
    addRegion(s, [9, 9, 9], 'damage', null);
    const at = [part.region[faceOf([0, 0, 1])], part.region[faceOf([0, 0, -1])], -1];
    const near = (got: Vec3 | null, want: Vec3) => got!.forEach((x, k) => expect(x).toBeCloseTo(want[k], 9));
    for (const offset of [[0, 0, 0], [120, -45, 3]] as Vec3[]) {
      const { results } = resolveRegions(s.state.regions, at, part, null, offset);
      expect(results.map((r) => r.area)).toEqual([4, 20, null]);
      near(results[0].centroid, [offset[0], offset[1], offset[2] + 1]);
      // the other five faces: four about the middle, one at −1
      near(results[1].centroid, [offset[0], offset[1], offset[2] - 1 / 5]);
      expect(results[2].centroid).toBeNull();
    }
    const { partition: whole } = mergePieces(part, [[0, 1]]);
    expect([whole.count, ...whole.areas]).toEqual([1, 24]);
    whole.moments.forEach((x) => expect(x).toBeCloseTo(0, 9));
  });

  it('take their type from seeds, count each piece once, and flag two seeds in one piece', () => {
    const s = new ProjectStore();
    const arrow = addScarVector(s, { start: [0, 0, 1], end: [0.5, 0, 1], startNormal: [0, 0, 1], endNormal: [0, 0, 1] });
    const top = addRegion(s, [0.1, 0.1, 1], 'scar', arrow.id);
    const bottom = addRegion(s, [0.1, 0.1, -1], 'cortex', null);
    expect(s.state.scars).toHaveLength(1);
    const part = runSync(regionsSteps(b.positions, b.index, edges, polylineEdges(ring, true, nearest, edges, path)));
    const comp = s.state.regions.map((r) => part.region[faceOf(r.seed)]);
    const { results, totals } = resolveRegions(s.state.regions, comp, part);
    expect(results.map((r) => [r.label, r.type, r.area, r.conflict])).toEqual([
      ['R1', 'scar', 12, false],
      ['R2', 'cortex', 12, false],
    ]);
    expect(totals).toEqual({ scar: 12, cortex: 12, joint: 0, damage: 0, flaking_surface: 0, platform: 0, flaking_platform: 0, ventral: 0, dorsal: 0, back: 0, retouch: 0 });

    // a second seed in the bottom half: conflict, and the half counts once
    addRegion(s, [0.5, 0.5, -1], 'joint', null);
    const comp2 = s.state.regions.map((r) => part.region[faceOf(r.seed)]);
    const two = resolveRegions(s.state.regions, comp2, part);
    expect(two.results.map((r) => r.conflict)).toEqual([false, true, true]);
    expect(two.totals.joint).toBe(0);

    // a scar region without an arrow gets a scar without a direction, in the same undo step
    setRegionType(s, bottom.id, 'scar', null);
    expect(s.state.scars).toHaveLength(2);
    expect(s.state.scars[1].vector).toBeNull();
    expect(s.region(bottom.id)!.scarId).toBe(s.state.scars[1].id);
    // …and loses it again when it stops being a scar
    setRegionType(s, bottom.id, 'damage', null);
    expect(s.state.scars).toHaveLength(1);
    s.history.undo();
    expect(s.state.scars).toHaveLength(2);
    s.history.undo();
    expect(s.state.scars).toHaveLength(1);
    expect(s.region(bottom.id)!.type).toBe('cortex');

    deleteRegion(s, top.id);
    expect(s.state.regions.map((r) => r.label)).toEqual(['R2', 'R3']);
    s.history.undo();
    const back = parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0'))));
    expect(back.regions).toEqual(s.state.regions);
    expect(back.nextRegionNumber).toBe(4);

    expect(regionsCsv(s.state, results, { excelBom: false })).toBe('specimen_id,region_id,type,scar_id,series_id,series_order,order_in_series,area,unit,centroid_x,centroid_y,centroid_z,parent_region,retouch_layer,note\n,R1,scar,S1,,,,12,mm,0,0,0.666667,,,\n,R2,cortex,,,,,12,mm,0,0,-0.666667,,,\n');
    expect(measurementsCsv(s.state, null, { excelBom: false }, totals).split('\n')[1].endsWith(',,12,12,0,0,')).toBe(true);
  });

  it('the ratio of cortex in a file of before 34s is not read, nor written again', () => {
    const s = new ProjectStore();
    addRegion(s, [0.1, 0.1, -1], 'cortex', null);
    const part = runSync(regionsSteps(b.positions, b.index, edges, polylineEdges(ring, true, nearest, edges, path)));
    const { results, totals } = resolveRegions(s.state.regions, s.state.regions.map((r) => part.region[faceOf(r.seed)]), part);
    expect(totals.cortex).toBe(12);
    const stored = (regionTotals: object) => upgradeDerived({ regions: results, regionTotals });
    expect(stored({ ...totals, cortexRatio: 0.5 })).toEqual(stored(totals));
    // (a project of a folder is written without its model when the folder's IGES files are imported)
    const again = serializeProject(s.state, '0.2.0', storedMeshResults(stored({ ...totals, cortexRatio: 0.5 }), s.state));
    expect(again.derived.regionTotals).toEqual(totals);
  });
});

describe('the scar a region links to (34e)', () => {
  // a plane cut by a boundary band |x| < 0.5 (a core's edge): piece 0 on its left, piece 1 on its right; mean edge 0.25, and an open mesh
  const pieceAt = (p: Vec3) => (p[0] <= -0.5 ? 0 : p[0] >= 0.5 ? 1 : -1);
  const starting = (start: Vec3, end: Vec3) => startPiece({ start, end }, { meanEdge: 0.25, size: null }, pieceAt);

  it('an arrow starting in a piece: that piece', () => {
    expect(starting([2, 0, 0], [8, 0, 0])).toBe(1);
    expect(starting([-2, 0, 0], [-8, 0, 0])).toBe(0);
  });

  it('an arrow starting on the boundary: the piece it points into', () => {
    expect(starting([0, 0, 0], [10, 0, 0])).toBe(1);
    expect(starting([0, 0, 0], [-10, 0, 0])).toBe(0);
    // however short, and along the boundary: in none
    expect(starting([0, 0, 0], [0.6, 0, 0])).toBe(1);
    expect(starting([0, 0, 0], [0, 10, 0])).toBe(-1);
  });

  it('one candidate is linked; two are not (the user says which); one of two already taken leaves the other', () => {
    const a = { id: 'a', vector: { start: [0, 0, 0] as Vec3, end: [10, 0, 0] as Vec3 } };
    const b = { id: 'b', vector: { start: [3, 0, 0] as Vec3, end: [9, 1, 0] as Vec3 } };
    const c = { id: 'c', vector: { start: [0, 0, 0] as Vec3, end: [-10, 0, 0] as Vec3 } };
    const none = { id: 'n', vector: null };
    const of = ({ start, end }: { start: Vec3; end: Vec3 }) => starting(start, end);
    expect(scarCandidates([a, c, none], 1, of)).toEqual({ ids: ['a'], sole: 'a' });
    expect(scarCandidates([a, b, c], 1, of)).toEqual({ ids: ['a', 'b'], sole: null });
    expect(scarCandidates([a, b, c], 1, of, new Set(['b']))).toEqual({ ids: ['a', 'b'], sole: 'a' });
    expect(scarCandidates([a, b, c], 0, of).sole).toBe('c');
    expect(scarCandidates([a, b, c], -1, of)).toEqual({ ids: [], sole: null });
  });

  it('linked to another scar: the scar the region made goes in the same step, unless a relation or a sequence uses it', () => {
    const arrow = (x: number) => ({ start: [x, 0, 1] as Vec3, end: [x + 0.5, 0, 1] as Vec3, startNormal: [0, 0, 1] as Vec3, endNormal: [0, 0, 1] as Vec3 });
    const s = new ProjectStore();
    const other = addScarVector(s, arrow(0));
    const r = addRegion(s, [0, 0, 1], 'scar', null);
    const made = r.scarId!;
    expect(s.scar(made)?.vector).toBeNull();
    setRegionScar(s, r.id, other.id);
    expect(s.scar(made)).toBeUndefined();
    expect(s.region(r.id)?.scarId).toBe(other.id);
    s.history.undo();
    expect(s.scar(made)).toBeDefined();
    expect(s.region(r.id)?.scarId).toBe(made);
    // in a relation: it stays
    setRelation(s, made, other.id, 'a_cuts_b');
    setRegionScar(s, r.id, other.id);
    expect(s.scar(made)).toBeDefined();
    expect(s.region(r.id)?.scarId).toBe(other.id);
  });
});
