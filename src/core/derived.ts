import type { IpaBand } from '../compute/ipa';
import { biconeVolumes, coreConfiguration, type CoreConfiguration } from '../compute/bicone';
import type { ConfigBox } from '../compute/configuration';
import type { PrincipalAxes } from '../compute/meshGeometry';
import { EDGE_ANGLE_PARAMETERS, type EdgeAngleResult } from '../compute/edgeAngle';
import type { GmResult } from '../compute/gm';
import { gmConfigSummary, gmInUse } from '../compute/gmTemplate';
import type { RetouchAngleResult } from '../compute/retouchAngle';
import type { RetouchIndices } from '../compute/retouchIndex';
import { FLAKE_PARAMETERS, type FlakeAngles, type FlakeGeometry, type FlakeMeasures, type FlakeResult } from '../compute/flake';
import { WORKING_EDGE_PARAMETERS, type WorkingEdgeRow, type WorkingEdgesDerived } from '../compute/workingEdge';
import { MEASURED_LINE_PARAMETERS, measuredLine } from '../compute/measuredLine';
import { computePlane, type PlaneResult, type RegionFit } from '../compute/planes';
import type { FrameSize } from '../compute/profile';
import type { FaceContent, StartRegion, StationRegions } from '../compute/projectRegions';
import type { RegionResult, RegionTotals } from '../compute/regions';
import { landmarkTable, type LandmarkTable } from '../compute/landmarks';
import { relationResults, type RelationResults } from '../compute/relations';
import { SINUOSITY_PARAMETERS, type EdgeSinuosity } from '../compute/sinuosity';
import { SYMMETRY_PARAMETERS, type SymmetryDerived, type SymmetryValues } from '../compute/symmetry';
import type { EdgeRing } from './edgeRings';
import { facesOf } from './fields';
import { measurementUnit, measurementValue } from './measurements';
import type { MeasureType, ProjectState, Vec3 } from './types';

/**
 * Size and shape of the whole model, measured automatically when it is opened. Length, width and thickness whatever the
 * orientation (as a flake's morphological ones): the largest distance between two vertices, the largest width across it, the
 * range across both; the specimen frame does not change them.
 */
export interface AutoMeasurements {
  length: number;
  width: number;
  thickness: number;
  surfaceArea: number;
  /** Null when the mesh is not closed (no hole filling). */
  volume: number | null;
  /** The specimen's size S, the cube root of its volume: what the angles' distances are percentages of. Null when the mesh is not closed. */
  sizeS: number | null;
  closed: boolean;
}

export interface ManualMeasurementValue {
  id: string;
  label: string;
  type: MeasureType;
  value: number;
  unit: string;
}

/** What a flake's row of flakes.csv and its stored results hold. */
export interface FlakeDerived {
  /** The parameters they were measured with. */
  parameters: typeof FLAKE_PARAMETERS;
  /** Where the specimen frame came from (`technological_axis`, …), or `principal`. */
  frameSource: string;
  measures: FlakeMeasures;
  geometry: FlakeGeometry;
  /** The exterior platform angle and the bulb angle at their distances, with the points they were taken at (none without a distance). */
  angles: FlakeAngles | null;
  /** IPA's band as fitted: technological Y from and to (coordinate units), the area fitted, whether it started at the fallback, the triangles trimmed; null: none was fitted. */
  ipaBand: IpaBand | null;
  /** The BSA's reference plane as fitted: its reach round P and the surface's robust deviation from it (coordinate units); null: none. */
  bsaReference: { radius: number; noise: number } | null;
  /** The level of the bulb's outline these measures were taken at (mm): the BSA, the vertical intervals and IPA go by it. */
  bsaLevel: number;
}

/** One curve's edge angles. */
export type RetouchAngleCurve = RetouchAngleResult & { curveId: string };
export type GmDerived = GmResult & { config: ReturnType<typeof gmConfigSummary> };
export type EdgeAngleCurve = EdgeAngleResult & { curveId: string };
/** One edge's waviness and roughness: of a closed curve, or of the open ones that are its pieces (`core/edgeRings.ts`), in the project's order. */
export type RingSinuosity = EdgeSinuosity & { curveIds: string[] };
/** What was measured of an edge: the results of just its curves. */
export const sinuosityOf = ({ curves }: Pick<EdgeRing, 'curves'>, measured: readonly RingSinuosity[]): RingSinuosity | undefined => measured.find((r) => r.curveIds.length === curves.length && curves.every((c, i) => c.id === r.curveIds[i]));

/**
 * Results computed from the annotations and the mesh (later features add
 * fitted planes, volumes …). They are recomputed whenever their
 * inputs change; the project file stores the latest values next to the inputs
 * so external programs can read them without recomputing. On reading a file
 * the stored values are ignored and recomputed.
 */
export interface DerivedResults {
  /**
   * There (and true) when the file was written before everything here had been computed from its annotations: some of the rest may be
   * missing, or be what it was before the last change. None of it is relied on when the file is read (`upgradeDerived`).
   */
  unfinished?: true;
  /** Null until the mesh has been measured. */
  measurements: AutoMeasurements | null;
  /** The model's size along the specimen frame: its ranges along Y, X and Z; null without a frame. Unlike the measurements above it goes with the frame. */
  frameSize: FrameSize | null;
  /** Principal axes of all vertices (original coordinates; the `all_vertices` plane and the plane frames use them), null until measured. */
  vertices: PrincipalAxes | null;
  manualMeasurements: ManualMeasurementValue[];
  planes: PlaneResult[];
  /** Surface regions found from their seeds (empty until the mesh is partitioned). */
  regions: RegionResult[];
  /** Areas by region type and the cortex ratio; null until the mesh is partitioned. */
  regionTotals: RegionTotals | null;
  /** The region of the upper layer each scar is of, of those that are of one (absent until the mesh is partitioned). */
  startRegions?: StartRegion[];
  /** What each face of a core on the mesh is made of, unit² (absent for a core without a face, and until the mesh is partitioned). */
  coreFaces?: FaceContent[];
  /** Each symmetry reference's planes, sides and mirror deviation, and the parameters (null: no references, or not yet computed). */
  symmetry: SymmetryDerived | null;
  /** Checks of the relations and sequences (scar ids), and the direct relations. */
  relations: RelationResults;
  /** The landmarks, in the order of the exports. */
  landmarks: LandmarkTable;
  /** Volumetric configuration of the core by the box or the bicone model (null without arrows, before the mesh is measured, or for the bicone without the volumes of a symmetry reference on a closed curve). */
  configuration: CoreConfiguration | null;
  /** A flake's measurements (null for a core, or before they are computed). */
  flake: FlakeDerived | null;
  /** The edge angles of the curves measured, with their parameters and the surface average's slab as it was on this mesh, in mm (null: none). */
  edgeAngles: { parameters: typeof EDGE_ANGLE_PARAMETERS & { slab_mm: number }; curves: Array<Omit<EdgeAngleCurve, 'slab_mm'>> } | null;
  /** The region on each side of those curves' stations (absent until the mesh is partitioned). */
  stationRegions?: StationRegions[];
  /** The waviness and roughness of the edges measured, with their parameters (null: no such edge). */
  edgeSinuosity: { parameters: typeof SINUOSITY_PARAMETERS; edges: RingSinuosity[] } | null;
  /** Edges that run along the platform outline: measured from `start` to `end`, not all round their curve. Absent when there are none. */
  measuredLines?: { parameters: typeof MEASURED_LINE_PARAMETERS; curves: Array<{ curveId: string; start: Vec3; end: Vec3 }> };
  /** The retouch layers along the curves measured (null: none). */
  retouchAngles: { curves: RetouchAngleCurve[] } | null;
  /** A flake's retouch indices (absent for a core, or before they are computed). */
  retouchIndices?: RetouchIndices;
  /** A flake's points for geometric morphometrics, and the configuration they were made by (null for a core, or before they are computed). */
  gm: GmDerived | null;
  /** The working edges of the curves measured, and the whole of each curve without any (absent: nothing measured). */
  workingEdges?: WorkingEdgesDerived;
}

/** What derived results need from the mesh (null before it is measured). */
export interface MeshResults {
  /** Some of it is still to be computed from the annotations as they are now. */
  unfinished?: boolean;
  measurements: AutoMeasurements | null;
  /** The model's size along the specimen frame. */
  frameSize?: FrameSize | null;
  /** Principal axes of all vertices, original coordinates. */
  vertices: PrincipalAxes | null;
  regions?: { results: RegionResult[]; totals: RegionTotals } | null;
  /** The region of the upper layer each scar is of (null: not known, as where the arrows have changed since). */
  startRegions?: readonly StartRegion[] | null;
  /** What each face of a core is made of (null: not known). */
  coreFaces?: readonly FaceContent[] | null;
  /** The symmetry references' results, in the order of the references. */
  symmetry?: readonly SymmetryValues[] | null;
  /** The model's box along the specimen frame or the principal axes (volumetric configuration). */
  box?: ConfigBox | null;
  /** A flake's measurements. */
  flake?: FlakeResult | null;
  /** Its EPA and bulb angle. */
  flakeAngles?: FlakeAngles | null;
  /** The fits to regions of the planes that go by them, by plane id. */
  regionFits?: ReadonlyMap<string, readonly RegionFit[]> | null;
  /** The curves' edge angles, and the region on each side of their stations (null: not known). */
  edgeAngles?: readonly EdgeAngleCurve[] | null;
  stationRegions?: readonly StationRegions[] | null;
  /** The edges' waviness and roughness. */
  edgeSinuosity?: readonly RingSinuosity[] | null;
  /** The retouch layers along them. */
  retouchAngles?: readonly RetouchAngleCurve[] | null;
  /** A flake's retouch indices. */
  retouchIndices?: RetouchIndices | null;
  /** A flake's points for geometric morphometrics. */
  gm?: GmResult | null;
  /** The working edges' rows. */
  workingEdges?: readonly WorkingEdgeRow[] | null;
}

/** Where the specimen frame came from, for flakes.csv. */
export const frameSource = (state: Pick<ProjectState, 'specimen'>): string => state.specimen.frame?.source ?? 'principal';

/** A curve's edge angles as they are stored: without the points they were taken at, and without the slab, which is with the parameters. */
const storedEdgeAngles = ({ slab_mm: _slab, ...r }: EdgeAngleCurve): Omit<EdgeAngleCurve, 'slab_mm'> => ({ ...r, stations: r.stations.map(({ at: _at, ...s }) => s) });

/** The edges not measured along all of their curve, and where that part of them ends (nothing when there are none). */
function measuredLines(state: Readonly<ProjectState>): Pick<DerivedResults, 'measuredLines'> {
  const curves = state.curves.flatMap((c) => {
    const line = measuredLine(c, state);
    return line.points === c.points ? [] : [{ curveId: c.id, start: line.points[0], end: line.points[line.points.length - 1] }];
  });
  return curves.length ? { measuredLines: { parameters: MEASURED_LINE_PARAMETERS, curves } } : {};
}

export function computeDerived(state: Readonly<ProjectState>, mesh: MeshResults | null = null): DerivedResults {
  const auto = mesh?.measurements ?? null;
  return {
    ...(!mesh || mesh.unfinished ? { unfinished: true as const } : {}),
    measurements: auto ? { ...auto } : null,
    frameSize: state.specimen.frame && mesh?.frameSize ? { ...mesh.frameSize } : null,
    vertices: mesh?.vertices ? structuredClone(mesh.vertices) : null,
    manualMeasurements: state.measurements.map((m) => ({
      id: m.id,
      label: m.label,
      type: m.type,
      value: measurementValue(m),
      unit: measurementUnit(m, state.specimen.unit),
    })),
    planes: state.planes.map((p) => computePlane(p, state, mesh?.vertices ?? null, mesh?.regionFits?.get(p.id) ?? null)),
    regions: mesh?.regions?.results ?? [],
    regionTotals: mesh?.regions?.totals ?? null,
    ...(mesh?.startRegions ? { startRegions: [...mesh.startRegions] } : {}),
    ...(mesh?.coreFaces && state.specimen.type === 'core' && facesOf(state).length ? { coreFaces: [...mesh.coreFaces] } : {}),
    symmetry: mesh?.symmetry?.length ? { parameters: SYMMETRY_PARAMETERS, refs: structuredClone([...mesh.symmetry]) } : null,
    relations: relationResults(state),
    landmarks: landmarkTable(state),
    configuration: state.specimen.type === 'core' ? coreConfiguration(state, mesh?.box ?? null, biconeVolumes(state, mesh?.symmetry)) : null,
    flake: state.specimen.type === 'flake' && mesh?.flake ? { parameters: FLAKE_PARAMETERS, frameSource: frameSource(state), measures: mesh.flake.measures, geometry: mesh.flake.geometry, angles: mesh.flakeAngles ?? null, ipaBand: mesh.flake.ipaBand, bsaReference: mesh.flake.bsaReference, bsaLevel: mesh.flake.bsaLevel } : null,
    edgeAngles: mesh?.edgeAngles?.length ? { parameters: { ...EDGE_ANGLE_PARAMETERS, slab_mm: mesh.edgeAngles[0].slab_mm }, curves: mesh.edgeAngles.map(storedEdgeAngles) } : null,
    ...(mesh?.stationRegions ? { stationRegions: [...mesh.stationRegions] } : {}),
    edgeSinuosity: mesh?.edgeSinuosity?.length ? { parameters: SINUOSITY_PARAMETERS, edges: [...mesh.edgeSinuosity] } : null,
    retouchAngles: mesh?.retouchAngles?.length ? { curves: [...mesh.retouchAngles] } : null,
    ...(state.specimen.type === 'flake' && mesh?.retouchIndices ? { retouchIndices: mesh.retouchIndices } : {}),
    gm: mesh?.gm && (state.specimen.type === 'flake' || gmInUse(state.gm, state.specimen.type)) ? { config: structuredClone(gmConfigSummary(state.gm)), ...mesh.gm } : null,
    ...(mesh?.workingEdges?.length ? { workingEdges: { parameters: WORKING_EDGE_PARAMETERS, edges: [...mesh.workingEdges] } } : {}),
    ...measuredLines(state),
  };
}
