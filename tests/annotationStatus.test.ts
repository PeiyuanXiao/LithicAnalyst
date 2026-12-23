import { describe, expect, it } from 'vitest';
import { annotationStatus } from '../src/core/annotationStatus';
import { emptyProject } from '../src/core/store';
import type { Curve, ProjectState, Region, Scar, TechnologicalAxis, Vec3 } from '../src/core/types';
import { defaultAttributes, type SpecimenType } from '../src/core/fields';

const project = (type: SpecimenType, unit = ''): ProjectState => {
  const st = emptyProject();
  st.specimen = { ...st.specimen, type, unit };
  return st;
};
const curve = (type: string, closed = false): Curve => ({ id: type, label: 'C1', anchors: [], points: [], anchorIndex: [], closed, attributes: { type, note: '' }, createdAt: '', modifiedAt: '' });
const region = (type: string): Region => ({ id: type, label: 'R1', seed: [0, 0, 0], type, scarId: null, note: '', createdAt: '', modifiedAt: '' });
const along = (a: Vec3, b: Vec3): Vec3[] => {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])));
  return Array.from({ length: n }, (_, k): Vec3 => [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n]);
};
/** Round a platform, 30 wide, and an edge from one of its corners round to the other, or stopping short of them by `short`. */
const RIM: Vec3[] = [...along([-15, 0, 0], [15, 0, 0]), ...along([15, 0, 0], [15, -2, 10]), ...along([15, -2, 10], [-15, -2, 10]), ...along([-15, -2, 10], [-15, 0, 0])];
const edgeLine = (short = 0): Vec3[] => [...along([-15, short, 0], [-15, 60, 0]), ...along([-15, 60, 0], [15, 60, 0]), ...along([15, 60, 0], [15, short, 0]), [15, short, 0]];
const onCurve = (c: Curve, points: Vec3[]): Curve => ({ ...c, points });
const axis = (matrix: number[] | undefined): TechnologicalAxis => ({ id: 'a', start: [0, 0, 0], end: [0, 1, 0], startNormal: [0, 0, 1], endNormal: [0, 0, 1], matrix }) as unknown as TechnologicalAxis;
const scar = (vector: Scar['vector']): Scar => ({ id: 's', label: 'S1', vector, attributes: defaultAttributes(), createdAt: '', modifiedAt: '' });
const VECTOR = { start: [0, 0, 0], end: [1, 0, 0], startNormal: [0, 0, 1], endNormal: [0, 0, 1] } as Scar['vector'];

const doneOf = (st: ProjectState) => Object.fromEntries(annotationStatus(st).items.map((i) => [i.key, i.done]));
const count = (st: ProjectState) => {
  const s = annotationStatus(st);
  return `${s.done}/${s.total}`;
};

describe('the scar regions of a core', () => {
  const status = (st: ProjectState, blank: number | null) => annotationStatus(st, null, null, blank);
  const item = (st: ProjectState, blank: number | null) => status(st, blank).items.find((i) => i.key === 'scar_regions');

  it('come up with the first one, and are done when no piece of the surface is left without a region', () => {
    const st = project('core', 'mm');
    st.regions.push(region('cortex'));
    expect(item(st, 3)).toBeUndefined();
    st.regions.push(region('scar'));
    expect(item(st, 3)).toEqual({ key: 'scar_regions', done: false, optional: true });
    expect(item(st, 0)).toEqual({ key: 'scar_regions', done: true, optional: true });
    // not known, as in a folder's list: not said
    expect(item(st, null)).toBeUndefined();
    // it does not count
    expect(status(st, 3).total).toBe(status(st, null).total);
    expect(status(st, 0).done).toBe(status(st, null).done);
  });

  it('are a core’s only', () => {
    for (const type of ['flake', 'generic'] as const) {
      const st = project(type, 'mm');
      st.regions.push(region('scar'));
      expect(item(st, 3)).toBeUndefined();
    }
  });
});

describe('the points for geometric morphometrics', () => {
  const item = (st: ProjectState, found: Parameters<typeof annotationStatus>[2] = null) => annotationStatus(st, null, found).items.find((i) => i.key === 'gm');

  it('come up once they are asked for, and are done when whole with nothing to look at: points the check flagged, curves that may run either way', () => {
    const st = project('core', 'mm');
    expect(item(st)).toBeUndefined();
    st.gm = { ...st.gm, coreMethod: 'grid' };
    expect(item(st)).toEqual({ key: 'gm', done: false, optional: true });
    expect(item(st, { complete: true })).toEqual({ key: 'gm', done: true, optional: true });
    expect(item(st, { complete: true, flagged: [3, 9] })).toEqual({ key: 'gm', done: false, optional: true, flagged: 2 });
    expect(item(st, { complete: true, uncertain: ['core_edge'] })).toEqual({ key: 'gm', done: false, optional: true, uncertain: ['core_edge'] });
  });
});

describe('the annotation status of a flake', () => {
  it('has five items that count and one that does not, none done on a blank specimen', () => {
    const s = annotationStatus(project('flake'));
    expect(s.items.map((i) => i.key)).toEqual(['unit', 'axis', 'edge', 'platform_outline', 'faces', 'retouch']);
    expect(s.items.filter((i) => i.optional).map((i) => i.key)).toEqual(['retouch']);
    expect(s.items.every((i) => !i.done)).toBe(true);
    expect([s.done, s.total]).toEqual([0, 5]);
  });

  it('counts each item by its own condition', () => {
    const st = project('flake', 'mm');
    expect(count(st)).toBe('1/5');
    expect(doneOf(st).unit).toBe(true);

    // an axis without a frame is none
    st.flake.axis = axis(undefined);
    expect(doneOf(st).axis).toBe(false);
    st.flake.axis = axis([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    expect(doneOf(st).axis).toBe(true);
    expect(count(st)).toBe('2/5');

    // a core's edge is not a flake's
    st.curves.push(curve('core_edge'));
    expect(doneOf(st).edge).toBe(false);
    st.curves.push(onCurve(curve('edge'), edgeLine()));
    expect(doneOf(st).edge).toBe(true);
    expect(count(st)).toBe('3/5');

    // the outline has to be closed
    st.curves.push(curve('platform_outline', false));
    expect(doneOf(st).platform_outline).toBe(false);
    st.curves[st.curves.length - 1] = onCurve(curve('platform_outline', true), RIM);
    expect(doneOf(st).platform_outline).toBe(true);
    expect(count(st)).toBe('4/5');

    // both faces
    st.regions.push(region('dorsal'));
    expect(doneOf(st).faces).toBe(false);
    st.regions.push(region('ventral'));
    expect(doneOf(st).faces).toBe(true);
    expect(count(st)).toBe('5/5');
  });

  it('an edge not reaching the closed outline is not done, and says so', () => {
    const st = project('flake', 'mm');
    st.curves.push(onCurve(curve('edge'), edgeLine(20)));
    const item = () => annotationStatus(st).items.find((i) => i.key === 'edge')!;
    // no outline yet: nothing for it to reach
    expect(item().done).toBe(true);
    expect(item().notMeeting).toBeUndefined();
    st.curves.push(onCurve(curve('platform_outline', true), RIM));
    expect(item().done).toBe(false);
    expect(item().notMeeting).toBe(true);
    st.curves[0] = onCurve(curve('edge'), edgeLine());
    expect(item().done).toBe(true);
    expect(item().notMeeting).toBeUndefined();
    // an outline not closed asks nothing of it
    st.curves[0] = onCurve(curve('edge'), edgeLine(20));
    st.curves[1] = onCurve(curve('platform_outline', false), RIM);
    expect(item().done).toBe(true);
  });

  it('no edge: not done, and nothing to say about reaching', () => {
    const st = project('flake', 'mm');
    st.curves.push(onCurve(curve('platform_outline', true), RIM));
    const item = annotationStatus(st).items.find((i) => i.key === 'edge')!;
    expect(item.done).toBe(false);
    expect(item.notMeeting).toBeUndefined();
  });

  it('leaves the optional item out of the count', () => {
    const st = project('flake');
    st.regions.push(region('retouch'));
    expect(doneOf(st).retouch).toBe(true);
    expect(count(st)).toBe('0/5');
  });
});

describe('the annotation status of a core', () => {
  it('has the unit, the scar arrows and the core edge', () => {
    const st = project('core');
    expect(annotationStatus(st).items.map((i) => [i.key, i.optional])).toEqual([['unit', false], ['scar_arrows', false], ['core_edge', false]]);
    expect(count(st)).toBe('0/3');
    st.specimen.unit = 'cm';
    expect(count(st)).toBe('1/3');
    // a scar known only by its area has no arrow
    st.scars.push(scar(null));
    expect(doneOf(st).scar_arrows).toBe(false);
    st.scars.push(scar(VECTOR));
    expect(doneOf(st).scar_arrows).toBe(true);
    // a flake's edge is not a core's
    st.curves.push(curve('edge'));
    expect(doneOf(st).core_edge).toBe(false);
    st.curves.push(curve('core_edge'));
    expect(count(st)).toBe('3/3');
  });
});

describe('the annotation status of a generic specimen', () => {
  it('has the unit alone', () => {
    const st = project('generic');
    expect(annotationStatus(st).items.map((i) => i.key)).toEqual(['unit']);
    expect(count(st)).toBe('0/1');
    st.specimen.unit = 'in';
    expect(count(st)).toBe('1/1');
  });
});

describe('the faces of a flake, as found on the mesh', () => {
  const withFaces = () => {
    const st = project('flake', 'mm');
    st.regions.push(region('dorsal'), region('ventral'));
    return st;
  };
  const faces = (st: ProjectState, found: Array<{ type: string; area: number | null }> | null) => annotationStatus(st, found).items.find((i) => i.key === 'faces')!;

  it('are done when both found a piece of surface', () => {
    const item = faces(withFaces(), [{ type: 'dorsal', area: 10 }, { type: 'ventral', area: 12 }]);
    expect(item.done).toBe(true);
    expect(item.notApart).toBeUndefined();
  });

  it('are not when the regions are there and the two are not apart', () => {
    const item = faces(withFaces(), [{ type: 'dorsal', area: null }, { type: 'ventral', area: null }]);
    expect(item.done).toBe(false);
    expect(item.notApart).toBe(true);
    expect(faces(withFaces(), [{ type: 'dorsal', area: 10 }, { type: 'ventral', area: null }]).done).toBe(false);
    expect(annotationStatus(withFaces(), [{ type: 'dorsal', area: null }, { type: 'ventral', area: null }]).done).toBe(1);
  });

  it('not found yet: not done', () => {
    expect(faces(withFaces(), []).done).toBe(false);
  });

  it('without the regions: nothing to be apart', () => {
    const item = faces(project('flake', 'mm'), []);
    expect(item.done).toBe(false);
    expect(item.notApart).toBeUndefined();
  });

  it('where it is not known, as a file that stored none: by the regions being there', () => {
    expect(faces(withFaces(), null).done).toBe(true);
  });

  it('other items are as they were', () => {
    const st = withFaces();
    st.regions.push(region('retouch'));
    expect(annotationStatus(st, []).items.find((i) => i.key === 'retouch')?.done).toBe(true);
  });
});
