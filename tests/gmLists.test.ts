import { describe, expect, it } from 'vitest';
import { gmStanding, GM_TEMPLATE_PARAMETERS, seeded } from '../src/compute/gmTemplate';
import { curveLacks, gmLeftOut, gmListable, gmListsSteps, GM_LIST_PARAMETERS, type GmLists } from '../src/compute/gmLists';
import { buildEdges } from '../src/compute/meshGeometry';
import { curveSidesOf, gmOfProjectSteps, projectLayersSteps, regionSourceOf } from '../src/compute/projectRegions';
import { runSync } from '../src/compute/steps';
import { addCurve, addLandmark, addRegion, setCurveAttribute, setGmConfig, setSpecimenType } from '../src/core/actions';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { GmConfig, ProjectState, Vec3 } from '../src/core/types';
import { handaxe, mapped, rigid, type Mesh } from './meshes';

const AROUND = 96;
const shape = (points: Vec3[], closed: boolean) => ({ anchors: points, points, anchorIndex: points.map((_, i) => i), closed });
const curve = (s: ProjectStore, type: string, points: Vec3[], closed = false) => setCurveAttribute(s, addCurve(s, shape(points, closed)).id, 'type', type);

type Piece = Mesh & { rim: Vec3[] };
/** A handaxe with its edge as a closed curve, begun at `from` of the way round and drawn the one way or the other, a region on each face, and landmarks at places along the edge. */
function piece(m: Piece, marks: Record<string, number> = { tip: 0, base: AROUND / 2 }, drawn: { from?: number; back?: boolean } = {}): ProjectStore {
  const s = new ProjectStore(emptyProject());
  setSpecimenType(s, 'core');
  for (const [name, j] of Object.entries(marks)) addLandmark(s, m.rim[j], name);
  const round = m.rim.map((_, j) => m.rim[(j + (drawn.from ?? 0)) % AROUND]);
  curve(s, 'core_edge', drawn.back ? round.reverse() : round, true);
  addRegion(s, vertex(m, 0), 'front', null);
  addRegion(s, vertex(m, m.positions.length / 3 - 1), 'back', null);
  return s;
}
const vertex = (m: Mesh, v: number): Vec3 => [m.positions[3 * v], m.positions[3 * v + 1], m.positions[3 * v + 2]];
/** Between two points of the edge, over the front. */
const across = (m: Piece, a: number, b: number): Vec3[] => [m.rim[a], vertex(m, 0), m.rim[b]];

const listsOf = (st: ProjectState, m: Mesh): GmLists => {
  const layers = runSync(projectLayersSteps(st, { positions: m.positions, index: m.index, offset: [0, 0, 0] }));
  const edges = buildEdges(m.index, m.positions.length / 3);
  return runSync(gmListsSteps(st, regionSourceOf(st, layers, m.positions, m.index, new Map()).find, curveSidesOf(st, layers, { positions: m.positions, index: m.index, edges, sign: 1, chains: layers.chains })));
};
const pointsOf = (st: ProjectState, m: Mesh) => runSync(gmOfProjectSteps(st, { positions: m.positions, index: m.index, offset: [0, 0, 0] }, true));

describe('the lists by a specimen\'s own annotations', () => {
  const m = handaxe(seeded(5), AROUND, 8);
  const count = GM_LIST_PARAMETERS.CURVE_POINTS;

  it('landmarks by name, a closed curve by the landmark on it and a region beside it, an open one between the landmarks at its ends, regions; all ticked', () => {
    const s = piece(m);
    curve(s, 'ridge', across(m, 1, AROUND / 2 - 1));
    expect(listsOf(s.state, m)).toEqual({
      landmarks: [{ on: true, name: 'tip' }, { on: true, name: 'base' }],
      curves: [
        { on: true, curveType: 'core_edge', count, closed: true, start: 'tip', via: '', leftRegion: 'front' },
        { on: true, curveType: 'ridge', count, start: 'tip', end: 'base' },
      ],
      patches: [{ on: true, regionType: 'front', count: GM_TEMPLATE_PARAMETERS.PATCH_DEFAULT }, { on: true, regionType: 'back', count: GM_TEMPLATE_PARAMETERS.PATCH_DEFAULT }],
    });
    expect(gmListable(s.state)).toBe(true);
    // the points of all of it but the patches, at once
    setGmConfig(s, listsOf(s.state, m));
    const r = pointsOf(s.state, m);
    expect(r.missing).toEqual(['no_template']);
    expect(r.rows.filter((x) => !x.missing)).toHaveLength(2 + (count - 2) + (count - 2));
  });

  it('an open curve drawn the other way begins at the other landmark', () => {
    const s = piece(m);
    curve(s, 'ridge', across(m, 1, AROUND / 2 - 1).reverse());
    expect(listsOf(s.state, m).curves[1]).toMatchObject({ on: true, start: 'base', end: 'tip' });
  });

  it('a curve whose ends no landmark is near, or one landmark both, is listed but not ticked', () => {
    // a tenth of the way across, on the front and in the middle of nothing
    const half = (p: Vec3, q: Vec3, t: number): Vec3 => [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]), p[2] + t * (q[2] - p[2])];
    const [a, o, b] = across(m, 0, AROUND / 2);
    const s = piece(m);
    curve(s, 'ridge', [half(a, o, 0.5), o, half(b, o, 0.5)]);
    const half1 = listsOf(s.state, m).curves[1];
    expect(half1).toEqual({ on: false, curveType: 'ridge', count, start: '', end: '' });
    expect(curveLacks(half1)).toBe('ends');
    // one end alone
    const one = piece(m);
    curve(one, 'ridge', [a, o, half(b, o, 0.5)]);
    expect(listsOf(one.state, m).curves[1]).toEqual({ on: false, curveType: 'ridge', count, start: 'tip', end: '' });
    // there and back again: the same landmark at both ends
    const same = piece(m);
    curve(same, 'ridge', [a, o, half(a, o, 0.02)]);
    expect(listsOf(same.state, m).curves[1]).toEqual({ on: false, curveType: 'ridge', count, start: 'tip', end: '' });
    // just within a tenth of its length, and just beyond
    const length = 100, near = (off: number) => {
      const x = new ProjectStore(emptyProject());
      addLandmark(x, [-off, 0, 0], 'a');
      addLandmark(x, [length + off, 0, 0], 'b');
      curve(x, 'ridge', [[0, 0, 0], [length, 0, 0]]);
      return runSync(gmListsSteps(x.state, () => ({ reason: 'region_missing' }), function* () { return { left: 0, right: 0 }; })).curves[0].on;
    };
    expect([near(9.99), near(10.01)]).toEqual([true, false]);
    // a closed one with no landmark on it; what is not ticked is not asked for
    const none = piece(m, {});
    addLandmark(none, vertex(m, 0), 'middle');
    const lists = listsOf(none.state, m);
    expect(lists.curves[0]).toMatchObject({ on: false, start: '', leftRegion: 'front' });
    setGmConfig(none, { ...lists, patches: [] });
    expect(pointsOf(none.state, m)).toMatchObject({ complete: true, missing: [] });
  });

  it('a type there is more than one of, and a name two landmarks have, are left out, and told with how many', () => {
    const s = piece(m, { tip: 0, base: AROUND / 2, side: 20, other: 70 });
    addLandmark(s, m.rim[30], 'side');
    curve(s, 'ridge', across(m, 1, 40));
    curve(s, 'ridge', across(m, 10, 60));
    s.state.regions.push({ ...s.state.regions[0], id: 'x1', type: 'scar' }, { ...s.state.regions[0], id: 'x2', type: 'scar' }, { ...s.state.regions[0], id: 'x3', type: 'scar' });
    const lists = listsOf(s.state, m);
    expect(lists.landmarks.map((l) => l.name)).toEqual(['tip', 'base', 'other']);
    expect(lists.curves.map((q) => q.curveType)).toEqual(['core_edge']);
    expect(lists.patches.map((p) => p.regionType)).toEqual(['front', 'back']);
    expect(gmLeftOut(s.state, lists)).toEqual([{ what: 'landmark', name: 'side', n: 2 }, { what: 'curve', name: 'ridge', n: 2 }, { what: 'region', name: 'scar', n: 3 }]);
    // (what the user listed all the same is not told as left out)
    expect(gmLeftOut(s.state, { ...lists, patches: [{ on: false, regionType: 'scar', count: 10 }] }).map((x) => x.what)).toEqual(['landmark', 'curve']);
  });

  it('with nothing it has one of, there is nothing to list', () => {
    const s = new ProjectStore(emptyProject());
    expect(gmListable(s.state)).toBe(false);
    addLandmark(s, [0, 0, 0], 'a');
    expect(gmListable(s.state)).toBe(true);
    addLandmark(s, [1, 0, 0], 'a');
    // a curve without a type is none of a type
    addCurve(s, shape([[0, 0, 0], [1, 0, 0]], false));
    expect(gmListable(s.state)).toBe(false);
  });

  it('a closed curve no region lies along on one side only goes by the next landmark on it; with no other landmark it is not ticked', () => {
    const both = (marks: Record<string, number>) => {
      const s = piece(m, marks);
      const st = structuredClone(s.state) as ProjectState;
      st.regions = [];
      return listsOf(st, m).curves[0];
    };
    expect(both({ tip: 0, side: 30, base: AROUND / 2 })).toMatchObject({ on: true, start: 'tip', via: 'side', leftRegion: '' });
    const alone = both({ tip: 0 });
    expect(alone).toMatchObject({ on: false, start: 'tip', via: '', leftRegion: '' });
    expect(curveLacks(alone)).toBe('way');
  });
});

describe('the way round of a closed curve', () => {
  const N = 60;
  const random = seeded(60);
  /** Handaxes, no two alike, lying anyhow, their edges drawn from anywhere either way; a landmark at the tip and one at about the middle of the base. */
  const set = Array.from({ length: N }, (_, i) => {
    const m = handaxe(seeded(100 + i), AROUND, 8);
    const move = rigid([random() - 0.5, random() - 0.5, random() + 0.1], 360 * random(), [100 * random(), 0, 0]);
    const at = Math.round(AROUND / 2 + 4 * (random() - 0.5));
    const moved: Piece = { ...mapped(m, move), rim: m.rim.map(move) };
    const o = move([0, 0, 0]), z = move([0, 0, 1]);
    return { m: moved, front: z.map((v, k) => v - o[k]) as Vec3, s: piece(moved, { tip: 0, base: at }, { from: Math.floor(AROUND * random()), back: random() < 0.5 }) };
  });
  /** 1: the points run anticlockwise, seen with the front toward the viewer; −1: clockwise. */
  const way = (points: Vec3[], front: Vec3) => {
    const c = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length);
    let sum = 0;
    points.forEach((p, i) => {
      const q = points[(i + 1) % points.length];
      const [a, b] = [p, q].map((v) => v.map((x, k) => x - c[k]));
      sum += (a[1] * b[2] - a[2] * b[1]) * front[0] + (a[2] * b[0] - a[0] * b[2]) * front[1] + (a[0] * b[1] - a[1] * b[0]) * front[2];
    });
    return Math.sign(sum);
  };
  const lists = listsOf(set[0].s.state, set[0].m);
  const run = (curves: GmConfig['curves']) =>
    set.map(({ m, front, s }) => {
      const st = { ...s.state, gm: { ...s.state.gm, ...lists, curves, patches: [] } };
      const r = pointsOf(st, m);
      const edge = [r.rows.find((x) => x.name === 'tip')!, ...r.rows.filter((x) => x.kind === 'curve')];
      return { r, way: way(edge.map((x) => x.point), front) };
    });

  it(`by the region on its left: the ${N} handaxes all run alike, and none is to be checked`, () => {
    expect(lists.curves).toEqual([{ on: true, curveType: 'core_edge', count: 20, closed: true, start: 'tip', via: '', leftRegion: 'front' }]);
    const all = run(lists.curves);
    expect(all.every(({ r }) => r.complete && !r.uncertain)).toBe(true);
    // the front on the left of one that goes anticlockwise
    expect(all.map((x) => x.way)).toEqual(new Array(N).fill(1));
    // by the other face, all of them the other way
    expect(run([{ ...lists.curves[0], leftRegion: 'back' } as GmConfig['curves'][number]]).map((x) => x.way)).toEqual(new Array(N).fill(-1));
  });

  it('by a landmark opposite the start: some go the other way, and every one is to be checked', () => {
    const all = run([{ on: true, curveType: 'core_edge', count: 20, closed: true, start: 'tip', via: 'base', leftRegion: '' }]);
    const back = all.filter((x) => x.way < 0).length;
    expect(back).toBeGreaterThan(N / 5);
    expect(back).toBeLessThan((4 * N) / 5);
    for (const { r } of all) {
      expect(r.complete).toBe(true);
      expect(r.uncertain).toEqual(['core_edge']);
      expect(gmStanding(r)).toEqual({ done: false, flagged: 0, uncertain: ['core_edge'] });
    }
  });

  it('a region not along the curve says nothing: then the landmark does; a landmark well to one side is no matter of doubt', () => {
    const { m, front } = set[0];
    const s = piece(m, { tip: 0, side: 20 });
    const by = (leftRegion: string, via: string) => pointsOf({ ...s.state, gm: { ...s.state.gm, landmarks: [{ on: true, name: 'tip' }], curves: [{ on: true, curveType: 'core_edge', count: 20, closed: true, start: 'tip', via, leftRegion }], patches: [] } }, m);
    const edge = (r: ReturnType<typeof by>) => way([r.rows[0], ...r.rows.filter((x) => x.kind === 'curve')].map((x) => x.point), front);
    // (`handaxe` goes round anticlockwise: the 20th of 96 points is sooner reached that way)
    for (const region of ['', 'gone']) {
      const r = by(region, 'side');
      expect(r.complete).toBe(true);
      expect(r.uncertain).toBeUndefined();
      expect(edge(r)).toBe(1);
    }
    // with neither: as before, the curve has nothing to go by
    expect(by('gone', '').missing).toEqual(['curve_ends']);
    expect(by('', '').missing).toEqual(['curve_ends']);
    // inside out (the triangles wound inward), the region is still on the left
    const inward: Mesh = { positions: m.positions, index: m.index.map((_, i, a) => a[3 * Math.floor(i / 3) + (2 - (i % 3))]) };
    const st = { ...s.state, gm: { ...s.state.gm, landmarks: [{ on: true, name: 'tip' }], curves: [{ on: true, curveType: 'core_edge', count: 20, closed: true as const, start: 'tip', via: '', leftRegion: 'front' }], patches: [] } };
    expect(edge(pointsOf(st, inward))).toBe(1);
  });
});
