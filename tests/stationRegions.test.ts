import { describe, expect, it } from 'vitest';
import { stationSideDistance } from '../src/compute/projectRegions';
import { projectResultsSteps, type ProjectResults } from '../src/compute/projectResults';
import { runSync } from '../src/compute/steps';
import { addRegion, addSamplingValue, deleteRegion, setCurveEdgeAngle } from '../src/core/actions';
import type { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { edgeAnglesCsv, regionsCsv } from '../src/io/csv';
import { arrowOf, curveOf, filling, lengthsOf, projectOf } from './drawing';
import { discoid, mapped, movedDiscoid, rigid, type Discoid, type Mesh } from './meshes';

/** Stage 34p: the regions on either side of an edge's stations, and where a region's surface lies. */

const plain = { excelBom: false };
const rowsOf = (text: string): Array<Record<string, string>> => {
  const [head, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};

/** A discoid with its edge, drawn either way round, its ridges, an arrow in every scar, and all of the pieces filled. */
function filled(c: Discoid, reversed = false): ProjectStore {
  const s = projectOf(c, 'core');
  curveOf(s, reversed ? [...c.rim].reverse() : c.rim, 'core_edge');
  for (const k of c.scars) curveOf(s, k.ridge, 'scar_boundary', false);
  for (const k of c.scars) arrowOf(s, k.start, k.end);
  filling(s, c).fill();
  addSamplingValue(s, 'edge', 10);
  return s;
}

const measured = (s: ProjectStore, m: Mesh, offset: Vec3 = [0, 0, 0]): ProjectResults =>
  runSync(projectResultsSteps(s.state, { positions: m.positions, index: m.index, offset }, { angles: true, measures: false, retouch: false, regions: true, sinuosity: false }));
/** The rows of edge_angles.csv, one a station. */
const stations = (s: ProjectStore, m: Mesh, offset?: Vec3): Array<Record<string, string>> => {
  const r = measured(s, m, offset);
  return rowsOf(edgeAnglesCsv(s.state, r.angles!.edge, plain, r.regions!.stationRegions)).filter((x) => x.method === 'three_points');
};
const at = (r: Record<string, string>): Vec3 => [Number(r.x), Number(r.y), Number(r.z)];
/** The scar each side of a station shows, by the scar its region belongs to (its place in the list; −1: none). */
const scarOf = (s: ProjectStore, label: string): number => {
  const region = s.state.regions.find((r) => r.label === label);
  return region ? s.state.scars.findIndex((k) => k.id === region.scarId) : -1;
};

const HOLLOW = discoid(35, 25, 1.2, 0.3, 16);
const A_SIDE = HOLLOW.scars.length / 2;
/** Which stretch of the rim a place lies on: scar i of the upper face and scar i of the lower one meet along it. A corner (to a hundredth of a millimetre) is on two. */
const stretches = (p: Vec3): number[] => {
  const x = ((Math.atan2(p[1], p[0]) / (2 * Math.PI)) * A_SIDE + A_SIDE) % A_SIDE, corner = Math.round(x);
  const c = HOLLOW.rim[(corner % A_SIDE) * (HOLLOW.rim.length / A_SIDE)];
  return Math.hypot(p[0] - c[0], p[1] - c[1]) < 0.01 ? [corner % A_SIDE, (corner + A_SIDE - 1) % A_SIDE] : [Math.floor(x)];
};
/** The scars on the left and on the right of a station are the two that meet where it lies: which stretch that is (−1: they are not). `left`: the face on the left. */
const meets = (s: ProjectStore, r: Record<string, string>, left: 'up' | 'down' = 'up'): number => {
  const [up, down] = (left === 'up' ? [r.region_left, r.region_right] : [r.region_right, r.region_left]).map((l) => scarOf(s, l));
  return up >= 0 && down === A_SIDE + up && stretches(at(r)).includes(up) ? up : -1;
};

describe('the regions beside the stations of an edge', () => {
  it('of a discoid with every scar filled: the two scars that meet there; the upper one is on the left of an edge drawn against the clock, seen from above', () => {
    const s = filled(HOLLOW), rows = stations(s, HOLLOW);
    expect(s.state.regions).toHaveLength(18);
    expect(rows.length).toBeGreaterThan(170);
    // all of the scars, each along its own stretch
    expect(new Set(rows.map((r) => meets(s, r)))).toEqual(new Set(Array(A_SIDE).keys()));
    // on the edge itself
    for (const r of rows) expect(Math.abs(Number(r.z)), `station ${r.station}`).toBeLessThan(1e-6);
  });

  it('drawn the other way round: left and right change places', () => {
    const s = filled(HOLLOW, true), rows = stations(s, HOLLOW);
    expect(new Set(rows.map((r) => meets(s, r, 'down')))).toEqual(new Set(Array(A_SIDE).keys()));
  });

  it('turned and moved, the mesh kept about its own centre, its triangles wound inward, or a hole in it: the same', () => {
    const s = filled(HOLLOW), want = stations(s, HOLLOW).map((r) => [r.region_left, r.region_right]);
    const said = (rows: Array<Record<string, string>>) => rows.map((r) => [r.region_left, r.region_right]);
    // (the regions lie at the same places of the surface; their labels go by the order they were filled in)
    const f = rigid([1, -2, 0.5], 71, [300, -120, 50]);
    const far = filled(movedDiscoid(HOLLOW, f));
    const local = mapped(HOLLOW, (p) => f(p).map((x, k) => x - [300, -120, 50][k]) as Vec3);
    expect(said(stations(far, local, [300, -120, 50])).map((x) => x.map((l) => scarOf(far, l)))).toEqual(want.map((x) => x.map((l) => scarOf(s, l))));

    const inward = HOLLOW.index.slice();
    for (let t = 0; t < inward.length; t += 3) [inward[t + 1], inward[t + 2]] = [inward[t + 2], inward[t + 1]];
    expect(said(stations(s, { positions: HOLLOW.positions, index: inward }))).toEqual(want);

    // open, it has no size S and no angles; what lies beside the edge is told all the same
    const keep: number[] = [], P = HOLLOW.positions;
    for (let t = 0; t < HOLLOW.index.length; t += 3) {
      const [a, b, c] = HOLLOW.index.slice(t, t + 3);
      if (!(P[3 * a + 2] > 0 && Math.hypot(P[3 * a], P[3 * a + 1]) < 4)) keep.push(a, b, c);
    }
    const open: Mesh = { positions: P, index: Uint32Array.from(keep) };
    expect(lengthsOf(open).size).toBeNull();
    const rows = stations(s, open);
    expect(said(rows)).toEqual(want);
    expect(rows.every((r) => r.distance === '' && r.angle_deg === '')).toBe(true);
  });

  it('a side without a region is empty; without any region both are', () => {
    const s = filled(HOLLOW);
    const lower = s.state.regions.filter((r) => s.state.scars.findIndex((k) => k.id === r.scarId) >= A_SIDE);
    expect(lower).toHaveLength(A_SIDE);
    for (const r of lower) deleteRegion(s, r.id);
    const rows = stations(s, HOLLOW);
    expect(rows.every((r) => r.region_right === '' && stretches(at(r)).includes(scarOf(s, r.region_left)))).toBe(true);
    for (const r of [...s.state.regions]) deleteRegion(s, r.id);
    expect(measured(s, HOLLOW).regions!.stationRegions).toEqual([]);
    expect(stations(s, HOLLOW).every((r) => r.region_left === '' && r.region_right === '' && r.x !== '')).toBe(true);
  });

  it('a region of the upper layer only where there is none of the lower one', () => {
    const s = filled(HOLLOW);
    const [top, bottom] = [HOLLOW.scars[0], HOLLOW.scars[A_SIDE]];
    const surface = addRegion(s, top.seed, 'flaking_surface', null), platform = addRegion(s, bottom.seed, 'platform', null);
    const before = stations(s, HOLLOW);
    expect(before.some((r) => [r.region_left, r.region_right].some((l) => l === surface.label || l === platform.label))).toBe(false);
    // two scars taken away, one on each face: the faces they lie on
    const gone = [2, A_SIDE + 5].map((k) => s.state.regions.find((r) => r.scarId === s.state.scars[k].id)!.label);
    for (const l of gone) deleteRegion(s, s.state.regions.find((r) => r.label === l)!.id);
    const now = stations(s, HOLLOW), changed = now.filter((r, k) => r.region_left !== before[k].region_left || r.region_right !== before[k].region_right);
    const told = (rows: Array<Record<string, string>>, side: string) => new Set(rows.map((r) => r[side]));
    const [on2, on5] = [2, 5].map((i) => now.filter((_, k) => meets(s, before[k]) === i || (i === 2 ? before[k].region_left : before[k].region_right) === gone[i === 2 ? 0 : 1]));
    expect(on2.length).toBeGreaterThan(15);
    expect(on5.length).toBeGreaterThan(15);
    expect(told(on2, 'region_left')).toEqual(new Set([surface.label]));
    expect(told(on5, 'region_right')).toEqual(new Set([platform.label]));
    expect(changed).toEqual(now.filter((r) => on2.includes(r) || on5.includes(r)));
  });

  it('is told two mean edge lengths from the edge, or 1 % of the size S where that is more', () => {
    expect(stationSideDistance(0.5, 40)).toBe(1);
    expect(stationSideDistance(0.1, 40)).toBeCloseTo(0.4, 12);
    expect(stationSideDistance(0.1, null)).toBe(0.2);
  });

  it('a curve not measured has none; a row without them known is empty there', () => {
    const s = filled(HOLLOW), r = measured(s, HOLLOW);
    expect(r.regions!.stationRegions.map((x) => x.curveId)).toEqual([s.state.curves[0].id]);
    const blank = rowsOf(edgeAnglesCsv(s.state, r.angles!.edge, plain));
    expect(blank.every((x) => x.region_left === '' && x.region_right === '')).toBe(true);
    setCurveEdgeAngle(s, s.state.curves[0].id, false);
    expect(measured(s, HOLLOW).regions!.stationRegions).toEqual([]);
  });
});

describe('where a region lies', () => {
  it('regions.csv: the centroid of a flat scar is that of its triangle, wherever the specimen lies', () => {
    const flat = discoid(35, 25, 0, 0, 16);
    const third = (a: Vec3, b: Vec3, c: Vec3): Vec3 => [0, 1, 2].map((k) => (a[k] + b[k] + c[k]) / 3) as Vec3;
    const check = (c: Discoid, m: Mesh, offset: Vec3) => {
      const s = filled(c), rows = rowsOf(regionsCsv(s.state, measured(s, m, offset).regions!.results, plain));
      expect(rows).toHaveLength(18);
      for (const r of rows) {
        const o = c.scars[s.state.scars.findIndex((k) => k.label === r.scar_id)].outline, n = o.length / 3;
        const want = third(o[0], o[n], o[2 * n]);
        ['centroid_x', 'centroid_y', 'centroid_z'].forEach((k, i) => expect(Math.abs(Number(r[k]) - want[i]), `${r.region_id} ${k}`).toBeLessThan(1e-3));
      }
    };
    check(flat, flat, [0, 0, 0]);
    const away: Vec3 = [512, -4100, 12];
    check(movedDiscoid(flat, (p) => [p[0] + away[0], p[1] + away[1], p[2] + away[2]]), flat, away);
  });
});
