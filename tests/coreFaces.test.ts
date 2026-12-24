import { describe, expect, it } from 'vitest';
import { buildAdjacency } from '../src/compute/curvature';
import { pieceSeedsSteps } from '../src/compute/fillRegions';
import { freeFacesOf, meshFinderSteps, scarPiecesOf, upperBordersOf, type FaceContent, type FreeFace } from '../src/compute/projectRegions';
import { projectResultsSteps } from '../src/compute/projectResults';
import { polylineEdgesSteps, regionsSteps, startPiece } from '../src/compute/regions';
import { runSync } from '../src/compute/steps';
import { addCurveOfType, addPlane, addRegion, addSequence, deleteCurve, deleteRegion, otherRetouchSide, setCurveAttribute, setCurveShape, setRegionType, setSpecimenType, updateSequence } from '../src/core/actions';
import { facesOf, regionsInUse, regionsOfType } from '../src/core/fields';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import type { ProjectStore } from '../src/core/store';
import type { Curve, ProjectState, Region, Vec3 } from '../src/core/types';
import { coreFacesCsv, regionsCsv, scarVectorCsv, seriesCsv } from '../src/io/csv';

import { arrowOf, curveOf, drawLoops, filling, lengthsOf, numbers, penOn, piecesOf, projectOf } from './drawing';
import { box, discoid, onDiscoid, reordered, roundScars, roundSide, type Mesh } from './meshes';

/** Stage 34r: the faces of a core, told by a line round them or by the core's edges. */

const CORE = discoid(35, 25, 0, 0, 24);
const UP = 35, DOWN = 25;
const meshOf = ({ positions, index }: Mesh) => ({ positions, index, offset: [0, 0, 0] as Vec3 });
const MESH = meshOf(CORE);
/** The area of the whole, and of its upper side. */
const WHOLE = 6050.44, UPPER = 3178.03;

/** A core with every scar outlined; with an arrow on each, and filled, or not. */
function core({ arrows = true, fill = true, edge = false }: { arrows?: boolean; fill?: boolean; edge?: boolean } = {}): ProjectStore {
  const s = projectOf(CORE, 'core');
  Object.assign(s.state.specimen, { id: 'D1', unit: 'mm' });
  if (edge) curveOf(s, CORE.rim, 'core_edge');
  drawLoops(s, CORE);
  if (arrows) for (const k of CORE.scars) arrowOf(s, k.start, k.end);
  if (fill) filling(s, CORE).fill();
  return s;
}
const shape = (points: Vec3[]) => ({ anchors: points, points, anchorIndex: points.map((_, i) => i), closed: true });
const outline = (s: ProjectStore, points: Vec3[]): Curve => addCurveOfType(s, shape(points), 'face_outline');
const faceOf = (s: ProjectStore, c: Curve): Region | undefined => s.state.regions.find((r) => r.curveId === c.id);

const resultsOf = (s: ProjectStore, on: Mesh = CORE) => runSync(projectResultsSteps(s.state, meshOf(on), { angles: false, measures: false, retouch: false, regions: true, sinuosity: false })).regions!;
/** The faces as the page and a summary have them, by their labels: what each is made of, its area, and the labels of its scars. */
function faces(s: ProjectStore, on: Mesh = CORE): Map<string, FaceContent & { area: number; scars: string[] }> {
  const r = resultsOf(s, on), label = (id: string) => s.region(id)!.label;
  return new Map(r.coreFaces.map((f) => [label(f.regionId), { ...f, area: r.results.find((x) => x.id === f.regionId)!.area!, scars: r.startRegions.filter((x) => x.regionId === f.regionId).map((x) => s.scar(x.scarId)!.label) }]));
}
/** The parts that are no face yet. */
function free(s: ProjectStore, on: Mesh = CORE): Array<FreeFace & { at: (p: Vec3) => boolean }> {
  const { layers, borders } = piecesOf(s, on), l = lengthsOf(on), finder = runSync(meshFinderSteps(meshOf(on)));
  const at = (p: Vec3) => (layers.upperBoundary.has(finder.nearestVertex(p)) ? -1 : layers.upper.region[finder.faceAt(p)]);
  const scars = scarPiecesOf(s.state, { lower: layers.lower, lowerComponent: layers.lowerComponent, upper: layers.faces }, (v) => startPiece(v, l, at));
  return freeFacesOf(s.state, layers.faces, upperBordersOf(layers.faces, borders), scars, l).map((f) => ({ ...f, at: (p) => layers.upper.region[finder.faceAt(p)] === f.piece }));
}
/** The largest of them made a face, as "+ Face" makes it: a point in its middle says where. */
function addFace(s: ProjectStore, on: Mesh = CORE): Region {
  const [{ piece }] = free(s, on), { layers, borders, edges } = piecesOf(s, on);
  const seeds = runSync(pieceSeedsSteps(on.positions, on.index, edges, buildAdjacency(on.index, on.positions.length / 3), layers.upper, upperBordersOf(layers.faces, borders), [piece]));
  return addRegion(s, seeds.get(piece)!, 'flaking_surface', null);
}
/** The labels of the regions marked as a conflict. */
const conflicts = (s: ProjectStore, on: Mesh = CORE) => resultsOf(s, on).results.filter((r) => r.conflict).map((r) => r.label);
/** The areas of the scars' regions, in their order; and of some of them together. */
const scarAreas = (s: ProjectStore, on: Mesh = CORE) => resultsOf(s, on).results.filter((r) => r.type === 'scar').map((r) => r.area!);
const sum = (x: readonly number[]) => x.reduce((a, b) => a + b, 0);
const names = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `S${from + i + 1}`);
/** Nothing but the time of the last change. */
const still = (st: ProjectState) => ({ ...structuredClone(st), modifiedAt: '' });
const near = (a: number, b: number, share = 1e-9) => expect(Math.abs(a - b) / Math.max(a, b), `${a} and ${b}`).toBeLessThan(share);
const rowsOf = (text: string): Array<Record<string, string>> => {
  const [head, ...rows] = text.trimEnd().split('\n').map((l) => l.split(','));
  return rows.map((r) => Object.fromEntries(head.map((k, i) => [k, r[i]])));
};
const plain = { excelBom: false };

describe('a line drawn round a face', () => {
  it('roughly, along no ridge: the face is its nine scars whole; no scar region changes, and nothing new is left to be decided', () => {
    const s = core(), before = piecesOf(s, CORE), had = before.layers.lower.areas.slice(), plan = before.plan();
    near(sum([...had]), WHOLE, 1e-5);
    const line = outline(s, roundSide('up', UP));
    const face = faceOf(s, line)!;
    expect(face).toMatchObject({ type: 'flaking_surface', auto: true, label: 'R19', scarId: null });
    const f = faces(s).get('R19')!;
    expect(f).toMatchObject({ n_scars: 9, cortex: 0, joint: 0, damage: 0, other: 0, unfilled: 0, scars: names(0, 9) });
    near(f.area, sum(scarAreas(s).slice(0, 9)));
    near(f.area, UPPER, 1e-5);
    near(f.scar, f.area);
    // the line itself holds less than that
    const { layers, plan: now } = piecesOf(s, CORE);
    const { smaller } = layers.faces.made!.from.sides.get(line.id)!;
    expect(smaller.area / f.area).toBeGreaterThan(0.8);
    expect(smaller.area / f.area).toBeLessThan(0.95);
    // to the last bit
    expect(layers.lower.areas).toEqual(had);
    expect(layers.lower.region).toEqual(before.layers.lower.region);
    expect(now()).toEqual(plan);
    expect(resultsOf(s).results.filter((r) => r.type === 'scar').map((r) => r.parent)).toEqual([...Array(9).fill(face.id), ...Array(9).fill(null)]);
    expect(rowsOf(scarVectorCsv(s.state, plain, null, resultsOf(s).startRegions)).map((r) => r.start_region)).toEqual([...Array(9).fill('R19'), ...Array(9).fill('')]);
  });

  it('round four scars: those four', () => {
    const s = core();
    outline(s, roundScars('up', UP, 2, 4));
    const f = faces(s).get('R19')!;
    expect(f).toMatchObject({ n_scars: 4, unfilled: 0, scars: names(2, 6) });
    near(f.area, sum(scarAreas(s).slice(2, 6)));
  });

  it('before the scars are filled, by their arrows alone: the same scars, and the same face once they are', () => {
    for (const [line, from, to] of [[roundSide('up', UP), 0, 9], [roundScars('down', DOWN, 1, 3), 10, 13]] as const) {
      const s = core({ fill: false });
      const c = outline(s, line), label = faceOf(s, c)!.label;
      const bare = faces(s).get(label)!, had = resultsOf(s);
      expect(bare).toMatchObject({ n_scars: to - from, scar: 0, scars: names(from, to) });
      near(bare.unfilled, bare.area);
      filling(s, CORE).fill();
      const full = faces(s).get(label)!, now = resultsOf(s);
      expect(full).toMatchObject({ n_scars: to - from, scar: bare.unfilled, unfilled: 0, area: bare.area, scars: bare.scars });
      near(full.area, sum(scarAreas(s).slice(from, to)));
      expect(now.startRegions).toEqual(had.startRegions);
      // what has no arrow and no region is parted by the line
      const none = core({ arrows: false, fill: false });
      const cut = outline(none, line), { smaller } = piecesOf(none, CORE).layers.faces.made!.from.sides.get(cut.id)!;
      expect(faces(none).get('R1')).toMatchObject({ n_scars: 0, scar: 0 });
      near(faces(none).get('R1')!.unfilled, smaller.area);
      expect(smaller.area).toBeLessThan(full.area);
    }
  });

  it('cortex across the line is parted by it, a scar is not: one row in regions.csv as before, the part within in core_faces.csv', () => {
    const s = core({ arrows: false, fill: false });
    // four of the upper side's scars have a region of cortex, joint surface, damage and the user's own type instead, the sixth has none
    const types = ['cortex', 'joint', 'damage', 'polish'] as const;
    CORE.scars.slice(0, 4).forEach((k, i) => addRegion(s, k.seed, types[i], null));
    CORE.scars.forEach((k, i) => i > 3 && i !== 5 && arrowOf(s, k.start, k.end));
    filling(s, CORE).fill();
    const before = resultsOf(s);
    // out in the middle of the first, back in the middle of the sixth
    const high = (d: number, deg: number) => onDiscoid('up', UP, deg, d);
    const line = outline(s, [...Array.from({ length: 27 }, (_, i) => high(28 - i, 21)), ...Array.from({ length: 65 }, (_, i) => high(2 + Math.sin(i / 3), 23 + 3 * i)), ...Array.from({ length: 27 }, (_, i) => high(2 + i, 219)), ...Array.from({ length: 9 }, (_, i) => high(28, 200 - 20 * i))]);
    const r = resultsOf(s), face = faceOf(s, line)!, f = faces(s).get(face.label)!;
    const own = r.results.filter((x) => x.id !== face.id);
    expect(own.map((x) => [x.label, x.area, x.centroid])).toEqual(before.results.map((x) => [x.label, x.area, x.centroid]));
    const table = rowsOf(regionsCsv(s.state, r.results, plain));
    expect(table).toHaveLength(own.length + 1);
    expect(table.filter((x) => x.type === 'cortex')).toHaveLength(1);
    // the same by itself: the surface cut along the line and that outline alone
    const finder = runSync(meshFinderSteps(MESH));
    const chain = (points: Vec3[]) => runSync(polylineEdgesSteps(points, true, finder.nearestVertex, finder.edges, finder.path));
    const within = (i: number) => {
      const part = runSync(regionsSteps(CORE.positions, CORE.index, finder.edges, [...chain(line.points), ...chain(CORE.scars[i].outline)]));
      // (a point well within both)
      return part.areas[part.region[finder.faceAt(onDiscoid('up', UP, 40 * i + (i === 5 ? 10 : 30), 10))]];
    };
    near(f.cortex, within(0));
    expect(f.cortex).toBeLessThan(0.6 * own.find((x) => x.type === 'cortex')!.area!);
    near(f.joint, within(1));
    near(f.damage, within(2));
    near(f.other, within(3));
    near(f.unfilled, within(5));
    // the fifth is a scar, and whole
    expect(f).toMatchObject({ n_scars: 1, scars: ['S1'] });
    near(f.scar, own.find((x) => x.type === 'scar')!.area!);
    near(f.scar + f.cortex + f.joint + f.damage + f.other + f.unfilled, f.area);
    const [row] = rowsOf(coreFacesCsv(s.state, r.results, r.coreFaces, plain));
    near(sum(['area_scar', 'area_cortex', 'area_joint', 'area_damage', 'area_other', 'area_unfilled'].map((k) => Number(row[k]))), Number(row.area), 1e-8);
    expect(row).toMatchObject({ specimen_id: 'D1', region_id: face.label, type: 'flaking_surface', unit: 'mm', n_scars: String(f.n_scars), note: '' });
    // the cortex belongs to the face, since that has most of it that any face has
    expect(own.find((x) => x.type === 'cortex')!.parent).toBe(face.id);
  });

  it('lines that overlap, and one in another: every triangle is of one face, the smallest that holds it', () => {
    const s = core();
    const all = outline(s, roundSide('up', UP)), four = outline(s, roundScars('up', UP, 0, 4)), two = outline(s, roundScars('up', UP, 3, 2));
    const [a, f, t] = [all, four, two].map((c) => faceOf(s, c)!.label);
    const got = faces(s);
    expect(got.get(t)!.scars).toEqual(['S4', 'S5']);
    expect(got.get(f)!.scars).toEqual(['S1', 'S2', 'S3']);
    expect(got.get(a)!.scars).toEqual(['S6', 'S7', 'S8', 'S9']);
    const { layers } = piecesOf(s, CORE), own = layers.faces.component.filter((c) => c >= 0);
    expect(new Set(own).size).toBe(3);
    // the three and the rest: all of the surface, once
    expect(layers.upper.count).toBe(4);
    near(sum([...layers.upper.areas]), sum([...layers.lower.areas]));
    near(sum([...got.values()].map((x) => x.area)), sum(scarAreas(s).slice(0, 9)));
    expect(resultsOf(s).results.some((r) => r.conflict)).toBe(false);
    // the order they were drawn in says nothing
    const again = core();
    const [t2, f2, a2] = [roundScars('up', UP, 3, 2), roundScars('up', UP, 0, 4), roundSide('up', UP)].map((l) => faceOf(again, outline(again, l))!.label);
    const other = faces(again);
    expect([other.get(t2)!.scars, other.get(f2)!.scars, other.get(a2)!.scars]).toEqual([got.get(t)!.scars, got.get(f)!.scars, got.get(a)!.scars]);
    // the inner one gone, the outer has its scars again
    deleteCurve(s, two.id);
    expect([...faces(s).values()].map((x) => x.scars)).toEqual([names(4, 9), names(0, 4)]);
  });

  it('a core\'s edge that runs through it parts nothing in it', () => {
    const s = core({ edge: true });
    // from the upper side over the core's edge to the lower
    const over = (deg: number, d: number) => (d >= 0 ? onDiscoid('up', UP, deg, d) : onDiscoid('down', DOWN, deg, -d));
    const line = outline(s, [...Array.from({ length: 41 }, (_, i) => over(2, 20 - i)), ...Array.from({ length: 19 }, (_, i) => over(6 + 4 * i, -20)), ...Array.from({ length: 41 }, (_, i) => over(78, -20 + i)), ...Array.from({ length: 19 }, (_, i) => over(74 - 4 * i, 20))]);
    const f = faces(s).get(faceOf(s, line)!.label)!;
    expect(f.scars).toEqual(['S1', 'S2', 'S10', 'S11']);
    near(f.area, sum([0, 1, 9, 10].map((i) => scarAreas(s)[i])));
    // what is left of the two sides are two parts, still parted by the edge
    expect(free(s).map((x) => x.scars)).toEqual([7, 7]);
  });
});

describe('a core with several platforms, which no edge parts into its faces', () => {
  /** A block, half as long as this along each axis: six sides, each with four scars. */
  const H: Vec3 = [20, 15, 25];
  const BLOCK = box([2 * H[0], 2 * H[1], 2 * H[2]], 24);
  type Side = readonly [axis: 0 | 1 | 2, sign: 1 | -1];
  const SIDES: Side[] = [[2, 1], [0, 1], [1, -1], [2, -1], [0, -1], [1, 1]];
  /** A place on a side, from −1 to 1 along the other two axes, `below` it on the sides beside it. */
  const on = ([k, sign]: Side, a: number, b: number, below = 0): Vec3 => {
    const p: Vec3 = [0, 0, 0], i = (k + 1) % 3, j = (k + 2) % 3;
    p[k] = sign * (H[k] - below);
    p[i] = a * H[i];
    p[j] = b * H[j];
    return p;
  };
  const areaOf = ([k]: Side) => 4 * H[(k + 1) % 3] * H[(k + 2) % 3];
  const along = (of: (t: number) => Vec3) => Array.from({ length: 25 }, (_, i) => of(i / 12 - 1));

  /** The ridges along the block's edges and across each side, an arrow on each scar, and all of them filled: S1 to S4 on the first side, and so on. */
  function block(): ProjectStore {
    const s = projectOf(BLOCK, 'core');
    for (const k of [0, 1, 2] as const) for (const u of [1, -1] as const) for (const v of [1, -1]) curveOf(s, along((t) => on([k, u], t, v)), 'scar_boundary', false);
    for (const side of SIDES) {
      curveOf(s, along((t) => on(side, t, 0)), 'scar_boundary', false);
      curveOf(s, along((t) => on(side, 0, t)), 'scar_boundary', false);
      for (const a of [1, -1]) for (const b of [1, -1]) arrowOf(s, on(side, 0.95 * a, 0.5 * b), on(side, 0.1 * a, 0.5 * b));
    }
    filling(s, BLOCK).fill();
    return s;
  }
  /** Round a side, 1 to 3 mm from its edges: within them, or beyond them on the sides next to it. */
  const round = (side: Side, beyond: boolean): Vec3[] =>
    Array.from({ length: 120 }, (_, i) => {
      const turn = (i * Math.PI) / 60, off = 2 + Math.sin(7 * turn), [c, s] = [Math.cos(turn), Math.sin(turn)], m = Math.max(Math.abs(c), Math.abs(s));
      return beyond ? on(side, c / m, s / m, off) : on(side, (c / m) * (1 - off / H[(side[0] + 1) % 3]), (s / m) * (1 - off / H[(side[0] + 2) % 3]));
    });

  it('a line round each of three, within its edges or beyond them: each its four scars whole; what is left is one part, with the other twelve', () => {
    for (const beyond of [false, true]) {
      const s = block(), before = scarAreas(s, BLOCK);
      expect(before).toHaveLength(24);
      const lines = SIDES.slice(0, 3).map((side) => outline(s, round(side, beyond)));
      const found = faces(s, BLOCK);
      expect(found.size).toBe(3);
      lines.forEach((c, i) => {
        const f = found.get(faceOf(s, c)!.label)!;
        near(f.area, areaOf(SIDES[i]), 1e-6);
        expect([f.scars, f.n_scars, f.unfilled]).toEqual([names(4 * i, 4 * i + 4), 4, 0]);
        near(f.scar, f.area);
      });
      expect(scarAreas(s, BLOCK)).toEqual(before);
      expect(filling(s, BLOCK).plan).toEqual([]);
      const rest = free(s, BLOCK);
      expect(rest.map((f) => f.scars)).toEqual([12]);
      near(rest[0].area, SIDES.slice(3).reduce((a, side) => a + areaOf(side), 0), 1e-6);
    }
  });

  it('a line round two sides, and one round one of the two: four scars each', () => {
    const s = block();
    // round the first two together: the first, but where the second is beside it round that as well
    const both = [...along((t) => on(SIDES[0], t * 0.9, 0.9)).reverse(), ...along((t) => on(SIDES[0], -0.9, t * 0.9)).reverse(), ...along((t) => on(SIDES[0], 0.9 * t, -0.9)), ...along((t) => on(SIDES[1], -0.9, -0.9 * t)), ...along((t) => on(SIDES[1], 0.9 * t, -0.9)), ...along((t) => on(SIDES[1], 0.9, 0.9 * t))];
    const two = outline(s, both), of = (c: Curve) => faces(s, BLOCK).get(faceOf(s, c)!.label)!;
    expect(of(two).scars).toEqual(names(0, 8));
    near(of(two).area, areaOf(SIDES[0]) + areaOf(SIDES[1]), 1e-6);
    const one = outline(s, round(SIDES[1], false));
    expect([of(two).scars, of(one).scars]).toEqual([names(0, 4), names(4, 8)]);
    near(of(two).area, areaOf(SIDES[0]), 1e-6);
  });
});

describe('the face follows its line', () => {
  it('other side, type, deleting either, each in one step that undoes whole', () => {
    const s = core(), line = outline(s, roundSide('up', UP)), face = faceOf(s, line)!;
    const scars = scarAreas(s);
    const undone = (change: () => void, check: () => void) => {
      const before = still(s.state), had = resultsOf(s);
      change();
      check();
      expect(s.history.undo()).not.toBeNull();
      expect(still(s.state)).toEqual(before);
      expect(resultsOf(s)).toEqual(had);
    };
    // the side with more of the surface: nine whole scars below, none of the upper ones though it has their rims
    undone(() => otherRetouchSide(s, face.id), () => {
      const f = faces(s).get(face.label)!;
      expect(f).toMatchObject({ n_scars: 9, unfilled: 0, scars: names(9, 18) });
      near(f.area, sum(scars.slice(9)));
      expect(s.curve(line.id)!.retouchSide).toBe('larger');
      otherRetouchSide(s, face.id);
      expect(faces(s).get(face.label)!.scars).toEqual(names(0, 9));
      s.history.undo();
    });
    undone(() => setCurveAttribute(s, line.id, 'type', 'polish'), () => {
      expect(s.state.regions).toHaveLength(18);
      expect(faces(s).size).toBe(0);
      // (now it parts the lower layer)
      expect(piecesOf(s, CORE).layers.lower.count).toBeGreaterThan(18);
    });
    undone(() => deleteCurve(s, line.id), () => {
      expect([s.state.regions.length, s.state.curves.length]).toEqual([18, 18]);
      expect(piecesOf(s, CORE).layers.upper.count).toBe(1);
    });
    undone(() => deleteRegion(s, face.id), () => {
      expect([s.state.regions.length, s.state.curves.length, s.curve(line.id)!.retouchSide]).toEqual([18, 19, 'off']);
      // the line is there and parts nothing, and no other change brings the face back
      expect(piecesOf(s, CORE).layers.upper.count).toBe(1);
      setCurveShape(s, line.id, shape(roundScars('up', UP, 0, 4)));
      expect(s.state.regions).toHaveLength(18);
      s.history.undo();
      // made an outline anew, it starts anew
      setCurveAttribute(s, line.id, 'type', 'joint');
      setCurveAttribute(s, line.id, 'type', 'face_outline');
      expect(faces(s).get(faceOf(s, line)!.label)!.scars).toEqual(names(0, 9));
      s.history.undo();
      s.history.undo();
    });
    // moved, with the same face in it
    undone(() => setCurveShape(s, line.id, shape(roundScars('up', UP, 5, 3))), () => {
      expect(faceOf(s, line)!.id).toBe(face.id);
      expect(faces(s).get(face.label)!.scars).toEqual(names(5, 8));
    });
  });

  it('its type is the user\'s: a face of another kind, or their own word, goes on following the line; on another type of specimen it rests', () => {
    const s = core(), line = outline(s, roundSide('up', UP)), face = faceOf(s, line)!;
    for (const [type, own] of [['platform', false], ['flaking_platform', false], ['Seite A', true], ['flaking_surface', false]] as const) {
      setRegionType(s, face.id, type, null);
      expect(s.region(face.id)).toMatchObject({ type, auto: true, curveId: line.id });
      expect(!!s.region(face.id)!.face).toBe(own);
      expect(faces(s).get(face.label)!.n_scars).toBe(9);
      const back = parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, 'test'))));
      expect(back.regions).toEqual(s.state.regions);
      expect(back.curves).toEqual(s.state.curves);
    }
    for (const type of ['flake', 'generic'] as const) {
      setSpecimenType(s, type);
      expect(facesOf(s.state)).toEqual([]);
      expect(regionsInUse(s.state).some((r) => r.id === face.id)).toBe(false);
      expect(rowsOf(regionsCsv(s.state, resultsOf(s).results, plain)).some((r) => r.region_id === face.label)).toBe(false);
      expect(resultsOf(s).coreFaces).toEqual([]);
      s.history.undo();
    }
    expect(faces(s).get(face.label)!.n_scars).toBe(9);
  });

  it('what a flake\'s annotations made stays unseen on a core', () => {
    const s = core();
    const [r] = s.state.regions;
    s.state.regions.push({ ...structuredClone(r), id: 'left', label: 'R40', type: 'ventral', scarId: null, auto: true }, { ...structuredClone(r), id: 'back', label: 'R41', type: 'retouch', scarId: null, auto: true, curveId: s.state.curves[0].id });
    expect(regionsInUse(s.state)).toHaveLength(18);
    expect(rowsOf(regionsCsv(s.state, resultsOf(s).results, plain))).toHaveLength(18);
    expect(resultsOf(s).coreFaces).toEqual([]);
  });

  it('is drawn on the scars\' outlines, but no line is drawn on it', async () => {
    const pen = await penOn(CORE, 'ridge'), random = numbers(5);
    const ring = roundSide('up', UP);
    // the outlines of six scars, their corners clicked up to 1 mm off, with the face's line there or not
    const draw = (withLine: boolean) => {
      const s = projectOf(CORE, 'core');
      if (withLine) outline(s, ring);
      const own = numbers(9);
      return CORE.scars.slice(0, 6).map((k) => {
        const mid = k.seed, corners = [k.outline[0], k.outline[24], k.outline[48]].map((p) => p.map((x, i) => x + (mid[i] - x) * (0.02 + 0.06 * own())) as Vec3);
        const c = pen.draw(s, corners, true);
        setCurveAttribute(s, c.id, 'type', 'scar_boundary');
        return c.points;
      });
    };
    expect(draw(true)).toEqual(draw(false));
    // drawn about a millimetre from the ridges between scars outlined, it goes on them
    const s = projectOf(CORE, 'core');
    drawLoops(s, CORE);
    const beside = [0, 1, 2, 3].flatMap((i) => {
      const k = CORE.scars[0].outline, at = (p: Vec3, q: Vec3, t: number) => p.map((x, j) => x + (q[j] - x) * t) as Vec3;
      const [a, b, pole] = [k[0], k[24], k[48]], line = [a, b, pole, a];
      return i < 3 ? [at(at(line[i], line[i + 1], 0.1), CORE.scars[0].seed, 0.05 + 0.02 * random()), at(at(line[i], line[i + 1], 0.9), CORE.scars[0].seed, 0.05)] : [];
    });
    const on = new Set(CORE.scars[0].outline.map((p) => p.map((x) => x.toFixed(3)).join()));
    const face = pen.draw(s, beside, true);
    expect(face.points.filter((p) => on.has(p.map((x) => x.toFixed(3)).join())).length).toBeGreaterThan(40);
  });
});

describe('the faces of a core with its edge', () => {
  it('two parts, each with its nine scars; a face each, and the eighteen scar regions as they were', () => {
    const s = core({ edge: true }), scars = still(s.state).regions;
    const parts = free(s);
    expect(parts.map((f) => f.scars)).toEqual([9, 9]);
    near(parts[0].area, UPPER, 1e-5);
    near(parts[0].area + parts[1].area, WHOLE, 1e-5);
    const up = addRegion(s, CORE.scars[2].seed, 'flaking_surface', null);
    expect(free(s).map((f) => [f.scars, f.at(CORE.scars[12].seed)])).toEqual([[9, true]]);
    const down = addRegion(s, CORE.scars[12].seed, 'platform', null);
    expect(free(s)).toEqual([]);
    expect(s.state.regions.slice(0, 18)).toEqual(scars);
    const got = faces(s);
    expect([got.get(up.label)!.scars, got.get(down.label)!.scars]).toEqual([names(0, 9), names(9, 18)]);
    near(got.get(up.label)!.scar, got.get(up.label)!.area);
    expect(rowsOf(coreFacesCsv(s.state, resultsOf(s).results, resultsOf(s).coreFaces, plain)).map((r) => [r.region_id, r.type, r.n_scars])).toEqual([['R19', 'flaking_surface', '9'], ['R20', 'platform', '9']]);
    // a line round four scars of one of them takes these from it; the seed still says the rest of its side
    outline(s, roundScars('up', UP, 4, 4));
    const now = faces(s);
    expect([now.get(up.label)!.scars, now.get('R21')!.scars, now.get(down.label)!.n_scars]).toEqual([[...names(0, 4), 'S9'], names(4, 8), 9]);
    // a seed within a line's face, and nothing left of that side for it: two faces in one piece, marked as any others
    const twice = addRegion(s, CORE.scars[5].seed, 'platform', null);
    expect(conflicts(s)).toEqual(['R21', twice.label]);
  });

  it('a part is what the lines leave too; without an edge or a line there is none, and strips are not offered', () => {
    const s = core();
    expect(free(s)).toEqual([]);
    outline(s, roundScars('up', UP, 0, 4));
    const rest = free(s);
    expect(rest.map((f) => f.scars)).toEqual([14]);
    near(rest[0].area, sum(scarAreas(s).slice(4)));
    // a second core edge a millimetre within the first: the strip between them is no face
    const e = core({ edge: true });
    curveOf(e, Array.from({ length: 180 }, (_, i) => onDiscoid('up', UP, 2 * i, 1)), 'core_edge');
    expect(piecesOf(e, CORE).layers.upper.count).toBe(3);
    expect(free(e)).toHaveLength(2);
  });
});

describe('a face by its seed, and a line drawn round the seed', () => {
  /** Both sides made faces by "+ Face": R19 above and R20 below. */
  const sides = () => {
    const s = core({ edge: true });
    return { s, up: addFace(s), down: addFace(s) };
  };
  /** Four scars of the upper side, from this one on, by their labels; and the other five. */
  const four = (from: number) => names(0, 9).filter((_, i) => (i - from + 9) % 9 < 4), five = (from: number) => names(0, 9).filter((_, i) => (i - from + 9) % 9 >= 4);
  /** Whether a face's seed lies in what the outline of another holds. */
  const isWithin = (s: ProjectStore, r: Region, line: Curve, on: Mesh = CORE) => {
    const { layers } = piecesOf(s, on), finder = runSync(meshFinderSteps(meshOf(on)));
    return layers.upper.region[finder.faceAt(r.seed)] === layers.faces.component[s.state.regions.indexOf(faceOf(s, line)!)];
  };

  it('round four scars, wherever they are: it is the other five; the areas of the faces make up the core', () => {
    const { s, up, down } = sides(), { seed } = up;
    const within: number[] = [];
    for (let from = 0; from < 9; from++) {
      const line = outline(s, roundScars('up', UP, from, 4)), { label } = faceOf(s, line)!;
      if (isWithin(s, up, line)) within.push(from);
      const f = faces(s);
      expect([f.get(up.label)!.scars, f.get(label)!.scars, f.get(down.label)!.scars], `from the scar ${from + 1}`).toEqual([five(from), four(from), names(9, 18)]);
      near(f.get(up.label)!.area, 1765.57, 1e-5);
      near(f.get(label)!.area, 1412.46, 1e-5);
      expect(conflicts(s)).toEqual([]);
      const r = resultsOf(s), rows = rowsOf(coreFacesCsv(s.state, r.results, r.coreFaces, plain));
      expect(rows.map((x) => x.n_scars)).toEqual(['5', '9', '4']);
      near(sum(rows.map((x) => Number(x.area))), WHOLE, 1e-5);
      expect(free(s)).toEqual([]);
      expect(s.region(up.id)!.seed).toEqual(seed);
      s.history.undo();
    }
    // (the middle of the side is where one scar's tip is: in four of the nine)
    expect(within).toHaveLength(4);
  }, 30_000);

  it('deleted, undone or moved off it, the line gives back what it took; by its other side the face is what is in it', () => {
    const { s, up, down } = sides(), alone = resultsOf(s);
    const near4 = [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((from) => {
      const line = outline(s, roundScars('up', UP, from, 4)), is = isWithin(s, up, line);
      s.history.undo();
      return is;
    });
    for (const from of [near4[0], (near4[0] + 4) % 9]) {
      const line = outline(s, roundScars('up', UP, from, 4)), face = faceOf(s, line)!, had = resultsOf(s);
      expect(isWithin(s, up, line)).toBe(from === near4[0]);
      deleteCurve(s, line.id);
      expect(resultsOf(s)).toEqual(alone);
      s.history.undo();
      expect(resultsOf(s)).toEqual(had);
      // round one scar more, or fewer
      for (const count of [5, 2]) {
        setCurveShape(s, line.id, shape(roundScars('up', UP, from, count)));
        expect([faces(s).get(up.label)!.n_scars, faces(s).get(face.label)!.n_scars, conflicts(s)]).toEqual([9 - count, count, []]);
        s.history.undo();
      }
      // the other side: all but the four, which is what is left of the upper side; of the lower nothing is
      otherRetouchSide(s, face.id);
      const f = faces(s);
      expect(f.get(face.label)!.n_scars).toBe(14);
      near(f.get(face.label)!.area, WHOLE - 1412.46, 1e-5);
      expect(f.get(up.label)!.scars).toEqual(four(from));
      near(f.get(up.label)!.area, 1412.46, 1e-5);
      expect(conflicts(s)).toEqual([down.label, face.label]);
      s.history.undo();
      expect(resultsOf(s)).toEqual(had);
      s.history.undo();
      expect(resultsOf(s)).toEqual(alone);
    }
  }, 30_000);

  it('round the whole side: nothing is left, and the two are a conflict; a strip is nothing, a wider rest is the face', () => {
    const { s, up } = sides();
    const all = outline(s, roundSide('up', UP));
    expect(conflicts(s)).toEqual([up.label, faceOf(s, all)!.label]);
    expect(faces(s).get(up.label)!.scars).toEqual(names(0, 9));
    // with no scar in it the line parts the side where it runs: 2 mm from the core's edge, and 8 mm
    const bare = core({ arrows: false, fill: false, edge: true }), face = addRegion(bare, CORE.scars[2].seed, 'flaking_surface', null);
    const strip = outline(bare, roundSide('up', UP));
    expect(piecesOf(bare, CORE).layers.upper.count).toBe(3);
    expect(conflicts(bare)).toEqual([face.label, faceOf(bare, strip)!.label]);
    setCurveShape(bare, strip.id, shape(Array.from({ length: 120 }, (_, i) => onDiscoid('up', UP, 3 * i, 8))));
    expect(conflicts(bare)).toEqual([]);
    const f = faces(bare), [a, b] = [f.get(face.label)!.area, f.get(faceOf(bare, strip)!.label)!.area];
    near(a + b, UPPER, 1e-5);
    expect(a).toBeGreaterThan(0.3 * UPPER);
    expect(isWithin(bare, face, strip)).toBe(true);
  });

  it('without a core\'s edge: the rest of the surface stays the face, whatever is outlined in it', () => {
    const s = core();
    const first = outline(s, roundScars('up', UP, 2, 4)), rest = addFace(s);
    expect([faces(s).get(faceOf(s, first)!.label)!.scars, faces(s).get(rest.label)!.n_scars]).toEqual([names(2, 6), 14]);
    // the scar its seed lies in, and the one on either side of it
    const { layers, at } = piecesOf(s, CORE), k = CORE.scars.findIndex((x) => at(x.seed) === at(rest.seed));
    expect([k > 8, layers.faces.component.filter((c) => c >= 0).length]).toEqual([true, 2]);
    const second = outline(s, roundScars('down', DOWN, (k - 1) % 9, 3));
    expect(isWithin(s, rest, second)).toBe(true);
    const f = faces(s), three = f.get(faceOf(s, second)!.label)!.scars;
    expect([three.length, three.includes(`S${k + 1}`)]).toEqual([3, true]);
    expect(f.get(rest.label)!.scars).toEqual(names(0, 18).filter((x) => !names(2, 6).includes(x) && !three.includes(x)));
    expect([conflicts(s), free(s)]).toEqual([[], []]);
    near(sum([...f.values()].map((x) => x.area)), WHOLE, 1e-5);
  });

  describe('a band over a block\'s upper half leaves two parts of it', () => {
    const BLOCK = box([40, 20, 20], 20);
    const line = (a: Vec3, b: Vec3, n: number) => Array.from({ length: n }, (_, i) => a.map((x, k) => x + ((b[k] - x) * i) / n) as Vec3);
    /** Its edge half way up, and a line over the top from one place along it to another, and 5 mm below the edge on both long sides. */
    const banded = (from: number, to: number) => {
      const s = projectOf(BLOCK, 'core');
      curveOf(s, [...line([-20, -10, 0], [20, -10, 0], 20), ...line([20, -10, 0], [20, 10, 0], 20), ...line([20, 10, 0], [-20, 10, 0], 20), ...line([-20, 10, 0], [-20, -10, 0], 20)], 'core_edge');
      const over = (x: number, y: number) => [...line([x, y, -5], [x, y, 10], 15), ...line([x, y, 10], [x, -y, 10], 20), ...line([x, -y, 10], [x, -y, -5], 15)];
      const band = outline(s, [...over(from, -10), ...line([from, 10, -5], [to, 10, -5], 6), ...over(to, 10), ...line([to, -10, -5], [from, -10, -5], 6)]);
      return { s, band: faceOf(s, band)! };
    };
    /** Seeds in the band, on the top; and well within the two parts beside it. */
    const IN: Vec3[] = [[1.3, 0.4, 10], [2.7, 3.4, 10], [3.3, -4.6, 10]], LEFT: Vec3 = [-12.7, 0.4, 10], RIGHT: Vec3 = [14.7, 0.4, 10];
    /** Where each region of the upper layer is: in the left part, the right one, the band or the lower half. */
    const places = (s: ProjectStore, on: Mesh = BLOCK) => {
      const { layers } = piecesOf(s, on), finder = runSync(meshFinderSteps(meshOf(on)));
      const at = new Map(([['left', LEFT], ['right', RIGHT], ['band', IN[0]], ['below', [1.3, 0.4, -10]]] as Array<[string, Vec3]>).map(([name, p]) => [layers.upper.region[finder.faceAt(p)], name]));
      return Object.fromEntries(s.state.regions.map((r, i) => [r.label, at.get(layers.faces.component[i])]));
    };

    it('the larger is the face; the other is still offered, and a face of its own', () => {
      const { s, band } = banded(-2, 8), a = addRegion(s, IN[0], 'flaking_surface', null);
      expect(places(s)).toEqual({ [band.label]: 'band', [a.label]: 'left' });
      near(faces(s, BLOCK).get(a.label)!.area, 18 * 40 + 200);
      expect(free(s, BLOCK).map((f) => [Math.round(f.area), f.at(RIGHT)])).toEqual([[1900, false], [680, true]]);
      // a second one that the line went round has what is left, and a third nothing
      const b = addRegion(s, IN[1], 'platform', null);
      expect([places(s), conflicts(s, BLOCK)]).toEqual([{ [band.label]: 'band', [a.label]: 'left', [b.label]: 'right' }, []]);
      const c = addRegion(s, IN[2], 'platform', null);
      expect([places(s)[c.label], conflicts(s, BLOCK)]).toEqual(['band', [band.label, c.label]]);
      // one whose seed lies in the larger part has that, though it came last
      s.history.undo();
      s.history.undo();
      const own = addRegion(s, LEFT, 'platform', null);
      expect([places(s), conflicts(s, BLOCK)]).toEqual([{ [band.label]: 'band', [a.label]: 'right', [own.label]: 'left' }, []]);
    });

    it('two as large as each other: the same one, in whatever order the triangles come', () => {
      const { s, band } = banded(-6, 6), a = addRegion(s, IN[0], 'flaking_surface', null);
      for (const on of [BLOCK, reordered(BLOCK)]) {
        expect(places(s, on)).toEqual({ [band.label]: 'band', [a.label]: 'left' });
        near(faces(s, on).get(a.label)!.area, 760);
      }
    });
  });
});

describe('a face and a lower region with the same words', () => {
  it('each by itself: the results, the areas, the planes by type', () => {
    const s = core({ fill: false });
    const line = outline(s, roundScars('up', UP, 0, 3)), face = faceOf(s, line)!;
    setRegionType(s, face.id, 'Zone', null);
    const low = addRegion(s, CORE.scars[12].seed, 'Zone', null);
    filling(s, CORE).fill();
    expect([s.region(face.id)!.face, s.region(low.id)!.face]).toEqual([true, undefined]);
    expect(regionsOfType(s.state.regions, 'Zone', 'core').map((r) => r.id)).toEqual([face.id]);
    const group = addPlane(s, { method: 'each_region', regionType: 'Zone' }, [0, 0, 1]);
    const one = addPlane(s, { method: 'region' }, [0, 0, 1]);
    s.state.planes.find((p) => p.id === one.id)!.regionIds = [low.id];
    const r = resultsOf(s), by = (id: string) => r.results.find((x) => x.id === id)!;
    near(by(face.id).area!, sum([0, 1, 2].map((i) => by(s.state.regions.find((x) => x.scarId === s.state.scars[i].id)!.id).area!)));
    near(by(low.id).area!, by(s.state.regions.find((x) => x.scarId === s.state.scars[11].id)!.id).area!, 1e-6);
    expect(by(low.id).parent).toBeNull();
    const planes = new Map(r.planes.map((p) => [p.id, p]));
    expect(planes.get(group.id)!.regions!.map((x) => x.regionId)).toEqual([face.id]);
    near(planes.get(group.id)!.regions![0].area!, by(face.id).area!);
    near(planes.get(one.id)!.area!, by(low.id).area!);
    // the face gone, the word means the other
    deleteRegion(s, face.id);
    expect(regionsOfType(s.state.regions, 'Zone', 'core').map((r) => r.id)).toEqual([low.id]);
  });
});

describe('the sequences in regions.csv', () => {
  it('where each scar stands, as in series.csv; empty for one in none', () => {
    const s = core();
    const id = (i: number) => s.state.scars[i].id;
    addSequence(s, [id(0), id(1), id(9)]);
    updateSequence(s, addSequence(s, [id(4)]).id, { ordered: false });
    outline(s, roundSide('up', UP));
    const rows = rowsOf(regionsCsv(s.state, resultsOf(s).results, plain));
    const at = (r: Record<string, string>) => [r.scar_id, r.series_id, r.series_order, r.order_in_series];
    const listed = rowsOf(seriesCsv(s.state, plain));
    expect(listed.map(at)).toEqual([['S1', 'Q1', '1', '1'], ['S2', 'Q1', '1', '2'], ['S10', 'Q1', '1', '3'], ['S5', 'Q2', '2', '']]);
    expect(rows.filter((r) => r.series_id).map(at)).toEqual([listed[0], listed[1], listed[3], listed[2]].map(at));
    expect(rows).toHaveLength(19);
    expect(rows[18]).toMatchObject({ type: 'flaking_surface', scar_id: '', series_id: '', series_order: '', order_in_series: '', parent_region: '' });
  });
});
