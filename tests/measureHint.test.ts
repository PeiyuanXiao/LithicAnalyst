import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { describe, expect, it } from 'vitest';
import { EPA_METHODS, flakeMeasures, FLAKE_MEASURES, morphDimensions, type FlakeMeasure, type FlakeResult } from '../src/compute/flake';
import { arcAngle, dimensionsHint, flakeAngleHint, flakeHint, HINT_LOOK, hintLook, partingLineHint, sinuosityHint, stationsHint, symmetryHint, wholeModelHint, type HintArc, type HintDots, type HintFaces, type HintLine, type HintPrim, type MeasureHint } from '../src/compute/measureHint';
import { buildEdges, surfaceArea, signedVolume } from '../src/compute/meshGeometry';
import { autoMeasurements, surfaceMeasures } from '../src/compute/measure';
import { edgePlaces, placePoints } from '../src/compute/edgeRing';
import { edgeWaves, sharpPlaces } from '../src/compute/sinuosity';
import { splitByLoopSteps, splitByPlaneSteps, type SplitParts, type SplitResult } from '../src/compute/split';
import { runSync } from '../src/compute/steps';
import { technologicalFrame } from '../src/compute/technologicalFrame';
import type { Vec3 } from '../src/core/types';
import { ROUND_ENDS } from '../src/render/hintLayer';
import { anglesAtMm } from './proximal';
import { box, facesFacing, flakeT1, mapped, rigid, sphere, T1, type Mesh } from './meshes';

const TOLERANCE = 1e-9;
const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(TOLERANCE);

const sub = (a: readonly number[], b: readonly number[]): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: readonly number[]) => Math.hypot(a[0], a[1], a[2]);
const lengthOf = (l: HintLine): number => {
  let s = 0;
  for (let i = 1; i < l.points.length; i++) s += size(sub(l.points[i], l.points[i - 1]));
  return s;
};

const line = (h: readonly HintPrim[], part: string): HintLine => {
  const p = h.find((x) => x.kind === 'line' && x.part === part);
  if (!p) throw new Error(`no line ${part}`);
  return p as HintLine;
};
const arcOf = (h: readonly HintPrim[]): HintArc => h.find((x) => x.kind === 'arc') as HintArc;
const dots = (h: readonly HintPrim[], part: string, role?: string): Vec3[] => h.filter((x): x is HintDots => x.kind === 'dots' && x.part === part && (!role || x.role === role)).flatMap((d) => [...d.points]);

const meanEdge = (m: Mesh): number => {
  const e = buildEdges(m.index, m.positions.length / 3);
  let s = 0;
  for (let i = 0; i < e.v0.length; i++) s += size(sub([m.positions[3 * e.v0[i]], m.positions[3 * e.v0[i] + 1], m.positions[3 * e.v0[i] + 2]], [m.positions[3 * e.v1[i]], m.positions[3 * e.v1[i] + 1], m.positions[3 * e.v1[i] + 2]]));
  return s / e.v0.length;
};

/** The triangles of T1's platform. */
function platformOf(m: Mesh, f: (p: Vec3) => Vec3): { faces: Uint32Array; area: number } {
  const a = f(T1.P), b = f(T1.E), c = f(T1.ends[1]);
  const u = sub(b, a), v = sub(c, a);
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const pt = (w: number): Vec3 => [m.positions[3 * w], m.positions[3 * w + 1], m.positions[3 * w + 2]];
  const on = (w: number) => Math.abs(dot(sub(pt(w), a), n)) / size(n) < 1e-3;
  const faces: number[] = [];
  let area = 0;
  for (let t = 0; t < m.index.length / 3; t++) {
    const [x, y, z] = [m.index[3 * t], m.index[3 * t + 1], m.index[3 * t + 2]];
    if (!on(x) || !on(y) || !on(z)) continue;
    faces.push(t);
    area += triangleArea(pt(x), pt(y), pt(z));
  }
  return { faces: Uint32Array.from(faces), area };
}

function triangleArea(a: Vec3, b: Vec3, c: Vec3): number {
  const u = sub(b, a), v = sub(c, a);
  return 0.5 * size([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
}

/** T1 annotated, moved and turned, its positions relative to an offset as the app holds them. */
function measured(): { r: FlakeResult; m: Mesh; offset: Vec3 } {
  const f = rigid([1, 2, -0.5], 73, [120, -40, 15]);
  const m = mapped(flakeT1(), f);
  const offset: Vec3 = [120, -40, 15];
  const local: Mesh = { positions: m.positions.map((x, i) => x - offset[i % 3]), index: m.index };
  const edge = meanEdge(m);
  const fr = technologicalFrame({ positions: m.positions, index: m.index, meanEdge: edge }, f(T1.P), f(T1.A));
  if (!fr.ok) throw new Error('no frame');
  const plat = platformOf(m, f);
  // the ventral face: facing −Z, turned with the mesh
  const ventral = facesFacing(m, sub(f([0, 0, -1]), f([0, 0, 0])));
  const r = flakeMeasures({ positions: local.positions, index: local.index, offset, matrix: fr.matrix, P: f(T1.P), ends: T1.ends.map(f), platformFaces: plat.faces, platformArea: plat.area, unit: 'mm', meanEdge: edge, morph: morphDimensions(local.positions), ventralFaces: ventral });
  return { r, m, offset };
}

describe('what the hints draw comes back to the numbers', () => {
  const { r, m, offset } = measured();
  const hint = (k: FlakeMeasure): MeasureHint => {
    const h = flakeHint(k, r, 'mm');
    if (!h) throw new Error(`no hint for ${k}`);
    return h;
  };
  const v = r.measures;

  it('every measure of the annotated flake has one', () => {
    for (const k of FLAKE_MEASURES) expect(v[k], k).not.toBeNull();
    for (const k of FLAKE_MEASURES) expect(flakeHint(k, r, 'mm'), k).not.toBeNull();
  });

  it('technological length, width and thickness: the three lines, the box, the axis, the vertices that reached them', () => {
    for (const k of ['tech_length', 'tech_width', 'tech_thickness'] as const) {
      const h = hint(k);
      close(lengthOf(line(h, 'length')), v.tech_length!);
      close(lengthOf(line(h, 'width')), v.tech_width!);
      close(lengthOf(line(h, 'thickness')), v.tech_thickness!);
      expect(line(h, k.slice(5)).role).toBe('current');
      for (const other of ['length', 'width', 'thickness'].filter((s) => s !== k.slice(5))) expect(line(h, other).role).toBe('other');
      expect(line(h, k.slice(5)).label).toMatch(/ mm$/);
      // from P along +Y, to the largest Y
      const axis = line(h, 'axis');
      close(size(sub(axis.points[0], r.construction.tech!.origin)), 0);
      close(lengthOf(axis), v.tech_length!);
      // twelve edges: four of each side's length
      const edges = line(h, 'box');
      expect(edges.segments).toBe(true);
      expect(edges.points).toHaveLength(24);
      const sizes: number[] = [];
      for (let i = 0; i < 24; i += 2) sizes.push(size(sub(edges.points[i + 1], edges.points[i])));
      for (const want of [v.tech_width!, v.tech_length!, v.tech_thickness!]) expect(sizes.filter((s) => Math.abs(s - want) < TOLERANCE)).toHaveLength(4);
    }
    const c = r.construction.tech!;
    const [x, y, z] = c.axes;
    close(dot(sub(c.extremes.yMax, c.origin), y), v.tech_length!);
    close(dot(sub(c.extremes.xMax, c.extremes.xMin), x), v.tech_width!);
    close(dot(sub(c.extremes.zMax, c.extremes.zMin), z), v.tech_thickness!);
    expect(dots(hint('tech_length'), 'extremes', 'current')).toEqual([c.extremes.yMax]);
    expect(dots(hint('tech_width'), 'extremes', 'current')).toEqual([c.extremes.xMin, c.extremes.xMax]);
  });

  it('morphological length, width and thickness: the farthest pair, then the lines across', () => {
    const h = hint('morph_width');
    close(lengthOf(line(h, 'length')), v.morph_length!);
    close(lengthOf(line(h, 'width')), v.morph_width!);
    close(lengthOf(line(h, 'thickness')), v.morph_thickness!);
    expect(line(h, 'width').role).toBe('current');
    const c = r.construction.morph!;
    // the pair are vertices, and as far apart as said
    close(size(sub(c.length[1], c.length[0])), v.morph_length!);
    expect(dots(hint('morph_length'), 'extremes', 'current')).toEqual([...c.length]);
    // the lines lie across the length, and across each other
    const u = sub(c.length[1], c.length[0]), w = sub(c.width[1], c.width[0]), t = sub(c.thickness[1], c.thickness[0]);
    expect(Math.abs(dot(u, w)) / (size(u) * size(w))).toBeLessThan(1e-9);
    expect(Math.abs(dot(u, t)) / (size(u) * size(t))).toBeLessThan(1e-9);
    expect(Math.abs(dot(w, t)) / (size(w) * size(t))).toBeLessThan(1e-9);
    // the vertices reach as far across as the lines say
    close(Math.abs(dot(sub(c.widthVertices[1], c.widthVertices[0]), w)) / size(w), v.morph_width!);
    close(Math.abs(dot(sub(c.thicknessVertices[1], c.thicknessVertices[0]), t)) / size(t), v.morph_thickness!);
  });

  it('the angle of the two axes: from one point, the arc between them', () => {
    const h = hint('morph_tech_angle_deg');
    const tech = line(h, 'technological-axis'), morph = line(h, 'morphological-axis');
    expect(tech.points[0]).toEqual(morph.points[0]);
    close(arcAngle(arcOf(h))!, v.morph_tech_angle_deg!);
    expect(arcOf(h).at).toEqual(tech.points[0]);
    close(size(sub(arcOf(h).from, r.construction.angle!.tech)), 0);
    expect(arcOf(h).label).toBe(`${v.morph_tech_angle_deg!.toFixed(1)}°`);
  });

  it('the platform\'s width and depth: the straight line and the way over the surface, the ends as dots', () => {
    for (const [chord, path, a, b] of [['platform_width_chord', 'platform_width_path', ...r.construction.width!.ends], ['platform_depth_chord', 'platform_depth_path', r.construction.depth!.S, r.construction.depth!.E]] as Array<[FlakeMeasure, FlakeMeasure, Vec3, Vec3]>) {
      const h = hint(chord);
      close(lengthOf(line(h, 'chord')), v[chord]!);
      close(lengthOf(line(h, 'path')), v[path]!);
      expect(line(h, 'chord').role).toBe('current');
      expect(line(h, 'path').role).toBe('other');
      expect(line(hint(path), 'path').role).toBe('current');
      expect(dots(h, 'ends')).toEqual([a, b]);
    }
  });

  it('the platform\'s area: the triangles of the platform, seen through the model', () => {
    const [f] = hint('platform_area') as HintFaces[];
    expect(f.through).toBe(true);
    const faces = f.faces as Uint32Array;
    const pt = (w: number): Vec3 => [m.positions[3 * w], m.positions[3 * w + 1], m.positions[3 * w + 2]];
    let area = 0;
    for (const t of faces) area += triangleArea(pt(m.index[3 * t]), pt(m.index[3 * t + 1]), pt(m.index[3 * t + 2]));
    close(area, v.platform_area!);
  });

  it('EPA, each distance and method: the section, P and Q, the lines or the chord, the arc', () => {
    const p = r.construction.profile!;
    const angles = anglesAtMm(r), { epa } = angles;
    epa.pcts.forEach((_, i) => {
      for (const method of EPA_METHODS) {
        const h = flakeAngleHint('epa', method, i, angles, p)!;
        close(arcAngle(arcOf(h))!, epa[method][i]!);
        expect(arcOf(h).at).toEqual(p.E);
        expect(line(h, 'section').points).toBe(p.section);
        expect(line(h, 'platform-line').points).toBe(p.platformLine);
        expect(dots(h, 'points')).toEqual([p.P, p.E, epa.at[i]]);
        if (method === 'three_points') expect(line(h, 'to-q').points).toEqual([p.E, epa.at[i]]);
        else {
          expect(line(h, 'chord').points).toBe(epa.chords[i]);
          close(lengthOf(line(h, 'chord')), 0.5);
        }
        expect(dots(h, 'other-distances')).toHaveLength(2);
      }
    });
  });

  it('IPA: the band\'s triangles and its plane, its line on the section, the platform line, the arc at P', () => {
    const h = hint('ipa');
    const c = r.construction.ipa!;
    close(arcAngle(arcOf(h))!, v.ipa!);
    expect(arcOf(h).at).toBe(c.P);
    // what the plane was fitted to, and the plane over the band, as returned
    const band = h.find((x) => x.kind === 'faces' && x.part === 'band') as HintFaces;
    expect(band.faces).toBe(c.fitted);
    expect(band.tint).toBe('current');
    expect((h.find((x) => x.kind === 'patch') as { points: Vec3[] }).points).toBe(c.patch);
    expect(line(h, 'band-line').points).toBe(c.line);
    // the arc's sides run along the platform line and the band's line
    const onPlatform = sub(line(h, 'platform-line').points[1], line(h, 'platform-line').points[0]);
    const onBand = sub(line(h, 'band-line').points[1], line(h, 'band-line').points[0]);
    expect(Math.abs(dot(onPlatform, arcOf(h).from)) / size(onPlatform)).toBeCloseTo(1, 9);
    expect(Math.abs(dot(onBand, arcOf(h).to)) / size(onBand)).toBeCloseTo(1, 9);
  });

  it('positions relative to an offset: all in original coordinates', () => {
    const at = r.construction.tech!.extremes.yMax;
    // it is a vertex of the mesh as given in original coordinates
    let best = Infinity;
    for (let i = 0; i < m.positions.length; i += 3) best = Math.min(best, size(sub([m.positions[i], m.positions[i + 1], m.positions[i + 2]], at)));
    expect(best).toBeLessThan(1e-4);
    expect(size(offset)).toBeGreaterThan(0);
    // the depth from S, where the section's platform stretch starts: the bulb angle's vertex too
    close(size(sub(r.construction.depth!.S, r.walks!.bulb[0])), 0);
  });

  it('an empty value draws nothing', () => {
    const empty: FlakeResult = flakeMeasures({ positions: m.positions, index: m.index, matrix: null, P: null, ends: [], platformFaces: null, platformArea: null, unit: 'mm', meanEdge: 1, morph: null });
    for (const k of FLAKE_MEASURES) expect(flakeHint(k, empty, 'mm')).toBeNull();
    // with the axis and no platform: the box, and nothing of the platform
    const fr = technologicalFrame({ positions: flakeT1().positions, index: flakeT1().index, meanEdge: meanEdge(flakeT1()) }, T1.P, T1.A);
    if (!fr.ok) throw new Error('no frame');
    const noPlatform = flakeMeasures({ positions: flakeT1().positions, index: flakeT1().index, matrix: fr.matrix, P: T1.P, ends: [], platformFaces: null, platformArea: null, unit: 'mm', meanEdge: 1, morph: null });
    expect(flakeHint('tech_length', noPlatform, 'mm')).not.toBeNull();
    expect(flakeHint('morph_length', noPlatform, 'mm')).toBeNull();
    for (const k of ['platform_area', 'platform_width_chord', 'ipa'] as const) expect(flakeHint(k, noPlatform, 'mm')).toBeNull();
    expect(flakeAngleHint('epa', 'three_points', 0, anglesAtMm(noPlatform), noPlatform.construction.profile)).toBeNull();
    // no unit: no EPA, the rest stands
    const f = rigid([0, 0, 1], 0, [0, 0, 0]);
    const plat = platformOf(flakeT1(), f);
    const noUnit = flakeMeasures({ positions: flakeT1().positions, index: flakeT1().index, matrix: fr.matrix, P: T1.P, ends: T1.ends, platformFaces: plat.faces, platformArea: plat.area, unit: '', meanEdge: meanEdge(flakeT1()), morph: null });
    expect(flakeAngleHint('epa', 'three_points', 1, anglesAtMm(noUnit, ''), noUnit.construction.profile)).toBeNull();
    expect(flakeHint('platform_depth_chord', noUnit, '')).not.toBeNull();
    expect(line(flakeHint('platform_depth_chord', noUnit, '')!, 'chord').label).not.toMatch(/mm/);
  });
});

describe('the other measures', () => {
  it('surface area and volume: the whole model, whose measures they are', () => {
    const m = sphere(10, 3);
    const base = surfaceMeasures(m.positions, m.index);
    close(surfaceArea(m.positions, m.index), base.surfaceArea);
    close(Math.abs(signedVolume(m.positions, m.index)), base.volume!);
    expect(wholeModelHint()).toEqual([{ kind: 'faces', part: 'model', tint: 'current', faces: 'all', through: false }]);
  });

  it('a core\'s length, width and thickness: drawn as a flake\'s morphological ones, three lines of those lengths', () => {
    const m = mapped(box([40, 20, 10], 4), rigid([1, -1, 2], 33, [5, 6, 7]));
    const offset: Vec3 = [5, 6, 7];
    const local = m.positions.map((x, i) => x - offset[i % 3]);
    const base = surfaceMeasures(local, m.index);
    const { auto, construction } = autoMeasurements(local, base, offset);
    const h = dimensionsHint('width', construction!, auto, 'mm');
    close(lengthOf(line(h, 'length')), auto.length);
    close(lengthOf(line(h, 'width')), auto.width);
    close(lengthOf(line(h, 'thickness')), auto.thickness);
    expect(line(h, 'width').role).toBe('current');
    expect(line(h, 'length').role).toBe('other');
    // the longest measure's ends are vertices of the model (original coordinates)
    for (const p of line(h, 'length').points) expect(Math.min(...Array.from({ length: m.positions.length / 3 }, (_, i) => size(sub(p, [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]]))))).toBeLessThan(1e-5);
  });

  it('only the current part stands out: the others at HINT_LOOK.OTHER_OPACITY and without their values', () => {
    const m = box([40, 20, 10], 2);
    const { auto, construction } = autoMeasurements(m.positions, surfaceMeasures(m.positions, m.index));
    const h = dimensionsHint('length', construction!, auto, 'mm');
    const looks = h.map((p) => ({ part: p.part, role: 'role' in p ? p.role : null, ...hintLook(p) }));
    expect(HINT_LOOK.OTHER_OPACITY).toBe(0.35);
    for (const l of looks) expect(l.opacity).toBe(l.role === 'current' ? 1 : HINT_LOOK.OTHER_OPACITY);
    // three lines carry values; only the current one's is written
    expect(h.filter((p) => p.kind === 'line' && p.label).length).toBe(3);
    expect(looks.filter((l) => l.label).map((l) => l.part)).toEqual(['length']);
    // the box of a flake's technological dimensions: its edges and the others' dots are faint too
    const tech = flakeHint('tech_width', measured().r, 'mm')!;
    expect(hintLook(line(tech, 'box')).opacity).toBe(HINT_LOOK.OTHER_OPACITY);
    expect(tech.filter((p) => hintLook(p).label).map((p) => p.part)).toEqual(['width']);
    // pieces of surface keep their own tints
    expect(hintLook(wholeModelHint()[0])).toEqual({ opacity: 1, label: false });
  });

  it('a symmetry reference by a plane: side A tinted, each triangle on its side; swapped, the other side', () => {
    const cube = box([2, 2, 2], 4);
    const offset: Vec3 = [10, 20, 30];
    const s = runSync(splitByPlaneSteps(cube.positions, cube.index, [0, 0, 0.5], [0, 0, 1]));
    expect(s.upper).toBeCloseTo(2, 9);
    // the areas: the part of each side, the cut triangles cut (the plane is drawn as a fitted plane's, not here)
    expect(s.areas.upper).toBeCloseTo(4 + 4 * 0.5 * 2, 9);
    expect(s.areas.lower).toBeCloseTo(4 + 4 * 1.5 * 2, 9);
    expect(s.parts.kind).toBe('plane');
    const h = symmetryHint(s.parts, false, offset);
    expect(h.filter((x) => x.kind === 'line')).toEqual([]);
    const sideA = (hint: typeof h) => [...((hint.find((x) => x.kind === 'faces' && x.part === 'side-a') as HintFaces).faces as Uint32Array)];
    // a triangle goes with the side holding more of its corners
    const above = (t: number) => [0, 1, 2].filter((k) => cube.positions[3 * cube.index[3 * t + k] + 2] >= 0.5).length;
    const a = sideA(h);
    for (const t of a) expect(above(t)).toBeGreaterThanOrEqual(2);
    const all = Array.from({ length: cube.index.length / 3 }, (_, t) => t);
    expect(sideA(symmetryHint(s.parts, true, offset))).toEqual(all.filter((t) => !a.includes(t)));
  });

  it('the split along a curve: the chain of mesh edges, and the volumes summed over the two sides give the numbers', () => {
    const cube = box([2, 2, 2], 4);
    const vc = cube.positions.length / 3;
    const edges = buildEdges(cube.index, vc);
    const z = (w: number) => cube.positions[3 * w + 2];
    const ring: number[] = [];
    for (let e = 0; e < edges.v0.length; e++) if (z(edges.v0[e]) === 0.5 && z(edges.v1[e]) === 0.5) ring.push(edges.v0[e], edges.v1[e]);
    const s = runSync(splitByLoopSteps(cube.positions, cube.index, edges, ring, [0, 0, 1])) as SplitResult;
    const parts = s.parts as Extract<SplitParts, { kind: 'loop' }>;
    const tet = (t: number) => {
      const pt = (w: number) => sub([cube.positions[3 * w], cube.positions[3 * w + 1], cube.positions[3 * w + 2]], parts.reference);
      const [a, b, c] = [pt(cube.index[3 * t]), pt(cube.index[3 * t + 1]), pt(cube.index[3 * t + 2])];
      return (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    };
    let upper = 0, lower = 0;
    parts.upper.forEach((on, t) => {
      if (on) upper += tet(t);
      else lower += tet(t);
    });
    close(Math.abs(upper), s.upper);
    close(Math.abs(lower), s.lower);
    const h = symmetryHint(s.parts, false, [1, 1, 1]);
    const chain = line(h, 'symmetry-curve');
    expect(chain.segments).toBe(true);
    expect(chain.points).toHaveLength(ring.length);
    for (const p of chain.points) close(p[2], 1.5);
    // where no curve was drawn the line is faint: every third edge of it here
    const filled = Uint8Array.from({ length: ring.length / 2 }, (_, i) => (i % 3 === 0 ? 1 : 0));
    const at = (i: number): Vec3 => [0, 1, 2].map((k) => cube.positions[3 * ring[i] + k] + 1) as Vec3;
    const open = symmetryHint(s.parts, false, [1, 1, 1], filled);
    expect(open.flatMap((p) => (p.kind === 'line' ? [[p.part, hintLook(p).opacity]] : []))).toEqual([['symmetry-curve-filled', HINT_LOOK.OTHER_OPACITY], ['symmetry-curve', 1]]);
    for (const [part, on] of [['symmetry-curve-filled', 1], ['symmetry-curve', 0]] as const) expect(line(open, part).points).toEqual(ring.flatMap((_, i) => (filled[i >> 1] === on ? [at(i)] : [])));
    // the line alone, as it stays on the model coloured by a reference
    expect(partingLineHint(s.parts, [1, 1, 1], filled)).toEqual(open.filter((p) => p.kind === 'line'));
    expect(partingLineHint(s.parts, [1, 1, 1], null)).toEqual(h.filter((p) => p.kind === 'line'));
  });

  it('what the results keep is the volumes and areas only', () => {
    const cube = box([2, 2, 2], 2);
    const s = runSync(splitByPlaneSteps(cube.positions, cube.index, [0, 0, 0], [0, 0, 1]));
    expect(Object.keys(s).sort()).toEqual(['areas', 'lower', 'parts', 'ratio', 'upper']);
  });

  it('a curve of edge angles: the curve and as many stations as the row says', () => {
    const pts: Vec3[] = [[0, 0, 0], [10, 0, 0]];
    const stations = [0, 2, 4, 6].map((x) => ({ point: [x, 0, 0] as Vec3 }));
    const h = stationsHint({ points: pts, closed: false }, [...stations, { point: null }]);
    expect(line(h, 'curve').points).toBe(pts);
    expect(dots(h, 'stations')).toHaveLength(4);
  });
});

describe('an edge\'s waviness and roughness', () => {
  const places = edgePlaces(Array.from({ length: 720 }, (_, i): Vec3 => {
    const t = (Math.PI * i) / 360;
    return [50 * Math.cos(t), 40 * Math.sin(t), 0.6 * Math.sin(6 * t) + 0.3 * Math.sin(12 * t)];
  }))!;
  const still = new Float64Array(1000), w = { ...edgeWaves(places, still), extent: places.extent };
  const on = (...stretches: Array<[number, number]>) => ({ ring: [], places, drawn: new Uint8Array(1000).fill(1), sharp: sharpPlaces(stretches), shift: still });
  const edge = on([0, 249], [500, 999]);
  // sharp but for a quarter; the stretch across the start is the longest
  const blunt = (i: number) => i >= 250 && i < 500;
  const mean = (v: Float64Array) => v.reduce((s, x, i) => s + (blunt(i) ? 0 : x), 0) / 750;
  const r = { waviness: (100 * mean(w.waviness)) / w.extent, roughness: (100 * mean(w.roughness)) / w.extent, sharp: 75 };
  const parts = (h: MeasureHint) => h.map((p) => [p.part, 'role' in p ? p.role : '', hintLook(p)]);
  const strong = { opacity: 1, label: false }, named = { opacity: 1, label: true }, faint = { opacity: HINT_LOOK.OTHER_OPACITY, label: false };

  it('draws the two lines it is measured between, the blunt stretch of both faint; what lies between them is the value', () => {
    const cases = [
      ['waviness', 'low', 'high', w.low, w.high],
      ['roughness', 'high', 'full', w.high, w.full],
    ] as const;
    for (const [item, from, to, a, b] of cases) {
      const h = sinuosityHint(item, edge, r);
      expect(parts(h)).toEqual([[`${from}-blunt`, 'second', faint], [from, 'second', strong], [`${to}-blunt`, 'current', faint], [to, 'current', named]]);
      // the whole way round, by the stretches from place to place: 249 + 500 of them between two sharp places, and the one across the start
      for (const [part, points] of [[from, a], [to, b]] as const) {
        const sharp = line(h, part), rest = line(h, `${part}-blunt`);
        expect([sharp.segments, rest.segments, sharp.points.length / 2, rest.points.length / 2]).toEqual([true, true, 749, 251]);
        expect(sharp.points[0]).toEqual(points[0]);
        expect(rest.points[0]).toEqual(points[249]);
      }
      const [p, q] = [line(h, from).points, line(h, to).points];
      let apart = 0;
      for (let k = 0; k < p.length; k++) apart += size(sub(p[k], q[k])) / p.length;
      expect(Math.abs((100 * apart) / w.extent / r[item] - 1)).toBeLessThan(0.01);
      // the value at the middle of the longest sharp stretch, which goes across the start
      expect(line(h, to).label).toBe(`${r[item].toFixed(2)}%`);
      expect(line(h, to).labelAt).toEqual(b[874]);
    }
  });

  it('its sharp part: the edge, the blunt stretch faint', () => {
    const h = sinuosityHint('sharp', edge, r);
    expect(parts(h)).toEqual([['edge-blunt', 'current', faint], ['edge', 'current', named]]);
    expect([line(h, 'edge').label, line(h, 'edge').labelAt]).toEqual(['75%', placePoints(places, still)[874]]);
    // sharp all round: one line and nothing faint; nowhere: the edge, faint, and nothing written
    expect(parts(sinuosityHint('sharp', on([0, 999]), { ...r, sharp: 100 }))).toEqual([['edge', 'current', named]]);
    expect(line(sinuosityHint('sharp', on([0, 999]), { ...r, sharp: 100 }), 'edge').points).toHaveLength(2000);
    expect(parts(sinuosityHint('sharp', on(), { ...r, sharp: 0 }))).toEqual([['edge-blunt', 'current', faint]]);
  });

  it('of open curves, what was filled in between them is faint as well, sharp or not', () => {
    const drawn = Uint8Array.from({ length: 1000 }, (_, i) => (i < 900 ? 1 : 0));
    for (const item of ['waviness', 'sharp'] as const) {
      const h = sinuosityHint(item, { ...edge, drawn }, r), part = item === 'sharp' ? 'edge' : 'high';
      // (249 stretches between two places of the first part, 399 of the second)
      expect([line(h, part).points.length / 2, line(h, `${part}-blunt`).points.length / 2]).toEqual([249 + 399, 1000 - 249 - 399]);
    }
    // the value stands on what was drawn: the middle of the longest stretch that counts
    const all = placePoints(places, still);
    expect(line(sinuosityHint('sharp', { ...edge, drawn }, r), 'edge').labelAt).toEqual(all[699]);
  });

  it('the round ends that the faint lines are drawn without are still what the shader calls them', () => {
    expect(new LineMaterial().fragmentShader.split(ROUND_ENDS)).toHaveLength(2);
  });
});
