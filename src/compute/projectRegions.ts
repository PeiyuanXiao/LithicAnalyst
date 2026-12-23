import { backRidges, isBoundaryCurve, isUpperRegion, layerCurves, PLATFORM_OUTLINE, regionsInUse } from '../core/fields';
import type { Curve, ProjectState, Vec3 } from '../core/types';
import { buildAdjacency, signedVolume } from './curvature';
import { gmSteps, ticked, type GmMesh, type GmRegionSource, type GmResult } from './gm';
import { usesTemplate } from './gmTemplate';
import { buildEdgesSteps, type EdgeTable } from './meshGeometry';
import { regionPlaneSteps, type RegionFit } from './planes';
import { assignBands, bandPiecesSteps, mergePieces, retouchSideSteps } from './retouchBand';
import type { RetouchPiece } from './retouchAngle';
import { faceCodeOf } from './retouchIndex';
import { backPiece, facesAlongSteps, facesByPieceSteps, facesOfPiecesSteps, flakeFacePieces, joinOpenEndsSteps, JOIN_REACH_EDGES, overPiecesSteps, piecesBesideSteps, polylineEdgesSteps, regionsSteps, smallerPieceSteps, type ArrowEnds, type FaceAtCurve, type Partition } from './regions';
import { distanceAt } from './sampling';
import { runSync, type Steps } from './steps';
import { PathSearch } from './surfacePath';
import { triangleBvhSteps, type TriangleBvh } from './triangleBvh';

/**
 * Where a project's regions lie on a mesh, from its curves and seeds alone. The app works it out as the annotations change; a summary export has to for every model of
 * the folder, in the batch worker, with neither view nor three.js. What decides which piece a region is stands here for both.
 */

type RegionInput = Pick<ProjectState, 'specimen' | 'regions' | 'curves' | 'flake'>;

/** Whether a region lies in the lower layer of a project: not the upper layer's, nor on another type of specimen one left over that followed a flake's annotations. */
export const inLowerLayer = (st: Pick<ProjectState, 'specimen'>, r: ProjectState['regions'][number]): boolean => !isUpperRegion(r.type, st.specimen.type) && !(st.specimen.type !== 'flake' && r.auto);

/**
 * The piece of each upper region of a project (−1: none, or a lower region): by its seed, or, one that follows other annotations, as they
 * say, unless a region the user typed is there. `ridges`: the pieces beside each back ridge (by its curve's id), for the backs that follow
 * them: of those, the one that is none of the platform, ventral and dorsal faces.
 */
export function upperComponentsOf(st: RegionInput, part: Partition, platformSeed: Vec3 | null, pieceAt: (part: Partition, p: Vec3) => number, ridges: ReadonlyMap<string, ReadonlySet<number>> = new Map()): number[] {
  const out = st.regions.map((r) => (isUpperRegion(r.type, st.specimen.type) && !r.auto ? pieceAt(part, r.seed) : -1));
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

/** Where the regions lie: the two layers, and the piece of each region in its own. */
export interface RegionLayers {
  lower: Partition;
  upper: Partition | null;
  lowerComponent: readonly number[];
  upperComponent: readonly number[];
}

/** The pieces the regions of a type lie in, in that type's layer. A flake's dorsal face takes its backs with it: the same points whether a back is told apart or not (`withIt`). */
function piecesOfType(st: Pick<ProjectState, 'regions' | 'specimen'>, layers: RegionLayers, type: string): { part: Partition | null; upper: boolean; pieces: Set<number>; withIt: Set<number> } {
  const upper = isUpperRegion(type, st.specimen.type);
  const along = type === 'dorsal' && st.specimen.type === 'flake' ? 'back' : null;
  const pieces = new Set<number>(), withIt = new Set<number>();
  st.regions.forEach((r, i) => {
    if (r.type !== type && r.type !== along) return;
    const c = upper ? layers.upperComponent[i] : layers.lowerComponent[i];
    if (c >= 0) (r.type === type ? pieces : withIt).add(c);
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

/** A project's layers on its mesh, the upper piece each lower one lies in, the vertices of the curves that part the upper layer, and each curve's mesh edges by its id. */
export type ProjectLayers = RegionLayers & { upper: Partition; over: Int32Array; upperBoundary: ReadonlySet<number>; chains: ReadonlyMap<string, readonly number[]> };

/** A project's regions on a mesh, as the app finds them: its curves as mesh edges, cut into two layers, its retouch bands one piece each, and each region's piece. */
export function* projectLayersSteps(st: RegionInput, mesh: RegionMesh, finder: MeshFinder | null = null): Steps<ProjectLayers> {
  const { positions: pos, index: idx, offset: o } = mesh;
  const { edges, meanEdge, faceAt, nearestVertex, path } = finder ?? (yield* meshFinderSteps(mesh));
  const type = st.specimen.type;
  const chainsOf = function* (curves: readonly Curve[]): Steps<number[][]> {
    const chains: number[][] = [];
    for (const c of curves) chains.push(yield* polylineEdgesSteps(c.points, c.closed, nearestVertex, edges, path));
    return (yield* joinOpenEndsSteps(chains, curves.map((c) => !c.closed), pos, JOIN_REACH_EDGES * meanEdge, path, curves.map((c) => isBoundaryCurve(c.attributes.type, type)), curves.map((c) => isBoundaryCurve(c.attributes.type, type) || (type === 'flake' && c.attributes.type === 'retouch')))).chains;
  };
  const chains = yield* chainsOf(st.curves);
  const cuts = layerCurves(st.curves.map((c, i) => ({ attributes: c.attributes, chain: chains[i] })), type);
  const raw = yield* regionsSteps(pos, idx, edges, cuts.lower.flatMap((c) => c.chain));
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
  return {
    lower,
    upper,
    over,
    upperBoundary: new Set(boundary),
    chains: new Map(st.curves.map((c, i) => [c.id, chains[i]])),
    lowerComponent: st.regions.map((r) => (!inLowerLayer(st, r) ? -1 : r.curveId ? (bandPiece.get(r.id) ?? -1) : pieceAt(lower, r.seed))),
    upperComponent: upperComponentsOf(st, upper, platformSeed, pieceAt, ridges),
  };
}

/** The region of the upper layer (a core's platforms and flaking surfaces, a flake's faces) an arrow starts in. */
export interface StartRegion {
  scarId: string;
  regionId: string;
}

/** That of each arrow that starts in one, in the order of the scars; none of a generic specimen, whose regions make one layer. `pieceOf`: the upper piece an arrow starts in (`startPiece`). */
export function startRegionsOf(st: Pick<ProjectState, 'scars' | 'regions' | 'specimen'>, upperComponent: readonly number[], pieceOf: (v: ArrowEnds) => number): StartRegion[] {
  const { type } = st.specimen;
  if (type === 'generic') return [];
  const used = new Set(regionsInUse(st));
  const at = new Map<number, string>();
  st.regions.forEach((r, i) => {
    const piece = upperComponent[i] ?? -1;
    if (piece >= 0 && used.has(r) && isUpperRegion(r.type, type) && !at.has(piece)) at.set(piece, r.id);
  });
  if (!at.size) return [];
  return st.scars.flatMap((s) => {
    const regionId = s.vector ? at.get(pieceOf(s.vector)) : undefined;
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
    const up = isUpperRegion(r.type, st.specimen.type);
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
      const up = isUpperRegion(p.regionType ?? '', st.specimen.type);
      const part = up ? layers.upper : layers.lower, component = up ? layers.upperComponent : layers.lowerComponent;
      const of = st.regions.flatMap((r, i) => (r.type === p.regionType && (component[i] ?? -1) >= 0 ? [{ id: r.id, piece: component[i] }] : []));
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
