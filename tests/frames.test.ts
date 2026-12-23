import { describe, expect, it } from 'vitest';
import { emptyCorrections } from '../src/compute/configuration';
import { NORMAL_FRAME } from '../src/compute/normalFrame';
import { applyDefaultFrame, checkFrame, setConfigRole, setSpecimenType, updateSpecimen, wantsDefaultFrame } from '../src/core/actions';
import { CONFIG_FACES, CONFIG_ROLES } from '../src/core/fields';
import { checkedWhenSet, facedByConvexity, frameAxes, frameMatrix, modelFileFrame, rotateFrameAbout } from '../src/core/frame';
import { parseDefaultFrame, parseProjectFile, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { withAnnotator } from '../src/io/batch';
import { FRAME_COLUMNS, framesCsv } from '../src/io/csv';
import { classify, DEFAULT_FRAME_FILE } from '../src/io/workspace';

const COLUMNS = ['specimen_id', 'source', 'x_axis_x', 'x_axis_y', 'x_axis_z', 'y_axis_x', 'y_axis_y', 'y_axis_z', 'z_axis_x', 'z_axis_y', 'z_axis_z', 'origin_x', 'origin_y', 'origin_z', 'length', 'width', 'thickness', 'unit', 'checked'];

function storeWith(patch: Parameters<typeof updateSpecimen>[1]): ProjectStore {
  const s = new ProjectStore(emptyProject());
  updateSpecimen(s, { id: 'K1', type: 'core', ...patch });
  return s;
}

/** A frame lying askew, its origin off the model's. */
const ORIGIN: Vec3 = [112.5, -40.25, 903.125];
const ASKEW = rotateFrameAbout(rotateFrameAbout(modelFileFrame(ORIGIN), 'x', 33), 'y', -71.3);
const rounded = (m: number[]) => m.map((x) => Math.round(x * 1e9) / 1e9);

describe('frames.csv', () => {
  it('has the axes and the origin, so that specimen = R · (p − origin)', () => {
    const s = storeWith({ frame: { matrix: rounded(ASKEW), source: 'normals; turned', checked: false } });
    const [head, row, ...rest] = framesCsv(s.state, null, { excelBom: false }).split('\n');
    expect(rest).toEqual(['']);
    expect(head.split(',')).toEqual(COLUMNS);
    expect(['specimen_id', ...FRAME_COLUMNS]).toEqual(COLUMNS);
    const cells = row.split(',');
    expect(cells.slice(0, 2)).toEqual(['K1', 'normals; turned']);
    const n = cells.slice(2, 14).map(Number);
    const R = [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)], o = n.slice(9);
    // (its size not measured here)
    expect(cells.slice(14)).toEqual(['', '', '', 'mm', '0']);
    for (let i = 0; i < 3; i++) {
      expect(Math.hypot(...R[i])).toBeCloseTo(1, 8);
      expect(o[i]).toBeCloseTo(ORIGIN[i], 5);
    }
    // a point to the specimen frame by the file, as by the matrix, and back
    for (const p of [[110, -38, 900], [0, 0, 0], [131.25, -55.5, 911.75]] as Vec3[]) {
      const q = R.map((r) => r[0] * (p[0] - o[0]) + r[1] * (p[1] - o[1]) + r[2] * (p[2] - o[2]));
      for (let i = 0; i < 3; i++) {
        expect(q[i]).toBeCloseTo(ASKEW[4 * i] * p[0] + ASKEW[4 * i + 1] * p[1] + ASKEW[4 * i + 2] * p[2] + ASKEW[4 * i + 3], 4);
        expect(R[0][i] * q[0] + R[1][i] * q[1] + R[2][i] * q[2] + o[i]).toBeCloseTo(p[i], 5);
      }
    }
  });

  it('keeps the row of a specimen without a frame, its source and numbers empty', () => {
    const text = framesCsv(storeWith({ annotator: 'Li' }).state, null, { excelBom: false });
    expect(text).toBe(`${COLUMNS.join(',')}\nK1${','.repeat(18)}\n`);
    // in a folder's summary the annotator comes after the specimen
    expect(withAnnotator(text, 'Li').split('\n').slice(0, 2).map((l) => l.split(',').slice(0, 3))).toEqual([['specimen_id', 'annotator', 'source'], ['K1', 'Li', '']]);
  });
});

describe('the default frame of a folder', () => {
  const frame = { matrix: modelFileFrame([1, 2, 3]), source: 'model', checked: false };

  it('is given once to a core or generic specimen without a frame, and stays noted', () => {
    for (const type of ['core', 'generic'] as const) {
      const s = storeWith({ type });
      expect(wantsDefaultFrame(s.state)).toBe(true);
      expect(applyDefaultFrame(s, frame)).toBe(true);
      expect(s.state.specimen).toMatchObject({ frame, defaultFrameApplied: true });
      // cleared by the user: not given again; nor is it after undoing it, in this session or from the file
      updateSpecimen(s, { frame: null }, false);
      expect(wantsDefaultFrame(s.state)).toBe(false);
      s.history.undo();
      s.history.undo();
      expect(s.state.specimen.frame).toBeNull();
      expect(applyDefaultFrame(s, frame)).toBe(false);
      const read = parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, '0'))));
      expect(read.specimen.defaultFrameApplied).toBe(true);
      expect(wantsDefaultFrame(read)).toBe(false);
    }
  });

  it('leaves a flake, a specimen with a frame, and corrections by face alone', () => {
    const flake = storeWith({});
    setSpecimenType(flake, 'flake');
    expect(wantsDefaultFrame(flake.state)).toBe(false);
    const mine = { matrix: ASKEW, source: 'view', checked: true };
    const set = storeWith({ frame: mine });
    expect(applyDefaultFrame(set, frame)).toBe(false);
    expect(set.state.specimen.frame).toEqual(mine);
    const corrected = storeWith({});
    setConfigRole(corrected, CONFIG_FACES[0], CONFIG_ROLES[0]);
    expect(corrected.state.configuration).not.toEqual(emptyCorrections());
    expect(wantsDefaultFrame(corrected.state)).toBe(false);
  });

  it('is kept in a file of the folder that is neither model nor project', () => {
    expect(DEFAULT_FRAME_FILE).toBe('LithicAnalyst/default-frame.json');
    expect(classify(DEFAULT_FRAME_FILE)).toBeNull();
    expect(parseDefaultFrame({ source: 'normals' })).toBe('normals');
    expect(parseDefaultFrame({ source: 'model' })).toBe('model');
    expect(parseDefaultFrame({ source: 'vertices' })).toBe('vertices');
    for (const x of [null, {}, { source: 'view' }, 'model']) expect(parseDefaultFrame(x)).toBe('none');
  });
});

describe('a frame by the surface normals in the project file', () => {
  it('keeps which centroid was used and the parameters', () => {
    const normals = { centroid: 'surface' as const, parameters: { ...NORMAL_FRAME } };
    const s = storeWith({ frame: { matrix: frameMatrix(frameAxes(ASKEW)), source: 'normals', checked: false, normals } });
    const read = parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, '0'))));
    expect(read.specimen.frame?.normals).toEqual(normals);
    // a file from before: none
    const before = JSON.parse(JSON.stringify(serializeProject(s.state, '0')));
    delete before.specimen.frame.normals;
    expect(parseProjectFile(before).specimen.frame).not.toHaveProperty('normals');
    expect(parseProjectFile(before).specimen).not.toHaveProperty('defaultFrameApplied');
  });
});

describe('whether someone has looked at a frame', () => {
  it('one set by hand is right as it is set, one made by a computation is not before it is looked at', () => {
    for (const source of ['view', 'view; turned', 'view; vertical:S1', 'plane:P1', 'plane:P1; vertical:S2', 'technological_axis', 'technological_axis; turned']) expect(checkedWhenSet(source)).toBe(true);
    for (const source of ['normals', 'normals; turned', 'vertices', 'vertices; turned', 'model', 'model; vertical:S1']) expect(checkedWhenSet(source)).toBe(false);
    // which have something to go by
    expect(['normals', 'normals; turned', 'vertices', 'model', 'view', 'plane:P1', 'technological_axis'].filter(facedByConvexity)).toEqual(['normals', 'normals; turned', 'vertices']);
  });

  it('a project file of before has no mark: it goes by the source; one that has it keeps it', () => {
    const file = (frame: Record<string, unknown>) => {
      const p = JSON.parse(JSON.stringify(serializeProject(storeWith({}).state, '0.2.0')));
      p.specimen.frame = frame;
      return parseProjectFile(p).specimen.frame;
    };
    const matrix = rounded(ASKEW);
    for (const [source, checked] of [['view', true], ['plane:P1; vertical:S1', true], ['technological_axis', true], ['technical_axis', true], ['normals', false], ['normals; turned', false], ['vertices', false], ['model', false], ['something of later', true]] as const) expect(file({ matrix, source })).toMatchObject({ checked });
    expect(file({ matrix, source: 'normals', checked: true })).toMatchObject({ checked: true });
    expect(file({ matrix, source: 'view', checked: false })).toMatchObject({ checked: false });
    // written and read again: the same
    const s = storeWith({ frame: { matrix, source: 'normals', checked: true } });
    expect(parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')))).specimen.frame).toEqual(s.state.specimen.frame);
  });

  it('is said in one step that can be undone; the corrections by face stay', () => {
    const s = storeWith({ frame: { matrix: rounded(ASKEW), source: 'normals', checked: false } });
    setConfigRole(s, CONFIG_FACES[0], CONFIG_ROLES[0]);
    const corrected = structuredClone(s.state.configuration);
    expect(checkFrame(s)).toBe(true);
    expect(s.state.specimen.frame).toEqual({ matrix: rounded(ASKEW), source: 'normals', checked: true });
    expect(s.state.configuration).toEqual(corrected);
    // nothing more to say: no step
    expect(checkFrame(s)).toBe(false);
    s.history.undo();
    expect(s.state.specimen.frame!.checked).toBe(false);
    expect(s.state.configuration).toEqual(corrected);
    s.history.redo();
    expect(s.state.specimen.frame!.checked).toBe(true);
    expect(checkFrame(storeWith({}))).toBe(false);
  });
});
