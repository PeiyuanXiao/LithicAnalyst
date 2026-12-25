import { afterEach, describe, expect, it, vi } from 'vitest';
import { arcLengths, landmarkTable, nearestArc, pointAtArc } from '../src/compute/landmarks';
import { addCurve, addLandmark, deleteLandmark, moveLandmark, placePlatformEnd, renameLandmark, reorderLandmark, updateSpecimen } from '../src/core/actions';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { landmarksCsv, landmarksFcsv, landmarksTps } from '../src/io/landmarks';

/** A polyline along x from 0 to 10 with uneven spacing. */
const line: Vec3[] = [[0, 0, 0], [1, 0, 0], [4, 0, 0], [4.5, 0, 0], [10, 0, 0]];
/** A square of side 4 (perimeter 16), closed. */
const square: Vec3[] = [[0, 0, 0], [4, 0, 0], [4, 4, 0], [0, 4, 0]];

const shape = (points: Vec3[], closed: boolean) => ({ anchors: [points[0], points[points.length - 1]], points, anchorIndex: [0, points.length - 1], closed });

describe('arc length', () => {
  it('measures and walks a polyline', () => {
    expect(arcLengths(line, false)).toEqual([0, 1, 4, 4.5, 10]);
    expect(arcLengths(square, true)).toEqual([0, 4, 8, 12, 16]);
    expect(pointAtArc(line, false, arcLengths(line, false), 7)).toEqual([7, 0, 0]);
    expect(pointAtArc(square, true, arcLengths(square, true), 18)).toEqual([2, 0, 0]);
    expect(nearestArc(square, true, arcLengths(square, true), [-1, 1, 3])).toBeCloseTo(15, 12);
  });

});

describe('the name of a new landmark', () => {
  const at: Vec3 = [1, 2, 3];
  const project = () => new ProjectStore(emptyProject());
  const names = (s: ProjectStore) => s.state.landmarks.map((l) => l.name);
  /** Landmarks placed one after the other, each renamed when a name is given. */
  const place = (s: ProjectStore, ...as: Array<string | null>): string[] =>
    as.map((name) => {
      const l = addLandmark(s, at);
      if (name !== null) renameLandmark(s, l.id, name);
      return l.name;
    });
  /** What the next one is called; it does not stay. */
  const next = (s: ProjectStore): string => {
    const { name } = addLandmark(s, at);
    s.history.undo();
    return name;
  };
  afterEach(() => void vi.useRealTimers());

  it('LM1, LM2, …; after one renamed to a name ending in a number, the same name with the next', () => {
    const s = project();
    expect(place(s, null, null, 'platform1')).toEqual(['LM1', 'LM2', 'LM3']);
    expect(place(s, null, null)).toEqual(['platform2', 'platform3']);
    // renamed to one without a number: LM again, where it was
    renameLandmark(s, s.state.landmarks[4].id, 'apex');
    expect(place(s, null, null)).toEqual(['LM4', 'LM5']);
    expect(names(s)).toEqual(['LM1', 'LM2', 'platform1', 'platform2', 'apex', 'LM4', 'LM5']);
  });

  it('in as many digits, and past the numbers that are there', () => {
    const after = (...given: string[]): string => {
      const s = project();
      place(s, ...given);
      return next(s);
    };
    for (const [last, then] of [['edge_01', 'edge_02'], ['edge_09', 'edge_10'], ['p99', 'p100'], ['台面1', '台面2'], ['A 1.9', 'A 1.10'], ['7', '8'], ['LM7', 'LM8'], ['LM01', 'LM02'], ['x99999999999999999999', 'x100000000000000000000']])
      expect(after(last), last).toBe(then);
    expect(after('edge_02', 'edge_03', 'edge_01')).toBe('edge_04');
    for (const last of ['apex', '1st', 'p1 ', '']) expect(after(last), last).toBe('LM2');
  });

  it('only the one placed last counts, wherever it stands in the list, and not a flake\'s own', () => {
    vi.useFakeTimers();
    const s = project();
    const add = (name: string | null): string => {
      vi.advanceTimersByTime(1000);
      place(s, name);
      return s.state.landmarks.at(-1)!.id;
    };
    const first = add(null);
    add(null);
    renameLandmark(s, first, 'tip1');
    expect(next(s)).toBe('LM3');
    const third = add('b1');
    reorderLandmark(s, third, 0);
    expect(names(s)).toEqual(['b1', 'tip1', 'LM2']);
    expect(next(s)).toBe('b2');
    vi.advanceTimersByTime(1000);
    placePlatformEnd(s, at);
    expect(next(s)).toBe('b2');
    // one deleted is placed again by its name; LM numbers are not given twice
    const fourth = add(null);
    deleteLandmark(s, fourth);
    expect(next(s)).toBe('b2');
    deleteLandmark(s, third);
    expect(next(s)).toBe('LM4');
  });

  it('is right after undo and redo, in a file read back, and on the next specimen', () => {
    const s = project();
    place(s, 'platform1', null, null);
    expect(names(s)).toEqual(['platform1', 'platform2', 'platform3']);
    s.history.undo();
    s.history.redo();
    expect(next(s)).toBe('platform4');
    const back = new ProjectStore(parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')))));
    expect(next(back)).toBe('platform4');
    s.history.undo();
    expect(next(s)).toBe('platform3');
    s.history.undo();
    expect(next(s)).toBe('platform2');
    // the renaming undone as well
    s.history.undo();
    expect(next(s)).toBe('LM2');
    s.reset(emptyProject());
    expect(next(s)).toBe('LM1');
  });

  it('is never one that is there, nor one to be avoided', () => {
    const s = project();
    // LM2 renamed LM3: on to LM4, and without it LM4 all the same
    place(s, null, 'LM3');
    expect(next(s)).toBe('LM4');
    place(s, 'apex');
    expect(next(s)).toBe('LM4');
    // names of the last specimen, given or skipped
    const t = project();
    for (const name of ['LM1', 'LM2']) addLandmark(t, at, name);
    expect(next(t)).toBe('LM3');
    addLandmark(t, at, 'platform1');
    expect(addLandmark(t, at, undefined, ['platform2']).name).toBe('platform3');
  });
});

describe('landmark table and exports', () => {
  function project() {
    const s = new ProjectStore(emptyProject());
    updateSpecimen(s, { id: 'LB 3' });
    addCurve(s, shape(line, false));
    const a = addLandmark(s, [2, 0, 0]);
    const b = addLandmark(s, [8, 0, 0], 'tip, distal');
    return { s, a, b };
  }

  it('the landmarks alone, numbered in their order', () => {
    const { s } = project();
    expect(landmarkTable(s.state)).toEqual({
      rows: [
        { index: 1, name: 'LM1', kind: 'fixed', setId: '', point: [2, 0, 0] },
        { index: 2, name: 'tip, distal', kind: 'fixed', setId: '', point: [8, 0, 0] },
      ],
    });
  });

  it('writes TPS, Slicer markups and the long CSV in the same order', () => {
    const { s } = project();
    const t = landmarkTable(s.state);
    expect(landmarksTps(s.state, t)).toBe('LM3=2\n2 0 0\n8 0 0\nID=LB 3\n');
    const fcsv = landmarksFcsv(t, 'mm').split('\n');
    expect(fcsv.slice(0, 3)).toEqual(['# Markups fiducial file version = 4.11', '# CoordinateSystem = LPS', '# columns = id,x,y,z,ow,ox,oy,oz,vis,sel,lock,label,desc,associatedNodeID']);
    expect(fcsv[3]).toBe('1,2,0,0,0,0,0,1,1,1,0,LM1,,');
    expect(fcsv[4]).toBe('2,8,0,0,0,0,0,1,1,1,0,"tip, distal",,');
    expect(fcsv).toHaveLength(3 + 2 + 1);
    const csv = landmarksCsv(s.state, t, { excelBom: false }).split('\n');
    expect(csv[0]).toBe('specimen_id,index,name,x,y,z,note');
    expect(csv[2]).toBe('LB 3,2,"tip, distal",8,0,0,');
    expect(csv).toHaveLength(1 + 2 + 1);
  });

  it('follow what is done to them; undo; save and read back', () => {
    const { s, a, b } = project();
    moveLandmark(s, a.id, [0, 0, 0]);
    expect(landmarkTable(s.state).rows[0].point).toEqual([0, 0, 0]);
    s.history.undo();
    expect(landmarkTable(s.state).rows[0].point).toEqual([2, 0, 0]);
    // renaming merges into one step; reordering changes the numbers
    renameLandmark(s, a.id, 'b');
    renameLandmark(s, a.id, 'base');
    expect(s.state.landmarks[0].name).toBe('base');
    s.history.undo();
    expect(s.state.landmarks[0].name).toBe('LM1');
    reorderLandmark(s, b.id, 0);
    expect(landmarkTable(s.state).rows.map((r) => [r.index, r.name])).toEqual([[1, 'tip, distal'], [2, 'LM1']]);
    deleteLandmark(s, b.id);
    expect(landmarkTable(s.state).rows.map((r) => r.name)).toEqual(['LM1']);
    s.history.undo();

    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
    const back = parseProjectFile(file);
    expect(back.landmarks).toEqual(s.state.landmarks);
    expect(back.nextLandmarkNumber).toBe(2);
    expect(file.derived.landmarks).toEqual({ rows: landmarkTable(s.state).rows });
    delete file.annotations.landmarks[0].point;
    expect(() => parseProjectFile(file)).toThrow(/Landmark 1 needs a numeric "point"/);
  });

  it('a file with sets of semilandmarks along curves, of before they went to the GM configuration, opens without them, and is written without', () => {
    const { s, a } = project();
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
    const old = structuredClone(file);
    old.annotations.semilandmarks = [{ id: 'q1', label: 'SL1', curveId: s.state.curves[0].id, count: 10, startLandmarkId: a.id, endLandmarkId: 'gone' }, { nonsense: true }];
    old.counters = { ...old.counters, nextSemilandmarkNumber: 2 };
    old.nextSemilandmarkNumber = 2;
    old.derived.landmarks = { rows: [], sliders: [[1, 2, 3]], sets: [] };
    const back = parseProjectFile(old);
    expect(back).toEqual(parseProjectFile(file));
    const again = JSON.stringify(serializeProject(back, '0.2.0'));
    expect(again.toLowerCase()).not.toContain('semilandmark');
    expect(JSON.parse(again).derived.landmarks).toEqual(file.derived.landmarks);
  });
});
