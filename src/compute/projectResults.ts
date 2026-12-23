import { curveLength } from '../core/curveGeometry';
import { measuresEdgeAngle, takesWorkingEdges } from '../core/fields';
import { mmPerUnit } from '../core/format';
import type { EdgeAngleCurve, RetouchAngleCurve, RingSinuosity } from '../core/derived';
import { measuredRings, type EdgeRing } from '../core/edgeRings';
import { retouchSettingsOf, type ProjectState, type Vec3 } from '../core/types';
import { signedVolume } from './curvature';
import { EDGE_ANGLE_METHODS, EDGE_ANGLE_STEP_MM, edgeAnglesOnSteps, edgeSectionsSteps, facesBeside, reachFor } from './edgeAngle';
import { edgeOnMeshSteps } from './edgeRing';
import { EPA_METHODS, flakeAngles, flakeMeasuresSteps, flakeWalksSteps, morphDimensionsSteps, type FlakeAngles, type FlakeMeasures, type FlakeResult, type MorphDimensions } from './flake';
import { measuredLine } from './measuredLine';
import { surfaceMeasuresSteps } from './measure';
import { vertexNormalsSteps } from './meshGeometry';
import { computePlane, type PlaneResult } from './planes';
import { faceContentsOf, facePieces, meshFinderSteps, projectLayersSteps, regionFitsSteps, regionPieces, retouchLayerPieces, scarPiecesOf, startRegionsOf, stationRegionsOf, stationSideDistance, type FaceContent, type MeshFinder, type RegionMesh, type StartRegion, type StationRegions } from './projectRegions';
import { facesOfPiecesSteps, resolveRegions, startPiece, type Partition, type RegionResult, type RegionTotals } from './regions';
import { retouchSectionsSteps } from './retouchAngle';
import { faceOfTrianglesSteps, retouchIndexSteps, segmentFrameSteps, type RetouchCurve, type RetouchIndices } from './retouchIndex';
import { allPcts, distanceAt, specimenSize } from './sampling';
import { edgeSinuosity } from './sinuosity';
import type { Steps } from './steps';
import { meshMomentsSteps, noSourceValues, partingLineSteps, partingRings, symmetryMeshSteps, symmetrySource, symmetrySteps, symmetryValues, type EdgeFinder, type SymmetryValues } from './symmetry';
import { triangleBvhSteps } from './triangleBvh';
import { workingEdgeDetails, type WorkingEdgeRow } from './workingEdge';

/**
 * Which results of a project to measure: the angles at its distances; a flake's measures, some of which go by the level of the bulb's outline; its retouch indices, by the
 * fitted length; and the rest, which goes by no setting but by the annotations (`regions`: the regions, what the edges' stations have beside them, the planes and the
 * symmetry references; `sinuosity`: the edges' waviness and roughness), for a file written before its results were out, or before there were any such.
 */
export interface ResultsAsked {
  angles: boolean;
  measures: boolean;
  retouch: boolean;
  regions: boolean;
  sinuosity: boolean;
}

/** What was asked for (null: it was not, or the specimen is no flake). */
export interface ProjectResults {
  /** The curves' edge angles, and a flake's EPA and bulb angle, at every distance of the settings: those added and the sweeps'. */
  angles: { edge: EdgeAngleCurve[]; flake: FlakeAngles | null } | null;
  measures: FlakeMeasures | null;
  /** A flake's retouch indices, and the angles of the retouch layers at the stations they go by. */
  retouch: { indices: RetouchIndices; angles: RetouchAngleCurve[] } | null;
  /** With the retouch indices, whose columns of these rows go by the fitted length too; on another type of specimen with the regions. */
  workingEdges: WorkingEdgeRow[] | null;
  regions: { results: RegionResult[]; totals: RegionTotals; planes: PlaneResult[]; symmetry: SymmetryValues[]; startRegions: StartRegion[]; coreFaces: FaceContent[]; stationRegions: StationRegions[] } | null;
  /** The edges' waviness and roughness. */
  sinuosity: RingSinuosity[] | null;
}

/**
 * How many rows a project will have in edge_angles.csv and flake_angles.csv: by the stations of its curves' stored edge angles, or (not
 * measured yet) about one for each millimetre of the curve; a flake's angles have their rows whether there is a value or not.
 */
export function expectedAngleRows(st: Readonly<ProjectState>, curves: ReadonlyArray<{ curveId?: string; stations: readonly unknown[] }>): { edge: number; flake: number } {
  const mm = mmPerUnit(st.specimen.unit);
  const edge = allPcts(st.sampling.edge).length, bulb = allPcts(st.sampling.bulb).length;
  const flake = st.specimen.type === 'flake' ? (edge + bulb) * EPA_METHODS.length : 0;
  if (mm === null) return { edge: 0, flake };
  let stations = 0;
  for (const c of st.curves) {
    if (!measuresEdgeAngle(c, st.specimen.type)) continue;
    stations += curves.find((r) => r.curveId === c.id)?.stations.length ?? Math.round((curveLength(measuredLine(c, st)) * mm) / EDGE_ANGLE_STEP_MM);
  }
  return { edge: stations * edge * EDGE_ANGLE_METHODS.length, flake };
}

/** The symmetry references' values, in their order: as the app has them once they are all there. `planes`: the project's, computed. */
function* symmetryOfSteps(st: ProjectState, planes: readonly PlaneResult[], onMesh: EdgeFinder, mesh: RegionMesh, closed: boolean, finder: MeshFinder): Steps<SymmetryValues[]> {
  if (!st.symmetry.length) return [];
  const { positions, index, offset: o } = mesh;
  const moments = yield* meshMomentsSteps(positions, index);
  const centroid: Vec3 = [moments.centroid[0] + o[0], moments.centroid[1] + o[1], moments.centroid[2] + o[2]];
  const model = yield* symmetryMeshSteps(positions, index, closed, moments);
  const out: SymmetryValues[] = [];
  for (const ref of st.symmetry) {
    const src = symmetrySource(ref, st, planes, centroid, onMesh);
    if (!src || typeof src === 'string') {
      out.push(noSourceValues(ref, src ?? undefined));
      continue;
    }
    const { point, normal } = src.plane;
    const chain = src.edge && (yield* partingLineSteps(src.edge, finder.nearestVertex, finder.edges, finder.path)).chain;
    const plane = { point: [point[0] - o[0], point[1] - o[1], point[2] - o[2]] as Vec3, normal };
    out.push(symmetryValues(ref, yield* symmetrySteps(model, { plane, chain, closed }), o));
  }
  return out;
}

/**
 * A project's results on its mesh, from the project alone: for a summary export, where what a project file stored was measured with other
 * settings than the folder's or was not all out when the file was written, and for the sweeps, which no file stores. The same functions as
 * the app's, with a tree of its own in place of the view's.
 */
export function* projectResultsSteps(st: ProjectState, mesh: RegionMesh, asked: ResultsAsked): Steps<ProjectResults> {
  const { positions, index, offset } = mesh;
  const { unit, type } = st.specimen;
  const { edge, bulb, bsa_level_mm, retouch_fit_pct } = st.sampling;
  const measures = type === 'flake' && asked.measures, retouch = type === 'flake' && asked.retouch;
  const out: ProjectResults = { angles: asked.angles ? { edge: [], flake: null } : null, measures: null, retouch: null, workingEdges: null, regions: null, sinuosity: null };
  // the edges found on the mesh: those measured, and those of open curves that a symmetry reference goes by
  const measured = asked.sinuosity ? measuredRings(st) : [];
  const parting = asked.regions ? partingRings(st) : [];
  const found = new Map<string, ReturnType<EdgeFinder>>();
  if (measured.length || parting.length) {
    const normals = yield* vertexNormalsSteps(positions, index);
    for (const ring of [...measured, ...parting]) if (!found.has(ring.id)) found.set(ring.id, yield* edgeOnMeshSteps(ring, { positions, normals, offset }));
  }
  const onMesh = (ring: EdgeRing) => found.get(ring.id) ?? null;
  if (asked.sinuosity) out.sinuosity = measured.map((ring) => ({ curveIds: ring.curves.map((c) => c.id), ...edgeSinuosity(onMesh(ring), ring.closed) }));
  if (!(asked.angles || measures || retouch || asked.regions)) return out;
  const base = yield* surfaceMeasuresSteps(positions, index);
  const { meanEdge, volume } = base;
  const size = specimenSize(volume);
  const candidates = (yield* triangleBvhSteps(positions, index)).planeCandidates;
  // the curves measured (for the retouch alone the stations are enough, which do not go by the distances), and the triangles beside their stations
  const curves: EdgeAngleCurve[] = [];
  const beside: Array<{ curveId: string; faces: ReturnType<typeof facesBeside> }> = [];
  const sign = signedVolume(positions, index) < 0 ? -1 : 1;
  const edgePcts = asked.angles ? allPcts(edge) : [], sideAt = asked.regions ? stationSideDistance(meanEdge, size) : 0;
  const reach = Math.max(sideAt, size === null ? 0 : reachFor(edgePcts.map((k) => distanceAt(size, k)!), mmPerUnit(unit) ?? 1));
  for (const c of st.curves) {
    if (!(asked.angles || asked.regions ? measuresEdgeAngle(c, type) : retouch && takesWorkingEdges(c, type))) continue;
    const line = measuredLine(c, st);
    const input = { positions, index, offset, points: line.points, closed: line.closed, unit, meanEdge, candidates };
    const sections = yield* edgeSectionsSteps(input, reach);
    if (!sections) continue;
    curves.push({ curveId: c.id, ...(yield* edgeAnglesOnSteps({ ...input, size, pcts: edgePcts }, sections)) });
    if (asked.regions) beside.push({ curveId: c.id, faces: facesBeside(sections, sideAt, sign) });
  }
  if (out.angles) out.angles.edge = curves;
  const stationsOf = (id: string) => curves.find((r) => r.curveId === id)?.stations ?? [];
  const pcts = { epa: allPcts(edge), bulb: allPcts(bulb) };
  const angles = type === 'flake' && asked.angles && pcts.epa.length + pcts.bulb.length > 0;
  if (!angles && !measures && !retouch && !asked.regions) return out;

  const finder = yield* meshFinderSteps(mesh);
  const layers = yield* projectLayersSteps(st, mesh, finder, size);
  if (asked.regions) {
    const over = type === 'generic' ? null : { component: layers.upperComponent, partition: layers.upper, over: layers.over };
    const resolved = resolveRegions(st.regions, layers.lowerComponent, layers.lower, base.surfaceArea, over, offset);
    const m = base.vertices.mean, vertices = { ...base.vertices, mean: [m[0] + offset[0], m[1] + offset[1], m[2] + offset[2]] as Vec3 };
    const fits = yield* regionFitsSteps(st, layers, mesh, sign);
    const planes = st.planes.map((p) => computePlane(p, st, vertices, fits.get(p.id) ?? null));
    const pieceAt = (p: Vec3): number => (layers.upperBoundary.has(finder.nearestVertex(p)) ? -1 : (layers.upper.region[finder.faceAt(p)] ?? -1));
    const scars = scarPiecesOf(st, { lower: layers.lower, lowerComponent: layers.lowerComponent, upper: layers.faces }, (v) => startPiece(v, { meanEdge, size }, pieceAt));
    const startRegions = startRegionsOf(st, layers.upperComponent, scars), coreFaces = faceContentsOf(st, layers.lowerComponent, layers.faces, scars);
    out.regions = { ...resolved, planes, symmetry: yield* symmetryOfSteps(st, planes, onMesh, mesh, base.topology.closed, finder), startRegions, coreFaces, stationRegions: stationRegionsOf(st, layers, beside) };
    // each curve measured as a whole (a flake's working edges come with its retouch indices)
    if (type !== 'flake') out.workingEdges = workingEdgeDetails({ curves: st.curves.filter((c) => measuresEdgeAngle(c, type)).map((c) => ({ id: c.id, ...measuredLine(c, st), stations: stationsOf(c.id) })), edges: [], unit, retouch: null, volume }).map((d) => d.row);
  }
  let morph: MorphDimensions | null | undefined;
  const morphOf = function* (): Steps<MorphDimensions | null> {
    return (morph ??= yield* morphDimensionsSteps(positions));
  };
  const facesOf = function* (part: Partition | null, pieces: Set<number>): Steps<Uint32Array | null> {
    return part && pieces.size ? yield* facesOfPiecesSteps(part, pieces) : null;
  };
  const axis = st.flake.axis;
  if (angles || measures) {
    const platform = regionPieces(st.regions, layers.upperComponent, ['platform']);
    const input = { positions, index, offset, matrix: axis?.matrix ?? null, P: axis?.start ?? null, platformFaces: yield* facesOf(layers.upper, platform), unit, meanEdge, candidates };
    let walks: Pick<FlakeResult, 'walks' | 'walksEmpty'>;
    if (measures) {
      const r = yield* flakeMeasuresSteps({
        ...input,
        ends: st.landmarks.filter((l) => l.code === 'platform_end').map((l) => l.point),
        platformArea: input.platformFaces ? [...platform].reduce((s, c) => s + layers.upper.areas[c], 0) : null,
        morph: yield* morphOf(),
        ventralFaces: yield* facesOf(layers.upper, regionPieces(st.regions, layers.upperComponent, ['ventral'])),
        leftOutFaces: yield* facesOf(layers.lower, regionPieces(st.regions, layers.lowerComponent, ['retouch', 'damage'])),
        bsa: { level: bsa_level_mm, ends: st.flake.bsa?.ends ?? null },
        edges: base.edges,
      });
      out.measures = r.measures;
      walks = r;
    } else walks = yield* flakeWalksSteps(input);
    if (angles) out.angles!.flake = flakeAngles(walks, size, unit, pcts);
  }
  if (retouch) {
    const pieces = retouchLayerPieces(st.regions, layers.lowerComponent);
    const lines = st.curves.filter((c) => takesWorkingEdges(c, type)).map((c) => ({ id: c.id, ...measuredLine(c, st) }));
    const along: RetouchCurve[] = [];
    const layerAngles: RetouchAngleCurve[] = [];
    for (const { id, points, closed } of lines) {
      const found = yield* retouchSectionsSteps({ positions, index, offset, points, closed, unit, meanEdge, candidates, pieceOfFace: layers.lower.region, pieces });
      along.push({ curveId: id, closed, length: found?.length ?? 0, stations: found?.result.stations ?? [], sections: found?.sections ?? [] });
      // (as the app keeps them: of the curves with a retouched station)
      if (found?.result.stations.some((s) => s.stretches.length)) layerAngles.push({ curveId: id, ...found.result });
    }
    const settings = retouchSettingsOf(st.flake), matrix = axis?.matrix ?? null;
    const faceOf = yield* faceOfTrianglesSteps(layers.upper.region, facePieces(st.regions, layers.upperComponent));
    const longest = settings.axis === 'longest' || (settings.axis === 'auto' && !matrix);
    const frame = yield* segmentFrameSteps({ positions, index, offset, orientationSign: sign, faceOf, settings, matrix, morph: longest ? yield* morphOf() : null, specimenFrame: st.specimen.frame?.matrix ?? null });
    const result = yield* retouchIndexSteps({ positions, index, offset, faceOf, pieceOfFace: layers.lower.region, pieces, curves: along, unit, meanEdge, volume, fitPct: retouch_fit_pct, frame });
    out.workingEdges = workingEdgeDetails({ curves: lines.map((l) => ({ ...l, stations: stationsOf(l.id) })), edges: st.workingEdges, unit, retouch: result, volume }).map((d) => d.row);
    out.retouch = { indices: result.indices, angles: layerAngles };
  }
  return out;
}
