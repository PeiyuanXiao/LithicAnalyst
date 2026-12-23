import { CurvatureService } from '../src/compute/curvatureService';
import { railsFor } from '../src/compute/curveFollow';
import { buildAdjacency } from '../src/compute/curvature';
import { fillPlan, pieceBordersSteps, pieceSeedsSteps, piecesLeftOut, surfaceOutlines, type FillPiece, type PieceBorders } from '../src/compute/fillRegions';
import { surfaceMeasures } from '../src/compute/measure';
import type { EdgeTable } from '../src/compute/meshGeometry';
import { fillLayersOf, meshFinderSteps, projectLayersSteps, type ProjectLayers } from '../src/compute/projectRegions';
import { polylineEdgesSteps, startPiece, type ArrowEnds } from '../src/compute/regions';
import { specimenSize } from '../src/compute/sampling';
import { runSync } from '../src/compute/steps';
import type { SnapMode } from '../src/compute/surfacePath';
import { addCurve, addScarVector, fillRegions, setCurveAttribute, setSpecimenType } from '../src/core/actions';
import { assembleCurve } from '../src/core/curveGeometry';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Curve, ProjectState, Vec3 } from '../src/core/types';
import { buildLoadedMesh, type LoadedMesh } from '../src/io/loadMesh';
import { SurfaceSnap } from '../src/tools/surfaceSnap';
import type { Discoid, Mesh } from './meshes';

const measured = new WeakMap<Mesh, { meanEdge: number; size: number | null }>();
/** What the lengths of drawing and filling go by, as the app has it: the mean edge length, and the specimen's size S (null: the mesh is open). */
export function lengthsOf(m: Mesh): { meanEdge: number; size: number | null } {
  const had = measured.get(m);
  if (had) return had;
  const base = surfaceMeasures(m.positions, m.index), l = { meanEdge: base.meanEdge, size: specimenSize(base.volume) };
  measured.set(m, l);
  return l;
}

// ---------------------------------------------------------------- the curves given

/** An empty project of a mesh, of this type. */
export function projectOf(m: Mesh, type: ProjectState['specimen']['type']): ProjectStore {
  const s = new ProjectStore({ ...emptyProject(), mesh: { fileName: 'm.ply', format: 'ply', fileSize: 1, sha256: 'x', vertexCount: m.positions.length / 3, triangleCount: m.index.length / 3, bboxMin: [0, 0, 0], bboxMax: [1, 1, 1] } });
  setSpecimenType(s, type);
  return s;
}

/** A curve through these points, as they are. */
export function curveOf(s: ProjectStore, points: Vec3[], type: string, closed = true): Curve {
  const c = addCurve(s, { anchors: points, points, anchorIndex: points.map((_, i) => i), closed });
  setCurveAttribute(s, c.id, 'type', type);
  return c;
}

/** Every scar of a discoid outlined by itself: `outline` its line, as drawn. */
export function drawLoops(s: ProjectStore, c: Discoid, outline: (o: Vec3[]) => Vec3[] = (o) => o): void {
  for (const k of c.scars) curveOf(s, outline(k.outline), 'scar_boundary');
}

/** The ridges between the scars, each one line that both share, and the rim; both ends of a ridge `short` mesh edges short of what they go to. */
export function drawRidges(s: ProjectStore, c: Discoid, short = 0): void {
  curveOf(s, c.rim, 'core_edge');
  for (const k of c.scars) curveOf(s, k.ridge.slice(short, k.ridge.length - short), 'scar_boundary', false);
}

/** Some scars outlined by themselves, the others by the ridges between them. */
export function drawBoth(s: ProjectStore, c: Discoid): void {
  curveOf(s, c.rim, 'core_edge');
  c.scars.forEach((k, i) => (i % (c.scars.length / 2) < 4 ? curveOf(s, k.outline, 'scar_boundary') : curveOf(s, k.ridge, 'scar_boundary', false)));
}

/** An arrow from `start` to `end`; its scar's id. */
export const arrowOf = (s: ProjectStore, start: Vec3, end: Vec3): string => addScarVector(s, { start, end, startNormal: [0, 0, 1], endNormal: [0, 0, 1] }).id;

// ---------------------------------------------------------------- the pieces filled

/** The pieces a project's curves part a mesh into, as the app finds them. */
export interface Pieces {
  layers: ProjectLayers;
  borders: PieceBorders;
  edges: EdgeTable;
  /** The piece of the lower layer at a point, and the one an arrow starts in. */
  at: (p: Vec3) => number;
  startOf: (v: ArrowEnds) => number;
  /** What each piece without a region would be filled with; `scars`: others than the project's. */
  plan: (scars?: ProjectState['scars']) => FillPiece[];
}

/** `size`: another S than the model's. */
export function piecesOf(s: ProjectStore, m: Mesh, size = lengthsOf(m).size): Pieces {
  const mesh = { positions: m.positions, index: m.index, offset: [0, 0, 0] as Vec3 };
  const st = s.state, finder = runSync(meshFinderSteps(mesh)), { edges, meanEdge } = finder;
  const layers = runSync(projectLayersSteps(st, mesh, finder, size));
  const borders = runSync(pieceBordersSteps(layers.lower, edges, m.positions));
  const chains = st.curves.map((c) => runSync(polylineEdgesSteps(c.points, c.closed, finder.nearestVertex, edges, finder.path)));
  const on = new Set<number>([...borders.edge].flatMap((e) => [edges.v0[e], edges.v1[e]]));
  const at = (p: Vec3): number => layers.lower.region[finder.faceAt(p)];
  const startOf = (v: ArrowEnds): number => startPiece(v, { meanEdge, size }, (p) => (on.has(finder.nearestVertex(p)) ? -1 : at(p)));
  const plan = (scars: ProjectState['scars'] = st.scars) => {
    const skip = piecesLeftOut(st.regions, fillLayersOf(layers, layers.faces.cut), st.specimen.type);
    return fillPlan({ specimen: st.specimen.type, partition: layers.lower, borders, edges, meanEdge, size, skip, outlines: surfaceOutlines(st.curves, chains), scars, linked: new Set(st.regions.map((r) => r.scarId)), pieceOf: startOf });
  };
  return { layers, borders, edges, at, startOf, plan };
}

/** What each piece of a project's surface without a region would be filled with, as the app finds it; `fill` makes the regions, as its button does. `size`: another S than the model's. */
export function filling(s: ProjectStore, m: Mesh, size = lengthsOf(m).size): { plan: FillPiece[]; layers: ProjectLayers; seeds: Map<number, Vec3>; fill: () => void } {
  const { layers, borders, edges, plan: planned } = piecesOf(s, m, size), plan = planned();
  const seeds = runSync(pieceSeedsSteps(m.positions, m.index, edges, buildAdjacency(m.index, m.positions.length / 3), layers.lower, borders, plan.map((p) => p.piece)));
  return { plan, layers, seeds, fill: () => void fillRegions(s, plan.filter((p) => p.verdict === 'fill').map((p) => ({ seed: seeds.get(p.piece)!, type: p.type!, scarId: p.scarId }))) };
}

/** Numbers from 0 to 1, the same every time. */
export function numbers(seed: number): () => number {
  let x = seed;
  return () => ((x = (x * 16807) % 2147483647) - 1) / 2147483646;
}

/** An outline as a hand draws it: up to `off` to either side of where it should be, in waves. */
export function byHand(outline: Vec3[], off: number, random: () => number): Vec3[] {
  const n = outline.length, mid = [0, 1, 2].map((k) => outline.reduce((s, p) => s + p[k], 0) / n);
  const a = 2 * Math.PI * random(), b = 2 * Math.PI * random();
  return outline.map((p, j) => {
    const w = off * (0.6 * Math.sin(a + j / 5) + 0.4 * Math.sin(b + j / 11)), l = Math.hypot(mid[0] - p[0], mid[1] - p[1], mid[2] - p[2]);
    return [0, 1, 2].map((k) => p[k] + ((mid[k] - p[k]) / l) * w) as Vec3;
  });
}

// ---------------------------------------------------------------- the curves drawn

/** The curve tool on a generated mesh, without the view: the points clicked are given. */
export interface Pen {
  loaded: LoadedMesh;
  snap: SurfaceSnap;
  meanEdge: number;
  /** A curve through these points: each at the vertex nearest it, or on a curve there already is when one runs that near. `along` false: no curve is followed. */
  draw(s: ProjectStore, points: readonly Vec3[], closed: boolean, along?: boolean): Curve;
}

export async function penOn(m: Mesh, mode: SnapMode = 'ridge'): Promise<Pen> {
  const loaded = buildLoadedMesh({ positions: Float32Array.from(m.positions), index: Uint32Array.from(m.index), colors: null, format: 'ply', vertexCount: m.positions.length / 3, triangleCount: m.index.length / 3 } as unknown as Parameters<typeof buildLoadedMesh>[0]);
  const g = loaded.geometry;
  const pos = g.getAttribute('position').array as Float32Array, idx = g.index!.array as Uint32Array;
  const snap = new SurfaceSnap(loaded, new CurvatureService(pos, g.getAttribute('normal').array as Float32Array, idx, loaded.orientationSign), () => 2);
  await snap.prepare(mode);
  const { meanEdge, size } = lengthsOf(m);
  return {
    loaded,
    snap,
    meanEdge,
    draw(s, points, closed, along = true) {
      const rails = along ? railsFor(s.state.specimen.type, s.state.curves, meanEdge, size) : null;
      const at = points.map((p) => snap.nearestVertex(rails?.nearest(p) ?? p)).filter((v, i, all) => v !== all[i - 1]);
      const segments: Vec3[][] = [];
      for (let i = 0; i + 1 < at.length + (closed ? 1 : 0); i++) {
        const from = at[i], to = at[(i + 1) % at.length];
        const search = snap.search(0)!;
        search.start(from, snap.cost(mode));
        search.reach(to);
        segments.push(snap.line(search.path(to)!, mode, true, rails));
      }
      return addCurve(s, { anchors: at.map((v) => snap.point(v)), closed, ...assembleCurve(segments, closed) });
    },
  };
}
