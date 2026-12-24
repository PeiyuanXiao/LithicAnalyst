import { backRidges, FACE_OUTLINE, faceOutlines, followsOutline, inUse, isBoundaryCurve, isFace, layerCurves, PLATFORM_OUTLINE, regionsInUse, regionsOfType, type SpecimenType } from '../core/fields';
import type { Curve, ProjectState, Vec3 } from '../core/types';
import { buildAdjacency, signedVolume } from './curvature';
import { isStrip, joinedPieces, partsAlong, pieceBordersSteps, piecesLeftOut, scarsByArrow, stripWidth, type FillLayers, type PieceBorders } from './fillRegions';
import { gmSteps, ticked, type GmMesh, type GmRegionSource, type GmResult } from './gm';
import { usesTemplate } from './gmTemplate';
import { surfaceMeasuresSteps } from './measure';
import { buildEdgesSteps, edgeId, type EdgeTable } from './meshGeometry';
import { regionPlaneSteps, type RegionFit } from './planes';
import { assignBands, bandPiecesSteps, mergePieces, retouchSideSteps } from './retouchBand';
import type { RetouchPiece } from './retouchAngle';
import { faceCodeOf } from './retouchIndex';
import { backPiece, facesAlongSteps, facesByPieceSteps, facesOfPiecesSteps, flakeFacePieces, joinOpenEndsSteps, JOIN_REACH_EDGES, overPiecesSteps, piecesBesideSteps, polylineEdgesSteps, regionsSteps, smallerPieceSteps, startPiece, type ArrowEnds, type FaceAtCurve, type JoinedCurves, type Partition } from './regions';
import { distanceAt, specimenSize } from './sampling';
import { runSync, type Steps } from './steps';
import { PathSearch } from './surfacePath';
import { triangleBvhSteps, type TriangleBvh } from './triangleBvh';

/**
 * Where a project's regions lie on a mesh, from its curves and seeds alone. The app works it out as the annotations change; a summary export has to for every model of
 * the folder, in the batch worker, with neither view nor three.js. What decides which piece a region is stands here for both.
 */

type RegionInput = Pick<ProjectState, 'specimen' | 'regions' | 'curves' | 'flake' | 'scars'>;

/** Whether a region lies in the lower layer of a project: not the upper layer's, nor one left over that followed the annotations of another type of specimen. */
export const inLowerLayer = (st: Pick<ProjectState, 'specimen'>, r: ProjectState['regions'][number]): boolean => !isFace(r, st.specimen.type) && inUse(r, st.specimen.type);

/**
 * The curves' mesh edges with their open ends joined (`joinOpenEndsSteps`): a boundary curve's to the boundary curves first, and a flake's retouch curve's, which closes
 * off a stretch of a face against them. The outline of a core's face goes to no curve and no curve to it: it may lie anywhere, and is closed or is nothing.
 */
export function* joinedCurvesSteps(curves: ReadonlyArray<Pick<Curve, 'closed' | 'attributes'>>, specimen: SpecimenType, chains: readonly number[][], positions: ArrayLike<number>, meanEdge: number, path: (from: number, to: number) => ArrayLike<number> | null): Steps<JoinedCurves> {
  const at = curves.flatMap((c, i) => (c.attributes.type === FACE_OUTLINE ? [] : [i]));
  const boundary = at.map((i) => isBoundaryCurve(curves[i].attributes.type, specimen));
  const joined = yield* joinOpenEndsSteps(at.map((i) => chains[i]), at.map((i) => !curves[i].closed), positions, JOIN_REACH_EDGES * meanEdge, path, boundary, at.map((i, k) => boundary[k] || (specimen === 'flake' && curves[i].attributes.type === 'retouch')));
  const out: JoinedCurves = { chains: [...chains], ends: chains.map(() => null) };
  at.forEach((i, k) => {
    out.chains[i] = joined.chains[k];
    const ends = joined.ends[k], own = (j: number) => (j < 0 ? -1 : at[j]);
    if (ends) out.ends[i] = [{ ...ends[0], curve: own(ends[0].curve) }, { ...ends[1], curve: own(ends[1].curve) }];
  });
  return out;
}

/**
 * The piece of each upper region of a project (−1: none, or a lower region): by its seed, or, one that follows other annotations, as they
 * say, unless a region the user typed is there. `ridges`: the pieces beside each back ridge (by its curve's id), for the backs that follow
 * them: of those, the one that is none of the platform, ventral and dorsal faces. (A core's faces that follow an outline: `upperFacesOf`.)
 */
export function upperComponentsOf(st: Pick<RegionInput, 'specimen' | 'regions' | 'flake'>, part: Partition, platformSeed: Vec3 | null, pieceAt: (part: Partition, p: Vec3) => number, ridges: ReadonlyMap<string, ReadonlySet<number>> = new Map()): number[] {
  const out = st.regions.map((r) => (isFace(r, st.specimen.type) && !r.auto ? pieceAt(part, r.seed) : -1));
  if (st.specimen.type !== 'flake') return out;
  const platform = platformSeed ? pieceAt(part, platformSeed) : -1;
  const hint = st.flake.axis?.matrix ? pieceAt(part, st.flake.axis.end) : -1;
  const faces = flakeFacePieces(part, platform, hint);
  st.regions.forEach((r, i) => {
    if (!r.auto || r.type === 'back') return;
    const c = r.type === 'platform' ? platform : r.type === 'ventral' ? faces.ventral : r.type === 'dorsal' ? faces.dorsal : -1;
    if (c >= 0 && !out.includes(c)) out[i] = c;
  });
  // each back beside its ridge, once the other faces are known
  st.regions.forEach((r, i) => {
    if (!r.auto || r.type !== 'back' || !r.curveId) return;
    out[i] = backPiece(ridges.get(r.curveId), [platform, faces.ventral, faces.dorsal], out);
  });
  return out;
}

type Regions = ProjectState['regions'];

/** The pieces the regions of these types lie in (`component`: the piece of each region in its layer, −1: none). */
export const regionPieces = (regions: Regions, component: readonly number[], types: readonly string[]): Set<number> =>
  new Set(regions.flatMap((r, i) => (types.includes(r.type) && (component[i] ?? -1) >= 0 ? [component[i]] : [])));

/** What is told of each piece by the regions in it: the first that says something (null: nothing). */
function byPiece<T>(regions: Regions, component: readonly number[], of: (r: Regions[number]) => T | null): Map<number, T> {
  const out = new Map<number, T>();
  regions.forEach((r, i) => {
    const c = component[i] ?? -1, v = of(r);
    if (v !== null && c >= 0 && !out.has(c)) out.set(c, v);
  });
  return out;
}

/** The pieces in a retouch layer. */
export const retouchLayerPieces = (regions: Regions, lowerComponent: readonly number[]): Map<number, RetouchPiece> =>
  byPiece(regions, lowerComponent, (r) => (r.type === 'retouch' ? { region: r.id, layer: r.retouchLayer ?? 1 } : null));

/** The part of a flake (`FACE_…`) each upper piece is; a core-edge flake's back is of the dorsal side. */
export const facePieces = (regions: Regions, upperComponent: readonly number[]): Map<number, number> => byPiece(regions, upperComponent, (r) => faceCodeOf(r.type) || null);

/** Each retouch band's pieces (those a region of its own holds stay that region's), by the id of the region following its curve. */
export function bandGroupsOf(st: Pick<ProjectState, 'specimen' | 'regions'>, part: Partition, bands: ReadonlyMap<string, { pieces: number[]; area: number }>, pieceAt: (part: Partition, p: Vec3) => number): Map<string, number[]> {
  const taken = new Set(st.regions.filter((r) => inLowerLayer(st, r) && !r.curveId).map((r) => pieceAt(part, r.seed)));
  return assignBands(st.regions.flatMap((r) => {
    const b = r.auto && r.curveId ? bands.get(r.curveId) : undefined;
    return b ? [{ regionId: r.id, pieces: b.pieces, area: b.area }] : [];
  }), taken);
}

// ---------------------------------------------------------------- the faces of a core

/**
 * A core's faces lie in its upper layer: the surface cut along the core's edges, and round each closed outline of a face. What an outline
 * holds is one face, whatever core edge runs through it: the smaller of its two sides, as the line cuts them (or the larger, when the user
 * says so); where outlines overlap, or one lies in another, the one that holds the least has it. The line may be drawn roughly, since a
 * scar is never cut by it: a lower piece that is a scar, or that filling would make one by its arrow, goes whole to the face that has the
 * most of it, or to none when more of it lies outside. Cortex, joints, damage, the user's own regions and what is not filled are parted by the line.
 */

/** Areas that differ by less than this share are the same: the last places of a sum go by the order of the mesh's triangles, which is not the same on the page as in a summary. */
const SAME_AREA = 1e-9;
const isMore = (a: number, b: number): boolean => a - b > SAME_AREA * Math.max(a, b);

/** Some pieces of a layer, by how much they are and where: `middle`, their centroid. */
interface Extent {
  area: number;
  middle: readonly number[];
}
const extentOf = (part: Partition, pieces: readonly number[]): Extent => {
  const area = pieces.reduce((s, c) => s + part.areas[c], 0);
  return { area, middle: [0, 1, 2].map((k) => pieces.reduce((s, c) => s + part.moments[3 * c + k], 0) / area) };
};
/** The larger one. Two as good as equal: the lower one in the model's own coordinates counts as the larger. */
function exceeds(a: Extent, b: Extent): boolean {
  if (isMore(a.area, b.area) || isMore(b.area, a.area)) return a.area > b.area;
  for (const k of [2, 1, 0]) {
    const d = a.middle[k] - b.middle[k];
    if (Math.abs(d) > 1e-6 * Math.sqrt(a.area)) return d < 0;
  }
  return false;
}

/** One side of a closed outline: the pieces of the surface in it, and how much it holds. */
interface OutlineSide {
  pieces: readonly number[];
  area: number;
}

/** What a core's faces are told by, for its curves as they are: worked out once, in slices; which outlines have a face, and which pieces are scars, may then change at once (`upperFacesOf`). */
export interface FaceCuts {
  /** The lower layer cut along every closed outline of a face as well, and where the pieces of that meet. */
  fine: Partition;
  borders: PieceBorders;
  edges: EdgeTable;
  /** The lower piece each of them lies in. */
  lowerOf: Int32Array;
  /** Whether another lower piece lies beside each lower piece. */
  parted: Uint8Array;
  /** Which of the borders lie on a core's edge. */
  onEdge: Uint8Array;
  /** The two sides of each outline, by its curve's id; none for one that parts nothing. */
  sides: ReadonlyMap<string, { smaller: OutlineSide; larger: OutlineSide }>;
}

/** The two sides an outline makes of the surface: the largest part (`exceeds`), and all the rest (a line that crosses itself has several). */
function sidesOf(partition: Partition, parts: ReadonlyArray<{ pieces: number[]; area: number }>): { smaller: OutlineSide; larger: OutlineSide } | null {
  if (parts.length < 2) return null;
  const extents = parts.map((p) => extentOf(partition, p.pieces));
  const most = extents.reduce((x, y, i) => (exceeds(y, extents[x]) ? i : x), 0), rest = parts.filter((_, i) => i !== most);
  return { larger: parts[most], smaller: { pieces: rest.flatMap((p) => p.pieces), area: rest.reduce((s, p) => s + p.area, 0) } };
}

/** `cuts`: the mesh edges the lower layer is cut along, and those of the core's edges, as vertex pairs; `outlines`: those of each closed outline. Null: there are none. */
export function* faceCutsSteps(mesh: { positions: ArrayLike<number>; index: ArrayLike<number>; edges: EdgeTable }, lower: Partition, cuts: { lower: readonly number[]; upper: readonly number[] }, outlines: ReadonlyArray<{ id: string; chain: readonly number[] }>): Steps<FaceCuts | null> {
  if (!outlines.length) return null;
  const { positions, index, edges } = mesh;
  const fine = yield* regionsSteps(positions, index, edges, cuts.lower.concat(...outlines.map((o) => o.chain)));
  const borders = yield* pieceBordersSteps(fine, edges, positions);
  const lowerOf = yield* overPiecesSteps(fine, lower);
  const parted = new Uint8Array(lower.count);
  const edgesOn = new Set<number>();
  for (let i = 0; i + 1 < cuts.upper.length; i += 2) edgesOn.add(edgeId(edges, cuts.upper[i], cuts.upper[i + 1]));
  borders.edge.forEach((_, i) => {
    const a = lowerOf[borders.a[i]], b = lowerOf[borders.b[i]];
    if (a !== b) parted[a] = parted[b] = 1;
  });
  const sides = new Map<string, { smaller: OutlineSide; larger: OutlineSide }>();
  for (const { id, chain } of outlines) {
    yield;
    const two = sidesOf(fine, partsAlong(fine, borders, edges, chain));
    if (two) sides.set(id, two);
  }
  return { fine, borders, edges, lowerOf, parted, onEdge: Uint8Array.from(borders.edge, (e) => (edgesOn.has(e) ? 1 : 0)), sides };
}

/** The upper layer cut along the boundary curves alone: its pieces, the one each lower piece lies in, the piece of each upper region (−1: a lower region, none, or a face that follows its outline), and the vertices of those curves. */
export interface UpperCut {
  partition: Partition;
  over: Int32Array;
  component: readonly number[];
  boundary: ReadonlySet<number>;
}

/** How much of each lower piece lies in each upper one: for every two that share any surface their numbers, and how much. */
export interface SharedAreas {
  lower: Int32Array;
  upper: Int32Array;
  area: Float64Array;
}

/** The upper layer as it is, a core's faces that follow their outlines in it. `over`: of several upper pieces a lower one lies in, that with the most of it, those with a face first. */
export interface UpperFaces extends UpperCut {
  /** As it was cut along the boundary curves alone: what is filled, and where a click makes a region, goes by that. */
  cut: UpperCut;
  shared: SharedAreas;
  /** The scars that their arrows alone make scars (`scarsByArrow`), and the upper piece each lies in: where it will be once it is filled. */
  byArrow: ReadonlyMap<string, number>;
  /** What it was put together from: the pieces of `FaceCuts.fine`, and the upper piece of each. Null: no outline has a face, and it is the layer as cut along the boundary curves. */
  made: { from: FaceCuts; upperOf: Int32Array } | null;
}

/** The layers as filling goes by them, and a click of the region tool: the upper one as the boundary curves alone cut it. */
export const fillLayersOf = ({ lower, lowerComponent }: { lower: Partition; lowerComponent: readonly number[] }, cut: Pick<UpperCut, 'partition' | 'over' | 'component'>): FillLayers => ({ lower, lowerComponent, upper: cut.partition, over: cut.over, upperComponent: cut.component });

/** Which upper piece each piece of the `fine` cut is in: the outlines' faces first, the smallest first; then what lies outside them all, parted by the core's edges. Null: no outline has a face. */
function upperPieces(st: RegionInput, q: { lower: Partition; lowerComponent: readonly number[]; cut: UpperCut; faces: FaceCuts; startOf: (v: ArrowEnds) => number }): { upperOf: Int32Array; count: number; ofOutline: Map<string, number>; byArrow: Map<string, number> } | null {
  const { lower, lowerComponent, cut, faces } = q;
  const { fine, borders, lowerOf } = faces;
  const held = faceOutlines(st.curves).flatMap((c) => {
    const side = st.regions.some((r) => followsOutline(r) && r.curveId === c.id) ? faces.sides.get(c.id)?.[c.retouchSide === 'larger' ? 'larger' : 'smaller'] : undefined;
    return side ? [{ id: c.id, ...side }] : [];
  });
  if (!held.length) return null;
  // (as much in two: in the project's order)
  held.sort((a, b) => (isMore(a.area, b.area) ? 1 : isMore(b.area, a.area) ? -1 : 0));
  const upperOf = new Int32Array(fine.count).fill(-1);
  held.forEach((o, k) => {
    for (const p of o.pieces) if (upperOf[p] < 0) upperOf[p] = k;
  });
  const beyond = joinedPieces(fine.count, borders, (i) => !faces.onEdge[i] && upperOf[borders.a[i]] < 0 && upperOf[borders.b[i]] < 0);
  const outside = new Map<number, number>();
  for (let p = 0; p < fine.count; p++) {
    if (upperOf[p] >= 0) continue;
    const root = beyond(p);
    if (!outside.has(root)) outside.set(root, held.length + outside.size);
  }
  for (let p = 0; p < fine.count; p++) if (upperOf[p] < 0) upperOf[p] = outside.get(beyond(p))!;

  // the scars whole: those with a region, and those that filling would give one by their arrow
  const first = new Map<number, string>();
  st.regions.forEach((r, i) => {
    const c = lowerComponent[i] ?? -1;
    if (c >= 0 && !first.has(c)) first.set(c, r.type);
  });
  const scars = new Map<number, string | null>([...first].flatMap(([c, type]) => (type === 'scar' ? [[c, null]] : [])));
  const skip = piecesLeftOut(st.regions, fillLayersOf(q, cut), st.specimen.type);
  for (const [c, id] of scarsByArrow({ specimen: st.specimen.type, partition: lower, skip, scars: st.scars, linked: new Set(st.regions.map((r) => r.scarId)), pieceOf: q.startOf }, (c) => !!faces.parted[c])) scars.set(c, id);
  const shares = new Map<number, Map<number, number>>([...scars.keys()].map((c) => [c, new Map()]));
  for (let p = 0; p < fine.count; p++) {
    const s = shares.get(lowerOf[p]);
    s?.set(upperOf[p], (s.get(upperOf[p]) ?? 0) + fine.areas[p]);
  }
  const whole = new Map([...shares].map(([c, s]) => [c, mostOf(s, held.length)]));
  for (let p = 0; p < fine.count; p++) upperOf[p] = whole.get(lowerOf[p]) ?? upperOf[p];

  // an outline's face stays though a smaller one has all of it; of the rest what has lost all is no piece
  const used = new Set(upperOf), number = new Map<number, number>(held.map((_, k) => [k, k]));
  for (const u of outside.values()) if (used.has(u)) number.set(u, number.size);
  for (let p = 0; p < fine.count; p++) upperOf[p] = number.get(upperOf[p])!;
  return {
    upperOf,
    count: number.size,
    ofOutline: new Map(held.map((o, k) => [o.id, k])),
    byArrow: new Map([...scars].flatMap(([c, id]) => (id ? [[id, number.get(whole.get(c)!)!]] : []))),
  };
}

/** Where most of a scar lies (`shares`: how much in each piece, the first `outlines` of them faces): the face with the most of it (as much in two: the smaller face), unless more of it lies outside them all. */
function mostOf(shares: ReadonlyMap<number, number>, outlines: number): number {
  let face = -1, inFace = 0, rest = -1, inRest = 0, outside = 0;
  for (const [u, area] of [...shares].sort((x, y) => x[0] - y[0])) {
    if (u < outlines) {
      if (face >= 0 && !isMore(area, inFace)) continue;
      face = u;
      inFace = area;
    } else {
      outside += area;
      if (rest >= 0 && !isMore(area, inRest)) continue;
      rest = u;
      inRest = area;
    }
  }
  return face < 0 || (rest >= 0 && isMore(outside, inFace)) ? rest : face;
}

/** Several pieces of a layer made one: `into` the new piece of each. */
function partitionOf(part: Partition, into: Int32Array, count: number): Partition {
  const areas = new Float64Array(count), moments = new Float64Array(3 * count);
  for (let i = 0; i < part.count; i++) {
    areas[into[i]] += part.areas[i];
    for (let k = 0; k < 3; k++) moments[3 * into[i] + k] += part.moments[3 * i + k];
  }
  const region = new Uint32Array(part.region.length);
  for (let t = 0; t < region.length; t++) region[t] = into[part.region[t]];
  return { region, count, areas, moments };
}

/** How long the border of each piece of a layer is that is put together from others: `of`, where those meet; `into`, the piece each of them is in. */
function borderLengths(of: PieceBorders, into: ArrayLike<number>, count: number): Float64Array {
  const length = new Float64Array(count);
  of.length.forEach((l, p) => (length[into[p]] += l));
  // (a border within a piece: counted on both its sides)
  of.along.forEach((l, i) => {
    const a = into[of.a[i]];
    if (a === into[of.b[i]]) length[a] -= 2 * l;
  });
  return length;
}

/**
 * A face with a seed is what the outlines leave of the side of the core's edges its seed lies on (of the whole surface without an edge): the
 * piece the seed lies in, or, where an outline has gone round the seed, the largest piece left there that no other face has, strips but not
 * counted (as in `freeFacesOf`). Several such faces take theirs one after the other, in the project's order; with nothing left one stays in the
 * outline's, and the two are a conflict. `component`: the piece each region lies in by its seed or its outline; `outlines`: how many pieces, the first of the layer, are the outlines'.
 */
function leftToSeeds(regions: Regions, component: readonly number[], q: { cut: UpperCut; faces: FaceCuts; partition: Partition; upperOf: Int32Array; outlines: number; meanEdge: number; size: number | null }): readonly number[] {
  const { cut, faces, partition, upperOf, outlines } = q;
  const within = regions.flatMap((r, i) => (!r.auto && component[i] >= 0 && component[i] < outlines ? [i] : []));
  if (!within.length) return component;
  const length = borderLengths(faces.borders, upperOf, partition.count), strip = stripWidth(q.meanEdge, q.size);
  // (a piece outside the outlines lies on one side of the core's edges, whole)
  const side = new Int32Array(partition.count);
  upperOf.forEach((u, p) => (side[u] = cut.over[faces.lowerOf[p]]));
  const free = new Set<number>();
  for (let u = outlines; u < partition.count; u++) if (!component.includes(u) && !isStrip(partition.areas[u], length[u], strip)) free.add(u);
  const out = [...component];
  for (const i of within) {
    const left = [...free].filter((u) => side[u] === cut.component[i]).map((u) => ({ u, ...extentOf(partition, [u]) }));
    if (!left.length) continue;
    out[i] = left.reduce((x, y) => (exceeds(y, x) ? y : x)).u;
    free.delete(out[i]);
  }
  return out;
}

/**
 * The upper layer with a core's faces, once the lower layer's regions are known; on any other specimen, and while no outline has a face, the
 * layer as it was cut (`cut`). `startOf`: the lower piece an arrow starts in; `pieceAt`: the piece at a point; `size`: the specimen's S. `before`: what this gave the
 * last time; its partition is handed on while nothing in it has changed. Only the pieces are gone through, and once, when they have changed, the triangles.
 */
export function upperFacesOf(st: RegionInput, q: { lower: Partition; lowerComponent: readonly number[]; cut: UpperCut; faces: FaceCuts | null; startOf: (v: ArrowEnds) => number; pieceAt: (part: Partition, p: Vec3) => number; meanEdge: number; size: number | null }, before: UpperFaces | null = null): UpperFaces {
  const { lower, cut, faces } = q;
  const found = st.specimen.type === 'core' && faces ? upperPieces(st, { ...q, faces }) : null;
  if (!found || !faces) return { ...cut, cut, shared: { lower: Int32Array.from({ length: lower.count }, (_, c) => c), upper: cut.over, area: lower.areas }, byArrow: new Map(), made: null };
  const { fine, borders, lowerOf, edges } = faces;
  const { upperOf, count, ofOutline, byArrow } = found;
  const same = !!before?.made && before.made.from === faces && before.partition.count === count && before.made.upperOf.every((u, p) => u === upperOf[p]);
  const partition = same ? before.partition : partitionOf(fine, upperOf, count);
  let boundary = same ? before.boundary : null;
  if (!boundary) {
    const on = new Set(cut.boundary);
    borders.edge.forEach((e, i) => {
      if (upperOf[borders.a[i]] !== upperOf[borders.b[i]]) on.add(edges.v0[e]).add(edges.v1[e]);
    });
    boundary = on;
  }
  const at = st.regions.map((r) => (!isFace(r) || !inUse(r, 'core') ? -1 : r.auto ? (ofOutline.get(r.curveId!) ?? -1) : q.pieceAt(partition, r.seed)));
  const component = leftToSeeds(st.regions, at, { cut, faces, partition, upperOf, outlines: ofOutline.size, meanEdge: q.meanEdge, size: q.size });
  // how much of each lower piece lies where, and where most of it does
  const areas = new Map<number, number>();
  for (let p = 0; p < fine.count; p++) areas.set(lowerOf[p] * count + upperOf[p], (areas.get(lowerOf[p] * count + upperOf[p]) ?? 0) + fine.areas[p]);
  const keys = [...areas.keys()].sort((a, b) => a - b);
  const shared: SharedAreas = { lower: Int32Array.from(keys, (k) => Math.floor(k / count)), upper: Int32Array.from(keys, (k) => k % count), area: Float64Array.from(keys, (k) => areas.get(k)!) };
  const over = new Int32Array(lower.count).fill(-1), most = new Float64Array(lower.count), faced = new Set(component);
  keys.forEach((_, i) => {
    const c = shared.lower[i], u = shared.upper[i];
    const better = over[c] < 0 || (faced.has(u) === faced.has(over[c]) ? isMore(shared.area[i], most[c]) : faced.has(u));
    if (!better) return;
    over[c] = u;
    most[c] = shared.area[i];
  });
  return { partition, over, component, boundary, cut, shared, byArrow, made: { from: faces, upperOf } };
}

/**
 * The piece of the upper layer each scar is of, by its id. A core's: that of the scar's region (of several the largest; a scar lies in one
 * piece whole), or, while it has none on the mesh, that in which its arrow starts, unless the arrow alone makes a scar of the lower piece it
 * starts in: then that one's, which it keeps when it is filled. A flake's: where its arrow starts. `startOf`: the upper piece an arrow starts in (`startPiece`); −1: none.
 */
export function scarPiecesOf(st: Pick<ProjectState, 'scars' | 'regions' | 'specimen'>, q: { lower: Partition; lowerComponent: readonly number[]; upper: Pick<UpperFaces, 'over' | 'byArrow'> }, startOf: (v: ArrowEnds) => number): Map<string, number> {
  const largest = new Map<string, number>();
  if (st.specimen.type === 'core')
    st.regions.forEach((r, i) => {
      const c = q.lowerComponent[i] ?? -1;
      if (r.type !== 'scar' || !r.scarId || c < 0) return;
      const had = largest.get(r.scarId);
      if (had === undefined || isMore(q.lower.areas[c], q.lower.areas[had])) largest.set(r.scarId, c);
    });
  const out = new Map<string, number>();
  if (st.specimen.type === 'generic') return out;
  for (const s of st.scars) {
    const own = largest.get(s.id);
    const piece = own !== undefined ? q.upper.over[own] : (q.upper.byArrow.get(s.id) ?? (s.vector ? startOf(s.vector) : -1));
    if (piece >= 0) out.set(s.id, piece);
  }
  return out;
}

/** What a face of a core is made of: how many scars are of it (those with an arrow alone among them), and how much of its surface is of each kind, in unit². `other`: retouch and the user's own types; `unfilled`: no region yet. The kinds together are the face's area. */
export interface FaceContent {
  regionId: string;
  n_scars: number;
  scar: number;
  cortex: number;
  joint: number;
  damage: number;
  other: number;
  unfilled: number;
}
type FaceKind = Exclude<keyof FaceContent, 'regionId' | 'n_scars'>;

/** Those of a core's faces that lie on the mesh, in the order of the regions; faces in one and the same piece have the same. `scars`: the piece of each scar (`scarPiecesOf`). */
export function faceContentsOf(st: Pick<ProjectState, 'regions' | 'specimen'>, lowerComponent: readonly number[], upper: Pick<UpperFaces, 'component' | 'shared'>, scars: ReadonlyMap<string, number>): FaceContent[] {
  if (st.specimen.type !== 'core') return [];
  const kindOf = (type: string): FaceKind => (type === 'scar' || type === 'cortex' || type === 'joint' || type === 'damage' ? type : 'other');
  const kinds = byPiece(st.regions, lowerComponent, (r) => kindOf(r.type));
  return st.regions.flatMap((r, i): FaceContent[] => {
    const piece = upper.component[i] ?? -1;
    if (piece < 0) return [];
    const out: FaceContent = { regionId: r.id, n_scars: [...scars.values()].filter((p) => p === piece).length, scar: 0, cortex: 0, joint: 0, damage: 0, other: 0, unfilled: 0 };
    upper.shared.upper.forEach((u, k) => {
      if (u === piece) out[kinds.get(upper.shared.lower[k]) ?? 'unfilled'] += upper.shared.area[k];
    });
    return [out];
  });
}

/** A part of a core's surface that is no face yet: its upper piece, its area, and how many scars are of it. */
export interface FreeFace {
  piece: number;
  area: number;
  scars: number;
}

/** Where the pieces of the upper layer meet. `lower`: where those of the lower one do (once an outline has a face it is told by the pieces the layer is put together from). */
export function upperBordersOf(upper: Pick<UpperFaces, 'partition' | 'over' | 'made'>, lower: PieceBorders): PieceBorders {
  const by = upper.made ? upper.made.from.borders : lower, upperOf = upper.made ? upper.made.upperOf : upper.over;
  const between = Array.from(by.edge.keys()).filter((i) => upperOf[by.a[i]] !== upperOf[by.b[i]]);
  return { length: borderLengths(by, upperOf, upper.partition.count), edge: Uint32Array.from(between, (i) => by.edge[i]), along: Float64Array.from(between, (i) => by.along[i]), a: Uint32Array.from(between, (i) => upperOf[by.a[i]]), b: Uint32Array.from(between, (i) => upperOf[by.b[i]]) };
}

/** The upper pieces of a core that no region has yet, the largest first; none while nothing parts the layer. Strips, by the measure of filling, are left out. `borders`: where the pieces meet (`upperBordersOf`). */
export function freeFacesOf(st: Pick<ProjectState, 'specimen'>, upper: Pick<UpperFaces, 'partition' | 'component'>, borders: PieceBorders, scars: ReadonlyMap<string, number>, { meanEdge, size }: { meanEdge: number; size: number | null }): FreeFace[] {
  const { partition, component } = upper, { length } = borders;
  if (st.specimen.type !== 'core' || partition.count < 2) return [];
  const strip = stripWidth(meanEdge, size), taken = new Set(component), count = [...scars.values()];
  return Array.from({ length: partition.count }, (_, piece): FreeFace => ({ piece, area: partition.areas[piece], scars: count.filter((p) => p === piece).length }))
    .filter((f) => f.area > 0 && !taken.has(f.piece) && !isStrip(f.area, length[f.piece], strip))
    .sort((a, b) => b.area - a.area || a.piece - b.piece);
}

// ----------------------------------------------------------------

/** Where the regions lie: the two layers, and the piece of each region in its own. */
export interface RegionLayers {
  lower: Partition;
  upper: Partition | null;
  lowerComponent: readonly number[];
  upperComponent: readonly number[];
}

/** The pieces the regions of a type lie in, in that type's layer (a core's faces first, where a lower region has the same text: `regionsOfType`). A flake's dorsal face takes its backs with it: the same points whether a back is told apart or not (`withIt`). */
function piecesOfType(st: Pick<ProjectState, 'regions' | 'specimen'>, layers: RegionLayers, type: string): { part: Partition | null; upper: boolean; pieces: Set<number>; withIt: Set<number> } {
  const own = new Set(regionsOfType(st.regions, type, st.specimen.type));
  const upper = [...own].some((r) => isFace(r, st.specimen.type));
  const along = type === 'dorsal' && st.specimen.type === 'flake' ? 'back' : null;
  const pieces = new Set<number>(), withIt = new Set<number>();
  st.regions.forEach((r, i) => {
    if (!own.has(r) && r.type !== along) return;
    const c = upper ? layers.upperComponent[i] : layers.lowerComponent[i];
    if (c >= 0) (own.has(r) ? pieces : withIt).add(c);
  });
  return { part: upper ? layers.upper : layers.lower, upper, pieces, withIt };
}

/** The curves of a specimen on its mesh: the mesh edges of each, as vertex pairs in the order it runs, by the curve's id. */
export interface CurvesOnMesh {
  positions: ArrayLike<number>;
  index: ArrayLike<number>;
  edges: EdgeTable;
  /** −1 when the mesh's triangles are wound inward. */
  sign: 1 | -1;
  chains: ReadonlyMap<string, readonly number[]>;
}

/** How much of a curve has a region of a type directly on its left, and how much on its right, as it runs, seen from outside (`GmMesh.sides`). */
export function curveSidesOf(st: Pick<ProjectState, 'regions' | 'specimen'>, layers: RegionLayers, mesh: CurvesOnMesh): NonNullable<GmMesh['sides']> {
  const beside = new Map<string, { left: FaceAtCurve[]; right: FaceAtCurve[] }>();
  return function* (curve, type) {
    let faces = beside.get(curve.id);
    if (!faces) {
      faces = yield* facesAlongSteps(mesh.positions, mesh.index, mesh.edges, mesh.chains.get(curve.id) ?? [], mesh.sign);
      beside.set(curve.id, faces);
    }
    const { part, pieces, withIt } = piecesOfType(st, layers, type);
    const length = (side: readonly FaceAtCurve[]) => (part && pieces.size ? side.reduce((s, x) => s + (pieces.has(part.region[x.face]) || withIt.has(part.region[x.face]) ? x.length : 0), 0) : 0);
    return { left: length(faces.left), right: length(faces.right) };
  };
}

/** The one region of a type, on these layers; a tree of its own for each, kept in `trees` (the caller says how long). */
export function regionSourceOf(st: Pick<ProjectState, 'regions' | 'specimen'>, layers: RegionLayers, positions: ArrayLike<number>, index: ArrayLike<number>, trees: Map<string, TriangleBvh>): GmRegionSource {
  return {
    find(type) {
      const { part, upper, pieces, withIt } = piecesOfType(st, layers, type);
      if (!part || !pieces.size) return { reason: 'region_missing' };
      if (pieces.size > 1) return { reason: 'region_ambiguous' };
      const all = new Set([...pieces, ...withIt]);
      const faces = runSync(facesOfPiecesSteps(part, all));
      const key = `${upper ? 'u' : 'l'}${[...all].sort((a, b) => a - b).join('+')}`;
      let area = 0;
      for (const c of all) area += part.areas[c];
      return {
        faces,
        area,
        bvh: function* () {
          let tree = trees.get(key);
          if (!tree) {
            tree = yield* triangleBvhSteps(positions, index, faces);
            trees.set(key, tree);
          }
          return tree;
        },
      };
    },
  };
}

export interface RegionMesh {
  /** Relative to `offset`; the annotations are in original coordinates. */
  positions: ArrayLike<number>;
  index: ArrayLike<number>;
  offset: Vec3;
}

/** What finds an annotation's place on a mesh without the view: the triangle a point lies on (as on the page: `faceNearest`), the vertex of it, and the way between two vertices along the edges. */
export interface MeshFinder {
  edges: EdgeTable;
  meanEdge: number;
  faceAt: (p: Vec3) => number;
  nearestVertex: (p: Vec3) => number;
  path: (a: number, b: number) => ArrayLike<number> | null;
}

export function* meshFinderSteps(mesh: RegionMesh): Steps<MeshFinder> {
  const { positions: pos, index: idx, offset: o } = mesh;
  const n = Math.floor(pos.length / 3);
  const edges = yield* buildEdgesSteps(idx, n);
  let sum = 0;
  for (let e = 0; e < edges.v0.length; e++) {
    const a = 3 * edges.v0[e], b = 3 * edges.v1[e];
    sum += Math.hypot(pos[a] - pos[b], pos[a + 1] - pos[b + 1], pos[a + 2] - pos[b + 2]);
  }
  const meanEdge = edges.v0.length ? sum / edges.v0.length : 0;
  yield;
  const whole = yield* triangleBvhSteps(pos, idx);
  const local = (p: Vec3): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const faceAt = (p: Vec3): number => whole.faceAt(local(p));
  const nearestVertex = (p: Vec3): number => {
    const f = faceAt(p);
    if (f < 0) return 0;
    const q = local(p);
    let best = idx[3 * f], least = Infinity;
    for (let k = 0; k < 3; k++) {
      const v = idx[3 * f + k];
      const d = (pos[3 * v] - q[0]) ** 2 + (pos[3 * v + 1] - q[1]) ** 2 + (pos[3 * v + 2] - q[2]) ** 2;
      if (d < least) {
        least = d;
        best = v;
      }
    }
    return best;
  };
  const search = new PathSearch(pos, buildAdjacency(idx, n));
  yield;
  const path = (a: number, b: number) => {
    search.start(a, null);
    return search.reach(b) ? search.path(b) : null;
  };
  return { edges, meanEdge, faceAt, nearestVertex, path };
}

/** A project's layers on its mesh: the upper one with a core's faces (`faces`), the upper piece each lower one lies in, the vertices of what parts the upper layer, and each curve's mesh edges by its id. */
export type ProjectLayers = RegionLayers & { upper: Partition; over: Int32Array; upperBoundary: ReadonlySet<number>; faces: UpperFaces; chains: ReadonlyMap<string, readonly number[]> };

/**
 * A project's regions on a mesh, as the app finds them: its curves as mesh edges, cut into two layers, its retouch bands one piece each, a core's faces round their outlines, and each region's piece.
 * `size`: the specimen's S, null without one; it is measured here when it is not given and the faces need it.
 */
export function* projectLayersSteps(st: RegionInput, mesh: RegionMesh, finder: MeshFinder | null = null, size?: number | null): Steps<ProjectLayers> {
  const { positions: pos, index: idx, offset: o } = mesh;
  const { edges, meanEdge, faceAt, nearestVertex, path } = finder ?? (yield* meshFinderSteps(mesh));
  const type = st.specimen.type;
  const chainsOf = function* (curves: readonly Curve[]): Steps<number[][]> {
    const chains: number[][] = [];
    for (const c of curves) chains.push(yield* polylineEdgesSteps(c.points, c.closed, nearestVertex, edges, path));
    return (yield* joinedCurvesSteps(curves, type, chains, pos, meanEdge, path)).chains;
  };
  const chains = yield* chainsOf(st.curves);
  const cuts = layerCurves(st.curves.map((c, i) => ({ attributes: c.attributes, chain: chains[i] })), type);
  const lowerCut = cuts.lower.flatMap((c) => c.chain);
  const raw = yield* regionsSteps(pos, idx, edges, lowerCut);
  const boundary = cuts.upper.flatMap((c) => c.chain);
  const upper = yield* regionsSteps(pos, idx, edges, boundary);
  const rawOver = yield* overPiecesSteps(raw, upper);
  const pieceAt = (part: Partition, p: Vec3): number => {
    const f = faceAt(p);
    return f >= 0 ? part.region[f] : -1;
  };
  // the retouch bands, one piece each
  const bands = new Map<string, { pieces: number[]; area: number }>();
  if (type === 'flake') {
    for (const r of st.regions) {
      const i = r.auto && r.curveId && r.type === 'retouch' ? st.curves.findIndex((c) => c.id === r.curveId) : -1;
      if (i < 0) continue;
      const c = st.curves[i];
      const side = yield* retouchSideSteps(pos, idx, edges, boundary, chains[i], c.retouchSide === 'larger' ? 'larger' : 'smaller');
      if (side) bands.set(c.id, { pieces: yield* bandPiecesSteps(raw, side), area: side.cut.areas[side.piece] });
    }
  }
  const groups = bandGroupsOf(st, raw, bands, pieceAt);
  const { partition: lower, map } = mergePieces(raw, [...groups.values()]);
  const bandPiece = new Map([...groups].map(([id, pieces]) => [id, map[pieces[0]]]));
  const over = new Int32Array(lower.count);
  rawOver.forEach((u, piece) => (over[map[piece]] = u));
  // the platform: the smaller of what the outline parts
  let platformSeed: Vec3 | null = null;
  const outline = type === 'flake' ? st.curves.find((c) => c.attributes.type === PLATFORM_OUTLINE && c.closed) : undefined;
  if (outline) {
    const barrier = (yield* chainsOf([outline])).flat();
    const part = yield* regionsSteps(pos, idx, edges, barrier);
    const found = yield* smallerPieceSteps(pos, idx, edges, barrier, part);
    if (found) platformSeed = [found.seed[0] + o[0], found.seed[1] + o[1], found.seed[2] + o[2]];
  }
  // the pieces beside each back ridge
  const ridges = new Map<string, Set<number>>();
  for (const c of backRidges(st, st.curves)) ridges.set(c.id, yield* piecesBesideSteps(upper, edges, chains[st.curves.indexOf(c)]));
  const lowerComponent = st.regions.map((r) => (!inLowerLayer(st, r) ? -1 : r.curveId ? (bandPiece.get(r.id) ?? -1) : pieceAt(lower, r.seed)));
  const cut: UpperCut = { partition: upper, over, component: upperComponentsOf(st, upper, platformSeed, pieceAt, ridges), boundary: new Set(boundary) };
  // a core's faces round their outlines
  const outlines = type === 'core' ? faceOutlines(st.curves).map((c) => ({ id: c.id, chain: chains[st.curves.indexOf(c)] })) : [];
  const faceCuts = yield* faceCutsSteps({ positions: pos, index: idx, edges }, lower, { lower: lowerCut, upper: boundary }, outlines);
  const starts = new Map<ArrowEnds, number>();
  let s = size ?? null;
  if (faceCuts) {
    if (size === undefined) s = specimenSize((yield* surfaceMeasuresSteps(pos, idx)).volume);
    const on = new Set(lowerCut);
    for (const { vector } of st.scars) {
      if (vector) starts.set(vector, startPiece(vector, { meanEdge, size: s }, (p) => (on.has(nearestVertex(p)) ? -1 : pieceAt(lower, p))));
      yield;
    }
  }
  const faces = upperFacesOf(st, { lower, lowerComponent, cut, faces: faceCuts, startOf: (v) => starts.get(v) ?? -1, pieceAt, meanEdge, size: s });
  return {
    lower,
    upper: faces.partition,
    over: faces.over,
    upperBoundary: faces.boundary,
    faces,
    chains: new Map(st.curves.map((c, i) => [c.id, chains[i]])),
    lowerComponent,
    upperComponent: faces.component,
  };
}

/** The region of the upper layer (a core's face, a flake's) a scar is of: on a flake the one its arrow starts in. */
export interface StartRegion {
  scarId: string;
  regionId: string;
}

/** That of each scar that is of one, in the order of the scars; none of a generic specimen, whose regions make one layer. `pieces`: the upper piece of each scar (`scarPiecesOf`). */
export function startRegionsOf(st: Pick<ProjectState, 'scars' | 'regions' | 'specimen'>, upperComponent: readonly number[], pieces: ReadonlyMap<string, number>): StartRegion[] {
  const { type } = st.specimen;
  if (type === 'generic') return [];
  const at = byPiece(st.regions, upperComponent, (r) => (isFace(r, type) && inUse(r, type) ? r.id : null));
  return st.scars.flatMap((s) => {
    const regionId = at.get(pieces.get(s.id) ?? -1);
    return regionId ? [{ scarId: s.id, regionId }] : [];
  });
}

/**
 * What lies beside an edge is told this far from it along a station's section: so many mean edge lengths, or this share of the specimen's
 * size S (%; there is none on a mesh that is not closed), whichever is more. Nearer, a region's border, which follows mesh edges, may lie on the other side of the edge.
 */
export const STATION_SIDE_PARAMETERS = { STATION_SIDE_EDGES: 2, STATION_SIDE_SIZE_PCT: 1 } as const;
export const stationSideDistance = (meanEdge: number, size: number | null): number => Math.max(STATION_SIDE_PARAMETERS.STATION_SIDE_EDGES * meanEdge, distanceAt(size, STATION_SIDE_PARAMETERS.STATION_SIDE_SIZE_PCT) ?? 0);

/** The regions beside the stations of a curve, by id (null: none), in the order of the stations: on the left and on the right as the curve runs, seen from outside. */
export interface StationRegions {
  curveId: string;
  left: Array<string | null>;
  right: Array<string | null>;
}

/** Those of each curve, from the triangles beside its stations (`facesBeside`): the region of the lower layer there, else that of the upper one. None at all without a region on the mesh. */
export function stationRegionsOf(st: Pick<ProjectState, 'regions' | 'specimen'>, layers: RegionLayers, curves: ReadonlyArray<{ curveId: string; faces: ReadonlyArray<readonly [number | null, number | null]> }>): StationRegions[] {
  const used = new Set(regionsInUse(st));
  const lower = new Map<number, string>(), upper = new Map<number, string>();
  st.regions.forEach((r, i) => {
    if (!used.has(r)) return;
    const up = isFace(r, st.specimen.type);
    const piece = (up ? layers.upperComponent : layers.lowerComponent)[i] ?? -1, inPiece = up ? upper : lower;
    if (piece >= 0 && !inPiece.has(piece)) inPiece.set(piece, r.id);
  });
  if (!lower.size && !upper.size) return [];
  const at = (f: number | null): string | null => (f === null ? null : (lower.get(layers.lower.region[f]) ?? (layers.upper && upper.get(layers.upper.region[f])) ?? null));
  return curves.map(({ curveId, faces }) => ({ curveId, left: faces.map((f) => at(f[0])), right: faces.map((f) => at(f[1])) }));
}

/**
 * The planes fitted to surface regions, by the plane's id: one of all the regions ticked, together (`region`; none without any on the mesh),
 * or one of each region of a type, with its outline for the drawing (`each_region`). `sign`: −1 when the mesh's triangles are wound inward.
 */
export function* regionFitsSteps(st: Pick<ProjectState, 'planes' | 'regions' | 'specimen'>, layers: RegionLayers, mesh: RegionMesh, sign: 1 | -1): Steps<Map<string, RegionFit[]>> {
  const out = new Map<string, RegionFit[]>();
  const scratch = new Float64Array(st.planes.some((p) => p.method === 'region' || p.method === 'each_region') ? Math.floor(mesh.positions.length / 3) : 0);
  for (const p of st.planes) {
    if (p.method === 'region') {
      const lower = new Set<number>(), upper = new Set<number>();
      for (const id of p.regionIds) {
        const i = st.regions.findIndex((r) => r.id === id);
        if ((layers.lowerComponent[i] ?? -1) >= 0) lower.add(layers.lowerComponent[i]);
        if ((layers.upperComponent[i] ?? -1) >= 0) upper.add(layers.upperComponent[i]);
      }
      if (!lower.size && !upper.size) continue;
      const below = yield* facesOfPiecesSteps(layers.lower, lower);
      const above = layers.upper && upper.size ? yield* facesOfPiecesSteps(layers.upper, upper) : [];
      const fit = yield* regionPlaneSteps(mesh.positions, mesh.index, above.length ? Uint32Array.from(new Set([...below, ...above])) : below, mesh.offset, { sign, scratch });
      if (fit) out.set(p.id, [{ regionId: null, ...fit }]);
    } else if (p.method === 'each_region') {
      const own = new Set(regionsOfType(regionsInUse(st), p.regionType ?? '', st.specimen.type)), up = [...own].some((r) => isFace(r, st.specimen.type));
      const part = up ? layers.upper : layers.lower, component = up ? layers.upperComponent : layers.lowerComponent;
      const of = st.regions.flatMap((r, i) => (own.has(r) && (component[i] ?? -1) >= 0 ? [{ id: r.id, piece: component[i] }] : []));
      if (!part || !of.length) continue;
      const faces = yield* facesByPieceSteps(part, new Set(of.map((x) => x.piece)));
      const fits: RegionFit[] = [];
      for (const { id, piece } of of) {
        // (its area as the regions' own table has it)
        const fit = yield* regionPlaneSteps(mesh.positions, mesh.index, faces.get(piece)!, mesh.offset, { sign, scratch, outline: true });
        if (fit) fits.push({ regionId: id, ...fit, area: part.areas[piece] });
      }
      out.set(p.id, fits);
    }
  }
  return out;
}

/** A specimen's points on its mesh, from the project alone: by the lists and the template, or by the grid in its frame (none by a flake's own grids: those look for the mesh along lines, with the view's tree). */
export function* gmOfProjectSteps(st: ProjectState, mesh: RegionMesh, templateAvailable: boolean): Steps<GmResult> {
  const { positions, index, offset } = mesh;
  const t = st.gm.template;
  const byLists = usesTemplate(st.gm, st.specimen.type);
  // only what is carried, and which way a closed curve runs, needs the regions
  const carried = byLists && ticked(st.gm.patches).length > 0 && !!t && st.mesh?.sha256 !== t.sha256;
  const directed = byLists && ticked(st.gm.curves).some((q) => q.closed && !!q.leftRegion);
  const finder = carried || directed ? yield* meshFinderSteps(mesh) : null;
  const layers = finder && (yield* projectLayersSteps(st, mesh, finder));
  return yield* gmSteps(st, {
    positions,
    index,
    offset,
    platformFaces: null,
    templateAvailable,
    regions: layers && regionSourceOf(st, layers, positions, index, new Map()),
    sides: finder && layers && curveSidesOf(st, layers, { positions, index, edges: finder.edges, sign: signedVolume(positions, index) < 0 ? -1 : 1, chains: layers.chains }),
  });
}
