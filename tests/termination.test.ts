import { describe, expect, it } from 'vitest';
import { addRegion, addScarVector, fillTerminations, importScars, setRegionType, setScarAttribute } from '../src/core/actions';
import { terminationOpen } from '../src/core/fields';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import { ProjectStore } from '../src/core/store';
import type { ImportRecord } from '../src/core/types';

/** What the termination starts at (`feather`, 34w), and the ones older files left empty. */

const vector = (y: number) => ({ start: [0, y, 0] as [number, number, number], end: [10, y, 0] as [number, number, number], startNormal: [0, 0, 1] as [number, number, number], endNormal: [0, 0, 1] as [number, number, number] });

const record: Omit<ImportRecord, 'arrows' | 'review' | 'date' | 'parameters'> = {
  kind: 'iges-scars',
  file: 'stone01.igs',
  sha256: 'ab'.repeat(32),
  unitsFlag: 10,
  unitsName: 'CM',
  scale: 1,
  transform: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  pairs: [],
  residual: { median: 0.01, p90: 0.02, max: 0.5 },
};

const terminations = (s: ProjectStore) => s.state.scars.map((x) => x.attributes.termination);
const reopened = (s: ProjectStore, change: (scars: Array<{ attributes: Record<string, unknown> }>) => void) => {
  const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
  change(file.annotations.scars);
  return parseProjectFile(file);
};

describe('the termination of a new scar', () => {
  it('is a feather, drawn, imported or made by a region', () => {
    const s = new ProjectStore();
    addScarVector(s, vector(0));
    importScars(s, [{ start: [0, 5, 0], end: [3, 5, 0], normal: [0, 0, 1], review: false }], record);
    addRegion(s, [0, 9, 0], 'scar', null);
    const r = addRegion(s, [0, 15, 0], 'cortex', null);
    setRegionType(s, r.id, 'scar', null);
    expect(terminations(s)).toEqual(['feather', 'feather', 'feather', 'feather']);
    // in the file as it is on the screen
    expect(JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0'))).annotations.scars.map((x: { attributes: { termination: string } }) => x.attributes.termination)).toEqual(terminations(s));
  });

  it('stays empty in a file that has none, null or no key, and in the file saved from it', () => {
    const s = new ProjectStore();
    for (const y of [0, 5, 10, 15]) addScarVector(s, vector(y));
    const first = reopened(s, (scars) => {
      scars[0].attributes.termination = null;
      delete scars[1].attributes.termination;
      // the completeness says there is none, and the file does not: not a feather either
      scars[2].attributes.completeness = 'both_missing';
      delete scars[2].attributes.termination;
    });
    expect(first.scars.map((x) => x.attributes.termination)).toEqual([null, null, null, 'feather']);
    const saved = JSON.parse(JSON.stringify(serializeProject(first, '0.2.0')));
    expect(saved.annotations.scars.map((x: { attributes: { termination: unknown } }) => x.attributes.termination)).toEqual([null, null, null, 'feather']);
    expect(parseProjectFile(saved).scars).toEqual(first.scars);
  });
});

describe('filling in the terminations left empty', () => {
  it('sets a feather where there is an arrow and a termination, NA where it is missing, and nothing else; one step', () => {
    const s = new ProjectStore();
    for (const y of [0, 5, 10, 15, 20]) addScarVector(s, vector(y));
    addRegion(s, [0, 25, 0], 'scar', null);
    addRegion(s, [0, 30, 0], 'scar', null);
    const old = reopened(s, (scars) => {
      // S1, S2: empty · S3: hinge · S4: missing, empty · S5: missing, NA · S6: a region alone, empty · S7: the same, missing
      scars[0].attributes.termination = null;
      delete scars[1].attributes.termination;
      scars[2].attributes.termination = 'hinge';
      Object.assign(scars[3].attributes, { completeness: 'point_truncated', termination: null });
      Object.assign(scars[4].attributes, { completeness: 'both_missing', termination: 'na' });
      scars[5].attributes.termination = null;
      Object.assign(scars[6].attributes, { completeness: 'bulb_truncated', termination: null });
    });
    s.reset(old);
    const before = structuredClone(s.state);
    expect(s.state.scars.map(terminationOpen)).toEqual([true, true, false, false, false, false, false]);
    const told: string[][] = [];
    s.subscribe((c) => told.push(c.kind === 'scars' ? [...(c.ids ?? [])] : [c.kind]));
    fillTerminations(s);
    expect(terminations(s)).toEqual(['feather', 'feather', 'hinge', 'na', 'na', null, 'na']);
    expect(s.state.scars.some(terminationOpen)).toBe(false);
    // the ones changed, told of once; nothing else about them, and nothing about the others
    expect(told).toEqual([[0, 1, 3, 6].map((i) => before.scars[i].id)]);
    s.state.scars.forEach((x, i) => {
      const was = before.scars[i];
      const changed = [0, 1, 3, 6].includes(i);
      expect(x).toEqual(changed ? { ...was, attributes: { ...was.attributes, termination: terminations(s)[i] }, modifiedAt: x.modifiedAt } : was);
    });
    s.history.undo();
    expect(s.state.scars).toEqual(before.scars);
    expect(s.history.canUndo).toBe(false);
    s.history.redo();
    expect(terminations(s)).toEqual(['feather', 'feather', 'hinge', 'na', 'na', null, 'na']);
  });

  it('does nothing where none is open', () => {
    const s = new ProjectStore();
    const a = addScarVector(s, vector(0));
    setScarAttribute(s, a.id, 'completeness', 'both_missing');
    s.reset(reopened(s, (scars) => (scars[0].attributes.termination = null)));
    fillTerminations(s);
    expect(terminations(s)).toEqual([null]);
    expect(s.history.canUndo).toBe(false);
  });
});
