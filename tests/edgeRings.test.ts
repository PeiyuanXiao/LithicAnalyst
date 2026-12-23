import { describe, expect, it } from 'vitest';
import { symmetryRing, symmetrySourceCode } from '../src/compute/symmetry';
import { addCurve, addSymmetry, deleteCurve, setCurveAttribute, setCurveEdgeAngle, setSpecimenType } from '../src/core/actions';
import { edgeRings, measuredRings, ringLabel, ringOf, sameLine } from '../src/core/edgeRings';
import type { SpecimenType } from '../src/core/fields';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';

/** Stage 34p, correction: an edge is a closed curve, or the open curves of one type together. */

const POINTS: Vec3[] = [[0, 0, 0], [1, 0, 0], [1, 1, 0]];
/** A project with one curve for each of these: its type, whether it is closed, whether its edge angles are measured (as it is by itself when not said). */
function projectOf(specimen: SpecimenType, curves: Array<[type: string, closed: boolean, measured?: boolean]>) {
  const s = new ProjectStore(emptyProject());
  setSpecimenType(s, specimen);
  const ids = curves.map(([type, closed, measured]) => {
    const c = addCurve(s, { anchors: POINTS, points: POINTS, anchorIndex: [0, 1, 2], closed, attributes: { type } });
    if (measured !== undefined) setCurveEdgeAngle(s, c.id, measured);
    return c.id;
  });
  const said = (rings: ReturnType<typeof edgeRings>) => rings.map((r) => `${ringLabel(r)}${r.closed ? ' closed' : ''}`);
  return { s, ids, all: () => said(edgeRings(s.state)), measured: () => said(measuredRings(s.state)) };
}

describe('the edges among the curves', () => {
  it('a closed curve by itself, the open ones of one type together; an open boundary is of none', () => {
    const { s, ids, all, measured } = projectOf('core', [
      ['core_edge', true],
      ['core_edge', false],
      ['scar_boundary', false],
      ['core_edge', false],
      ['scar_boundary', true],
      ['my edge', false, true],
      ['my edge', false],
      ['another', false, true],
      ['my edge', false, true],
    ]);
    expect(all()).toEqual(['C1 closed', 'C2+C4', 'C5 closed', 'C6+C9', 'C8']);
    expect(measured()).toEqual(['C1 closed', 'C2+C4', 'C6+C9', 'C8']);
    const [, c2, c3, c4, , , c7] = ids;
    for (const id of [c2, c4]) expect(ringOf(s.state, id)).toMatchObject({ id: c2, closed: false });
    for (const id of [c3, c7, 'gone']) expect(ringOf(s.state, id)).toBeNull();
    expect(ringLabel(ringOf(s.state, c4)!, ' + ')).toBe('C2 + C4');
    // which curves are one edge goes by the type; the tick only says whether it is measured
    setCurveEdgeAngle(s, c2, false);
    expect([all()[1], measured()[1]]).toEqual(['C2+C4', 'C2+C4']);
    setCurveEdgeAngle(s, c4, false);
    expect([all()[1], measured()[1]]).toEqual(['C2+C4', 'C6+C9']);
  });

  it('a flake\'s edges; a generic specimen\'s, those whose edge angles are measured', () => {
    expect(projectOf('flake', [['edge', false], ['platform_outline', true], ['edge', false], ['retouch', false]]).all()).toEqual(['C1+C3', 'C2 closed']);
    const curves: Array<[string, boolean, boolean?]> = [['rim', false], ['rim', false, true], ['rim', false, true], ['neck', false, true], ['rim', true]];
    expect(projectOf('generic', curves).all()).toEqual(['C2+C3', 'C4', 'C5 closed']);
    expect(projectOf('generic', curves).measured()).toEqual(['C2+C3', 'C4']);
  });

  it('two edges run along the same line when their points are the same ones', () => {
    const { s, ids } = projectOf('core', [['core_edge', false], ['core_edge', false]]);
    const now = ringOf(s.state, ids[0])!, again = structuredClone(now);
    expect(sameLine(now, again)).toBe(true);
    expect(sameLine(now, { ...again, closed: true })).toBe(false);
    expect(sameLine(now, { ...again, curves: again.curves.slice(1) })).toBe(false);
    again.curves[1].points[2][1] += 1e-9;
    expect(sameLine(now, again)).toBe(false);
  });
});

describe('a symmetry reference on an edge of open curves', () => {
  const three = (type: string, measured?: boolean) => {
    const p = projectOf('core', [[type, false, measured], ['scar_boundary', false], [type, false, measured]]);
    const ref = addSymmetry(p.s, { kind: 'curve', curveId: p.ids[0] }, [0, 0, 1]);
    const source = () => p.s.state.symmetry.find((x) => x.id === ref.id)!;
    return { ...p, holds: () => (source().source as { curveId: string }).curveId, code: () => symmetrySourceCode(source(), p.s.state).id, ring: () => symmetryRing(source(), p.s.state)?.curves.map((c) => c.label) ?? null };
  };

  it('says all of its curves, whichever of them it holds', () => {
    const { s, ids, code, ring } = three('core_edge');
    expect([code(), ring()]).toEqual(['C1+C3', ['C1', 'C3']]);
    const other = addSymmetry(s, { kind: 'curve', curveId: ids[2] }, [0, 0, 1]);
    expect(symmetrySourceCode(other, s.state)).toEqual({ kind: 'curve', id: 'C1+C3' });
    // drawn on: the edge has one more
    addCurve(s, { anchors: POINTS, points: POINTS, anchorIndex: [0, 1, 2], closed: false, attributes: { type: 'core_edge' } });
    expect(code()).toBe('C1+C3+C4');
  });

  it('goes on with another of them when its own is deleted, made another type or, one of a type of the user\'s, no longer measured; one undo step', () => {
    const cases: Array<[type: string, measured: boolean | undefined, (s: ProjectStore, id: string) => void]> = [
      ['core_edge', undefined, deleteCurve],
      ['core_edge', undefined, (s, id) => setCurveAttribute(s, id, 'type', 'scar_boundary')],
      ['my edge', true, (s, id) => setCurveEdgeAngle(s, id, false)],
    ];
    for (const [type, measured, change] of cases) {
      const { s, ids, holds, code } = three(type, measured);
      change(s, ids[0]);
      expect([holds(), code()]).toEqual([ids[2], 'C3']);
      s.history.undo();
      expect([holds(), code()]).toEqual([ids[0], 'C1+C3']);
      s.history.redo();
      expect([holds(), code()]).toEqual([ids[2], 'C3']);
      // the last one of the edge: there is none to go on with
      change(s, ids[2]);
      expect(holds()).toBe(ids[2]);
      expect(symmetryRing(s.state.symmetry[0], s.state)).toBeNull();
    }
  });

  it('stays with its curve while that one is a piece of the edge, or an edge by itself', () => {
    const { s, ids, holds, ring } = three('core_edge');
    setCurveEdgeAngle(s, ids[0], false);
    expect([holds(), ring()]).toEqual([ids[0], ['C1', 'C3']]);
    deleteCurve(s, ids[2]);
    expect([holds(), ring()]).toEqual([ids[0], ['C1']]);
  });
});
