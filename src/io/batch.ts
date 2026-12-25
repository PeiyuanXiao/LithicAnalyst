import { icc21 } from '../compute/agreement';
import { biconeVolumes, coreConfiguration, type CoreConfiguration } from '../compute/bicone';
import { SINUOSITY_PARAMETERS } from '../compute/sinuosity';
import { alike, hollowSide, partingRings, SYMMETRY_PARAMETERS, symmetryRing, type SymmetryReason, type SymmetryValues } from '../compute/symmetry';
import { storedBox, type ConfigBox } from '../compute/configuration';
import { landmarkTable } from '../compute/landmarks';
import type { PrincipalAxes } from '../compute/meshGeometry';
import { computePlane, type PlaneFit, type PlaneResult, type RegionFit } from '../compute/planes';
import type { FaceContent, StartRegion, StationRegions } from '../compute/projectRegions';
import type { RegionResult, RegionTotals } from '../compute/regions';
import { BULB_LEVEL_MEASURES, flakeAngles, type FlakeAngles, type FlakeMeasures, type FlakeResult } from '../compute/flake';
import type { AlongFrames, FrameSize, ProfileRow } from '../compute/profile';
import type { ProjectResults, ResultsAsked } from '../compute/projectResults';
import { allPcts, distanceAt, specimenSize } from '../compute/sampling';
import { runSync, type Steps } from '../compute/steps';
import type { RetouchIndices } from '../compute/retouchIndex';
import { EDGE_RETOUCH_KEYS, type WorkingEdgesDerived, type WorkingEdgeRow } from '../compute/workingEdge';
import { gmAnchorRows, gmMissingInputs, gmTotal, type GmMissing } from '../compute/gm';
import { gmInUse, usesTemplate, type GmManifest } from '../compute/gmTemplate';
import { sinuosityOf, type AutoMeasurements, type EdgeAngleCurve, type FlakeDerived, type GmDerived, type MeshResults, type RetouchAngleCurve, type RingSinuosity } from '../core/derived';
import { measuredRings } from '../core/edgeRings';
import { facesOf, followsOutline, hasWorkingEdges, measuresEdgeAngle, type SpecimenType } from '../core/fields';
import { mmPerUnit } from '../core/format';
import { measurementValue } from '../core/measurements';
import { hasVector, type GmConfig, type ProjectState, type Sampling, type Vec3 } from '../core/types';
import { configurationCsv, coreFacesCsv, csvCell, curveCsv, edgeAnglesCsv, edgeSinuosityCsv, flakeAnglesCsv, invasivenessCsv, retouchAnglesCsv, retouchRegionsCsv, retouchStationsCsv, flakesCsv, flakingSurfacesCsv, fmt, framesCsv, manualMeasurementsCsv, measurementsCsv, planesCsv, profileCsv, regionsCsv, relationsCsv, scarVectorCsv, seriesCsv, symmetryCsv, workingEdgesCsv, type CsvOptions } from './csv';
import { gmDefinitions, gmLandmarksCsv, gmModelsCsv, landmarksCsv, landmarksFcsv, landmarksTps, type GmKinds } from './landmarks';
import { fileStem } from './saveFile';

/** One specimen of a batch: its project (or a fresh one), measured on its model. */
export interface BatchSpecimen {
  /** The model's path in the folder. */
  file: string;
  state: ProjectState;
  /** Its project file was written before its results were all out: none of them was taken from it, and all are measured for the export (`resultsToMeasure`). */
  unfinished?: boolean;
  auto: AutoMeasurements;
  /** The model's size along the specimen frame, and its widths and thicknesses along its length (null: no frame; measured for the export, whatever the project file says). */
  frameSize?: FrameSize | null;
  profile?: readonly ProfileRow[] | null;
  /** Recomputed from the project's inputs. */
  planes: PlaneResult[];
  /** Recomputed from the project's inputs and the model's box (the bicone: and the stored volumes of its symmetry reference). */
  configuration: CoreConfiguration | null;
  /** From the project file's derived results (the values the app last computed). */
  regions: RegionResult[];
  regionTotals: RegionTotals | null;
  /** The region of the upper layer each scar is of (null: the file does not say). */
  startRegions?: readonly StartRegion[] | null;
  /** What each face of a core is made of (null: the file does not say). */
  coreFaces?: readonly FaceContent[] | null;
  /** The symmetry references' results, from the project file's derived results. */
  symmetry: SymmetryValues[];
  /** A flake's measurements (null for a core): from the project file's derived results, like what follows, or measured for the export when those were with other settings (`resultsToMeasure`). */
  flake: FlakeMeasures | null;
  /** The level of the bulb's outline they were taken at, in mm (null: the file does not say). */
  bsaLevel?: number | null;
  /** Its EPA and bulb angle. */
  flakeAngles?: FlakeAngles | null;
  /** The curves' edge angles. */
  edgeAngles: readonly EdgeAngleCurve[];
  /** The region on each side of their stations (null: the file does not say). */
  stationRegions?: readonly StationRegions[] | null;
  /** The curves' waviness and roughness. */
  edgeSinuosity?: readonly RingSinuosity[];
  /** The retouch layers along them. */
  retouchAngles: readonly RetouchAngleCurve[];
  /** A flake's retouch indices (null: none). */
  retouchIndices?: RetouchIndices | null;
  /** The working edges' rows. */
  workingEdges?: readonly WorkingEdgeRow[];
  /** The points for geometric morphometrics, from the project file's derived results; those of another configuration are made anew before the tables. */
  gm: GmDerived | null;
  /** Each observer's manual measurements (annotator → label → value), from every project file of the model, for the ICC; empty but on the model's first. */
  observers: Map<string, Record<string, number>>;
  /**
   * Whether this is the model's first project file (its own, else the first found; or a fresh project): a model has one set of rows per
   * project file, but only the first gives the points of geometric morphometrics and the ICC's observers. Absent: the first.
   */
  primary?: boolean;
}

/** A project of a model in a batch: its annotations and the results it stored. */
export interface BatchProject {
  /** Its file in the folder (null for a fresh project of a model without one). */
  path: string | null;
  state: ProjectState;
  derived: Record<string, unknown>;
  /** Version of the app that wrote it. */
  appVersion: string;
}

/** What a batch row needs from the mesh for one project: the automatic measurements and the box along its frame, and the vertices' principal axes; and its size and profile along its frames (absent: it has none, or the model could not be read again). */
export interface ModelMeasures {
  along?: AlongFrames | null;
  auto: AutoMeasurements;
  vertices: PrincipalAxes | null;
  box: ConfigBox | null;
}

const isVec = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));

/** The vertices' principal axes as stored in a project file, or null. */
function storedAxes(v: unknown): PrincipalAxes | null {
  const a = v as PrincipalAxes | null | undefined;
  return a && isVec(a.mean) && Array.isArray(a.axes) && a.axes.length === 3 && a.axes.every(isVec) && Array.isArray(a.variances) ? a : null;
}

const REASONS = ['no_source', 'not_closed', 'no_cut', 'curve_crosses', 'negative_volume', 'too_short', 'overlap'] as const satisfies readonly SymmetryReason[];

/**
 * A reference's results as a project file stores them; one of stage 34 (before the three symmetries) has the sides' values only:
 * the volume and area symmetries follow from them, the shape symmetry is empty. Volumes stored with one of them negative count as none.
 */
export function storedSymmetryValues(raw: unknown): SymmetryValues | null {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
  if (!r || typeof r.id !== 'string') return null;
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const why = (v: unknown) => REASONS.find((x) => x === v) ?? null;
  const rs = (r.reasons && typeof r.reasons === 'object' ? r.reasons : {}) as Record<string, unknown>;
  const pl = r.plane as { point?: unknown; normal?: unknown } | null | undefined;
  const vec = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === 'number' && Number.isFinite(x));
  const a = num(r.volumeA), b = num(r.volumeB);
  const hollow = a !== null && b !== null && hollowSide(a, b);
  const v: Omit<SymmetryValues, 'volumeSymmetry' | 'areaSymmetry'> = {
    id: r.id,
    plane: pl && vec(pl.point) && vec(pl.normal) ? { point: [...pl.point] as Vec3, normal: [...pl.normal] as Vec3 } : null,
    shapeSymmetry: num(r.shapeSymmetry),
    volumeA: hollow ? null : a,
    volumeB: hollow ? null : b,
    areaA: num(r.areaA),
    areaB: num(r.areaB),
    deviationMean: num(r.deviationMean),
    deviationRms: num(r.deviationRms),
    deviationP95: num(r.deviationP95),
    reasons: { volume: hollow ? 'negative_volume' : why(rs.volume), area: why(rs.area), shape: why('shape' in rs ? rs.shape : rs.volume), deviation: why(rs.deviation) },
  };
  const of = (a: number | null, b: number | null) => (a !== null && b !== null ? alike(a, b) : null);
  return { ...v, volumeSymmetry: hollow ? null : (num(r.volumeSymmetry) ?? of(a, b)), areaSymmetry: num(r.areaSymmetry) ?? of(v.areaA, v.areaB) };
}

/** What the symmetry references' results are stored with: their edges. */
type WithReferences = Pick<ProjectState, 'symmetry' | 'curves' | 'specimen'>;

/** The references' results a project file stores (null: none); of those on open curves none that were found by other rules than the present ones (they are measured again). */
function storedReferences(derived: Record<string, unknown>, state: WithReferences): SymmetryValues[] | null {
  const d = derived.symmetry as { parameters?: unknown; refs?: unknown } | null | undefined;
  if (!Array.isArray(d?.refs)) return null;
  const all = d.refs.flatMap((r) => storedSymmetryValues(r) ?? []);
  if (JSON.stringify(d.parameters) === JSON.stringify(SYMMETRY_PARAMETERS)) return all;
  return all.filter((v) => !partingRings({ ...state, symmetry: state.symmetry.filter((ref) => ref.id === v.id) }).length);
}

/**
 * The symmetry references' results as stored in a project file. A file of before stage 34 stored an upper / lower `split` instead:
 * its volumes stand for those of S1, the reference it became (parseProject).
 */
export function storedSymmetry(derived: Record<string, unknown>, state: WithReferences): SymmetryValues[] {
  const refs = storedReferences(derived, state);
  if (refs) return refs;
  const s = derived.split as { upper?: unknown; lower?: unknown } | null | undefined;
  const ref = state.symmetry.length === 1 ? state.symmetry[0] : null;
  if (!ref || !s || typeof s.upper !== 'number' || typeof s.lower !== 'number' || !Number.isFinite(s.upper) || !Number.isFinite(s.lower)) return [];
  const v = storedSymmetryValues({ id: ref.id, volumeA: s.upper, volumeB: s.lower });
  return v ? [v] : [];
}

/** The fits to regions of a plane that goes by them, as stored with the results (they need the mesh and the regions to compute again). */
function storedRegionFits(planes: unknown, id: string): RegionFit[] | null {
  const p = Array.isArray(planes) ? (planes as PlaneResult[]).find((x) => x.id === id) : undefined;
  const fit = (f: PlaneFit, regionId: string | null): RegionFit[] => (f.valid && f.center && f.normal ? [{ regionId, centroid: f.center, normal: f.normal, count: f.inputCount, rms: f.rms ?? null, area: f.area ?? null }] : []);
  return p?.method === 'region' ? fit(p, null) : p?.method === 'each_region' && Array.isArray(p.regions) ? p.regions.flatMap((r) => fit(r, r.regionId)) : null;
}

/** The automatic measurements as stored in a project file, or null (also when taken along a frame, as before: measured again). */
function storedAuto(v: unknown): AutoMeasurements | null {
  const m = v as (AutoMeasurements & { frame?: unknown }) | null | undefined;
  return m && m.frame === undefined && [m.length, m.width, m.thickness, m.surfaceArea].every((x) => typeof x === 'number' && Number.isFinite(x)) ? { ...m, sizeS: specimenSize(m.volume) } : null;
}

/** The model's size along the specimen frame as stored in a project file, or null. */
function storedSize(v: unknown): FrameSize | null {
  const s = v as FrameSize | null | undefined;
  return s && [s.length, s.width, s.thickness].every((x) => typeof x === 'number' && Number.isFinite(x)) ? { length: s.length, width: s.width, thickness: s.thickness } : null;
}

/** A flake's EPA and bulb angle as stored in a project file, or null. */
const storedFlakeAngles = (derived: Record<string, unknown>): FlakeAngles | null => {
  const a = (derived.flake as FlakeDerived | null | undefined)?.angles;
  return a && Array.isArray(a.epa?.pcts) && Array.isArray(a.bulb?.pcts) ? a : null;
};

/** The curves' edge angles as stored in a project file (none stored: empty). `slab_mm` is missing from those stored before the slab went by the mesh. */
const storedEdgeAngles = (derived: Record<string, unknown>): EdgeAngleCurve[] => {
  const d = derived.edgeAngles as { parameters?: { slab_mm?: number }; curves?: EdgeAngleCurve[] } | null | undefined;
  return Array.isArray(d?.curves) ? d.curves.map((c) => ({ ...c, slab_mm: d.parameters?.slab_mm as number })) : [];
};

/** The edges' waviness and roughness as stored; none when they were measured by other rules than the present ones (they are measured again). */
const storedEdgeSinuosity = (derived: Record<string, unknown>): RingSinuosity[] => {
  const d = derived.edgeSinuosity as { parameters?: unknown; edges?: RingSinuosity[] } | null | undefined;
  return Array.isArray(d?.edges) && JSON.stringify(d.parameters) === JSON.stringify(SINUOSITY_PARAMETERS) ? d.edges : [];
};

const storedStationRegions = (derived: Record<string, unknown>): StationRegions[] | null => (Array.isArray(derived.stationRegions) ? (derived.stationRegions as StationRegions[]) : null);

/**
 * What a project file stored of its model's results, as `computeDerived` takes them: to write the project again without opening the
 * model (an import of the folder's IGES files changes only scars, which none of these depend on; what does is computed anew, but for the
 * regions the arrows start in: not known until the model is opened). `state`: the project's.
 */
export function storedMeshResults(derived: Record<string, unknown>, state: WithReferences): MeshResults {
  const d = derived as Record<string, unknown> & { regions?: unknown; flake?: { measures?: unknown; geometry?: unknown; angles?: unknown } | null; retouchAngles?: { curves?: unknown } | null; workingEdges?: { edges?: unknown } | null };
  const fits = new Map<string, RegionFit[]>();
  for (const p of Array.isArray(d.planes) ? (d.planes as PlaneResult[]) : []) {
    const fit = storedRegionFits(d.planes, p.id);
    if (fit) fits.set(p.id, fit);
  }
  return {
    unfinished: d.unfinished === true,
    measurements: storedAuto(d.measurements),
    frameSize: storedSize(d.frameSize),
    vertices: storedAxes(d.vertices),
    regions: Array.isArray(d.regions) && d.regionTotals ? { results: d.regions as RegionResult[], totals: d.regionTotals as RegionTotals } : null,
    symmetry: storedReferences(d, state),
    box: storedBox(d.configuration),
    flake: d.flake?.measures && d.flake.geometry ? ({ measures: d.flake.measures, geometry: d.flake.geometry } as FlakeResult) : null,
    flakeAngles: storedFlakeAngles(d),
    regionFits: fits,
    edgeAngles: storedEdgeAngles(d),
    stationRegions: storedStationRegions(d),
    edgeSinuosity: storedEdgeSinuosity(d),
    retouchAngles: Array.isArray(d.retouchAngles?.curves) ? (d.retouchAngles!.curves as RetouchAngleCurve[]) : null,
    retouchIndices: (d.retouchIndices as RetouchIndices | undefined) ?? null,
    gm: (d.gm as MeshResults['gm']) ?? null,
    workingEdges: Array.isArray(d.workingEdges?.edges) ? (d.workingEdges!.edges as WorkingEdgeRow[]) : null,
  };
}

/**
 * The results a project stored can stand for its model's (no need to read the
 * mesh): written by this version of the app, with the automatic measurements,
 * — when it has planes — the vertices' axes and — when it has arrows — the box of
 * its volumetric configuration (not needed by the bicone, which uses the stored volumes of its symmetry reference). (The checksum is checked by the caller: the
 * project is the model's by its `mesh.sha256`.)
 */
export function savedResultsUsable(p: BatchProject, appVersion: string): boolean {
  return (
    p.appVersion === appVersion &&
    !!storedAuto(p.derived.measurements) &&
    (!p.state.planes.length || !!storedAxes(p.derived.vertices)) &&
    (!p.state.scars.some(hasVector) || p.state.specimen.type !== 'core' || p.state.configuration.model === 'bicone' || !!storedBox(p.derived.configuration))
  );
}

/** The stored results of a project that passes savedResultsUsable. */
export const savedMeasures = (p: BatchProject): ModelMeasures => ({ auto: storedAuto(p.derived.measurements)!, vertices: storedAxes(p.derived.vertices), box: storedBox(p.derived.configuration) });

/**
 * The specimens of one model in a batch export, one per project file (each with the results it stored, or those measured for it): the
 * model's own project (or a fresh one) first, the others by annotator. Every project of the model is an observer for the ICC (told apart
 * by annotator, else by file), with its manual measurements: what is computed from the annotations is not compared (34d), and can be
 * from the rows of each project. The same for stored and recomputed measures, so both give the same tables.
 */
export function batchSpecimens(file: string, primary: { project: BatchProject; measures: ModelMeasures }, projects: ReadonlyArray<{ project: BatchProject; measures: ModelMeasures }>): BatchSpecimen[] {
  const observers = new Map<string, Record<string, number>>();
  for (const { project: p } of projects) {
    const st = p.state;
    const who = st.specimen.annotator || p.path || '';
    if (observers.has(who)) continue;
    const values: Record<string, number> = {};
    for (const m of st.measurements) values[m.label] = measurementValue(m);
    observers.set(who, values);
  }
  const others = projects
    .filter((x) => x.project !== primary.project)
    .sort((x, y) => compareText(x.project.state.specimen.annotator, y.project.state.specimen.annotator) || compareText(x.project.path ?? '', y.project.path ?? ''));
  return [{ ...specimenOf(file, primary.project, primary.measures), observers, primary: true }, ...others.map((x) => ({ ...specimenOf(file, x.project, x.measures), observers: new Map(), primary: false }))];
}

/** The model's first specimen of a batch export (`batchSpecimens`). */
export const batchSpecimen = (file: string, primary: { project: BatchProject; measures: ModelMeasures }, projects: ReadonlyArray<{ project: BatchProject; measures: ModelMeasures }>): BatchSpecimen => batchSpecimens(file, primary, projects)[0];

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** One project file's rows of a batch export: its annotations, the results it stored, and its model's measures. */
function specimenOf(file: string, project: BatchProject, measures: ModelMeasures): Omit<BatchSpecimen, 'observers' | 'primary'> {
  const { state, derived } = project;
  // what a file stored under another type is not exported under this one
  const symmetry = storedSymmetry(derived, state);
  return {
    file,
    state,
    unfinished: derived.unfinished === true,
    auto: measures.auto,
    frameSize: measures.along?.size ?? null,
    profile: measures.along?.profile ?? null,
    planes: state.planes.map((p) => computePlane(p, state, measures.vertices, storedRegionFits(derived.planes, p.id))),
    configuration: state.specimen.type === 'core' ? coreConfiguration(state, measures.box, biconeVolumes(state, symmetry)) : null,
    regions: (derived.regions as BatchSpecimen['regions']) ?? [],
    regionTotals: (derived.regionTotals as BatchSpecimen['regionTotals']) ?? null,
    startRegions: Array.isArray(derived.startRegions) ? (derived.startRegions as StartRegion[]) : null,
    coreFaces: Array.isArray(derived.coreFaces) ? (derived.coreFaces as FaceContent[]) : null,
    symmetry,
    flake: state.specimen.type === 'flake' ? ((derived.flake as FlakeDerived | null | undefined)?.measures ?? null) : null,
    bsaLevel: (derived.flake as Partial<FlakeDerived> | null | undefined)?.bsaLevel ?? null,
    flakeAngles: state.specimen.type === 'flake' ? storedFlakeAngles(derived) : null,
    edgeAngles: storedEdgeAngles(derived),
    stationRegions: storedStationRegions(derived),
    edgeSinuosity: storedEdgeSinuosity(derived),
    retouchAngles: state.specimen.type === 'flake' ? ((derived.retouchAngles as { curves?: RetouchAngleCurve[] } | null | undefined)?.curves ?? []) : [],
    retouchIndices: state.specimen.type === 'flake' ? ((derived.retouchIndices as RetouchIndices | null | undefined) ?? null) : null,
    // a core's or a generic specimen's: one row per curve measured, its whole length (working edges are a flake's)
    workingEdges: ((derived.workingEdges as WorkingEdgesDerived | null | undefined)?.edges ?? []).filter((e) => hasWorkingEdges(state.specimen.type) || !e.label),
    gm: (derived.gm as GmDerived | null | undefined) ?? null,
  };
}

/**
 * A specimen with the settings of a summary (the folder's; null: its own), before anything is measured again: no angles where no distance
 * is asked for, those of a flake without an axis at the distances there are now (all empty); and, where nothing is marked as retouched, the
 * fitted length as it is now, which no value of the retouch indices goes by then.
 */
export function withSampling(s: BatchSpecimen, sampling: Sampling | null): BatchSpecimen {
  const settings = structuredClone(sampling ?? s.state.sampling);
  const { specimen, flake } = s.state;
  const pcts = { epa: allPcts(settings.edge), bulb: allPcts(settings.bulb) };
  const stored = specimen.type === 'flake' && !flake.axis ? flakeAngles({ walks: null, walksEmpty: null }, s.auto.sizeS, specimen.unit, pcts) : s.flakeAngles;
  const r = s.retouchIndices, mm = mmPerUnit(specimen.unit), w = distanceAt(s.auto.sizeS, settings.retouch_fit_pct);
  return {
    ...s,
    state: { ...s.state, sampling: settings },
    edgeAngles: pcts.epa.length ? s.edgeAngles : [],
    flakeAngles: pcts.epa.length + pcts.bulb.length ? stored : null,
    retouchIndices: r && !r.stations.length && !retouched(s.state) ? { ...r, fitPct: settings.retouch_fit_pct, fitLength: w === null || mm === null ? null : w * mm } : r,
  };
}

const retouched = (st: Pick<ProjectState, 'regions'>): boolean => st.regions.some((r) => r.type === 'retouch');
/** Whether a core's face with a seed was in conflict while an outline had a face: with nothing left of its side, or left there by a build in which such a face did not go to what the outline leaves. */
const seedConflict = ({ state: st, regions }: BatchSpecimen): boolean =>
  st.specimen.type === 'core' && st.regions.some(followsOutline) && facesOf(st).some((f) => !f.auto && regions.some((r) => r.id === f.id && r.conflict));

/**
 * Which of a specimen's stored results were measured with other settings than its state's (or do not say with which): they are measured on
 * its model for the export, as is every sweep, which no file stores. All of them where they were not all out when the file was written; and
 * the retouch indices where there is a retouch region but no station (a file may hold them as they were before the stations were out: 0);
 * and what goes by the regions where the file does not say how far they lie from the plane fitted to them, which of them the scars are
 * of, what a core's faces are made of, or where their centroids are (one that does not has not the regions beside the stations either), where a face with a seed
 * may have been left in an outline's (`seedConflict`), or where a symmetry reference on open curves has no values; and the waviness and roughness of an edge that has none. Null: all of them stand.
 */
export function resultsToMeasure(s: BatchSpecimen): ResultsAsked | null {
  const { sampling, specimen, curves, flake } = s.state;
  const same = (a: readonly number[] | undefined, b: readonly number[]) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
  const isFlake = specimen.type === 'flake';
  if (s.unfinished) return { angles: true, measures: isFlake, retouch: isFlake, regions: true, sinuosity: true };
  const edge = allPcts(sampling.edge), bulb = allPcts(sampling.bulb);
  // (those stored before the surface average's slab went by the mesh do not say it, and are measured again)
  const edgesStand = !edge.length || !curves.some((c) => measuresEdgeAngle(c, specimen.type)) || (s.edgeAngles.length > 0 && s.edgeAngles.every((r) => same(r.pcts, edge) && r.slab_mm > 0));
  const anglesStand = !isFlake || !flake.axis || !(edge.length + bulb.length) || (same(s.flakeAngles?.epa.pcts, edge) && same(s.flakeAngles?.bulb.pcts, bulb));
  const asked: ResultsAsked = {
    angles: !edgesStand || !anglesStand,
    // (without an axis there is no point of percussion, and nothing that goes by the bulb)
    measures: isFlake && !!flake.axis && s.bsaLevel !== sampling.bsa_level_mm,
    retouch: isFlake && (s.retouchIndices?.fitPct !== sampling.retouch_fit_pct || (retouched(s.state) && !s.retouchIndices.stations.length)),
    regions:
      s.planes.some((p) => p.method === 'region' && p.valid && p.rms === null) ||
      (((!s.startRegions && s.state.scars.some(hasVector)) || (!s.coreFaces && specimen.type === 'core')) && facesOf(s.state).length > 0) ||
      s.regions.some((r) => r.area !== null && !r.centroid) ||
      seedConflict(s) ||
      s.state.symmetry.some((ref) => symmetryRing(ref, s.state)?.closed === false && !s.symmetry.some((v) => v.id === ref.id)),
    sinuosity: measuredRings(s.state).some((ring) => !sinuosityOf(ring, s.edgeSinuosity ?? [])),
  };
  return Object.values(asked).some(Boolean) ? asked : null;
}

/** What was measured takes the place of what was stored. `got` null: it could not be; then what goes by the settings stays empty, rather than as other settings gave it. */
export function withResults(s: BatchSpecimen, asked: ResultsAsked, got: ProjectResults | null): BatchSpecimen {
  const out: BatchSpecimen = { ...s, unfinished: false };
  if (asked.angles) {
    out.edgeAngles = (allPcts(s.state.sampling.edge).length && got?.angles?.edge) || [];
    out.flakeAngles = got?.angles?.flake ?? null;
  }
  if (asked.measures) {
    out.flake = got ? got.measures : s.flake && { ...s.flake, ...Object.fromEntries(BULB_LEVEL_MEASURES.map((k) => [k, null])) };
    out.bsaLevel = got ? s.state.sampling.bsa_level_mm : null;
  }
  if (asked.retouch) {
    out.retouchIndices = got?.retouch?.indices ?? null;
    // (the angles of the layers go by no setting: those stored are as good)
    out.retouchAngles = got?.retouch?.angles ?? s.retouchAngles;
    out.workingEdges = got?.workingEdges ?? s.workingEdges?.map((e) => ({ ...e, ...Object.fromEntries(EDGE_RETOUCH_KEYS.map((k) => [k, null])) }));
  }
  if (asked.regions && got?.regions) {
    const { results, totals, planes, symmetry, startRegions, coreFaces, stationRegions } = got.regions;
    out.regions = results;
    out.regionTotals = totals;
    out.planes = planes;
    out.symmetry = symmetry;
    out.startRegions = startRegions;
    out.coreFaces = coreFaces;
    out.stationRegions = stationRegions;
    if (got.workingEdges) out.workingEdges = got.workingEdges;
    // the bicone's volumes are those of its symmetry reference (the box model has no part in them)
    if (s.state.specimen.type === 'core' && s.state.configuration.model === 'bicone') out.configuration = coreConfiguration(s.state, null, biconeVolumes(s.state, symmetry));
  }
  if (asked.sinuosity && got?.sinuosity) out.edgeSinuosity = got.sinuosity;
  return out;
}

/** Whether a specimen of a batch is its model's first (`BatchSpecimen.primary`). */
export const isPrimary = (s: BatchSpecimen): boolean => s.primary !== false;

/**
 * A table of the summary export with `annotator` (the project's `specimen.annotator`, empty when not filled in) put in after its
 * `specimen_id` column; a table that does not start with `specimen_id` stays as it is.
 */
export function withAnnotator(text: string, annotator: string): string {
  const bom = text.startsWith('\uFEFF') ? '\uFEFF' : '';
  const body = bom ? text.slice(1) : text;
  if (!/^specimen_id(,|\r?\n|$)/.test(body)) return text;
  const cell = csvCell(annotator);
  let out = '', i = 0, header = true;
  while (i < body.length) {
    if (body[i] === '\n') {
      out += '\n';
      i++;
      continue;
    }
    // the record's first field (quoted or not), then the column, then the rest of the record up to a line end outside quotes
    let j = i;
    if (body[j] === '"') {
      j++;
      while (j < body.length && !(body[j] === '"' && body[j + 1] !== '"')) j += body[j] === '"' ? 2 : 1;
      j++;
    } else while (j < body.length && body[j] !== ',' && body[j] !== '\r' && body[j] !== '\n') j++;
    out += body.slice(i, j) + ',' + (header ? 'annotator' : cell);
    header = false;
    let k = j, quoted = false;
    while (k < body.length && (quoted || body[k] !== '\n')) {
      if (body[k] === '"') quoted = !quoted;
      k++;
    }
    out += body.slice(j, k + 1);
    i = k + 1;
  }
  return bom + out;
}

/** A model a batch could not read or measure. */
export interface BatchFailure {
  file: string;
  reason: string;
}

/** The failures of a batch, one row each. */
export function failuresCsv(failures: readonly BatchFailure[], bom: boolean): string {
  return (bom ? '﻿' : '') + ['file,reason', ...failures.map((f) => [csvCell(f.file), csvCell(f.reason)].join(','))].join('\n') + '\n';
}

/** What an export folder holds and how it was made (`manifest.json`). */
export interface Manifest {
  /** The program: its version, author, licence and repository, and how to cite this version (APA). */
  app: { name: string; version: string; author: string; license: string; repository: string; citation: string };
  createdAt: string;
  /** One specimen, or every model of the folder. */
  scope: 'specimen' | 'folder';
  folder: string | null;
  kind: 'tables' | 'figures';
  options: Record<string, unknown>;
  /** The named parameters of the angle and flake measurements. */
  parameters?: Record<string, unknown>;
  specimens: Array<{ id: string; file: string; sha256: string | null; project: string | null; annotator: string; size_s: number | null; surface_slab_mm?: number | null }>;
  /** Models sharing a file name, whose IDs were made from their paths. */
  duplicateNames: Array<{ name: string; files: string[] }>;
  failures: BatchFailure[];
  /** Specimens whose frame no one has checked yet (`specimen.frame.checked`), one entry per project file. */
  framesToCheck?: Array<{ file: string; id: string; annotator: string }>;
  /** Specimens left out of the coordinates of geometric morphometrics, and why. */
  gmSkipped?: GmSkipped[];
  /** Specimens in them with some points written as NA, and why. */
  gmIncomplete?: GmSkipped[];
  /** Specimens in them whose closed curves are to be looked at. */
  gmUncertain?: GmUncertain[];
  /** How the points for geometric morphometrics were made: by grids, of how many rows and columns, or by a template, which and by which seed; and how many frames they go by wait to be checked. */
  gm?: GmManifest;
  files: string[];
}

/** A specimen some of whose closed curves (their types) may run either way: only a landmark about half-way round says so. */
export interface GmUncertain {
  file: string;
  id: string;
  curves: string[];
}

/** A specimen left out of the coordinates of geometric morphometrics, or in them with what it lacks as NA: what it lacks (codes). */
export interface GmSkipped {
  file: string;
  id: string;
  missing: GmMissing[];
}

/** The folder of its own that the points for geometric morphometrics go into, within an export. */
export const GM_FOLDER = 'gm/';

/** By what a specimen's points are made: only those made the same way have the same points. */
const gmWay = (type: SpecimenType, template: boolean): 'template' | 'grid' | 'frame' => (template ? 'template' : type === 'flake' ? 'grid' : 'frame');

/**
 * What a folder's tables of the points will hold, as far as its annotations tell before any point is made: how many points, and of how many specimens (by the rules of `gmOutputs`).
 * Null when no specimen is asked for points.
 */
export function gmExpected(states: ReadonlyArray<Readonly<ProjectState>>, config: GmConfig): { points: number; specimens: number } | null {
  let first: { way: string; points: number; ready: boolean } | null = null;
  let specimens = 0;
  for (const own of states) {
    const { type } = own.specimen;
    if (type !== 'flake' && !gmInUse(config, type)) continue;
    const st = { ...own, gm: config }, template = usesTemplate(config, type);
    const ready = template ? gmAnchorRows(st).rows.some((r) => !r.missing) : !gmMissingInputs(st).length;
    const way = gmWay(type, template), points = gmTotal(config, type, st.landmarks.every((l) => l.code !== 'platform_end'));
    if (!first || (ready && !first.ready)) first = { way, points, ready };
    if (ready && first.way === way && first.points === points) specimens++;
  }
  return first && { points: first.points, specimens };
}

/**
 * The points of the specimens of a batch: the coordinates and, once, their sliding definition. All must have the same points, made the same way, or their numbers would mean different
 * points; those that differ are skipped. Of flakes by the grid only complete specimens are written, the rest listed; any other way every specimen
 * has the same rows, and what one lacks is written as NA and listed apart, unless it has nothing at all to give. `written`: the specimens in the files.
 */
export function gmOutputs(all: readonly BatchSpecimen[], opts: CsvOptions, kinds: GmKinds = { tables: true, other: false }): { files: Array<{ suffix: string; text: string }>; skipped: GmSkipped[]; incomplete: GmSkipped[]; uncertain: GmUncertain[]; written: BatchSpecimen[] } {
  const plain = { excelBom: false };
  // one set of points per model: its first project file's
  const specimens = all.filter(isPrimary);
  const skipped: GmSkipped[] = [];
  const incomplete: GmSkipped[] = [];
  const kept: Array<BatchSpecimen & { gm: GmDerived }> = [];
  const wayOf = (s: BatchSpecimen): string => gmWay(s.state.specimen.type, s.gm?.method === 'template');
  for (const s of specimens) {
    const skip = (list: GmSkipped[], missing: GmMissing[]) => list.push({ file: s.file, id: s.state.specimen.id, missing });
    const flake = s.state.specimen.type === 'flake';
    if (!s.gm) {
      if (flake) skip(skipped, gmMissingInputs(s.state));
    } else if (flake && s.gm.method !== 'template' ? !s.gm.complete : s.gm.rows.every((r) => r.missing)) skip(skipped, s.gm.missing);
    // one table: as many points in each, and by one way of making them
    else if (kept.length && (kept[0].gm.rows.length !== s.gm.rows.length || wayOf(kept[0]) !== wayOf(s))) skip(skipped, ['point_count']);
    else {
      kept.push(s as BatchSpecimen & { gm: GmDerived });
      if (!s.gm.complete) skip(incomplete, s.gm.missing);
    }
  }
  const uncertain = kept.flatMap((s): GmUncertain[] => (s.gm.uncertain?.length ? [{ file: s.file, id: s.state.specimen.id, curves: s.gm.uncertain }] : []));
  const files: Array<{ suffix: string; text: string }> = [];
  if (kept.length && kinds.tables) {
    const first = kept[0].gm;
    files.push({ suffix: 'gm_landmarks.csv', text: mergeCsv(kept.map((s) => withAnnotator(gmLandmarksCsv(s.state, s.gm, plain), s.state.specimen.annotator)), opts.excelBom) }, ...gmDefinitions(first, first.config));
    if (first.method === 'template') files.push({ suffix: 'gm_models.csv', text: mergeCsv(kept.map((s) => withAnnotator(gmModelsCsv([{ id: s.state.specimen.id, file: s.file }]), s.state.specimen.annotator)), false) });
  }
  if (kept.length && kinds.other) {
    files.push({ suffix: 'gm_landmarks.tps', text: kept.map((s) => landmarksTps(s.state, s.gm)).join('') });
    // Slicer's markups hold one specimen's points: a file for each, named as its own export's
    const stems = new Set<string>();
    for (const s of kept) {
      const stem = fileStem(s.state.specimen.id);
      let own = stem;
      for (let n = 2; stems.has(own.toLowerCase()); n++) own = `${stem}_${n}`;
      stems.add(own.toLowerCase());
      files.push({ suffix: `${own}_gm_landmarks.fcsv`, text: landmarksFcsv(s.gm, s.state.specimen.unit) });
    }
  }
  return { files, skipped, incomplete, uncertain, written: kept };
}

/**
 * Names for one file of each of several models, by their specimens' IDs (`wanted`: all of them, as far as they are known beforehand). Where a name is not
 * one model's alone, whatever its case (one file on Windows and on a Mac), the model's file name goes after it; numbered when that is taken too.
 */
export function modelNames(wanted: readonly string[]): (name: string, file: string) => string {
  const key = (x: string) => x.toLowerCase();
  const times = new Map<string, number>(), taken = new Set<string>();
  for (const x of wanted) times.set(key(x), (times.get(key(x)) ?? 0) + 1);
  return (name, file) => {
    let own = times.get(key(name))! > 1 ? `${name}_${file}` : name;
    for (let n = 1; taken.has(key(own)); n++) own = `${name}_${file}${n > 1 ? `_${n}` : ''}`;
    taken.add(key(own));
    return own;
  };
}

/** The specimens whose frame waits to be checked. */
export const framesToCheck = (specimens: ReadonlyArray<{ file: string; state: Pick<ProjectState, 'specimen'> }>): NonNullable<Manifest['framesToCheck']> =>
  specimens.filter((s) => s.state.specimen.frame?.checked === false).map((s) => ({ file: s.file, id: s.state.specimen.id, annotator: s.state.specimen.annotator }));

export const manifestJson = (m: Manifest): string => JSON.stringify(m, null, 2) + '\n';

/** CSV texts of one kind as one file: the first header, then every row. */
export function mergeCsv(texts: readonly string[], bom: boolean): string {
  const lines = texts.map((t) => t.replace(/^﻿/, '').split('\n').filter((l) => l.length));
  return (bom ? '﻿' : '') + [lines[0]?.[0] ?? '', ...lines.flatMap((l) => l.slice(1))].join('\n') + '\n';
}

const hasRows = (csv: string) => csv.replace(/^﻿/, '').trim().split('\n').length > 1;

/**
 * ICC(2,1) of each manual measurement (by label) over the models that every observer measured (observers by annotator name; each
 * model once, by its first specimen). Null with fewer than two observers or nothing measured by all of them on two models or more.
 */
export function iccCsv(all: readonly BatchSpecimen[]): string | null {
  const specimens = all.filter(isPrimary);
  const raters = [...new Set(specimens.flatMap((s) => [...s.observers.keys()]))].sort();
  if (raters.length < 2) return null;
  const measures = [...new Set(specimens.flatMap((s) => [...s.observers.values()].flatMap((o) => Object.keys(o))))];
  const rows: string[] = [];
  for (const m of measures) {
    const data = specimens
      .filter((s) => raters.every((r) => Number.isFinite(s.observers.get(r)?.[m])))
      .map((s) => raters.map((r) => s.observers.get(r)![m]));
    if (data.length >= 2) rows.push([csvCell(m), String(data.length), String(raters.length), fmt(icc21(data))].join(','));
  }
  return rows.length ? ['measure,n_specimens,n_raters,icc', ...rows].join('\n') + '\n' : null;
}

/** Every CSV kind merged over the specimens (kinds without rows are left out), and one TPS file. */
export const batchOutputs = (specimens: readonly BatchSpecimen[], opts: CsvOptions): BatchFile[] => runSync(batchOutputsSteps(specimens, opts));

export interface BatchFile {
  suffix: string;
  text: string;
}

/** The same, one specimen's table after the other. */
export function* batchOutputsSteps(specimens: readonly BatchSpecimen[], opts: CsvOptions): Steps<BatchFile[]> {
  const plain = { excelBom: false };
  // one set of rows per project file, told apart by annotator
  function* merged(make: (s: BatchSpecimen) => string, among: readonly BatchSpecimen[] = specimens): Steps<string> {
    const tables: string[] = [];
    for (const s of among) {
      tables.push(withAnnotator(make(s), s.state.specimen.annotator));
      yield;
    }
    return mergeCsv(tables, opts.excelBom);
  }
  // what a generic specimen does not have, whatever it held on another type
  const typed = specimens.filter((s) => s.state.specimen.type !== 'generic');
  const out: BatchFile[] = [
    { suffix: 'measurements.csv', text: yield* merged((s) => measurementsCsv(s.state, s.auto, plain, s.regionTotals, s.file)) },
    // (every specimen, also one without a frame: its row says so)
    { suffix: 'frames.csv', text: yield* merged((s) => framesCsv(s.state, s.frameSize ?? null, plain)) },
  ];
  const kinds: Array<[string, (s: BatchSpecimen) => string, (readonly BatchSpecimen[])?]> = [
    ['profile.csv', (s) => profileCsv(s.state, s.profile ?? null, plain)],
    ['scar_vectors.csv', (s) => scarVectorCsv(s.state, plain, s.configuration, s.startRegions)],
    ['curves.csv', (s) => curveCsv(s.state, plain, s.edgeSinuosity)],
    ['manual_measurements.csv', (s) => manualMeasurementsCsv(s.state, plain)],
    ['planes.csv', (s) => planesCsv(s.state, s.planes, plain)],
    ['symmetry.csv', (s) => symmetryCsv(s.state, s.symmetry, plain)],
    ['regions.csv', (s) => regionsCsv(s.state, s.regions, plain)],
    ['core_faces.csv', (s) => coreFacesCsv(s.state, s.regions, s.coreFaces ?? [], plain)],
    ['edge_angles.csv', (s) => edgeAnglesCsv(s.state, s.edgeAngles, plain, s.stationRegions)],
    ['edge_sinuosity.csv', (s) => edgeSinuosityCsv(s.state, s.edgeSinuosity ?? [], plain)],
    ['flake_angles.csv', (s) => flakeAnglesCsv(s.state, s.flakeAngles ?? null, plain)],
    ['retouch_angles.csv', (s) => retouchAnglesCsv(s.state, s.retouchAngles, plain)],
    ['retouch_stations.csv', (s) => retouchStationsCsv(s.state, s.retouchIndices ?? null, plain)],
    ['retouch_regions.csv', (s) => retouchRegionsCsv(s.state, s.retouchIndices ?? null, plain)],
    ['invasiveness.csv', (s) => invasivenessCsv(s.state, s.retouchIndices ?? null, plain)],
    ['working_edges.csv', (s) => workingEdgesCsv(s.state, s.workingEdges ?? [], plain)],
    ['relations.csv', (s) => relationsCsv(s.state, plain), typed],
    ['series.csv', (s) => seriesCsv(s.state, plain), typed],
    ['landmarks.csv', (s) => landmarksCsv(s.state, landmarkTable(s.state), plain)],
  ];
  for (const [suffix, make, among] of kinds) {
    const text = yield* merged(make, among);
    if (hasRows(text)) out.push({ suffix, text });
  }
  // flakes only here, and the volumetric configuration only of cores
  const flakes = specimens.filter((s) => s.state.specimen.type === 'flake');
  if (flakes.length) out.push({ suffix: 'flakes.csv', text: yield* merged((s) => flakesCsv(s.state, s.flake, plain, s.retouchIndices ?? null), flakes) });
  // the volumetric configuration: specimens that have one (arrows on a measured model)
  const configured = specimens.filter((s) => s.configuration);
  if (configured.length) {
    out.push({ suffix: 'configuration.csv', text: yield* merged((s) => configurationCsv(s.state, s.configuration, plain, s.file), configured) });
    const surfaces = yield* merged((s) => flakingSurfacesCsv(s.state, s.configuration, plain, s.file), configured);
    if (hasRows(surfaces)) out.push({ suffix: 'flaking_surfaces.csv', text: surfaces });
  }
  // the points once per model: its first project file's (observers differ in the agreement, not here)
  const tps = specimens.filter((s) => isPrimary(s) && landmarkTable(s.state).rows.length > 0).map((s) => landmarksTps(s.state, landmarkTable(s.state)));
  if (tps.length) out.push({ suffix: 'landmarks.tps', text: tps.join('') });
  const icc = iccCsv(specimens);
  if (icc) out.push({ suffix: 'icc.csv', text: (opts.excelBom ? '﻿' : '') + icc });
  return out;
}
