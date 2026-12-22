import { describe, expect, it } from 'vitest';
import { FLAKE_PROXIMAL_COLUMNS, morphDimensions } from '../src/compute/flake';
import { buildEdges, meshTopology, signedVolume } from '../src/compute/meshGeometry';
import { polylineEdges, regionsSteps } from '../src/compute/regions';
import { retouchSections, type RetouchPiece } from '../src/compute/retouchAngle';
import {
  chordDepth,
  ERP_MAX_FILLED_SHARE,
  FACE_DORSAL,
  FACE_NONE,
  FACE_VENTRAL,
  fillGaps,
  gapsReason,
  RECESSION_MAX_SIZES,
  retouchIndices,
  RETOUCH_INDEX_PARAMETERS,
  segmentFrame,
  stationFits,
  type RetouchCurve,
  type RetouchIndexResult,
} from '../src/compute/retouchIndex';
import { specimenSize } from '../src/compute/sampling';
import { workingEdgeDetails } from '../src/compute/workingEdge';
import { runSync } from '../src/compute/steps';
import { setRetouchAxis, setRetouchFlip } from '../src/core/actions';
import { frameMatrix } from '../src/core/frame';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import { defaultRetouchSettings, ORIGINAL_FIT_DEFAULT_PCT, retouchSettingsOf, type RetouchSettings, type Vec3 } from '../src/core/types';
import { batchOutputs, batchSpecimen } from '../src/io/batch';
import { flakesCsv, invasivenessCsv, RETOUCH_FLAKE_COLUMNS, retouchRegionsCsv, retouchStationsCsv } from '../src/io/csv';
import { domeAt, heightAt, mapped, retouchPrism, rigid, sectionPrism, SEGMENTS, steppedTool, type Mesh, type RetouchPrismKind } from './meshes';

const near = (value: number | null, expected: number, share = 0.01) => {
  expect(value).not.toBeNull();
  expect(Math.abs(value! - expected)).toBeLessThanOrEqual(Math.abs(expected) * share);
};
const nearAbs = (value: number | null, expected: number, within: number) => {
  expect(value).not.toBeNull();
  expect(Math.abs(value! - expected)).toBeLessThanOrEqual(within);
};

function meanEdgeOf(m: Mesh): number {
  const e = buildEdges(m.index, m.positions.length / 3);
  let s = 0;
  for (let i = 0; i < e.v0.length; i++) {
    const a = 3 * e.v0[i], b = 3 * e.v1[i];
    s += Math.hypot(m.positions[a] - m.positions[b], m.positions[a + 1] - m.positions[b + 1], m.positions[a + 2] - m.positions[b + 2]);
  }
  return s / e.v0.length;
}

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Everything from the labelled triangles: `faceOf`, `pieceOf` and the pieces in a layer given directly. */
function run(
  m: Mesh,
  edge: readonly Vec3[],
  closed: boolean,
  faceOf: ArrayLike<number>,
  pieceOf: ArrayLike<number>,
  pieces: ReadonlyMap<number, RetouchPiece>,
  opts: { fitPct?: number; matrix?: readonly number[] | null; settings?: Partial<RetouchSettings>; unit?: string; volume?: number | null; specimenFrame?: readonly number[] | null } = {},
): RetouchIndexResult {
  const meanEdge = meanEdgeOf(m);
  const unit = opts.unit ?? 'mm';
  const sec = pieces.size ? retouchSections({ positions: m.positions, index: m.index, points: edge, closed, unit, meanEdge, pieceOfFace: pieceOf, pieces }) : null;
  const curves: RetouchCurve[] = [{ curveId: 'C1', closed, length: sec?.length ?? 0, stations: sec?.result.stations ?? [], sections: sec?.sections ?? [] }];
  const matrix = opts.matrix === undefined ? null : opts.matrix;
  const settings = { ...defaultRetouchSettings(), ...opts.settings };
  const frame = segmentFrame({ positions: m.positions, index: m.index, faceOf, settings, matrix, morph: matrix ? null : morphDimensions(m.positions), specimenFrame: opts.specimenFrame ?? null });
  const volume = opts.volume === undefined ? Math.abs(signedVolume(m.positions, m.index)) : opts.volume;
  return retouchIndices({ positions: m.positions, index: m.index, faceOf, pieceOfFace: pieceOf, pieces, curves, unit, meanEdge, volume, fitPct: opts.fitPct ?? ORIGINAL_FIT_DEFAULT_PCT, frame });
}

// ------------------------------------------------------------ T7

const prismEdge = (): Vec3[] => Array.from({ length: 61 }, (_, i) => [4, 5 + i / 2, 0]);

/** T7's faces and regions by the side of the polygon each triangle lies on. `m`: the prism, or it bent. */
function labelled(kind: RetouchPrismKind, m: Mesh & { side: Array<string | null> } = retouchPrism(kind)) {
  const faceOf = new Uint8Array(m.side.length);
  const pieceOf = new Uint32Array(m.side.length);
  m.side.forEach((s, t) => {
    if (s === 'AR' || s === 'RC' || s === 'CF' || s === 'AC') faceOf[t] = FACE_DORSAL;
    else if (s === 'FA' || s === 'FCv' || s === 'CvRv' || s === 'RvA' || s === 'FRv') faceOf[t] = FACE_VENTRAL;
    else faceOf[t] = FACE_NONE;
    pieceOf[t] = s === 'AR' ? 1 : s === 'RvA' ? 2 : 0;
  });
  const pieces = new Map<number, RetouchPiece>();
  if (kind !== 'inverse') pieces.set(1, { region: 'R1', layer: 1 });
  if (kind === 'bifacial' || kind === 'inverse') pieces.set(2, { region: 'R2', layer: 1 });
  return { m, faceOf, pieceOf, pieces };
}

function prism(kind: RetouchPrismKind, opts: Parameters<typeof run>[6] = {}): RetouchIndexResult {
  const { m, faceOf, pieceOf, pieces } = labelled(kind);
  return run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity, ...opts });
}

describe('T7, the retouch prism', () => {
  const UNI = { D: Math.hypot(4, 8 * Math.tan(Math.PI / 6)), area: 9.2376, angle: 30, e: 4, t: 4.6188, T: 11.547 };

  it('is closed, with the known volume and number of stations', () => {
    const m = retouchPrism('unifacial');
    near(Math.abs(signedVolume(m.positions, m.index)), 8868.1);
    const top = meshTopology(m.index, m.positions.length / 3);
    expect(top.boundaryEdges).toBe(0);
    expect(top.nonManifoldEdges).toBe(0);
    expect(prism('unifacial').indices.stations.length).toBe(31);
  });

  const expectUnifacial = (r: RetouchIndexResult) => {
    const { indices: x, reasons } = r;
    expect(x.stations.length).toBe(31);
    for (const s of x.stations) {
      near(s.depth_dorsal, UNI.D);
      expect(s.depth_ventral).toBe(0);
      near(s.removed_area, UNI.area);
      expect(s.filled).toBe(false);
      nearAbs(s.original_angle_deg, UNI.angle, 0.5);
      near(s.recession, UNI.e);
      near(s.retouch_height, UNI.t);
      near(s.thickness, UNI.T);
      nearAbs(s.giur, 0.4, 0.005);
    }
    near(x.removed_volume, 277.13);
    nearAbs(x.erp, 0.0303, 0.005);
    near(x.erp, 277.13 / (277.13 + 8868.1));
    expect(x.erp_filled_share).toBe(0);
    nearAbs(x.giur, 0.4, 0.005);
    expect(x.giur_stations).toBe(31);
    expect(x.retouch_perimeter).toBeCloseTo(1, 9);
    expect(x.retouch_perimeter_dorsal).toBeCloseTo(1, 9);
    expect(x.retouch_perimeter_ventral).toBe(0);
    nearAbs(x.edge_curvature, 0, 0.005);
    near(x.edge_curvature_chord, 30);
    nearAbs(x.edge_curvature_depth, 0, 0.01);
    expect(x.axis).toBe('technological');
    expect(reasons).toEqual({});
  };

  it('unifacial at the default length, 15 % of its size: all the known answers', () => {
    const r = prism('unifacial');
    expectUnifacial(r);
    expect(r.indices.fitPct).toBe(15);
    // S is the cube root of 8868.1
    near(r.indices.fitLength, 0.15 * 20.699, 0.001);
    expect(r.indices.parameters).toBe(RETOUCH_INDEX_PARAMETERS);
    // the row of a station: where A lies on the plan
    const s = r.indices.stations[10];
    expect(s.position).toBeCloseTo(10, 6);
    expect(s.x).toBeCloseTo(4, 5);
    expect(s.y).toBeCloseTo(15, 5);
    // y 15 is in the second of five rows of 8 mm; x 4 is left of the middle, 22
    expect(s.segment).toBe(2);
  });

  it('a longer fit stops at the ridge: the same; longer still (more than a setting takes), too little of it is left', () => {
    expectUnifacial(prism('unifacial', { fitPct: 100 }));
    const r = prism('unifacial', { fitPct: 145 });
    expect(r.details.map((d) => d.reason)).toEqual(new Array(31).fill('no_original_surface'));
    expect(r.indices.removed_volume).toBeNull();
    expect(r.indices.erp).toBeNull();
    expect(r.reasons.removed_volume).toBe('too_many_gaps');
    expect(r.reasons.erp).toBe('too_many_gaps');
    expect(r.indices.erp_filled_share).toBe(1);
    // no station has a missing area to fill the others in from: empty, not 0, and gaps all the same
    expect(r.indices.stations.map((s) => [s.removed_area, s.filled, s.original_angle_deg, s.recession])).toEqual(new Array(31).fill([null, null, null, null]));
  });

  it('the same in any position', () => {
    const f = rigid([1, 2, 3], 40, [100, -50, 7]);
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial');
    const a = f([0, 0, 0]), minus = (p: Vec3): Vec3 => [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const matrix = frameMatrix({ origin: a, x: minus(f([1, 0, 0])), y: minus(f([0, 1, 0])), z: minus(f([0, 0, 1])) });
    expectUnifacial(run(mapped(m, f), prismEdge().map(f), false, faceOf, pieceOf, pieces, { matrix }));
  });

  it('bifacial: both sides from outside their retouch; no GIUR; both faces count in full', () => {
    const r = prism('bifacial');
    for (const s of r.indices.stations) {
      near(s.removed_area, 11.647);
      nearAbs(s.original_angle_deg, 40, 0.5);
      near(s.recession, 4);
      expect(s.giur).toBeNull();
    }
    expect(r.details.every((d) => d.giurReason === 'bifacial')).toBe(true);
    expect(r.indices.giur).toBeNull();
    expect(r.reasons.giur).toBe('no_unifacial_station');
    expect(r.indices.giur_stations).toBe(0);
    expect(r.indices.retouch_perimeter).toBeCloseTo(1, 9);
    expect(r.indices.retouch_perimeter_dorsal).toBeCloseTo(1, 9);
    expect(r.indices.retouch_perimeter_ventral).toBeCloseTo(1, 9);
  });

  it('flat: the two lines are parallel, and GIUR is 1', () => {
    const r = prism('flat');
    expect(r.details.map((d) => d.reason)).toEqual(new Array(31).fill('lines_do_not_meet'));
    expect(r.indices.removed_volume).toBeNull();
    expect(r.reasons.erp).toBe('too_many_gaps');
    for (const s of r.indices.stations) {
      near(s.retouch_height, 4.6188);
      near(s.thickness, 4.6188);
    }
    nearAbs(r.indices.giur, 1, 0.005);
  });

  it('inverse retouch: GIUR from the ventral line beyond it, the thickness over its inner end; it counts for that face', () => {
    const r = prism('inverse');
    expect(r.indices.stations.length).toBe(31);
    for (const s of r.indices.stations) {
      expect(s.depth_dorsal).toBe(0);
      near(s.depth_ventral, Math.hypot(4, 2));
      // the dorsal surface over x = 8 is at z = 3, the ventral line at z = −2; the top at z = 12
      near(s.retouch_height, 5);
      near(s.thickness, 14);
      nearAbs(s.giur, 5 / 14, 0.005);
      // the lines meet at (4 − 8/3, −2): a triangle on the ventral side
      near(s.removed_area, 20 / 3);
      near(s.recession, Math.hypot(8 / 3, 2));
    }
    expect(r.details.every((d) => d.giurReason === null)).toBe(true);
    nearAbs(r.indices.giur, 5 / 14, 0.005);
    expect(r.indices.giur_stations).toBe(31);
    expect(r.reasons.giur).toBeUndefined();
    expect(r.indices.retouch_perimeter_dorsal).toBe(0);
    expect(r.indices.retouch_perimeter_ventral).toBeCloseTo(1, 9);
    expect(r.indices.segments.map((s) => s.face)).toEqual(['ventral']);
  });

  it('dorsal stretches and inverse ones along one edge: each station by its own side, all in the mean', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial');
    // the same prism, with the faces the other way round on the far half of the edge
    const half = (t: number) => (m.positions[3 * m.index[3 * t] + 1] + m.positions[3 * m.index[3 * t + 1] + 1] + m.positions[3 * m.index[3 * t + 2] + 1]) / 3 > 20;
    const swapped = faceOf.map((f, t) => (half(t) ? (f === FACE_DORSAL ? FACE_VENTRAL : f === FACE_VENTRAL ? FACE_DORSAL : f) : f));
    const r = run(m, prismEdge(), false, swapped, pieceOf, pieces, { matrix: identity });
    const told = r.indices.stations.filter((s) => s.giur !== null);
    expect(told.some((s) => s.depth_dorsal! > 0)).toBe(true);
    expect(told.some((s) => s.depth_ventral! > 0)).toBe(true);
    expect(r.indices.giur_stations).toBe(told.length);
    nearAbs(r.indices.giur, told.reduce((a, s) => a + s.giur!, 0) / told.length, 1e-9);
  });

  it('retouch over the whole ventral side leaves no line to measure from', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('inverse');
    const whole = pieceOf.map((p, t) => (faceOf[t] === FACE_VENTRAL ? 2 : p));
    const r = run(m, prismEdge(), false, faceOf, whole, pieces, { matrix: identity });
    expect(r.details.every((d) => d.giurReason === 'no_original_surface')).toBe(true);
    expect(r.indices.giur).toBeNull();
    expect(r.reasons.giur).toBe('no_unifacial_station');
  });

  it('why values are empty', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial');
    // no unit: no stations
    const noUnit = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity, unit: '' });
    for (const k of ['removed_volume', 'erp', 'giur', 'retouch_perimeter', 'edge_curvature'] as const) expect(noUnit.reasons[k]).toBe('no_unit');
    // invasiveness asks for none
    expect(noUnit.indices.invasiveness).not.toBeNull();
    // faces not told
    const none = run(m, prismEdge(), false, new Uint8Array(faceOf.length), pieceOf, pieces, { matrix: identity });
    for (const k of ['removed_volume', 'erp', 'giur', 'invasiveness', 'invasiveness_continuous', 'retouch_perimeter_dorsal', 'retouch_perimeter_ventral'] as const) expect(none.reasons[k]).toBe('no_faces');
    expect(none.indices.retouch_perimeter).toBeCloseTo(1, 9);
    // a technological frame asked for, and none there
    const axisless = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: null, settings: { axis: 'technological' } });
    expect(axisless.indices.axis).toBeNull();
    expect(axisless.reasons.invasiveness).toBe('no_axis');
    expect(axisless.reasons.edge_curvature).toBe('no_axis');
    expect(axisless.indices.stations[0].segment).toBeNull();
    // a retouch region, not on the edge
    const away = new Uint32Array(pieceOf.length);
    m.side.forEach((s, t) => (away[t] = s === 'CF' ? 1 : 0));
    const off = run(m, prismEdge(), false, faceOf, away, pieces, { matrix: identity });
    for (const k of ['removed_volume', 'erp', 'giur', 'edge_curvature'] as const) expect(off.reasons[k]).toBe('no_retouch_on_edge');
    expect(off.indices.retouch_perimeter).toBe(0);
    expect(off.indices.invasiveness).toBeGreaterThan(0);
    // no edge
    const frame = segmentFrame({ positions: m.positions, index: m.index, faceOf, settings: defaultRetouchSettings(), matrix: identity, morph: null, specimenFrame: null });
    const notEdge = retouchIndices({ positions: m.positions, index: m.index, faceOf, pieceOfFace: pieceOf, pieces, curves: [], unit: 'mm', meanEdge: meanEdgeOf(m), volume: 1, fitPct: 15, frame });
    expect(notEdge.reasons.retouch_perimeter).toBe('no_edge');
    for (const k of ['removed_volume', 'erp', 'giur', 'edge_curvature'] as const) expect(notEdge.reasons[k]).toBe('no_retouch_on_edge');
    // the regions still give how far they reach
    expect(notEdge.indices.invasiveness).toBeGreaterThan(0);
  });

  it('no retouch region at all: not retouched', () => {
    const { m, faceOf, pieceOf } = labelled('unifacial');
    const r = run(m, prismEdge(), false, faceOf, pieceOf, new Map(), { matrix: identity });
    for (const k of ['removed_volume', 'erp', 'erp_filled_share', 'giur', 'giur_stations', 'invasiveness', 'invasiveness_continuous', 'retouch_perimeter', 'retouch_perimeter_dorsal', 'retouch_perimeter_ventral'] as const) expect(r.indices[k]).toBe(0);
    expect(r.indices.edge_curvature).toBeNull();
    expect(r.reasons.edge_curvature).toBe('no_retouch_on_edge');
    expect(r.indices.penetration.length).toBe(16);
    expect(r.indices.stations).toEqual([]);
  });
});

// ------------------------------------------------------------ the fitted length goes by the specimen's size

/** How near the original angle comes out at another size of the same flake (degrees), and its reduction (as a share of it). */
const ANGLE_TOLERANCE_DEG = 0.05;
const ERP_TOLERANCE_SHARE = 0.002;

/** T7 with its dorsal surface curved (steepest at the retouch), a little more so toward one end: what is fitted of it counts. */
const curvedPrism = (): Mesh & { side: Array<string | null> } => {
  const m = retouchPrism('unifacial');
  return { ...mapped(m, ([x, y, z]) => [x, y, x > 8 && x < 20.001 && z > 0 ? z - (0.008 + 0.0001 * y) * (x - 8) ** 2 : z]), side: m.side };
};

describe('the fitted length, in % of the specimen’s size', () => {
  it('is 15 % unless set', () => {
    expect(ORIGINAL_FIT_DEFAULT_PCT).toBe(15);
    expect(emptyProject().sampling.retouch_fit_pct).toBe(15);
  });

  it('ten times as large, the same flake: the same original angle at each station, the same ERP', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial', curvedPrism());
    const big = (p: Vec3): Vec3 => [10 * p[0], 10 * p[1], 10 * p[2]];
    const at = (pct: number) => [run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity, fitPct: pct }), run(mapped(m, big), prismEdge().map(big), false, faceOf, pieceOf, pieces, { matrix: identity, fitPct: pct })];
    for (const pct of [15, 30]) {
      const [small, large] = at(pct);
      expect(small.indices.stations.length).toBe(31);
      expect(large.indices.stations.length).toBe(301);
      near(large.indices.fitLength, 10 * small.indices.fitLength!, 1e-5);
      for (const s of small.indices.stations) {
        // a station every millimetre: the same place on the larger one is ten on
        const same = large.indices.stations[10 * s.station];
        expect(same.position).toBeCloseTo(10 * s.position, 6);
        nearAbs(same.original_angle_deg, s.original_angle_deg!, ANGLE_TOLERANCE_DEG);
        near(same.recession, 10 * s.recession!, 0.005);
      }
      near(large.indices.erp, small.indices.erp!, ERP_TOLERANCE_SHARE);
    }
    // the length does count on this surface: over twice as much of it, another angle, another ERP
    const [a] = at(15), [b] = at(30);
    expect(a.indices.stations[10].original_angle_deg! - b.indices.stations[10].original_angle_deg!).toBeGreaterThan(1);
    expect(Math.abs(b.indices.erp! / a.indices.erp! - 1)).toBeGreaterThan(20 * ERP_TOLERANCE_SHARE);
  });

  it('a mesh that is not closed has no size: what goes by the length is empty, and says so; the rest is there', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial');
    const closed = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity });
    const open = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity, volume: null });
    for (const k of ['removed_volume', 'erp', 'erp_filled_share'] as const) {
      expect(open.indices[k], k).toBeNull();
      expect(open.reasons[k], k).toBe('mesh_open');
    }
    expect(open.indices.fitPct).toBe(15);
    expect(open.indices.fitLength).toBeNull();
    expect(open.indices.stations.length).toBe(31);
    for (const s of open.indices.stations) expect([s.original_angle_deg, s.recession, s.removed_area, s.filled]).toEqual([null, null, null, null]);
    expect(new Set(open.details.map((d) => d.reason))).toEqual(new Set(['mesh_open']));
    for (const k of ['giur', 'giur_stations', 'invasiveness', 'invasiveness_continuous', 'retouch_perimeter', 'retouch_perimeter_dorsal', 'retouch_perimeter_ventral', 'edge_curvature', 'edge_curvature_chord', 'edge_curvature_depth'] as const) {
      expect(open.indices[k], k).not.toBeNull();
      expect(open.indices[k], k).toBe(closed.indices[k]);
    }
    expect(Object.keys(open.reasons).sort()).toEqual(['erp', 'erp_filled_share', 'removed_volume']);
  });

  it('the stretches a length would be fitted to are the ones it is fitted to', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial', curvedPrism());
    const meanEdge = meanEdgeOf(m);
    const sec = retouchSections({ positions: m.positions, index: m.index, points: prismEdge(), closed: false, unit: 'mm', meanEdge, pieceOfFace: pieceOf, pieces })!.sections[12]!;
    const S = specimenSize(Math.abs(signedVolume(m.positions, m.index)))!;
    for (const pct of [15, 60]) {
      const fitted = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity, fitPct: pct }).details[12].surface!.fits;
      const typed = stationFits(sec, faceOf, pieceOf, pieces, meanEdge, (pct / 100) * S)!;
      expect(typed).toEqual(fitted);
      // on the dorsal side from the end of the retouch, on the ventral side from the edge
      expect(typed.map((f) => f.from).sort((a, b) => a - b)[0]).toBe(0);
    }
    // none where too little is left of a side, nor without retouch
    expect(stationFits(sec, faceOf, pieceOf, pieces, meanEdge, 1.45 * S)).toBeNull();
    expect(stationFits({ ...sec, runs: [[], []] }, faceOf, pieceOf, pieces, meanEdge, 0.15 * S)).toBeNull();
    // nor where the faces are not told
    expect(stationFits(sec, new Uint8Array(faceOf.length), pieceOf, pieces, meanEdge, 0.15 * S)).toBeNull();
  });
});

// ------------------------------------------------------------ two faces nearly parallel

/** T7 with its dorsal surface flattened beyond the retouch by `flat(y)`, a share of its slope: at 0.3 its line meets the ventral face 22.7 mm from the edge (S is under 21), at 0 not at all. */
const flattened = (flat: (y: number) => number): Mesh & { side: Array<string | null> } => {
  const m = retouchPrism('unifacial');
  const R = 8 * Math.tan(Math.PI / 6);
  return { ...mapped(m, ([x, y, z]) => [x, y, z > R ? R + (z - R) * flat(y) : z]), side: m.side };
};
/** The stations (5 mm on along the prism, one a millimetre) from `a` to `b`. */
const stations = (a: number, b: number) => (y: number) => y > a + 5 - 0.1 && y < b + 5 + 0.1;

describe('the two faces nearly parallel: no original edge', () => {
  it('a line that meets the other just nearer than one size of the specimen from the edge counts, one just further does not', () => {
    expect(RECESSION_MAX_SIZES).toBe(1);
    expect(RETOUCH_INDEX_PARAMETERS.RECESSION_MAX_SIZES).toBe(1);
    const slope = Math.tan((10 * Math.PI) / 180);
    // the dorsal surface's plane meets the ventral face at x = 0, `e` from the edge
    const at = (e: number) => {
      const { m, faceOf, pieceOf, pieces } = labelled('unifacial', sectionPrism({ A: [e, 0], R: [e + 4, (e + 4) * slope], C: [e + 24, (e + 24) * slope], F: [e + 30, 0] }));
      const S = specimenSize(Math.abs(signedVolume(m.positions, m.index)))!;
      return { r: run(m, prismEdge().map(([, y, z]): Vec3 => [e, y, z]), false, faceOf, pieceOf, pieces, { matrix: identity }), share: e / S, e };
    };
    const near1 = at(17.5), beyond = at(18.1);
    expect(near1.share).toBeGreaterThan(0.97);
    expect(near1.share).toBeLessThan(1);
    expect(beyond.share).toBeGreaterThan(1);
    expect(beyond.share).toBeLessThan(1.03);
    for (const s of near1.r.indices.stations) {
      near(s.recession, near1.e);
      nearAbs(s.original_angle_deg, 10, 0.1);
    }
    expect(near1.r.indices.erp).toBeGreaterThan(0);
    expect(near1.r.indices.erp_filled_share).toBe(0);
    expect(near1.r.reasons).toEqual({});
    expect(new Set(beyond.r.details.map((d) => d.reason))).toEqual(new Set(['edge_too_far']));
    for (const s of beyond.r.indices.stations) expect([s.recession, s.original_angle_deg, s.removed_area, s.filled]).toEqual([null, null, null, null]);
    expect([beyond.r.indices.erp, beyond.r.indices.removed_volume, beyond.r.indices.erp_filled_share]).toEqual([null, null, 1]);
    expect([beyond.r.reasons.erp, beyond.r.reasons.removed_volume]).toEqual(['edge_too_far', 'edge_too_far']);
    // what does not go by the original edge stays
    expect(beyond.r.indices.giur).toBeGreaterThan(0);
  });

  it('at a few stations only: their missing area by the stations on either side', () => {
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial', flattened((y) => (stations(14, 16)(y) ? 0.3 : 1)));
    const r = run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity });
    expect(r.details.filter((d) => d.reason).map((d) => [d.station, d.reason])).toEqual([14, 15, 16].map((k) => [k, 'edge_too_far']));
    for (const s of r.indices.stations) {
      const gone = s.station >= 14 && s.station <= 16;
      expect(s.filled).toBe(gone);
      expect(s.recession === null).toBe(gone);
      expect(s.original_angle_deg === null).toBe(gone);
      near(s.removed_area, 9.2376);
    }
    expect(r.indices.erp_filled_share).toBeCloseTo(3 / 31, 9);
    near(r.indices.removed_volume, 277.13);
    expect(r.indices.erp).toBeGreaterThan(0);
    expect(r.reasons).toEqual({});
  });

  it('on a whole curve: nothing to fill them in from, so they stay empty and count as gaps; the other curve keeps its own', () => {
    // the first 6 stations' 5 mm of the prism are one curve, all out of reach, the rest from 7 mm on another
    const { m, faceOf, pieceOf, pieces } = labelled('unifacial', flattened((y) => (stations(0, 5)(y) ? 0.3 : 1)));
    const meanEdge = meanEdgeOf(m), volume = Math.abs(signedVolume(m.positions, m.index));
    const curves = [prismEdge().slice(0, 11), prismEdge().slice(14)].map((edge, i): RetouchCurve => {
      const sec = retouchSections({ positions: m.positions, index: m.index, points: edge, closed: false, unit: 'mm', meanEdge, pieceOfFace: pieceOf, pieces })!;
      return { curveId: `C${i + 1}`, closed: false, length: sec.length, stations: sec.result.stations, sections: sec.sections };
    });
    const frame = segmentFrame({ positions: m.positions, index: m.index, faceOf, settings: defaultRetouchSettings(), matrix: identity, morph: null, specimenFrame: null });
    const r = retouchIndices({ positions: m.positions, index: m.index, faceOf, pieceOfFace: pieceOf, pieces, curves, unit: 'mm', meanEdge, volume, fitPct: ORIGINAL_FIT_DEFAULT_PCT, frame });
    const [first, second] = ['C1', 'C2'].map((id) => r.indices.stations.filter((s) => s.curveId === id));
    expect(first.map((s) => [s.removed_area, s.filled])).toEqual(new Array(6).fill([null, null]));
    expect(second.length).toBe(24);
    for (const s of second) {
      near(s.removed_area, 9.2376);
      expect(s.filled).toBe(false);
    }
    expect(r.indices.erp_filled_share).toBeCloseTo(6 / 30, 9);
    near(r.indices.removed_volume, 23 * 9.2376);
    // in the file: neither an area nor whether it is filled in
    const state = structuredClone(emptyProject());
    state.curves = curves.map((c) => ({ id: c.curveId, label: c.curveId })) as typeof state.curves;
    const rows = retouchStationsCsv(state, r.indices, { excelBom: false }).trim().split('\n').slice(1).map((l) => l.split(','));
    expect(rows.slice(0, 6).map((c) => c.slice(9, 11))).toEqual(new Array(6).fill(['', '']));
    expect(rows[6].slice(9, 11)).toEqual([expect.stringMatching(/^9\.2/), 'false']);
    // a working edge's row takes them as gaps too
    const edges = workingEdgeDetails({ curves: curves.map((c, i) => ({ id: c.curveId, points: [prismEdge().slice(0, 11), prismEdge().slice(14)][i], closed: false, stations: c.stations })), edges: [], unit: 'mm', retouch: r, volume });
    expect(edges.map((d) => [d.row.erp_filled_share, d.row.erp === null])).toEqual([[1, true], [0, false]]);
  });

  it('too many to fill in: out of reach when half of them or more are, else the gaps', () => {
    const at = (far: number, parallel: number) => {
      const { m, faceOf, pieceOf, pieces } = labelled('unifacial', flattened((y) => (stations(4, 4 + far - 1)(y) ? 0.3 : stations(16, 16 + parallel - 1)(y) ? 0 : 1)));
      return run(m, prismEdge(), false, faceOf, pieceOf, pieces, { matrix: identity });
    };
    const mostlyFar = at(7, 2), mostlyParallel = at(2, 7);
    for (const r of [mostlyFar, mostlyParallel]) {
      expect(r.indices.erp_filled_share).toBeCloseTo(9 / 31, 9);
      expect(9 / 31).toBeGreaterThan(ERP_MAX_FILLED_SHARE);
      expect([r.indices.erp, r.indices.removed_volume]).toEqual([null, null]);
    }
    expect([mostlyFar.reasons.erp, mostlyFar.reasons.removed_volume]).toEqual(['edge_too_far', 'edge_too_far']);
    expect([mostlyParallel.reasons.erp, mostlyParallel.reasons.removed_volume]).toEqual(['too_many_gaps', 'too_many_gaps']);
    expect([gapsReason(10, 5), gapsReason(10, 4), gapsReason(11, 5), gapsReason(1, 0)]).toEqual(['edge_too_far', 'too_many_gaps', 'too_many_gaps', 'too_many_gaps']);
  });
});

// ------------------------------------------------------------ the gaps

describe('gaps along a curve', () => {
  it('by the values on either side', () => {
    expect(fillGaps([1, null, 3])).toEqual([1, 2, 3]);
    expect(fillGaps([null, 2, 4])).toEqual([2, 2, 4]);
    expect(fillGaps([1, 2, null])).toEqual([1, 2, 2]);
  });
  it('round a closed curve', () => {
    expect(fillGaps([null, 2, null, 4], true)).toEqual([3, 2, 3, 4]);
  });
  it('by position, not by number', () => {
    expect(fillGaps([0, null, 10], false, [0, 1, 10])).toEqual([0, 1, 10]);
    // round a closed curve of length 10: from 8 past the start to 2
    expect(fillGaps([4, null, 8], true, [2, 5, 8], 10)).toEqual([4, 6, 8]);
    expect(fillGaps([null, 4, 8], true, [0, 2, 8], 10)).toEqual([6, 4, 8]);
  });
  it('none at all: they stay missing; one: that one', () => {
    expect(fillGaps([null, null])).toEqual([null, null]);
    expect(fillGaps([null, 5, null], true)).toEqual([5, 5, 5]);
  });
});

// ------------------------------------------------------------ the chord

describe('chord and depth', () => {
  const half: Array<[number, number]> = Array.from({ length: 181 }, (_, i) => [-30 * Math.cos((i * Math.PI) / 180), 30 * Math.sin((i * Math.PI) / 180)]);
  it('a half circle round its centre is convex', () => {
    const { chord, depth } = chordDepth(half, [0, 0]);
    expect(chord).toBeCloseTo(60, 6);
    expect(depth).toBeCloseTo(30, 6);
  });
  it('seen from beyond it, concave', () => {
    const { chord, depth } = chordDepth(half, [0, 50]);
    expect(chord).toBeCloseTo(60, 6);
    expect(depth).toBeCloseTo(-30, 6);
  });
  it('in either direction', () => {
    expect(chordDepth([...half].reverse(), [0, 0]).depth).toBeCloseTo(30, 6);
    expect(chordDepth([...half].reverse(), [0, 50]).depth).toBeCloseTo(-30, 6);
    expect(chordDepth([...half].reverse(), [0, -1]).depth).toBeCloseTo(30, 6);
  });
});

// ------------------------------------------------------------ invasiveness

/** A plate x in [−10, 10], y in [0, 40], z in [0, 2]: top and bottom in a 0.5 mm grid, a band round the side. */
function plate(): Mesh & { face: number[] } {
  const nx = 40, ny = 80;
  const pos: number[] = [];
  const v = (z: number, i: number, j: number) => z * (nx + 1) * (ny + 1) + j * (nx + 1) + i;
  for (const z of [0, 2]) for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pos.push(-10 + i / 2, j / 2, z);
  const index: number[] = [];
  const face: number[] = [];
  const tri = (a: number, b: number, c: number, f: number) => {
    index.push(a, b, c);
    face.push(f);
  };
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      tri(v(1, i, j), v(1, i + 1, j), v(1, i + 1, j + 1), FACE_DORSAL);
      tri(v(1, i, j), v(1, i + 1, j + 1), v(1, i, j + 1), FACE_DORSAL);
      tri(v(0, i, j), v(0, i + 1, j + 1), v(0, i + 1, j), FACE_VENTRAL);
      tri(v(0, i, j), v(0, i, j + 1), v(0, i + 1, j + 1), FACE_VENTRAL);
    }
  const rim: Array<[number, number]> = [];
  for (let i = 0; i < nx; i++) rim.push([i, 0]);
  for (let j = 0; j < ny; j++) rim.push([nx, j]);
  for (let i = nx; i > 0; i--) rim.push([i, ny]);
  for (let j = ny; j > 0; j--) rim.push([0, j]);
  rim.forEach(([i, j], k) => {
    const [a, b] = rim[(k + 1) % rim.length];
    tri(v(0, i, j), v(0, a, b), v(1, a, b), FACE_NONE);
    tri(v(0, i, j), v(1, a, b), v(1, i, j), FACE_NONE);
  });
  return { positions: new Float32Array(pos), index: new Uint32Array(index), face };
}

describe('invasiveness on a plate', () => {
  it('each segment by its reach; in the end rows the nearer of the end and the side', () => {
    const m = plate();
    const pieceOf = new Uint32Array(m.face.length);
    m.face.forEach((f, t) => {
      const c = [0, 1].map((k) => (m.positions[3 * m.index[3 * t] + k] + m.positions[3 * m.index[3 * t + 1] + k] + m.positions[3 * m.index[3 * t + 2] + k]) / 3);
      const [x, y] = c;
      const dorsal = (x < -8 && y >= 8 && y < 32) || (x < -3 && y >= 16 && y < 24) || y > 38;
      const ventral = x > 9 && y < 8;
      pieceOf[t] = (f === FACE_DORSAL && dorsal) || (f === FACE_VENTRAL && ventral) ? 1 : 0;
    });
    const r = run(m, [[0, 0, 0], [0, 1, 0]], false, m.face, pieceOf, new Map([[1, { region: 'R1', layer: 1 }]]), { matrix: identity });
    const row = (n: number) => r.indices.penetration[n - 1];
    expect(r.indices.penetration.map((p) => p.segment)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(r.indices.penetration.map((p) => p.score)).toEqual([0, 0.5, 0, 1, 0, 0.5, 0, 0.5, 0.5, 0, 0, 0, 0, 0, 0, 0]);
    expect(r.indices.invasiveness).toBe(0.1875);
    nearAbs(r.indices.invasiveness_continuous, 0.0851, 0.005);
    nearAbs(row(2).penetration, 0.1833, 0.001);
    nearAbs(row(6).penetration, 0.1833, 0.001);
    nearAbs(row(4).penetration, 0.6833, 0.001);
    nearAbs(row(8).penetration, 0.2292, 0.001);
    // side retouch in a proximal segment: x > 9, so no further in than that, however far along
    nearAbs(row(9).penetration, 0.0833, 0.001);
    expect(row(2).face).toBe('dorsal');
    expect(row(9).face).toBe('ventral');
  });
});

// ------------------------------------------------------------ the stepped tool

describe('the stepped tool', () => {
  const ringPoints = (m: Mesh, first: number): Vec3[] => Array.from({ length: SEGMENTS }, (_, j) => [m.positions[3 * (first + j)], m.positions[3 * (first + j) + 1], m.positions[3 * (first + j) + 2]]);
  const over = (height: (r: number) => number) => (r: number, theta = 0.7): Vec3 => [r * Math.cos(theta), r * Math.sin(theta), height(r)];
  const onTop = over(heightAt);

  function tool(height: (r: number) => number = heightAt) {
    const onTop = over(height);
    const m = steppedTool(height);
    const edge = ringPoints(m, m.ringAt(30, true));
    const edges = buildEdges(m.index, m.positions.length / 3);
    const nearest = (p: Vec3): number => {
      let best = 0, least = Infinity;
      for (let i = 0; 3 * i < m.positions.length; i++) {
        const d = (m.positions[3 * i] - p[0]) ** 2 + (m.positions[3 * i + 1] - p[1]) ** 2 + (m.positions[3 * i + 2] - p[2]) ** 2;
        if (d < least) {
          least = d;
          best = i;
        }
      }
      return best;
    };
    const barrier = [edge, ringPoints(m, m.ringAt(24, true)), ringPoints(m, m.ringAt(12, true))].flatMap((r) => polylineEdges(r, true, nearest, edges, () => null));
    const part = runSync(regionsSteps(m.positions, m.index, edges, barrier));
    const tris = m.index.length / 3;
    const centre = (t: number) => [0, 1, 2].map((k) => (m.positions[3 * m.index[3 * t] + k] + m.positions[3 * m.index[3 * t + 1] + k] + m.positions[3 * m.index[3 * t + 2] + k]) / 3) as Vec3;
    const at = (p: Vec3): number => {
      let best = 0, least = Infinity;
      for (let t = 0; t < tris; t++) {
        const c = centre(t);
        const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2;
        if (d < least) {
          least = d;
          best = t;
        }
      }
      return part.region[best];
    };
    const faceOf = new Uint8Array(tris);
    const top = new Set([at(onTop(27)), at(onTop(18)), at(onTop(5))]);
    for (let t = 0; t < tris; t++) faceOf[t] = top.has(part.region[t]) ? FACE_DORSAL : FACE_VENTRAL;
    return { m, edge, part, at, faceOf, centre, tris };
  }

  it('two layers: GIUR by the outer end of the second; half the segments reached past their middle', () => {
    const { m, edge, part, at, faceOf } = tool();
    const r = run(m, edge, true, faceOf, part.region, new Map([[at(onTop(27)), { region: 'R1', layer: 1 }], [at(onTop(18)), { region: 'R2', layer: 2 }]]));
    const x = r.indices;
    nearAbs(x.giur, 0.941, 0.01);
    expect(x.axis).toBe('longest');
    nearAbs(x.retouch_perimeter, 1, 1e-9);
    expect(x.edge_curvature).toBeNull();
    expect(r.reasons.edge_curvature).toBe('whole_edge');
    expect(x.invasiveness).toBe(0.5);
    nearAbs(x.invasiveness_continuous, 0.45, 0.02);
    near(x.stations[30].retouch_height, 8, 0.02);
    near(x.stations[30].thickness, 8.5, 0.01);
    // what is left of its dorsal surface is at 2.4° to the ventral face: the two lines would meet 174 mm out, seven times its size
    expect(new Set(r.details.map((d) => d.reason))).toEqual(new Set(['edge_too_far']));
    expect(x.stations.every((s) => s.removed_area === null && s.filled === null && s.original_angle_deg === null && s.recession === null)).toBe(true);
    expect([x.erp, x.removed_volume, x.erp_filled_share]).toEqual([null, null, 1]);
    expect([r.reasons.erp, r.reasons.removed_volume]).toEqual(['edge_too_far', 'edge_too_far']);
    // each region a row: all the way round, so no chord
    expect(x.segments.map((s) => [s.region, s.layer, s.face])).toEqual([['R1', 1, 'dorsal'], ['R2', 2, 'dorsal']]);
    const total = x.stations.length;
    for (const s of x.segments) {
      nearAbs(s.length, total, 1.5);
      expect(s.chord).toBeNull();
      expect(s.depth).toBeNull();
    }
  });

  it('the same tiers on a dome: the original edge is told, by how much of the dome is fitted', () => {
    const { m, edge, part, at, faceOf } = tool(domeAt);
    const onDome = over(domeAt);
    const pieces = new Map([[at(onDome(27)), { region: 'R1', layer: 1 }], [at(onDome(18)), { region: 'R2', layer: 2 }]]);
    const [a, b] = [15, 30].map((fitPct) => run(m, edge, true, faceOf, part.region, pieces, { fitPct }));
    for (const r of [a, b]) {
      expect(r.reasons.erp).toBeUndefined();
      expect(r.indices.erp_filled_share).toBe(0);
      expect(r.indices.erp).toBeGreaterThan(0.3);
      expect(r.indices.erp).toBeLessThan(0.5);
      nearAbs(r.indices.giur, domeAt(12) / domeAt(0), 0.01);
    }
    // by the dome's slope over the first 15 % (30 %) of the size: from 27.5° at the tier's end down
    const S = specimenSize(Math.abs(signedVolume(m.positions, m.index)))!;
    for (const [r, share] of [[a, 0.15], [b, 0.3]] as const) {
      let to = 12;
      while (Math.hypot(12 - to, domeAt(to) - 15) < share * S) to -= 0.001;
      nearAbs(r.indices.stations[30].original_angle_deg, (Math.atan((domeAt(to) - 15) / (12 - to)) * 180) / Math.PI, 0.6);
    }
    expect(b.indices.stations[30].recession! - a.indices.stations[30].recession!).toBeGreaterThan(2);
    expect(b.indices.erp!).toBeGreaterThan(1.1 * a.indices.erp!);
  });

  it('the first layer alone', () => {
    const { m, edge, part, at, faceOf } = tool();
    const r = run(m, edge, true, faceOf, part.region, new Map([[at(onTop(27)), { region: 'R1', layer: 1 }]]));
    nearAbs(r.indices.giur, 0.706, 0.01);
    expect(r.indices.invasiveness).toBe(0.3125);
    expect(r.indices.penetration.slice(0, 8).map((p) => p.score)).toEqual([1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 1]);
    expect(r.indices.penetration.slice(8).every((p) => p.score === 0)).toBe(true);
  });

  it('half of the first layer: the chord across the edge, as deep as the radius; the region has the same', () => {
    const { m, edge, part, at, faceOf, centre, tris } = tool();
    const pieceOf = new Uint32Array(tris);
    const band = at(onTop(27));
    for (let t = 0; t < tris; t++) pieceOf[t] = part.region[t] === band && centre(t)[1] > 0 ? 1 : 0;
    const r = run(m, edge, true, faceOf, pieceOf, new Map([[1, { region: 'R1', layer: 1 }]]));
    nearAbs(r.indices.edge_curvature, 0.5, 0.02);
    near(r.indices.edge_curvature_chord, 60, 0.02);
    near(r.indices.edge_curvature_depth, 30, 0.02);
    expect(r.indices.retouch_perimeter).toBeGreaterThan(0.45);
    expect(r.indices.retouch_perimeter).toBeLessThan(0.55);
    const [row] = r.indices.segments;
    near(row.chord, 60, 0.02);
    near(row.depth, 30, 0.02);
    near(row.length, Math.PI * 30, 0.03);
  });

  it('a stretch over the start of a closed edge: from its far side round', () => {
    const { m, edge, part, at, faceOf, centre, tris } = tool();
    const pieceOf = new Uint32Array(tris);
    const band = at(onTop(27));
    // round the start of the ring, which is at angle 0
    for (let t = 0; t < tris; t++) {
      const c = centre(t);
      pieceOf[t] = part.region[t] === band && Math.abs(Math.atan2(c[1], c[0])) < Math.PI / 3 ? 1 : 0;
    }
    const r = run(m, edge, true, faceOf, pieceOf, new Map([[1, { region: 'R1', layer: 1 }]]));
    const [row] = r.indices.segments;
    expect(row.start_position).toBeGreaterThan(row.end_position);
    // 120° of the ring: the chord of that arc, and its sagitta
    near(row.chord, 2 * 30 * Math.sin(Math.PI / 3), 0.03);
    near(row.depth, 30 * (1 - Math.cos(Math.PI / 3)), 0.08);
    expect(r.indices.edge_curvature_chord).toBeCloseTo(row.chord!, 6);
  });

  it('a gap of up to 2 mm is part of the stretch; a longer one parts it', () => {
    const { m, edge, part, at, faceOf, centre, tris } = tool();
    const band = at(onTop(27));
    const piece = (halfGap: number) => {
      const pieceOf = new Uint32Array(tris);
      for (let t = 0; t < tris; t++) {
        const c = centre(t);
        const a = Math.atan2(c[1], c[0]);
        // from 30° to 150° with a gap at the middle
        pieceOf[t] = part.region[t] === band && a > Math.PI / 6 && a < (5 * Math.PI) / 6 && Math.abs(a - Math.PI / 2) > halfGap ? 1 : 0;
      }
      return pieceOf;
    };
    const chord = (halfGap: number) => run(m, edge, true, faceOf, piece(halfGap), new Map([[1, { region: 'R1', layer: 1 }]])).indices.edge_curvature_chord;
    // the whole 120°
    near(chord(0.5 / 30), 2 * 30 * Math.sin(Math.PI / 3), 0.04);
    // one of the two parts
    near(chord(6 / 30), 2 * 30 * Math.sin((Math.PI / 3 - 6 / 30) / 2), 0.08);
  });
});

// ------------------------------------------------------------ the frame

describe('the frame of the plan', () => {
  const { m, faceOf } = labelled('unifacial');
  const morph = { length: 40, width: 1, thickness: 1, lengthDir: [0, 1, 0] as Vec3 };
  const frameOf = (settings: Partial<RetouchSettings>, matrix: readonly number[] | null = null, specimenFrame: readonly number[] | null = null, faces: ArrayLike<number> = faceOf, dir: Vec3 = morph.lengthDir) =>
    segmentFrame({ positions: m.positions, index: m.index, faceOf: faces, settings: { ...defaultRetouchSettings(), ...settings }, matrix, morph: { ...morph, lengthDir: dir }, specimenFrame });

  it('auto: the technological axis when there is one, else the longest', () => {
    expect(frameOf({}, identity).frame?.kind).toBe('technological');
    expect(frameOf({}).frame?.kind).toBe('longest');
    expect(frameOf({ axis: 'longest' }, identity).frame?.kind).toBe('longest');
    expect(frameOf({ axis: 'technological' }).reason).toBe('no_axis');
  });

  it('the technological axis: from 0 to its length', () => {
    const f = frameOf({}, identity).frame!;
    expect(f.y0).toBe(0);
    expect(f.y1).toBeCloseTo(40, 5);
  });

  it('the longest axis: Y with the specimen frame, the other way when flipped; Z by the dorsal normals, X = Y × Z', () => {
    const f = frameOf({ axis: 'longest' }, null, identity, faceOf, [0, -1, 0]).frame!;
    expect(f.y[1]).toBeCloseTo(1, 9);
    expect(f.y0).toBeCloseTo(0, 5);
    expect(f.y1).toBeCloseTo(40, 5);
    // the dorsal face of the prism looks up (and a little to the left), the Y component gone
    expect(f.z[1]).toBeCloseTo(0, 9);
    expect(f.z[2]).toBeGreaterThan(0.5);
    const c = [f.y[1] * f.z[2] - f.y[2] * f.z[1], f.y[2] * f.z[0] - f.y[0] * f.z[2], f.y[0] * f.z[1] - f.y[1] * f.z[0]];
    expect(f.x[0]).toBeCloseTo(c[0], 9);
    expect(f.x[2]).toBeCloseTo(c[2], 9);
    const flipped = frameOf({ axis: 'longest', flip: true }, null, identity, faceOf, [0, -1, 0]).frame!;
    expect(flipped.y[1]).toBeCloseTo(-1, 9);
    expect(flipped.y0).toBeCloseTo(-40, 5);
  });

  it('without a dorsal face, the ventral normal turned round; with neither, or along Y, no frame', () => {
    const ventralOnly = faceOf.map((f) => (f === FACE_VENTRAL ? f : FACE_NONE));
    const f = frameOf({ axis: 'longest' }, null, null, ventralOnly).frame!;
    expect(f.z[2]).toBeCloseTo(1, 9);
    expect(frameOf({ axis: 'longest' }, null, null, new Uint8Array(faceOf.length)).reason).toBe('frame_failed');
    expect(frameOf({ axis: 'longest' }, null, null, ventralOnly, [0, 0, 1]).reason).toBe('frame_failed');
  });
});

// ------------------------------------------------------------ in the project

describe('the settings in the project', () => {
  const store = () => new ProjectStore(emptyProject());

  it('default, and in a file that lacks them', () => {
    const s = store();
    expect(retouchSettingsOf(s.state.flake)).toEqual({ axis: 'auto', flip: false });
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
    expect(file.flake.retouch).toEqual({ axis: 'auto', flip: false });
    delete file.flake.retouch;
    expect(retouchSettingsOf(parseProjectFile(file).flake)).toEqual({ axis: 'auto', flip: false });
  });

  it('each a step of its own, undone; the same again, none', () => {
    const s = store();
    setRetouchAxis(s, 'longest');
    setRetouchFlip(s, true);
    expect(retouchSettingsOf(s.state.flake)).toEqual({ axis: 'longest', flip: true });
    s.history.undo();
    expect(retouchSettingsOf(s.state.flake)).toEqual({ axis: 'longest', flip: false });
    s.history.undo();
    expect(s.state.flake.retouch).toBeUndefined();
    s.history.clear();
    setRetouchAxis(s, 'auto');
    expect(s.history.canUndo).toBe(false);
  });

  it('through the file, what it does not understand taking its default', () => {
    const s = store();
    setRetouchAxis(s, 'technological');
    setRetouchFlip(s, true);
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
    expect(file.flake.retouch).toEqual({ axis: 'technological', flip: true });
    expect(retouchSettingsOf(parseProjectFile(file).flake)).toEqual({ axis: 'technological', flip: true });
    file.flake.retouch = { fitLength: 12.5, axis: 'sideways', flip: 'yes' };
    expect(retouchSettingsOf(parseProjectFile(file).flake)).toEqual({ axis: 'auto', flip: false });
  });

  it('the derived results: a flake has them, a core does not; no reasons in the file', () => {
    const s = store();
    const r = prism('unifacial');
    s.state.specimen.type = 'flake';
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0', { measurements: null, vertices: null, retouchIndices: r.indices })));
    expect(file.derived.retouchIndices.fitPct).toBe(15);
    near(file.derived.retouchIndices.fitLength, 3.105, 0.001);
    expect(file.derived.retouchIndices.axis).toBe('technological');
    expect(file.derived.retouchIndices.parameters).toMatchObject({ ORIGINAL_FIT_DEFAULT_PCT: 15, RECESSION_MAX_SIZES: 1 });
    expect(file.derived.retouchIndices.parameters).not.toHaveProperty('ORIGINAL_FIT_MM');
    expect(file.derived.retouchIndices.stations.length).toBe(31);
    expect(file.derived.retouchIndices.penetration.length).toBe(16);
    expect(JSON.stringify(file.derived.retouchIndices)).not.toContain('reason');
    s.state.specimen.type = 'core';
    expect(serializeProject(s.state, '0.2.0', { measurements: null, vertices: null, retouchIndices: r.indices }).derived.retouchIndices).toBeUndefined();
  });
});

describe('the tables', () => {
  const s = new ProjectStore(emptyProject());
  s.state.curves.push({ id: 'C1', label: 'C7', anchors: [], points: [], anchorIndex: [], closed: false, attributes: { type: 'edge' }, createdAt: '', modifiedAt: '' });
  s.state.regions.push({ id: 'R1', label: 'R4', seed: [0, 0, 0], type: 'retouch', scarId: null, retouchLayer: 1, note: '', createdAt: '', modifiedAt: '' });
  const r = prism('unifacial').indices;

  it('flakes.csv ends with the sixteen columns of the indices, in their order', () => {
    const [head, row] = flakesCsv(s.state, null, { excelBom: false }, r).trim().split('\n');
    const names = head.split(',');
    // (the proximal measures come after them)
    expect(names.slice(-8)).toEqual([...FLAKE_PROXIMAL_COLUMNS]);
    expect(names.slice(-24, -8)).toEqual(['retouch_axis', 'retouch_fit_pct', 'retouch_fit_length', 'removed_volume', 'erp', 'erp_filled_share', 'giur', 'giur_stations', 'invasiveness', 'invasiveness_continuous', 'retouch_perimeter', 'retouch_perimeter_dorsal', 'retouch_perimeter_ventral', 'edge_curvature', 'edge_curvature_chord', 'edge_curvature_depth']);
    expect(RETOUCH_FLAKE_COLUMNS.length).toBe(16);
    const cells = Object.fromEntries(names.map((n, i) => [n, row.split(',')[i]]));
    expect(cells.retouch_axis).toBe('technological');
    expect(cells.retouch_fit_pct).toBe('15');
    near(Number(cells.retouch_fit_length), 3.105, 0.001);
    near(Number(cells.erp), 0.0303);
    expect(cells.giur_stations).toBe('31');
    // not computed yet: the columns, empty
    const empty = flakesCsv(s.state, null, { excelBom: false }, null).trim().split('\n');
    expect(empty[0]).toBe(head);
    expect(empty[1].split(',').slice(-24, -8)).toEqual(new Array(16).fill(''));
  });

  it('retouch_stations.csv: a row per retouched station', () => {
    const [head, ...rows] = retouchStationsCsv(s.state, r, { excelBom: false }).trim().split('\n');
    expect(head).toBe('specimen_id,curve_id,station,position,segment,x,y,depth_dorsal,depth_ventral,removed_area,filled,original_angle_deg,recession,retouch_height,thickness,giur,working_edge');
    expect(rows.length).toBe(31);
    const c = rows[10].split(',');
    expect(c[1]).toBe('C7');
    expect(c[2]).toBe('10');
    expect(c[4]).toBe('2');
    expect(c[8]).toBe('0');
    expect(c[10]).toBe('false');
    expect(retouchStationsCsv(s.state, null, { excelBom: true }).charCodeAt(0)).toBe(0xfeff);
  });

  it('retouch_regions.csv: a row per region, by its label', () => {
    const [head, ...rows] = retouchRegionsCsv(s.state, r, { excelBom: false }).trim().split('\n');
    expect(head).toBe('specimen_id,curve_id,retouch_region,retouch_layer,face,start_position,end_position,length,chord,depth,working_edge');
    expect(rows.length).toBe(1);
    const c = rows[0].split(',');
    expect(c.slice(1, 7)).toEqual(['C7', 'R4', '1', 'dorsal', '0', '30']);
    near(Number(c[7]), 30);
    near(Number(c[8]), 30);
    nearAbs(Number(c[9]), 0, 0.01);
  });

  it('the summary: from what each project stored; a project without them has the columns, empty', () => {
    const measures = { auto: { frame: 'principal' as const, length: 1, width: 1, thickness: 1, surfaceArea: 1, volume: 1, sizeS: 1, closed: true }, vertices: null, box: null };
    const specimen = (id: string, derived: Record<string, unknown>) => {
      const p = new ProjectStore(emptyProject());
      p.state.specimen.id = id;
      p.state.specimen.type = 'flake';
      p.state.curves.push(s.state.curves[0]);
      p.state.regions.push(s.state.regions[0]);
      const project = { path: `${id}.json`, state: p.state, derived, appVersion: '0.2.0' };
      return batchSpecimen(`${id}.ply`, { project, measures }, [{ project, measures }]);
    };
    const files = batchOutputs([specimen('A', { retouchIndices: JSON.parse(JSON.stringify(r)) }), specimen('B', {})], { excelBom: false });
    const text = (name: string) => files.find((f) => f.suffix === name)!.text.trim().split('\n');
    expect(text('flakes.csv').slice(1).map((l) => l.split(',').slice(-23, -22)[0])).toEqual(['15', '']);
    expect(text('retouch_stations.csv').length).toBe(1 + 31);
    expect(text('retouch_regions.csv').length).toBe(2);
    expect(text('invasiveness.csv').length).toBe(1 + 16);
    expect(new Set(text('invasiveness.csv').slice(1).map((l) => l.split(',')[0]))).toEqual(new Set(['A']));
  });

  it('invasiveness.csv: sixteen rows', () => {
    const [head, ...rows] = invasivenessCsv(s.state, r, { excelBom: false }).trim().split('\n');
    expect(head).toBe('specimen_id,face,segment,penetration,score');
    expect(rows.length).toBe(16);
    expect(rows[0].split(',').slice(1, 3)).toEqual(['dorsal', '1']);
    expect(rows[15].split(',').slice(1, 3)).toEqual(['ventral', '16']);
  });
});
