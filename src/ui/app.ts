import * as THREE from 'three';
import { CurvatureService } from '../compute/curvatureService';
import { biconeRefOf, biconeVolumes, coreConfiguration, defaultUpHint, isBicone, type CoreConfiguration } from '../compute/bicone';
import { partingLineSteps, partingRings, SYMMETRY_PARAMETERS, symmetryRing, type PartingEdge, type SymmetryValues } from '../compute/symmetry';
import { edgeOnMeshSteps, ringStretches, type EdgeOnMesh, type RingFailure } from '../compute/edgeRing';
import { SymmetryRunner, type SymmetryShown } from './symmetryRunner';
import { workerBackend } from '../io/symmetryJobs';
import SymmetryWorker from '../io/symmetryWorker?worker&inline';
import { completeLoopSteps, COMPLETE_ANCHOR_STEP_DEG, COMPLETE_STEP_DEG, type CompleteFailure } from '../compute/completeLoop';
import type { ConfigBox } from '../compute/configuration';
import { autoMeasurements, frameMeasures, surfaceMeasuresSteps, type SurfaceMeasures } from '../compute/measure';
import { intersectPlaneSteps, type EdgeTable, type PrincipalAxes, type Polyline } from '../compute/meshGeometry';
import { MEASURED_LINE_PARAMETERS, measuredLine, type MeasuredLine } from '../compute/measuredLine';
import { bandPiecesSteps, mergePieces, retouchSideSteps, type RetouchSide } from '../compute/retouchBand';
import { railsFor, type CurveRails } from '../compute/curveFollow';
import { fillPlan, pieceBordersSteps, pieceSeedsSteps, piecesLeftOut, pieceView, surfaceOutlines, type FillPiece, type PieceBorders } from '../compute/fillRegions';
import { computePlane, type PlaneChoice, type PlaneResult, type RegionFit } from '../compute/planes';
import { runSliced, runSync, slicedRunning, type Steps } from '../compute/steps';
import { SNAP_MODES, type SnapMode } from '../compute/surfacePath';
import { addSamplingValue, addSections, removeSamplingValue, setSamplingSweep, applyDefaultFrame, checkFrame, wantsDefaultFrame, importScars, addWorkingEdge, deleteWorkingEdge, generateWorkingEdges, otherWorkingEdgeStretch, updateWorkingEdge, addLandmark, completeCurveLoop, withPlatformEnds, withRetouchCurvesKept, deleteTechnologicalAxis, setGmConfig, setRegionRetouchLayer, setRetouchAxis, setRetouchFitPct, setRetouchFlip, placePlatformEnd, setSpecimenType, setTechnologicalAxis, setBsaEnds, setBsaLevel, TECHNOLOGICAL_FRAME, useBiconeCurve, deleteSymmetry, deleteLandmark, addPlane, addRegion, addSequence, deleteCurve, deleteMeasurement, deletePlane, deleteRegion, deleteRelation, deleteScar, deleteSection, deleteSequence, fillRegions, fillTerminations, relationBetween, setCurveAttribute, setRegionType, setRelation, setScarAttribute, setScarSequence, updateSection, updateSpecimen } from '../core/actions';
import type { AutoMeasurements, GmDerived, MeshResults, RingSinuosity } from '../core/derived';
import { measuredRings, ringOf, sameLine, type EdgeRing } from '../core/edgeRings';
import { checkedWhenSet, facedByConvexity, flipFrame, frameAxes, frameFromView, frameMatrix, frameWithVertical, modelFileFrame, rotateFrameAbout, turnedSource, type FrameAxes, type FrameAxis } from '../core/frame';
import { measurementUnit, measurementValue } from '../core/measurements';
import { annotationStatus, type StatusKey } from '../core/annotationStatus';
import { backRidges, faceOptions, faceOutlines, faceRank, facesOf, keyIndex, CURVE_FIELDS, GENERIC_REGION_TYPE, isCustomValue, isFace, keyedOptions, layerCurves, measuresEdgeAngle, numberKeyField, PLATFORM_OUTLINE, REGION_FIELDS, RETOUCH_LAYERS, SCAR_FIELDS, shiftNumberKeyField, SPECIMEN_TYPES, takesWorkingEdges, type ConfigFace, type FieldDef, type SpecimenType } from '../core/fields';
import { parseDefaultFrame, parseGmConfig, parseProjectFile, parseSampling, serializeProject, upgradeDerived, type ProjectFile } from '../core/schema';
import { emptyProject, ProjectStore, type Change } from '../core/store';
import { hasVector, retouchSettingsOf, scarsToCheck, type DefaultFrame, type SpecimenFrame, SAMPLING_KINDS, type RetouchAxisChoice, type Curve, type Measurement, type ProjectState, type Region, type RegionType, type Sampling, type SamplingKind, type Scar, type Section, type GmConfig, type MeshInfo, type TechnologicalAxis, type Vec3 } from '../core/types';
import { autosaveAvailable, autosaveDownloaded, autosaveHolds, autosavesOf, clearAutosave, passAutosave, readPref, writeAutosave, writePref } from '../io/autosave';
import { configurationCsv, coreFacesCsv, curveCsv, edgeAnglesCsv, edgeSinuosityCsv, flakeAnglesCsv, invasivenessCsv, retouchAnglesCsv, retouchRegionsCsv, retouchStationsCsv, flakesCsv, flakingSurfacesCsv, framesCsv, manualMeasurementsCsv, measurementsCsv, planesCsv, profileCsv, regionsCsv, relationsCsv, scarVectorCsv, seriesCsv, symmetryCsv, workingEdgesCsv, type CsvOptions } from '../io/csv';
import { buildLoadedMesh, extensionOf, MeshLoadError, readMeshFile, SUPPORTED_EXTENSIONS, type LoadedMesh } from '../io/loadMesh';
import { APP_DIR, BACKUPS_DIR, backupPathFor, baseName, DEFAULT_FRAME_FILE, GM_CONFIG_FILE, SAMPLING_FILE, folderPicker, igesFor, freshFolder, legacyProjectPathFor, modelPathOf, projectPathFor, specimenIds, timeStamp, workspaceFromFiles, workspaceFromHandle, type DirectoryHandle, type Workspace } from '../io/workspace';
import { annotationsHash, annotationsText, asRead, modelFit, nothingAnnotated, ProjectFiles, readProjectText, withoutGivenFrame, type ProjectSave, type ProjectText, type ReadProject, type SaveOutcome } from '../io/projectFiles';
import { batchOutputsSteps, framesToCheck, gmExpected, gmOutputs, GM_FOLDER, batchSpecimens, isPrimary, resultsToMeasure, storedMeshResults, failuresCsv, manifestJson, modelNames, savedMeasures, savedResultsUsable, withResults, withSampling, type BatchFailure, type BatchProject, type BatchSpecimen, type Manifest, type ModelMeasures } from '../io/batch';
import { ProjectIndex, type IndexedProject } from '../io/projectIndex';
import { createMeasurer, type MeshMeasurer } from '../io/meshMeasurer';
import type { IgesCheck } from '../io/meshJobs';
import BatchWorker from '../io/batchWorker?worker&inline';
import { zipStored } from '../io/zip';
import { fileStem, initHostDownloads, runningInHost, saveFile, saveTextFile } from '../io/saveFile';
import { facesOfPieceSteps, regionPlyComments, regionPlySteps } from '../io/regionPly';
import { bulbWindow, HEIGHT_CONTOUR_SHARE, HEIGHT_RANGE_DIAGONAL, HEIGHT_RANGE_MM, heightsSteps, isoSegmentsSteps, planeCoords, POP_MESH_WARN_MM, surfaceOverSteps, VI_WIDTHS_MM, windowContoursSteps, type BulbPlane } from '../compute/bulb';
import { heightColors, SEQUENTIAL_RAMP, sequentialColors } from '../compute/colormap';
import { ContourLayer } from '../render/contourLayer';
import { askToWrite, droppedHandle, isAbort, openFilePicker, saveFilePicker, writeHandle, type ProjectFileHandle } from '../io/fileHandle';
import { ArrowLayer, arrowColor, arrowColorModeOf, ARROW_COLORS, DEFAULT_ARROW_DISPLAY, type ArrowColorMode } from '../render/arrowLayer';
import { CurveLayer } from '../render/curveLayer';
import { MeasureLayer } from '../render/measureLayer';
import { PlaneLayer, planeColor, PlaneVisual, type PlaneStyleInfo } from '../render/planeLayer';
import { SectionHandles, type SectionHandle } from '../render/sectionHandles';
import { SectionLayer, sectionLoops2D } from '../render/sectionLayer';
import type { SectionCut, SectionGrip } from '../tools/sectionDrag';
import { SectionTool } from '../tools/sectionTool';
import { ClickTool } from '../tools/clickTool';
import { RegionLayer, regionColorOf, type RegionPaint } from '../render/regionLayer';
import { checkRelations, harrisLayout, relationInputs, relationProblems, type HarrisGroup, type HarrisLayout, type RelationChecks } from '../compute/relations';
import { HARRIS_PRINT, HARRIS_SCREEN, harrisSvg, type HarrisPalette, type HarrisStyle } from '../render/harris';
import { sequenceColors, sequenceSwatch, UNASSIGNED_COLOR } from '../render/sequenceColor';
import { RelationTool, type ScarPick } from '../tools/relationTool';
import { SequenceTool } from '../tools/sequenceTool';
import { chainEdges, scarBordersSteps, type ScarBorder } from '../compute/adjacency';
import { BorderLayer } from '../render/borderLayer';
import { arcLengths, landmarkName, landmarkTable, nearestArc, platformSides, pointAtArc, shownLandmarks, type LandmarkTable } from '../compute/landmarks';
import { distanceToFaces, EPA_METHODS, FLAKE_PARAMETERS, flakeAngles, flakeMeasuresSteps, morphDimensionsSteps, platformReach, FLAKE_ANGLES, type EpaMethod, type FlakeAngleKind, type FlakeAngles, type FlakeMeasure, type FlakeMeasures, type FlakeResult, type MorphConstruction, type MorphDimensions } from '../compute/flake';
import { coarseMeshMm, EDGE_ANGLE_METHODS, EDGE_ANGLE_PARAMETERS, edgeAnglesOnSteps, edgeCoverage, edgeSectionsSteps, facesBeside, pickPcts, reachFor, stationsBeyond, surfaceAverageStation, valuesAlongCurve, wayWithin, type EdgeAngleMethod, type EdgeAngleResult, type EdgeCurveInput, type EdgeSections, type SectionWay, type SurfaceAverage } from '../compute/edgeAngle';
import { allPcts, distanceAt, FLAKE_ANGLE_SAMPLING, SAMPLING_PARAMETERS, specimenSize, sweepValues, tooCoarseFor } from '../compute/sampling';
import { expectedAngleRows, type ProjectResults } from '../compute/projectResults';
import { CoverageLayer, type CoverageItem, type CoverageRole } from '../render/coverageLayer';
import { EdgeSectionPage } from './edgeSectionPage';
import { gmListsSteps } from '../compute/gmLists';
import { gmAnchorRows, gmAnchorsSteps, gmMissingInputs, gmSteps, ticked, type GmDetail, type GmMesh, type GmResult } from '../compute/gm';
import { anchorsHashOf, gmCacheKey, gmConfigSummary, gmInUse, gmManifest, gmStanding, GM_TEMPLATE_PARAMETERS, layPatchSteps, regionsHashOf, sameGmConfig, usesTemplate, type GmStanding } from '../compute/gmTemplate';
import { bandGroupsOf, curveSidesOf, faceContentsOf, faceCutsSteps, facePieces, fillLayersOf, freeFacesOf, inLowerLayer, joinedCurvesSteps, projectLayersSteps, regionFitsSteps, regionPieces, regionSourceOf, retouchLayerPieces, scarPiecesOf, startRegionsOf, STATION_SIDE_PARAMETERS, stationRegionsOf, stationSideDistance, upperBordersOf, upperComponentsOf, upperFacesOf, type FaceContent, type FaceCuts, type FreeFace, type MeshFinder, type RegionLayers, type StartRegion, type StationRegions, type UpperFaces } from '../compute/projectRegions';
import { TPS_PARAMETERS } from '../compute/tps';
import type { TriangleBvh } from '../compute/triangleBvh';
import { retouchSectionsSteps, sectionAtStation, type RetouchAngleResult, type RetouchPiece, type StationSection } from '../compute/retouchAngle';
import { drawnOutline, planRegionsSteps, planShape, segmentLinesSteps, type P2, type PlanLoops, type PlanShape, type SegmentLines } from '../compute/retouchPlan';
import { planDrawing, PRINT_PALETTE, PX_PER_MM, sectionDrawing, sectionModel, svgFile, type Drawing, type SectionModel } from '../render/retouchDrawing';
import { RetouchLayer } from '../render/retouchLayer';
import { WorkingEdgeLayer, workingEdgeColor, type DrawnEdge } from '../render/workingEdgeLayer';
import { StationTool } from '../tools/stationTool';
import { WorkingEdgeTool, type EdgePlace } from '../tools/workingEdgeTool';
import { clampedEnd, curveStretch, edgeAxis, ownerAt, placedEdges, pointOnCurve, workingEdgeDetails, WORKING_EDGE_MIN_MM, WORKING_EDGE_PARAMETERS, type WorkingEdgeDetail, type WorkingEdgeRefusal } from '../compute/workingEdge';
import { drawingPng, RetouchPlanPanel, RetouchSectionPanel, type PlanFace, type SectionReading } from './retouchPanels';
import { faceOfTrianglesSteps, onPlan, RETOUCH_INDEX_PARAMETERS, retouchIndexSteps, segmentFrameSteps, segmentOutlineSteps, stationFaces, stationFits, type RetouchCurve, type RetouchIndexInput, type RetouchIndexResult, type RetouchStationDetail, type RetouchStationRow, type SegmentFrameResult, type SegmentOutline } from '../compute/retouchIndex';
import { EDGE_ANGLE_FLAT_DEG, EDGE_ANGLE_RAMP, EdgeAngleLayer, rampPaint } from '../render/edgeAngleLayer';
import { crossSectionAt, sectionByPlane, type CrossSection, type SectionLine } from '../compute/meshSection';
import { axisExtents, extentAlong, type AxisExtents } from '../compute/extents';
import { alongFramesSteps, frameSize, framesAsked, PROFILE_PARAMETERS, profileFrame, type AlongFrames, type FrameSize } from '../compute/profile';
import { freePlaces, handleCentre, keepSide, orientPlane, pointAtDistance, pointAtPct, samePlane, sectionPlace, standardPlane, type SectionDirection, type SectionPlace } from '../compute/sectionPlane';
import { technologicalFrameSteps } from '../compute/technologicalFrame';
import { frameSource } from '../core/derived';
import { bvhFaceAt, bvhPlaneCandidates, bvhRayCandidates, bvhSurface } from '../render/bvhPlane';
import { headerFactor, judgeUnits, placeArrows, placementMatrix, placementOf, startPlacement, type Placement, type SurfaceQuery } from '../compute/igesAlign';
import { sha256Hex } from '../compute/hash';
import { igesUnitMm, readIges } from '../io/iges';
import { IgesLayer } from '../render/igesLayer';
import { AlignTool } from '../tools/alignTool';
import { IgesAlign, type AlignOutcome, type IgesFile } from './igesAlign';
import { ProfilePanel } from './profilePanel';
import { BulbPage, type BulbEndDrop } from './bulbPage';
import { gmCurvesCsv, gmFiles, gmLandmarksCsv, gmLandPairsCsv, gmSurfacesCsv, landmarksCsv, landmarksFcsv, landmarksTps, type GmKinds } from '../io/landmarks';
import { GmLayer } from '../render/gmLayer';
import { LANDMARK_COLORS, LandmarkLayer } from '../render/landmarkLayer';
import { declutterLabels } from '../render/labelLayout';
import { LandmarkTool } from '../tools/landmarkTool';
import { AGREEMENT_CURVE_MATCH_SAMPLES, AGREEMENT_CURVE_SAMPLES, compareObservers, FACE_TYPES, landmarksByName, summarize, type AgreementRow, type FaceLabels, type ObserverData, type SummaryRow } from '../compute/agreement';
import { uuid } from '../core/ids';
import { dot, sub } from '../core/vec';
import { agreementCsv, agreementSummaryCsv } from '../io/csv';
import type { HitProvider } from '../tools/tool';
import { facesOfPiecesSteps, overPiecesSteps, pieceSeedSteps, piecesBesideSteps, JOIN_REACH_EDGES, polylineEdgesSteps, regionsSteps, resolveRegions, scarCandidates, smallerPieceSteps, startPiece, trianglesOfPiecesSteps, type ArrowEnds, type CurveEnd, type JoinedCurves, type Partition, type RegionResult, type RegionTotals } from '../compute/regions';
import { dimensionsHint, flakeAngleHint, flakeHint, frameHint, MEASURE_HINT_PARAMETERS, partingLineHint, sinuosityHint, stationsHint, surfaceAverageHint, symmetryHint, wholeModelHint, type MeasureHint, type SinuosityItem } from '../compute/measureHint';
import { edgeSinuosity, SINUOSITY_PARAMETERS, type EdgeSinuosity } from '../compute/sinuosity';
import { HintLayer } from '../render/hintLayer';
import { assembleCurve, curveSegments } from '../core/curveGeometry';

/** What "Complete loop" says when it cannot. */
const COMPLETE_FAILURES: Record<CompleteFailure, string> = { short: 'toast.completeShort', edge: 'toast.completeEdge', loop: 'toast.completeLoop' };
import { DEFAULT_FIGURE, FigureError, figureBackgroundColor, figureLayout, FIGURE_BACKGROUNDS, FIGURE_VIEWS, legendItems, renderFigure, viewAxes, type Figure, type FigureBackground, type FigureContext, type FigureLayout, type FigureOverlays, type FigureSettings, type LegendEntry, type SectionDrawing } from '../render/figure';
import { ConfigSketch } from '../render/configSketch';
import { ViewCube } from '../render/viewCube';
import { AxisGizmo } from '../render/axisGizmo';
import { frameEvidenceSteps, NORMAL_FRAME, normalTensorFrameSteps, vertexPlaneFrameSteps, type FrameEvidence, type NormalTensorFrame } from '../compute/normalFrame';
import { FrameEvidences } from './frameEvidence';
import { curveColor } from '../render/curveLayer';
import { DEFAULT_LIGHT, LightRig } from '../render/lighting';
import { MeshView, type ShadingMode } from '../render/meshView';
import { Viewer, type SurfaceHit } from '../render/viewer';
import { DrawArrowTool } from '../tools/drawArrowTool';
import { DrawCurveTool } from '../tools/drawCurveTool';
import { MeasureTool } from '../tools/measureTool';
import { SelectTool } from '../tools/selectTool';
import { Selection } from '../tools/selection';
import { SurfaceSnap } from '../tools/surfaceSnap';
import type { EdgeEnd, ToolContext } from '../tools/tool';
import { ToolController } from '../tools/toolController';
import { APP_MODES, type AppApi, type AppMode, type CurveEndInfo, type EdgeChartMethod, type ConfigPick, type ConfigStatus, type DisplayAspect, type DisplaySettings, type DistanceInfo, type SamplingInfo } from './appApi';
import { PREVIEW_SIMPLIFY, simplifySteps, type SimplifiedMesh } from '../compute/simplify';
import { fmtCount, fmtQuantity, fmtSampling, MISSING, mmPerUnit, quantityUnit, type Quantity } from '../core/format';
import { numRow, rowCells, segmented, softSet, textRow, textValueRow } from './controls';
import { floatingPanel } from './floatingPanel';
import { Popovers, onViewport } from './popover';
import { clear, h, icon, icon20, ICONS, ICONS20 } from './dom';
import { BUSY_LOGO_AFTER_MS, Feedback, type ChoiceButton } from './feedback';
import { BRAND, brandEl, svgFrom } from './brand';
import { aboutPanel, appInfo } from './about';
import { dateLocale, getLang, htmlLang, langInfo, LANGS, onLangChange, setLang, t, tl } from './i18n';
import { reasonText } from './reasons';
import { buildSidebar, fieldText, gmLacking, gmToCheck, popOffText, type RefreshKind, type Sidebar } from './sidebar';
import { buildStartPage, RINGS, type StartPage } from './startPage';
import { getTheme, onThemeChange, toggleThemeFrom } from './theme';
import { tip, tips } from './tooltip';
import { Boxes, controlOf, isTextBox, keepPresses, letGoAfterClick } from './boxes';

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/**
 * The top bar in the room it has. Where its words do not fit (a narrow window, or a language with longer
 * ones), it takes the narrow window's steps in turn: the modes' names go (icons stay), then the names on
 * the header buttons. Each time it is measured afresh, so the names come back where they fit again.
 */
/**
 * The top bar when its parts do not fit (a narrower window, a language's longer words, the specimen's name), step by step:
 * first the frame's pill by the specimen's name goes (its tooltip says it), then the words of the buttons (not the main
 * action's), and only then the modes' names, the current mode's always staying.
 */
const TOPBAR_STEPS = ['is-tight', 'is-tighter', 'is-tightest'] as const;

function fitTopbar(bar: HTMLElement): void {
  const over = () => bar.scrollWidth > bar.clientWidth + 1;
  bar.classList.remove(...TOPBAR_STEPS);
  for (const step of TOPBAR_STEPS) {
    if (!over()) return;
    bar.classList.add(step);
  }
}

/** How near a curve the cursor must be for the working edge tool to take it. */
/** Below this width of the view the status pills are one pill with the count. */
const STATUS_COLLAPSE_PX = 720;
/** A status pill's mark: a ring (not done) and a tick (done), drawn from the left when the user's change makes it done. */
const STATUS_MARK = '<svg class="status-mark" viewBox="0 0 12 12" aria-hidden="true"><circle class="status-ring" cx="6" cy="6" r="4.3"></circle><path class="status-tick" pathLength="1" d="M2.2 6.4 4.9 9 9.8 3.4"></path></svg>';
/** The status pills whose click asks for a curve of a type. */
const STATUS_CURVE_TYPES: Partial<Record<StatusKey, string>> = { edge: 'edge', platform_outline: PLATFORM_OUTLINE, core_edge: 'core_edge', retouch: 'retouch' };
const EDGE_PICK_PX = 12;
/** How near an end of a working edge a new end goes to that very point. */
const EDGE_SNAP_PX = 9;

/** How many places along the arrows are remembered (each arrow has some ten looked at, eighty at the most). */
const MAX_PLACES = 20000;

/** Gloss of the surface (0 = matte, 1 = glossy); fixed, as is the fill light (DEFAULT_LIGHT). */
const GLOSS = 0.45;

const DEFAULT_DISPLAY: DisplaySettings = {
  shading: 'plain',
  light: { ...DEFAULT_LIGHT },
  curvScale: 2,
  curvContrast: 1,
  heightRef: 'ventral',
  heightRangeMm: HEIGHT_RANGE_MM.default,
  symmetryRef: '',
  arrows: { ...DEFAULT_ARROW_DISPLAY },
  curveSnap: 'ridge',
  regions: true,
  harris: false,
  configuration: false,
  profile: false,
  gmPoints: false,
  gmSurface: false,
  retouchSection: true,
  retouchPlan: true,
  retouchLines: true,
  retouchEdge: true,
  excelBom: false,
  axes: true,
  coverage: true,
};

/**
 * The figure's preview in the present mode: at most this wide and high (px; never larger than the figure itself), made
 * again once nothing it shows has changed for DELAY_MS.
 */
const FIGURE_PREVIEW = { WIDTH: 480, MAX_HEIGHT: 640, DELAY_MS: 300 } as const;

/** How a specimen frame was made: all of it but the matrix. */
type FrameOrigin = Omit<SpecimenFrame, 'matrix'>;

/** A specimen frame as it is stored: its matrix rounded (1e-9). */
const storedFrame = (matrix: readonly number[], how: FrameOrigin): SpecimenFrame => ({ matrix: matrix.map((x) => Math.round(x * 1e9) / 1e9), ...how });

/** A frame of a source as it is first set: checked when it was set by hand. */
const frameFrom = (source: string, normals?: SpecimenFrame['normals']): FrameOrigin => ({ source, checked: checkedWhenSet(source), ...(normals ? { normals } : {}) });

/** Scars involved in a problem of the relation checks. */
const PROBLEM_COLOR = '#ff3b30';

/** One colour per observer in the compare mode. */
const OBSERVER_COLORS = ['#e0287d', '#1f9e89', '#3a7fd5', '#d62728', '#7b5cd6', '#c8611f', '#5a8f29', '#8a8f98'];

/** Which project files go with which model, over the models of one summary export (ProjectIndex.forModel): the checksums known so far (null: not readable) and the files given out. */
interface ModelPairing {
  hashes: Map<string, string | null>;
  given: Set<string>;
}

/** A project compared in the compare mode: the open one (`state` null) or one read from a file. */
interface Observer {
  id: string;
  /** Annotator, or the file name. */
  label: string;
  fileName: string;
  state: ProjectState | null;
  included: boolean;
  color: string;
  layers: { arrows: ArrowLayer; curves: CurveLayer; landmarks: LandmarkLayer } | null;
  /** Region of each triangle, and what it was computed from. */
  faces: { key: string; labels: FaceLabels | null; upper: FaceLabels | null } | null;
}

/** Arrow settings as saved, without the thickness earlier versions kept. */
function withoutThickness(arrows: Partial<DisplaySettings['arrows']> & { thickness?: unknown } = {}): Partial<DisplaySettings['arrows']> {
  const { thickness: _thickness, ...rest } = arrows;
  return rest;
}

function loadDisplay(): DisplaySettings {
  // settings of earlier versions that are no longer kept: the view's background (the theme
  // decides it now), gloss, the fill light and the arrows' thickness (fixed)
  const { background: _background, gloss: _gloss, ...saved } = readPref<Partial<DisplaySettings> & { background?: unknown; gloss?: unknown }>('display', {});
  return {
    ...DEFAULT_DISPLAY,
    ...saved,
    shading: saved.shading === 'curvature' || saved.shading === 'height' || saved.shading === 'symmetry' ? saved.shading : 'plain',
    symmetryRef: typeof saved.symmetryRef === 'string' ? saved.symmetryRef : '',
    curvScale: Math.max(0, Math.min(100, Math.round(saved.curvScale ?? DEFAULT_DISPLAY.curvScale))),
    heightRef: typeof saved.heightRef === 'string' ? saved.heightRef : DEFAULT_DISPLAY.heightRef,
    heightRangeMm: typeof saved.heightRangeMm === 'number' && Number.isFinite(saved.heightRangeMm) ? Math.max(HEIGHT_RANGE_MM.min, Math.min(HEIGHT_RANGE_MM.max, saved.heightRangeMm)) : HEIGHT_RANGE_MM.default,
    light: { ...DEFAULT_LIGHT, ...(saved.light ?? {}), fillIntensity: DEFAULT_LIGHT.fillIntensity },
    arrows: { ...DEFAULT_ARROW_DISPLAY, ...withoutThickness(saved.arrows) },
    curveSnap: SNAP_MODES.includes(saved.curveSnap as SnapMode) ? (saved.curveSnap as SnapMode) : DEFAULT_DISPLAY.curveSnap,
    axes: typeof saved.axes === 'boolean' ? saved.axes : DEFAULT_DISPLAY.axes,
    coverage: typeof saved.coverage === 'boolean' ? saved.coverage : DEFAULT_DISPLAY.coverage,
  };
}

function loadFigure(): FigureSettings {
  const saved = readPref<Partial<FigureSettings>>('figure', {});
  const views = (saved.views ?? DEFAULT_FIGURE.views).filter((v) => FIGURE_VIEWS.includes(v));
  return {
    ...DEFAULT_FIGURE,
    ...saved,
    views,
    overlays: { ...DEFAULT_FIGURE.overlays, ...(saved.overlays ?? {}) },
    scale: [0.5, 1, 2].includes(saved.scale ?? 0) ? saved.scale! : DEFAULT_FIGURE.scale,
    dpi: [300, 600, 1200].includes(saved.dpi ?? 0) ? saved.dpi! : DEFAULT_FIGURE.dpi,
    background: FIGURE_BACKGROUNDS.includes(saved.background as FigureBackground) ? saved.background! : DEFAULT_FIGURE.background,
  };
}

/** A method the results are shown by, as the user last chose it (a preference), else the first. */
function savedMethod<M extends string>(key: string, methods: readonly M[]): M {
  const saved = readPref<string>(key, methods[0]);
  return methods.find((m) => m === saved) ?? methods[0];
}

function loadMode(): AppMode {
  const saved = readPref<string>('mode', 'annotate');
  return (APP_MODES as readonly string[]).includes(saved) ? (saved as AppMode) : 'annotate';
}

/** "3 arrows · 2 curves" for toasts and dialogs: how many there are of each kind; where there is none of these, but something else was done, that. */
function countsText(state: Readonly<ProjectState>): string {
  const counted = [['arrows', state.scars], ['curves', state.curves], ['regions', state.regions], ['landmarks', state.landmarks], ['measurements', state.measurements], ['planes', state.planes]] as const;
  const parts = counted.flatMap(([kind, list]) => (list.length ? [t(`count.${kind}`, { n: list.length })] : []));
  return parts.join(' · ') || (nothingAnnotated(state) ? t('count.arrows', { n: 0 }) : t('count.other'));
}

/** What a dialog says, line by line; `file`: the path it is about, first. */
const dialogLines = (file: string | null, ...lines: Array<string | null | false>): HTMLElement =>
  h('div', {}, file ? h('p', { class: 'mono dlg-file' }, file) : null, ...lines.filter((x) => !!x).map((x) => h('p', {}, x as string)));

/** Another model was asked for while this one was being read: it is of no use any more. */
class Overtaken extends Error {}

/** Why a model could not be opened. */
function openingError(e: unknown): string {
  const key = e instanceof MeshLoadError ? ({ unsupported: 'error.unsupported', pointcloud: 'error.pointcloud', empty: 'error.empty', coarse: 'error.coarse', parse: 'error.parse' } as const)[e.code] : 'error.parse';
  return t(key, { msg: e instanceof Error ? e.message : String(e) });
}

/** A project file of the folder to be written, and what follows once it is. */
interface FolderSave extends ProjectSave {
  file: ProjectFile;
  written: () => void;
}

/** What the folder holds of a model about to open. */
interface FoundProject {
  /** Its project file, as it is on the disk now. */
  disk: ProjectText;
  /** The annotations made on this very model; `waiting`: they are later than the file, which could not be written yet. */
  kept: ProjectState | null;
  waiting: boolean;
  /** Else those that were made on another model kept in its place (it was exported anew). */
  other: ReadProject | null;
  /** Why the project file cannot be read. */
  trouble: string | null;
}

/** A project file opened by the user, with where Save writes it again. */
interface OpenedProject {
  state: ProjectState;
  handle: ProjectFileHandle | null;
}

const NO_PROJECT: ProjectText = { kind: 'none' };
/** What could not be written into the folder is tried again after this long. */
const RETRY_FOLDER_MS = 5000;

/** A press this near a station's point takes it, in pixels. */
const STATION_REACH_PX = 24;
/** The sections of the edge angles are cut at least this far (% of the specimen's size), so that a distance typed is usually on them already, and go on past the farthest distance by this factor. */
const SECTION_ROOM_PCT = 10;
const SECTION_PAST = 1.15;
/** The band from the edge to a distance, in so many rows of triangles. */
const COVERAGE_ROWS = 10;

/** The files a sweep's angles go into with those of the distances added: how many rows they will have is said in the export dialog while one is on. */
const ANGLE_FILES = [
  { rowsOf: 'edge', key: 'edge-angles', label: 'export.edgeAngles', name: 'edge_angles.csv' },
  { rowsOf: 'flake', key: 'flake-angles', label: 'export.flakeAngles', name: 'flake_angles.csv' },
] as const;
/** Whether a sweep of a project goes into one of them: the edge's is EPA's too. */
const takesSweep = ({ sampling }: Readonly<ProjectState>, file: 'edge' | 'flake'): boolean => sweepValues(sampling.edge.sweep).length > 0 || (file === 'flake' && sweepValues(sampling.bulb.sweep).length > 0);

/** The profile panel's pages. */
const PROFILE_PAGES = ['section', 'bulb', 'edge'] as const;
type ProfilePage = (typeof PROFILE_PAGES)[number];

/** A curve's edge angles as kept: what they depend on (`key`), its stations' sections, and the angles of the distances computed so far (those taken away too, for undo). */
/** What a project file stores as results (`derived`), by what computes it on the page; the symmetry references have a worker of their own (`SymmetryRunner`). */
type StoredResult = 'measures' | 'regions' | 'planes' | 'flake' | 'gm' | 'edgeAngles' | 'edgeSinuosity' | 'retouchAngles' | 'retouchIndices';

interface EdgeAngleEntry {
  key: string;
  sections: EdgeSections | null;
  parts: EdgeAngleResult[];
  /** Of the distances there are now, those computed; without any, the stations alone. */
  result: EdgeAngleResult | null;
}

/** Keys of the bar shown after recording a relation. */
const CHIP_KEYS: Record<string, 'ab' | 'reverse' | 'ind' | 'delete'> = {
  Digit1: 'ab',
  Numpad1: 'ab',
  Digit2: 'reverse',
  Numpad2: 'reverse',
  Digit3: 'ind',
  Numpad3: 'ind',
  Delete: 'delete',
  Backspace: 'delete',
};

/** Tool id, name, key and icon of the measuring tools. */
const MEASURE_TOOLS: Array<[string, string, string, string]> = [
  ['measure-distance', 'tool.distance', 'D', ICONS20.distance],
  ['measure-geodesic', 'tool.geodesic', 'G', ICONS20.geodesic],
  ['measure-angle', 'tool.angle', 'N', ICONS20.angle],
];

const MODE_ICONS: Record<AppMode, string> = {
  annotate: ICONS20.modeAnnotate,
  measure: ICONS20.modeMeasure,
  retouch: ICONS20.modeRetouch,
  present: ICONS20.modePresent,
  compare: ICONS20.modeCompare,
};

/** A row of tools of one work mode: radio buttons with an icon, the name (shown on the current one) and the key. */
type ToolRow = { el: HTMLElement; set: (v: string) => void };

/** Newell normal of a closed polyline (zero for a degenerate one). */
function loopNormal(points: Vec3[]): Vec3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
}

const isTyping = (el: EventTarget | null): boolean => {
  const e = el as HTMLElement | null;
  if (!e || !e.tagName) return false;
  const tag = e.tagName.toLowerCase();
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (e as HTMLInputElement).type;
    return !['checkbox', 'radio', 'range', 'button'].includes(type);
  }
  return e.isContentEditable;
};

/** An item of the export dialog: one file, or (`files`) several worked out when they are asked for, with how many rows are expected of them. */
interface Exportable {
  key: string;
  label: string;
  name: string;
  available: boolean;
  /** Why it is not. */
  why?: string;
  chosen: boolean;
  /** Its text; a promise when it is worked out for the export. An item of several files gives them all, with their paths within the export. */
  text: () => string | Promise<string> | Array<{ name: string; text: string }>;
  /** How many rows are expected, said beside it. */
  rows?: number;
  /** What else is said beside it. */
  beside?: string;
  /** It belongs to the item before it. */
  under?: boolean;
}

/** "576 points · 1 specimen": what the tables of the points for geometric morphometrics hold. */
const gmCountText = (points: number, specimens: number): string => t(specimens === 1 ? 'export.gm.count.one' : 'export.gm.count', { n: fmtCount(points), m: fmtCount(specimens) });

export class App implements AppApi {
  readonly store = new ProjectStore();
  readonly selection = new Selection();
  readonly display: DisplaySettings = loadDisplay();
  readonly feedback: Feedback;
  mode: AppMode = loadMode();
  readonly figure: FigureSettings = loadFigure();

  private viewer: Viewer | null = null;
  private lights: LightRig | null = null;
  private arrows: ArrowLayer | null = null;
  private curves: CurveLayer | null = null;
  private measures: MeasureLayer | null = null;
  private planesLayer: PlaneLayer | null = null;
  private planes: PlaneResult[] = [];
  /** Where the model is cut by each plane and each section, keyed by their id; `key` is the plane it was cut by, `lines` null until they are found. */
  private cuts = new Map<string, { key: string; lines: Polyline[] | null }>();
  /** Tests: how much longer (ms) it takes to fit a plane to a region, and to find where a plane cuts the model. */
  private planesDelay = 0;
  /** Tests: how much longer (ms) it takes to measure a model that is opened. */
  private measuresDelay = 0;
  private sectionLayer: SectionLayer | null = null;
  private sectionHandles: SectionHandles | null = null;
  /**
   * The section taken hold of by its handles, as it was then; where the cursor has it now, and as it is drawn, cut there (once a frame,
   * and null before it is moved). The project has it only once it is let go.
   */
  private sectionDrag: { section: Section; to: SectionCut | null; drawn: { section: Section; lines: Polyline[] } | null } | null = null;
  private regionLayer: RegionLayer | null = null;
  /** Pieces of surface between the curves, and the regions found in them. */
  private partition: Partition | null = null;
  private partitionToken = 0;
  private regions: { results: RegionResult[]; totals: RegionTotals } | null = null;
  /** The piece of the lower layer holding each region's seed (−1: none, or an upper region). */
  private seedComponent: number[] = [];
  /** The upper layer as the boundary curves cut it: its partition, the upper piece of each lower piece, and the pieces beside each back ridge (by its curve's id). */
  private upperCut: { key: string; partition: Partition; over: Int32Array; ridges: Map<string, Set<number>>; boundary: ReadonlySet<number> } | null = null;
  /** What a core's faces that follow an outline are told by (null: no closed one), and the cuts it was found for. */
  private faceCuts: FaceCuts | null = null;
  private faceCutsKey = '';
  /** The upper layer with them, and the piece of each upper region in it (−1: none, or a lower region). */
  private upper: UpperFaces | null = null;
  private upperComponent: number[] = [];
  /** A core's scars by the piece of the upper layer and by the face they are of, and what its faces are made of, as last found: while they are being found again these stand. */
  private scarPieces: ReadonlyMap<string, number> = new Map();
  private scarFaces: StartRegion[] = [];
  private coreFaces: FaceContent[] = [];
  /** The parts of a core that are no face yet, of the upper layer they were found in; where those of that layer meet, and where a face goes in each (found when it is first asked for). */
  private free: { of: Partition; list: FreeFace[]; borders: PieceBorders; seeds: Promise<Map<number, Vec3>> | null } | null = null;
  /** The one of them pointed at in the menu that makes it a face: its upper piece. */
  private facePreview: number | null = null;
  /** The piece of a layer each arrow starts in, by where the arrow runs, while the layer stays as it is. */
  private readonly startPieces = new WeakMap<Partition, Map<string, number>>();
  /** The triangle and the mesh vertex nearest each place looked at along the arrows, whatever the layers are. */
  private readonly places = new Map<string, { face: number; vertex: number }>();
  /** The lower layer as the curves cut it (`key`), before each retouch band is made one piece; the upper piece each of its pieces lies in, and the vertices of those curves. */
  private rawLower: { key: string; partition: Partition; over: Int32Array; barrier: ReadonlySet<number> } | null = null;
  /** The triangles of a layer's pieces, made ready with it for them to be painted at once. */
  private readonly pieceTriangles = new WeakMap<Partition, Map<number, Uint32Array>>();
  /** Where each retouch curve's band lies in it, by curve id. */
  private retouchBands = new Map<string, { pieces: number[]; area: number }>();
  private retouchSides = new Map<string, { key: string; side: RetouchSide | null }>();
  /** The piece of each region that follows a retouch curve, by region id. */
  private bandPiece = new Map<string, number>();
  private bandKey = '';
  private upperLayer: RegionLayer | null = null;
  private regionRoot: THREE.Group | null = null;
  /** The smaller piece along each platform outline, by the outline's points. */
  private outlineSeeds = new Map<string, Vec3 | null>();
  private conflictKey = '';
  /** The symmetry references' results, computed in the symmetry worker (on the page, in slices, where there is none). */
  private symmetry = new SymmetryRunner(
    workerBackend(typeof Worker === 'function' ? () => new SymmetryWorker() : null),
    () => this.symmetryChanged(),
    () => this.symmetryProgress(),
  );
  /** The reference whose deviation is shown while its row is pointed at (its vertices' deviation is wanted). */
  private symHoverRef: string | null = null;
  /** What the bicone took from the symmetry references last (its reference, its volumes, whether its sides are there). */
  private biconeInputKey = '';
  /** The shading by mirror deviation: its upper end (null: the reference's 95 % quantile), and the colours shown, by what they are made of. */
  private symLimit: number | null = null;
  private symShadeKey = '';
  /** A symmetry reference's plane while its row is pointed at, as a fitted plane is drawn; where it cuts the model, by reference and plane. */
  private symGroup: THREE.Group | null = null;
  private symDisc: PlaneVisual | null = null;
  private symCut: { key: string; lines: Polyline[] | null } = { key: '', lines: null };
  /** The reference whose plane is drawn, and an edge as the line its rectangle is fitted to (kept while the edge is the same). */
  private symDiscRef: string | null = null;
  private symEdgeLine: { edge: unknown; lines: Polyline[] } | null = null;
  /** The line the shading by mirror deviation goes by, where not all of it is a curve to be seen; and the sides it was drawn from. */
  private symLine: HintLayer | null = null;
  private symLineOf: unknown = null;
  private symLegend: HTMLElement | null = null;
  problemsOpen = false;
  private focusedProblem: number | null = null;
  private harrisEl: HTMLElement | null = null;
  /** The Harris panel was closed while the relation or sequence tool showed it: not again until the tool changes. */
  private harrisAutoOff = false;
  /** The sequence the sequence tool puts scars into. */
  private currentSequence: string | null = null;
  private sequenceBarEl: HTMLElement | null = null;
  /** Borders between scar regions (for the scars not judged yet), and the one "next pair" went to last. */
  private borders: ScarBorder[] = [];
  private bordersToken = 0;
  private borderCursor = -1;
  private borderLayer: BorderLayer | null = null;
  private landmarkLayer: LandmarkLayer | null = null;
  private landmarks: LandmarkTable = { rows: [] };
  /** Landmark names carried over from the last specimen, and those skipped. */
  private names: { list: string[]; skipped: Set<string> } | null = null;
  private observers: Observer[] = [{ id: 'current', label: '', fileName: '', state: null, included: true, color: OBSERVER_COLORS[0], layers: null, faces: null }];
  private agreement: { rows: AgreementRow[]; summary: SummaryRow[] } | null = null;
  private agreementBusyFlag = false;
  private agreementStale = true;
  private agreementToken = 0;
  /** What the numbers in FaceLabels stand for (the codes, then the observers' own texts). */
  private faceTypes: string[] = [...FACE_TYPES];
  private faceAreas: Float32Array | null = null;
  /** Largest distance for matching arrows and curves (null: a tenth of the model's diagonal). */
  private gate: number | null = null;
  /** The agreement row shown in 3D and the item it shows for each observer (by observer id). */
  private agreementFocused: { key: string; items: Map<string, string> } | null = null;
  private workspace: Workspace | null = null;
  /** The open folder's project files: all that is written of them goes through here (with `workspace`). */
  private files: ProjectFiles<FolderSave> | null = null;
  /**
   * The path of the model on screen in the open folder (null: not opened from it); another file there may be the same model (the same bytes).
   * Set as the model comes on screen, never before: where its annotations are written follows from it alone.
   */
  private modelPath: string | null = null;
  /** The number of the last opening asked for: one still under way when another is asked for is given up. */
  private openToken = 0;
  /** The folder's model being opened, and the last one that could not be (null: none): stepping goes on from there. */
  private opening: string | null = null;
  private notOpened: string | null = null;
  private folderSaveTimer = 0;
  private retryTimer = 0;
  /** The folder could not be written to, and that was said: not again before it can. */
  private folderTrouble = false;
  /** The user is being asked which stays, the annotations on the screen or those another window or computer has put into the project file; or has put it off (until Save, or the model is opened again). */
  private askingWhich = false;
  private putOff = false;
  /** The project file the open model had under another name or in another place: it goes into the backups with the next write (`ProjectSave.retire`). */
  private retiring: string | null = null;
  /** The annotations of the open model's project file as last read or written, hashed (null: it has none): what an autosave's changes were made on. */
  private baseHash: string | null = null;
  /** The state right after the folder's default frame was given on opening, while it is all that was done. */
  private givenAt = -1;
  /** A batch run gives a default frame for its figure alone: nothing of it is kept. */
  private borrowing = false;
  /** What a batch run has put aside of the screen (`rememberScreen`) is in no file, nor in the browser's autosave. */
  private asideUnkept = false;
  /** Specimen ID of each model of the folder (by path), and the file names several models share. */
  private wsIds = new Map<string, string>();
  private wsDuplicates: Array<{ name: string; files: string[] }> = [];
  /** The folder's project files by model checksum (read the first time a batch or a comparison needs them). */
  private projectIndex: ProjectIndex | null = null;
  /** Read-only folder: the models edited in this session and not downloaded since (their projects are the folder's `session`). */
  private undownloaded = new Set<string>();
  private batch: { kind: 'measure' | 'figures'; done: number; total: number; failed: number; cancelled: boolean; started: number; pausedMs: number; pausedAt: number | null } | null = null;
  private batchTimer = 0;
  /**
   * Annotations hidden for the session, by the checksum of the model they are on: view state, never in the file, never undone. Opening
   * another model or closing it clears them (not a batch run, which opens the folder's models in turn and comes back).
   */
  private hiddenBy = new Map<string, Set<string>>();
  /**
   * Every annotation left out of the view for now (Shift+H), with all that is drawn from them. Only of the view: `hiddenBy`, the project,
   * the exports and the figures know nothing of it, and it is not kept.
   */
  private bare = false;
  /** The regions painted on the model (for tests). */
  private paintedRegions: string[] = [];
  /** The pieces without a region painted now: those shown on hovering "Fill", and the one looked at. */
  private paintedFill: RegionPaint[] = [];
  /** Figures: PNG and SVG render every model of the folder. */
  figureFolder = false;
  /** The single figures that wait for what they show (`settled`), by the format asked for; true: long enough for the button to say so. */
  private figureWaits = new Map<'png' | 'svg', boolean>();
  private harrisBody: HTMLElement | null = null;
  private tools: ToolController | null = null;
  private sidebar: Sidebar;

  private loaded: LoadedMesh | null = null;
  private meshView: MeshView | null = null;
  private curvature: CurvatureService | null = null;
  private surfaceSnap: SurfaceSnap | null = null;
  private curvToken = 0;
  /** Shading by height: what the colours and lines were made from, the request in hand, and the range without a stated unit (this model's, in its units). */
  private heightKey = '';
  private heightToken = 0;
  private heightRangeUnits: number | null = null;
  private contourLayer: ContourLayer | null = null;
  private curvBusy = false;
  /** Background computations asked for and not begun yet, by what they compute. */
  private readonly waiting = new Map<string, number>();
  /** A project opened before its model: it is the next model's, if that is the one it was made on. */
  private pendingProject: OpenedProject | null = null;
  /**
   * The file the open model's project is saved into: chosen in the save dialog, opened or dropped (File System Access
   * API). It belongs to the model by its checksum; `granted`: may be written without asking first.
   */
  private projectHandle: { handle: ProjectFileHandle; sha256: string; granted: boolean } | null = null;
  /** Writes into such files: each waits for the one before, so that a file ends up with what was saved last. */
  private fileWriting: Promise<unknown> = Promise.resolve();
  /** This browser can only download project files: said with the first download of the session. */
  private downloadNoted = false;
  private lastHover: SurfaceHit | null = null;
  private autosaveTimer = 0;
  private readonly autosaveOk = autosaveAvailable();
  private autosaveWarned = false;
  /** Edits since the project file was last written (downloaded; in a read-only folder, kept for the session). */
  private unsaved = false;
  /** The results the project file holds (`derived`) that were asked for and are not out yet, by what is computed; one whose computation failed stays. */
  private readonly due = new Map<StoredResult, { failed: boolean }>();
  /** What was last written of the open model (its project file, its copy in this session, or the autosave) was written before its results were out: it is written again when they are (opening one writes nothing). */
  private savedUnfinished = false;
  private closeItem: HTMLButtonElement | null = null;
  private occlusionDirty = true;
  private lastOcclusion = 0;
  private coordsQueued = false;

  // DOM
  private readonly appEl: HTMLElement;
  private header!: HTMLElement;
  private readonly viewportEl: HTMLElement;
  private readonly toolbarEl: HTMLElement;
  private readonly startPage: StartPage;
  private readonly startEl: HTMLElement;
  /** The ways to open something, in the middle of the empty view. */
  private readonly emptyEl: HTMLElement;
  /** The module whose drawing the empty view shows. */
  private emptyType: SpecimenType | null = null;
  private mainEl!: HTMLElement;
  /** A module has been chosen: the workspace shows, with or without a model. */
  private entered = false;
  /** The page the "?" button opens the dialog on: the shortcuts first, then the one last looked at. */
  private helpTab: 'about' | 'shortcuts' = 'shortcuts';
  private startOnScreen = false;
  private readonly statusEl: HTMLElement;
  /** The view's lower left: the colour scales over the status pills, one column (they never overlap). */
  private readonly stackEl: HTMLElement;
  private statusKey = '';
  /** Which pills were done when they were last drawn (a pill that becomes done by the user's change ticks itself). */
  private statusDone = new Map<string, boolean>();
  /** A narrow view's pills are open because the pointer is over them. */
  private statusHovered = false;
  /** The type asked for the next curve drawn (a click on a status pill): view state, gone once a curve is drawn or the tool changes. */
  private nextCurveType: string | null = null;
  private readonly coordEl: HTMLElement;
  private readonly dropEl: HTMLElement;
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private saveBtn!: HTMLButtonElement;
  private fileBtn!: HTMLButtonElement;
  private specimenBar!: HTMLElement;
  /** Open the specimen panel, with the unit in focus. */
  private openUnit: () => void = () => {};
  private specimenRefs: { id: HTMLInputElement; unit: HTMLSelectElement; type: HTMLSelectElement; annotator: HTMLInputElement | HTMLTextAreaElement; notes: HTMLInputElement | HTMLTextAreaElement; meta: HTMLElement; name: HTMLElement; unitText: HTMLElement; framePill: HTMLElement } | null = null;
  readonly popovers = new Popovers();
  private displayCtl: HTMLElement | null = null;
  private appModeSeg: ToolRow | null = null;
  private modeSeg: ToolRow | null = null;
  private snapSeg: ReturnType<typeof segmented> | null = null;
  private snapEl: HTMLElement | null = null;
  private measureSeg: ToolRow | null = null;
  private presentSeg: ToolRow | null = null;
  private toolSep: HTMLElement | null = null;
  private orientBtn: HTMLButtonElement | null = null;
  private hideBtn: HTMLButtonElement | null = null;
  private themeBtn: HTMLButtonElement | null = null;
  private hoverTipTimer = 0;
  private measureBase: SurfaceMeasures | null = null;
  private auto: AutoMeasurements | null = null;
  /** How length, width and thickness were taken (original coordinates), for their drawings. */
  private autoMorph: MorphConstruction | null = null;
  private autoFrameKey = '';
  /** The model's box along the frame (from the pass that measures length, width and thickness), and the volumetric configuration. */
  private configBox: ConfigBox | null = null;
  private configResult: CoreConfiguration | null = null;
  /** The face (box) or cone (bicone) picked in the configuration panel or the view cube: the arrows elsewhere are drawn faded meanwhile. */
  private pickedFace: ConfigPick | null = null;
  /** The longest measure of a flake, once per mesh. */
  private flakeMorph: { loaded: LoadedMesh; value: MorphDimensions | null } | null = null;
  private flakeSection: { loaded: LoadedMesh; key: string; line: SectionLine | null } | null = null;
  /** A flake's measurements, and what the profile panel draws from them. */
  private flake: FlakeResult | null = null;
  private flakeToken = 0;
  /** The specimen's type and unit as the flake was last measured with. */
  private specimenKey = '';
  /** Where the smaller piece along the platform outline lies, for the outline it was found from. */
  private platformAuto: { key: string; seed: Vec3 } | null = null;
  private platformToken = 0;
  /** Each region plane's fit to its regions, by plane id. */
  /** The fits to surface regions of the planes that go by them, and what they were made of (null: none yet). */
  private regionFits = new Map<string, RegionFit[]>();
  private regionFitsOf: { lower: Partition; upper: Partition | null; key: string } | null = null;
  private regionFitToken = 0;
  private profilePanel: ProfilePanel | null = null;
  private profileEl: HTMLElement | null = null;
  private profileFit: (() => void) | null = null;
  /** The profile panel's page: the two sections, or the bulb seen on the ventral reference plane (view state, never in the file). */
  private profilePage: ProfilePage = 'section';
  private profilePageSeen: ProfilePage | null = null;
  private bulbPage: BulbPage | null = null;
  private profilePageSeg: { el: HTMLElement; set: (v: string) => void } | null = null;
  private bulbToken = 0;
  /** The ventral face's triangles as last measured (the bulb page's lines and an end let go off the outline). */
  private ventralFaces: Uint32Array | null = null;
  /** The platform region's faces as the flake's measures last took them (the axis start's distance while it is dragged). */
  private platformFaces: Uint32Array | null = null;
  /** The mesh vertices along the curves the lower layer is divided by (a point on one is in no piece). */
  private lowerBarrier: ReadonlySet<number> | null = null;
  /** The closed cortex and joint curves the lower layer was cut along (`surfaceOutlines`). */
  private surfaceOutlines: Array<{ type: 'cortex' | 'joint'; chain: readonly number[] }> = [];
  /** Where the lower layer's pieces meet, and (once asked for) where a region goes in each (relative to the mesh's own origin): once per partition. */
  private fillBase: { partition: Partition; borders: PieceBorders; seeds: Promise<Map<number, Vec3>> | null } | null = null;
  /** What each piece without a region would be filled with, and the lower layer they are pieces of (null: not known yet). */
  private fill: { of: Partition; pieces: FillPiece[] } | null = null;
  /** It is shown on the model (the button hovered or focused). */
  private fillShown = false;
  /** Of the pieces left to the user, the largest first: which is the current one, and whether it is being looked at. */
  private pending = { at: 0, active: false };
  /** The scar region just made in a piece with several arrows, and its scar: once another is chosen, on to the next piece. */
  private pendingScar: { region: string; scar: string | null } | null = null;
  /** The curves as lines being drawn go on them, until one changes, or the specimen's type. */
  private rails: CurveRails | null = null;
  private axisStartTip = false;
  /** The retouch panels turned on by hand for this model (they open by themselves only when there are retouch regions). */
  private retouchPanelAsked = { section: false, plan: false };
  /** The profile panel's section across, as a share of the technological length (a view state, never in the file). */
  private profileAt = 0.5;
  private profileCross: CrossSection | null = null;
  private profileFrame = 0;
  private ringLayer: BorderLayer | null = null;
  /** Each measured curve's edge angles, and what they were computed from. */
  private edgeResults = new Map<string, EdgeAngleEntry>();
  /** Which of each kind's distances is shown (chart, colours, section): a view state, never in the file. */
  private samplingShown: Record<SamplingKind, number | null> = { edge: null, bulb: null };
  /** The distance being typed, not added yet: only where it lies is shown. */
  private samplingTyped: Record<SamplingKind, number | null> = { edge: null, bulb: null };
  private coverageLayer: CoverageLayer | null = null;
  private coverageQueued = 0;
  private edgePage: EdgeSectionPage | null = null;
  /** The station whose section the profile panel's edge page shows: a view state. */
  private edgeAt: { curveId: string; position: number } | null = null;
  private flakeAnglesKept: { flake: FlakeResult; key: string; angles: FlakeAngles } | null = null;
  private edgeToken = 0;
  /** The edges found on the mesh, by their ids: those measured and those of open curves that a symmetry reference goes by, each with its curves as they were then. */
  private edgesOnMesh = new Map<string, { ring: EdgeRing; found: EdgeOnMesh | RingFailure | null; result: EdgeSinuosity }>();
  private sinuosityToken = 0;
  /** The method the edge angles are shown by (chart, colours): a preference, never in the file; all are exported. */
  edgeMethod: EdgeAngleMethod = savedMethod('edgeMethod', EDGE_ANGLE_METHODS);
  /** The method a flake's EPA and bulb angle are shown by: a preference too. */
  epaMethod: EpaMethod = savedMethod('epaMethod', EPA_METHODS);
  private retouchResults = new Map<string, { key: string; result: RetouchAngleResult | null; sections: Array<StationSection | null>; length: number }>();
  private retouchToken = 0;
  /** Counts the partitions made: the retouch layers go by the pieces. */
  private partitionVersion = 0;
  /** The mesh edges along each curve of that partition, as vertex pairs in the order it runs. */
  private curveEdges = new Map<string, readonly number[]>();
  /** How the open curves' ends stand (joined, how far the nearest curve they would go to lies), by the curve's id, as the last partition found them. */
  private curveEndsOf = new Map<string, [CurveEndInfo, CurveEndInfo]>();
  /** A flake's retouch indices, and what they were made from. */
  private retouchIndex: RetouchIndexResult | null = null;
  private retouchIndexKey = '';
  private retouchIndexToken = 0;
  /** The plan the segments lie on, kept while its inputs stay. */
  private retouchFrame: { key: string; frame: SegmentFrameResult; outline: SegmentOutline | null } | null = null;
  /** The part of the flake each triangle lies in, kept while the upper layer of regions stays. */
  private retouchFaces: { key: string; faces: Uint8Array } | null = null;
  /** The pieces in a retouch layer when the indices were last worked out. */
  private retouchPieces: ReadonlyMap<number, RetouchPiece> = new Map();
  /** The fitted length (% of S) as it is typed: only the section shows where it would lie. */
  private fitTyped: number | null = null;
  /** The current station: view state, never in the file. */
  private retouchStation: { curveId: string; k: number } | null = null;
  /** It goes to where the missing area is largest until the user moves it. */
  private stationAuto = true;
  private stationQueued = 0;
  private stationCache: { key: string; section: StationSection | null } | null = null;
  retouchMethod: EdgeChartMethod = 'three_points';
  retouchSeries = 'all';
  private planFace: PlanFace = 'dorsal';
  private planMarked: number | null = null;
  private planShapeOf: { key: string; shape: PlanShape } | null = null;
  private planLoops: { key: string; loops: PlanLoops[] } | null = null;
  private segmentLines: { key: string; lines: SegmentLines } | null = null;
  private retouchExtrasToken = 0;
  private retouchLayer: RetouchLayer | null = null;
  private sectionPanel: RetouchSectionPanel | null = null;
  private sectionEl: HTMLElement | null = null;
  private sectionFit: (() => void) | null = null;
  private planPanel: RetouchPlanPanel | null = null;
  private planEl: HTMLElement | null = null;
  private planFit: (() => void) | null = null;
  private edgeColorCurve: string | null = null;
  /** What the folder's specimens are measured with (null: nothing yet, or no folder open). */
  private folderSampling: Sampling | null = null;
  /** The frame the folder gives to cores and generic specimens opened without one (null: none set, or no folder open). */
  private folderFrame: DefaultFrame | null = null;
  /** The bulb's level the flake was last measured at, or is being. */
  private flakeLevel: number | null = null;
  /** A flake's points for geometric morphometrics, and what they were made from. */
  private gm: GmResult | null = null;
  private gmDoneKey = '';
  /** The trees of the regions points are brought onto, while the pieces stay. */
  private gmTrees = new Map<string, TriangleBvh>();
  private gmTreesOf = -1;
  /** A template is being laid. */
  private gmLaying = false;
  private gmToken = 0;
  private gmLayer: GmLayer | null = null;
  private hintLayer: HintLayer | null = null;
  /** The row of a measure the pointer is on, the one with the keyboard's focus, the one fixed by a click (the first of them is drawn). */
  private hintHover: string | null = null;
  private hintFocus: string | null = null;
  private hintPinned: string | null = null;
  /** Just let go, with the pointer still on it: not drawn again until the pointer has left it. */
  private hintMuted: string | null = null;
  private hintTimer = 0;
  /** When the flake's card warns of a sparse mesh round P (mm); the tests set it low. */
  private meshWarn = POP_MESH_WARN_MM;
  private hintShown: { key: string; hint: MeasureHint } | null = null;
  /** The triangles of the surface average at the station drawn last (see surfaceFacesAt). */
  private surfaceFaces: { key: string; loaded: unknown; faces: NonNullable<SurfaceAverage['faces']>[number] | null } | null = null;
  /** The folder's configuration of those points (null: none yet, or no folder open). */
  private folderGm: GmConfig | null = null;
  /** How the points of the folder's models came out in this session, by the configuration as it is: not all of them are saved, since nothing was edited. */
  private gmSeen = new Map<string, GmStanding>();
  private edgeLayer: EdgeAngleLayer | null = null;
  private workingEdgeLayer: WorkingEdgeLayer | null = null;
  /** The working edges' measures, while nothing they are made from has changed. */
  private edgeDetails: WorkingEdgeDetail[] | null = null;
  /** The row of the working edges drawn on the plan. */
  private planEdgeId: string | null = null;
  /** An end being dragged, and where it stands now. */
  private edgeDrag: { id: string; which: 'start' | 'end'; point: Vec3 } | null = null;
  private edgeLegend: HTMLElement | null = null;
  private edgeColorKey = '';
  /** A curve being completed into a loop (its id). */
  private completing: string | null = null;
  private viewCube: ViewCube | null = null;
  /** The axes in the view's lower left. */
  private axisGizmo: AxisGizmo | null = null;
  /** The frame by the surface normals, once per model (it depends on the mesh alone). */
  private normalFrame: { loaded: unknown; result: Promise<NormalTensorFrame | null> } | null = null;
  /** What tells the open model's faces and ends apart along the frames it has had. */
  private readonly evidences = new FrameEvidences(async (axes) => {
    const loaded = this.loaded;
    const m = await this.measuring;
    if (!loaded || !m || this.loaded !== loaded) return null;
    const g = loaded.geometry;
    return runSliced(frameEvidenceSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, axes, m.topology.closed));
  }, () => this.sidebar.refresh('frame'));
  /** The figure's preview: its picture (an object URL), the next one's timer, and which request is the last. */
  private previewUrl: string | null = null;
  private previewTimer = 0;
  private previewToken = 0;
  /** How many previews have been made, and the faces and the time (ms) of the last (for the tests). */
  private previewMade = 0;
  private previewDrawn = { faces: 0, ms: 0 };
  /** It waits for the graphics card. */
  private previewPending = false;
  /** The lighter model the previews of a large one are drawn from (compute/simplify.ts), once per model; null while it is being made. */
  private previewLight: { loaded: LoadedMesh; mesh: SimplifiedMesh | null } | null = null;
  /** A button is held anywhere (a view dragged, a slider moved): the preview waits until it is let go. */
  private pointerHeld = false;
  private sketch: ConfigSketch | null = null;
  private configEl: HTMLElement | null = null;
  private configFit: (() => void) | null = null;
  private measureToken = 0;
  /** The open model's measures, being made (what needs them and may come first waits for it). */
  private measuring: Promise<SurfaceMeasures> | null = null;
  private readonly meshInput: HTMLInputElement;
  private readonly projectInput: HTMLInputElement;
  private readonly compareInput: HTMLInputElement;
  private readonly folderInput: HTMLInputElement;
  private readonly igesInput: HTMLInputElement;
  private importIgesItem: HTMLButtonElement | null = null;
  private importFolderItem: HTMLButtonElement | null = null;
  private saveAsItem: HTMLButtonElement | null = null;
  private igesLayer: IgesLayer | null = null;
  /** The vectors of an IGES file being aligned (the "Align vectors" mode), or null. */
  private align: IgesAlign | null = null;
  /** The folder model the vectors being aligned belong to, when it was marked "to align". */
  private alignPath: string | null = null;
  /** The placement confirmed last in this session ("Use previous transform"). */
  private lastPlacement: Placement | null = null;
  /** Folder models whose IGES file is to be aligned by hand (model path → IGES path); for this session. */
  private pendingAlign = new Map<string, string>();

  constructor(private readonly root: HTMLElement) {
    document.documentElement.lang = htmlLang();
    this.appEl = h('div', { class: 'app' });
    this.viewportEl = h('section', { class: 'viewport', id: 'viewport', 'data-mode': this.mode });
    this.toolbarEl = h('div', { class: 'viewport-ui vp-toolbar' });
    this.startPage = buildStartPage((type) => this.enterModule(type), this.popovers);
    this.startEl = this.startPage.el;
    this.emptyEl = h('div', { class: 'vp-empty', id: 'viewport-empty', hidden: true });
    this.statusEl = h('div', { class: 'viewport-ui status-pills', id: 'annotation-status', role: 'group', hidden: true });
    this.stackEl = h('div', { class: 'viewport-ui vp-stack', id: 'viewport-stack' }, this.statusEl);
    this.coordEl = h('span', { class: 'viewport-ui status-coords mono', id: 'status-coords' });
    this.dropEl = h('div', { class: 'drop-overlay', hidden: true }, icon(ICONS.open));
    this.meshInput = h('input', { type: 'file', accept: '.ply,.stl,.obj', hidden: true, id: 'file-mesh' }) as HTMLInputElement;
    this.projectInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true, id: 'file-project' }) as HTMLInputElement;
    this.compareInput = h('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true, id: 'file-compare' }) as HTMLInputElement;
    this.folderInput = h('input', { type: 'file', multiple: true, webkitdirectory: true, hidden: true, id: 'file-folder' }) as HTMLInputElement;
    this.igesInput = h('input', { type: 'file', accept: '.igs,.iges', hidden: true, id: 'file-iges' }) as HTMLInputElement;
    this.feedback = new Feedback(this.appEl, brandEl(BRAND.logo, 'busy-logo'));
    // toasts stand at the lower right of the view, over the start page at the window's
    this.feedback.anchor = () => (this.startShown() ? null : this.viewportEl);
    this.sidebar = buildSidebar(this);
    // the coverage shows while its card is open
    document.addEventListener('toggle', () => this.queueCoverage(), true);
  }

  // ------------------------------------------------------------ startup

  async start(): Promise<void> {
    initHostDownloads();
    this.header = this.buildHeader();
    const main = h('main', { class: 'workspace' }, this.viewportEl, this.sidebar.el);
    this.mainEl = main;
    this.buildSidebarResizer(main);
    this.appEl.prepend(this.header, main);
    this.appEl.append(this.meshInput, this.projectInput, this.compareInput, this.folderInput, this.igesInput);
    this.igesInput.addEventListener('change', () => {
      const f = this.igesInput.files?.[0];
      this.igesInput.value = '';
      if (f) void this.importIgesFile(f);
    });
    this.folderInput.addEventListener('change', () => {
      const ws = workspaceFromFiles([...(this.folderInput.files ?? [])]);
      this.folderInput.value = '';
      if (ws) void this.useWorkspace(ws);
    });
    this.compareInput.addEventListener('change', () => {
      const files = [...(this.compareInput.files ?? [])];
      this.compareInput.value = '';
      if (files.length) void this.addObservers(files);
    });
    this.root.append(this.appEl);

    try {
      this.viewer = new Viewer(this.viewportEl);
    } catch {
      this.viewportEl.append(h('div', { class: 'vp-error' }, h('p', {}, t('error.webgl'))));
      return;
    }
    const viewer = this.viewer;
    // corner marks of the view (decoration; not part of figures, which are rendered apart)
    const corners = (['tl', 'tr', 'bl', 'br'] as const).map((c) => h('span', { class: `vp-corner vp-corner-${c}`, 'aria-hidden': 'true' }));
    this.viewportEl.append(...corners, this.emptyEl, this.toolbarEl, this.stackEl, this.coordEl, this.dropEl);
    this.appEl.append(this.startEl);
    new ResizeObserver(() => this.fitStatus()).observe(this.viewportEl);
    this.statusEl.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch' || !this.statusEl.classList.contains('is-collapsed')) return;
      this.statusHovered = true;
      this.setStatusOpen(true);
    });
    this.statusEl.addEventListener('pointerleave', () => {
      if (!this.statusHovered) return;
      this.statusHovered = false;
      this.setStatusOpen(false);
    });
    this.lights = new LightRig(viewer.scene);
    this.lights.set(this.display.light);
    this.arrows = new ArrowLayer(viewer);
    this.arrows.onLabelClick = (id) => this.selection.set(id);
    this.curves = new CurveLayer(viewer);
    this.curves.onLabelClick = (id) => this.selection.set(id);
    this.measures = new MeasureLayer(viewer);
    this.measures.onLabelClick = (id) => this.selection.set(id);
    this.planesLayer = new PlaneLayer(viewer);
    this.sectionLayer = new SectionLayer(viewer);
    this.sectionHandles = new SectionHandles(viewer);
    this.regionRoot = new THREE.Group();
    viewer.scene.add(this.regionRoot);
    this.upperLayer = new RegionLayer(this.regionRoot, true);
    this.regionLayer = new RegionLayer(this.regionRoot);
    this.landmarkLayer = new LandmarkLayer(viewer);
    this.landmarkLayer.onLabelClick = (id) => this.selection.set(id);
    this.borderLayer = new BorderLayer(viewer);
    this.ringLayer = new BorderLayer(viewer, true);
    this.edgeLayer = new EdgeAngleLayer(viewer);
    this.coverageLayer = new CoverageLayer(viewer);
    this.contourLayer = new ContourLayer(viewer);
    this.retouchLayer = new RetouchLayer(viewer);
    this.workingEdgeLayer = new WorkingEdgeLayer(viewer);
    this.workingEdgeLayer.onLabelClick = (id) => this.selection.set(id);
    this.gmLayer = new GmLayer(viewer);
    this.hintLayer = new HintLayer(viewer);
    this.symLine = new HintLayer(viewer, 'symmetry-line');
    this.igesLayer = new IgesLayer(viewer);
    this.edgeLegend = h('div', { class: 'viewport-ui edge-legend', id: 'edge-legend', hidden: true });
    this.symLegend = h('div', { class: 'viewport-ui edge-legend', id: 'symmetry-legend', hidden: true });
    // the deviation's scale over the edge angles', both over the status pills
    this.stackEl.prepend(this.symLegend, this.edgeLegend);
    this.symGroup = new THREE.Group();
    this.symGroup.name = 'symmetry-plane';
    this.symDisc = new PlaneVisual(viewer);
    this.symGroup.add(this.symDisc.root);
    this.symGroup.visible = false;
    viewer.overlay.add(this.symGroup);
    this.viewCube = new ViewCube(viewer);
    this.viewCube.onPick = (face) => this.selectConfigFace(face, true);
    // the axes in the lower left, over the status pills
    this.axisGizmo = new AxisGizmo(viewer);
    this.stackEl.insertBefore(this.axisGizmo.el, this.statusEl);
    // the preview waits while a button is held (the view dragged, a slider moved), and comes once it is let go
    window.addEventListener('pointerdown', () => (this.pointerHeld = true), { capture: true });
    for (const type of ['pointerup', 'pointercancel'] as const)
      window.addEventListener(type, () => {
        if (!this.pointerHeld) return;
        this.pointerHeld = false;
        if (this.previewTimer < 0) this.schedulePreview();
      }, { capture: true });

    viewer.onFrame(() => {
      this.drawSectionDrag();
      this.lights!.update(viewer.camera, viewer.controls.target, viewer.diagonal * 3);
      if (this.occlusionDirty && performance.now() - this.lastOcclusion > 90) {
        this.occlusionDirty = false;
        this.lastOcclusion = performance.now();
        this.arrows?.updateOcclusion();
        this.curves?.updateOcclusion();
        this.workingEdgeLayer?.updateOcclusion();
        this.measures?.updateOcclusion();
        this.landmarkLayer?.updateOcclusion();
        // labels behind the surface give way in the layout: lay them out again
        viewer.requestRender();
      }
    });
    viewer.onCameraChange(() => {
      this.occlusionDirty = true;
      // without a specimen frame the figure is drawn as the view is
      if (!this.store.state.specimen.frame) this.schedulePreview();
    });
    // labels that would cover each other move apart (a few times a second while the view moves)
    let lastDeclutter = 0, declutterTimer = 0;
    viewer.onAfterRender(() => {
      clearTimeout(declutterTimer);
      const run = () => {
        lastDeclutter = performance.now();
        declutterLabels(viewer.labelRenderer.domElement);
      };
      if (performance.now() - lastDeclutter > 80) run();
      else declutterTimer = window.setTimeout(run, 90);
    });

    const ctx: ToolContext = {
      viewer,
      store: this.store,
      arrows: this.arrows,
      curves: this.curves,
      measures: this.measures,
      landmarks: this.landmarkLayer,
      sections: this.sectionLayer,
      selection: this.selection,
      snap: () => this.surfaceSnap,
      snapMode: () => this.display.curveSnap,
      rails: () => this.curveRails(),
      notify: (key, tone) => this.feedback.toast(t(key), tone === 'warn' ? 'warn' : 'info'),
      changed: () => this.updateCursor(),
      editable: () => this.mode === 'annotate',
      showAnnotations: () => this.showAnnotations(),
      hovered: (item) => this.hoverTip(item),
      clickEdge: (x, y, picked) => this.clickEdge(x, y, picked),
      regionAt: (x, y) => this.groupRegionAt(this.viewer?.pickSurface(x, y)?.faceIndex ?? -1),
      takeNextCurveType: () => this.takeNextCurveType(),
      onPlatformOutline: (p) => this.onPlatformOutline(p),
      moveAxisEnd: (which, point, normal) => this.moveAxisEnd(which, point, normal),
      axisStartAt: (p, x, y) => this.axisStartAt(p, x, y),
      edgeEnds: {
        at: (x, y) => this.workingEdgeLayer?.handleAt(x, y, this.selection.id) ?? null,
        highlight: (end) => this.workingEdgeLayer?.highlight(end),
        drag: (end, x, y) => this.dragEdgeEnd(end, x, y),
        finish: (commit) => this.finishEdgeDrag(commit),
      },
      sectionGrips: {
        at: (x, y) => this.sectionHandles?.at(x, y) ?? null,
        highlight: (h, round) => this.sectionHandles?.highlight(h, round),
        grab: () => this.grabSection(),
        preview: (to) => this.dragSection(to),
        finish: (commit) => this.finishSectionDrag(commit),
      },
    };
    this.tools = new ToolController(ctx, this.viewportEl);
    this.tools.register(new SelectTool(ctx));
    this.tools.register(new DrawArrowTool(ctx));
    this.tools.register(new DrawCurveTool(ctx));
    this.tools.register(new DrawArrowTool(ctx, { id: 'axis', snapStart: true, onFinish: (s, e) => this.drawAxis(s, e) }));
    for (const type of ['distance', 'geodesic', 'angle'] as const) this.tools.register(new MeasureTool(ctx, type));
    this.tools.register(new SectionTool(ctx, this.viewportEl, () => this.modelCentre()));
    this.tools.register(new ClickTool('region', (hit) => this.clickRegion(hit.point, hit.faceIndex)));
    this.tools.register(new StationTool((x, y, following) => this.placeStation(x, y, following)));
    this.tools.register(
      new AlignTool(
        { at: (x, y) => (this.bare ? null : (this.align?.at(x, y) ?? null)), hover: (e) => this.align?.hover(e), drag: (e, x, y) => this.align?.drag(e, x, y), drop: (e, x, y) => this.align?.drop(e, x, y) },
        () => this.updateCursor(),
      ),
    );
    this.tools.register(new WorkingEdgeTool({ locate: (x, y, curveId) => this.edgePlaceAt(x, y, curveId), preview: (first, over) => this.previewEdge(first, over), place: (curveId, start, end) => this.placeWorkingEdge(curveId, start, end) }, () => this.updateCursor()));
    this.tools.register(new LandmarkTool(ctx, this.landmarkLayer, (p) => this.placeLandmark(p), (l, p) => (l.code === 'platform_end' ? (this.onPlatformOutline(p) ?? l.point) : p)));
    this.tools.register(new RelationTool(ctx, (x, y, hit) => this.scarAt(x, y, hit), (a, b, at, from) => this.recordRelation(a, b, at, from)));
    this.tools.register(new SequenceTool((x, y, hit) => this.scarAt(x, y, hit), (id) => this.toggleInSequence(id)));
    this.tools.onHover = (hit) => {
      this.lastHover = hit;
      this.queueCoords();
      // the plane of the region under the cursor
      this.planesLayer?.point(hit && !this.bare && this.tools?.activeId === 'select' ? this.groupRegionAt(hit.faceIndex) : null);
    };
    this.tools.onLightAdjust = (az, el) => {
      this.setDisplay((d) => {
        d.light.azimuthDeg = Math.round(az);
        d.light.elevationDeg = Math.round(el);
      }, 'light');
      this.sidebar.refresh('display');
    };

    this.buildToolbar();
    this.buildEmptyView();
    this.buildHarrisPanel();
    this.buildConfigPanel();
    this.buildProfilePanel();
    this.buildRetouchPanels();
    this.buildDisplayControl();
    this.updateSpecimenBar();
    // the retouch mode belongs to flakes (the preference stays until a mode is chosen)
    if (this.mode === 'retouch' && !this.isFlake()) {
      this.mode = 'annotate';
      this.viewportEl.dataset.mode = this.mode;
      this.appModeSeg?.set(this.mode);
    }
    this.setTool(this.mode === 'retouch' ? 'station' : 'select');

    this.store.subscribe((c) => this.onStoreChange(c));
    this.selection.onChoose = () => this.showAnnotations();
    this.store.history.onChange(() => {
      this.updateUndoButtons();
      this.paintSaveButton();
    });
    this.selection.onChange((id) => {
      // the relation's bar goes once something else is selected
      if (this.relationChip && id !== this.relationChip.id) this.relationChip.close();
      const looked = !!id && this.pending.active;
      if (looked) this.pending.active = false;
      if (id !== this.pendingScar?.region) this.pendingScar = null;
      this.syncAnnotations();
      this.queueCoverage();
      this.updateEdgeViews();
      if (looked || this.store.region(this.selection.id ?? '') || this.regions?.results.length) this.paintRegions();
      this.sidebar.refresh('selection');
      this.updateHarris();
      // the selected scar's arrow in the sketch
      this.syncConfigViews();
      this.updateCursor();
    });
    onLangChange(() => this.rebuildChrome());
    onThemeChange(() => {
      this.paintThemeButton();
      this.startPage.paint();
      // the configuration's colours are the theme's
      this.viewCube?.repaint();
      this.sketch?.repaint();
      this.refreshHint();
      this.symLineOf = null;
      this.updateSymmetryShading();
      // the view in the new colours at once (the theme's circle takes its picture now)
      this.viewer?.renderNow();
    });

    this.wireFiles();
    this.wireKeyboard();
    window.addEventListener('pagehide', () => this.flushAutosave());
    // edits that are in memory only (a read-only folder's, or those the browser cannot hold): ask before they go
    window.addEventListener('beforeunload', (e) => {
      this.flushAutosave();
      const loss = this.lossOnLeaving();
      void this.flushFolderSave();
      if (!loss) return;
      e.preventDefault();
      e.returnValue = '';
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.flushAutosave();
    });
    this.exposeDebugApi();
    this.updateUndoButtons();
    this.updateMeshDependentUi();
  }

  // ------------------------------------------------------------ chrome

  /**
   * Top bar: the logo and the name, the specimen; the modes in the middle; File, Save, undo
   * and redo, language, appearance and shortcuts. Icon buttons have tooltips, no titles.
   */
  private buildHeader(): HTMLElement {
    const btn = (id: string, iconPath: string, label: string, onclick: () => void) =>
      h('button', { type: 'button', id, class: 'btn btn-quiet hdr-btn', onclick }, icon(iconPath), h('span', { class: 'btn-text' }, label)) as HTMLButtonElement;
    this.undoBtn = h('button', { type: 'button', class: 'icon-btn', id: 'btn-undo', 'aria-label': t('header.undo'), onclick: () => (this.undo(), tips.again(this.undoBtn)) }, icon(ICONS.undo)) as HTMLButtonElement;
    this.redoBtn = h('button', { type: 'button', class: 'icon-btn', id: 'btn-redo', 'aria-label': t('header.redo'), onclick: () => (this.redo(), tips.again(this.redoBtn)) }, icon(ICONS.redo)) as HTMLButtonElement;
    // "Undo: <what>", or that there is nothing to undo: the buttons stay hoverable when there is none (aria-disabled, not disabled, which takes no pointer)
    const history = (key: 'header.undo' | 'header.redo', can: boolean, what: string | null) => (!can ? t(key === 'header.undo' ? 'header.undoNone' : 'header.redoNone') : what ? `${t(key)}: ${t(what)}` : t(key));
    tips.attach(this.undoBtn, () => ({ label: history('header.undo', this.store.history.canUndo, this.store.history.undoLabelKey), key: 'Ctrl+Z' }));
    tips.attach(this.redoBtn, () => ({ label: history('header.redo', this.store.history.canRedo, this.store.history.redoLabelKey), key: 'Ctrl+Shift+Z' }));
    this.saveBtn = btn('btn-save-project', ICONS.save, t('header.save'), () => this.saveProject());
    tip(this.saveBtn, t('header.saveProject'), 'Ctrl+S');
    this.paintSaveButton();
    // opening things: one menu
    const menu = h('div', { class: 'popover menu', id: 'file-menu', role: 'menu', hidden: true });
    this.fileBtn = h(
      'button',
      { type: 'button', id: 'btn-file', class: 'btn btn-quiet hdr-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('header.file'), onclick: () => (this.updateFileMenu(), this.popovers.toggle(this.fileBtn, menu)) },
      icon(ICONS.file),
      h('span', { class: 'btn-text' }, t('header.file')),
      icon(ICONS.chevron),
    ) as HTMLButtonElement;
    tip(this.fileBtn, t('header.file'));
    const item = (id: string, iconPath: string, label: string, run: () => void) =>
      h('button', { type: 'button', id, class: 'menu-item', role: 'menuitem', onclick: () => (this.popovers.close(), run()) }, icon(iconPath), h('span', {}, label));
    // closing has no key: Ctrl+W would close the browser's tab
    this.closeItem = item('btn-close-model', ICONS.close, t('header.close'), () => void this.closeModel()) as HTMLButtonElement;
    this.closeItem.disabled = !this.hasMesh();
    // scar vectors from another program: into the open model, or into each model of the folder
    this.importIgesItem = item('btn-import-iges', ICONS.file, t('header.importIges'), () => this.igesInput.click()) as HTMLButtonElement;
    this.importFolderItem = item('btn-import-folder-iges', ICONS.open, t('header.importFolderIges'), () => void this.importFolderIges()) as HTMLButtonElement;
    // a copy, or the project into another file from now on
    this.saveAsItem = item('btn-save-as', ICONS.save, t('header.saveAs'), () => this.saveProject(true)) as HTMLButtonElement;
    this.saveAsItem.disabled = !this.hasMesh();
    menu.append(
      item('btn-open', ICONS.cube, t('header.openMesh'), () => this.meshInput.click()),
      item('btn-open-project', ICONS.project, t('header.openProject'), () => this.openProject()),
      item('btn-open-folder', ICONS.open, t('header.openFolder'), () => void this.openFolder()),
      h('hr', { class: 'menu-sep', 'aria-hidden': 'true' }),
      this.importIgesItem,
      this.importFolderItem,
      h('hr', { class: 'menu-sep', 'aria-hidden': 'true' }),
      this.saveAsItem,
      h('hr', { class: 'menu-sep', 'aria-hidden': 'true' }),
      this.closeItem,
    );
    this.updateFileMenu();
    // languages, each named in itself; the current one checked
    const langMenu = h('div', { class: 'popover menu', id: 'lang-menu', role: 'menu', hidden: true });
    const langBtn = h(
      'button',
      { type: 'button', id: 'btn-lang', class: 'btn btn-quiet lang-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('header.language'), onclick: () => this.popovers.toggle(langBtn, langMenu) },
      icon(ICONS.lang),
      h('span', { class: 'lang-short' }, langInfo().short),
    ) as HTMLButtonElement;
    tip(langBtn, t('header.language'));
    for (const l of LANGS) {
      const check = icon(ICONS.check);
      check.classList.add('menu-check');
      langMenu.append(
        h('button', { type: 'button', id: `lang-${l.code}`, class: 'menu-item', role: 'menuitemradio', lang: htmlLang(l.code), 'aria-checked': String(l.code === getLang()), onclick: () => (this.popovers.close(), setLang(l.code)) }, check, h('span', {}, l.label)),
      );
    }
    // light / dark shell: the icon shows what a click switches to
    this.themeBtn = h('button', { type: 'button', class: 'icon-btn', id: 'btn-theme', onclick: () => toggleThemeFrom(this.themeBtn) }) as HTMLButtonElement;
    tips.attach(this.themeBtn, () => ({ label: t(getTheme() === 'dark' ? 'theme.light' : 'theme.dark') }));
    this.paintThemeButton();
    const help = h('button', { type: 'button', class: 'icon-btn', id: 'btn-help', 'aria-label': t('header.help'), onclick: () => this.showHelp() }, icon(ICONS.help));
    tip(help, t('header.help'), '?');
    this.specimenBar = this.buildSpecimenBar();
    this.appModeSeg = this.buildModeSwitch();
    const bar = h(
      'header',
      { class: 'topbar' },
      h(
        'div',
        { class: 'topbar-left' },
        h('div', { class: 'brand' }, brandEl(BRAND.logoSmall, 'brand-logo'), brandEl(BRAND.wordmark, 'brand-wm')),
        this.specimenBar,
      ),
      this.appModeSeg.el,
      h(
        'nav',
        { class: 'top-actions', 'aria-label': t('header.file') },
        h('div', { class: 'menu-wrap' }, this.fileBtn, menu),
        this.saveBtn,
        h('span', { class: 'hdr-sep', 'aria-hidden': 'true' }),
        this.undoBtn,
        this.redoBtn,
        h('span', { class: 'hdr-sep', 'aria-hidden': 'true' }),
        h('div', { class: 'menu-wrap' }, langBtn, langMenu),
        this.themeBtn,
        help,
      ),
    );
    // a window as it is, a language's longer words, the specimen's name: fitted whenever a part changes size
    const watch = new ResizeObserver(() => (bar.isConnected ? fitTopbar(bar) : watch.disconnect()));
    watch.observe(bar);
    for (const part of bar.children) watch.observe(part);
    return bar;
  }

  /** Save is a plain button; a dot on it while there are changes not saved (a project file or the folder's copy). */
  private paintSaveButton(): void {
    if (!this.saveBtn) return;
    this.saveBtn.dataset.dirty = String(this.hasMesh() && this.store.history.dirty);
  }

  private paintThemeButton(): void {
    const b = this.themeBtn;
    if (!b) return;
    const dark = getTheme() === 'dark';
    clear(b);
    b.append(icon20(dark ? ICONS20.sun : ICONS20.moon));
    b.setAttribute('aria-label', t(dark ? 'theme.light' : 'theme.dark'));
  }

  /**
   * The work modes: icon and name (the name drops in narrow windows), Shift+M cycles through them. One amber block
   * slides under the chosen one; it is placed without sliding when the switch first shows or changes size.
   */
  private buildModeSwitch(): ToolRow {
    const buttons = APP_MODES.map((m) => {
      const name = t(`appMode.${m}`);
      const b = h(
        'button',
        { type: 'button', class: 'mode-btn', role: 'radio', id: `app-mode-${m}`, 'data-value': m, 'aria-checked': String(m === this.mode), 'aria-label': name, onclick: () => this.setMode(m) },
        icon20(MODE_ICONS[m]),
        h('span', { class: 'mode-label' }, name),
      );
      tip(b, name, 'Shift+M');
      return b;
    });
    const thumb = h('span', { class: 'mode-thumb', 'aria-hidden': 'true' });
    const el = h('div', { class: 'mode-switch', role: 'radiogroup', 'aria-label': t('appMode.label') }, thumb, ...buttons);
    letGoAfterClick(el);
    let placed = '';
    const place = (slide: boolean) => {
      const b = buttons.find((x) => x.getAttribute('aria-checked') === 'true' && !x.hidden);
      const w = b?.offsetWidth ?? 0;
      if (!b || !w) {
        el.classList.remove('has-thumb');
        placed = '';
        return;
      }
      const at = `${b.offsetLeft}:${w}`;
      if (at === placed && el.classList.contains('has-thumb')) return;
      thumb.classList.toggle('is-placing', !slide || !placed);
      placed = at;
      thumb.style.width = `${w}px`;
      thumb.style.transform = `translateX(${b.offsetLeft}px)`;
      el.classList.add('has-thumb');
      // (the next change slides again)
      if (thumb.classList.contains('is-placing')) requestAnimationFrame(() => requestAnimationFrame(() => thumb.classList.remove('is-placing')));
    };
    // shown, a narrower window (the names go), another language: placed where it is, at once
    new ResizeObserver(() => (el.isConnected ? place(false) : undefined)).observe(el);
    return {
      el,
      set: (v) => {
        buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === v)));
        place(true);
      },
    };
  }

  /** The specimen in the top bar: one button (name and unit) opening a panel with all its details. */
  private buildSpecimenBar(): HTMLElement {
    const id = h('input', { id: 'specimen-id', class: 'ctl-text mono', type: 'text', autocomplete: 'off', spellcheck: 'false' }) as HTMLInputElement;
    id.addEventListener('input', () => updateSpecimen(this.store, { id: id.value }));
    const unit = h(
      'select',
      { id: 'specimen-unit', class: 'ctl-select' },
      ...['mm', 'cm', 'm', 'in'].map((u) => h('option', { value: u }, u)),
      h('option', { value: '' }, t('unit.unknown')),
    ) as HTMLSelectElement;
    unit.addEventListener('change', () => {
      updateSpecimen(this.store, { unit: unit.value });
      writePref('unit', unit.value);
    });
    const head = h(
      'div',
      { class: 'spec-head' },
      h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'specimen-id' }, t('field.specimenId')), id),
      h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'specimen-unit' }, t('field.unit')), unit),
    );
    const type = h('select', { id: 'specimen-type', class: 'ctl-select' }, ...SPECIMEN_TYPES.map((x) => h('option', { value: x }, t(`specimen.type.${x}`)))) as HTMLSelectElement;
    type.addEventListener('change', () => {
      // the next new specimen starts as this one (set first: the folder's row reads it as the change is shown)
      writePref('specimenType', type.value);
      setSpecimenType(this.store, type.value as SpecimenType);
    });
    const typeRow = h('div', { class: 'ctl' }, h('label', { class: 'ctl-label', for: 'specimen-type' }, t('field.specimenType')), type);
    const annotator = textRow('specimen-annotator', t('field.annotator'), '', (v) => {
      updateSpecimen(this.store, { annotator: v });
      writePref('annotator', v);
    });
    const notes = textRow('specimen-notes', t('field.notes'), '', (v) => updateSpecimen(this.store, { notes: v }), { multiline: true });
    const meta = h('dl', { class: 'num-grid', id: 'specimen-meta' });
    const panel = h('div', { class: 'popover spec-panel', id: 'specimen-panel', role: 'dialog', 'aria-label': t('sec.specimen'), hidden: true }, head, typeRow, annotator.el, notes.el, meta);
    const name = h('span', { class: 'spec-name', id: 'specimen-name' });
    const unitText = h('span', { class: 'spec-unit', id: 'specimen-unit-text' });
    const more = h('button', { type: 'button', class: 'spec-btn', id: 'specimen-more', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => this.popovers.toggle(more, panel) }, name, unitText, icon(ICONS.chevron));
    // (its pill gone from a tight bar, the frame is said here)
    tips.attach(more, () => ({ label: more.closest('.topbar.is-tight') && !framePill.hidden && framePill.textContent ? `${t('sec.specimen')} · ${framePill.textContent}` : t('sec.specimen') }));
    const framePill = h('span', { class: 'pill spec-frame', id: 'frame-pill', hidden: true });
    tips.attach(framePill, () => {
      const f = this.store.state.flake.axis?.failure;
      return f ? { label: t(`axis.${f}`) } : null;
    });
    this.specimenRefs = { id, unit, type, annotator: annotator.input, notes: notes.input, meta, name, unitText, framePill };
    this.openUnit = () => {
      if (this.popovers.open !== panel) this.popovers.toggle(more, panel);
      unit.focus();
    };
    return h('div', { class: 'menu-wrap spec-bar', id: 'specimen-bar' }, more, panel, framePill);
  }

  private updateSpecimenBar(): void {
    const r = this.specimenRefs;
    if (!r) return;
    const st = this.store.state;
    this.specimenBar.hidden = !st.mesh;
    softSet(r.id, st.specimen.id);
    if (r.unit.value !== st.specimen.unit) r.unit.value = st.specimen.unit;
    r.type.value = st.specimen.type;
    // a flake's orientation: the technological axis, the principal axes before there is one, or why there is no frame
    const flake = st.specimen.type === 'flake';
    r.framePill.hidden = !flake;
    if (flake) {
      const failed = st.flake.axis?.failure;
      r.framePill.textContent = failed ? t('axis.noFrame') : st.specimen.frame?.source.startsWith(TECHNOLOGICAL_FRAME) ? t('frame.src.technological') : st.specimen.frame ? t('frame.src.other') : t('config.principal');
      r.framePill.classList.toggle('pill-warn', !!failed);
    }
    softSet(r.annotator, st.specimen.annotator);
    softSet(r.notes, st.specimen.notes);
    r.name.textContent = st.specimen.id || t('specimen.untitled');
    r.name.classList.toggle('is-untitled', !st.specimen.id);
    r.unitText.textContent = st.specimen.unit || t('unit.unknown');
    clear(r.meta);
    const m = st.mesh;
    if (m) {
      const file = textValueRow(t('mesh.file'), m.fileName);
      rowCells(file).value.title = `SHA-256 ${m.sha256}`;
      r.meta.append(file, numRow(t('mesh.vertices'), fmtCount(m.vertexCount), '', 'specimen-vertices'), numRow(t('mesh.triangles'), fmtCount(m.triangleCount), '', 'specimen-triangles'));
    }
  }

  /** The display settings: a button at the top right of the view and its panel. */
  private buildDisplayControl(): void {
    const panel = h('div', { class: 'popover display-panel', id: 'display-panel', hidden: true }, this.sidebar.displayEl);
    // the panel scrolls within the view, whichever way it opens
    const fit = () => {
      if (panel.hidden) return;
      panel.style.maxHeight = '';
      const vp = this.viewportEl.getBoundingClientRect(), b = button.getBoundingClientRect(), r = panel.getBoundingClientRect();
      const room = r.top >= b.bottom ? vp.bottom - r.top - 12 : b.top - vp.top - 18;
      if (r.height > room) panel.style.maxHeight = `${Math.max(120, room)}px`;
    };
    const button = h('button', { type: 'button', class: 'btn vp-btn', id: 'btn-display', 'aria-expanded': 'false', onclick: () => {
      this.popovers.toggle(button, panel);
      fit();
    } }, icon20(ICONS20.display), h('span', { class: 'btn-text' }, t('sec.display')));
    const el = h('div', { class: 'viewport-ui vp-display' }, button, panel);
    this.popovers.close();
    if (this.displayCtl) this.displayCtl.replaceWith(el);
    else this.viewportEl.append(el);
    this.displayCtl = el;
    el.hidden = !this.hasMesh();
    // the toolbar leaves it the room it takes, which differs by language (`.vp-toolbar`)
    const watch = new ResizeObserver(() => {
      if (!button.isConnected) watch.disconnect();
      else if (button.offsetWidth) this.viewportEl.style.setProperty('--display-w', `${button.offsetWidth}px`);
    });
    watch.observe(button);
  }

  private resizerEl: HTMLElement | null = null;

  /** Drag the sidebar's left edge to change its width (remembered). */
  private buildSidebarResizer(main: HTMLElement): void {
    // a narrow window keeps room for the 3D view whatever width was chosen
    const apply = (w: number) => main.style.setProperty('--sidebar-w', `min(${w}px, max(300px, 100vw - 480px))`);
    const saved = readPref<number>('sidebarWidth', 0);
    if (saved >= 300 && saved <= 640) apply(saved);
    const handle = h('div', { class: 'sidebar-resizer', role: 'separator', 'aria-orientation': 'vertical', title: t('sidebar.resize') });
    let width = 0;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('is-dragging');
    });
    handle.addEventListener('pointermove', (e) => {
      if (!handle.hasPointerCapture(e.pointerId)) return;
      width = Math.round(Math.max(300, Math.min(640, main.getBoundingClientRect().right - e.clientX)));
      apply(width);
    });
    const end = (e: PointerEvent) => {
      if (!handle.hasPointerCapture(e.pointerId)) return;
      handle.releasePointerCapture(e.pointerId);
      handle.classList.remove('is-dragging');
      if (width) writePref('sidebarWidth', width);
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    main.append(handle);
    this.resizerEl = handle;
  }

  /** The tools of one work mode (`prefix` names their ids, e.g. `mode-draw`). */
  private toolRow(prefix: string, label: string, tools: Array<{ value: string; icon: string; name: string; key: string }>): ToolRow {
    const buttons = tools.map((tool) => {
      const b = h(
        'button',
        { type: 'button', class: 'tool-btn', role: 'radio', id: `${prefix}-${tool.value}`, 'data-value': tool.value, 'aria-checked': 'false', 'aria-label': `${tool.name} (${tool.key})`, onclick: () => this.setTool(tool.value) },
        icon20(tool.icon),
        h('span', { class: 'tool-name' }, tool.name),
        h('span', { class: 'tool-key', 'aria-hidden': 'true' }, tool.key),
      );
      tip(b, tool.name, tool.key);
      return b;
    });
    const el = h('div', { class: 'tool-group', role: 'radiogroup', 'aria-label': label }, ...buttons);
    const set = (v: string) => buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.value === v)));
    set(this.tools?.activeId ?? 'select');
    return { el, set };
  }

  private buildToolbar(): void {
    clear(this.toolbarEl);
    const select = { value: 'select', icon: ICONS20.select, name: t('mode.select'), key: 'V' };
    this.modeSeg = this.toolRow('mode', t('appMode.annotate'), [
      select,
      { value: 'axis', icon: ICONS20.axis, name: t('tool.axis'), key: 'T' },
      { value: 'draw', icon: ICONS20.arrow, name: t('mode.draw'), key: 'A' },
      { value: 'curve', icon: ICONS20.curve, name: t('mode.curve'), key: 'P' },
      { value: 'working-edge', icon: ICONS20.workingEdge, name: t('tool.workingEdge'), key: 'W' },
      { value: 'region', icon: ICONS20.region, name: t('tool.region'), key: 'R' },
      { value: 'relation', icon: ICONS20.relation, name: t('tool.relation'), key: 'B' },
      { value: 'sequence', icon: ICONS20.sequence, name: t('tool.sequence'), key: 'Q' },
      { value: 'landmark', icon: ICONS20.landmark, name: t('tool.landmark'), key: 'K' },
    ]);
    this.measureSeg = this.toolRow('measure-tool', t('appMode.measure'), [select, ...MEASURE_TOOLS.map(([value, key, k, ic]) => ({ value, icon: ic, name: t(key), key: k }))]);
    this.presentSeg = this.toolRow('present-tool', t('appMode.present'), [select, { value: 'section', icon: ICONS20.section, name: t('tool.section'), key: 'X' }]);
    this.snapSeg = segmented('snap', null, SNAP_MODES.map((m) => ({ value: m, label: t(`snap.${m}`) })), this.display.curveSnap, (v) =>
      this.setDisplay((d) => (d.curveSnap = v as SnapMode), 'snap'),
    );
    this.snapSeg.el.setAttribute('aria-label', t('snap.label'));
    this.snapEl = h('div', { class: 'tb-snap', id: 'snap-control' }, icon(ICONS.magnet), this.snapSeg.el);
    tip(this.snapEl, t('snap.label'), 'S');
    this.toolSep = h('span', { class: 'tb-sep', 'aria-hidden': 'true' });
    const fit = h('button', { type: 'button', class: 'tool-btn', id: 'btn-fit', 'aria-label': `${t('view.fit')} (H)`, onclick: () => this.viewer?.viewAll(true) }, icon20(ICONS20.fit), h('span', { class: 'tool-key', 'aria-hidden': 'true' }, 'H'));
    tip(fit, t('view.fit'), 'H');
    // the annotations out of the way of the surface, and back
    const hide = h('button', { type: 'button', class: 'tool-btn', id: 'btn-hide', onclick: () => (this.toggleAnnotations(), tips.again(hide)) }) as HTMLButtonElement;
    tips.attach(hide, () => ({ label: t(this.bare ? 'view.unhide' : 'view.hide'), key: 'Shift+H' }));
    this.hideBtn = hide;
    this.paintHideButton();
    // a flake: the dorsal face toward the viewer, the platform down
    const orient = h('button', { type: 'button', class: 'tool-btn', id: 'btn-orient', 'aria-label': `${t('view.orient')} (F)`, onclick: () => this.orientToAxis() }, icon20(ICONS20.orient), h('span', { class: 'tool-key', 'aria-hidden': 'true' }, 'F')) as HTMLButtonElement;
    tips.attach(orient, () => ({ label: t(this.store.state.flake.axis?.matrix ? 'view.orient' : 'view.orientNone'), key: 'F' }));
    this.orientBtn = orient;
    this.toolbarEl.append(this.modeSeg.el, this.measureSeg.el, this.presentSeg.el, this.toolSep, fit, hide, orient, this.snapEl);
    // the sequences, under the toolbar while the sequence tool is in use
    const bar = h('div', { class: 'viewport-ui vp-seqbar', id: 'sequence-bar', role: 'radiogroup', 'aria-label': t('sequence.title'), hidden: true });
    if (this.sequenceBarEl) this.sequenceBarEl.replaceWith(bar);
    else this.viewportEl.append(bar);
    this.sequenceBarEl = bar;
    this.updateToolbar();
  }

  /** Tools of the current work mode only (the compare mode has none, only the full view). */
  private updateToolbar(): void {
    const annotate = this.mode === 'annotate';
    if (this.modeSeg) {
      this.modeSeg.el.hidden = !annotate;
      // a flake's own tools
      const flake = this.isFlake();
      for (const id of ['mode-axis', 'mode-working-edge']) {
        const b = this.modeSeg.el.querySelector<HTMLElement>(`#${id}`);
        if (b) b.hidden = !flake;
      }
      // scars' relations: not on a generic specimen
      for (const id of ['mode-relation', 'mode-sequence']) {
        const b = this.modeSeg.el.querySelector<HTMLElement>(`#${id}`);
        if (b) b.hidden = this.isGeneric();
      }
    }
    if (this.measureSeg) this.measureSeg.el.hidden = this.mode !== 'measure';
    if (this.presentSeg) this.presentSeg.el.hidden = this.mode !== 'present';
    // the retouch mode belongs to flakes
    const modeBtn = this.header?.querySelector<HTMLElement>('#app-mode-retouch');
    if (modeBtn) modeBtn.hidden = !this.isFlake();
    // (the retouch mode has its one tool always on: no button for it)
    if (this.toolSep) this.toolSep.hidden = this.mode === 'compare' || this.mode === 'retouch';
    if (this.orientBtn) {
      this.orientBtn.hidden = !this.isFlake() || this.mode === 'compare';
      this.orientBtn.disabled = !this.store.state.flake.axis?.matrix;
    }
    if (this.hideBtn) this.hideBtn.hidden = !this.canHideAnnotations();
    if (this.snapEl) this.snapEl.hidden = !annotate || !['curve', 'landmark', 'axis'].includes(this.tools?.activeId ?? '');
    this.updateSequenceBar();
  }

  /** The sequence tool's bar: Q1, Q2 … with their colour and number of scars, the current one marked, then "+". */
  private updateSequenceBar(): void {
    const bar = this.sequenceBarEl;
    if (!bar) return;
    const shown = this.mode === 'annotate' && this.tools?.activeId === 'sequence' && this.hasMesh();
    bar.hidden = !shown;
    if (!shown) return;
    const seqs = this.store.state.sequences;
    if (!seqs.some((q) => q.id === this.currentSequence)) this.currentSequence = seqs[seqs.length - 1]?.id ?? null;
    clear(bar);
    seqs.forEach((q, i) => {
      const b = h(
        'button',
        { type: 'button', class: 'seq-chip', role: 'radio', 'data-id': q.id, 'aria-checked': String(q.id === this.currentSequence), 'aria-label': `${q.label} · ${t('sequence.members', { n: q.scarIds.length })}`, onclick: () => this.setCurrentSequence(q.id) },
        h('span', { class: 'chip', style: `--chip:${sequenceSwatch(i)}` }),
        h('span', { class: 'seq-chip-label mono' }, q.label),
        h('span', { class: 'seq-chip-count mono' }, String(q.scarIds.length)),
        i < 9 ? h('span', { class: 'tool-key', 'aria-hidden': 'true' }, String(i + 1)) : null,
      );
      tip(b, `${q.label} · ${t('sequence.members', { n: q.scarIds.length })}`, i < 9 ? String(i + 1) : undefined);
      bar.append(b);
    });
    const add = h('button', { type: 'button', class: 'seq-chip seq-add', id: 'sequence-bar-add', 'aria-label': `${t('sequence.new')} (N)`, onclick: () => this.newSequence() }, icon20(ICONS20.plus), h('span', { class: 'tool-key', 'aria-hidden': 'true' }, 'N'));
    tip(add, t('sequence.new'), 'N');
    bar.append(add);
    // just under the toolbar, which may have wrapped onto two lines
    bar.style.top = `${this.toolbarEl.offsetTop + this.toolbarEl.offsetHeight + 8}px`;
  }

  private setCurrentSequence(id: string): void {
    this.currentSequence = id;
    this.updateSequenceBar();
  }

  /** A new sequence (after the others), made current. */
  private newSequence(): void {
    if (!this.hasMesh()) return;
    this.currentSequence = addSequence(this.store).id;
    this.updateSequenceBar();
  }

  /** Sequence tool: a click puts the scar into the current sequence, or takes it out when it is there. */
  private toggleInSequence(scarId: string): void {
    const seqs = this.store.state.sequences;
    const q = seqs.find((x) => x.id === this.currentSequence) ?? null;
    if (!q) {
      // no sequence yet: the first click starts one
      this.currentSequence = addSequence(this.store, [scarId]).id;
      this.updateSequenceBar();
      return;
    }
    setScarSequence(this.store, scarId, q.scarIds.includes(scarId) ? null : q.id);
  }

  /** What a new specimen is: the card chosen on the start page (or the type last set), else what the last specimen was. */
  private newSpecimenType(fallback: SpecimenType = 'core'): SpecimenType {
    const pref = readPref<string>('specimenType', fallback);
    return SPECIMEN_TYPES.find((x) => x === pref) ?? fallback;
  }

  /**
   * The empty view: open a model (or a folder, or a project); dropping a file works too. Behind it, still, the start
   * page's grid and rings; above the buttons, the module's drawing.
   */
  private buildEmptyView(): void {
    const type = this.newSpecimenType();
    this.emptyType = type;
    clear(this.emptyEl);
    const drawing = brandEl(BRAND.icons[type], 'vp-empty-icon');
    drawing.id = 'empty-icon';
    drawing.dataset.type = type;
    drawing.setAttribute('aria-hidden', 'true');
    this.emptyEl.append(
      h('div', { class: 'vp-empty-bg', 'aria-hidden': 'true' }, h('div', { class: 'start-grid' }), h('div', { class: 'start-rings' }, svgFrom(RINGS))),
      drawing,
      h('button', { type: 'button', class: 'btn btn-primary btn-lg', id: 'empty-open', onclick: () => this.meshInput.click() }, icon(ICONS.open), t('header.openMesh')),
      h(
        'div',
        { class: 'vp-empty-row' },
        h('button', { type: 'button', class: 'btn', id: 'empty-open-folder', onclick: () => void this.openFolder() }, t('header.openFolder')),
        h('button', { type: 'button', class: 'btn', id: 'empty-open-project', onclick: () => this.openProject() }, t('header.openProject')),
      ),
      h('span', { class: 'vp-empty-formats mono' }, 'PLY · STL · OBJ'),
    );
  }

  newSpecimenTypeOf(): SpecimenType {
    return this.newSpecimenType();
  }

  setNewSpecimenType(type: SpecimenType): void {
    writePref('specimenType', type);
    // with no model open, the empty view shows that module's drawing
    if (!this.hasMesh() && type !== this.emptyType) this.buildEmptyView();
    this.sidebar.refresh('workspace');
  }

  /** A card of the start page: what a new model will be, and on into the workspace. */
  private enterModule(type: SpecimenType): void {
    writePref('specimenType', type);
    this.entered = true;
    // the empty view shows that module's drawing
    if (type !== this.emptyType) this.buildEmptyView();
    this.updateMeshDependentUi();
  }

  /** What the open model is, or, with none, what the next one will be (the module chosen). */
  moduleType(): SpecimenType {
    return this.hasMesh() ? this.store.state.specimen.type : this.newSpecimenType();
  }

  /** The last change was the user's own (not a model or project opened, nor undo or redo): what changed by it may flash. */
  userChanged(): boolean {
    return this.store.history.lastStep === 'execute';
  }

  /** The start page until a module is chosen; a model dropped on it, or a folder open, leave it too. */
  private startShown(): boolean {
    return !this.entered && !this.hasMesh() && !this.workspace;
  }

  private updateStartPage(): void {
    const shown = this.startShown();
    this.startEl.hidden = !shown;
    // it has the whole window: nothing under it takes the focus, or the keys
    this.header.hidden = shown;
    this.mainEl.inert = shown;
    this.emptyEl.hidden = shown || this.hasMesh() || !!this.workspace;
    if (shown !== this.startOnScreen) {
      this.startOnScreen = shown;
      if (shown) this.startPage.show(this.newSpecimenType());
      else this.startPage.leave();
    }
    // a file dragged in is dropped on whichever is in front
    (shown ? this.startEl : this.viewportEl).append(this.dropEl);
  }

  /** What the specimen has of what it is annotated with, as pills over the view; a click goes to where it is made. */
  private updateStatus(): void {
    const el = this.statusEl;
    const st = this.store.state;
    if (!st.mesh) {
      el.hidden = true;
      this.statusKey = '';
      return;
    }
    // (regions not found yet count as not there)
    const fill = this.fillInfo();
    const status = annotationStatus(st, this.regions?.results ?? [], this.gm, fill && fill.fill + fill.pending);
    const key = JSON.stringify([status.items, this.nextCurveType]);
    el.hidden = false;
    if (key === this.statusKey) return;
    const counted = this.statusKey.length > 0;
    this.statusKey = key;
    const armed = this.nextCurveType;
    // what the user's own change just made done ticks itself (not on opening a model, undo or redo)
    const was = this.statusDone;
    this.statusDone = new Map(status.items.map((i) => [i.key, i.done]));
    const ticks = counted && this.userChanged() ? new Set(status.items.filter((i) => i.done && was.get(i.key) === false).map((i) => i.key)) : new Set<string>();
    clear(el);
    const toggle = h('button', { type: 'button', class: 'status-pill status-count mono', id: 'status-count', 'aria-expanded': String(el.classList.contains('is-open')), onclick: () => this.toggleStatus() }, `${status.done}/${status.total}`);
    el.append(toggle);
    for (const item of status.items) {
      const pill = h(
        'button',
        {
          type: 'button',
          class: `status-pill${item.optional ? ' is-optional' : ''}${armed && armed === STATUS_CURVE_TYPES[item.key] ? ' is-armed' : ''}${ticks.has(item.key) ? ' is-ticking' : ''}`,
          id: `status-${item.key}`,
          'data-done': String(item.done),
          onclick: () => this.goToStatus(item.key),
        },
        // (the drawing shows it; the sign stays in the text)
        h('span', { class: 'status-mark-box', 'aria-hidden': 'true' }, svgFrom(STATUS_MARK), h('span', { class: 'status-glyph' }, item.done ? '✓' : '○')),
        h('span', {}, t(`status.${item.key}`)),
      );
      tips.attach(pill, () => ({ label: gmToCheck(item) || t(item.notApart ? 'status.why.faces.open' : item.notMeeting ? 'status.why.edge.open' : item.key === 'unit' && !this.isFlake() ? 'status.why.unit.core' : `status.why.${item.key}`) }), 'above');
      el.append(pill);
    }
    this.fitStatus();
    // the folder's list says the same of the open model
    if (counted && this.workspace) this.sidebar.refresh('workspace');
  }

  /** A narrow view shows the count alone, the pills on hovering over it or clicking it. */
  private fitStatus(): void {
    const narrow = this.viewportEl.clientWidth < STATUS_COLLAPSE_PX;
    this.statusEl.classList.toggle('is-collapsed', narrow);
    if (!narrow) this.setStatusOpen(false);
  }

  private setStatusOpen(open: boolean): void {
    this.statusEl.classList.toggle('is-open', open);
    this.statusEl.querySelector('#status-count')?.setAttribute('aria-expanded', String(open));
  }

  /** (Open already while the pointer is over them: a click leaves them so.) */
  private toggleStatus(): void {
    if (!this.statusHovered) this.setStatusOpen(!this.statusEl.classList.contains('is-open'));
  }

  private takeNextCurveType(): string | null {
    const type = this.nextCurveType;
    this.nextCurveType = null;
    if (type) this.updateStatus();
    return type;
  }

  /** To the annotate mode and where the missing thing is made. */
  private goToStatus(key: StatusKey): void {
    this.setMode('annotate');
    // an edge not reaching the outline: that edge, to move its ends
    const st = this.store.state;
    if (key === 'edge' && annotationStatus(st, this.regions?.results ?? []).items.find((i) => i.key === 'edge')?.notMeeting) {
      this.setTool('select');
      this.selection.set(st.curves.find((c) => c.attributes.type === 'edge')?.id ?? null);
      return;
    }
    const curveType = STATUS_CURVE_TYPES[key];
    if (curveType) {
      this.setTool('curve');
      this.nextCurveType = curveType;
      this.updateStatus();
      return;
    }
    if (key === 'unit') return this.openUnit();
    if (key === 'axis') return this.setTool('axis');
    if (key === 'scar_arrows') return this.setTool('draw');
    if (key === 'gm') return this.sidebar.focusSection('gm');
    if (key === 'scar_regions') {
      this.sidebar.focusSection('regions');
      this.pending.at = 0;
      return this.showPending();
    }
    // the faces and the retouch regions
    this.setTool('region');
    this.sidebar.focusTool('region');
  }

  private rebuildChrome(): void {
    const newHeader = this.buildHeader();
    this.header.replaceWith(newHeader);
    this.header = newHeader;
    const newSidebar = buildSidebar(this);
    const scroll = this.sidebar.el.scrollTop;
    this.sidebar.el.replaceWith(newSidebar.el);
    this.sidebar = newSidebar;
    if (this.tools?.activeId) newSidebar.focusTool(this.tools.activeId);
    newSidebar.el.scrollTop = scroll;
    if (this.resizerEl) this.resizerEl.title = t('sidebar.resize');
    this.buildToolbar();
    this.startPage.paint();
    this.buildEmptyView();
    this.buildHarrisPanel();
    this.buildConfigPanel();
    this.buildProfilePanel();
    this.buildRetouchPanels();
    this.buildDisplayControl();
    this.updateSpecimenBar();
    this.statusKey = '';
    this.updateUndoButtons();
    this.updateMeshDependentUi();
    this.updateCursor();
    this.queueCoords();
    // the view's own labels (the technological axis, a flake's landmarks, a measure's drawing) in the new language too
    if (this.hasMesh()) {
      this.syncAnnotations();
      this.refreshHint();
      this.viewer?.requestRender();
    }
  }

  private updateUndoButtons(): void {
    const hst = this.store.history;
    this.undoBtn.setAttribute('aria-disabled', String(!hst.canUndo));
    this.redoBtn.setAttribute('aria-disabled', String(!hst.canRedo));
  }

  private updateMeshDependentUi(): void {
    const has = this.hasMesh();
    this.updateStartPage();
    this.updateStatus();
    if (this.appModeSeg) this.appModeSeg.el.hidden = !has;
    this.toolbarEl.hidden = !has;
    this.saveBtn.disabled = !has;
    this.paintSaveButton();
    // (the empty view closes too, back to the choice of module)
    if (this.closeItem) this.closeItem.disabled = !has && !!this.workspace;
    if (this.saveAsItem) this.saveAsItem.disabled = !has;
    this.updateFileMenu();
    if (this.displayCtl) this.displayCtl.hidden = !has;
    this.updateSpecimenBar();
    this.sidebar.refresh('mesh');
    this.updateHarris();
    this.updateConfigPanel();
    this.updateProfile();
    // (the figure card shows with the model, in present mode)
    this.schedulePreview();
  }

  /** Importing needs a model (the folder's import, a folder); neither while a batch runs. */
  private updateFileMenu(): void {
    if (this.importIgesItem) this.importIgesItem.disabled = !this.hasMesh() || !!this.batch;
    if (this.importFolderItem) {
      this.importFolderItem.hidden = !this.workspace;
      this.importFolderItem.disabled = !!this.batch;
    }
  }

  private updateCursor(): void {
    const tools = this.tools;
    if (!tools) return;
    const tool = tools.activeTool;
    let cursor = tool ? tool.cursor() : 'default';
    if (tools.navigating) cursor = 'grab';
    if (tools.adjustingLight) cursor = 'crosshair';
    this.viewportEl.style.cursor = cursor;
    // (the placing tools click through the labels)
    this.viewportEl.dataset.tool = tools.activeId ?? '';
    this.modeSeg?.set(tools.activeId ?? 'select');
    this.measureSeg?.set(tools.activeId ?? 'select');
    this.presentSeg?.set(tools.activeId ?? 'select');
    this.updateToolbar();
  }

  private queueCoords(): void {
    if (this.coordsQueued) return;
    this.coordsQueued = true;
    requestAnimationFrame(() => {
      this.coordsQueued = false;
      const hit = this.lastHover;
      const m = this.store.state.mesh;
      clear(this.coordEl);
      if (hit) {
        // three right-aligned columns of fixed width, so the reading does not jump
        const u = quantityUnit('coord', this.store.state.specimen.unit);
        for (const [k, v] of [['x', hit.point.x], ['y', hit.point.y], ['z', hit.point.z]] as const)
          this.coordEl.append(h('span', { class: 'coord-k' }, k), h('span', { class: 'coord-v' }, fmtQuantity('coord', v, this.store.state.specimen.unit)));
        if (u) this.coordEl.append(h('span', { class: 'unit' }, ` ${u}`));
      } else if (m) {
        this.coordEl.textContent = t('status.mesh', { v: fmtCount(m.vertexCount), t: fmtCount(m.triangleCount) });
      }
    });
  }

  // ------------------------------------------------------------ state → view

  private onStoreChange(c: Change): void {
    const sel = this.selection.id;
    this.edgeDetails = null;
    if (sel && this.store.state.flake.axis?.id !== sel && !this.store.scar(sel) && !this.store.curve(sel) && !this.store.workingEdge(sel) && !this.store.measurement(sel) && !this.store.plane(sel) && !this.store.section(sel) && !this.store.region(sel) && !this.store.relation(sel) && !this.store.sequence(sel) && !this.store.landmark(sel) && !this.store.symmetryRef(sel))
      this.selection.set(null);
    if (['landmarks', 'reset', 'specimen', 'flake'].includes(c.kind)) this.landmarks = landmarkTable(this.store.state);
    if (c.kind === 'landmarks') this.rememberLandmarkNames();
    if (c.kind === 'reset') this.names = null;
    if (['scars', 'relations', 'sequences', 'reset'].includes(c.kind)) {
      // the problem list closes once there is nothing in it
      const n = relationProblems(this.relationChecks()).length;
      if (n === 0) this.problemsOpen = false;
      if (this.focusedProblem !== null && this.focusedProblem >= n) this.focusedProblem = null;
      if (c.kind !== 'scars') this.paintRegions();
      if (c.kind === 'reset') this.forgetFaces();
      // (a core's is drawn once its faces are known: `resolveRegionsNow`)
      if (c.kind !== 'scars' || !this.partition || !this.isCore()) this.updateHarris();
    }
    if (c.kind !== 'measurements' && c.kind !== 'specimen') this.updatePlanes();
    if (c.kind === 'sections' || c.kind === 'reset') this.updateSections();
    if (c.kind === 'curves' || c.kind === 'reset') {
      this.rails = null;
      this.updatePartition();
    }
    // (a plane's regions: its fit)
    else if (c.kind === 'regions' || c.kind === 'scars' || c.kind === 'planes') this.resolveRegionsNow();
    // (what a reference is computed from may have changed; a swap, a label or a note is no reason to compute it again)
    if (['symmetry', 'curves', 'flake', 'specimen', 'reset'].includes(c.kind)) this.updateSymmetry();
    if (c.kind === 'symmetry') {
      // (a reference may go by open curves that are not measured)
      if (partingRings(this.store.state).some((r) => this.edgeOnMesh(r) === undefined)) this.scheduleSinuosity();
      this.updateConfiguration();
      this.refreshHint();
      this.updateSymmetryShading();
    }
    // the frame (specimen) changes the box: updateAuto below
    if (['scars', 'configuration', 'reset', 'specimen'].includes(c.kind)) this.updateConfiguration();
    if (c.kind === 'specimen' || c.kind === 'reset') {
      // the retouch mode belongs to flakes: a specimen turned into a core goes back to measuring, a core opened to annotating
      if (this.mode === 'retouch' && !this.isFlake()) this.setMode(c.kind === 'reset' ? 'annotate' : 'measure', c.kind !== 'reset');
      else if (c.kind === 'reset' && this.isFlake() && readPref<string>('mode', '') === 'retouch') this.setMode('retouch', false);
      this.updateToolbar();
      this.updateRetouch();
      // a flake's tools belong to flakes, the scars' relations not to a generic specimen
      if (!this.isFlake() && ['axis', 'working-edge'].includes(this.tools?.activeId ?? '')) this.setTool('select');
      if (this.isGeneric() && ['relation', 'sequence'].includes(this.tools?.activeId ?? '')) this.setTool('select');
      const chosen = this.selection.id;
      if (!this.isFlake() && this.tools && chosen && (this.store.landmark(chosen)?.code || this.store.state.flake.axis?.id === chosen || this.store.workingEdge(chosen))) this.selection.set(null);
      if (this.isGeneric() && this.selection.id && (this.store.relation(this.selection.id) || this.store.sequence(this.selection.id))) this.selection.set(null);
      this.paintRegions();
    }
    // technological axis, platform outline, platform region or ends: measured again
    // (of the specimen's details, its type and unit count)
    const specimenKey = `${this.store.state.specimen.type}|${this.store.state.specimen.unit}`;
    const specimenCounts = c.kind === 'specimen' && specimenKey !== this.specimenKey;
    // another specimen or another type: what was shown of a measure goes, fixed or not
    if (c.kind === 'reset' || (specimenCounts && !this.specimenKey.startsWith(`${this.store.state.specimen.type}|`))) this.clearHints();
    this.specimenKey = specimenKey;
    if (['flake', 'landmarks', 'regions', 'reset'].includes(c.kind) || specimenCounts) this.scheduleFlake();
    // a flake has a platform outline to follow, a core does not
    if (specimenCounts) {
      this.rails = null;
      this.updatePartition();
      this.scheduleEdgeAngles();
      this.scheduleSinuosity();
    }
    if (c.kind === 'curves' || c.kind === 'reset') {
      this.scheduleEdgeAngles();
      this.scheduleSinuosity();
    }
    if (['flake', 'specimen', 'reset'].includes(c.kind)) this.scheduleRetouchIndices();
    if (c.kind === 'sampling') this.samplingChanged();
    if (c.kind === 'gm') this.keepFolderGm();
    if (['gm', 'flake', 'landmarks', 'specimen', 'reset'].includes(c.kind)) this.scheduleGm();
    this.syncAnnotations();
    const map: Record<Change['kind'], RefreshKind> = { imports: 'arrows', gm: 'landmarks', sampling: 'sampling', flake: 'flake', scars: 'arrows', curves: 'curves', workingEdges: 'curves', measurements: 'measurements', planes: 'planes', sections: 'sections', regions: 'regions', relations: 'relations', sequences: 'sequences', landmarks: 'landmarks', symmetry: 'symmetry', configuration: 'configuration', specimen: 'specimen', reset: 'all' };
    this.sidebar.refresh(map[c.kind]);
    if (c.kind === 'curves' || c.kind === 'reset') this.sidebar.refresh('landmarks');
    if (c.kind === 'workingEdges' || c.kind === 'curves' || c.kind === 'sampling') {
      // what is measured on them, and what shows the station's
      this.sidebar.refresh('retouch');
      if (this.retouching()) {
        this.queueStation();
        this.drawPlan();
      }
    }
    if (c.kind === 'specimen') {
      this.sidebar.refresh('arrows');
      this.sidebar.refresh('curves');
      this.sidebar.refresh('measurements');
    }
    if (c.kind === 'flake') {
      this.updateSpecimenBar();
      this.updateToolbar();
    }
    if (c.kind === 'specimen' || c.kind === 'reset') {
      this.updateSpecimenBar();
      this.updateAuto();
      this.sidebar.refresh('figure');
      this.sidebar.refresh('workspace');
    }
    if (['scars', 'sequences', 'reset'].includes(c.kind)) this.updateSequenceBar();
    this.relationChip?.update();
    if (c.kind === 'reset') this.unsaved = false;
    else if (!this.borrowing) {
      const first = !this.unsaved;
      this.unsaved = true;
      // a read-only folder: the first edit makes something to download
      if (first && this.workspace && !this.workspace.writable) this.sidebar.refresh('workspace');
      this.scheduleAutosave();
      this.scheduleFolderSave();
    }
    this.scheduleAgreement();
    this.queueCoords();
    this.updateStatus();
    this.refreshHint();
    // the arrow of a piece left to the user is chosen: on to the next piece
    const made = c.kind === 'regions' && this.pendingScar ? this.store.region(this.pendingScar.region) : undefined;
    if (made?.type === 'scar' && made.scarId !== this.pendingScar!.scar) {
      this.pendingScar = null;
      this.nextPending(-1, made.id);
    }
  }

  // ------------------------------------------------------------ how a measure was taken

  hoverHint(key: string | null): void {
    clearTimeout(this.hintTimer);
    if (key !== this.hintMuted) this.hintMuted = null;
    if (key === null || key === this.hintMuted) {
      if (this.hintHover === null) return;
      this.hintHover = null;
      this.syncHint();
      return;
    }
    if (key === this.hintHover) return;
    this.hintTimer = window.setTimeout(() => {
      this.hintHover = key;
      this.syncHint();
    }, MEASURE_HINT_PARAMETERS.HOVER_MS);
  }

  focusHint(key: string | null): void {
    if (key === this.hintFocus) return;
    this.hintFocus = key;
    this.syncHint();
  }

  pinHint(key: string): void {
    // (a click on a curve's row selects the curve: its colours and chart are what is wanted then)
    if (key.startsWith('edge:')) return;
    clearTimeout(this.hintTimer);
    if (this.hintPinned === key) {
      this.letGoOfPin();
      if (this.hintFocus === key) this.hintFocus = null;
    } else this.hintPinned = key;
    this.syncHint();
  }

  /** Esc: what is fixed goes. Whether there was anything to let go. */
  private unpinHint(): boolean {
    if (!this.hintPinned) return false;
    clearTimeout(this.hintTimer);
    this.letGoOfPin();
    this.syncHint();
    return true;
  }

  /** What is fixed goes, and with the pointer on its row it does not come straight back. */
  private letGoOfPin(): void {
    if (this.hintHover === this.hintPinned) {
      this.hintMuted = this.hintPinned;
      this.hintHover = null;
    }
    this.hintPinned = null;
  }

  private clearHints(): void {
    clearTimeout(this.hintTimer);
    this.hintHover = this.hintFocus = this.hintPinned = this.hintMuted = null;
    this.syncHint();
  }

  /** What it was drawn from changed: drawn again. */
  private refreshHint(): void {
    if (this.hintHover ?? this.hintFocus ?? this.hintPinned) this.syncHint();
  }

  /** What is asked for, drawn from what the measures returned; nothing where a value is empty. */
  private syncHint(): void {
    const layer = this.hintLayer, loaded = this.loaded;
    const key = this.hintHover ?? this.hintFocus ?? this.hintPinned;
    const hint = key && layer && loaded ? this.hintOf(key) : null;
    this.syncSymmetryHint(hint ? key : null);
    // another measure comes into view and fades in; the same one drawn again (its inputs or the theme changed) is there at once
    const fadeIn = !!hint && this.hintShown?.key !== key;
    this.hintShown = key && hint ? { key, hint } : null;
    if (hint) this.showHint(layer!, hint, loaded!, fadeIn);
    else layer?.clear(true);
    this.paintHintRows();
  }

  /** Draw a hint in the theme's colours. */
  private showHint(layer: HintLayer, hint: MeasureHint, loaded: LoadedMesh, fadeIn = false): void {
    const css = getComputedStyle(document.documentElement);
    const colour = (name: string) => css.getPropertyValue(name).trim();
    layer.show(hint, { current: colour('--accent'), second: colour('--hint-second'), other: colour('--hint-other'), otherHalo: colour('--hint-other-halo') }, loaded.offset, loaded.geometry.getAttribute('position') as THREE.BufferAttribute, loaded.geometry.index!, fadeIn);
  }

  /** Which rows of measures are shown and fixed; a table's cell lights its row's name and its column's head with it. */
  paintHintRows(): void {
    if (!this.sidebar) return;
    const shown = this.hintShown?.key ?? null;
    const lit = new Set<Element>();
    for (const el of this.sidebar.el.querySelectorAll<HTMLElement>('[data-hint]')) {
      const on = el.dataset.hint === shown, pinned = el.dataset.hint === this.hintPinned;
      el.classList.toggle('is-hinted', on);
      el.classList.toggle('is-pinned', pinned);
      if ((on || pinned) && el instanceof HTMLTableCellElement) {
        const row = el.parentElement as HTMLTableRowElement;
        const head = row.querySelector('th');
        if (head) lit.add(head);
        // (a cell before it may stand for several columns)
        const at = [...row.cells].slice(0, el.cellIndex).reduce((n, c) => n + c.colSpan, 0);
        const col = el.closest('table')?.tHead?.rows[0]?.cells[at];
        if (col) lit.add(col);
      }
    }
    for (const th of this.sidebar.el.querySelectorAll('.measure-table th')) th.classList.toggle('is-lit', lit.has(th));
  }

  /** The drawing of a row of the measure mode (`group:item`). */
  private hintOf(key: string): MeasureHint | null {
    const loaded = this.loaded;
    if (this.mode !== 'measure' || !loaded) return null;
    const st = this.store.state;
    const unit = st.specimen.unit;
    const at = key.indexOf(':');
    const group = key.slice(0, at), item = key.slice(at + 1);
    const whole = (item === 'area' && !!this.auto) || (item === 'volume' && this.auto?.volume != null);
    switch (group) {
      case 'flake':
        if (item === 'area' || item === 'volume') return whole ? wholeModelHint() : null;
        return this.flake && this.isFlake() ? flakeHint(item as FlakeMeasure, this.flake, unit) : null;
      case 'auto': {
        if (item === 'area' || item === 'volume') return whole ? wholeModelHint() : null;
        const a = this.auto;
        return a && this.autoMorph ? dimensionsHint(item as 'length' | 'width' | 'thickness', this.autoMorph, { length: a.length, width: a.width, thickness: a.thickness }, unit) : null;
      }
      // the same along the specimen frame: the model's box
      case 'frame': {
        const axes = this.specimenAxes();
        if (!axes || this.isFlake()) return null;
        const { lo, hi } = this.modelExtents(axes);
        return frameHint(item as 'length' | 'width' | 'thickness', [axes.x, axes.y, axes.z], [lo.x, lo.y, lo.z], [hi.x, hi.y, hi.z], unit);
      }
      // a symmetry reference (`id|volume`, `id|area`: its sides; `id|shape`, `id|deviation`: the deviation's colours) and its plane (syncSymmetryHint)
      case 'symmetry': {
        const [id, what] = item.split('|');
        const ref = st.symmetry.find((s) => s.id === id);
        const c = ref ? this.symmetry.computed(ref.id) : null;
        if (!ref || !c || this.isHidden(ref.id)) return null;
        const parts = c.sides?.parts, filled = this.symmetry.filled(ref.id);
        if (!parts) return [];
        if (what === 'volume' || what === 'area') return symmetryHint(parts, ref.swap, loaded.offset, filled);
        // (a closed curve is there to be seen, the way open ones are joined is not)
        return filled ? partingLineHint(parts, loaded.offset, filled) : [];
      }
      // (a curve hidden for the session shows nothing)
      case 'edge': {
        const c = this.store.curve(item), r = this.edgeAngleResult(item);
        return c && r && !this.isHidden(c.id) ? stationsHint(this.lineOf(c), r.stations) : null;
      }
      // an edge's waviness, its roughness or its sharp part (`edge|item`): the lines it was measured between
      case 'sinuosity': {
        const [id, what] = item.split('|');
        const e = this.edgesOnMesh.get(id);
        if (!e?.found || typeof e.found === 'string' || e.ring.curves.every((c) => this.isHidden(c.id))) return null;
        return sinuosityHint(what as SinuosityItem, e.found, e.result);
      }
      // the surface average at one station and distance (`curve|station|%`): its two groups of triangles
      case 'edgesfa': {
        const [id, k, pct] = item.split('|').map((x, j) => (j ? Number(x) : x)) as [string, number, number];
        const c = this.store.curve(id), r = this.edgeAngleResult(id), s = r?.stations[k];
        const i = r ? r.pcts.indexOf(pct) : -1;
        if (!c || !s?.point || i < 0 || s.surface_average[i] == null || this.isHidden(c.id)) return null;
        const faces = this.surfaceFacesAt(id, k, r!.distances[i]!);
        return faces ? surfaceAverageHint(faces, s.point) : null;
      }
      // a flake's exterior platform angle, or its bulb angle (`method|%`)
      case 'epa':
      case 'bulb': {
        const [m, pct] = item.split('|');
        const angles = this.flakeAngles(), method = EPA_METHODS.find((x) => x === m);
        const i = angles ? angles[group].pcts.indexOf(Number(pct)) : -1;
        return angles && method && i >= 0 ? flakeAngleHint(group, method, i, angles, this.flake!.construction.profile) : null;
      }
    }
    return null;
  }

  /** The triangles the surface average took at a curve's station within `distance`: worked out for that station alone, and kept while it is drawn. */
  private surfaceFacesAt(curveId: string, k: number, distance: number): NonNullable<SurfaceAverage['faces']>[number] | null {
    const loaded = this.loaded, entry = this.edgeResults.get(curveId), c = this.store.curve(curveId), at = entry?.result?.stations[k]?.point;
    if (!loaded || !c || !at) return null;
    const key = `${curveId}|${k}|${distance}|${entry!.key}`;
    if (this.surfaceFaces?.key !== key || this.surfaceFaces.loaded !== loaded) {
      const input = this.edgeInput(c);
      this.surfaceFaces = { key, loaded, faces: (input && surfaceAverageStation(input, entry!.sections?.stations[k]?.normal ?? null, at, distance)?.faces?.[0]) ?? null };
    }
    return this.surfaceFaces.faces;
  }

  /** The sequence tool is in use: arrows and scar regions are coloured by sequence, the scars in none faded. */
  private sequencing(): boolean {
    return this.mode === 'annotate' && this.tools?.activeId === 'sequence';
  }

  /** Scars in no sequence (faded while sequencing). */
  private unsequenced(): Set<string> {
    const st = this.store.state;
    const inSeq = new Set(st.sequences.flatMap((q) => q.scarIds));
    return new Set(st.scars.filter((s) => !inSeq.has(s.id)).map((s) => s.id));
  }

  /** Scars not on the picked face or cone of the configuration (faded while it is picked), or null. */
  private offFace(): Set<string> | null {
    const r = this.configResult;
    const pick = this.pickedFace;
    if (!pick || !r || this.mode !== 'annotate') return null;
    const off = isBicone(r) ? r.scars.filter((s) => s.cone !== pick) : r.scars.filter((s) => s.face !== pick);
    return new Set(off.map((s) => s.id));
  }

  // ------------------------------------------------------------ volumetric configuration

  /** Recompute the configuration (cheap) from the scars, the corrections and the box or the volume split; show it in the panel, the sketch and the cube. */
  private updateConfiguration(): void {
    const st = this.store.state;
    // a core's: a flake's data do not go through it
    // (the bicone needs only the sides of its reference: it does not wait for the rest)
    this.configResult = this.isCore() ? coreConfiguration(st, this.configBox, biconeVolumes(st, this.symmetry.values(st, this.loaded?.offset ?? null, true))) : null;
    // a face of the box with the bicone, or a cone with the box: let go
    if (this.pickedFace && !this.pickFits(this.pickedFace)) this.pickedFace = null;
    this.updateConfigPanel();
    this.sidebar.refresh('configuration');
  }

  /** A face with the box, a cone with the bicone. */
  private pickFits(pick: ConfigPick): boolean {
    const r = this.configResult;
    const cone = pick === 'upper' || pick === 'lower';
    return !!r && cone === isBicone(r);
  }

  configStatus(): ConfigStatus | null {
    const st = this.store.state;
    if (!this.isCore() || st.configuration.model !== 'bicone' || this.configResult || !this.hasMesh()) return null;
    const ref = biconeRefOf(st);
    const sides = ref && this.symmetry.hasSource(ref.id) ? this.symmetry.shown(ref, this.loaded?.offset ?? null) : null;
    if (!this.measureBase || (sides && !sides.done.sides)) return 'computing';
    if (this.measureBase.topology.closed === false) return 'not_closed';
    const why = sides?.now?.reasons.volume;
    return why === 'curve_crosses' || why === 'negative_volume' ? why : 'split_invalid';
  }

  symmetryUpHint(curveId: string): Vec3 {
    const st = this.store.state;
    return defaultUpHint(ringOf(st, curveId)?.curves.flatMap((c) => c.points) ?? [], st.scars, this.towardViewer());
  }

  useEdgeCurve(curveId: string): void {
    if (!this.store.curve(curveId)?.closed) return;
    useBiconeCurve(this.store, curveId, this.symmetryUpHint(curveId));
  }

  /** The points of the closed curve the bicone stands on (its base), or null. */
  private biconeCurvePoints(): Vec3[] | null {
    const ref = biconeRefOf(this.store.state);
    return ref ? (this.store.curve(ref.source.curveId)?.points ?? null) : null;
  }

  /** The configuration panel and the view cube are shown: switched on, in the annotate mode, with a scar with an arrow. */
  private configShown(): boolean {
    return this.display.configuration && this.mode === 'annotate' && this.hasMesh() && this.isCore() && this.store.state.scars.some(hasVector);
  }

  /** Show or hide the configuration panel (and the cube); hidden, it lets go of the picked face. */
  private updateConfigPanel(): void {
    const shown = this.configShown();
    const el = this.configEl;
    if (el) {
      const was = !el.hidden;
      el.hidden = !shown;
      if (shown && !was) this.configFit?.();
    }
    if (!shown && this.pickedFace) this.selectConfigFace(null);
    else this.syncConfigViews();
  }

  private syncConfigViews(): void {
    this.viewCube?.set(this.configResult, this.pickedFace, this.configShown());
    this.sketch?.set(this.configResult, this.store.state.scars, this.pickedFace, this.selectedScar(), this.biconeCurvePoints());
  }

  /** The volumetric configuration's panel over the view (made as the Harris matrix's), holding the sidebar's configuration content. */
  private buildConfigPanel(): void {
    const panel = floatingPanel({
      id: 'config',
      title: t('sec.configuration'),
      pref: 'configPanel',
      area: this.viewportEl,
      extras: [this.sidebar.configPill],
      onClose: () => this.setDisplay((d) => (d.configuration = false), 'configuration'),
      // folded, it lets go of the picked face (the arrows come back)
      onFold: (folded) => {
        if (folded && this.pickedFace) this.selectConfigFace(null);
      },
    });
    panel.body.append(this.sidebar.configEl);
    if (this.configEl) this.configEl.replaceWith(panel.el);
    else this.viewportEl.append(panel.el);
    this.configEl = panel.el;
    this.configFit = panel.fit;
    this.updateConfigPanel();
  }

  configuration(): CoreConfiguration | null {
    return this.configResult;
  }

  configFace(): ConfigPick | null {
    return this.pickedFace;
  }

  fitConfigPanel(): void {
    this.configFit?.();
  }

  selectConfigFace(face: ConfigPick | null, turn = false): void {
    if (face && !this.pickFits(face)) return;
    if (face) this.showAnnotations();
    this.pickedFace = face;
    if (face && turn) this.viewConfigFace(face);
    this.syncConfigViews();
    this.syncAnnotations();
    this.sidebar.refresh('configuration');
  }

  /**
   * Turn the view to a face of the box, square on, as the standard view of that side shows it;
   * to a cone of the bicone, along the normal of its base from that cone's side, with the base's reference up.
   */
  private viewConfigFace(pick: ConfigPick): void {
    const r = this.configResult;
    if (!r || !this.viewer) return;
    if (isBicone(r)) {
      const n = r.plane.normal;
      this.viewer.viewFrom(pick === 'lower' ? [-n[0], -n[1], -n[2]] : n, r.reference, undefined, undefined, true);
      return;
    }
    const [x, y, z] = r.axes;
    const { toward, up } = viewAxes(pick as ConfigFace, { x, y, z });
    this.viewer.viewFrom(toward, up, undefined, undefined, true);
  }

  completingLoop(): boolean {
    return this.completing !== null;
  }

  /**
   * Carry an open curve on round the model's edge until it closes ("Complete loop"): the outline
   * points snapped to the ridges and traced along them, one undo step; or a message why not,
   * with the curve left as it was.
   */
  completeLoop(id: string): void {
    const c = this.store.curve(id);
    const snap = this.surfaceSnap;
    const loaded = this.loaded;
    if (!c || c.closed || c.anchors.length < 3 || !snap || !loaded || this.completing) return;
    this.completing = id;
    this.sidebar.refresh('curves');
    const unchanged = () => this.surfaceSnap === snap && this.store.curve(id) === c;
    void (async () => {
      try {
        const ridge = await snap.prepare('ridge');
        if (!ridge && !(await snap.prepare('off'))) return;
        const adjacency = snap.adjacency();
        if (!adjacency || !unchanged()) return;
        const mode: SnapMode = ridge ? 'ridge' : 'off';
        const o = loaded.offset;
        const res = await runSliced(
          completeLoopSteps({
            positions: loaded.geometry.getAttribute('position').array as Float32Array,
            adjacency,
            strength: snap.strength(mode),
            cost: snap.cost(mode),
            points: c.points.map((p): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]]),
            first: snap.nearestVertex(c.anchors[0]),
            last: snap.nearestVertex(c.anchors[c.anchors.length - 1]),
            stepDeg: COMPLETE_STEP_DEG,
            anchorStepDeg: COMPLETE_ANCHOR_STEP_DEG,
          }),
        );
        if (!unchanged()) return;
        if (!res.ok) {
          this.feedback.toast(t(COMPLETE_FAILURES[res.reason]), 'warn', 4000);
          return;
        }
        // each traced stretch pulled taut, as the drawing tool does
        const added = await runSliced(
          (function* () {
            const out: Vec3[][] = [];
            for (const chain of res.chains) {
              out.push(snap.refine(chain, mode));
              yield;
            }
            return out;
          })(),
        );
        if (!unchanged()) return;
        const anchors = [...c.anchors, ...res.anchors.map((v) => snap.point(v))];
        const { points, anchorIndex } = assembleCurve([...curveSegments(c), ...added], true);
        const completion = res.anchors.length ? { method: 'outline' as const, firstAutoAnchor: c.anchors.length, stepDeg: COMPLETE_STEP_DEG, anchorStepDeg: COMPLETE_ANCHOR_STEP_DEG } : null;
        completeCurveLoop(this.store, id, { anchors, points, anchorIndex, closed: true }, completion);
      } finally {
        this.completing = null;
        this.sidebar.refresh('curves');
      }
    })();
  }

  customValues(f: FieldDef): string[] {
    // this specimen's first, then the other project files of the folder already read (none is read for this)
    const states = [this.store.state, ...(this.projectIndex?.all() ?? []).map((p) => p.state)];
    const values = REGION_FIELDS.includes(f) ? states.flatMap((s) => s.regions.map((r) => r.type)) : states.flatMap((s) => s.curves.map((c) => c.attributes[f.key]));
    return [...new Set(values.filter((v): v is string => isCustomValue(f, v)))];
  }

  configSketch(): ConfigSketch {
    if (!this.sketch) {
      this.sketch = new ConfigSketch();
      this.sketch.onPick = (face) => this.selectConfigFace(face, true);
      this.sketch.onPickScar = (id) => this.selection.set(id);
      this.sketch.set(this.configResult, this.store.state.scars, this.pickedFace, this.selectedScar(), this.biconeCurvePoints());
    }
    return this.sketch;
  }

  private syncAnnotations(): void {
    const handles = this.tools?.activeId === 'select' && this.mode === 'annotate';
    // the measure mode is about measurements: annotations are drawn faded there
    const dim = this.mode === 'measure' || this.mode === 'retouch';
    if (this.arrows) this.arrows.dimmed = dim;
    if (this.curves) this.curves.dimmed = dim;
    if (this.landmarkLayer) this.landmarkLayer.dimmed = dim;
    const axis = this.isFlake() ? this.store.state.flake.axis : null;
    if (this.arrows) this.arrows.axis = axis ? { id: axis.id, label: t('tool.axis'), vector: axis } : null;
    this.arrows?.setHighlight(this.emphasis());
    // the user's own colour setting comes back when the sequence tool is left
    const sequencing = this.sequencing();
    if (this.arrows) this.arrows.faded = sequencing ? this.unsequenced() : this.offFace();
    // what is hidden for the session is left out
    const shown = this.shownState();
    this.arrows?.sync(shown, this.selection.id, { ...this.display.arrows, colorMode: sequencing ? 'sequence' : this.arrowColorMode() }, handles);
    this.showBorders();
    this.syncEdgeColors();
    if (this.curves) this.curves.drawnElsewhere = this.edgeColorKey ? this.edgeColorCurve : null;
    this.curves?.sync(shown, this.selection.id, this.display.arrows, handles);
    this.syncCurveEnds();
    this.syncWorkingEdges();
    this.measures?.sync(this.store.state, this.selection.id, this.mode === 'measure', (m) => `${m.label}  ${this.formatMeasurement(m)}`);
    this.landmarkLayer?.sync(
      this.labelledLandmarks(this.store.state).filter((l) => !this.isHidden(l.id)),
      this.selection.id,
      this.display.arrows.labels,
      this.display.arrows.showHidden,
    );
    const mesh = this.store.state.mesh;
    this.syncSections();
    this.planesLayer?.sync(
      this.store.state.planes,
      this.planes,
      this.selection.id,
      this.mode === 'measure' || (this.mode === 'present' && this.figure.overlays.planes),
      this.mode === 'present',
      mesh ? { min: mesh.bboxMin, max: mesh.bboxMax } : null,
      (id) => this.cuts.get(id)?.lines ?? null,
      this.specimenFrameX(),
    );
    this.planesLayer?.syncGroups(this.store.state.planes, this.planes, this.selection.id, this.mode === 'measure', (id, region) => this.regionFits.get(id)?.find((f) => f.regionId === region)?.outline ?? null, this.specimenFrameX());
    this.syncCompare();
    this.applyLayerVisibility();
    this.occlusionDirty = true;
    this.syncAxisGizmo();
    // what the figure shows may have changed
    this.schedulePreview();
  }

  /**
   * Which annotation layers the view shows: the present mode follows the figure's overlay
   * switches; the compare mode draws each observer's annotations instead of the open project's.
   */
  private applyLayerVisibility(): void {
    const f = this.figure.overlays;
    const shown = (inFigure: boolean) => (this.mode === 'present' ? inFigure : this.mode !== 'compare');
    if (this.arrows) this.arrows.group.visible = shown(f.arrows);
    if (this.curves) this.curves.group.visible = shown(f.curves);
    if (this.workingEdgeLayer) this.workingEdgeLayer.group.visible = this.mode !== 'present' && this.mode !== 'compare';
    if (this.landmarkLayer) this.landmarkLayer.group.visible = shown(f.landmarks);
    if (this.regionRoot) this.regionRoot.visible = shown(f.regions) && !this.bare;
    this.syncGmLayer();
    this.viewer?.requestRender();
  }

  // ------------------------------------------------------------ every annotation out of the view

  private canHideAnnotations(): boolean {
    return this.mode === 'annotate' || this.mode === 'measure';
  }

  /** Shift+H and its button (not while something is being drawn or dragged). */
  private toggleAnnotations(): void {
    if (this.bare) this.showAnnotations();
    else if (this.hasMesh() && this.canHideAnnotations() && !this.tools?.dragging) this.setBare(true);
  }

  /** Back into the view, before anything that draws, chooses or changes an annotation. */
  private showAnnotations(): void {
    if (this.bare) this.setBare(false);
  }

  private setBare(on: boolean): void {
    this.bare = on;
    // (each layer stays as it is, and is kept up to date: shown again, they are as they were)
    if (this.viewer) this.viewer.overlay.visible = !on;
    this.applyLayerVisibility();
    if (on) this.hoverTip(null);
    this.refreshHint();
    this.paintHideButton();
    this.updateCursor();
  }

  private paintHideButton(): void {
    const b = this.hideBtn;
    if (!b) return;
    b.classList.toggle('is-on', this.bare);
    b.setAttribute('aria-label', `${t(this.bare ? 'view.unhide' : 'view.hide')} (Shift+H)`);
    b.replaceChildren(icon20(this.bare ? ICONS20.eyeOff : ICONS20.eye), h('span', { class: 'tool-key', 'aria-hidden': 'true' }, '⇧H'));
  }

  setTool(wanted: string): void {
    // the retouch mode has its one tool
    const id = this.mode === 'retouch' ? 'station' : wanted === 'station' ? 'select' : wanted;
    if (id !== 'select') this.showAnnotations();
    // another tool ends the "Align vectors" mode, as Esc does
    if (this.align && id !== 'align') this.endAlign();
    const changed = id !== this.tools?.activeId;
    if (id !== 'curve' && this.nextCurveType) {
      this.nextCurveType = null;
      this.updateStatus();
    }
    if (changed) {
      this.sidebar.focusTool(id);
      this.relationChip?.close();
      this.harrisAutoOff = false;
      this.leavePending();
    }
    this.tools?.setActive(id);
    this.syncAnnotations();
    this.updateCursor();
    if (changed) {
      // the sequence tool colours by sequence; the relation and sequence tools show the matrix
      this.paintRegions();
      this.updateHarris();
      this.sidebar.refresh('relations');
    }
  }

  /** Switch the work mode. The selection and the undo history are kept. */
  /** `remember`: as the mode to start in (a core sent out of the retouch mode leaves the preference standing). */
  setMode(mode: AppMode, remember = true): void {
    if (mode === this.mode) return;
    if (mode === 'retouch' && !this.isFlake()) return;
    this.showAnnotations();
    this.endAlign();
    // tools belong to their mode; an unfinished curve is kept (as on Esc)
    this.relationChip?.close();
    this.tools?.activeTool?.clearHover?.();
    this.leavePending();
    this.fillShown = false;
    this.planesLayer?.point(null);
    this.mode = mode;
    this.clearHints();
    this.setTool(mode === 'retouch' ? 'station' : 'select');
    if (remember) writePref('mode', mode);
    // the picked face belongs to the annotate mode's panel; the panel and the cube show only there
    this.pickedFace = null;
    this.updateConfigPanel();
    // a distance being typed is let go with the mode
    this.samplingTyped = { edge: null, bulb: null };
    this.fitTyped = null;
    this.updateProfile();
    this.queueCoverage();
    if (mode === 'present') this.viewFrame(false);
    if (mode === 'compare' && this.agreementStale) this.scheduleAgreement();
    this.viewportEl.dataset.mode = mode;
    this.appModeSeg?.set(mode);
    this.updateToolbar();
    this.syncAnnotations();
    this.paintRegions();
    this.updateHarris();
    if (mode === 'retouch') this.stationAuto = true;
    this.updateRetouch();
    this.syncGmLayer();
    this.sidebar.refresh('mode');
    this.sidebar.enter();
    this.schedulePreview();
  }

  /** On through the modes shown. */
  private cycleMode(): void {
    const shown = APP_MODES.filter((m) => m !== 'retouch' || this.isFlake());
    this.setMode(shown[(shown.indexOf(this.mode) + 1) % shown.length]);
  }

  /** The curve tool re-evaluates what is under the cursor (snap mode or curvature scale changed). */
  private refreshCurveTool(): void {
    const tool = this.tools?.activeTool;
    if (tool instanceof DrawCurveTool) tool.refresh();
  }

  // ------------------------------------------------------------ AppApi

  setDisplay(change: (d: DisplaySettings) => void, aspect: DisplayAspect): void {
    // a retouch panel turned on by hand opens even without retouch regions. Its row shows the panel, not the setting, so
    // the setting may be on already: which panel this change turns on is found by trying it with both off.
    if (aspect === 'retouch') {
      const probe = { ...this.display, retouchSection: false, retouchPlan: false };
      change(probe);
      if (probe.retouchSection) this.retouchPanelAsked.section = true;
      if (probe.retouchPlan) this.retouchPanelAsked.plan = true;
    }
    change(this.display);
    writePref('display', this.display);
    switch (aspect) {
      case 'light':
        this.lights?.set(this.display.light);
        this.viewer?.requestRender();
        break;
      case 'shading':
        this.applyShading();
        this.sidebar.refresh('display');
        break;
      case 'height':
        void this.updateHeightShading();
        this.sidebar.refresh('display');
        break;
      case 'symmetry':
        this.symLimit = null;
        this.updateSymmetryShading();
        this.sidebar.refresh('display');
        break;
      case 'curvature':
        // the scale slider can ask for up to 100 passes; wait until it settles
        this.computeSoon('curvature', 120, () => {
          if (this.display.shading === 'curvature') void this.updateCurvatureColors();
          // curves snap at the shading scale
          this.refreshCurveTool();
        });
        break;
      case 'arrows':
        this.syncAnnotations();
        this.paintRegions();
        this.sidebar.refresh('display');
        this.sidebar.refresh('arrows');
        this.sidebar.refresh('curves');
        break;
      case 'harris':
        this.updateHarris();
        this.sidebar.refresh('display');
        break;
      case 'configuration':
        this.updateConfigPanel();
        this.sidebar.refresh('display');
        break;
      case 'profile':
        this.updateProfile();
        this.sidebar.refresh('display');
        break;
      case 'gm':
        this.syncGmLayer();
        this.sidebar.refresh('display');
        break;
      case 'coverage':
        this.queueCoverage();
        this.sidebar.refresh('display');
        break;
      case 'retouch':
        this.updateRetouch();
        this.sidebar.refresh('display');
        break;
      case 'snap':
        this.snapSeg?.set(this.display.curveSnap);
        this.refreshCurveTool();
        break;
      case 'regions':
        this.paintRegions();
        this.sidebar.refresh('display');
        break;
      case 'axes':
        this.syncAxisGizmo();
        this.sidebar.refresh('display');
        break;
      default:
        break;
    }
  }

  private cycleSnap(): void {
    const i = SNAP_MODES.indexOf(this.display.curveSnap);
    const next = SNAP_MODES[(i + 1) % SNAP_MODES.length];
    this.setDisplay((d) => (d.curveSnap = next), 'snap');
  }

  hasMesh(): boolean {
    return !!this.store.state.mesh;
  }

  hasScanColors(): boolean {
    return !!this.loaded?.scanColors;
  }

  shadingWhyNot(mode: ShadingMode): string | null {
    switch (mode) {
      case 'scan':
        return this.hasScanColors() ? null : t('shading.why.scan');
      case 'height':
        return this.heightReferences().length ? null : t(this.isFlake() ? 'shading.why.heightFlake' : 'shading.why.height');
      case 'symmetry':
        return this.symmetryReferences().length ? null : t('shading.why.symmetry');
      default:
        return null;
    }
  }

  curvatureBusy(): boolean {
    return this.curvBusy;
  }

  focusArrow(id: string): void {
    const a = this.store.scar(id)?.vector;
    const v = this.viewer;
    if (!a || !v) return;
    this.selection.set(id);
    const mid: Vec3 = [(a.start[0] + a.end[0]) / 2, (a.start[1] + a.end[1]) / 2, (a.start[2] + a.end[2]) / 2];
    const n = [a.startNormal[0] + a.endNormal[0], a.startNormal[1] + a.endNormal[1], a.startNormal[2] + a.endNormal[2]];
    const ln = Math.hypot(n[0], n[1], n[2]);
    const toward: Vec3 = ln > 1e-6 ? [n[0] / ln, n[1] / ln, n[2] / ln] : v.towardViewer();
    const len = Math.hypot(a.end[0] - a.start[0], a.end[1] - a.start[1], a.end[2] - a.start[2]);
    v.viewFrom(toward, v.cameraUp(), mid, Math.max(len * 3.2, v.diagonal * 0.4), true);
  }

  focusCurve(id: string): void {
    const c = this.store.curve(id);
    const v = this.viewer;
    if (!c || !v || c.points.length < 2) return;
    this.selection.set(id);
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    for (const p of c.points)
      for (let k = 0; k < 3; k++) {
        if (p[k] < min[k]) min[k] = p[k];
        if (p[k] > max[k]) max[k] = p[k];
      }
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const size = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    // a loop is seen best square-on; an open curve from the side its surface faces
    let dir: Vec3 = [0, 0, 0];
    if (c.closed) dir = loopNormal(c.points);
    const snap = this.surfaceSnap;
    if (snap && Math.hypot(...dir) < 1e-9) {
      const step = Math.max(1, Math.floor(c.points.length / 40));
      for (let i = 0; i < c.points.length; i += step) {
        const n = snap.normal(snap.nearestVertex(c.points[i]));
        dir = [dir[0] + n[0], dir[1] + n[1], dir[2] + n[2]];
      }
      if (Math.hypot(...dir) < 0.3 * Math.ceil(c.points.length / step)) dir = [0, 0, 0];
    }
    const cur = v.towardViewer();
    const len = Math.hypot(...dir);
    let toward: Vec3 = len > 1e-9 ? [dir[0] / len, dir[1] / len, dir[2] / len] : cur;
    if (c.closed && toward[0] * cur[0] + toward[1] * cur[1] + toward[2] * cur[2] < 0) toward = [-toward[0], -toward[1], -toward[2]];
    v.viewFrom(toward, v.cameraUp(), center, Math.max(size * 2.2, v.diagonal * 0.35), true);
  }

  private stem(): string {
    const st = this.store.state;
    return fileStem(st.specimen.id || (st.mesh ? st.mesh.fileName.replace(/\.[^.]+$/, '') : ''), 'specimen');
  }

  /** "12.345 mm" or "37.2°". */
  formatMeasurement(m: Measurement): string {
    const v = measurementValue(m);
    if (m.type === 'angle') return `${fmtQuantity('angle', v)}°`;
    const u = measurementUnit(m, this.store.state.specimen.unit);
    return `${fmtQuantity('length', v, u)}${u ? ` ${u}` : ''}`;
  }

  autoMeasurements(): AutoMeasurements | null {
    return this.auto;
  }

  frameSize(): FrameSize | null {
    const f = this.store.state.specimen.frame, loaded = this.loaded;
    return f && loaded ? frameSize(loaded.geometry.getAttribute('position').array as Float32Array, f.matrix, loaded.offset) : null;
  }

  planeResults(): PlaneResult[] {
    return this.planes;
  }

  addPlane(choice: PlaneChoice): void {
    if (!this.hasMesh() || !this.viewer) return;
    const p = addPlane(this.store, choice, this.viewer.towardViewer());
    this.selection.set(p.id);
  }

  /** The region a triangle lies in whose plane a group shown has (the lower layer's first), in the measure mode; null: none. */
  private groupRegionAt(face: number): string | null {
    if (this.mode !== 'measure' || face < 0) return null;
    const fitted = new Set(this.planes.flatMap((p) => (p.regions && this.store.plane(p.id)?.visible ? p.regions.flatMap((r) => (r.valid ? [r.regionId] : [])) : [])));
    if (!fitted.size) return null;
    const at = (part: Partition | null | undefined, component: readonly number[]): string | undefined => {
      const c = part?.region[face] ?? -1;
      return c < 0 ? undefined : this.store.state.regions.find((r, i) => component[i] === c && fitted.has(r.id))?.id;
    };
    return at(this.partition, this.seedComponent) ?? at(this.upper?.partition, this.upperComponent) ?? null;
  }

  /** Look straight at the plane, along its normal, with its +Y up. */
  viewAlongPlane(id: string): void {
    const r = this.planes.find((p) => p.id === id);
    if (!r?.valid || !this.viewer) return;
    const m = r.matrix!;
    this.viewer.viewFrom(r.normal!, [m[4], m[5], m[6]], r.center!, undefined, true);
  }

  /** Centre of the model's bounding box: the origin of specimen coordinates. */
  private modelCentre(): Vec3 | null {
    const m = this.store.state.mesh;
    return m ? [(m.bboxMin[0] + m.bboxMax[0]) / 2, (m.bboxMin[1] + m.bboxMax[1]) / 2, (m.bboxMin[2] + m.bboxMax[2]) / 2] : null;
  }

  /** `merge`: one undo step with the last change (fine turning), and no camera transition (it follows the slider). */
  private setFrame(matrix: number[] | null, how: FrameOrigin, merge = false): void {
    if (!matrix) return;
    if (updateSpecimen(this.store, { frame: storedFrame(matrix, how) }, merge)) this.feedback.toast(t('config.cleared'), 'info', 4000);
    this.viewFrame(!merge);
  }

  setFrameFromView(): void {
    const v = this.viewer;
    const c = this.modelCentre();
    if (!v || !c) return;
    this.setFrame(frameFromView(v.towardViewer(), v.cameraUp(), c), frameFrom('view'));
  }

  setFrameFromPlane(id: string): void {
    const r = this.planes.find((p) => p.id === id);
    const v = this.viewer;
    const c = this.modelCentre();
    if (!r?.valid || !v || !c) return;
    // keep what is up on screen now, as far as the plane allows
    this.setFrame(frameFromView(r.normal!, v.cameraUp(), c) ?? frameFromView(r.normal!, [r.matrix![4], r.matrix![5], r.matrix![6]], c), frameFrom(`plane:${r.label}`));
  }

  setFrameVertical(scarId: string): void {
    const f = this.store.state.specimen.frame;
    const s = this.store.scar(scarId);
    if (!f || !s?.vector) return;
    const v = s.vector;
    const { matrix, ...how } = f;
    // (the user's own arrow: nothing left to check)
    this.setFrame(frameWithVertical(matrix, [v.end[0] - v.start[0], v.end[1] - v.start[1], v.end[2] - v.start[2]]), { ...how, source: `${f.source.replace(/; vertical:.*$/, '')}; vertical:${s.label}`, checked: true });
  }

  /** The model file's own axes as the specimen frame (an orientation made in other software). */
  setFrameFromModel(): void {
    const c = this.modelCentre();
    if (c) this.setFrame(modelFileFrame(c), frameFrom('model'));
  }

  /**
   * The frame by the surface normals (compute/normalFrame.ts; in slices, once per model). It waits for the model's measures,
   * which tell whether the mesh is closed. Null: it has no surface, or another model was opened meanwhile.
   */
  private async frameByNormals(): Promise<SpecimenFrame | null> {
    const loaded = this.loaded;
    const c = this.modelCentre();
    const measuring = this.measuring;
    if (!loaded || !c || !measuring) return null;
    if (this.normalFrame?.loaded !== loaded) {
      const g = loaded.geometry;
      this.normalFrame = { loaded, result: measuring.then((m) => runSliced(normalTensorFrameSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, m.topology.closed))) };
    }
    const f = await this.normalFrame.result;
    return f && this.loaded === loaded ? this.evidentFrame(frameMatrix({ x: f.x, y: f.y, z: f.z, origin: c }), 'normals', f.evidence) : null;
  }

  /** A frame by a computation, with what tells its faces and ends apart (kept for the cards). */
  private evidentFrame(matrix: number[], source: 'normals' | 'vertices', evidence: FrameEvidence): SpecimenFrame {
    this.evidences.for(this.loaded).add(frameAxes(matrix), evidence);
    return storedFrame(matrix, frameFrom(source, { centroid: evidence.centroid, parameters: { ...NORMAL_FRAME } }));
  }

  frameEvidence(): { evidence: FrameEvidence | null; pending: boolean } | null {
    const f = this.store.state.specimen.frame;
    if (!f || !this.loaded || !facedByConvexity(f.source)) return null;
    const r = this.evidences.for(this.loaded).of(frameAxes(f.matrix));
    return r.evidence || r.pending ? r : null;
  }

  confirmFrame(): void {
    checkFrame(this.store);
  }

  /** Enter where the frame's controls are at hand: the present mode, and annotating with the frame's grid. True when there was something to confirm. */
  private frameByEnter(): boolean {
    return this.hasMesh() && (this.mode === 'present' || (this.mode === 'annotate' && this.byFrameGrid())) && checkFrame(this.store);
  }

  /** The frame of the plane fitted to all the vertices (in slices); null as above. */
  private async frameByVertices(): Promise<SpecimenFrame | null> {
    const loaded = this.loaded;
    const m = await this.measuring;
    const axes = this.loaded === loaded ? this.vertexAxes() : null;
    if (!loaded || !m || !axes) return null;
    const g = loaded.geometry;
    const f = await runSliced(vertexPlaneFrameSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, axes, m.topology.closed));
    return f && this.loaded === loaded ? this.evidentFrame(f.matrix, 'vertices', f.evidence) : null;
  }

  setFrameFromNormals(): void {
    void this.frameByNormals().then((f) => {
      if (!f) return;
      const { matrix, ...how } = f;
      this.setFrame(matrix, how);
    });
  }

  /** The frame this folder gives to cores and generic specimens opened without one. */
  defaultFrame(): DefaultFrame {
    return this.folderFrame ?? 'none';
  }

  /** Set it: kept in the folder's file (read-only folder: for the session, and with the projects to download); the specimens open or opened before stay as they are. */
  setDefaultFrame(source: DefaultFrame): void {
    const ws = this.workspace;
    if (!ws || source === this.defaultFrame()) return;
    this.folderFrame = source;
    if (ws.writable) void ws.write(DEFAULT_FRAME_FILE, JSON.stringify({ source }, null, 2)).catch((e) => this.feedback.toast(t('workspace.saveFailed', { msg: (e as Error).message }), 'error'));
    this.sidebar.refresh('workspace');
  }

  private async readFolderFrame(ws: Workspace): Promise<DefaultFrame | null> {
    try {
      return (await ws.exists(DEFAULT_FRAME_FILE)) ? parseDefaultFrame(JSON.parse(await (await ws.read(DEFAULT_FRAME_FILE)).text())) : null;
    } catch {
      return null;
    }
  }

  /** The folder's default frame for the model just opened, when it wants one (core/actions.ts `applyDefaultFrame`); the view stays as it is. `borrowed`: for the figure of a batch run, and nowhere kept. */
  private async giveDefaultFrame(borrowed = false): Promise<void> {
    const source = this.defaultFrame();
    if (source === 'none' || this.modelPath === null || !wantsDefaultFrame(this.store.state)) return;
    const loaded = this.loaded;
    const c = this.modelCentre();
    const frame = source === 'normals' ? await this.frameByNormals() : source === 'vertices' ? await this.frameByVertices() : c && storedFrame(modelFileFrame(c), frameFrom('model'));
    if (!frame || this.loaded !== loaded) return;
    const first = !this.unsaved;
    this.borrowing = borrowed;
    try {
      applyDefaultFrame(this.store, frame);
    } finally {
      this.borrowing = false;
    }
    if (first) this.givenAt = this.store.history.stateId;
  }

  turnFrame(deg: number, base?: number[], axis: FrameAxis = 'z'): void {
    const f = this.store.state.specimen.frame;
    if (!f) return;
    // fine turning (from a fixed start) is one undo step; a turn that leaves the source untrue says so
    const { matrix, ...how } = f;
    this.setFrame(rotateFrameAbout(base ?? matrix, axis, deg), { ...how, source: turnedSource(f.source, axis) }, !!base);
  }

  /** The other face toward the viewer (turned 180° about Y). */
  flipFrame(): void {
    const f = this.store.state.specimen.frame;
    if (!f) return;
    const { matrix, ...how } = f;
    this.setFrame(flipFrame(matrix), { ...how, source: turnedSource(f.source, 'y') });
  }

  clearFrame(): void {
    if (this.store.state.specimen.frame && updateSpecimen(this.store, { frame: null }, false)) this.feedback.toast(t('config.cleared'), 'info', 4000);
  }

  /** Put the camera on the specimen frame: looking at the main face, +Y up (`animate`: in a short transition). */
  viewFrame(animate = true): void {
    const f = this.store.state.specimen.frame;
    if (!f || !this.viewer) return;
    const a = frameAxes(f.matrix);
    this.viewer.viewFrom(a.z, a.y, undefined, undefined, animate);
  }

  setFigure(change: (f: FigureSettings) => void): void {
    change(this.figure);
    writePref('figure', this.figure);
    this.sidebar.refresh('figure');
    // the present mode shows what the figure will show
    this.syncAnnotations();
  }

  private figureContext(): FigureContext | null {
    const v = this.viewer;
    const loaded = this.loaded;
    if (!v || !loaded || !v.mesh || !this.lights) return null;
    return {
      renderer: v.renderer,
      scene: v.scene,
      overlay: v.over,
      mesh: v.mesh,
      lights: this.lights,
      regions: this.regionRoot ?? undefined,
      positions: loaded.geometry.getAttribute('position').array as Float32Array,
      offset: loaded.offset,
      diagonal: loaded.diagonal,
    };
  }

  /** The specimen frame, or the current view when none is set. */
  private figureFrame(): number[] | null {
    const f = this.store.state.specimen.frame;
    if (f) return f.matrix;
    const v = this.viewer;
    const c = this.modelCentre();
    return v && c ? frameFromView(v.towardViewer(), v.cameraUp(), c) : null;
  }

  figureLayout(): FigureLayout | null {
    const ctx = this.figureContext();
    const frame = this.figureFrame();
    const sections = this.sectionDrawings(this.store.state.sections.filter((x) => x.inFigure));
    if (!ctx || !frame || (!this.figure.views.length && !sections.length)) return null;
    // (the legend of all that is given: the figure itself leaves out what no view sees)
    const legend = this.figure.overlays.legend ? legendItems(this.figure.overlays, { regions: [], ...this.figureOverlays() }) : [];
    return figureLayout(ctx, frame, this.store.state.specimen.unit, this.figure, sections, legend);
  }

  /**
   * What a figure draws over the views, without what is hidden for the session, each object with what it stands for in the legend, in the
   * words of the interface: arrows by completeness, certainty or sequence (one colour or the direction: nothing), curves by type, planes by
   * label, landmarks fixed or semi; and the regions painted, by type (a retouch region by its layer).
   */
  private figureOverlays(only?: Section): FigureOverlays {
    const st = this.store.state;
    const mode = this.arrowColorMode();
    const seq = mode === 'sequence' ? sequenceColors(st.sequences) : null;
    const arrowLegend = (s: Scar): LegendEntry | undefined => {
      if (mode === 'completeness' || mode === 'certainty') {
        const f = SCAR_FIELDS.find((x) => x.key === mode)!;
        const i = f.options?.findIndex((o) => o.value === s.attributes[mode]) ?? -1;
        const o = i >= 0 ? f.options![i] : null;
        return { key: `${mode}:${o?.value ?? ''}`, label: o ? tl(o.label) : MISSING, colors: [arrowColor(s, mode, seq)], rank: i >= 0 ? i : 99 };
      }
      if (mode !== 'sequence') return undefined;
      const q = st.sequences.findIndex((x) => x.scarIds.includes(s.id));
      return q >= 0 ? { key: `sequence:${st.sequences[q].id}`, label: st.sequences[q].label, colors: [sequenceSwatch(q)], rank: q } : { key: 'sequence:none', label: t('legend.noSequence'), colors: [UNASSIGNED_COLOR], rank: 1e6 };
    };
    const option = (f: FieldDef, v: unknown) => {
      const i = f.options?.findIndex((o) => o.value === v) ?? -1;
      return { i, label: i >= 0 ? tl(f.options![i].label) : null };
    };
    const regionSeq = this.arrowColorMode() === 'sequence' || this.sequencing() ? sequenceColors(st.sequences) : null;
    const regions = this.figure.overlays.regions
      ? this.paintedRegions.flatMap((id): LegendEntry[] => {
          const r = st.regions.find((x) => x.id === id);
          if (!r) return [];
          const res = this.regions?.results.find((x) => x.id === id);
          const layer = r.type === 'retouch' && st.specimen.type !== 'generic' ? (r.retouchLayer ?? 1) : null;
          const o = option(REGION_FIELDS[0], r.type);
          const text = o.label ?? r.type;
          return [{ key: layer !== null ? `retouch:${layer}` : r.type, label: layer !== null ? `${text} · ${t('edge.layer', { n: layer })}` : text, colors: [regionColorOf(res ?? r, st.scars, regionSeq)], rank: (o.i >= 0 ? o.i : 100) * 10 + (layer ?? 0) }];
        })
      : [];
    return {
      arrows: st.scars.flatMap((s) => (s.vector && !this.isHidden(s.id) ? [{ ...s.vector, color: arrowColor(s, mode, seq), legend: arrowLegend(s) }] : [])),
      curves: st.curves
        .filter((c) => !this.isHidden(c.id))
        .map((c) => {
          const type = String(c.attributes.type ?? '');
          const o = option(CURVE_FIELDS[0], type);
          return { points: c.points, closed: c.closed, color: curveColor(c), legend: { key: type, label: o.label ?? (type || t('legend.curve')), colors: [curveColor(c)], rank: o.i >= 0 ? o.i : 100 } };
        }),
      planes: st.planes
        .filter((p) => p.visible)
        .flatMap((p, k) => {
          const lines = this.cuts.get(p.id)?.lines;
          return lines ? [{ lines, color: planeColor(p.label), legend: { key: p.id, label: p.label, colors: [planeColor(p.label)], rank: k } }] : [];
        }),
      landmarks: [
        ...shownLandmarks(st).filter((l) => !this.isHidden(l.id)).map((l) => ({ point: l.point, color: LANDMARK_COLORS.fixed, legend: { key: 'fixed', label: t('legend.fixed'), colors: [LANDMARK_COLORS.fixed], rank: 0 } })),
      ],
      sections: only ? this.sectionDrawings([only]) : this.sectionDrawings(st.sections.filter((x) => x.inFigure)),
      regions,
    };
  }

  /**
   * Render the figure with the current settings and annotations; `only`: just this section's drawing; `pixelScale`: drawn
   * smaller, and `light`: from a lighter model (both for the preview alone).
   */
  private makeFigure(only?: Section, pixelScale = 1, light: SimplifiedMesh | null = null): Figure | null {
    const ctx = this.figureContext();
    const frame = this.figureFrame();
    if (!ctx || !frame) return null;
    // what is coming into view is drawn as it will be
    this.viewer?.finishTweens();
    const st = this.store.state;
    const settings = only ? { ...this.figure, views: [] } : this.figure;
    this.applyClipping(false);
    this.regionLayer?.useFigureStyle(true);
    this.upperLayer?.useFigureStyle(true);
    const useLight = (on: boolean) => {
      if (!light) return;
      this.meshView?.useLight(on);
      this.regionLayer?.useLight(on ? light : null);
      this.upperLayer?.useLight(on ? light : null);
    };
    try {
      useLight(true);
      return renderFigure(ctx, frame, st.specimen.unit, settings, this.figureOverlays(only), pixelScale);
    } finally {
      useLight(false);
      this.regionLayer?.useFigureStyle(false);
      this.upperLayer?.useFigureStyle(false);
      this.applyClipping();
    }
  }

  private sectionDrawings(list: Section[]): SectionDrawing[] {
    return list.flatMap((sec) => {
      const lines = this.cuts.get(sec.id)?.lines;
      // drawn as seen from the side the section was drawn from: the viewer's side up
      const loops = lines ? sectionLoops2D(sec, lines).map((l) => l.map(([u, v]) => [u, -v] as [number, number])) : [];
      // (and where it cuts the model, to mark on the views)
      return loops.length && lines ? [{ label: sec.label, loops, fill: sec.fill, trace: { normal: sec.normal, lines } }] : [];
    });
  }

  /** Cut the model open in the present mode where sections ask for it (never while rendering figures). */
  private applyClipping(on = true): void {
    const mv = this.meshView;
    if (!mv) return;
    const planes = on && this.mode === 'present' ? SectionLayer.clipPlanes(this.drawnSections()).map((c) => c.plane) : [];
    mv.material.clippingPlanes = planes;
    this.viewer?.requestRender();
  }

  /** A region's piece of surface: the partition it is in and its piece there (lower layer, else upper), or null when it has none. */
  private regionPiece(id: string): { pieceOf: Uint32Array; piece: number } | null {
    const i = this.store.state.regions.findIndex((r) => r.id === id);
    if (i < 0) return null;
    const lower = this.seedComponent[i] ?? -1, upper = this.upperComponent[i] ?? -1;
    if (lower >= 0 && this.partition) return { pieceOf: this.partition.region, piece: lower };
    if (upper >= 0 && this.upper) return { pieceOf: this.upper.partition.region, piece: upper };
    return null;
  }

  /** Whether a region has triangles to export (its seed on the mesh). */
  regionHasFaces(id: string): boolean {
    return !!this.regionPiece(id) && (this.regions?.results.find((r) => r.id === id)?.area ?? null) !== null;
  }

  private async regionFaces(id: string): Promise<Uint32Array | null> {
    const at = this.regionPiece(id);
    return at ? runSliced(facesOfPieceSteps(at.pieceOf, at.piece)) : null;
  }

  /** A region as a PLY mesh of its own, downloaded (`<specimen>_<region>_<type>.ply`), in slices. */
  exportRegionPly(id: string): void {
    const r = this.store.region(id), loaded = this.loaded, mesh = this.store.state.mesh;
    if (!r || !loaded || !mesh) return;
    void (async () => {
      try {
        const faces = await this.regionFaces(id);
        if (!faces?.length || this.loaded !== loaded) return;
        const st = this.store.state;
        const g = loaded.geometry;
        const comments = regionPlyComments({ app: 'LithicAnalyst', version: __APP_VERSION__, specimen: st.specimen.id, region: r.label, type: r.type, unit: st.specimen.unit, file: mesh.fileName, sha256: mesh.sha256 });
        const bytes = await runSliced(regionPlySteps({ positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset, faces, comments }));
        const name = `${this.stem()}_${fileStem(r.label, 'region')}_${fileStem(r.type, 'region')}.ply`;
        const outcome = await saveFile(name, bytes, 'application/octet-stream');
        if (outcome === 'saved') this.feedback.toast(t('toast.saved', { name }));
        else if (outcome === 'declined') this.feedback.toast(t('toast.declined'));
        else if (outcome === 'busy') this.feedback.toast(t('toast.busy'), 'warn');
      } catch (e) {
        this.feedback.toast((e as Error).message, 'error');
      }
    })();
  }

  exportSection(id: string, format: 'png' | 'svg'): void {
    const sec = this.store.section(id);
    if (!sec || !this.hasMesh()) return;
    void (async () => {
      try {
        const fig = this.makeFigure(sec);
        if (!fig) return;
        const name = `${this.stem()}_section_${sec.label}.${format}`;
        if (format === 'png') {
          const outcome = await saveFile(name, await fig.png(), 'image/png');
          if (outcome === 'saved') this.feedback.toast(t('toast.saved', { name }));
        } else await this.save(name, await fig.svg(), 'image/svg+xml');
      } catch (e) {
        this.feedback.toast((e as Error).message, 'error');
      }
    })();
  }

  /** Where each section cuts the model (once per position). */
  private updateSections(): void {
    for (const { id, point, normal } of this.store.state.sections) {
      const key = JSON.stringify([point, normal]);
      if (this.loaded && this.cuts.get(id)?.key !== key) this.cuts.set(id, { key, lines: this.cutAt(point, normal) });
    }
    for (const id of [...this.cuts.keys()]) if (!this.store.plane(id) && !this.store.section(id)) this.cuts.delete(id);
  }

  /** Where a plane cuts the model, at once: only the triangles the BVH has near it are looked at (some milliseconds on millions). */
  private cutAt(point: Vec3, normal: Vec3): Polyline[] {
    const loaded = this.loaded;
    if (!loaded) return [];
    const g = loaded.geometry, o = loaded.offset;
    const lines = sectionByPlane(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, [point[0] - o[0], point[1] - o[1], point[2] - o[2]], normal, bvhPlaneCandidates(g));
    return lines.map((l) => ({ closed: l.closed, points: l.points.map((p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2]] as Vec3) }));
  }

  // ------------------------------------------------------------ a section's handles, direction and position

  /** The sections as they are drawn: the one being dragged where it has come to. */
  private drawnSections(): readonly Section[] {
    const drawn = this.sectionDrag?.drawn?.section;
    const { sections } = this.store.state;
    return drawn ? sections.map((s) => (s.id === drawn.id ? drawn : s)) : sections;
  }

  private drawnSection(id: string): Section | undefined {
    return this.drawnSections().find((s) => s.id === id);
  }

  private sectionLines(id: string): Polyline[] | null {
    const drawn = this.sectionDrag?.drawn;
    return drawn?.section.id === id ? drawn.lines : (this.cuts.get(id)?.lines ?? null);
  }

  /** The section with handles: the one selected, in the present mode with the select tool. */
  private handledSection(): Section | null {
    if (this.mode !== 'present' || this.tools?.activeId !== 'select' || !this.loaded) return null;
    return this.store.section(this.selection.id ?? '') ?? null;
  }

  /** Draw the sections, the model cut open by them and the selected one's handles. A drag ends when its section was changed or left meanwhile. */
  private syncSections(): void {
    const held = this.handledSection();
    if (this.sectionDrag && this.sectionDrag.section !== held) this.sectionDrag = null;
    this.sectionLayer?.sync(this.drawnSections(), (id) => this.sectionLines(id), this.selection.id, this.mode === 'present');
    this.applyClipping();
    // (dragged, they stay with the cursor)
    const drawn = this.sectionDrag?.drawn?.section;
    if (drawn) this.sectionHandles?.show(drawn, drawn.point);
    else this.sectionHandles?.show(held, held && handleCentre(held, this.sectionLines(held.id) ?? [], this.loaded!.diagonal));
  }

  private specimenAxes(): FrameAxes | null {
    const f = this.store.state.specimen.frame;
    return f ? frameAxes(f.matrix) : null;
  }

  /** The model's extent along the axes of a frame. */
  private modelExtents(axes: FrameAxes): AxisExtents {
    const { geometry, offset } = this.loaded!;
    return axisExtents(geometry.getAttribute('position').array as Float32Array, offset, axes);
  }

  private grabSection(): SectionGrip | null {
    const section = this.handledSection(), centre = this.modelCentre();
    if (!section || !centre) return null;
    this.sectionDrag = { section, to: null, drawn: null };
    const { diagonal } = this.loaded!;
    const point = handleCentre(section, this.sectionLines(section.id) ?? [], diagonal);
    // out of the model on either side, and no farther than that
    const off = dot(sub(point, centre), section.normal);
    return { from: { point, normal: section.normal, across: section.across, keep: section.keep }, range: [-diagonal - off, diagonal - off], axes: this.specimenAxes() };
  }

  /** The cursor has the section here: drawn on the next frame, however many moves come before it. */
  private dragSection(to: SectionCut): boolean {
    const d = this.sectionDrag;
    if (!d || d.section !== this.handledSection()) return false;
    d.to = to;
    return true;
  }

  private drawSectionDrag(): void {
    const d = this.sectionDrag;
    if (!d?.to) return;
    d.drawn = { section: { ...d.section, ...d.to }, lines: this.cutAt(d.to.point, d.to.normal) };
    d.to = null;
    this.syncSections();
    this.sidebar.refresh('sectionDrag');
  }

  private finishSectionDrag(commit: boolean): void {
    const d = this.sectionDrag;
    this.sectionDrag = null;
    const to = d?.to ?? d?.drawn?.section;
    if (!d || !to) return;
    if (commit && this.cutSection(d.section, to)) return;
    this.syncSections();
    this.sidebar.refresh('sectionDrag');
  }

  /** Have a section cut somewhere else, in one step; false, and no step, when that is where it cuts already. */
  private cutSection(section: Section, to: SectionCut): boolean {
    if (samePlane(to, section, this.loaded!.diagonal)) return false;
    updateSection(this.store, section.id, { point: to.point, normal: to.normal, across: to.across, keep: to.keep });
    return true;
  }

  sectionWhere(id: string): (SectionPlace & { cuts: boolean }) | null {
    const section = this.drawnSection(id), centre = this.modelCentre();
    if (!section || !centre || !this.loaded) return null;
    const axes = this.specimenAxes();
    return { ...sectionPlace(section, axes, axes && this.modelExtents(axes), centre), cuts: !!this.sectionLines(id)?.length };
  }

  orientSection(id: string, direction: SectionDirection): void {
    const section = this.store.section(id), axes = this.specimenAxes();
    if (!section || !axes) return;
    const to = orientPlane(section, direction, axes);
    this.cutSection(section, { ...to, keep: keepSide(section.keep, section.normal, to.normal) });
  }

  placeSection(id: string, value: number): void {
    const section = this.store.section(id), centre = this.modelCentre();
    if (!section || !centre || !this.loaded) return;
    const axes = this.specimenAxes();
    const direction = this.sectionWhere(id)?.direction;
    const { geometry, offset } = this.loaded;
    const point =
      axes && direction
        ? pointAtPct(section.point, direction, axes, this.modelExtents(axes), value)
        : pointAtDistance(section, centre, value, extentAlong(geometry.getAttribute('position').array as Float32Array, offset, section.normal));
    this.cutSection(section, { point, normal: section.normal, across: section.across, keep: section.keep });
  }

  addSectionsAt(direction: SectionDirection, pcts: readonly number[]): void {
    const axes = this.specimenAxes(), centre = this.modelCentre();
    if (!axes || !centre || !this.loaded) return;
    const extents = this.modelExtents(axes);
    const single = pcts.length === 1;
    const places = single ? pcts : freePlaces(this.store.state.sections, direction, pcts, axes, extents);
    const made = addSections(this.store, places.map((p) => standardPlane(direction, p, axes, extents, centre)));
    if (single) this.selection.set(made[0].id);
  }

  /** What planes are fitted and cut by, in slices. */
  private async slicedPlanes<T>(steps: Steps<T>): Promise<T> {
    if (this.planesDelay) await new Promise((r) => setTimeout(r, this.planesDelay));
    return runSliced(steps);
  }

  /** Compute (once per position) where the plane through `point` with `normal` cuts the model. */
  private cutModel(id: string, point: Vec3, normal: Vec3): void {
    const base = this.measureBase;
    const loaded = this.loaded;
    if (!base || !loaded) return;
    const key = JSON.stringify([point, normal]);
    if (this.cuts.get(id)?.key === key) return;
    this.cuts.set(id, { key, lines: null });
    const o = loaded.offset;
    const g = loaded.geometry;
    const local: Vec3 = [point[0] - o[0], point[1] - o[1], point[2] - o[2]];
    void this.slicedPlanes(intersectPlaneSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, local, normal, base.edges)).then((lines) => {
      const entry = this.cuts.get(id);
      if (!entry || entry.key !== key || this.loaded !== loaded) return;
      const shifted = lines.map((l) => ({ closed: l.closed, points: l.points.map((p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2]] as Vec3) }));
      this.cuts.set(id, { key, lines: shifted });
      this.syncAnnotations();
    });
  }

  /** Whether the figure's preview is wanted: the present mode, a model, and the figure's card open. */
  private previewWanted(): boolean {
    const card = this.sidebar.el.querySelector<HTMLDetailsElement>('#sec-figure');
    return this.mode === 'present' && this.hasMesh() && !this.batchInfo() && !!card?.open && !card.hidden;
  }

  /** Make the figure's preview again once nothing has changed for FIGURE_PREVIEW.DELAY_MS. */
  schedulePreview(): void {
    if (this.previewTimer > 0) clearTimeout(this.previewTimer);
    this.previewTimer = 0;
    if (!this.previewWanted()) return;
    this.previewTimer = window.setTimeout(() => this.makePreview(), FIGURE_PREVIEW.DELAY_MS);
  }

  /**
   * The lighter model the preview is drawn from: null for a model of PREVIEW_SIMPLIFY.ABOVE faces or fewer (drawn itself);
   * undefined while it is being made (in slices, once per model), after which the preview is asked for again.
   */
  private lightModel(): SimplifiedMesh | null | undefined {
    const loaded = this.loaded;
    const index = loaded?.geometry.index;
    if (!loaded || !index || index.count / 3 <= PREVIEW_SIMPLIFY.ABOVE) return null;
    if (this.previewLight?.loaded !== loaded) {
      const entry: NonNullable<App['previewLight']> = { loaded, mesh: null };
      this.previewLight = entry;
      void runSliced(simplifySteps(loaded.geometry.getAttribute('position').array as Float32Array, index.array as Uint32Array, PREVIEW_SIMPLIFY.FACES)).then((mesh) => {
        if (this.previewLight !== entry || this.loaded !== loaded) return;
        entry.mesh = mesh;
        this.meshView?.setLight(mesh.index);
        this.schedulePreview();
      });
    }
    return this.previewLight.mesh ?? undefined;
  }

  /** Whether the preview may be made now; if only not just now, it is asked for again. */
  private previewReady(): boolean {
    if (!this.previewWanted()) return false;
    // not while a button is held (the view dragged, a slider moved: once let go), nor while the view moves or fades
    if (this.pointerHeld) {
      this.previewTimer = -1;
      return false;
    }
    // (without a specimen frame the figure is drawn as the view is: not while the camera moves)
    if ((this.viewer?.moving && !this.store.state.specimen.frame) || this.viewer?.tweening) {
      this.schedulePreview();
      return false;
    }
    return true;
  }

  /**
   * Make the preview, once the graphics card has drawn the view's own frames: reading the figure back waits for all it was
   * given, which for a large model would hold up the page.
   */
  private makePreview(): void {
    this.previewTimer = 0;
    const loaded = this.loaded;
    const viewer = this.viewer;
    if (!viewer || !this.previewReady()) return;
    const light = this.lightModel();
    if (light === undefined) return;
    const token = ++this.previewToken;
    this.previewPending = true;
    void viewer.drawn().then(() => {
      if (token !== this.previewToken) return;
      this.previewPending = false;
      // (asked for again meanwhile: that one makes it)
      if (this.loaded === loaded && this.previewTimer === 0 && this.previewReady()) this.drawPreview(light, token);
    });
  }

  /**
   * The figure drawn small, as exporting it now would give it (at most FIGURE_PREVIEW.WIDTH × MAX_HEIGHT px); of a large
   * model from a lighter one (lightModel), which no exported figure is.
   */
  private drawPreview(light: SimplifiedMesh | null, token: number): void {
    const t0 = performance.now();
    let fig: Figure | null = null;
    try {
      const full = this.figureLayout();
      if (full) fig = this.makeFigure(undefined, Math.min(1, FIGURE_PREVIEW.WIDTH / full.width, FIGURE_PREVIEW.MAX_HEIGHT / full.height), light);
      this.previewDrawn = { faces: (light?.index ?? this.loaded!.geometry.index!.array).length / 3, ms: performance.now() - t0 };
    } catch {
      fig = null;
    } finally {
      this.viewer?.requestRender();
    }
    if (!fig) {
      this.setPreview(null);
      return;
    }
    void fig.png().then(
      (bytes) => {
        if (token === this.previewToken) this.setPreview(URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })));
      },
      () => token === this.previewToken && this.setPreview(null),
    );
  }

  private setPreview(url: string | null): void {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = url;
    if (url) this.previewMade++;
    this.sidebar.refresh('figurePreview');
  }

  figurePreview(): string | null {
    return this.previewUrl;
  }

  /** The axes in the view's lower left: the specimen frame's, else the model file's; shown with a model, when the display asks for them. */
  private syncAxisGizmo(): void {
    const f = this.store.state.specimen.frame;
    this.axisGizmo?.set(f?.matrix ?? null, t(f ? 'axes.specimen' : 'axes.model'), this.display.axes && this.hasMesh());
  }

  exportFigure(format: 'png' | 'svg'): void {
    // the whole folder: one figure per model, in a new figures folder
    if (this.figureFolder && this.workspace) {
      void this.batchFigures(format);
      return;
    }
    void (async () => {
      const loaded = this.loaded;
      // (pressed again while it waits: it is on its way)
      if (!loaded || this.figureWaits.has(format)) return;
      if (!this.store.state.specimen.frame) this.feedback.toast(t('figure.noFrame'), 'info', 3500);
      await this.figureSettled(format);
      // (another model meanwhile)
      if (this.loaded !== loaded) return;
      this.feedback.busy(t('figure.busy'), this.viewportEl);
      await nextFrame();
      try {
        const fig = this.makeFigure();
        if (!fig) return;
        const name = `${this.stem()}_figure.${format}`;
        if (format === 'png') {
          const outcome = await saveFile(name, await fig.png(), 'image/png');
          if (outcome === 'saved') this.feedback.toast(t('toast.saved', { name }));
        } else await this.save(name, await fig.svg(), 'image/svg+xml');
      } catch (e) {
        const msg = e instanceof FigureError && e.code === 'tooLarge' ? t('figure.tooLarge', { msg: e.message }) : (e as Error).message;
        this.feedback.toast(msg, 'error');
      } finally {
        this.feedback.busy(null);
        this.viewer?.requestRender();
      }
    })();
  }

  /** Wait until all that a single figure shows is computed (`settled`), as a folder's figures do; its button says so once that has taken a moment. */
  private async figureSettled(format: 'png' | 'svg'): Promise<void> {
    this.figureWaits.set(format, false);
    const timer = window.setTimeout(() => {
      this.figureWaits.set(format, true);
      this.sidebar.refresh('figure');
    }, BUSY_LOGO_AFTER_MS);
    try {
      await this.settled();
    } finally {
      clearTimeout(timer);
      const said = this.figureWaiting(format);
      this.figureWaits.delete(format);
      if (said) this.sidebar.refresh('figure');
    }
  }

  figureWaiting(format: 'png' | 'svg'): boolean {
    return !!this.figureWaits.get(format);
  }

  /** Principal axes of all vertices in original coordinates (the mesh keeps them re-centred). */
  private vertexAxes(): PrincipalAxes | null {
    const v = this.measureBase?.vertices;
    const o = this.loaded?.offset;
    if (!v || !o) return null;
    return { ...v, mean: [v.mean[0] + o[0], v.mean[1] + o[1], v.mean[2] + o[2]] };
  }

  /** Some of what a project file stores as results is still being computed, or waits to be: the values there are may not be those of the annotations as they are now. */
  private resultsDue(): boolean {
    return this.due.size > 0 || this.symmetry.valuesDue;
  }

  /** Wait until they are all out (not for one that failed), saying so over the view meanwhile. */
  private async resultsOut(): Promise<void> {
    const waiting = () => [...this.due.values()].some((d) => !d.failed) || (this.symmetry.valuesDue && this.symmetry.busy);
    if (!waiting()) return;
    this.feedback.busy(t('config.computing'), this.viewportEl);
    try {
      while (waiting()) await nextFrame();
    } finally {
      this.feedback.busy(null);
    }
  }

  /** The open model's project file as it stands: every place that writes one takes it from here, so that all of them say whether its results were out. */
  private projectFile(): ProjectFile {
    return serializeProject(this.store.state, __APP_VERSION__, this.meshResults());
  }

  /** The same, kept by the app itself (the folder, this session's memory, the autosave): written again when its results are out, if they are not. */
  private keptProjectFile(): ProjectFile {
    const file = this.projectFile();
    this.savedUnfinished = file.derived.unfinished === true;
    return file;
  }

  private meshResults(): MeshResults {
    return { unfinished: this.resultsDue(), measurements: this.auto, frameSize: this.frameSize(), vertices: this.vertexAxes(), regions: this.regions, startRegions: this.startRegions(), coreFaces: this.upper ? this.coreFaces : null, stationRegions: this.stationRegions(), symmetry: this.symmetryValues(), box: this.configBox, flake: this.flake, flakeAngles: this.flakeAngles(), regionFits: this.regionFits, edgeAngles: this.edgeAngleCurves(), edgeSinuosity: this.edgeSinuosityRings(), retouchAngles: this.retouchAngleCurves(), retouchIndices: this.retouchIndex?.indices ?? null, gm: this.gm, workingEdges: this.workingEdgeDetails().map((d) => d.row) };
  }

  regionInfo(): { results: RegionResult[]; totals: RegionTotals } | null {
    return this.regions;
  }

  /** The piece of a layer an arrow starts in (`startPiece`; found once: all of the arrow may have to be looked at). `barrier`: the vertices of the curves that divide the layer. */
  private startPieceIn(layer: Partition, barrier: ReadonlySet<number>, v: ArrowEnds): number {
    const snap = this.surfaceSnap, base = this.measureBase;
    if (!snap || !base) return -1;
    let at = this.startPieces.get(layer);
    if (!at) this.startPieces.set(layer, (at = new Map()));
    const key = `${v.start},${v.end}`;
    let piece = at.get(key);
    if (piece === undefined) {
      if (this.places.size > MAX_PLACES) this.places.clear();
      const placeOf = (p: Vec3) => {
        const where = p.join();
        let place = this.places.get(where);
        if (!place) this.places.set(where, (place = { face: this.faceAt(p), vertex: snap.nearestVertex(p) }));
        return place;
      };
      // (at a point whose nearest vertex lies on a curve the nearest face may be either side's: in no piece)
      at.set(key, (piece = startPiece(v, { meanEdge: base.meanEdge, size: this.specimenSizeS() }, (p) => {
        const { face, vertex } = placeOf(p);
        return barrier.has(vertex) ? -1 : (layer.region[face] ?? -1);
      })));
    }
    return piece;
  }

  /** The pieces the arrows start in, found one arrow after another: all of them at once could take longer than a click may. */
  private *startsSteps(scars: ReadonlyArray<Pick<Scar, 'vector'>>, layer: Partition, barrier: ReadonlySet<number>): Steps<void> {
    for (const { vector } of scars) {
      if (!vector) continue;
      this.startPieceIn(layer, barrier, vector);
      yield;
    }
  }

  /** The piece of the upper layer each scar is of, now that the layers are `lower` and `up`. */
  private findScarPieces(lower: Partition, up: UpperFaces): Map<string, number> {
    return scarPiecesOf(this.store.state, { lower, lowerComponent: this.seedComponent, upper: up }, (v) => this.startPieceIn(up.partition, up.boundary, v));
  }

  /** The region of the upper layer each scar is of; null before the layers are known. */
  private startRegions(): StartRegion[] | null {
    const up = this.upper, lower = this.partition;
    if (!up || !lower || !this.surfaceSnap) return null;
    return this.isCore() ? this.scarFaces : startRegionsOf(this.store.state, this.upperComponent, this.findScarPieces(lower, up));
  }

  /** The regions beside the stations of the curves measured; null before the layers are known. */
  private stationRegions(): StationRegions[] | null {
    const loaded = this.loaded, base = this.measureBase, lower = this.partition;
    if (!loaded || !base || !lower) return null;
    const far = stationSideDistance(base.meanEdge, this.specimenSizeS());
    const curves = this.store.state.curves.flatMap((c) => {
      const sections = this.edgeResults.get(c.id)?.sections;
      return sections ? [{ curveId: c.id, faces: facesBeside(sections, far, loaded.orientationSign < 0 ? -1 : 1) }] : [];
    });
    return stationRegionsOf(this.store.state, { lower, upper: this.upper?.partition ?? null, lowerComponent: this.seedComponent, upperComponent: this.upperComponent }, curves);
  }

  /** The triangle a point (original coordinates) lies on, or −1. */
  private faceAt(p: Vec3): number {
    const loaded = this.loaded;
    if (!loaded) return -1;
    const o = loaded.offset;
    return bvhFaceAt(loaded.geometry, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
  }

  private componentAt(p: Vec3): number {
    const f = this.faceAt(p);
    return this.partition && f >= 0 ? this.partition.region[f] : -1;
  }

  /** The piece of the lower layer an arrow starts in, −1: none. */
  private readonly lowerStartPiece = (v: ArrowEnds): number => (this.partition && this.lowerBarrier ? this.startPieceIn(this.partition, this.lowerBarrier, v) : -1);

  /** The scars whose arrows start in this piece of surface, and the one a new scar region there takes. */
  private scarsStartingIn(component: number): { ids: string[]; sole: string | null } {
    const st = this.store.state;
    return scarCandidates(st.scars, component, this.lowerStartPiece, new Set(st.regions.map((r) => r.scarId)));
  }

  // ------------------------------------------------------------ filling the pieces without a region

  /** What the pieces without a region would be filled with, once the regions are found; what it is told by is found once per partition, in slices. */
  private updateFill(): void {
    const part = this.partition, base = this.measureBase, loaded = this.loaded;
    if (!part || !base || !loaded) return;
    if (this.fillBase?.partition === part) return this.planFill();
    void runSliced(this.fillBaseSteps(part, base.edges, loaded.geometry.getAttribute('position').array as Float32Array)).then((borders) => {
      if (this.partition !== part || this.loaded !== loaded) return;
      this.fillBase = { partition: part, borders, seeds: null };
      this.planFill();
      this.sidebar.refresh('regions');
      this.updateStatus();
    });
  }

  /** Where the pieces meet; and the pieces the arrows start in, in both layers. */
  private *fillBaseSteps(part: Partition, edges: EdgeTable, positions: ArrayLike<number>): Steps<PieceBorders> {
    const borders = yield* pieceBordersSteps(part, edges, positions);
    const { scars } = this.store.state, up = this.upper;
    if (!this.isGeneric()) {
      if (this.lowerBarrier) yield* this.startsSteps(scars, part, this.lowerBarrier);
      if (up) yield* this.startsSteps(scars, up.partition, up.boundary);
    }
    return borders;
  }

  private planFill(): void {
    const at = this.fillBase, base = this.measureBase;
    if (!at || !base) return;
    const st = this.store.state;
    const specimen = st.specimen.type, partition = at.partition;
    const cut = this.upper?.cut;
    const skip = cut ? piecesLeftOut(st.regions, fillLayersOf({ lower: partition, lowerComponent: this.seedComponent }, cut), specimen) : new Set(this.seedComponent);
    const looked = this.pendingPiece()?.piece;
    this.fill = { of: partition, pieces: fillPlan({ specimen, partition, borders: at.borders, edges: base.edges, meanEdge: base.meanEdge, size: this.specimenSizeS(), skip, outlines: this.surfaceOutlines, scars: st.scars, linked: new Set(st.regions.map((r) => r.scarId)), pieceOf: this.lowerStartPiece }) };
    this.findFreeFaces(at.borders);
    // the current piece stays so while it is left to the user; else the one that takes its place
    const left = this.pendingPieces(), still = left.findIndex((p) => p.piece === looked);
    this.pending = still >= 0 ? { at: still, active: this.pending.active } : { at: this.pending.at < left.length ? this.pending.at : 0, active: false };
    if (this.fillShown || this.pending.active) this.paintRegions();
  }

  // ------------------------------------------------------------ the parts of a core that are no face yet

  /** Which they are now. `borders`: where the pieces of the lower layer meet. */
  private findFreeFaces(borders: PieceBorders): void {
    const up = this.upper, base = this.measureBase;
    if (!up || !base || !this.isCore()) return void (this.free = null);
    const had = this.free?.of === up.partition ? this.free : null;
    const between = had?.borders ?? upperBordersOf(up, borders);
    this.free = { of: up.partition, borders: between, seeds: had?.seeds ?? null, list: freeFacesOf(this.store.state, up, between, this.scarPieces, { meanEdge: base.meanEdge, size: this.specimenSizeS() }) };
    // (the one pointed at has changed, or is one no longer)
    if (this.facePreview !== null && !(had && had.list.some((f) => f.piece === this.facePreview) && this.free.list.some((f) => f.piece === this.facePreview))) this.previewFace(null);
  }

  freeFaces(): readonly FreeFace[] {
    return this.free?.list ?? [];
  }

  /** Where a face goes in each piece of the upper layer (re-centred coordinates; found for all of them at once, in slices); null when the layer changed meanwhile. */
  private async faceSeeds(): Promise<Map<number, Vec3> | null> {
    const at = this.free, base = this.measureBase, loaded = this.loaded, snap = this.surfaceSnap;
    if (!at || !base || !loaded || !snap || at.of !== this.upper?.partition || !(await snap.prepare('off'))) return null;
    const g = loaded.geometry, adjacency = snap.adjacency();
    if (!adjacency) return null;
    const seeds = await (at.seeds ??= runSliced(pieceSeedsSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, base.edges, adjacency, at.of, at.borders, Array.from({ length: at.of.count }, (_, c) => c))));
    return this.upper?.partition === at.of ? seeds : null;
  }

  previewFace(piece: number | null): void {
    const at = piece !== null && this.free?.of === this.upper?.partition ? piece : null;
    if (at === this.facePreview) return;
    this.facePreview = at;
    this.paintFaces();
    this.viewer?.requestRender();
    // (the click then has it at hand)
    if (at !== null) void this.faceSeeds();
  }

  async addFace(piece: number): Promise<void> {
    const seed = (await this.faceSeeds())?.get(piece), o = this.loaded?.offset;
    // (only what still stands: a region may have come there meanwhile)
    if (!seed || !o || !this.freeFaces().some((f) => f.piece === piece)) return;
    this.previewFace(null);
    this.selection.set(addRegion(this.store, [seed[0] + o[0], seed[1] + o[1], seed[2] + o[2]], 'flaking_surface', null).id);
  }

  faceContent(id: string): FaceContent | null {
    return this.coreFaces.find((f) => f.regionId === id) ?? null;
  }

  /** What was found of a core's faces goes with its model or its annotations. */
  private forgetFaces(): void {
    this.scarPieces = new Map();
    this.scarFaces = [];
    this.coreFaces = [];
    this.free = null;
    this.facePreview = null;
  }

  /** The pieces left to the user, the largest first. */
  private pendingPieces(): FillPiece[] {
    return (this.fill?.pieces ?? []).filter((p) => p.verdict === 'pending');
  }

  private pendingPiece(): FillPiece | undefined {
    return this.pendingPieces()[this.pending.at];
  }

  fillInfo(): ReturnType<AppApi['fillInfo']> {
    if (!this.fill) return null;
    const of = (v: FillPiece['verdict']) => this.fill!.pieces.filter((p) => p.verdict === v).length;
    const p = this.pendingPiece();
    return { fill: of('fill'), pending: of('pending'), strips: of('strip'), current: p ? { at: this.pending.at + 1, piece: p.piece, reason: p.reason!, arrows: p.arrows.map((id) => this.store.scar(id)?.label ?? ''), active: this.pending.active } : null };
  }

  /** Where a region goes in each of these pieces (original coordinates; found for all pieces at once, in slices); null when the pieces changed meanwhile. */
  private async fillSeeds(pieces: readonly number[]): Promise<Vec3[] | null> {
    const at = this.fillBase, base = this.measureBase, loaded = this.loaded, snap = this.surfaceSnap;
    if (!at || !base || !loaded || !snap || at.partition !== this.partition || !(await snap.prepare('off'))) return null;
    const g = loaded.geometry, adjacency = snap.adjacency();
    if (!adjacency) return null;
    const seeds = await (at.seeds ??= runSliced(pieceSeedsSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, base.edges, adjacency, at.partition, at.borders, Array.from({ length: at.partition.count }, (_, c) => c))));
    const o = loaded.offset;
    return this.partition === at.partition ? pieces.map((c) => seeds.get(c)!).map((p): Vec3 => [p[0] + o[0], p[1] + o[1], p[2] + o[2]]) : null;
  }

  async fillRegions(): Promise<void> {
    const plan = (this.fill?.pieces ?? []).filter((p) => p.verdict === 'fill');
    const seeds = plan.length ? await this.fillSeeds(plan.map((p) => p.piece)) : null;
    // (only what still stands: an arrow or a region may have changed meanwhile)
    if (!seeds || !plan.every((p) => this.fill?.pieces.some((q) => q.piece === p.piece && q.type === p.type && q.scarId === p.scarId))) return;
    this.fillShown = false;
    this.showAnnotations();
    fillRegions(this.store, plan.map((p, i) => ({ seed: seeds[i], type: p.type!, scarId: p.scarId })));
  }

  fillTerminations(): void {
    this.showAnnotations();
    fillTerminations(this.store);
  }

  previewFill(on: boolean): void {
    if (on === this.fillShown) return;
    this.fillShown = on;
    this.paintRegions();
    // (the click then has them at hand)
    if (on) void this.fillSeeds([]);
  }

  showPending(step = 0): void {
    const left = this.pendingPieces();
    if (!left.length) return;
    this.showAnnotations();
    this.pending = { at: (this.pending.at + step + left.length) % left.length, active: true };
    this.selection.set(null);
    this.viewPiece(left[this.pending.at].piece);
    this.paintRegions();
    this.sidebar.refresh('regions');
  }

  /** Turn to a piece of the lower layer. */
  private viewPiece(piece: number): void {
    const part = this.partition, loaded = this.loaded, v = this.viewer;
    if (!part || !loaded || !v) return;
    const g = loaded.geometry;
    const seen = pieceView(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, part, piece);
    if (!seen) return;
    const o = loaded.offset, sign = loaded.orientationSign;
    v.viewFrom([sign * seen.toward[0], sign * seen.toward[1], sign * seen.toward[2]], v.cameraUp(), [seen.centre[0] + o[0], seen.centre[1] + o[1], seen.centre[2] + o[2]], Math.max(seen.size * 2.2, v.diagonal * 0.35), true);
  }

  /** The piece left to the user is no longer looked at; true when one was. */
  private leavePending(): boolean {
    if (!this.pending.active) return false;
    this.pending.active = false;
    this.paintRegions();
    this.sidebar.refresh('regions');
    return true;
  }

  async setPendingType(type: string): Promise<void> {
    const p = this.pendingPiece();
    if (!this.pending.active || !p) return;
    const seeds = await this.fillSeeds([p.piece]);
    if (!seeds || !this.pending.active || this.pendingPiece()?.piece !== p.piece) return;
    const scar = type === 'scar' && !this.isGeneric();
    const r = addRegion(this.store, seeds[0], type as RegionType, scar ? this.scarStartingIn(p.piece) : null);
    // several arrows: which one it is of is chosen in its own fields; then on
    if (scar && p.arrows.length > 1) {
      this.selection.set(r.id);
      this.pendingScar = { region: r.id, scar: r.scarId };
      return;
    }
    this.nextPending(p.piece, r.id);
  }

  /** On to the next piece left to the user, after `piece`; none left: `made`, the region just made. */
  private nextPending(piece: number, made: string): void {
    // (a part of the specimen, marked over several pieces, leaves this one as it was)
    if (this.pendingPieces().some((x) => x.piece !== piece)) this.showPending(this.pendingPiece()?.piece === piece ? 1 : 0);
    else {
      this.leavePending();
      this.selection.set(made);
    }
  }

  /** The only scar whose arrow starts in this piece of surface and has no region yet (none, or more than one: null). */
  private scarStartingIn(component: number): string | null {
    return this.scarsStartingIn(component).sole;
  }

  regionScarCandidates(id: string): string[] {
    const i = this.store.state.regions.findIndex((r) => r.id === id);
    const c = i >= 0 ? (this.seedComponent[i] ?? -1) : -1;
    return c >= 0 ? this.scarsStartingIn(c).ids : [];
  }

  /** Region tool: select the region under the click, or start one there (a scar by default). */
  private clickRegion(point: THREE.Vector3, face: number): void {
    const part = this.partition;
    if (!part || face < 0) return;
    const c = part.region[face];
    const i = this.seedComponent.findIndex((x) => x === c);
    const existing = i >= 0 ? this.store.state.regions[i] : undefined;
    if (existing) {
      // hidden for the session: it cannot be picked, and its piece is taken
      if (!this.isHidden(existing.id)) this.selection.set(existing.id);
      return;
    }
    // a part of the specimen not divided further: the part itself
    const cut = this.upper?.cut, up = cut?.partition;
    let whole = false;
    if (cut && up) {
      const u = up.region[face];
      // (the edge has cut the surface: a surface not cut at all is no face)
      whole = up.areas.length > 1 && Math.abs(up.areas[u] - part.areas[c]) <= 1e-9 * part.areas[c];
      const j = cut.component.indexOf(u);
      if (j >= 0 && Math.abs(up.areas[u] - part.areas[c]) <= 1e-9 * part.areas[c]) {
        const there = this.store.state.regions[j];
        if (!this.isHidden(there.id)) this.selection.set(there.id);
        return;
      }
    }
    const at: Vec3 = [point.x, point.y, point.z];
    // a core's whole face, cut out by its edge alone: a flaking surface, no scar (a number key makes it the platform)
    const r = this.isGeneric()
      ? addRegion(this.store, at, GENERIC_REGION_TYPE, null)
      : whole && this.store.state.specimen.type === 'core'
        ? addRegion(this.store, at, 'flaking_surface', null)
        : addRegion(this.store, at, 'scar', this.scarStartingIn(c));
    this.selection.set(r.id);
  }

  setRegionType(id: string, type: string): void {
    this.setRegionTypeFor(id, type as RegionType);
  }

  private setRegionTypeFor(id: string, type: RegionType): void {
    const r = this.store.region(id);
    if (!r) return;
    // a region that followed other annotations stays where it is, the user's from now on
    const seed = r.auto ? (r.curveId && r.type === 'retouch' ? this.bandSeed(this.store.state.regions.indexOf(r)) : this.autoRegionSeed(this.store.state.regions.indexOf(r))) : undefined;
    setRegionType(this.store, id, type, type === 'scar' ? this.scarStartingIn(this.componentAt(seed ?? r.seed)) : null, seed);
  }

  /** Where a region that follows a retouch curve lies (original coordinates). */
  private bandSeed(i: number): Vec3 | undefined {
    const part = this.partition, loaded = this.loaded;
    const c = this.seedComponent[i];
    if (!part || !loaded || c === undefined || c < 0) return undefined;
    const g = loaded.geometry;
    const s = runSync(pieceSeedSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, part, c));
    const o = loaded.offset;
    return [s[0] + o[0], s[1] + o[1], s[2] + o[2]];
  }

  /** Where a region that follows other annotations lies (original coordinates). */
  private autoRegionSeed(i: number): Vec3 | undefined {
    const up = this.upper, loaded = this.loaded;
    const c = this.upperComponent[i];
    if (!up || !loaded || c === undefined || c < 0) return undefined;
    const g = loaded.geometry;
    const s = runSync(pieceSeedSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, up.partition, c));
    const o = loaded.offset;
    return [s[0] + o[0], s[1] + o[1], s[2] + o[2]];
  }

  /**
   * Split the surface (in slices): the lower layer along all the curves but the outlines of a core's faces, the upper along the boundary curves alone;
   * a lower piece thus lies wholly in one upper piece. And what the faces round their outlines are told by. Each stays as it is, and all that goes by it,
   * while it is cut as it was. Then find the regions again.
   */
  private updatePartition(): void {
    const token = ++this.partitionToken;
    void this.derive('regions', async () => {
      const base = this.measureBase, loaded = this.loaded;
      const st = this.store.state;
      const joined = await this.curveChains(st.curves);
      if (!joined || !base || !loaded || token !== this.partitionToken) return;
      const chains = joined.chains;
      const g = loaded.geometry;
      const pos = g.getAttribute('position').array as Float32Array;
      const idx = g.index!.array as Uint32Array;
      const cuts = layerCurves(st.curves.map((c, i) => ({ attributes: c.attributes, chain: chains[i] })), st.specimen.type);
      const lowerCut = cuts.lower.flatMap((c) => c.chain), lowerKey = JSON.stringify(lowerCut), lower = this.rawLower?.key === lowerKey ? this.rawLower : null;
      const boundary = cuts.upper.flatMap((c) => c.chain), key = JSON.stringify(boundary), upper = this.upperCut?.key === key ? this.upperCut : null;
      const outlines = st.specimen.type === 'core' ? faceOutlines(st.curves).map((c) => ({ id: c.id, chain: chains[st.curves.indexOf(c)] })) : [];
      const faceKey = JSON.stringify([lowerKey, key, outlines]);
      const facesKept = this.faceCutsKey === faceKey ? this.faceCuts : null;
      const lowerBarrier = lower?.barrier ?? new Set(lowerCut);
      const part = lower?.partition ?? (await runSliced(regionsSteps(pos, idx, base.edges, lowerCut)));
      if (!lower) this.pieceTriangles.set(part, await runSliced(trianglesOfPiecesSteps(idx, part.region, Array.from({ length: part.count }, (_, c) => c))));
      if (token !== this.partitionToken || this.loaded !== loaded) return;
      const upperBarrier: ReadonlySet<number> = upper?.boundary ?? new Set(boundary);
      const upperPart = upper?.partition ?? (await runSliced(regionsSteps(pos, idx, base.edges, boundary)));
      const over = lower && upper ? lower.over : await runSliced(overPiecesSteps(part, upperPart));
      const bands = await this.bandsOf(st, chains, part, boundary, this.retouchSides);
      const ridges = await this.ridgePieces(st, chains, upperPart);
      const faceCuts = facesKept ?? (await runSliced(faceCutsSteps({ positions: pos, index: idx, edges: base.edges }, part, { lower: lowerCut, upper: boundary }, outlines)));
      // (what a core's faces go by at once when the regions are found)
      if (faceCuts) await runSliced(this.startsSteps(st.scars, part, lowerBarrier));
      if (st.specimen.type === 'core' && upperPart.count > 1) await runSliced(this.startsSteps(st.scars, upperPart, upperBarrier));
      if (token !== this.partitionToken || this.loaded !== loaded) return;
      this.partition = part;
      this.curveEdges = new Map(st.curves.map((c, i) => [c.id, chains[i]]));
      this.lowerBarrier = lowerBarrier;
      this.faceCuts = faceCuts;
      this.faceCutsKey = faceKey;
      this.surfaceOutlines = surfaceOutlines(st.curves, chains);
      this.partitionVersion++;
      const endOf = (e: CurveEnd): CurveEndInfo => ({ joined: e.joined, distance: e.distance, to: st.curves[e.curve]?.id ?? null });
      this.curveEndsOf = new Map(st.curves.flatMap((c, i) => { const e = joined.ends[i]; return e ? [[c.id, [endOf(e[0]), endOf(e[1])]] as [string, [CurveEndInfo, CurveEndInfo]]] : []; }));
      this.syncCurveEnds();
      this.upperCut = { key, partition: upperPart, over, ridges, boundary: upperBarrier };
      this.rawLower = { key: lowerKey, partition: part, over, barrier: lowerBarrier };
      this.retouchBands = bands;
      this.bandKey = '';
      await this.updatePlatformAuto();
      if (token !== this.partitionToken) return;
      this.resolveRegionsNow();
    });
  }

  /** The pieces of an upper layer beside each of a flake's back ridges (in slices), by the ridge's id. */
  private async ridgePieces(st: Readonly<ProjectState>, chains: readonly number[][], upper: Partition): Promise<Map<string, Set<number>>> {
    const out = new Map<string, Set<number>>();
    const base = this.measureBase;
    if (!base) return out;
    for (const c of backRidges(st, st.curves)) out.set(c.id, await runSliced(piecesBesideSteps(upper, base.edges, chains[st.curves.indexOf(c)])));
    return out;
  }

  /** The open curves' ends, filled when joined, hollow when not: in the annotate mode only, as the last partition found them. */
  private syncCurveEnds(): void {
    if (!this.curves) return;
    const on = this.mode === 'annotate' && this.hasMesh();
    this.curves.setEnds(on ? new Map([...this.curveEndsOf].map(([id, e]) => [id, [e[0].joined, e[1].joined] as const])) : null);
  }

  curveEnds(curveId: string): { ends: [CurveEndInfo, CurveEndInfo]; reach: number } | null {
    const ends = this.curveEndsOf.get(curveId);
    const base = this.measureBase;
    return ends && base ? { ends, reach: JOIN_REACH_EDGES * base.meanEdge } : null;
  }

  /** Whether a back ridge parts a back from the dorsal face: its back found beside it (null: not known yet, or no back follows it). */
  backCut(curveId: string): boolean | null {
    const st = this.store.state;
    if (!this.upper || st.specimen.type !== 'flake') return null;
    const i = st.regions.findIndex((r) => r.auto && r.type === 'back' && r.curveId === curveId);
    return i < 0 ? null : (this.upperComponent[i] ?? -1) >= 0;
  }

  /** Where the bands of a project's retouch curves lie among the pieces `part` of its lower layer (in slices). `known`: what is kept while the curves stay. */
  private async bandsOf(st: Readonly<ProjectState>, chains: readonly number[][], part: Partition, boundary: readonly number[], known: Map<string, { key: string; side: RetouchSide | null }>): Promise<Map<string, { pieces: number[]; area: number }>> {
    const out = new Map<string, { pieces: number[]; area: number }>();
    const base = this.measureBase, loaded = this.loaded;
    if (!base || !loaded || st.specimen.type !== 'flake') return out;
    const g = loaded.geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const idx = g.index!.array as Uint32Array;
    for (const r of st.regions) {
      const i = r.auto && r.curveId && r.type === 'retouch' ? st.curves.findIndex((c) => c.id === r.curveId) : -1;
      if (i < 0) continue;
      const c = st.curves[i];
      const which = c.retouchSide === 'larger' ? 'larger' : 'smaller';
      const key = JSON.stringify([boundary, chains[i], which]);
      let had = known.get(c.id);
      if (had?.key !== key) {
        had = { key, side: await runSliced(retouchSideSteps(pos, idx, base.edges, boundary, chains[i], which)) };
        known.set(c.id, had);
      }
      if (had.side) out.set(c.id, { pieces: await runSliced(bandPiecesSteps(part, had.side)), area: had.side.cut.areas[had.side.piece] });
    }
    return out;
  }

  /** Each band's pieces (those a region of its own holds stay that region's), by the id of the region following its curve. */
  private bandGroups(st: Readonly<ProjectState>, part: Partition, bands: ReadonlyMap<string, { pieces: number[]; area: number }>): Map<string, number[]> {
    return bandGroupsOf(st, part, bands, (q, p) => this.pieceAt(q, p));
  }

  /** Each retouch band one piece in the lower layer, for what comes after to go by. */
  private applyBands(): void {
    const raw = this.rawLower, cut = this.upperCut;
    if (!raw || !cut) return;
    const groups = this.bandGroups(this.store.state, raw.partition, this.retouchBands);
    const key = JSON.stringify([...groups]);
    if (key === this.bandKey) return;
    this.bandKey = key;
    const { partition, map } = mergePieces(raw.partition, [...groups.values()]);
    const over = new Int32Array(partition.count);
    raw.over.forEach((u, p) => (over[map[p]] = u));
    this.partition = partition;
    this.upperCut = { ...cut, over };
    this.bandPiece = new Map([...groups].map(([id, pieces]) => [id, map[pieces[0]]]));
    this.partitionVersion++;
  }

  /** The closed platform outline of a flake. */
  private platformOutline(): Curve | null {
    if (!this.isFlake()) return null;
    return this.store.state.curves.find((c) => c.attributes.type === PLATFORM_OUTLINE && c.closed) ?? null;
  }

  /** The smaller of the two pieces the platform outline makes: where the region that follows it lies. */
  private async updatePlatformAuto(): Promise<void> {
    const outline = this.platformOutline();
    const base = this.measureBase, loaded = this.loaded;
    const token = ++this.platformToken;
    if (!outline || !base || !loaded) {
      this.platformAuto = null;
      return;
    }
    const key = JSON.stringify(outline.points);
    if (this.platformAuto?.key === key) return;
    const seed = await this.outlineSeed(outline);
    if (token !== this.platformToken || this.loaded !== loaded) return;
    this.platformAuto = seed ? { key, seed } : null;
  }

  /** The smaller of the two pieces a closed platform outline makes: a point in it, original coordinates (once per outline; observers' outlines too). */
  private async outlineSeed(outline: Curve): Promise<Vec3 | null> {
    const base = this.measureBase, loaded = this.loaded;
    const key = JSON.stringify(outline.points);
    const known = this.outlineSeeds.get(key);
    if (known !== undefined) return known;
    if (!base || !loaded) return null;
    const barrier = await this.barrierFor([outline]);
    if (!barrier || this.loaded !== loaded) return null;
    const g = loaded.geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const idx = g.index!.array as Uint32Array;
    const part = await runSliced(regionsSteps(pos, idx, base.edges, barrier));
    const found = await runSliced(smallerPieceSteps(pos, idx, base.edges, barrier, part));
    if (this.loaded !== loaded) return null;
    const o = loaded.offset;
    const seed: Vec3 | null = found ? [found.seed[0] + o[0], found.seed[1] + o[1], found.seed[2] + o[2]] : null;
    this.outlineSeeds.set(key, seed);
    return seed;
  }

  /** A piece of an upper partition holding a point. */
  private pieceAt(part: Partition, p: Vec3): number {
    const f = this.faceAt(p);
    return f >= 0 ? part.region[f] : -1;
  }

  /** The piece of each upper region of a project (−1: none, or a lower region): by its seed, or, one that follows other annotations, as they say, unless a region the user typed is there. */
  private upperComponents(st: Readonly<ProjectState>, part: Partition, platformSeed: Vec3 | null, ridges: ReadonlyMap<string, ReadonlySet<number>> = this.upperCut?.ridges ?? new Map()): number[] {
    return upperComponentsOf(st, part, platformSeed, (q, p) => this.pieceAt(q, p), ridges);
  }

  facesOpen(): boolean {
    const st = this.store.state;
    if (st.specimen.type !== 'flake' || !this.upper) return false;
    const faces = st.regions.flatMap((r, i) => (r.auto && (r.type === 'ventral' || r.type === 'dorsal') ? [i] : []));
    return faces.length > 0 && faces.every((i) => this.upperComponent[i] < 0);
  }

  /** The point of the platform outline nearest to a point; null without an outline (closed or not, a click can be placed on it). */
  private onPlatformOutline(p: Vec3): Vec3 | null {
    const c = this.store.state.curves.find((x) => x.attributes.type === PLATFORM_OUTLINE);
    if (!c) return null;
    const cum = arcLengths(c.points, c.closed);
    return pointAtArc(c.points, c.closed, cum, nearestArc(c.points, c.closed, cum, p));
  }

  /** What each landmark is called in the view: those of a flake's own by what they are. */
  // ------------------------------------------------------------ hidden for the session

  private hiddenSet(): Set<string> {
    const sha = this.store.state.mesh?.sha256 ?? '';
    let s = this.hiddenBy.get(sha);
    if (!s) this.hiddenBy.set(sha, (s = new Set()));
    return s;
  }

  /** Hidden for the session: not drawn, not picked, not in figures; the data and what is measured stay as they are. */
  isHidden(id: string): boolean {
    return this.hiddenBy.get(this.store.state.mesh?.sha256 ?? '')?.has(id) ?? false;
  }

  setHidden(id: string, hidden: boolean): void {
    const s = this.hiddenSet();
    if (s.has(id) === hidden) return;
    if (hidden) s.add(id);
    else s.delete(id);
    this.hiddenChanged();
  }

  /** Those of a list shown again. */
  showAll(ids: readonly string[]): void {
    const s = this.hiddenSet();
    let changed = false;
    for (const id of ids) changed = s.delete(id) || changed;
    if (changed) this.hiddenChanged();
  }

  private hiddenChanged(): void {
    this.syncAnnotations();
    this.paintRegions();
    this.queueCoverage();
    this.updateEdgeViews();
    this.refreshHint();
    // a symmetry reference hidden: no shading by it
    this.updateSymmetryShading();
    this.sidebar.refresh('hidden');
    this.sidebar.refresh('display');
  }

  /** The state as the layers draw it: without what is hidden (the same object when nothing is). */
  private shownState(): Readonly<ProjectState> {
    const st = this.store.state;
    const hidden = this.hiddenBy.get(st.mesh?.sha256 ?? '');
    if (!hidden?.size) return st;
    return { ...st, scars: st.scars.filter((s) => !hidden.has(s.id)), curves: st.curves.filter((c) => !hidden.has(c.id)) };
  }

  /** A project's landmarks as they are shown: a flake's own by what they are, its platform's ends by the sides of its own axis. */
  private labelledLandmarks(st: Readonly<ProjectState>): ReturnType<typeof shownLandmarks> {
    const fixed = shownLandmarks(st);
    const sides = platformSides(st.flake.axis?.matrix, fixed);
    return fixed.map((l) => {
      if (!l.code) return l;
      if (l.code === 'pop') return { ...l, name: t('landmark.pop') };
      const name = landmarkName(l, sides);
      return { ...l, name: t(name === 'platform_left' ? 'landmark.platformLeft' : name === 'platform_right' ? 'landmark.platformRight' : 'landmark.platformEnd') };
    });
  }

  // ------------------------------------------------------------ flake

  private isFlake(): boolean {
    return this.store.state.specimen.type === 'flake';
  }

  /** Whether the points for geometric morphometrics go by the specimen frame (a core or a generic specimen by the grid). */
  private byFrameGrid(): boolean {
    return !this.isFlake() && this.store.state.gm.coreMethod === 'grid';
  }

  /** What a curve is measured along (a flake's edge, without what runs along the platform outline). */
  private lineOf(c: Curve): MeasuredLine {
    return measuredLine(c, this.store.state);
  }

  private isCore(): boolean {
    return this.store.state.specimen.type === 'core';
  }

  private isGeneric(): boolean {
    return this.store.state.specimen.type === 'generic';
  }

  /** What the arrows are coloured by: the setting, as far as the specimen's type has it. */
  private arrowColorMode(): ArrowColorMode {
    return arrowColorModeOf(this.display.arrows.colorMode, this.store.state.specimen.type);
  }

  /** Whether a region lies in the lower layer of a project: not the upper layer's, nor on another type of specimen one left over that followed a flake's annotations. */
  private inLowerLayer(st: Readonly<ProjectState>, r: ProjectState['regions'][number]): boolean {
    return inLowerLayer(st, r);
  }

  flakeMeasures(): FlakeMeasures | null {
    return this.isFlake() ? (this.flake?.measures ?? null) : null;
  }

  /** A flake's exterior platform angle and bulb angle at the distances there are (null for a core, or before it is measured). */
  flakeAngles(): FlakeAngles | null {
    const flake = this.isFlake() ? this.flake : null;
    if (!flake) return null;
    const { edge, bulb } = this.store.state.sampling;
    const key = JSON.stringify([edge.values, bulb.values, this.specimenSizeS(), this.store.state.specimen.unit]);
    if (this.flakeAnglesKept?.flake !== flake || this.flakeAnglesKept.key !== key) this.flakeAnglesKept = { flake, key, angles: this.flakeAnglesAt({ epa: edge.values, bulb: bulb.values })! };
    return this.flakeAnglesKept.angles;
  }

  private flakeAnglesAt(pcts: Record<FlakeAngleKind, readonly number[]>): FlakeAngles | null {
    return this.isFlake() && this.flake ? flakeAngles(this.flake, this.specimenSizeS(), this.store.state.specimen.unit, pcts) : null;
  }

  flakeEmptyReasons(): FlakeResult['reasons'] | null {
    return this.isFlake() ? (this.flake?.reasons ?? null) : null;
  }

  flakePopOff(): FlakeResult['popOff'] {
    return this.isFlake() ? (this.flake?.popOff ?? null) : null;
  }

  /** Dragging the axis's start: how far it lies from the platform region, beside the cursor (only when there is one). */
  private axisStartAt(p: Vec3 | null, x: number, y: number): void {
    const faces = this.platformFaces, base = this.measureBase, loaded = this.loaded;
    if (!p || !faces?.length || !base || !loaded || !this.isFlake()) {
      if (this.axisStartTip) tips.hideAt();
      this.axisStartTip = false;
      return;
    }
    const g = loaded.geometry, o = loaded.offset;
    const d = distanceToFaces(g.getAttribute('position').array, g.index!.array, faces, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]);
    const { reach, edges } = platformReach(this.store.state.specimen.unit, base.meanEdge);
    this.axisStartTip = true;
    tips.showAt(x, y, { label: popOffText(d, reach, edges, this.store.state.specimen.unit), warn: d > reach });
  }

  meshWarnMm(): number {
    return this.meshWarn;
  }

  /** Look at the flake as the technological frame says, the whole of it: the dorsal face toward the viewer, the platform down. Only the camera moves. */
  private orientToAxis(): void {
    const m = this.isFlake() ? this.store.state.flake.axis?.matrix : null;
    if (!m || !this.viewer) return;
    const a = frameAxes(m);
    this.viewer.viewFrom(a.z, a.y, undefined, undefined, true);
  }

  /** The technological axis drawn: its frame found on the mesh (in slices), then one undo step with the arrow. */
  private drawAxis(s: { p: Vec3; n: Vec3 }, e: { p: Vec3; n: Vec3 }): void {
    void this.applyAxis({ start: s.p, startNormal: s.n, end: e.p, endNormal: e.n });
  }

  private moveAxisEnd(which: 'start' | 'end', point: Vec3, normal: Vec3): void {
    const a = this.store.state.flake.axis;
    if (!a) return;
    void this.applyAxis(which === 'start' ? { start: point, startNormal: normal, end: a.end, endNormal: a.endNormal } : { start: a.start, startNormal: a.startNormal, end: point, endNormal: normal });
  }

  private async applyAxis(v: Pick<TechnologicalAxis, 'start' | 'end' | 'startNormal' | 'endNormal'>): Promise<void> {
    const base = this.measureBase, loaded = this.loaded;
    if (!base || !loaded) return;
    const g = loaded.geometry;
    const fr = await runSliced(technologicalFrameSteps({ positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset, orientationSign: loaded.orientationSign, meanEdge: base.meanEdge }, v.start, v.end));
    if (this.loaded !== loaded || !this.isFlake()) return;
    const first = !this.store.state.flake.axis?.matrix;
    const axis = setTechnologicalAxis(this.store, { ...v, matrix: fr.ok ? fr.matrix : null, failure: fr.ok ? null : fr.reason });
    this.selection.set(axis.id);
    // the first frame opens the profile panel
    if (first && axis.matrix && !this.display.profile) this.setDisplay((d) => (d.profile = true), 'profile');
    if (!fr.ok) this.feedback.toast(t(`axis.${fr.reason}`), 'warn', 4000);
  }

  /** Compute `what` in `ms`; asked for again before that, the wait starts anew (several changes of one step make one computation). */
  private computeSoon(what: string, ms: number, run: () => unknown): void {
    clearTimeout(this.waiting.get(what));
    const timer = window.setTimeout(() => {
      this.waiting.delete(what);
      void run();
    }, ms);
    this.waiting.set(what, timer);
  }

  /** From now on this result is due, until what `derive` runs for it is out; a request before counts no more. */
  private expect(what: StoredResult): { failed: boolean } {
    const due = { failed: false };
    this.due.set(what, due);
    return due;
  }

  /** Compute a result the project file stores; until it is out, a file written says so (one that fails leaves it so). */
  private async derive(what: StoredResult, run: () => unknown, due = this.expect(what)): Promise<void> {
    try {
      await run();
    } catch (e) {
      due.failed = true;
      throw e;
    }
    // (asked for again meanwhile, or another model: that one tells)
    if (this.due.get(what) !== due) return;
    this.due.delete(what);
    this.resultsIn();
  }

  /** The same in `ms` (`computeSoon`): due from now on. */
  private deriveSoon(what: StoredResult, ms: number, run: () => unknown): void {
    const due = this.expect(what);
    this.computeSoon(what, ms, () => this.derive(what, run, due));
  }

  /** Measure the flake again shortly. */
  private scheduleFlake(): void {
    this.deriveSoon('flake', 30, () => this.updateFlake());
  }

  /** The flake's platform region: the pieces of surface of its `platform` regions, and their area. */
  private platformPieces(type = 'platform'): { pieces: Set<number>; area: number } | null {
    const part = this.upper?.partition, pieces = regionPieces(this.store.state.regions, this.upperComponent, [type]);
    if (!part || !pieces.size) return null;
    let area = 0;
    for (const c of pieces) area += part.areas[c];
    return { pieces, area };
  }

  /** A flake's measurements from its annotations (in slices); the last request wins. */
  private async updateFlake(): Promise<void> {
    const token = ++this.flakeToken;
    const base = this.measureBase, loaded = this.loaded;
    const st = this.store.state;
    if (!this.isFlake() || !base || !loaded) {
      this.flake = null;
      this.sidebar.refresh('flake');
      this.updateProfile();
      return;
    }
    const g = loaded.geometry;
    const positions = g.getAttribute('position').array as Float32Array;
    const index = g.index!.array as Uint32Array;
    await this.morphOf(loaded);
    if (this.loaded !== loaded) return;
    const plat = this.platformPieces();
    const faces = plat ? await runSliced(facesOfPiecesSteps(this.upper!.partition, plat.pieces)) : null;
    // the ventral face: the reference plane of the BSA and the shading by height
    const vent = this.platformPieces('ventral');
    const ventralFaces = vent ? await runSliced(facesOfPiecesSteps(this.upper!.partition, vent.pieces)) : null;
    // retouch and damage (lower layer): left out of IPA's band
    const leftPieces = regionPieces(st.regions, this.seedComponent, ['retouch', 'damage']);
    const leftOutFaces = leftPieces.size && this.partition ? await runSliced(facesOfPiecesSteps(this.partition, leftPieces)) : null;
    if (token !== this.flakeToken) return;
    this.ventralFaces = ventralFaces;
    this.platformFaces = faces;
    const axis = st.flake.axis;
    const level = (this.flakeLevel = st.sampling.bsa_level_mm);
    // the longitudinal section changes only with the axis
    const sectionKey = JSON.stringify([axis?.matrix, axis?.start]);
    const known = this.flakeSection?.loaded === loaded && this.flakeSection.key === sectionKey ? this.flakeSection.line : undefined;
    const result = await runSliced(
      flakeMeasuresSteps({
        positions,
        index,
        offset: loaded.offset,
        matrix: axis?.matrix ?? null,
        P: axis?.start ?? null,
        ends: st.landmarks.filter((l) => l.code === 'platform_end').map((l) => l.point),
        platformFaces: faces,
        platformArea: plat?.area ?? null,
        unit: st.specimen.unit,
        meanEdge: base.meanEdge,
        morph: this.flakeMorph!.value,
        candidates: bvhPlaneCandidates(g),
        section: known,
        ventralFaces,
        leftOutFaces,
        bsa: { level, ends: st.flake.bsa?.ends ?? null },
        edges: base.edges,
      }),
    );
    if (token !== this.flakeToken) return;
    if (axis?.matrix) this.flakeSection = { loaded, key: sectionKey, line: result.section };
    this.flake = result;
    this.queueCoverage();
    this.sidebar.refresh('flake');
    // the ventral reference plane may have come, gone or moved
    this.sidebar.refresh('display');
    void this.updateHeightShading();
    this.updateProfile();
    this.syncCrossSection();
    this.refreshHint();
  }

  /** The morphological dimensions of a mesh: computed once. */
  private async morphOf(loaded: LoadedMesh): Promise<MorphDimensions | null> {
    if (this.flakeMorph?.loaded !== loaded) {
      const positions = loaded.geometry.getAttribute('position').array as Float32Array;
      const value = await runSliced(morphDimensionsSteps(positions));
      if (this.loaded === loaded) this.flakeMorph = { loaded, value };
      return value;
    }
    return this.flakeMorph.value;
  }

  // ------------------------------------------------------------ edge angles

  edgeSinuosity(curveId: string): EdgeSinuosity | null {
    const ring = measuredRings(this.store.state).find((r) => r.curves.some((c) => c.id === curveId));
    return (ring && this.edgesOnMesh.get(ring.id)?.result) ?? null;
  }

  edgeAngleResult(curveId: string): EdgeAngleResult | null {
    return this.edgeResults.get(curveId)?.result ?? null;
  }

  coarseMesh(pct: number): number | null {
    const base = this.measureBase, d = distanceAt(this.specimenSizeS(), pct);
    return base && d !== null && tooCoarseFor(d, base.meanEdge) ? coarseMeshMm(base.meanEdge, this.store.state.specimen.unit) : null;
  }

  // ------------------------------------------------------------ geometric morphometrics

  gmResult(): GmResult | null {
    return this.gm;
  }

  /** The specimen's points in the view, when asked for (not in figures or comparisons). */
  private syncGmLayer(): void {
    const layer = this.gmLayer, loaded = this.loaded;
    if (!layer) return;
    const shown = this.mode !== 'present' && this.mode !== 'compare' && this.mode !== 'retouch' && !!this.gm && !!loaded;
    // all of them, or those the template put on the surface
    const all = this.display.gmPoints, surface = this.display.gmSurface && this.gm?.method === 'template';
    const on = shown && (all || surface);
    layer.group.visible = on;
    if (on) {
      const rows = this.gm!.rows.filter((r) => !r.missing && (all ? r.kind !== 'fixed' || !!r.setId : r.kind === 'surface'));
      layer.sync(rows.map((r) => r.point), loaded!.offset, rows.map((r) => !!r.flagged));
    }
    this.viewer?.requestRender();
  }

  private gmKey(): string {
    const st = this.store.state;
    const axis = st.flake.axis;
    // (by the grid in the frame nothing but the frame counts)
    if (this.byFrameGrid()) return JSON.stringify([st.specimen.type, st.gm.version, st.gm.coreGrid, st.specimen.frame?.matrix]);
    return JSON.stringify([st.specimen.type, st.gm, axis?.matrix, axis?.start, st.landmarks.map((l) => [l.id, l.code, l.name, l.point]), st.curves.map((c) => [c.id, c.points, c.closed, c.attributes.type]), this.partitionVersion, this.upperComponent, this.seedComponent, this.templateThere()]);
  }

  private scheduleGm(): void {
    this.deriveSoon('gm', 60, () => this.updateGm());
  }

  /** The specimen's points, from the configuration and its annotations or its frame (in slices); the last request wins. */
  private async updateGm(): Promise<void> {
    const token = ++this.gmToken;
    const base = this.measureBase, loaded = this.loaded;
    const st = this.store.state;
    if (!this.isFlake() && !gmInUse(st.gm, st.specimen.type)) {
      if (this.gm) {
        this.gm = null;
        this.sidebar.refresh('landmarks');
        this.updateStatus();
      }
      this.gmDoneKey = '';
      this.syncGmLayer();
      return;
    }
    if (!base || !loaded || !this.partition) return;
    const key = this.gmKey();
    if (key === this.gmDoneKey) return;
    const byTemplate = usesTemplate(st.gm, st.specimen.type);
    const plat = byTemplate || !this.isFlake() ? null : this.platformPieces();
    const faces = plat ? await runSliced(facesOfPiecesSteps(this.upper!.partition, plat.pieces)) : null;
    if (token !== this.gmToken) return;
    const g = loaded.geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const idx = g.index!.array as Uint32Array;
    const result = await runSliced(gmSteps(st, { positions: pos, index: idx, offset: loaded.offset, platformFaces: faces, candidates: bvhRayCandidates(g), centroid: base.vertices?.mean, regions: byTemplate ? this.gmRegions(pos, idx) : null, sides: this.gmSides(pos, idx), templateAvailable: this.templateThere() }));
    if (token !== this.gmToken || this.loaded !== loaded) return;
    // (a flake's own grids are told by what is stored of the configuration)
    this.gm = byTemplate || !this.isFlake() ? { ...result, key: gmCacheKey(st) } : result;
    this.gmDoneKey = key;
    if (this.modelPath !== null) this.gmSeen.set(this.modelPath, gmStanding(this.gm));
    this.syncGmLayer();
    this.sidebar.refresh('landmarks');
    this.updateStatus();
    if (this.workspace) this.sidebar.refresh('workspace');
  }

  /** Where the points by a template go on the open model; a region's tree stays while the pieces do. */
  private gmRegions(positions: ArrayLike<number>, index: ArrayLike<number>) {
    if (this.gmTreesOf !== this.partitionVersion) {
      this.gmTrees = new Map();
      this.gmTreesOf = this.partitionVersion;
    }
    return regionSourceOf(this.store.state, this.regionLayers(), positions, index, this.gmTrees);
  }

  /** What lies on either side of the open model's curves, which says which way round a closed one runs. */
  private gmSides(positions: ArrayLike<number>, index: ArrayLike<number>): GmMesh['sides'] {
    return curveSidesOf(this.store.state, this.regionLayers(), { positions, index, edges: this.measureBase!.edges, sign: this.loaded!.orientationSign < 0 ? -1 : 1, chains: this.curveEdges });
  }

  /** The two layers of the open model's surface, and the piece of each region in its own. */
  private regionLayers(): RegionLayers {
    return { lower: this.partition!, upper: this.upper?.partition ?? null, lowerComponent: this.seedComponent, upperComponent: this.upperComponent };
  }

  /** The template's model is in the open folder (with no folder there is nothing to look in). */
  private templateThere(): boolean {
    const t = this.store.state.gm.template;
    return !t || !this.workspace || this.workspace.meshes.includes(t.file);
  }

  /** The template's own annotations, wherever they are to be had: the open model's, or its project in the folder. */
  private templateState(): Readonly<ProjectState> | null {
    const st = this.store.state;
    const t = st.gm.template;
    if (!t) return null;
    if (st.mesh?.sha256 === t.sha256) return st;
    return this.workspace?.meshes.includes(t.file) ? (this.modelProject(t.file)?.state ?? null) : null;
  }

  /** How the template stands, for the panel; null without one. */
  gmTemplateInfo(): { file: string; seed: number; isThis: boolean; changed: boolean; missing: boolean } | null {
    const st = this.store.state;
    const t = st.gm.template;
    if (!t) return null;
    const own = this.templateState();
    const anchors = own ? gmAnchorRows({ ...own, gm: st.gm }).rows.map((r) => r.point) : null;
    return { file: t.file, seed: t.seed, isThis: st.mesh?.sha256 === t.sha256, changed: !!own && !!anchors && (anchorsHashOf(anchors) !== t.anchorsHash || regionsHashOf(own) !== t.regionsHash), missing: !this.templateThere() };
  }

  /** What the folder holds to choose from in the lists: landmark names, curve and region types. */
  gmCandidates(): { landmarks: string[]; curves: string[]; regions: string[] } {
    const states = [this.store.state, ...(this.projectIndex?.all() ?? []).map((p) => p.state)];
    const of = (list: unknown[]) => [...new Set(list.filter((v): v is string => typeof v === 'string' && v !== ''))];
    return {
      landmarks: of(states.flatMap((s) => s.landmarks.filter((l) => !l.code).map((l) => l.name))),
      curves: of(states.flatMap((s) => s.curves.map((c) => c.attributes.type))),
      regions: of(states.flatMap((s) => s.regions.map((r) => r.type))),
    };
  }

  /** No region waits to be found on the open model (or finding them failed). */
  private async regionsIn(): Promise<void> {
    for (let due = this.due.get('regions'); due && !due.failed; due = this.due.get('regions')) await nextFrame();
  }

  /**
   * The open specimen as the template: its points laid on its regions, by a seed (going on from the last when it already is the template, or asked to lay them again).
   * It has to have all the configuration asks for: otherwise nothing changes, and it says what lacks. `anew`: by lists its own annotations give (`compute/gmLists.ts`), in the same step;
   * those stay when no points can be laid.
   */
  async layGmTemplate(anew = false): Promise<void> {
    const base = this.measureBase, loaded = this.loaded;
    if (!base || !loaded || !this.store.state.mesh || this.gmLaying) return;
    this.gmLaying = true;
    this.sidebar.refresh('landmarks');
    try {
      await this.regionsIn();
      if (this.loaded !== loaded || !this.partition) return;
      const g = loaded.geometry;
      const pos = g.getAttribute('position').array as Float32Array;
      const idx = g.index!.array as Uint32Array;
      const made = this.gmKey();
      /** Still the same model with the same annotations. */
      const same = () => this.loaded === loaded && this.gmKey() === made;
      const source = this.gmRegions(pos, idx), sides = this.gmSides(pos, idx)!;
      const lists = anew ? await runSliced(gmListsSteps(this.store.state, source.find, sides)) : null;
      if (!same()) return;
      const st = lists ? { ...this.store.state, gm: { ...this.store.state.gm, ...lists } } : this.store.state;
      /** Nothing is laid: why, and the lists without a template. */
      const without = (why: string | null) => {
        if (why) this.feedback.toast(why, 'warn', 6000);
        if (lists) setGmConfig(this.store, { ...lists, template: null });
      };
      const { sha256 } = st.mesh!;
      const asked = ticked(st.gm.patches);
      if (lists && !asked.length) return without(null);
      const from = { anchorsHash: anchorsHashOf(gmAnchorRows(st).rows.map((r) => r.point)), regionsHash: regionsHashOf(st) };
      const anchors = await runSliced(gmAnchorsSteps(st, sides));
      if (!same()) return;
      const lacks: GmDetail[] = [...(anchors.details ?? []), ...anchors.missing.filter((m) => !(anchors.details ?? []).some((d) => d.code === m)).map((code) => ({ code, name: '' }))];
      const found = asked.map((p) => {
        const f = source.find(p.regionType);
        if ('reason' in f) lacks.push({ code: f.reason, name: p.regionType });
        return f;
      });
      if (lacks.length) return without(t('gm.template.cannot', { what: lacks.map((d) => gmLacking(d, st.specimen.type)).join(', ') }));
      const seed = st.gm.template?.sha256 === sha256 ? st.gm.template.seed + 1 : GM_TEMPLATE_PARAMETERS.SEED_START;
      const patches: NonNullable<GmConfig['template']>['patches'] = [];
      for (const [i, p] of asked.entries()) {
        const f = found[i];
        if ('reason' in f) return;
        const laid = await runSliced(layPatchSteps(pos, idx, base.edges, f.faces, p.count, seed + i, loaded.offset));
        if (!same()) return;
        if (!laid) return without(t('gm.template.tooSmall', { name: p.regionType, n: p.count }));
        patches.push({ regionType: p.regionType, points: laid.points });
      }
      setGmConfig(this.store, { ...lists, template: { file: this.currentFile(), sha256, seed, patches, anchors: anchors.rows.map((r) => r.point), ...from } });
    } finally {
      this.gmLaying = false;
      this.sidebar.refresh('landmarks');
    }
  }

  async useAsGmTemplate(): Promise<void> {
    const { landmarks, curves, patches } = this.store.state.gm;
    const loaded = this.loaded;
    if (landmarks.length + curves.length + patches.length && !(await this.feedback.confirm(t('gm.replace.title'), t('gm.replace.body'), t('gm.replace.yes'), undefined, { about: 'model' }))) return;
    if (this.loaded === loaded) await this.layGmTemplate(true);
  }

  gmLayingNow(): boolean {
    return this.gmLaying;
  }

  /** The points of the open model are up to date. */
  private async gmSettled(): Promise<void> {
    const t0 = performance.now();
    while (performance.now() - t0 < 120_000) {
      if (this.gmDoneKey === this.gmKey() && this.partition) return;
      await nextFrame();
    }
  }

  /** In a folder the configuration is the folder's: kept in its file (read-only folder: for the session, and with the projects to download). A model from elsewhere has its own. */
  private keepFolderGm(): void {
    const ws = this.workspace;
    if (!ws || this.modelPath === null) return;
    const config = structuredClone(this.store.state.gm);
    if (JSON.stringify(config) === JSON.stringify(this.folderGm)) return;
    this.folderGm = config;
    this.gmSeen.clear();
    if (ws.writable) void ws.write(GM_CONFIG_FILE, JSON.stringify(config, null, 2)).catch((e) => this.feedback.toast(t('workspace.saveFailed', { msg: (e as Error).message }), 'error'));
  }

  private async readFolderGm(ws: Workspace): Promise<GmConfig | null> {
    try {
      return (await ws.exists(GM_CONFIG_FILE)) ? parseGmConfig(JSON.parse(await (await ws.read(GM_CONFIG_FILE)).text())) : null;
    } catch {
      return null;
    }
  }

  /**
   * The specimens of a summary by the folder's configuration. By a template, or by the grid in a frame: what is stored stands while what it was made from is the same (`gmCacheKey`), the rest is
   * made in the batch worker. A flake by its own grids: stored points of another configuration are made anew on their models (these are opened in turn). A specimen that lacks an annotation, or
   * the frame, needs no model to tell so.
   */
  private async gmOfFolder(specimens: BatchSpecimen[], config: GmConfig, measurer: MeshMeasurer, failures: BatchFailure[]): Promise<void> {
    const ws = this.workspace!;
    const summary = gmConfigSummary(config);
    const there = !config.template || ws.meshes.includes(config.template.file);
    /** Puts back what was on the screen, once a model had to be opened. */
    let back: (() => void) | null = null;
    for (const s of specimens) {
      const type = s.state.specimen.type;
      s.state = { ...s.state, gm: config };
      if (type !== 'flake' && !gmInUse(config, type)) {
        s.gm = null;
        continue;
      }
      const byTemplate = usesTemplate(config, type);
      const lacks = byTemplate ? [] : gmMissingInputs(s.state);
      if (lacks.length) {
        s.gm = { config: summary, method: 'grid', complete: false, missing: lacks, rows: [], curves: [], surfaces: [] };
        continue;
      }
      if (byTemplate || type !== 'flake') {
        const key = gmCacheKey(s.state), { gm } = s;
        // (but for one made when an annotation that counts as lacking now did not)
        if (gm?.key === key && gmMissingInputs(s.state).every((m) => gm.missing.includes(m))) continue;
        if (!ws.meshes.includes(s.file)) continue;
        if (this.gm?.key === key && this.modelPath === s.file) {
          s.gm = { config: summary, ...this.gm };
          continue;
        }
        try {
          const made = await measurer.gm(await ws.read(s.file), s.state, there);
          s.gm = { config: summary, ...made, key };
          this.gmSeen.set(s.file, gmStanding(made));
        } catch (e) {
          // (what is stored was made from something else)
          s.gm = null;
          failures.push({ file: s.file, reason: e instanceof Error ? e.message : String(e) });
        }
        continue;
      }
      if (s.gm && sameGmConfig(s.gm.config, config, type)) continue;
      if (!ws.meshes.includes(s.file)) continue;
      back ??= await this.rememberScreen();
      const trouble = await this.openFolderModel(s.file, true);
      if (!trouble) {
        await this.settled();
        await this.gmSettled();
      }
      if (this.gm && !trouble && this.modelPath === s.file) s.gm = { config: summary, ...this.gm };
      else {
        s.gm = null;
        failures.push({ file: s.file, reason: trouble ?? 'The points for geometric morphometrics could not be made.' });
      }
    }
    back?.();
  }

  retouchAngleResult(curveId: string): RetouchAngleResult | null {
    const r = this.retouchResults.get(curveId)?.result ?? null;
    return r?.stations.some((s) => s.stretches.length) ? r : null;
  }

  // ------------------------------------------------------------ sampling distances

  /** The specimen's size S, in the coordinate unit: null while it is not measured, and when the mesh is not closed (`meshOpen`). */
  specimenSizeS(): number | null {
    return specimenSize(this.measureBase?.volume);
  }

  meshOpen(): boolean {
    return !!this.measureBase && this.specimenSizeS() === null;
  }

  /** The distance shown of a kind: the one picked, or (it is gone) the nearest to it; null without any. */
  samplingPick(kind: SamplingKind): number | null {
    const { values } = this.store.state.sampling[kind];
    const want = this.samplingShown[kind];
    if (!values.length) return null;
    return want === null ? values[0] : values.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a));
  }

  pickSampling(kind: SamplingKind, pct: number, page: 'edge' | 'section' = kind === 'edge' ? 'edge' : 'section'): void {
    this.samplingShown[kind] = pct;
    this.samplingViews(kind, page);
  }

  samplingTypedNow(kind: SamplingKind): number | null {
    return this.samplingTyped[kind];
  }

  /** A distance as it is typed (null: none): shown on the model and the section, no angle taken. The sections are cut further when they end before it. */
  typeSampling(kind: SamplingKind, pct: number | null): void {
    if (this.samplingTyped[kind] === pct) return;
    this.samplingTyped[kind] = pct;
    if (kind === 'edge' && pct !== null && this.edgeReach() > this.shortestReach()) this.scheduleEdgeAngles();
    if (pct !== null && this.profileShown()) this.profilePage = kind === 'edge' ? 'edge' : 'section';
    this.queueCoverage();
    this.updateSamplingPage();
  }

  /** The distance typed is added, and shown; one there already is only shown. The first of the edge angles opens the panel with the sections. */
  addSampling(kind: SamplingKind, pct: number): void {
    const first = kind === 'edge' && !this.store.state.sampling.edge.values.length;
    this.samplingTyped[kind] = null;
    this.samplingShown[kind] = pct;
    if (first) this.profilePage = 'edge';
    addSamplingValue(this.store, kind, pct);
    this.samplingViews(kind);
    if (first && !this.display.profile) this.setDisplay((d) => (d.profile = true), 'profile');
  }

  /** A share of this specimen's size: how long it is, and whether the mesh is too coarse for it. */
  private distanceInfo(pct: number): DistanceInfo {
    const base = this.measureBase, d = distanceAt(this.specimenSizeS(), pct);
    return { distance: base ? d : null, coarse: !!base && d !== null && tooCoarseFor(d, base.meanEdge) };
  }

  /** And as a sampling distance: how many stations end before it, and whether the section of the flake's angle taken at it does. */
  samplingInfo(kind: SamplingKind, pct: number): SamplingInfo {
    const info = this.distanceInfo(pct), d = info.distance;
    if (d === null) return { ...info, stationsBeyond: 0, proximalBeyond: false };
    const angles = this.flakeAnglesAt({ epa: kind === 'edge' ? [pct] : [], bulb: kind === 'bulb' ? [pct] : [] });
    return {
      ...info,
      stationsBeyond: kind === 'edge' ? this.measuredSections().reduce((n, c) => n + (c.sections.reach >= d ? stationsBeyond(c.sections, d) : 0), 0) : 0,
      proximalBeyond: angles?.[kind === 'edge' ? 'epa' : 'bulb'].reasons[0]?.three_points === 'section_ends',
    };
  }

  openEdgeSampling(): void {
    this.sidebar.openSection('edge-angle', '#sampling-edge-input');
  }

  /** What the specimens are measured with changed: of a distance what is computed at once, the rest shortly, and nothing twice; the bulb and the retouch indices only when their own setting did. */
  private samplingChanged(): void {
    this.keepFolderSampling();
    for (const e of this.edgeResults.values()) this.pickEdgeAngles(e);
    this.edgeDetails = null;
    this.scheduleEdgeAngles();
    if (this.flakeLevel !== this.store.state.sampling.bsa_level_mm) this.scheduleFlake();
    this.scheduleRetouchIndices();
    this.queueCoverage();
    this.updateProfile();
    if (this.hintPinned && /^(epa|bulb|edgesfa):/.test(this.hintPinned) && !this.hintOf(this.hintPinned)) this.unpinHint();
  }

  /** Everything that shows the distance picked; the profile panel on the page it was picked for. */
  private samplingViews(kind: SamplingKind, page: 'edge' | 'section' = kind === 'edge' ? 'edge' : 'section'): void {
    if (this.profileShown()) this.profilePage = page;
    if (kind === 'edge') this.syncAnnotations();
    this.sidebar.refresh('sampling');
    if (kind === 'edge' && this.retouching()) this.queueStation();
    this.queueCoverage();
    this.updateSamplingPage();
  }

  /** The distances on the profile panel's page: a station's section, or the flake's with those of its proximal angles. */
  private updateSamplingPage(): void {
    if (this.profilePageNow() === 'edge') this.updateEdgeViews();
    else this.updateProfile();
  }

  /** In a folder these settings are the folder's: kept in their file (read-only folder: for the session, and with the projects to download). A model from elsewhere has its own. */
  private keepFolderSampling(): void {
    const ws = this.workspace;
    if (!ws || this.modelPath === null) return;
    const sampling = structuredClone(this.store.state.sampling);
    if (JSON.stringify(sampling) === JSON.stringify(this.folderSampling)) return;
    this.folderSampling = sampling;
    if (ws.writable) void ws.write(SAMPLING_FILE, JSON.stringify(sampling, null, 2)).catch((e) => this.feedback.toast(t('workspace.saveFailed', { msg: (e as Error).message }), 'error'));
  }

  private async readFolderSampling(ws: Workspace): Promise<Sampling | null> {
    try {
      return (await ws.exists(SAMPLING_FILE)) ? parseSampling(JSON.parse(await (await ws.read(SAMPLING_FILE)).text())) : null;
    } catch {
      return null;
    }
  }

  /** The curves measured and not hidden, by their sections: the one selected when it is among them, else all. */
  private measuredSections(): Array<{ id: string; sections: EdgeSections }> {
    const st = this.store.state;
    const all = st.curves.flatMap((c) => {
      const sections = measuresEdgeAngle(c, st.specimen.type) && !this.isHidden(c.id) ? this.edgeResults.get(c.id)?.sections : null;
      return sections ? [{ id: c.id, sections }] : [];
    });
    const picked = all.filter((c) => c.id === this.selection.id);
    return picked.length ? picked : all;
  }

  /** The curve measured whose angles the card shows and whose distances are drawn: the one selected; the only one there is needs no choosing. */
  edgeCurveShown(): string | null {
    const st = this.store.state;
    const curves = st.curves.filter((c) => measuresEdgeAngle(c, st.specimen.type));
    return (curves.find((c) => c.id === this.selection.id) ?? (curves.length === 1 ? curves[0] : null))?.id ?? null;
  }

  /** A kind's distances with how each is drawn, the one on top last. */
  private samplingRoles(kind: SamplingKind): Array<{ role: CoverageRole; pct: number }> {
    const { values, sweep } = this.store.state.sampling[kind];
    const typed = this.samplingTyped[kind];
    const shown = typed === null ? this.samplingPick(kind) : null;
    return [
      ...sweepValues(sweep).map((pct) => ({ role: 'sweep' as const, pct })),
      ...values.filter((v) => v !== shown && v !== typed).map((pct) => ({ role: 'other' as const, pct })),
      ...(shown !== null ? [{ role: 'selected' as const, pct: shown }] : []),
      ...(typed !== null ? [{ role: 'typed' as const, pct: typed }] : []),
    ];
  }

  private queueCoverage(): void {
    if (this.coverageQueued) return;
    this.coverageQueued = requestAnimationFrame(() => {
      this.coverageQueued = 0;
      this.syncCoverage();
    });
  }

  /** The distances on the model, in the measure mode while the card they are set or shown in is open. */
  private syncCoverage(): void {
    const layer = this.coverageLayer, loaded = this.loaded, viewer = this.viewer;
    if (!layer || !loaded || !viewer) return;
    const items: CoverageItem[] = [];
    if (this.mode === 'measure' && this.display.coverage && !this.align) {
      const edge = this.sidebar.sectionOpen('edge-angle'), flake = this.sidebar.sectionOpen('flake');
      if (edge) items.push(...this.edgeCoverageItems());
      if (edge || flake) items.push(...this.flakeCoverageItems('epa'));
      if (flake) items.push(...this.flakeCoverageItems('bulb'));
    }
    layer.sync(items, loaded.offset, viewer.diagonal * 0.006);
  }

  private edgeCoverageItems(): CoverageItem[] {
    const size = this.specimenSizeS(), id = this.edgeCurveShown();
    const sections = id && !this.isHidden(id) ? this.edgeResults.get(id)?.sections : null;
    if (size === null || !sections) return [];
    const { closed, reach } = sections;
    return this.samplingRoles('edge').map(({ role, pct }) => {
      const d = distanceAt(size, pct)!;
      const { lines, strips } = reach >= d ? edgeCoverage(sections, d, role === 'selected' || role === 'typed' ? COVERAGE_ROWS : 0) : { lines: [], strips: null };
      return { role, pct, lines: lines.map((points) => ({ points, closed })), strips: (strips ?? []).map((rows) => ({ rows, closed })) };
    });
  }

  /** EPA's or the bulb angle's distances, along the section from its corner. */
  private flakeCoverageItems(kind: FlakeAngleKind): CoverageItem[] {
    const roles = this.samplingRoles(FLAKE_ANGLE_SAMPLING[kind]);
    const set = this.flakeAnglesAt({ epa: [], bulb: [], [kind]: roles.map((r) => r.pct) })?.[kind];
    const walk = this.flake?.walks?.[kind], o = this.loaded?.offset;
    if (!set || !walk || !o) return [];
    const local = (p: Vec3): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    const points = walk.map(local);
    const way: SectionWay = { points, along: arcLengths(points, false) };
    return roles.flatMap(({ role, pct }, i): CoverageItem[] => {
      const at = set.at[i], d = set.distances[i];
      if (!at || d === null) return [];
      const along = role === 'selected' || role === 'typed' ? wayWithin(way, d) : null;
      return [{ role, pct, lines: along ? [{ points: along, closed: false }] : [], wide: along ? [along] : [], dots: [local(at)] }];
    });
  }

  private scheduleRetouchAngles(): void {
    this.deriveSoon('retouchAngles', 60, () => this.updateRetouchAngles());
  }

  /** The retouch layers along the flake's edge (in slices): only of those whose curve, unit, pieces or layers changed; the last request wins. */
  private async updateRetouchAngles(): Promise<void> {
    const token = ++this.retouchToken;
    const base = this.measureBase, loaded = this.loaded, part = this.partition;
    if (!base || !loaded || !part) return;
    const st = this.store.state;
    const pieces = retouchLayerPieces(st.regions, this.seedComponent);
    const piecesKey = JSON.stringify([this.partitionVersion, [...pieces]]);
    // retouch layers are taken along a flake's edge: any other curve measured has none, whatever regions the file kept
    const curves = st.curves.filter((c) => takesWorkingEdges(c, st.specimen.type));
    let changed = false;
    for (const id of [...this.retouchResults.keys()]) {
      if (curves.some((c) => c.id === id)) continue;
      this.retouchResults.delete(id);
      changed = true;
    }
    const g = loaded.geometry;
    const candidates = bvhPlaneCandidates(g);
    for (const c of curves) {
      const line = this.lineOf(c);
      const key = JSON.stringify([line.points, line.closed, st.specimen.unit, piecesKey]);
      if (this.retouchResults.get(c.id)?.key === key) continue;
      const found = pieces.size
        ? await runSliced(retouchSectionsSteps({ positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset, points: line.points, closed: line.closed, unit: st.specimen.unit, meanEdge: base.meanEdge, candidates, pieceOfFace: part.region, pieces }))
        : null;
      if (token !== this.retouchToken || this.loaded !== loaded) return;
      this.retouchResults.set(c.id, { key, result: found?.result ?? null, sections: found?.sections ?? [], length: found?.length ?? 0 });
      changed = true;
    }
    this.scheduleRetouchIndices();
    if (!changed) return;
    this.sidebar.refresh('edge');
    this.syncAnnotations();
  }

  private scheduleRetouchIndices(): void {
    this.deriveSoon('retouchIndices', 60, () => this.updateRetouchIndices());
  }

  /** A flake's retouch indices (in slices), from the stations' sections: the mesh is not cut again; the last request wins. */
  private async updateRetouchIndices(): Promise<void> {
    const token = ++this.retouchIndexToken;
    const base = this.measureBase, loaded = this.loaded, part = this.partition, up = this.upper;
    const st = this.store.state;
    if (!this.isFlake() || !base || !loaded || !part || !up) {
      this.retouchIndex = null;
      this.retouchIndexKey = '';
      this.edgeDetails = null;
      return;
    }
    // the stations are not out yet, or not of the regions as they are now: there would seem to be none, and all the indices 0; asked for again once they are (`updateRetouchAngles`)
    if (this.due.has('regions') || this.due.has('retouchAngles')) return;
    const pieces = retouchLayerPieces(st.regions, this.seedComponent), faceOfPiece = facePieces(st.regions, this.upperComponent);
    const measured = st.curves.filter((c) => takesWorkingEdges(c, st.specimen.type));
    const settings = retouchSettingsOf(st.flake);
    const matrix = st.flake.axis?.matrix ?? null;
    const facesKey = JSON.stringify([this.upperCut?.key, [...faceOfPiece]]);
    const frameKey = JSON.stringify([settings.axis, settings.flip, matrix, st.specimen.frame?.matrix ?? null, facesKey]);
    const fitPct = st.sampling.retouch_fit_pct;
    const key = JSON.stringify([frameKey, st.specimen.unit, this.partitionVersion, [...pieces], measured.map((c) => [c.id, c.closed, this.retouchResults.get(c.id)?.key ?? null]), base.volume, fitPct]);
    if (key === this.retouchIndexKey) return;
    const g = loaded.geometry;
    const positions = g.getAttribute('position').array as Float32Array;
    const index = g.index!.array as Uint32Array;
    if (this.retouchFaces?.key !== facesKey) {
      const faces = await runSliced(faceOfTrianglesSteps(up.partition.region, faceOfPiece));
      if (token !== this.retouchIndexToken || this.loaded !== loaded) return;
      this.retouchFaces = { key: facesKey, faces };
    }
    const faceOf = this.retouchFaces.faces;
    if (this.retouchFrame?.key !== frameKey) {
      const longest = settings.axis === 'longest' || (settings.axis === 'auto' && !matrix);
      const morph = longest ? await this.morphOf(loaded) : null;
      if (token !== this.retouchIndexToken || this.loaded !== loaded) return;
      const frame = await runSliced(segmentFrameSteps({ positions, index, offset: loaded.offset, orientationSign: loaded.orientationSign, faceOf, settings, matrix, morph, specimenFrame: st.specimen.frame?.matrix ?? null }));
      const outline = frame.frame ? await runSliced(segmentOutlineSteps(positions, frame.frame)) : null;
      if (token !== this.retouchIndexToken || this.loaded !== loaded) return;
      this.retouchFrame = { key: frameKey, frame, outline };
    }
    const curves: RetouchCurve[] = measured.map((c) => {
      const r = this.retouchResults.get(c.id);
      return { curveId: c.id, closed: this.lineOf(c).closed, length: r?.length ?? 0, stations: r?.result?.stations ?? [], sections: r?.sections ?? [] };
    });
    const input: RetouchIndexInput = { positions, index, offset: loaded.offset, faceOf, pieceOfFace: part.region, pieces, curves, unit: st.specimen.unit, meanEdge: base.meanEdge, volume: base.volume, fitPct, frame: this.retouchFrame.frame, outline: this.retouchFrame.outline };
    const result = await runSliced(retouchIndexSteps(input));
    if (token !== this.retouchIndexToken || this.loaded !== loaded) return;
    this.retouchIndex = result;
    this.edgeDetails = null;
    this.retouchIndexKey = key;
    this.retouchPieces = pieces;
    // the row picked may have gone with a change
    if (this.planEdgeId && !this.workingEdgeDetails().some((d) => d.row.id === this.planEdgeId)) this.planEdgeId = null;
    this.updateRetouch();
    this.sidebar.refresh('retouch');
  }

  // ------------------------------------------------------------ the retouch mode

  /** Null also when it is still that of no retouch, all 0, and some is marked now. */
  retouchResult(): RetouchIndexResult | null {
    const waiting = this.due.has('regions') || this.due.has('retouchAngles') || this.due.has('retouchIndices');
    return waiting && !this.retouchPieces.size && this.store.state.regions.some((r) => r.type === 'retouch') ? null : this.retouchIndex;
  }

  /** The flake's edges measured that have stations. */
  private retouchCurves(): Curve[] {
    const st = this.store.state;
    return st.curves.filter((c) => takesWorkingEdges(c, st.specimen.type) && (this.edgeResults.get(c.id)?.result?.stations.length ?? 0) > 0);
  }

  /** Where the station goes by itself: the largest missing area of a curve (where Morales et al. took the section), else its middle. */
  private defaultStation(curveId?: string): { curveId: string; k: number } | null {
    const curves = this.retouchCurves();
    if (!curves.length) return null;
    let best: RetouchStationRow | null = null;
    for (const r of this.retouchIndex?.indices.stations ?? []) {
      if (r.filled !== false || (curveId && r.curveId !== curveId) || !curves.some((c) => c.id === r.curveId)) continue;
      if (!best || (r.removed_area ?? 0) > (best.removed_area ?? 0)) best = r;
    }
    if (best) return { curveId: best.curveId, k: best.station };
    const id = curveId ?? curves.find((c) => c.id === this.selection.id)?.id ?? curves[0].id;
    return { curveId: id, k: Math.floor((this.edgeResults.get(id)?.result?.stations.length ?? 1) / 2) };
  }

  /** The current station, kept valid. */
  private ensureStation(): { curveId: string; k: number } | null {
    const cur = this.retouchStation;
    const stations = cur ? this.edgeResults.get(cur.curveId)?.result?.stations : null;
    const ok = !!cur && !!stations && cur.k < stations.length && this.retouchCurves().some((c) => c.id === cur.curveId);
    if (!ok || this.stationAuto) this.retouchStation = this.defaultStation(ok && !this.stationAuto ? cur.curveId : undefined);
    return this.retouchStation;
  }

  retouchStationNow(): { curveId: string; station: number; position: number } | null {
    const s = this.retouchStation;
    const at = s ? this.edgeResults.get(s.curveId)?.result?.stations[s.k] : null;
    return s && at ? { curveId: s.curveId, station: s.k, position: at.position } : null;
  }

  moveRetouchStation(curveId: string, k: number): void {
    const n = this.edgeResults.get(curveId)?.result?.stations.length ?? 0;
    if (!n) return;
    this.stationAuto = false;
    this.retouchStation = { curveId, k: Math.max(0, Math.min(n - 1, k)) };
    this.queueStation();
  }

  moveRetouchPosition(curveId: string, position: number): void {
    const stations = this.edgeResults.get(curveId)?.result?.stations ?? [];
    let best = 0;
    stations.forEach((s, k) => {
      if (Math.abs(s.position - position) < Math.abs(stations[best].position - position)) best = k;
    });
    this.moveRetouchStation(curveId, best);
  }

  useRetouchCurve(curveId: string): void {
    this.stationAuto = false;
    this.retouchStation = this.defaultStation(curveId);
    this.queueStation();
  }

  /** ← / →: round a closed curve; an open one stops at its ends. */
  private stepStation(step: number): void {
    const s = this.ensureStation();
    const c = s ? this.store.curve(s.curveId) : null;
    const n = s ? (this.edgeResults.get(s.curveId)?.result?.stations.length ?? 0) : 0;
    if (!s || !c || !n) return;
    this.moveRetouchStation(s.curveId, this.lineOf(c).closed ? ((s.k + step) % n + n) % n : s.k + step);
  }

  /** A press in the view: to the station nearest it, if one is near; held, along the curve it is on. */
  private placeStation(x: number, y: number, following: boolean): boolean {
    const viewer = this.viewer;
    if (!viewer) return false;
    const current = this.retouchStation?.curveId;
    const curves = following ? this.retouchCurves().filter((c) => c.id === current) : this.retouchCurves();
    let best: { curveId: string; k: number } | null = null, least = Infinity;
    for (const c of curves) {
      this.edgeResults.get(c.id)?.result?.stations.forEach((s, k) => {
        if (!s.point) return;
        const q = viewer.project(new THREE.Vector3(s.point[0], s.point[1], s.point[2]));
        const d = Math.hypot(q.x - x, q.y - y);
        if (q.visible && d < least) {
          least = d;
          best = { curveId: c.id, k };
        }
      });
    }
    if (!best || (!following && least > STATION_REACH_PX)) return false;
    const { curveId, k } = best as { curveId: string; k: number };
    this.moveRetouchStation(curveId, k);
    return true;
  }

  /** Draw the station's views at most once a frame. */
  private queueStation(): void {
    if (this.stationQueued) return;
    this.stationQueued = requestAnimationFrame(() => {
      this.stationQueued = 0;
      this.syncStation();
    });
  }

  /** The section of a station: the one kept where there is retouch, else cut now. */
  private stationSection(curveId: string, k: number): StationSection | null {
    const kept = this.retouchResults.get(curveId)?.sections[k];
    if (kept) return kept;
    const c = this.store.curve(curveId), loaded = this.loaded, base = this.measureBase, part = this.partition;
    if (!c || !loaded || !base || !part) return null;
    const key = JSON.stringify([curveId, k, this.partitionVersion, this.edgeResults.get(curveId)?.key]);
    if (this.stationCache?.key === key) return this.stationCache.section;
    const g = loaded.geometry;
    const line = this.lineOf(c);
    const section = sectionAtStation({ positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset, points: line.points, closed: line.closed, unit: this.store.state.specimen.unit, meanEdge: base.meanEdge, candidates: bvhPlaneCandidates(g), pieceOfFace: part.region, pieces: this.retouchPieces }, k);
    this.stationCache = { key, section };
    return section;
  }

  private stationDetail(curveId: string, k: number): RetouchStationDetail | null {
    return this.retouchIndex?.details.find((d) => d.curveId === curveId && d.station === k) ?? null;
  }

  /** The section panel's drawing of the current station; `typed` (% of S): with where a line fitted to that length would lie. */
  private stationModel(typed: number | null = null): SectionModel | null {
    const s = this.retouchStation, part = this.partition, base = this.measureBase;
    const sec = s ? this.stationSection(s.curveId, s.k) : null;
    if (!s || !sec || !part || !base) return null;
    const faceOf = this.retouchFaces?.faces ?? new Uint8Array(part.region.length);
    const faces = stationFaces(sec, faceOf, part.region, this.retouchPieces, base.meanEdge);
    const layer = this.retouchSeries.startsWith('L') ? Number(this.retouchSeries.slice(1)) : null;
    const w = typed === null ? null : distanceAt(this.specimenSizeS(), typed);
    return sectionModel(sec, this.stationDetail(s.curveId, s.k), faces, layer, w === null ? null : stationFits(sec, faceOf, part.region, this.retouchPieces, base.meanEdge, w));
  }

  /** The readings under the section; what is empty says why. */
  private sectionReadings(): SectionReading[] {
    const s = this.retouchStation;
    const u = this.store.state.specimen.unit;
    const row = s ? (this.retouchIndex?.indices.stations.find((r) => r.curveId === s.curveId && r.station === s.k) ?? null) : null;
    const detail = s ? this.stationDetail(s.curveId, s.k) : null;
    const point = s ? this.edgeResults.get(s.curveId)?.result?.stations[s.k]?.point : null;
    const noStation = point ? 'no_retouch_on_edge' : 'section_misses_curve';
    const entry = (id: string, label: string, kind: Quantity, v: number | null | undefined, why: string | null, note?: string): SectionReading => ({ id: `retouch-read-${id}`, label: t(label), value: fmtQuantity(kind, v, u), unit: quantityUnit(kind, u), why: v === null || v === undefined ? reasonText(this, `retouch.empty.${why ?? noStation}`) : null, note });
    const surface = detail?.reason ?? null;
    const giur = detail?.giurReason ?? null;
    const faces = row && row.depth_dorsal === null ? 'no_faces' : null;
    return [
      entry('area', 'retouch.read.area', 'area', row?.removed_area, surface, row?.filled ? t('retouch.filled') : undefined),
      entry('angle', 'retouch.read.angle', 'angle', row?.original_angle_deg, surface),
      entry('recession', 'retouch.read.recession', 'length', row?.recession, surface),
      entry('depth-dorsal', 'retouch.read.depthDorsal', 'length', row?.depth_dorsal, faces),
      entry('depth-ventral', 'retouch.read.depthVentral', 'length', row?.depth_ventral, faces),
      entry('t', 'retouch.read.t', 'length', row?.retouch_height, giur),
      entry('T', 'retouch.read.T', 'length', row?.thickness, giur),
      entry('ratio', 'retouch.read.ratio', 'ratio', row?.giur, giur),
    ];
  }

  /** The current station, everywhere it shows. */
  private syncStation(): void {
    const panel = this.sectionPanel, loaded = this.loaded, layer = this.retouchLayer;
    if (!panel || !loaded || !layer || !this.retouching()) return;
    const s = this.retouchStation;
    const st = this.store.state;
    const curves = this.retouchCurves();
    const edge = s ? this.edgeResults.get(s.curveId)?.result : null;
    const at = s ? edge?.stations[s.k] : null;
    const mm = mmPerUnit(st.specimen.unit);
    panel.set(
      s && edge && at
        ? {
            curves: curves.map((c) => ({ id: c.id, label: c.label })),
            curveId: s.curveId,
            station: s.k,
            count: edge.stations.length,
            position: `${fmtSampling(at.position, st.specimen.unit, 1)} / ${fmtSampling(edge.length, st.specimen.unit, 1)}${st.specimen.unit ? ` ${st.specimen.unit}` : ''}`,
            edge: this.workingEdgeAt(s.curveId, at.position),
            model: this.stationModel(this.fitTyped),
            unit: mm !== null ? st.specimen.unit : null,
            minWidth: 5 / (mm ?? 1),
            readings: this.sectionReadings(),
          }
        : null,
    );
    // on the model: the section's line and the point on the edge
    const sec = s ? this.stationSection(s.curveId, s.k) : null;
    if (sec && s) {
      const chain = sec.closed ? sec.ways[0].points : [...sec.ways[1].points.slice(1).reverse(), ...sec.ways[0].points];
      layer.syncStation(`${s.curveId}|${s.k}|${this.partitionVersion}|${this.edgeResults.get(s.curveId)?.key}`, [chain], sec.A, loaded.offset);
    } else layer.syncStation('none', [], null, loaded.offset);
    const frame = this.retouchFrame?.frame.frame;
    this.planPanel?.moveStation(at?.point && frame ? onPlan(frame, [at.point[0] - loaded.offset[0], at.point[1] - loaded.offset[1], at.point[2] - loaded.offset[2]]) : null, s?.k ?? 0);
    // another curve: its colours
    if ((s?.curveId ?? null) !== this.edgeColorCurve) this.syncAnnotations();
    this.sidebar.refresh('station');
  }

  private retouching(): boolean {
    return this.mode === 'retouch' && this.isFlake() && this.hasMesh();
  }

  retouchPanelShown(which: 'section' | 'plan'): boolean {
    const set = which === 'section' ? this.display.retouchSection : this.display.retouchPlan;
    // without a retouch region there is nothing in them: they open only when asked for
    return set && (this.retouchPanelAsked[which] || this.store.state.regions.some((r) => r.type === 'retouch'));
  }

  /** Show or hide what the retouch mode shows, and draw it. */
  private updateRetouch(): void {
    const on = this.retouching();
    const wasSection = !!this.sectionEl && !this.sectionEl.hidden, wasPlan = !!this.planEl && !this.planEl.hidden;
    if (this.sectionEl) this.sectionEl.hidden = !on || !this.retouchPanelShown('section');
    if (this.planEl) this.planEl.hidden = !on || !this.retouchPanelShown('plan');
    if (!on) {
      this.retouchLayer?.clear();
      return;
    }
    if (!wasSection) this.sectionFit?.();
    if (!wasPlan) this.planFit?.();
    this.ensureStation();
    this.syncStation();
    this.drawPlan();
    this.syncRetouchEdge();
    void this.updateRetouchExtras();
  }

  /** The original edge on the model: the stations' A0, broken where a station has none of its own. */
  private syncRetouchEdge(): void {
    const layer = this.retouchLayer, loaded = this.loaded;
    if (!layer || !loaded) return;
    if (!this.display.retouchEdge) {
      layer.syncEdge('off', [], loaded.offset);
      return;
    }
    const chains: Vec3[][] = [];
    for (const c of this.retouchCurves()) {
      const stations = this.edgeResults.get(c.id)?.result?.stations ?? [];
      const of = new Map(this.retouchIndex?.details.filter((d) => d.curveId === c.id && d.surface).map((d) => [d.station, d.surface!.A0]));
      const own: Vec3[][] = [];
      let run: Vec3[] = [];
      stations.forEach((_, k) => {
        const p = of.get(k);
        if (p) run.push(p);
        else if (run.length) {
          own.push(run);
          run = [];
        }
      });
      if (run.length) own.push(run);
      // round a closed curve, the last run goes on into the first
      if (this.lineOf(c).closed && of.has(0) && of.has(stations.length - 1)) {
        if (own.length === 1) own[0] = [...own[0], own[0][0]];
        else own[0] = [...own.pop()!, ...own[0]];
      }
      chains.push(...own);
    }
    layer.syncEdge(this.retouchIndexKey, chains, loaded.offset);
  }

  /** What the mode draws from the frame and the regions, each in slices and only when what it depends on changed. */
  private async updateRetouchExtras(): Promise<void> {
    const token = ++this.retouchExtrasToken;
    const fr = this.retouchFrame, part = this.partition, faces = this.retouchFaces, loaded = this.loaded, layer = this.retouchLayer;
    if (!this.retouching() || !loaded || !layer) return;
    const g = loaded.geometry;
    const positions = g.getAttribute('position').array as Float32Array, index = g.index!.array as Uint32Array;
    const frame = fr?.frame.frame, outline = fr?.outline;
    if (fr && frame && outline && part && faces) {
      const loopsKey = JSON.stringify([fr.key, this.partitionVersion, [...this.retouchPieces]]);
      if (this.planLoops?.key !== loopsKey) {
        const loops = await runSliced(planRegionsSteps({ positions, index, faceOf: faces.faces, pieceOfFace: part.region, pieces: this.retouchPieces, frame }));
        if (token !== this.retouchExtrasToken || this.loaded !== loaded) return;
        this.planLoops = { key: loopsKey, loops };
        this.drawPlan();
      }
      if (this.display.retouchLines && this.segmentLines?.key !== fr.key) {
        const lines = await runSliced(segmentLinesSteps({ positions, index, faceOf: faces.faces, frame, outline: drawnOutline(outline) }));
        if (token !== this.retouchExtrasToken || this.loaded !== loaded) return;
        this.segmentLines = { key: fr.key, lines };
      }
    }
    const shown = this.display.retouchLines && frame && this.segmentLines?.key === fr?.key ? this.segmentLines : null;
    layer.syncSegments(shown ? shown.key : 'off', shown?.lines ?? null, loaded.offset);
  }

  fitLengthInfo(pct: number): DistanceInfo {
    return this.distanceInfo(pct);
  }

  typeFitPct(pct: number | null): void {
    if (pct === this.fitTyped) return;
    this.fitTyped = pct;
    // what is being looked at stays while the length changes
    if (pct !== null) this.stationAuto = false;
    this.queueStation();
  }

  private planContent(): { shape: PlanShape; loops: PlanLoops[]; station: { at: P2; index: number } | null; longest: RetouchIndexResult['longest']; edge: { label: string; points: P2[] } | null; highlight: number | null; tag: string; unit: string | null } | null {
    const fr = this.retouchFrame, frame = fr?.frame.frame, loaded = this.loaded;
    if (!fr || !frame || !fr.outline || !loaded) return null;
    if (this.planShapeOf?.key !== fr.key) this.planShapeOf = { key: fr.key, shape: planShape(drawnOutline(fr.outline)) };
    const s = this.retouchStation;
    const point = s ? this.edgeResults.get(s.curveId)?.result?.stations[s.k]?.point : null;
    const o = loaded.offset;
    // a working edge picked: its own chord instead of that of the longest retouched stretch
    const picked = this.planEdgeId ? this.workingEdgeDetails().find((d) => d.row.id === this.planEdgeId) ?? null : null;
    return {
      shape: this.planShapeOf.shape,
      loops: this.planLoops?.loops ?? [],
      station: point && s ? { at: onPlan(frame, [point[0] - o[0], point[1] - o[1], point[2] - o[2]]), index: s.k } : null,
      longest: picked ? picked.chord : (this.retouchIndex?.longest ?? null),
      edge: picked ? { label: picked.row.label || (this.store.curve(picked.row.curveId)?.label ?? ''), points: picked.plan } : null,
      highlight: this.planMarked,
      tag: t(`retouch.axis.${frame.kind}`),
      unit: mmPerUnit(this.store.state.specimen.unit) !== null ? this.store.state.specimen.unit : null,
    };
  }

  private drawPlan(): void {
    const panel = this.planPanel;
    if (!panel || !this.retouching()) return;
    const settings = retouchSettingsOf(this.store.state.flake);
    const fr = this.retouchFrame;
    panel.setControls(settings.axis, fr?.frame.frame?.kind === 'longest');
    panel.set(this.planContent(), this.planFace, fr?.frame.reason ? t(`retouch.empty.${fr.frame.reason}`) : null);
  }

  focusPlanSegment(segment: number): void {
    this.planMarked = this.planMarked === segment ? null : segment;
    this.planFace = segment > 8 ? 'ventral' : 'dorsal';
    this.drawPlan();
    this.sidebar.refresh('retouch');
  }

  planMark(): number | null {
    return this.planMarked;
  }

  focusRetouchSegment(i: number): void {
    const r = this.retouchIndex;
    const row = r?.indices.segments[i], stations = r?.segmentStations[i];
    if (!row || !stations?.length) return;
    this.moveRetouchStation(row.curveId, stations[Math.floor(stations.length / 2)]);
    this.selection.set(row.region);
  }

  setRetouchMethod(method: EdgeChartMethod): void {
    this.retouchMethod = method;
    this.syncEdgeColors();
    this.syncAnnotations();
    this.sidebar.refresh('edge');
  }

  setRetouchSeries(series: string): void {
    this.retouchSeries = series;
    // the edge's colours, and the layer shown on the section
    this.syncEdgeColors();
    this.syncAnnotations();
    this.syncStation();
    this.sidebar.refresh('edge');
  }

  /** The two preview panels; built again in another language. */
  private buildRetouchPanels(): void {
    const section = new RetouchSectionPanel();
    section.onStation = (k) => {
      const s = this.retouchStation;
      if (s) this.moveRetouchStation(s.curveId, k);
    };
    section.onCurve = (id) => this.useRetouchCurve(id);
    section.onExport = (f) => void this.exportRetouchFigure('section', f);
    const sectionFrame = floatingPanel({ id: 'retouch-section', title: t('retouch.section'), pref: 'retouchSectionPanel', area: this.viewportEl, extras: section.extras, resizable: true, onClose: () => this.setDisplay((d) => (d.retouchSection = false), 'retouch') });
    sectionFrame.body.append(section.el);
    if (this.sectionEl) this.sectionEl.replaceWith(sectionFrame.el);
    else this.viewportEl.append(sectionFrame.el);
    this.sectionEl = sectionFrame.el;
    this.sectionFit = sectionFrame.fit;
    this.sectionPanel = section;

    const plan = new RetouchPlanPanel();
    plan.onFace = (f) => {
      this.planFace = f;
      if (this.planMarked !== null && this.planMarked > 8 !== (f === 'ventral')) this.planMarked = null;
      this.drawPlan();
      this.sidebar.refresh('retouch');
    };
    plan.onAxis = (a) => setRetouchAxis(this.store, a as RetouchAxisChoice);
    plan.onFlip = () => setRetouchFlip(this.store, !retouchSettingsOf(this.store.state.flake).flip);
    plan.onExport = (f) => void this.exportRetouchFigure('plan', f);
    plan.onPick = (at, reach) => this.pickOnPlan(at, reach);
    const planFrame = floatingPanel({ id: 'retouch-plan', title: t('retouch.plan'), pref: 'retouchPlanPanel', area: this.viewportEl, extras: plan.extras, resizable: true, onClose: () => this.setDisplay((d) => (d.retouchPlan = false), 'retouch') });
    planFrame.body.append(plan.el);
    if (this.planEl) this.planEl.replaceWith(planFrame.el);
    else this.viewportEl.append(planFrame.el);
    this.planEl = planFrame.el;
    this.planFit = planFrame.fit;
    this.planPanel = plan;
    this.updateRetouch();
  }

  /** A press on the plan, near the outline: to the nearest station. */
  private pickOnPlan(at: P2, reach: number): void {
    const frame = this.retouchFrame?.frame.frame, loaded = this.loaded;
    if (!frame || !loaded) return;
    const o = loaded.offset;
    let best: { curveId: string; k: number } | null = null, least = reach;
    for (const c of this.retouchCurves()) {
      this.edgeResults.get(c.id)?.result?.stations.forEach((s, k) => {
        if (!s.point) return;
        const q = onPlan(frame, [s.point[0] - o[0], s.point[1] - o[1], s.point[2] - o[2]]);
        const d = Math.hypot(q[0] - at[0], q[1] - at[1]);
        if (d < least) {
          least = d;
          best = { curveId: c.id, k };
        }
      });
    }
    if (best) this.moveRetouchStation((best as { curveId: string }).curveId, (best as { k: number }).k);
  }

  /** A preview for a publication: the light colours on the figures' background, to the figure's scale where the unit is stated. */
  private retouchPrint(kind: 'section' | 'plan'): { drawing: Drawing; name: string } | null {
    const palette = { ...PRINT_PALETTE, background: figureBackgroundColor(this.figure.background) };
    const st = this.store.state;
    const mm = mmPerUnit(st.specimen.unit);
    const pxPerUnit = mm !== null ? mm * this.figure.scale * PX_PER_MM : undefined;
    const unit = mm !== null ? st.specimen.unit : null;
    const panelBox = (kind === 'section' ? this.sectionEl : this.planEl)?.querySelector<SVGElement>('svg')?.getBoundingClientRect();
    const width = panelBox?.width || 420, height = panelBox?.height || 300;
    if (kind === 'section') {
      const s = this.retouchStation, model = this.stationModel();
      const at = s ? this.edgeResults.get(s.curveId)?.result?.stations[s.k] : null;
      const curve = s ? this.store.curve(s.curveId) : null;
      if (!s || !model || !at || !curve) return null;
      const place = Math.round(at.position * (mm ?? 1) * 10) / 10;
      return { drawing: sectionDrawing(model, { palette, whole: this.sectionPanel?.whole ?? false, minWidth: 5 / (mm ?? 1), unit, width, height, pxPerUnit }), name: `${this.stem()}_retouch_section_${curve.label}_${place}` };
    }
    const c = this.planContent();
    return c ? { drawing: planDrawing({ ...c, face: this.planFace, palette, unit, width, height, pxPerUnit }), name: `${this.stem()}_retouch_plan_${this.planFace}` } : null;
  }

  private async exportRetouchFigure(kind: 'section' | 'plan', format: 'svg' | 'png'): Promise<void> {
    const print = this.retouchPrint(kind);
    if (!print) return;
    const name = `${print.name}.${format}`;
    try {
      if (format === 'svg') await this.save(name, svgFile(print.drawing, `retouch-${kind}`), 'image/svg+xml');
      else {
        const outcome = await saveFile(name, await drawingPng(print.drawing, `retouch-${kind}`, this.figure.dpi), 'image/png');
        if (outcome === 'saved') this.feedback.toast(t('toast.saved', { name }));
      }
    } catch (e) {
      this.feedback.toast((e as Error).message, 'error');
    }
  }

  /** The curves' retouch layers as the derived results hold them. */
  private retouchAngleCurves(): Array<RetouchAngleResult & { curveId: string }> {
    return this.store.state.curves.flatMap((c) => {
      const r = this.retouchAngleResult(c.id);
      return r ? [{ curveId: c.id, ...r }] : [];
    });
  }

  /** The values a curve is coloured by, at its stations: a distance or a layer in the method shown. */
  private edgeColorStations(c: Curve, r: EdgeAngleResult): Array<{ position: number; point: Vec3 | null; value: number | null }> {
    // the distance shown (none: no colours but a layer's)
    const pick = this.samplingPick('edge');
    const d = pick === null ? -1 : r.pcts.indexOf(pick);
    if (this.mode === 'retouch') {
      const retouch = this.retouchAngleResult(c.id);
      const m = this.retouchMethod === 'layer_face' && !retouch ? 'three_points' : this.retouchMethod;
      const layers = retouch?.stations.flatMap((s) => s.stretches.map((x) => x.layer)) ?? [];
      const chosen = this.retouchSeries.startsWith('L') ? Number(this.retouchSeries.slice(1)) : null;
      // no line chosen, or one that is not there: the distance shown, or (of layer faces) the layer nearest the edge
      const layer = chosen !== null && layers.includes(chosen) ? chosen : m === 'layer_face' ? Math.min(...layers) : null;
      if (layer !== null) return r.stations.map((s, k) => ({ position: s.position, point: s.point, value: retouch?.stations[k]?.stretches.find((x) => x.layer === layer)?.[m] ?? null }));
      return r.stations.map((s) => ({ position: s.position, point: s.point, value: m === 'layer_face' ? null : (s[m][d] ?? null) }));
    }
    return r.stations.map((s) => ({ position: s.position, point: s.point, value: s[this.edgeMethod][d] ?? null }));
  }

  /** The method a flake's card shows the EPA and the bulb angle by (both are exported). */
  setEpaMethod(method: EpaMethod): void {
    this.epaMethod = method;
    writePref('epaMethod', method);
    // (what is fixed of the other method's rows goes with them)
    if (this.hintPinned && /^(epa|bulb):/.test(this.hintPinned)) this.unpinHint();
    this.sidebar.refresh('flake');
  }

  setEdgeMethod(method: EdgeAngleMethod): void {
    this.edgeMethod = method;
    writePref('edgeMethod', method);
    if (method !== 'surface_average' && this.hintPinned?.startsWith('edgesfa:')) this.unpinHint();
    this.syncEdgeColors();
    this.syncAnnotations();
    this.sidebar.refresh('edge');
    this.updateEdgeViews();
  }

  private scheduleEdgeAngles(): void {
    this.deriveSoon('edgeAngles', 40, () => this.updateEdgeAngles());
  }

  private edgeInput(c: Curve): EdgeCurveInput | null {
    const base = this.measureBase, loaded = this.loaded;
    if (!base || !loaded) return null;
    const g = loaded.geometry, line = this.lineOf(c);
    return { positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset, points: line.points, closed: line.closed, unit: this.store.state.specimen.unit, meanEdge: base.meanEdge, candidates: bvhPlaneCandidates(g) };
  }

  /** How far the sections have to go: for every distance there is, the sweep's and the one being typed, and some room besides. */
  private edgeReach(): number {
    const size = this.specimenSizeS(), mm = mmPerUnit(this.store.state.specimen.unit);
    if (size === null || mm === null) return 0;
    const typed = this.samplingTyped.edge;
    return Math.max(distanceAt(size, SECTION_ROOM_PCT)!, SECTION_PAST * reachFor([...allPcts(this.store.state.sampling.edge), ...(typed === null ? [] : [typed])].map((p) => distanceAt(size, p)!), mm));
  }

  private shortestReach(): number {
    let least = Infinity;
    for (const e of this.edgeResults.values()) if (e.sections) least = Math.min(least, e.sections.reach);
    return least;
  }

  /** The distances there are now, of those computed. */
  private pickEdgeAngles(e: EdgeAngleEntry): void {
    const known = this.store.state.sampling.edge.values.filter((v) => e.parts.some((r) => r.pcts.includes(v)));
    e.result = pickPcts(e.parts, known);
  }

  /**
   * The edge angles of the curves measured (in slices): a curve that changed is cut anew; of the others only the distances not computed yet are,
   * on the sections there are (cut again when they end too soon: the angles do not depend on how far they go). The last request wins.
   */
  private async updateEdgeAngles(): Promise<void> {
    const token = ++this.edgeToken;
    const base = this.measureBase, loaded = this.loaded;
    if (!base || !loaded) return;
    const st = this.store.state;
    // (the distances along with how far the sections go for them: one added while they are being cut may lie past their ends, and is for the request it made)
    const size = this.specimenSizeS(), reach = this.edgeReach(), values = [...st.sampling.edge.values];
    const curves = st.curves.filter((c) => measuresEdgeAngle(c, st.specimen.type));
    for (const id of [...this.edgeResults.keys()]) if (!curves.some((c) => c.id === id)) this.edgeResults.delete(id);
    const stale = () => token !== this.edgeToken || this.loaded !== loaded;
    for (const c of curves) {
      const input = this.edgeInput(c)!;
      const key = JSON.stringify([input.points, input.closed, input.unit]);
      const old = this.edgeResults.get(c.id);
      const entry: EdgeAngleEntry = old?.key === key ? old : { key, sections: null, parts: [], result: null };
      if (entry !== old || (entry.sections && entry.sections.reach < reach)) {
        const sections = await runSliced(edgeSectionsSteps(input, reach));
        if (stale()) return;
        entry.sections = sections;
      }
      const missing = values.filter((v) => !entry.parts.some((r) => r.pcts.includes(v)));
      if (entry.sections && (missing.length || !entry.parts.length)) {
        const part = await runSliced(edgeAnglesOnSteps({ ...input, size, pcts: missing }, entry.sections));
        if (stale()) return;
        entry.parts.push(part);
      }
      this.pickEdgeAngles(entry);
      this.edgeResults.set(c.id, entry);
    }
    this.edgeDetails = null;
    this.sidebar.refresh('edge');
    this.syncAnnotations();
    this.updateRetouch();
    this.queueCoverage();
    this.updateEdgeViews();
    this.refreshHint();
  }

  // ------------------------------------------------------------ waviness and roughness

  /** Measure them again shortly: nothing but the curves and the mesh counts, neither the unit nor the distances. */
  private scheduleSinuosity(): void {
    this.deriveSoon('edgeSinuosity', 40, () => this.updateSinuosity());
  }

  /** An edge as it was found on the mesh; undefined while it is not found, as its curves are now. */
  private edgeOnMesh(ring: EdgeRing): EdgeOnMesh | RingFailure | null | undefined {
    const e = this.edgesOnMesh.get(ring.id);
    return e && sameLine(e.ring, ring) ? e.found : undefined;
  }

  /** Find on the mesh (in slices) the edges that are measured, and those of open curves that a symmetry reference goes by, where a line changed; with their waviness and roughness. The last request wins. */
  private async updateSinuosity(): Promise<void> {
    const token = ++this.sinuosityToken, loaded = this.loaded;
    if (!loaded) return;
    const st = this.store.state, g = loaded.geometry;
    const mesh = { positions: g.getAttribute('position').array, normals: g.getAttribute('normal').array, offset: loaded.offset };
    const parting = partingRings(st), rings = [...measuredRings(st), ...parting];
    for (const id of [...this.edgesOnMesh.keys()]) if (!rings.some((r) => r.id === id)) this.edgesOnMesh.delete(id);
    for (const ring of rings) {
      if (this.edgeOnMesh(ring) !== undefined) continue;
      const found = await runSliced(edgeOnMeshSteps(ring, mesh));
      if (token !== this.sinuosityToken || this.loaded !== loaded) return;
      this.edgesOnMesh.set(ring.id, { ring, found, result: edgeSinuosity(found, ring.closed) });
    }
    this.sidebar.refresh('sinuosity');
    // (the references that waited for their ring)
    if (parting.length) this.updateSymmetry();
    this.refreshHint();
  }

  /** The edges' waviness and roughness as the derived results hold them. */
  private edgeSinuosityRings(): RingSinuosity[] {
    return measuredRings(this.store.state).flatMap(({ id }) => {
      const e = this.edgesOnMesh.get(id);
      return e ? [{ curveIds: e.ring.curves.map((c) => c.id), ...e.result }] : [];
    });
  }

  // ------------------------------------------------------------ working edges

  workingEdgeDetails(): WorkingEdgeDetail[] {
    if (this.edgeDetails) return this.edgeDetails;
    const st = this.store.state;
    // a flake's working edges, on its edge; a core or a generic specimen has its curves measured as wholes (rows of working_edges.csv), and its working edges stay in the file unused
    const flake = this.isFlake();
    const curves = st.curves.filter((c) => (flake ? takesWorkingEdges : measuresEdgeAngle)(c, st.specimen.type)).map((c) => ({ id: c.id, ...this.lineOf(c), stations: this.edgeResults.get(c.id)?.result?.stations ?? [] }));
    this.edgeDetails = workingEdgeDetails({ curves, edges: flake ? st.workingEdges : [], unit: st.specimen.unit, retouch: flake ? this.retouchIndex : null, volume: this.measureBase?.volume ?? null });
    return this.edgeDetails;
  }

  workingEdgesOn(curveId: string): Array<{ id: string; label: string; from: number; to: number; color: string }> {
    const st = this.store.state;
    const c = this.store.curve(curveId);
    const own = c && takesWorkingEdges(c, st.specimen.type) ? st.workingEdges.filter((e) => e.curveId === curveId) : [];
    if (!c || !own.length) return [];
    return placedEdges(edgeAxis(this.lineOf(c), st.specimen.unit), own).map((p) => ({ id: p.edge.id, label: p.edge.label, from: p.range.from, to: p.range.to, color: workingEdgeColor(p.edge.label) }));
  }

  workingEdgeAt(curveId: string, position: number): string {
    const st = this.store.state;
    const c = this.store.curve(curveId);
    const own = c && takesWorkingEdges(c, st.specimen.type) ? st.workingEdges.filter((e) => e.curveId === curveId) : [];
    if (!c || !own.length) return '';
    const axis = edgeAxis(this.lineOf(c), st.specimen.unit);
    const placed = placedEdges(axis, own);
    return placed[ownerAt(placed, position, axis.length)]?.edge.label ?? '';
  }

  /** Says why a working edge could not be made or changed. */
  private refuseEdge(r: WorkingEdgeRefusal): void {
    const text = r.reason === 'overlap' ? t('edges.refused.overlap', { with: r.with }) : r.reason === 'short' ? t('edges.refused.short', { min: WORKING_EDGE_MIN_MM }) : t('edges.refused.notMeasured');
    this.feedback.toast(text, 'warn');
  }

  /** The flake's edge under the cursor and the point on it; near an end of a working edge, that very point, so that the two can share it. */
  private edgePlaceAt(x: number, y: number, curveId: string | null): EdgePlace | null {
    const curves = this.curves, viewer = this.viewer;
    if (!curves || !viewer) return null;
    const st = this.store.state;
    const ids = st.curves.filter((c) => takesWorkingEdges(c, st.specimen.type) && (!curveId || c.id === curveId)).map((c) => c.id);
    const near = curves.pickAmong(new Set(ids), x, y, EDGE_PICK_PX);
    if (!near) return null;
    const c = this.store.curve(near.id)!;
    for (const e of this.store.state.workingEdges) {
      if (e.curveId !== near.id) continue;
      for (const p of [e.start, e.end]) {
        const s = viewer.project(new THREE.Vector3(p[0], p[1], p[2]));
        if (s.visible && Math.hypot(s.x - x, s.y - y) <= EDGE_SNAP_PX) return { curveId: near.id, point: p };
      }
    }
    return { curveId: near.id, point: pointOnCurve(this.lineOf(c), near.point) };
  }

  /** The curve under the cursor comes forward; a first point and the stretch so far are shown. */
  private previewEdge(first: EdgePlace | null, over: EdgePlace | null): void {
    const layer = this.workingEdgeLayer, curves = this.curves;
    if (!layer || !curves) return;
    curves.setHoverItem(over?.curveId ?? null);
    const n = this.store.state.nextWorkingEdgeNumber;
    const color = workingEdgeColor(`E${n}`);
    const c = first ? this.store.curve(first.curveId) : undefined;
    const stretch = c && first && over ? curveStretch(this.lineOf(c), first.point, over.point) : null;
    layer.setDraft(stretch, color, [first?.point, over?.point].filter((p): p is Vec3 => !!p));
  }

  private placeWorkingEdge(curveId: string, start: Vec3, end: Vec3): void {
    const out = addWorkingEdge(this.store, { curveId, start, end });
    if (out.refused) this.refuseEdge(out.refused);
    else this.selection.set(out.edge.id);
  }

  /** An end is dragged: along its curve, and no further than it may go. */
  private dragEdgeEnd(end: EdgeEnd, x: number, y: number): void {
    const st = this.store.state;
    const e = this.store.workingEdge(end.id);
    const c = e ? this.store.curve(e.curveId) : undefined;
    const to = c ? this.curves?.nearestPointOn(c.id, x, y) : null;
    if (!e || !c || !to) return;
    const line = this.lineOf(c);
    const point = clampedEnd(line, edgeAxis(line, st.specimen.unit), e, end.which, st.workingEdges.filter((o) => o.curveId === c.id && o.id !== e.id), to);
    this.edgeDrag = { ...end, point };
    this.syncWorkingEdges();
  }

  private finishEdgeDrag(commit: boolean): void {
    const d = this.edgeDrag;
    this.edgeDrag = null;
    if (commit && d) {
      const out = updateWorkingEdge(this.store, d.id, { [d.which]: d.point });
      if (out?.refused) this.refuseEdge(out.refused);
    }
    this.syncWorkingEdges();
  }

  /** The working edges on the model: bands where they are worked on, ticks where the curves show what is measured. */
  private syncWorkingEdges(): void {
    const layer = this.workingEdgeLayer, loaded = this.loaded;
    if (!layer) return;
    const st = this.store.state;
    if (!loaded || !this.isFlake() || (this.mode !== 'annotate' && this.mode !== 'measure' && this.mode !== 'retouch')) {
      layer.sync([], true, false, false, loaded?.offset ?? [0, 0, 0], [0, 0, 0]);
      return;
    }
    const drawn = st.workingEdges.flatMap((e): DrawnEdge[] => {
      const c = this.store.curve(e.curveId);
      // hidden, or on a curve hidden
      if (!c || this.isHidden(e.id) || this.isHidden(c.id)) return [];
      const line = this.lineOf(c);
      // on the curve as it is now: it may have changed since
      const start = pointOnCurve(line, this.edgeDrag?.id === e.id && this.edgeDrag.which === 'start' ? this.edgeDrag.point : e.start);
      const end = pointOnCurve(line, this.edgeDrag?.id === e.id && this.edgeDrag.which === 'end' ? this.edgeDrag.point : e.end);
      return [{ id: e.id, label: e.label, version: `${c.modifiedAt}|${line.points.length}`, stretch: curveStretch(line, start, end), start, end, selected: e.id === this.selection.id }];
    });
    const mesh = st.mesh;
    const centre: Vec3 = mesh ? [(mesh.bboxMin[0] + mesh.bboxMax[0]) / 2, (mesh.bboxMin[1] + mesh.bboxMax[1]) / 2, (mesh.bboxMin[2] + mesh.bboxMax[2]) / 2] : [0, 0, 0];
    layer.sync(drawn, this.mode === 'annotate', this.mode === 'annotate' && this.tools?.activeId === 'select', this.display.arrows.labels, loaded.offset, centre);
  }

  generateWorkingEdges(): void {
    const curves = [...this.retouchResults.entries()].flatMap(([curveId, r]) => (r.result ? [{ curveId, stations: r.result.stations }] : []));
    const made = generateWorkingEdges(this.store, curves);
    this.feedback.toast(made ? t('edges.made', { n: made }) : t('edges.none'), made ? 'info' : 'warn');
  }

  otherEdgeStretch(id: string): void {
    const out = otherWorkingEdgeStretch(this.store, id);
    if (out?.refused) this.refuseEdge(out.refused);
  }

  focusWorkingEdge(id: string): void {
    if (this.planEdgeId === id) this.planEdgeId = null;
    else {
      this.planEdgeId = id;
      const d = this.workingEdgeDetails().find((x) => x.row.id === id);
      if (d && d.focus !== null) this.moveRetouchStation(d.row.curveId, d.focus);
    }
    this.drawPlan();
    this.sidebar.refresh('retouch');
  }

  planEdge(): string | null {
    return this.planEdgeId;
  }

  /** The curves' edge angles as the derived results hold them. */
  private edgeAngleCurves(): Array<EdgeAngleResult & { curveId: string }> {
    return this.store.state.curves.flatMap((c) => {
      const r = this.edgeResults.get(c.id)?.result;
      return r ? [{ curveId: c.id, ...r }] : [];
    });
  }

  /** The measure mode: the selected curve drawn by its angles (at the distance shown), with the two ends of the scale beside it. */
  private syncEdgeColors(): void {
    const layer = this.edgeLayer, legend = this.edgeLegend, loaded = this.loaded;
    const retouching = this.mode === 'retouch';
    const picked = retouching ? this.store.curve(this.retouchStation?.curveId ?? '') : this.mode === 'measure' ? this.store.curve(this.selection.id ?? '') : undefined;
    // a curve hidden for the session is not coloured
    const c = picked && !this.isHidden(picked.id) ? picked : undefined;
    const r = c && measuresEdgeAngle(c, this.store.state.specimen.type) ? this.edgeAngleResult(c.id) : null;
    const stations = c && r ? this.edgeColorStations(c, r) : [];
    const values = stations.flatMap((s) => (s.value !== null && s.point ? [s.value] : []));
    if (!layer || !legend || !loaded || !c || values.length < 2) {
      if (this.edgeColorKey) layer?.clear();
      this.edgeColorKey = '';
      this.edgeColorCurve = null;
      if (legend) legend.hidden = true;
      return;
    }
    this.edgeColorCurve = c.id;
    const key = `${this.mode}|${c.id}|${retouching ? `${this.retouchMethod}|${this.retouchSeries}` : `${this.edgeMethod}|${r!.distances.length}`}|${this.samplingPick('edge')}|${this.edgeResults.get(c.id)?.key}|${this.retouchResults.get(c.id)?.key}`;
    if (key === this.edgeColorKey) return;
    this.edgeColorKey = key;
    const lo = Math.min(...values), hi = Math.max(...values);
    const line = this.lineOf(c);
    layer.sync(valuesAlongCurve(line.points, line.closed, stations), line.closed, loaded.offset, rampPaint(lo, hi));
    const ramp = hi - lo < EDGE_ANGLE_FLAT_DEG ? EDGE_ANGLE_RAMP[2] : `linear-gradient(to right,${EDGE_ANGLE_RAMP.join(',')})`;
    clear(legend);
    legend.append(
      h('span', { class: 'edge-legend-value', id: 'edge-legend-min' }, `${fmtQuantity('angle', lo)}°`),
      h('span', { class: 'edge-legend-ramp', style: `background:${ramp}` }),
      h('span', { class: 'edge-legend-value', id: 'edge-legend-max' }, `${fmtQuantity('angle', hi)}°`),
    );
    legend.hidden = false;
  }

  // ------------------------------------------------------------ profile panel

  /** The technological frame in the mesh's own coordinates (they are re-centred). */
  private localFrame(): { frame: ReturnType<typeof frameAxes>; offset: Vec3 } | null {
    const m = this.isFlake() ? this.store.state.flake.axis?.matrix : null;
    const o = this.loaded?.offset;
    if (!m || !o) return null;
    const f = frameAxes(m);
    return { frame: { ...f, origin: [f.origin[0] - o[0], f.origin[1] - o[1], f.origin[2] - o[2]] }, offset: o };
  }

  /** The pages the profile panel has now: a flake's two with its technological frame, the edge's in the measure mode with a curve measured. */
  private profilePages(): ProfilePage[] {
    return [...(this.localFrame() ? (['section', 'bulb'] as const) : []), ...(this.edgeStationNow() ? (['edge'] as const) : [])];
  }

  profileReady(): boolean {
    return this.profilePages().length > 0;
  }

  /** The page shown: the one asked for, or the first there is. */
  private profilePageNow(): ProfilePage | null {
    const pages = this.profilePages();
    return pages.includes(this.profilePage) ? this.profilePage : (pages[0] ?? null);
  }

  private profileShown(): boolean {
    return this.display.profile && (this.mode === 'annotate' || this.mode === 'measure') && this.hasMesh() && this.profileReady();
  }

  // ---- the edge page: one station's section

  /** The curve the edge page is about: the one selected, else the one it was about, else the first measured. */
  private edgeStationCurve(): { id: string; entry: EdgeAngleEntry } | null {
    if (this.mode !== 'measure') return null;
    const st = this.store.state;
    const all = st.curves.flatMap((c) => {
      const entry = measuresEdgeAngle(c, st.specimen.type) && !this.isHidden(c.id) ? this.edgeResults.get(c.id) : undefined;
      return entry?.sections?.stations.length && entry.result ? [{ id: c.id, entry }] : [];
    });
    return all.find((c) => c.id === this.selection.id) ?? all.find((c) => c.id === this.edgeAt?.curveId) ?? all[0] ?? null;
  }

  /** The station nearest the one last chosen on the curve; the middle one before any is. */
  edgeStationNow(): { curveId: string; station: number; count: number; position: number } | null {
    const c = this.edgeStationCurve();
    if (!c) return null;
    const { stations } = c.entry.sections!;
    const n = stations.length;
    const at = this.edgeAt?.curveId === c.id ? this.edgeAt.position : null;
    let k = Math.floor(n / 2);
    if (at !== null) stations.forEach((s, i) => Math.abs(s.position - at) < Math.abs(stations[k].position - at) && (k = i));
    return { curveId: c.id, station: k, count: n, position: stations[k].position };
  }

  /** To a station of a curve: its section on the edge page, the chart's cursor, its line on the model. */
  setEdgeStation(curveId: string, k: number): void {
    const s = this.edgeResults.get(curveId)?.sections?.stations[k];
    if (!s) return;
    this.edgeAt = { curveId, position: s.position };
    if (this.profileShown()) this.profilePage = 'edge';
    this.sidebar.refresh('edgeStation');
    this.updateEdgeViews();
  }

  /**
   * A click on the edge in the measure mode: to the station nearest it, of the curve clicked on or (a little beside it) of the one selected.
   * False: no such station, the click is as any other.
   */
  private clickEdge(x: number, y: number, picked: string | null): boolean {
    const viewer = this.viewer;
    const id = picked ?? this.selection.id;
    const stations = this.mode === 'measure' && id ? this.edgeResults.get(id)?.result?.stations : null;
    if (!viewer || !stations || (picked === null && this.tools?.activeId !== 'select')) return false;
    let best = -1, least = Infinity;
    stations.forEach((s, k) => {
      if (!s.point) return;
      const q = viewer.project(new THREE.Vector3(...s.point));
      const d = Math.hypot(q.x - x, q.y - y);
      if (q.visible && d < least) {
        least = d;
        best = k;
      }
    });
    if (best < 0) return false;
    if (picked === null) {
      if (least > STATION_REACH_PX) return false;
      // (not through the specimen: the place clicked on lies beside the station)
      const hit = viewer.pickSurface(x, y)?.point;
      const p = new THREE.Vector3(...stations[best].point!);
      if (!hit || hit.distanceTo(p) > 2 * STATION_REACH_PX * viewer.worldPerPixel(p)) return false;
    }
    this.setEdgeStation(id!, best);
    return picked === null;
  }

  /** What of the profile panel follows the edge angles: the edge page alone, unless the panel comes, goes or turns to another page. */
  private updateEdgeViews(): void {
    const shown = this.profileShown();
    if (shown === !!this.profileEl?.hidden || (shown && this.profilePageNow() !== this.profilePageSeen)) this.updateProfile();
    else if (shown) this.updateEdgePage();
  }

  private updateEdgePage(): void {
    const page = this.edgePage, loaded = this.loaded, now = this.edgeStationNow();
    const c = this.edgeStationCurve();
    if (!page || !loaded || !now || !c || this.profilePageNow() !== 'edge' || !this.profileShown()) {
      page?.set(null);
      return;
    }
    const st = this.store.state;
    const size = this.specimenSizeS();
    const section = c.entry.sections!.stations[now.station];
    const r = c.entry.result!;
    const typed = this.samplingTyped.edge !== null;
    const pick = typed ? null : this.samplingPick('edge');
    const i = pick === null ? -1 : r.pcts.indexOf(pick);
    page.set({
      ...now,
      curve: this.store.curve(now.curveId)?.label ?? '',
      unit: st.specimen.unit,
      size,
      section,
      marks: size === null ? [] : this.samplingRoles('edge').map(({ role, pct }) => ({ role, pct, d: distanceAt(size, pct)! })),
      method: this.edgeMethod,
      angle: i < 0 ? null : (r.stations[now.station]?.[this.edgeMethod][i] ?? null),
      chord: EDGE_ANGLE_PARAMETERS.TWO_LINES_LENGTH_MM / (mmPerUnit(st.specimen.unit) ?? 1),
    });
    // its line on the model
    const o = loaded.offset;
    const chains = (section.ways ?? []).map((w) => w.points.map((p): Vec3 => [p[0] + o[0], p[1] + o[1], p[2] + o[2]]));
    this.ringLayer?.sync(`edge|${now.curveId}|${now.station}|${c.entry.sections!.reach}|${c.entry.key}`, chains, o);
  }

  private buildProfilePanel(): void {
    // its pages: the sections, the bulb, a station of an edge
    const page = segmented('profile-page', null, PROFILE_PAGES.map((value) => ({ value, label: t(`profile.page.${value}`) })), this.profilePage, (v) => this.setProfilePage(v as ProfilePage));
    page.el.classList.add('profile-page-switch');
    const panel = floatingPanel({
      id: 'profile',
      title: t('profile.title'),
      pref: 'profilePanel',
      area: this.viewportEl,
      onClose: () => this.setDisplay((d) => (d.profile = false), 'profile'),
      extras: [page.el],
    });
    const content = new ProfilePanel();
    content.onMove = (f) => this.moveProfile(f);
    const bulb = new BulbPage();
    bulb.onLevel = (v) => setBsaLevel(this.store, v);
    bulb.onReset = () => setBsaEnds(this.store, null);
    bulb.onEnds = (d) => void this.dropBulbEnd(d);
    const edge = new EdgeSectionPage();
    edge.onMove = (k) => {
      const now = this.edgeStationNow();
      if (now) this.setEdgeStation(now.curveId, k);
    };
    panel.body.append(content.el, bulb.el, edge.el);
    if (this.profileEl) this.profileEl.replaceWith(panel.el);
    else this.viewportEl.append(panel.el);
    this.profileEl = panel.el;
    this.profileFit = panel.fit;
    this.profilePanel = content;
    this.bulbPage = bulb;
    this.edgePage = edge;
    this.profilePageSeg = page;
    this.setProfilePage(this.profilePage);
  }

  /** The profile panel's page: the sections, the bulb, or a station of an edge. */
  setProfilePage(page: ProfilePage): void {
    this.profilePage = page;
    this.updateProfile();
  }

  /** The page asked for, or the one there is in its place; only the pages there are can be chosen. */
  private syncProfilePage(): void {
    const pages = this.profilePages(), page = this.profilePageNow();
    this.profilePageSeen = page;
    if (this.profilePanel) this.profilePanel.el.hidden = page !== 'section';
    if (this.bulbPage) this.bulbPage.el.hidden = page !== 'bulb';
    if (this.edgePage) this.edgePage.el.hidden = page !== 'edge';
    const seg = this.profilePageSeg;
    if (!seg || !page) return;
    seg.set(page);
    seg.el.hidden = pages.length < 2;
    for (const b of seg.el.querySelectorAll<HTMLElement>('[data-value]')) b.hidden = !pages.includes(b.dataset.value as ProfilePage);
  }

  /** The ventral reference plane and P, in the mesh's coordinates. */
  private localBulb(): { plane: BulbPlane; P0: Vec3 } | null {
    const b = this.flake?.construction.bulb, o = this.loaded?.offset;
    if (!b || !o) return null;
    const local = (p: Vec3): Vec3 => [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
    return { plane: { ...b.plane, point: local(b.plane.point) }, P0: local(b.P0) };
  }

  /** The bulb page: the bulb as measured, at once, then the lines of equal height over its window (in slices). */
  private async updateBulbPage(): Promise<void> {
    const page = this.bulbPage, loaded = this.loaded, r = this.flake;
    if (!page || !loaded || this.profilePageNow() !== 'bulb' || !this.profileShown() || !r) return;
    const st = this.store.state;
    const mm = mmPerUnit(st.specimen.unit);
    const b = r.construction.bulb;
    const found = b && b.extent ? b : null;
    // why there is nothing to draw: no ventral face, no unit, no bulb
    const why = r.reasons.bsa ?? r.reasons.vi_1_0mm ?? (found ? null : 'no_bulb');
    const level = st.sampling.bsa_level_mm;
    const content = {
      bulb: found,
      // why the BSA is empty, over the drawing when there is one (an open bulb's ends can still be set by hand)
      reason: r.measures.bsa === null && why ? t(`flake.empty.${why}`) : null,
      contours: [] as Array<{ level: number; segments: Vec3[] }>,
      range: this.heightRangeUnitsNow(),
      levelUnits: mm ? level / mm : 0,
      levelMm: level,
      mm: mm ?? 1,
      unit: st.specimen.unit,
      bsa: r.measures.bsa,
      vi: VI_WIDTHS_MM.map((_, i) => r.construction.bulb?.vi?.[i]?.value ?? null),
    };
    page.set(content);
    const local = this.localBulb();
    if (!found || !mm || !local || !this.ventralFaces) return;
    const token = ++this.bulbToken;
    const g = loaded.geometry;
    const o = loaded.offset;
    const lines = await runSliced(
      windowContoursSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, this.ventralFaces, local.plane, local.P0, bulbWindow(found.extent!, mm), HEIGHT_CONTOUR_SHARE * content.range, content.levelUnits),
    );
    if (token !== this.bulbToken || this.loaded !== loaded) return;
    page.set({ ...content, contours: lines.map((l) => ({ level: l.level, segments: l.segments.map((p): Vec3 => [p[0] + o[0], p[1] + o[1], p[2] + o[2]]) })) });
  }

  /**
   * An end of the BSA let go on the bulb page: on the outline, or (Shift) on the ventral surface over that place, found in slices; the
   * other end kept where it is.
   */
  private async dropBulbEnd(d: BulbEndDrop): Promise<void> {
    const r = this.flake, b = r?.construction.bulb, loaded = this.loaded, local = this.localBulb();
    if (!b?.ends || !loaded || !local) return;
    let p = d.onOutline;
    if (!p && this.ventralFaces) {
      const { plane, P0 } = local;
      const q: Vec3 = [P0[0] + d.u * plane.x[0] + d.v * plane.y[0], P0[1] + d.u * plane.x[1] + d.v * plane.y[1], P0[2] + d.u * plane.x[2] + d.v * plane.y[2]];
      const [u, v] = planeCoords(plane, q);
      const g = loaded.geometry;
      const s = await runSliced(surfaceOverSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, this.ventralFaces, plane, u, v));
      // the bulb measured anew meanwhile: that drop no longer applies
      if (this.flake !== r || this.loaded !== loaded) return;
      if (s) p = [s[0] + loaded.offset[0], s[1] + loaded.offset[1], s[2] + loaded.offset[2]];
    }
    if (!p) {
      void this.updateBulbPage();
      return;
    }
    setBsaEnds(this.store, d.index === 0 ? [p, b.ends[1]] : [b.ends[0], p]);
  }

  /** Show or hide the panel, and draw what it shows. */
  private updateProfile(): void {
    const el = this.profileEl, panel = this.profilePanel;
    if (!el || !panel) return;
    const shown = this.profileShown();
    const was = !el.hidden;
    el.hidden = !shown;
    if (shown) this.syncProfilePage();
    if (shown && !was) this.profileFit?.();
    this.updateEdgePage();
    const local = this.localFrame();
    const m = this.flake?.measures;
    if (!shown || !local || !m || m.tech_length === null) {
      panel.setContent(null);
      if (!shown || this.profilePageNow() !== 'edge') this.ringLayer?.clear();
      return;
    }
    const marks = FLAKE_ANGLES.flatMap((kind) => {
      const roles = this.samplingRoles(FLAKE_ANGLE_SAMPLING[kind]);
      const set = this.flakeAnglesAt({ epa: [], bulb: [], [kind]: roles.map((r) => r.pct) })![kind];
      return roles.flatMap(({ role, pct }, i) => (set.at[i] ? [{ kind, role, pct, at: set.at[i], chord: set.chords[i], corner: set.corner }] : []));
    });
    panel.setContent({
      frame: local.frame,
      section: this.flake!.section,
      geometry: this.flake!.geometry,
      marks,
      offset: local.offset,
      techLength: m.tech_length,
      techWidth: m.tech_width ?? 0,
      techThickness: m.tech_thickness ?? 0,
      unit: this.store.state.specimen.unit,
    });
    this.syncCrossSection();
    void this.updateBulbPage();
  }

  /** The slider, the marker: the section across is cut at most once a frame. */
  private moveProfile(fraction: number): void {
    this.profileAt = fraction;
    if (this.profileFrame) return;
    this.profileFrame = requestAnimationFrame(() => {
      this.profileFrame = 0;
      this.syncCrossSection();
    });
  }

  private syncCrossSection(): void {
    const panel = this.profilePanel, loaded = this.loaded;
    const local = this.localFrame();
    const len = this.flake?.measures.tech_length ?? null;
    // (the line on the model is the edge page's while that is shown)
    const onEdge = this.profileShown() && this.profilePageNow() === 'edge';
    if (!panel || !loaded || !local || len === null || !this.profileShown()) {
      this.profileCross = null;
      if (!onEdge) this.ringLayer?.clear();
      return;
    }
    const g = loaded.geometry;
    const cross = crossSectionAt(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, local.frame, this.profileAt * len, bvhPlaneCandidates(g));
    this.profileCross = cross;
    panel.setCross(this.profileAt, cross);
    if (onEdge) return;
    // the ring on the model
    const o = local.offset;
    const chains = cross.lines.map((l: SectionLine) => {
      const pts = l.points.map((p): Vec3 => [p[0] + o[0], p[1] + o[1], p[2] + o[2]]);
      return l.closed ? [...pts, pts[0]] : pts;
    });
    this.ringLayer?.sync(`${this.profileAt}|${JSON.stringify(this.store.state.flake.axis?.matrix)}`, chains, o);
  }

  /** The curves a line being drawn, or a stretch traced again, goes on where it runs along one, so that neighbouring outlines share their line (`railsFor`). Null: none are followed. */
  private curveRails(): CurveRails | null {
    const base = this.measureBase, st = this.store.state;
    if (!base) return null;
    return (this.rails ??= railsFor(st.specimen.type, st.curves.map((c) => ({ id: c.id, points: c.points, closed: c.closed, attributes: c.attributes })), base.meanEdge, this.specimenSizeS()));
  }

  /** What finds an annotation's place on the open mesh; null when it is not ready or changed meanwhile. */
  private async meshFinder(): Promise<MeshFinder | null> {
    const base = this.measureBase, loaded = this.loaded, snap = this.surfaceSnap;
    if (!base || !loaded || !snap) return null;
    await snap.prepare('off');
    if (this.loaded !== loaded) return null;
    const search = snap.search(3);
    const path = (a: number, b: number) => {
      if (!search) return null;
      search.start(a, null);
      return search.reach(b) ? search.path(b) : null;
    };
    return { edges: base.edges, meanEdge: base.meanEdge, faceAt: (p) => this.faceAt(p), nearestVertex: (p) => snap.nearestVertex(p), path };
  }

  /** The mesh edges along these curves (in slices), as vertex pairs; null when the mesh is not ready or changed meanwhile. */
  private async barrierFor(curves: readonly Curve[]): Promise<number[] | null> {
    return (await this.curveChains(curves))?.chains.flat() ?? null;
  }

  /** The mesh edges along each of these curves (in slices), as vertex pairs, and how their open ends stand; null when the mesh is not ready or changed meanwhile. */
  private async curveChains(curves: readonly Curve[]): Promise<JoinedCurves | null> {
    const finder = await this.meshFinder(), loaded = this.loaded;
    if (!finder || !loaded) return null;
    const { edges, meanEdge, nearestVertex, path } = finder;
    const current = () => this.loaded === loaded;
    // (all of them in one job: sixty short ones, each its own, would never give way)
    const chains = await runSliced(
      (function* () {
        const out: number[][] = [];
        for (const c of curves) {
          out.push(yield* polylineEdgesSteps(c.points, c.closed, nearestVertex, edges, path));
          yield;
          if (!current()) return null;
        }
        return out;
      })(),
    );
    if (!chains || !current()) return null;
    const joined = await runSliced(joinedCurvesSteps(curves, this.store.state.specimen.type, chains, loaded.geometry.getAttribute('position').array as Float32Array, meanEdge, path));
    return this.loaded === loaded ? joined : null;
  }

  /** Which piece each region's seed falls in; areas, totals and conflicts; repaint. */
  private resolveRegionsNow(): void {
    let part = this.partition;
    const base = this.measureBase, loaded = this.loaded;
    if (!part || !base || !loaded) return;
    const st = this.store.state;
    this.applyBands();
    part = this.partition ?? part;
    this.seedComponent = st.regions.map((r) => (!this.inLowerLayer(st, r) ? -1 : r.curveId ? (this.bandPiece.get(r.id) ?? -1) : this.componentAt(r.seed)));
    const cut = this.upperCut, before = this.upper;
    this.upper = cut && upperFacesOf(st, {
      lower: part,
      lowerComponent: this.seedComponent,
      cut: { partition: cut.partition, over: cut.over, boundary: cut.boundary, component: this.upperComponents(st, cut.partition, this.platformOutline() ? (this.platformAuto?.seed ?? null) : null) },
      faces: this.faceCuts,
      startOf: this.lowerStartPiece,
      pieceAt: (q, p) => this.pieceAt(q, p),
      meanEdge: base.meanEdge,
      size: this.specimenSizeS(),
    }, before);
    const up = this.upper;
    // (a core's faces may lie otherwise though no curve has changed)
    if (before && up && before.partition !== up.partition) this.partitionVersion++;
    this.upperComponent = up ? [...up.component] : st.regions.map(() => -1);
    const core = up && this.isCore();
    this.scarPieces = core ? this.findScarPieces(part, up) : new Map();
    this.scarFaces = core ? startRegionsOf(st, this.upperComponent, this.scarPieces) : [];
    this.coreFaces = core ? faceContentsOf(st, this.seedComponent, up, this.scarPieces) : [];
    this.regions = resolveRegions(st.regions, this.seedComponent, part, up && !this.isGeneric() ? { component: this.upperComponent, partition: up.partition, over: up.over } : null, loaded.offset);
    const conflicts = this.regions.results.filter((r) => r.conflict).map((r) => r.id).join(',');
    if (conflicts && conflicts !== this.conflictKey) this.feedback.toast(t('toast.regionConflict'), 'warn', 4000);
    this.conflictKey = conflicts;
    this.paintRegions();
    this.updateBorders();
    void this.derive('planes', () => this.updateRegionFits());
    this.updateFill();
    this.scheduleFlake();
    this.scheduleRetouchAngles();
    this.scheduleGm();
    if (core) this.updateHarris();
    this.sidebar.refresh('regions');
    this.updateStatus();
  }

  /** The planes fitted to surface regions (in slices), once the regions are known and only when they are others than before; the last request wins. */
  private async updateRegionFits(): Promise<void> {
    const token = ++this.regionFitToken;
    const lower = this.partition, loaded = this.loaded;
    const st = this.store.state;
    const by = st.planes.filter((p) => p.method === 'region' || p.method === 'each_region');
    if (!lower || !loaded || !by.length) {
      this.regionFitsOf = null;
      if (this.regionFits.size) {
        this.regionFits = new Map();
        this.updatePlanes();
      }
      return;
    }
    const upper = this.upper?.partition ?? null;
    const layers = { lower, upper, lowerComponent: this.seedComponent, upperComponent: this.upperComponent };
    const key = JSON.stringify(by.map((p) => [p.id, st.regions.flatMap((r, i) => ((p.method === 'region' ? p.regionIds.includes(r.id) : r.type === p.regionType) ? [r.id, !!r.face, layers.lowerComponent[i], layers.upperComponent[i]] : []))]));
    const had = this.regionFitsOf;
    if (had && had.lower === lower && had.upper === upper && had.key === key) return;
    const g = loaded.geometry;
    const fits = await this.slicedPlanes(regionFitsSteps(st, layers, { positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset }, loaded.orientationSign < 0 ? -1 : 1));
    if (token !== this.regionFitToken) return;
    this.regionFits = fits;
    this.regionFitsOf = { lower, upper, key };
    this.updatePlanes();
    this.syncAnnotations();
  }

  towardViewer(): Vec3 {
    return this.viewer?.towardViewer() ?? [0, 0, 1];
  }

  // ------------------------------------------------------------ scar vectors from an IGES file

  /** The open model's surface for the nearest points (original coordinates). */
  private surfaceQuery(): SurfaceQuery | null {
    const l = this.loaded;
    return l ? bvhSurface(l.geometry, l.offset, l.orientationSign, l.info.bboxMin, l.info.bboxMax) : null;
  }

  /** An IGES file's segments, checksum and name; null (and a toast) when it cannot be read or has none. */
  private async readIgesFile(file: File): Promise<IgesFile | null> {
    try {
      const buffer = await file.arrayBuffer();
      const read = readIges(new TextDecoder('latin1').decode(buffer));
      if (!read.segments.length) {
        this.feedback.toast(t('import.none'), 'warn');
        return null;
      }
      return { name: file.name, sha256: await sha256Hex(buffer), read };
    } catch (e) {
      this.feedback.toast(t('import.error', { msg: (e as Error).message }), 'error');
      return null;
    }
  }

  /** File ▸ Import scar vectors (IGES): read it; a file imported into this specimen before is imported again only when asked. */
  private async importIgesFile(file: File): Promise<void> {
    const loaded = this.loaded;
    if (!loaded || this.batch) return;
    const iges = await this.readIgesFile(file);
    if (!iges || this.loaded !== loaded) return;
    if (this.store.state.imports.some((r) => r.sha256 === iges.sha256)) {
      const choice = await this.feedback.choose(
        t('import.again.title'),
        t('import.again.body', { file: iges.name }),
        [
          { id: 'cancel', label: t('dlg.cancel') },
          { id: 'again', label: t('import.again.yes'), kind: 'primary' },
        ],
        { about: 'model' },
      );
      if (choice !== 'again' || this.loaded !== loaded) return;
    }
    this.startAlign(iges);
  }

  /**
   * Show the vectors over the model in the "Align vectors" mode, in the unit judged (`judgeUnits`): where they lie on the model
   * already, as they are, to be confirmed; else moved into the model's box when outside it, to be aligned. `path`: the folder model
   * they were marked "to align" for.
   */
  private startAlign(iges: IgesFile, path: string | null = null): void {
    const surface = this.surfaceQuery();
    const viewer = this.viewer, layer = this.igesLayer, loaded = this.loaded;
    if (!surface || !viewer || !layer || !loaded) return;
    this.endAlign();
    const fileFactor = headerFactor(igesUnitMm(iges.read.units), this.store.state.specimen.unit);
    const judged = judgeUnits(iges.read.segments, fileFactor, surface);
    const placement = judged.aligned ? placementOf(judged.factor) : startPlacement(iges.read.segments, judged.factor, surface);
    this.setMode('annotate');
    this.tools?.cancel();
    this.selection.set(null);
    this.align = new IgesAlign(
      {
        viewer,
        area: this.viewportEl,
        layer,
        surface,
        origin: loaded.offset,
        unit: this.store.state.specimen.unit,
        pick: (x, y) => {
          const hit = viewer.pickSurface(x, y);
          return hit ? [hit.point.x, hit.point.y, hit.point.z] : null;
        },
        previous: this.lastPlacement,
        confirm: (o) => this.confirmAlign(o),
        cancel: () => this.endAlign(),
      },
      iges,
      { factor: judged.factor, placement },
      fileFactor,
    );
    this.alignPath = path;
    this.setTool('align');
  }

  /** Leave the "Align vectors" mode; nothing changes. */
  private endAlign(): void {
    const a = this.align;
    if (!a) return;
    this.align = null;
    this.alignPath = null;
    a.dispose();
    if (this.tools?.activeId === 'align') this.setTool('select');
  }

  /** Confirmed: each vector placed, its ends put on the surface, as new scars with the record of the import (one undo step). */
  private confirmAlign(o: AlignOutcome): void {
    const surface = this.surfaceQuery();
    if (!surface) return;
    const placed = placeArrows(o.segments, o.placement, surface);
    const path = this.alignPath;
    this.endAlign();
    if (!placed.length) {
      this.feedback.toast(t('import.none'), 'warn');
      return;
    }
    const r = o.file.read;
    const record = importScars(this.store, placed, {
      kind: 'iges-scars',
      file: o.file.name,
      sha256: o.file.sha256,
      unitsFlag: r.units.flag,
      unitsName: r.units.name,
      scale: o.placement.scale,
      transform: placementMatrix(o.placement),
      pairs: o.pairs,
      residual: o.residual,
    });
    this.lastPlacement = structuredClone(o.placement);
    if (path) {
      this.pendingAlign.delete(path);
      this.sidebar.refresh('workspace');
    }
    const n = record.review.length;
    this.feedback.toast([t('import.done', { n: record.arrows.length }), n ? t('import.toCheck', { n }) : ''].filter(Boolean).join(' · '), n ? 'warn' : 'info', 4000);
  }

  /** A folder model marked "to align": into the mode with its IGES file. */
  private async alignFromFolder(path: string, igesPath: string): Promise<void> {
    const ws = this.workspace;
    if (!ws || !ws.has(igesPath)) return;
    const iges = await this.readIgesFile(await ws.read(igesPath));
    if (iges && this.workspace === ws && this.modelPath === path) this.startAlign(iges, path);
  }

  // ------------------------------------------------------------ workspace

  workspaceInfo(): { name: string; writable: boolean; meshes: string[]; index: number; started: boolean[]; toAlign: boolean[]; types: Array<SpecimenType | null>; completion: Array<{ done: number; total: number } | null>; gm: Array<GmStanding | null>; template: string | null; framesToCheck: boolean[]; undownloaded: number } | null {
    const ws = this.workspace;
    if (!ws) return null;
    const models = ws.meshes.map((p) => this.modelProject(p));
    return { name: ws.name, writable: ws.writable, meshes: ws.meshes, index: this.modelPath === null ? -1 : ws.meshes.indexOf(this.modelPath), started: ws.meshes.map((p) => this.started(p)), toAlign: ws.meshes.map((p) => this.pendingAlign.has(p)), types: models.map((m) => m?.state.specimen.type ?? null), completion: models.map((m) => {
      if (!m) return null;
      const { done, total } = annotationStatus(m.state, m.regions);
      return { done, total };
    }), gm: ws.meshes.map((p) => this.modelGm(p)), template: this.store.state.gm.template?.file ?? this.folderGm?.template?.file ?? null, framesToCheck: models.map((m) => m?.state.specimen.frame?.checked === false), undownloaded: this.undownloadedCount() };
  }

  /** How a model's points stand, as far as they are known, when points have been asked for (null: they have not, or there is no project). */
  private modelGm(path: string): GmStanding | null {
    const m = this.modelProject(path);
    const config = this.folderGm ?? this.store.state.gm;
    if (!m || !gmInUse(config, m.state.specimen.type)) return null;
    if (path === this.modelPath) return gmStanding(this.gm);
    const seen = this.gmSeen.get(path);
    if (seen) return seen;
    const index = this.projectIndex;
    const stored = (index?.get(projectPathFor(path)) ?? index?.get(legacyProjectPathFor(path)))?.derived.gm as GmDerived | null | undefined;
    // points made by another configuration say nothing of this one, nor do any where an annotation it needs lacks
    const { state } = m;
    return gmStanding(stored && sameGmConfig(stored.config, config, state.specimen.type) && !gmMissingInputs({ ...state, gm: config }).length ? stored : null);
  }

  /** The open model's project, or what its project file holds, with the regions found on the mesh, as far as they are known (null: no project, or none read yet). */
  private modelProject(path: string): { state: Readonly<ProjectState>; regions: ReadonlyArray<{ type: string; area: number | null }> | null } | null {
    if (path === this.modelPath) return { state: this.store.state, regions: this.regions?.results ?? [] };
    const index = this.projectIndex;
    const file = index?.get(projectPathFor(path)) ?? index?.get(legacyProjectPathFor(path));
    if (!file) return null;
    const stored = file.derived.regions;
    return { state: file.state, regions: Array.isArray(stored) && stored.length ? (stored as Array<{ type: string; area: number | null }>) : null };
  }

  /** The project file a model has in the folder: its own (a read-only folder's of this session too), else one from an earlier version next to it (null: none); none are read for this. */
  private projectOf(path: string): string | null {
    return [projectPathFor(path), legacyProjectPathFor(path)].find((p) => this.workspace?.has(p)) ?? null;
  }

  private started(path: string): boolean {
    return this.projectOf(path) !== null;
  }

  /** Open a folder of models: writable through the File System Access API, else read from a directory upload. */
  async openFolder(): Promise<void> {
    if (this.batch) return;
    const pick = folderPicker();
    if (pick) {
      let ws: Workspace | null = null;
      try {
        ws = await workspaceFromHandle(await pick());
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
        // not allowed here (e.g. inside a frame): read the folder instead
      }
      if (ws) {
        await this.useWorkspace(ws);
        return;
      }
    }
    this.folderInput.click();
  }

  private async useWorkspace(ws: Workspace): Promise<void> {
    if (!ws.meshes.length) {
      this.feedback.toast(t('workspace.empty', { name: ws.name }), 'warn');
      return;
    }
    await this.flushFolderSave();
    // (with its place in the folder left)
    this.flushAutosave();
    if (!(await this.mayLeave())) return;
    this.stopOpening();
    const token = this.openToken;
    // (what is lost with it, the user has agreed to; what the browser holds is under its place in the folder left)
    this.unsaved = false;
    this.workspace = ws;
    this.files = new ProjectFiles<FolderSave>(ws);
    this.folderTrouble = false;
    this.modelPath = null;
    this.projectHandle = null;
    this.updateStartPage();
    const { ids, duplicates } = specimenIds(ws.meshes);
    this.wsIds = ids;
    this.wsDuplicates = duplicates;
    this.projectIndex = new ProjectIndex(() => ws.projects, async (p) => (await ws.read(p)).text());
    this.undownloaded.clear();
    this.pendingAlign.clear();
    this.gmSeen.clear();
    this.folderSampling = await this.readFolderSampling(ws);
    this.folderGm = await this.readFolderGm(ws);
    this.folderFrame = await this.readFolderFrame(ws);
    if (ws.unread.length) this.feedback.toast(t('workspace.unread', { names: `${ws.unread.slice(0, 5).join(', ')}${ws.unread.length > 5 ? ', …' : ''}` }), 'warn', 8000);
    await this.offerNested(ws);
    if (this.workspace !== ws) return;
    this.sidebar.refresh('workspace');
    // the list shows each model's type: every project file is read once, in the background
    const index = this.projectIndex;
    void index.ready().then(() => {
      if (this.projectIndex === index) this.sidebar.refresh('workspace');
    });
    if (token === this.openToken) await this.openWorkspaceMesh(0);
  }

  /** Subfolders that were opened by themselves before have project files of their own: copied, on the user's word, to where this folder keeps them, when it has none there. The files copied stay as they are. */
  private async offerNested(ws: Workspace): Promise<void> {
    const lacking = new Map<string, string[]>();
    for (const { from, to } of ws.nested) if (!ws.has(to)) lacking.set(to, [...(lacking.get(to) ?? []), from]);
    if (!lacking.size) return;
    if (!(await this.feedback.confirm(t('dlg.nested.title'), t('dlg.nested.body', { n: lacking.size }), t('dlg.copy.button'), t('dlg.nested.no')))) return;
    try {
      for (const [to, froms] of lacking) {
        // (two subfolders in one another may both have one for the same model: the later)
        let best: { bytes: Uint8Array; modifiedAt: string } | null = null;
        for (const from of froms) {
          const bytes = await ws.bytesOf(from), read = froms.length > 1 ? readProjectText(bytes) : null;
          const modifiedAt = read?.kind === 'project' ? read.state.modifiedAt : '';
          if (bytes && (!best || modifiedAt > best.modifiedAt)) best = { bytes, modifiedAt };
        }
        if (!best) continue;
        await ws.write(to, best.bytes);
        if (!ws.writable) this.undownloaded.add(modelPathOf(to) ?? to);
      }
    } catch (e) {
      this.feedback.toast(t('workspace.saveFailed', { msg: (e as Error).message }), 'error');
    }
  }

  /** What the folder holds of a model, looked at now: another window or computer may have changed it since the folder was opened. */
  private async findProject(path: string, sha256: string): Promise<FoundProject> {
    const files = this.files!, index = this.projectIndex!;
    const own = projectPathFor(path), old = legacyProjectPathFor(path);
    const look = async (p: string): Promise<ProjectText> => {
      let got: ProjectText;
      try {
        got = await files.look(p);
      } catch (e) {
        // (there, but it cannot be read now)
        got = { kind: 'unreadable', bytes: new Uint8Array(), text: '', reason: (e as Error).message };
      }
      if (got.kind === 'project') index.add(p, structuredClone(got.raw));
      else index.remove(p, got.kind === 'unreadable');
      return got;
    };
    /** The annotations a file holds, where they were made on this very model. */
    const made = (p: ProjectText): ProjectState | null => (p.kind === 'project' && p.sha256 === sha256 ? p.state : null);
    const disk = await look(own);
    // what this window could not write yet is later than the file
    const waiting = files.waiting(path);
    const unwritten = waiting ? readProjectText(new TextEncoder().encode(waiting.text)) : NO_PROJECT;
    if (unwritten.kind === 'project') index.add(own, structuredClone(unwritten.raw));
    const later = made(unwritten);
    if (later) return { disk, kept: later, waiting: true, other: null, trouble: null };
    const its = made(disk);
    if (its) return { disk, kept: its, waiting: false, other: null, trouble: null };
    const beside = this.workspace?.has(old) ? await look(old) : NO_PROJECT;
    const trouble = disk.kind === 'unreadable' ? `${own}: ${disk.reason}` : disk.kind === 'none' && beside.kind === 'unreadable' ? `${old}: ${beside.reason}` : null;
    const legacy = made(beside);
    if (legacy) return { disk, kept: legacy, waiting: false, other: null, trouble };
    // (one next to the model may be another file's of the same name: `a.stl` beside `a.ply`)
    const other = [unwritten, disk, beside].find((p) => p.kind === 'project' && (p !== beside || p.state.mesh?.fileName === baseName(path)));
    return { disk, kept: null, waiting: false, other: other?.kind === 'project' ? other : null, trouble };
  }

  /**
   * The project made on this very model at a path where the folder no longer has a model: it was renamed or moved. Where the model it was
   * made on is still there, this one is a copy, whose annotations are its own. The latest, where there are several.
   */
  private async movedProject(path: string, sha256: string): Promise<{ path: string; from: string; project: ReadProject } | null> {
    const ws = this.workspace!, files = this.files!, index = this.projectIndex!;
    const models = new Set(ws.meshes);
    const gone = ws.projects.flatMap((p) => {
      const from = modelPathOf(p);
      return from === null || from === path || models.has(from) || ws.unread.some((d) => from.startsWith(`${d}/`)) ? [] : [{ path: p, from }];
    });
    await index.load(gone.map((g) => g.path));
    // (other files kept in that folder, such as another annotator's, are named after no model)
    const found = gone.filter((g) => index.get(g.path)?.sha256 === sha256 && index.get(g.path)!.state.mesh?.fileName === baseName(g.from));
    found.sort((a, b) => (index.get(a.path)!.state.modifiedAt < index.get(b.path)!.state.modifiedAt ? 1 : -1));
    for (const g of found) {
      const project = await files.look(g.path).catch(() => NO_PROJECT);
      if (project.kind === 'project' && project.sha256 === sha256 && !(await ws.exists(g.from))) return { ...g, project };
    }
    return null;
  }

  /** Open model `i` of the folder. */
  async openWorkspaceMesh(i: number): Promise<void> {
    const path = this.workspace?.meshes[i];
    if (path !== undefined) await this.openFolderModel(path);
  }

  /**
   * Open a model of the folder with its annotations (`takeUp`). One that cannot be read leaves the screen and the list as they are, and says why.
   * `quiet`: a batch run's: nothing is asked, said or written, and a model whose project file cannot be used is not opened. Resolves with why it
   * was not opened (null: it is on the screen).
   */
  private async openFolderModel(path: string, quiet = false): Promise<string | null> {
    const ws = this.workspace;
    if (!ws || !this.viewer) return t('batch.notOpened');
    const current = await this.beginOpening(path);
    let loaded: LoadedMesh, found: FoundProject;
    let why = '';
    try {
      // (a batch run puts the screen back as it was)
      if (!current() || !(quiet || (await this.mayDrop()))) throw new Overtaken();
      loaded = await this.readModel(await ws.read(path), current);
      found = await this.findProject(path, loaded.info.sha256);
      if (!current()) throw new Overtaken();
      if (quiet) why = this.unusable(found);
    } catch (e) {
      // (another was asked for meanwhile: that one has the word)
      if (!current()) return t('batch.notOpened');
      this.stopOpening();
      if (e instanceof Overtaken) return t('batch.notOpened');
      why = openingError(e);
      if (quiet) return why;
      this.notOpened = path;
      this.feedback.toast(`${path}: ${why}`, 'error');
      return why;
    }
    if (why) {
      this.stopOpening();
      return why;
    }
    this.opening = this.notOpened = null;
    this.installMesh(loaded, this.wsIds.get(path), path);
    this.feedback.busy(null);
    if (quiet) {
      // (one renamed: with the annotations it had, as the summary has them)
      const kept = found.kept ?? (await this.movedProject(path, loaded.info.sha256))?.project.state;
      if (kept) this.applyProject(structuredClone(kept), null);
      await this.giveDefaultFrame(true);
      return null;
    }
    this.saidLoaded(loaded, baseName(path));
    this.sidebar.refresh('workspace');
    const begun = await this.takeUp(loaded, path, found);
    if (this.loaded !== loaded) return null;
    // a project opened before its model, which turns out to be this one
    const pending = this.takePending(loaded);
    if (pending) await this.replaceWith(pending.state, pending.handle);
    if (this.loaded !== loaded) return null;
    // its IGES file to align: into that mode with it
    const iges = this.pendingAlign.get(path);
    if (iges) await this.alignFromFolder(path, iges);
    if (begun && this.loaded === loaded) await this.giveDefaultFrame();
    // its file was written before its results were out: once they are, it is written again
    const kept = this.projectIndex?.get(projectPathFor(path));
    if (this.loaded !== loaded || !kept?.derived.unfinished || kept.sha256 !== loaded.info.sha256) return null;
    this.savedUnfinished = true;
    this.resultsIn();
    return null;
  }

  /** Why the project file of a model cannot be used by a batch run, which has nobody to ask ('' : it can, or there is none). */
  private unusable(found: FoundProject): string {
    if (found.trouble) return found.trouble;
    return found.other ? t('batch.otherModel', { file: found.other.state.mesh?.fileName ?? MISSING }) : '';
  }

  /**
   * The annotations of the folder's model just put on the screen: changes of this window that still wait to be written; else the browser's autosave,
   * where the user wants it back; else its project file's; else, on the user's word, those of the model it was exported from anew, or those it had
   * under another name. False: nothing was decided on, or its file cannot be read: it stays as it is, and nothing is written, until it is worked on.
   */
  private async takeUp(loaded: LoadedMesh, path: string, found: FoundProject): Promise<boolean> {
    const files = this.files!, { disk, kept, other } = found;
    const there = () => this.loaded === loaded;
    if (found.trouble) this.feedback.toast(t('error.project', { msg: found.trouble }), 'error');
    if (kept && found.waiting) {
      this.retiring = files.waiting(path)?.retire ?? null;
      this.applyProject(kept, null);
      this.notInFile();
      return true;
    }
    // what is written from here on goes on from its file
    const own = disk.kind === 'project' && disk.sha256 === loaded.info.sha256 ? disk : NO_PROJECT;
    files.took(path, own);
    this.baseHash = kept && annotationsHash(kept);
    const saved = await this.autosaveToRestore(loaded, kept);
    if (!there()) return false;
    if (saved) {
      this.applyProject(saved.state, null);
      this.feedback.toast(t('toast.restored', { what: countsText(saved.state) }));
      // (made on another version of the file, they take its place: that one goes into the backups)
      files.took(path, own, !saved.goesOn);
      this.notInFile();
      return true;
    }
    if (kept) {
      // whatever became of the autosave: an empty project here would be written over the file with the next edit
      this.applyProject(kept, null);
      return true;
    }
    if (other) {
      // (with nothing in it, there is nothing to ask)
      if (this.textHere(other.state) === this.textHere(this.store.state)) return true;
      const choice = await this.askAboutOther(other, loaded.info);
      if (!there() || !choice) return false;
      if (choice === 'keep') {
        this.applyProject(structuredClone(other.state));
        this.notInFile();
      }
      return true;
    }
    if (found.trouble) return false;
    const moved = await this.movedProject(path, loaded.info.sha256);
    if (!there()) return false;
    if (!moved) return true;
    const choice = await this.feedback.choose(
      t('dlg.moved.title'),
      dialogLines(moved.from, countsText(moved.project.state)),
      [
        { id: 'new', label: t('dlg.restore.no') },
        { id: 'use', label: t('dlg.moved.yes'), kind: 'primary' },
      ],
      { about: 'model' },
    );
    if (!there() || !choice) return false;
    // (left where it is, the model would have two sets of rows in a summary)
    this.retiring = moved.path;
    if (choice === 'use') {
      this.applyProject(structuredClone(moved.project.state));
      this.notInFile();
    }
    return true;
  }

  /** The model was exported anew since it was annotated: whether its annotations are kept, told by how many there are and by what changed of the model. */
  private askAboutOther(other: ReadProject, now: MeshInfo): Promise<string | null> {
    const was = other.state.mesh, fit = modelFit(was, now), unit = quantityUnit('length', other.state.specimen.unit);
    const size = (m: MeshInfo) => `${m.bboxMax.map((v, k) => fmtQuantity('length', v - m.bboxMin[k], unit)).join(' × ')} ${unit}`.trim();
    const body = dialogLines(
      null,
      countsText(other.state),
      was && fit.size && t(`dlg.other.size.${fit.size}`, { a: size(was), b: size(now) }),
      fit.moved && t('dlg.other.place'),
      was && fit.triangles && t(`dlg.other.triangles.${fit.triangles}`, { a: fmtCount(was.triangleCount), b: fmtCount(now.triangleCount) }),
      !fit.fits && t('dlg.other.off'),
    );
    const keep: ChoiceButton = { id: 'keep', label: t('dlg.other.keep') }, anew: ChoiceButton = { id: 'new', label: t('dlg.restore.no') };
    return this.feedback.choose(t('dlg.other.title'), body, fit.fits ? [anew, { ...keep, kind: 'primary' }] : [keep, { ...anew, kind: 'primary' }], { about: 'model' });
  }

  /** The annotations just put on the screen are in no file of this model yet: they count as unsaved, and in a folder they are written at once. */
  private notInFile(): void {
    this.unsaved = true;
    this.store.history.markUnsaved();
    this.scheduleAutosave();
    if (this.modelPath !== null) void this.saveToFolder(false);
  }

  /** The annotations of a project as one text, as they would be on the screen for the open model: with the folder's settings where it is the folder's, and without a default frame nobody touched. */
  private textHere(state: Readonly<ProjectState>): string {
    const own = withoutGivenFrame(asRead(state));
    return annotationsText(this.modelPath === null ? own : this.withFolderSettings(own));
  }

  /** The place in the list stepping goes on from: the model being opened, the last one that could not be, else the one on the screen (−1: none of the folder's). */
  private stepFrom(): number {
    const at = this.opening ?? this.notOpened ?? this.modelPath;
    return at === null ? -1 : (this.workspace?.meshes.indexOf(at) ?? -1);
  }

  stepWorkspace(step: number): void {
    const ws = this.workspace;
    if (!ws || this.batch) return;
    const from = this.stepFrom();
    const i = Math.max(0, Math.min(ws.meshes.length - 1, from + step));
    if (i === from) return;
    // back to the one on the screen: it is still there
    if (ws.meshes[i] === this.modelPath) this.stopOpening();
    else void this.openWorkspaceMesh(i);
  }

  /** The next model (after the open one, round to the start) without a project, or with an IGES file to align. */
  nextUnstarted(): void {
    const ws = this.workspace;
    if (!ws || this.batch) return;
    const n = ws.meshes.length, from = this.stepFrom();
    for (let k = 1; k <= n; k++) {
      const i = (from + k + n) % n, path = ws.meshes[i];
      if (path !== this.modelPath && (!this.started(path) || this.pendingAlign.has(path))) {
        void this.openWorkspaceMesh(i);
        return;
      }
    }
    this.feedback.toast(t('workspace.allStarted'), 'info', 2000);
  }

  /**
   * File ▸ Import matching IGES (whole folder): each model's IGES file of the same name in its folder, read and judged (unit, and
   * whether it lies on the model) one model at a time in the batch worker; models whose project has that file imported already
   * are passed by. A summary, then on the user's word: those that lie on their model are imported into their projects (written
   * as any project file of the folder is), the others marked "to align", which opening one takes into the "Align vectors" mode
   * with its file. Files that cannot be read, and models whose project file cannot be used, are listed and leave the rest alone.
   */
  async importFolderIges(): Promise<void> {
    const ws = this.workspace, projects = this.files;
    if (!ws || !projects || this.batch) return;
    await this.flushFolderSave();
    type Ready = { path: string; iges: IgesFile; check: IgesCheck };
    const ready: Ready[] = [], toAlign: Array<{ path: string; igesPath: string; iges: IgesFile }> = [], failures: BatchFailure[] = [];
    /** The annotations a model of the folder has now (null: none); one whose project file cannot be used is not added to. */
    const present = async (path: string, sha: string): Promise<{ found: FoundProject | null; state: Readonly<ProjectState> | null }> => {
      const found = await this.findProject(path, sha), why = this.unusable(found);
      if (why) throw new Error(why);
      if (this.modelPath === path && this.store.state.mesh?.sha256 === sha) return { found: null, state: this.store.state };
      // (one of its own would hide the annotations it had under another name)
      const moved = found.kept ? null : await this.movedProject(path, sha);
      if (moved) throw new Error(`${t('dlg.moved.title')}: ${moved.from}`);
      return { found, state: found.kept };
    };
    let without = 0, already = 0;
    const host = this.startShown() ? this.startEl : this.viewportEl;
    const measurer = await createMeasurer(this.workerFactory());
    try {
      for (const [i, path] of ws.meshes.entries()) {
        if (this.workspace !== ws) return;
        const igesPath = igesFor(path, ws.iges);
        if (!igesPath) {
          without++;
          continue;
        }
        this.feedback.busy(`${t('import.folder.reading')} ${i + 1} / ${ws.meshes.length}`, host);
        try {
          const file = await ws.read(igesPath);
          const buffer = await file.arrayBuffer();
          const read = readIges(new TextDecoder('latin1').decode(buffer));
          if (!read.segments.length) throw new Error(t('import.none'));
          const iges: IgesFile = { name: file.name, sha256: await sha256Hex(buffer), read };
          const sha = await measurer.hash(i, await ws.read(path));
          const { state: project } = await present(path, sha);
          if (project?.imports.some((r) => r.sha256 === iges.sha256)) {
            measurer.drop(i);
            already++;
            continue;
          }
          const unit = project?.specimen.unit ?? readPref('unit', this.store.state.specimen.unit || 'mm');
          const check = await measurer.iges(i, read.segments, headerFactor(igesUnitMm(read.units), unit));
          if (check.judgement.aligned && check.arrows?.length) ready.push({ path, iges, check });
          else toAlign.push({ path, igesPath, iges });
        } catch (e) {
          measurer.drop(i);
          failures.push({ file: igesPath, reason: (e as Error)?.message ?? String(e) });
        }
      }
    } finally {
      measurer.dispose();
      this.feedback.busy(null);
    }
    if (this.workspace !== ws) return;
    if (!ready.length && !toAlign.length && !failures.length) {
      this.feedback.toast(already ? t('import.folder.already', { n: already }) : t('import.folder.none'), 'info');
      return;
    }
    const line = [t('import.folder.summary', { n: ready.length, m: toAlign.length, k: without }), already ? t('import.folder.already', { n: already }) : ''].filter(Boolean).join(' · ');
    const body = h(
      'div',
      { class: 'import-summary' },
      h('p', { id: 'import-folder-summary' }, line),
      failures.length ? h('p', { class: 'import-failed-head' }, t('import.folder.failed')) : null,
      failures.length ? h('ul', { class: 'import-failures mono', id: 'import-folder-failures' }, ...failures.map((f) => h('li', {}, `${f.file}: ${f.reason}`))) : null,
    );
    const something = ready.length + toAlign.length > 0;
    const choice = await this.feedback.choose(t('import.folder.title'), body, something ? [{ id: 'cancel', label: t('dlg.cancel') }, { id: 'import', label: t('import.folder.import'), kind: 'primary' }] : [{ id: 'cancel', label: t('dlg.close') }]);
    if (choice !== 'import' || this.workspace !== ws) return;
    let opened: { path: string; iges: IgesFile } | null = null, done = 0;
    for (const { path, iges, check } of ready) {
      const j = check.judgement;
      const record = { kind: 'iges-scars' as const, file: iges.name, sha256: iges.sha256, unitsFlag: iges.read.units.flag, unitsName: iges.read.units.name, scale: j.factor, transform: placementMatrix(placementOf(j.factor)), pairs: [], residual: j.residual };
      try {
        // what it has now, which another window or another model on the screen may have changed since it was checked
        const { found, state } = await present(path, check.info.sha256);
        // the open model: its own project, which the folder's copy follows
        if (!found) {
          importScars(this.store, check.arrows!, record);
          done++;
          continue;
        }
        const store = new ProjectStore(structuredClone(state as ProjectState | null) ?? this.freshProject(check.info, this.wsIds.get(path), true));
        importScars(store, check.arrows!, record);
        const stored = this.projectIndex?.get(projectPathFor(path)) ?? this.projectIndex?.get(legacyProjectPathFor(path));
        const file = serializeProject(store.state, __APP_VERSION__, stored && !found.waiting ? storedMeshResults(stored.derived, stored.state) : null);
        if (!found.waiting) projects.took(path, found.disk);
        const save: FolderSave = { path, sha256: check.info.sha256, text: JSON.stringify(file, null, 2), file, written: () => void (ws.writable || this.undownloaded.add(path)) };
        const out = await projects.write(save);
        if (out.kind === 'changed') {
          // by another window, in this very moment: nobody is asked about a model that is not on the screen, and the arrows can be imported again
          if (!found.waiting) projects.drop(path);
          throw new Error(t('dlg.changed.title'));
        }
        await this.folderSaved(projects, save, out, false);
        if (out.kind === 'written') done++;
      } catch (e) {
        this.feedback.toast(t('workspace.saveFailed', { msg: `${path}: ${(e as Error).message}` }), 'error');
      }
    }
    for (const a of toAlign) {
      this.pendingAlign.set(a.path, a.igesPath);
      if (this.modelPath === a.path) opened = { path: a.path, iges: a.iges };
    }
    this.sidebar.refresh('workspace');
    this.feedback.toast(t('import.folder.done', { n: done, m: toAlign.length }), 'info', 4000);
    if (opened) this.startAlign(opened.iges, opened.path);
  }

  /** Keep the open model's project file up to date in the folder (a read-only one: for the session). */
  private scheduleFolderSave(): void {
    if (this.modelPath === null) return;
    clearTimeout(this.folderSaveTimer);
    this.folderSaveTimer = window.setTimeout(() => void this.flushFolderSave(), 800);
  }

  /** Write what waits to be written into the folder, try once more what could not be, and wait for it (and for the user's word, where that has to be asked for now). */
  private async flushFolderSave(): Promise<void> {
    const files = this.files;
    if (!files) return;
    await Promise.all([this.folderSaveTimer ? this.saveToFolder(false) : null, this.retryFolderSaves()]);
    await files.settled();
  }

  /** Write the project file of the open model as it stands at this moment, into its place in the folder. `asked`: Save asked for it (it says where, and what is wrong each time). */
  private async saveToFolder(asked: boolean): Promise<void> {
    // the same contents are not written again a moment later
    clearTimeout(this.folderSaveTimer);
    this.folderSaveTimer = 0;
    const ws = this.workspace, files = this.files, path = this.modelPath, mesh = this.store.state.mesh;
    if (!ws || !files || path === null || !mesh) return;
    const file = this.keptProjectFile(), savedAt = this.store.history.stateId;
    const save: FolderSave = { path, sha256: mesh.sha256, text: JSON.stringify(file, null, 2), file, written: ws.writable ? this.savedMark(file, savedAt) : this.keptMark(path, savedAt), ...(this.retiring !== null && { retire: this.retiring }) };
    await this.folderSaved(files, save, await files.write(save), asked);
  }

  /** What came of a write into the folder: said where it matters, tried again, or the user asked which annotations stay. */
  private async folderSaved(files: ProjectFiles<FolderSave>, save: FolderSave, out: SaveOutcome, asked: boolean): Promise<void> {
    if (out.kind === 'written') save.written();
    // (the folder was left meanwhile)
    if (this.files !== files) return;
    const at = projectPathFor(save.path);
    if (out.kind === 'written') {
      if (!files.failing) this.folderTrouble = false;
      this.projectIndex?.add(at, structuredClone(save.file));
      if (save.retire && !out.left) this.projectIndex?.remove(save.retire);
      if (save.retire === this.retiring) this.retiring = null;
      for (const path of out.backups) this.feedback.toast(t('toast.backedUp', { path }), 'info', 6000);
      if (out.left) this.feedback.toast(t('workspace.saveFailed', { msg: `${out.left.path}: ${out.left.error.message}` }), 'error');
      if (asked) this.feedback.toast(t('toast.savedFolder', { path: at }));
      this.sidebar.refresh('workspace');
    } else if (out.kind === 'failed') {
      if (asked || !this.folderTrouble) this.feedback.toast(t('workspace.saveFailed', { msg: out.error.message }), 'error');
      this.folderTrouble = true;
      clearTimeout(this.retryTimer);
      this.retryTimer = window.setTimeout(() => void this.retryFolderSaves(), RETRY_FOLDER_MS);
    } else await this.askWhichStays(files, save.path, out.disk, asked);
  }

  /** Try again what could not be written into the folder; it says nothing when it goes through. */
  private async retryFolderSaves(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.retryTimer = 0;
    const files = this.files;
    if (files?.failing) for (const { save, outcome } of await files.retry()) await this.folderSaved(files, save, outcome, false);
  }

  /**
   * Another window or computer has changed the project file of the open model (`disk`) since this window read or wrote it: which annotations stay, those
   * or the ones on the screen. The others go into the backups. Until the user has said, nothing is written and the browser's autosave holds
   * what is on the screen; put off with Esc, which is said, it is asked again at the next Save, or when the model is opened again.
   */
  private async askWhichStays(files: ProjectFiles<FolderSave>, path: string, disk: ReadProject, asked: boolean): Promise<void> {
    const loaded = this.loaded;
    if (this.modelPath !== path || this.batch || this.askingWhich || (this.putOff && !asked)) return;
    this.flushAutosave();
    this.askingWhich = true;
    const choice = await this.feedback.choose(
      t('dlg.changed.title'),
      dialogLines(path, t('dlg.changed.onDisk', { what: countsText(disk.state) }), t('dlg.changed.here', { what: countsText(this.store.state) })),
      [
        { id: 'mine', label: t('dlg.changed.mine') },
        { id: 'disk', label: t('dlg.changed.disk'), kind: 'primary' },
      ],
      { about: 'model', firm: true },
    );
    this.askingWhich = false;
    if (this.files !== files || this.loaded !== loaded) return;
    this.putOff = !choice;
    if (!choice) this.feedback.toast(t('toast.notInFolder'), 'warn', 6000);
    if (choice === 'mine') {
      files.took(path, disk, true);
      await this.saveToFolder(asked);
    } else if (choice === 'disk') {
      // (an unfinished curve is kept with the others)
      this.tools?.cancel();
      if (!(await this.backUpScreen(files, path))) return;
      // as it is by now
      const later = await files.look(projectPathFor(path)).catch(() => disk);
      if (this.files !== files || this.loaded !== loaded) return;
      const taken = later.kind === 'project' && later.sha256 === disk.sha256 ? later : disk;
      files.drop(path);
      files.took(path, taken);
      clearAutosave(loaded!.info.sha256, path, { modifiedAt: this.store.state.modifiedAt });
      this.baseHash = annotationsHash(taken.state);
      this.projectIndex?.add(projectPathFor(path), structuredClone(taken.raw));
      this.applyProject(structuredClone(taken.state));
      this.sidebar.refresh('workspace');
    }
  }

  /** Put the annotations on the screen into the backups, as others are to take their place; false (and why is said): they could not be, so nothing may. */
  private async backUpScreen(files: ProjectFiles<FolderSave>, path: string): Promise<boolean> {
    try {
      this.feedback.toast(t('toast.backedUp', { path: await files.keep(path, JSON.stringify(this.projectFile(), null, 2)) }), 'info', 6000);
      return true;
    } catch (e) {
      this.feedback.toast(t('workspace.saveFailed', { msg: (e as Error).message }), 'error');
      return false;
    }
  }

  /**
   * For the moment the open model's project file (`file`, its state `savedAt`) has been written: the browser's autosave of the
   * model goes, and the state is saved (unless another model opened meanwhile), nothing being unsaved but the edits made since.
   */
  private savedMark(file: ProjectFile, savedAt: number): () => void {
    const loaded = this.loaded, path = this.modelPath;
    return () => {
      if (file.mesh) clearAutosave(file.mesh.sha256, path, file);
      if (this.loaded !== loaded) return;
      this.baseHash = annotationsHash(parseProjectFile(structuredClone(file)));
      this.store.history.markSaved(savedAt);
      if (this.store.history.stateId === savedAt) this.unsaved = false;
    };
  }

  /** The same for a read-only folder, where it is written for the session only: that is no file, so the edits are to be downloaded, and the browser's autosave is written all the same and stays. */
  private keptMark(path: string, savedAt: number): () => void {
    const loaded = this.loaded, edited = this.unsaved;
    return () => {
      // (else no more than its results came in since: nothing to download for)
      if (edited) this.undownloaded.add(path);
      if (this.loaded !== loaded || this.store.history.stateId !== savedAt) return;
      this.flushAutosave();
      this.unsaved = false;
    };
  }

  /** Models of a read-only folder edited and not downloaded since (the open one included). */
  private undownloadedCount(): number {
    const ws = this.workspace;
    if (!ws || ws.writable) return 0;
    const open = this.modelPath !== null && this.unsaved ? this.modelPath : null;
    return this.undownloaded.size + (open !== null && !this.undownloaded.has(open) ? 1 : 0);
  }

  /** The changes on the screen are in no file, nor in the browser's autosave. */
  private screenUnkept(): boolean {
    const { mesh, modifiedAt } = this.store.state;
    return !!mesh && this.unsaved && this.store.history.stateId !== this.givenAt && !autosaveHolds(mesh.sha256, this.modelPath, modifiedAt);
  }

  /** Leaving the folder (or the page) would lose edits: those not downloaded, or any that neither a file nor the browser's autosave has. */
  private lossOnLeaving(): 'dlg.closeModel.autosaveFailed' | 'dlg.closeModel.notDownloaded' | null {
    if (this.undownloadedCount() > 0) return 'dlg.closeModel.notDownloaded';
    return this.screenUnkept() || (this.batch && this.asideUnkept) || this.files?.allWaiting().some((s) => !autosaveHolds(s.sha256, s.path, s.file.modifiedAt)) ? 'dlg.closeModel.autosaveFailed' : null;
  }

  /** Before the model or the folder goes: whether the user agrees to what would be lost with it (nothing: not asked). */
  private async mayLeave(): Promise<boolean> {
    const loss = this.lossOnLeaving();
    return !loss || this.feedback.confirm(t('dlg.closeModel.title'), t(loss), t('dlg.closeModel.yes'), t('dlg.cancel'), { about: 'model' });
  }

  /** The same before another model takes the screen: what could not be written of a folder's model still waits, but one that is not the folder's would be gone. */
  private async mayDrop(): Promise<boolean> {
    this.flushAutosave();
    return this.modelPath !== null || !this.screenUnkept() || this.feedback.confirm(t('dlg.closeModel.title'), t('dlg.closeModel.autosaveFailed'), t('dlg.closeModel.yes'), t('dlg.cancel'), { about: 'model' });
  }

  /**
   * Read-only folder: every project written in this session, as LithicAnalyst/projects/… in one ZIP to unpack into the folder. The files of the
   * folder that are written over then are in it too, among the backups.
   */
  async downloadProjects(): Promise<void> {
    const ws = this.workspace;
    if (!ws?.session) return;
    await this.flushFolderSave();
    const { written, original } = ws.session;
    if (!written.size) return;
    const enc = new TextEncoder(), dec = new TextDecoder();
    const files = [...written].map(([name, data]) => ({ name, data: typeof data === 'string' ? enc.encode(data) : data }));
    const backedUp = new Set(files.filter((f) => f.name.startsWith(`${BACKUPS_DIR}/`)).map((f) => dec.decode(f.data)));
    const saved: Array<{ path: string; sha256: string }> = [];
    for (const { name, data } of [...files]) {
      const path = modelPathOf(name), project = path === null ? NO_PROJECT : readProjectText(data);
      if (path === null) continue;
      if (project.kind === 'project' && project.sha256) saved.push({ path, sha256: project.sha256 });
      const was = await original(name);
      if (!was || backedUp.has(dec.decode(was)) || dec.decode(was) === dec.decode(data)) continue;
      files.push({ name: await backupPathFor(path, new Date(), async (p) => files.some((f) => f.name === p) || ws.exists(p)), data: was });
    }
    if (this.folderSampling) files.push({ name: SAMPLING_FILE, data: enc.encode(JSON.stringify(this.folderSampling, null, 2)) });
    if (this.folderGm) files.push({ name: GM_CONFIG_FILE, data: enc.encode(JSON.stringify(this.folderGm, null, 2)) });
    if (this.folderFrame) files.push({ name: DEFAULT_FRAME_FILE, data: enc.encode(JSON.stringify({ source: this.folderFrame }, null, 2)) });
    const name = `${fileStem(ws.name, 'folder')}_projects.zip`;
    const outcome = await saveFile(name, zipStored(files), 'application/zip');
    if (outcome === 'saved') {
      this.undownloaded.clear();
      for (const { path, sha256 } of saved) autosaveDownloaded(sha256, path);
      this.feedback.toast(t('toast.saved', { name }));
    } else this.feedback.toast(t(outcome === 'declined' ? 'toast.declined' : outcome === 'busy' ? 'toast.busy' : 'export.zipFailed'), outcome === 'declined' ? 'info' : 'warn');
    this.sidebar.refresh('workspace');
  }

  batchInfo(): { kind: 'measure' | 'figures'; done: number; total: number; failed: number; paused: boolean; eta: number | null } | null {
    const b = this.batch;
    if (!b) return null;
    // the time per model so far (pauses left out) for the models left
    const active = performance.now() - b.started - b.pausedMs - (b.pausedAt ? performance.now() - b.pausedAt : 0);
    const eta = b.done > 0 && b.done < b.total ? ((active / b.done) * (b.total - b.done)) / 1000 : null;
    return { kind: b.kind, done: b.done, total: b.total, failed: b.failed, paused: b.pausedAt !== null, eta };
  }

  cancelBatch(): void {
    if (this.batch) this.batch.cancelled = true;
  }

  private startBatch(kind: 'measure' | 'figures', total: number): NonNullable<App['batch']> {
    const b = (this.batch = { kind, done: 0, total, failed: 0, cancelled: false, started: performance.now(), pausedMs: 0, pausedAt: null as number | null });
    this.sidebar.refresh('workspace');
    // the remaining time counts down between models too
    this.batchTimer = window.setInterval(() => this.sidebar.refresh('workspace'), 1000);
    return b;
  }

  private endBatch(): void {
    this.batch = null;
    clearInterval(this.batchTimer);
    this.sidebar.refresh('workspace');
  }

  /**
   * Somewhere to put the files of one export: a new folder `LithicAnalyst/<kind>/<time>/` of a
   * writable folder (files written as they come), or, for a read-only folder, a ZIP of the same
   * layout downloaded at the end. `finish` writes the manifest and says where it all went.
   */
  private async exportSink(kind: 'exports' | 'figures'): Promise<{ base: string; put: (name: string, data: string | Uint8Array) => Promise<void>; finish: (m: Omit<Manifest, 'files'>) => Promise<string | null> }> {
    const ws = this.workspace!;
    const base = await freshFolder(`${APP_DIR}/${kind}/${timeStamp(new Date())}`, (p) => ws.exists(p));
    const held: Array<{ name: string; data: Uint8Array }> = [];
    const names: string[] = [];
    const enc = new TextEncoder();
    const put = async (name: string, data: string | Uint8Array) => {
      names.push(name);
      if (ws.writable) await ws.write(`${base}/${name}`, data);
      else held.push({ name: `${base}/${name}`, data: typeof data === 'string' ? enc.encode(data) : data });
    };
    const finish = async (m: Omit<Manifest, 'files'>): Promise<string | null> => {
      await put('manifest.json', manifestJson({ ...m, files: [...names] }));
      if (ws.writable) return `${base}/`;
      const zip = `${fileStem(ws.name, 'folder')}_${kind}_${base.split('/').pop()}.zip`;
      const outcome = await saveFile(zip, zipStored(held), 'application/zip');
      return outcome === 'saved' ? zip : null;
    };
    return { base, put, finish };
  }

  private manifestBase(scope: Manifest['scope'], kind: Manifest['kind'], options: Record<string, unknown>): Omit<Manifest, 'files' | 'specimens' | 'failures'> {
    return {
      app: appInfo(),
      createdAt: new Date().toISOString(),
      scope,
      folder: this.workspace?.name ?? null,
      kind,
      options,
      parameters: { flake: FLAKE_PARAMETERS, symmetry: SYMMETRY_PARAMETERS, edgeAngle: EDGE_ANGLE_PARAMETERS, stationRegion: STATION_SIDE_PARAMETERS, edgeSinuosity: SINUOSITY_PARAMETERS, measuredLine: MEASURED_LINE_PARAMETERS, retouchIndex: RETOUCH_INDEX_PARAMETERS, workingEdge: WORKING_EDGE_PARAMETERS, sampling: { ...SAMPLING_PARAMETERS, settings: this.folderSampling ?? this.store.state.sampling }, gm: gmConfigSummary(this.folderGm ?? this.store.state.gm), gmTemplate: GM_TEMPLATE_PARAMETERS, tps: TPS_PARAMETERS, normalFrame: NORMAL_FRAME, profile: PROFILE_PARAMETERS, ...(this.workspace ? { defaultFrame: this.defaultFrame() } : {}) },
      gm: gmManifest(this.folderGm ?? this.store.state.gm, this.store.state.specimen.type, [this.store.state]),
      duplicateNames: this.wsDuplicates,
    };
  }

  /** "Done N, failed M", and where the files went. */
  private batchToast(done: number, failures: readonly BatchFailure[], where: string | null): void {
    const parts = [t('batch.done', { n: done, m: failures.length })];
    if (where) parts.push(t('batch.written', { path: where }));
    this.feedback.toast(parts.join(' · '), failures.length ? 'warn' : 'info', 6000);
  }

  /** The batch worker (inlined into the page); null where workers cannot be made. */
  private workerFactory(): (() => Worker) | null {
    return typeof Worker === 'function' ? () => new BatchWorker() : null;
  }

  /**
   * The model on the screen with its annotations, saved, before a batch run shows others in its place: the function returned puts it back as
   * it was (without the undo steps; none was open: none is). Nothing of it is read again, so neither its file nor the user has to be asked.
   */
  private async rememberScreen(): Promise<() => void> {
    // (an unfinished curve is kept with the others)
    this.tools?.cancel();
    await this.flushFolderSave();
    const { loaded, modelPath, projectHandle, unsaved, savedUnfinished, putOff, baseHash, retiring } = this;
    const { dirty, stateId } = this.store.history;
    const state = structuredClone(this.store.state) as ProjectState;
    this.flushAutosave();
    this.asideUnkept = this.screenUnkept();
    return () => {
      this.asideUnkept = false;
      if (this.loaded === loaded) return;
      if (!loaded) {
        this.clearScreen();
        return;
      }
      // (what its view let go of)
      loaded.geometry.computeBoundsTree();
      this.installMesh(loaded, undefined, modelPath);
      this.applyProject(state, null);
      Object.assign(this, { projectHandle, unsaved, savedUnfinished, putOff, baseHash, retiring });
      if (dirty) this.store.history.markUnsaved();
      if (stateId === this.givenAt) this.givenAt = this.store.history.stateId;
      if (unsaved) this.scheduleAutosave();
    };
  }

  /** Summary export (whole folder): the tables of every model, merged by kind, in a new export folder. `points`: which files of the points for geometric morphometrics (none: they are not made). */
  private async exportFolder(bom: boolean, points: GmKinds): Promise<void> {
    const ws = this.workspace;
    if (!ws || this.batch) return;
    await this.flushFolderSave();
    if (this.batch || this.workspace !== ws) return;
    const batch = this.startBatch('measure', ws.meshes.length);
    let measurer: MeshMeasurer | null = null;
    try {
      const index = this.projectIndex!;
      await index.ready();
      measurer = await createMeasurer(this.workerFactory());
      const specimens: BatchSpecimen[] = [];
      const listed: Manifest['specimens'] = [];
      const failures: BatchFailure[] = [];
      const pairing: ModelPairing = { hashes: new Map(), given: new Set() };
      for (const [i, path] of ws.meshes.entries()) {
        if (batch.cancelled) break;
        // each model on its own: one that cannot be read or measured is listed and left out
        try {
          const { specimens: rows, entries } = await this.folderSpecimen(i, path, index, measurer, pairing, (reason) => {
            failures.push({ file: path, reason });
            batch.failed++;
          });
          specimens.push(...rows);
          listed.push(...entries);
        } catch (e) {
          failures.push({ file: path, reason: e instanceof Error ? e.message : String(e) });
          measurer.drop(i);
          batch.failed++;
        }
        batch.done++;
        this.sidebar.refresh('workspace');
      }
      if (batch.cancelled) return;
      const sink = await this.exportSink('exports');
      const measured = await this.resultsOfFolder(specimens, measurer, batch, failures);
      if (batch.cancelled) return;
      // (one entry a specimen, in their order)
      listed.forEach((x, i) => (x.surface_slab_mm = measured[i].edgeAngles[0]?.slab_mm ?? null));
      const files = await runSliced(batchOutputsSteps(measured, { excelBom: bom }));
      if (batch.cancelled) return;
      for (const f of files) await sink.put(f.suffix, f.text);
      // the same points on every specimen (each model's first project file)
      const config = this.folderGm ?? this.store.state.gm;
      let gm: ReturnType<typeof gmOutputs> | null = null;
      if (points.tables || points.other) {
        await this.gmOfFolder(measured.filter(isPrimary), config, measurer, failures);
        gm = gmOutputs(measured, { excelBom: bom }, points);
        for (const f of gm.files) await sink.put(GM_FOLDER + f.suffix, f.text);
      }
      if (failures.length) await sink.put('failures.csv', failuresCsv(failures, bom));
      const where = await sink.finish({
        ...this.manifestBase('folder', 'tables', { excelBom: bom, worker: measurer.inWorker }),
        specimens: listed,
        failures,
        framesToCheck: framesToCheck(measured),
        ...(gm && {
          gmSkipped: gm.skipped,
          gmIncomplete: gm.incomplete,
          gmUncertain: gm.uncertain,
          gm: gmManifest(config, (gm.written[0]?.state ?? this.store.state).specimen.type, gm.written.map((s) => s.state)),
        }),
      });
      this.batchToast(specimens.filter(isPrimary).length, failures, where);
    } catch (e) {
      this.feedback.toast((e as Error).message, 'error');
    } finally {
      measurer?.dispose();
      this.endBatch();
    }
  }

  /**
   * A summary's specimens with the folder's settings (without any kept there, each project's own): what a project file stored stands when it
   * was measured with them; the rest, and what a sweep asks for, is measured on the model in the batch worker, one after the other and
   * counted on in the progress. One that fails keeps its other tables.
   */
  private async resultsOfFolder(found: readonly BatchSpecimen[], measurer: MeshMeasurer, batch: NonNullable<App['batch']>, failures: BatchFailure[]): Promise<BatchSpecimen[]> {
    const ws = this.workspace!;
    const specimens = found.map((s) => withSampling(s, this.folderSampling));
    const todo = specimens.flatMap((s, i) => {
      const asked = resultsToMeasure(s);
      return asked ? [{ i, asked }] : [];
    });
    batch.total += todo.length;
    for (const { i, asked } of todo) {
      if (batch.cancelled) return specimens;
      this.sidebar.refresh('workspace');
      const s = specimens[i];
      let got: ProjectResults | null = null;
      try {
        got = await measurer.results(await ws.read(s.file), s.state, asked);
      } catch (e) {
        failures.push({ file: s.file, reason: e instanceof Error ? e.message : String(e) });
        batch.failed++;
      }
      specimens[i] = withResults(s, asked, got);
      batch.done++;
    }
    this.sidebar.refresh('workspace');
    return specimens;
  }

  /** The open model's edge angles, whose stations say how many rows there will be; none while they are due (then by the curves' lengths). */
  private countedCurves(): ReadonlyArray<EdgeAngleResult & { curveId: string }> {
    return this.due.has('edgeAngles') || this.due.has('measures') ? [] : this.edgeAngleCurves();
  }

  /** The folder's files that take in a sweep, with about how many rows each will have: of the project files there are, with the folder's settings. */
  private folderAngleRows(): Array<(typeof ANGLE_FILES)[number] & { rows: number }> {
    // the open model as it is now in the place of its own project file; the files of its other annotators have rows of their own
    const open = this.modelPath, kept = open === null ? [] : [projectPathFor(open), legacyProjectPathFor(open)];
    const others = (this.projectIndex?.all() ?? []).filter((p) => !kept.includes(p.path));
    const all: Array<{ st: Readonly<ProjectState>; curves: ReadonlyArray<{ curveId?: string; stations: readonly unknown[] }> }> = [
      ...(open === null ? [] : [{ st: this.store.state, curves: this.countedCurves() }]),
      ...others.map((p) => ({ st: { ...p.state, sampling: this.folderSampling ?? p.state.sampling }, curves: (p.derived.edgeAngles as { curves?: EdgeAngleResult[] } | null | undefined)?.curves ?? [] })),
    ];
    const rows = all.map((x) => expectedAngleRows(x.st, x.curves));
    return ANGLE_FILES.filter((f) => all.some((x) => takesSweep(x.st, f.rowsOf))).map((f) => ({ ...f, rows: rows.reduce((n, r) => n + r[f.rowsOf], 0) }));
  }

  /**
   * One model of a summary export: its checksum finds its projects (the index; `pairing`: each goes with one model of the folder),
   * one set of rows each (its own project first); their stored results are used when they can stand for the model, else the model is
   * read and measured (in the worker). The open model uses what is on screen. Along a project's frames the model is always measured anew; when
   * only that fails (`fail`: why), the rest stays. One whose own project file cannot be used fails too: it has no rows but those of other
   * observers' files, and never those of a model without annotations.
   */
  private async folderSpecimen(i: number, path: string, index: ProjectIndex, measurer: MeshMeasurer, pairing: ModelPairing, fail: (reason: string) => void): Promise<{ specimens: BatchSpecimen[]; entries: Manifest['specimens'] }> {
    const ws = this.workspace!;
    const sha = await measurer.hash(i, await ws.read(path));
    pairing.hashes.set(path, sha);
    const hashOf = async (model: string): Promise<string | null> => {
      const known = pairing.hashes.get(model);
      if (known !== undefined) return known;
      const j = ws.meshes.indexOf(model);
      const other = await ws
        .read(model)
        .then((f) => measurer.hash(j, f))
        .catch(() => null);
      measurer.drop(j);
      pairing.hashes.set(model, other);
      return other;
    };
    const own = projectPathFor(path), old = legacyProjectPathFor(path);
    const asBatch = (p: IndexedProject): BatchProject => ({ path: p.path, state: p.state, derived: p.derived, appVersion: p.appVersion });
    // (its own as it is now, or as this window could not write it yet)
    const why = this.unusable(await this.findProject(path, sha));
    let projects = (await index.forModel(path, sha, ws.meshes, hashOf, pairing.given)).map(asBatch);
    // the copy an earlier version kept next to the model gives way to the one in LithicAnalyst/projects
    if (projects.some((p) => p.path === own)) projects = projects.filter((p) => p.path !== old);
    if (why) {
      if (!projects.length) throw new Error(why);
      fail(why);
    }
    let primary = projects.find((p) => p.path === own) ?? projects.find((p) => p.path === old) ?? projects[0] ?? null;
    const loaded = this.loaded, base = this.measureBase;
    const st = this.store.state;
    const kept = !!primary && (primary.path === own || primary.path === old);
    // the model on screen, by its place in the folder (another file there may be the same model, with annotations of its own); opened
    // and not worked on, it has nothing to put beside what other observers' project files say
    const open = !why && this.modelPath === path && st.mesh?.sha256 === sha && !!loaded && !!base && (kept || !projects.length || st.modifiedAt !== st.createdAt);
    let measure: (p: BatchProject, k: number) => ModelMeasures;
    const along = new Map<BatchProject, AlongFrames>();
    if (open) {
      // the open model: its current annotations and results
      measurer.drop(i);
      const live: BatchProject = {
        path: kept ? primary!.path : own,
        state: structuredClone(this.store.state) as ProjectState,
        // (as its project file would be read: nothing of it while some is still being computed, and it is measured like the others)
        derived: upgradeDerived({ ...this.projectFile().derived }),
        appVersion: __APP_VERSION__,
      };
      projects = kept ? projects.map((p) => (p === primary ? live : p)) : [live, ...projects];
      primary = live;
      const positions = loaded!.geometry.getAttribute('position').array as Float32Array;
      const vertices = this.vertexAxes();
      // (length, width and thickness are the same along any frame: measured once)
      const auto = this.auto ?? autoMeasurements(positions, base!, loaded!.offset, this.flakeMorph?.loaded === loaded ? this.flakeMorph.value : undefined).auto;
      for (const p of projects) along.set(p, await runSliced(alongFramesSteps(positions, loaded!.geometry.index!.array as Uint32Array, loaded!.offset, framesAsked(p.state))));
      measure = (p) => ({ along: along.get(p), auto, vertices, box: frameMeasures(positions, base!, p.state.specimen.frame, loaded!.offset).box });
    } else {
      const fresh: BatchProject = { path: null, state: emptyProject(), derived: {}, appVersion: __APP_VERSION__ };
      fresh.state.specimen.id = this.wsIds.get(path) ?? baseName(path).replace(/\.[^.]+$/, '');
      primary ??= fresh;
      const asked = projects.length ? projects : [primary];
      const frames = asked.map((p) => framesAsked(p.state));
      let unread: unknown = null;
      if (frames.some((f) => f.size || f.profile)) {
        try {
          const got = await measurer.along(i, frames);
          asked.forEach((p, k) => along.set(p, got[k]));
        } catch (e) {
          unread = e;
        }
      }
      if (projects.length && projects.every((p) => savedResultsUsable(p, __APP_VERSION__))) {
        measurer.drop(i);
        measure = (p) => ({ ...savedMeasures(p), along: along.get(p) });
      } else {
        const m = await measurer.measure(i, asked.map((p) => p.state.specimen.frame));
        measure = (p) => ({ along: along.get(p), auto: m.auto, vertices: m.vertices, box: m.boxes[Math.max(0, asked.indexOf(p))] });
      }
      if (unread) fail(unread instanceof Error ? unread.message : String(unread));
    }
    const rows = projects.map((p, k) => ({ project: p, measures: measure(p, k) }));
    const specimens = batchSpecimens(path, { project: primary, measures: measure(primary, -1) }, rows);
    // one entry per project file, as the rows
    const of = new Map(rows.map((r) => [r.project.state, r.project.path]));
    return { specimens, entries: specimens.map((x) => ({ id: x.state.specimen.id, file: path, sha256: sha, project: x.state === primary.state ? primary.path : (of.get(x.state) ?? null), annotator: x.state.specimen.annotator, size_s: specimenSize(x.auto.volume) })) };
  }

  /** Wait until what a figure shows is computed: the measurements, the regions, the planes (those fitted to a region come after it), and where planes and sections cut the model. */
  private async settled(): Promise<void> {
    const t0 = performance.now();
    const due = (what: StoredResult) => this.due.get(what)?.failed === false;
    while (performance.now() - t0 < 120_000) {
      const st = this.store.state;
      const cutsDone = (ids: string[]) => ids.every((id) => !!this.cuts.get(id)?.lines);
      const planes = this.figure.overlays.planes ? this.planes.filter((p) => p.valid && this.store.plane(p.id)?.visible).map((p) => p.id) : [];
      const ready = !!this.measureBase && (!st.regions.length || (!!this.regions && !due('regions') && !due('planes'))) && cutsDone(planes) && cutsDone(st.sections.filter((x) => x.inFigure).map((x) => x.id));
      if (ready) return;
      await nextFrame();
    }
  }

  /** Rendering needs the page in front: wait while it is in the background (shown as paused). */
  private async whileHidden(batch: NonNullable<App['batch']>): Promise<void> {
    if (document.visibilityState !== 'hidden') return;
    batch.pausedAt = performance.now();
    this.sidebar.refresh('workspace');
    await new Promise<void>((resolve) => {
      const on = () => {
        if (document.visibilityState === 'hidden') return;
        document.removeEventListener('visibilitychange', on);
        resolve();
      };
      document.addEventListener('visibilitychange', on);
    });
    batch.pausedMs += performance.now() - batch.pausedAt;
    batch.pausedAt = null;
    this.sidebar.refresh('workspace');
  }

  /** The figure of every model, with the same presentation settings, in a new figures folder (by the models' subfolders). */
  private async batchFigures(format: 'png' | 'svg'): Promise<void> {
    const ws = this.workspace;
    if (!ws || this.batch) return;
    const back = await this.rememberScreen();
    if (this.batch || this.workspace !== ws) return;
    const batch = this.startBatch('figures', ws.meshes.length);
    // keep the screen on (if the browser lets us); taken again after the page was in the background
    type Lock = { release(): Promise<void> };
    let lock: Lock | null = null;
    const wake = async () => {
      try {
        lock = (await (navigator as unknown as { wakeLock?: { request(k: string): Promise<Lock> } }).wakeLock?.request('screen')) ?? null;
      } catch {
        lock = null;
      }
    };
    await wake();
    const failures: BatchFailure[] = [];
    const listed: Manifest['specimens'] = [];
    const toCheck: ReturnType<typeof framesToCheck> = [];
    try {
      const sink = await this.exportSink('figures');
      await this.projectIndex!.ready();
      const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
      const own = modelNames(ws.meshes.map((path) => folderOf(path) + fileStem(this.projectIndex!.get(projectPathFor(path))?.state.specimen.id || this.wsIds.get(path)!)));
      for (const path of ws.meshes) {
        if (batch.cancelled) break;
        if (document.visibilityState === 'hidden') {
          await this.whileHidden(batch);
          await wake();
        }
        try {
          const trouble = await this.openFolderModel(path, true);
          if (trouble) throw new Error(trouble);
          await this.settled();
          await nextFrame();
          const fig = this.makeFigure();
          if (!fig) throw new Error(t('batch.noFigure'));
          await sink.put(`${own(folderOf(path) + this.stem(), fileStem(baseName(path)))}_figure.${format}`, format === 'png' ? await fig.png() : await fig.svg());
          const st = this.store.state;
          listed.push({ id: st.specimen.id, file: path, sha256: st.mesh?.sha256 ?? null, project: this.projectOf(path) ?? (await this.movedProject(path, st.mesh!.sha256))?.path ?? null, annotator: st.specimen.annotator, size_s: this.specimenSizeS() });
          toCheck.push(...framesToCheck([{ file: path, state: st }]));
        } catch (e) {
          const msg = e instanceof FigureError && e.code === 'tooLarge' ? t('figure.tooLarge', { msg: e.message }) : e instanceof Error ? e.message : String(e);
          failures.push({ file: path, reason: msg });
          batch.failed++;
        }
        batch.done++;
        this.sidebar.refresh('workspace');
      }
      if (!batch.cancelled) {
        if (failures.length) await sink.put('failures.csv', failuresCsv(failures, this.display.excelBom));
        const where = await sink.finish({ ...this.manifestBase('folder', 'figures', { format, figure: structuredClone(this.figure) }), specimens: listed, failures, framesToCheck: toCheck });
        this.batchToast(listed.length, failures, where);
      }
    } catch (e) {
      this.feedback.toast((e as Error).message, 'error');
    } finally {
      await (lock as Lock | null)?.release().catch(() => {});
      back();
      this.endBatch();
    }
  }

  // ------------------------------------------------------------ export

  /** The data files the current mode exports (figures and sections have their own buttons). */
  private exportables(bom: boolean): Exportable[] {
    const st = this.store.state;
    const stem = this.stem();
    const opts = { excelBom: bom };
    const csv = (key: string, label: string, suffix: string, available: boolean, text: Exportable['text'], chosen = available): Exportable => ({ key, label, name: `${stem}_${suffix}`, available, chosen, text });
    // the specimen frame, for the coordinates of the other files (without one its row is empty: there, but not chosen beforehand)
    const frames = csv('frames', t('export.frames'), 'frames.csv', true, () => framesCsv(st, this.frameSize(), opts), !!st.specimen.frame);
    const profile: Exportable = { ...csv('profile', t('export.profile'), 'profile.csv', !!profileFrame(st), () => this.profileText(opts)), why: t(this.isFlake() ? 'flake.empty.no_axis' : 'measure.noFrame') };
    const indices = this.retouchIndex?.indices ?? null;
    const retouchFiles = () => [
      csv('retouch-stations', t('export.retouchStations'), 'retouch_stations.csv', !!indices?.stations.length, () => retouchStationsCsv(st, indices, opts)),
      csv('retouch-regions', t('export.retouchRegions'), 'retouch_regions.csv', !!indices?.segments.length, () => retouchRegionsCsv(st, indices, opts)),
      csv('invasiveness', t('export.invasiveness'), 'invasiveness.csv', !!indices?.penetration.length, () => invasivenessCsv(st, indices, opts)),
    ];
    const workingEdges = () => csv('working-edges', t('export.workingEdges'), 'working_edges.csv', this.workingEdgeDetails().length > 0, () => workingEdgesCsv(st, this.workingEdgeDetails().map((d) => d.row), opts));
    if (this.mode === 'annotate') {
      const lm = this.landmarks;
      return [
        csv('scar-vectors', t('export.csv'), 'scar_vectors.csv', st.scars.some(hasVector), () => scarVectorCsv(st, opts, this.configResult, this.startRegions())),
        // a core's; a flake has none
        ...(this.isCore()
          ? [
              csv('configuration', t('export.configuration'), 'configuration.csv', !!this.configResult, () => configurationCsv(st, this.configResult, opts)),
              csv('flaking-surfaces', t('export.flakingSurfaces'), 'flaking_surfaces.csv', !!this.configResult?.surfaces.length, () => flakingSurfacesCsv(st, this.configResult, opts)),
            ]
          : []),
        csv('curves', t('export.curvesCsv'), 'curves.csv', st.curves.length > 0, () => curveCsv(st, opts, this.edgeSinuosityRings())),
        csv('regions', t('export.regions'), 'regions.csv', !!this.regions?.results.length, () => regionsCsv(st, this.regions?.results ?? [], opts)),
        ...(this.isCore() && facesOf(st).length ? [csv('core-faces', t('export.coreFaces'), 'core_faces.csv', !!this.regions, () => coreFacesCsv(st, this.regions?.results ?? [], this.coreFaces, opts))] : []),
        frames,
        ...(this.isGeneric()
          ? []
          : [
              csv('relations', t('export.relations'), 'relations.csv', st.relations.length > 0, () => relationsCsv(st, opts)),
              csv('series', t('export.series'), 'series.csv', st.sequences.some((q) => q.scarIds.length), () => seriesCsv(st, opts)),
            ]),
        csv('landmarks-tps', t('export.landmarksTps'), 'landmarks.tps', lm.rows.length > 0, () => landmarksTps(st, lm)),
        csv('landmarks-fcsv', t('export.landmarksFcsv'), 'landmarks.fcsv', lm.rows.length > 0, () => landmarksFcsv(lm, st.specimen.unit)),
        csv('landmarks-csv', t('export.landmarksCsv'), 'landmarks.csv', lm.rows.length > 0, () => landmarksCsv(st, lm, opts)),
        ...this.gmExportables(stem, opts),
      ];
    }
    if (this.mode === 'retouch')
      return [
        csv('flakes', t('export.flakes'), 'flakes.csv', !!this.flake, () => flakesCsv(st, this.flake?.measures ?? null, opts, indices)),
        ...retouchFiles(),
        csv('retouch-angles', t('export.retouchAngles'), 'retouch_angles.csv', this.retouchAngleCurves().length > 0, () => retouchAnglesCsv(st, this.retouchAngleCurves(), opts)),
        workingEdges(),
      ];
    if (this.mode === 'measure') {
      // a sweep's angles are worked out as the file is written, with those of the distances added
      const [edge, flake] = ANGLE_FILES;
      const rows = expectedAngleRows(st, this.countedCurves());
      const expected = (f: (typeof ANGLE_FILES)[number]) => (takesSweep(st, f.rowsOf) ? { rows: rows[f.rowsOf] } : {});
      const edgeAngles: Exportable = {
        ...csv(edge.key, t(edge.label), edge.name, allPcts(st.sampling.edge).length > 0 && this.edgeAngleCurves().length > 0, () => this.edgeAnglesText(opts)),
        ...expected(edge),
      };
      const sinuosity = csv('edge-sinuosity', t('export.edgeSinuosity'), 'edge_sinuosity.csv', st.curves.some((c) => measuresEdgeAngle(c, st.specimen.type)), () => edgeSinuosityCsv(st, this.edgeSinuosityRings(), opts));
      return [
        // a flake's files; a core and a generic specimen have their edges' alone
        ...(this.isFlake()
          ? [
              csv('flakes', t('export.flakes'), 'flakes.csv', !!this.flake, () => flakesCsv(st, this.flake?.measures ?? null, opts, indices)),
              { ...csv(flake.key, t(flake.label), flake.name, !!this.flake && allPcts(st.sampling.edge).length + allPcts(st.sampling.bulb).length > 0, () => this.flakeAnglesText(opts)), ...expected(flake) },
              edgeAngles,
              sinuosity,
              csv('retouch-angles', t('export.retouchAngles'), 'retouch_angles.csv', this.retouchAngleCurves().length > 0, () => retouchAnglesCsv(st, this.retouchAngleCurves(), opts)),
              ...retouchFiles(),
              workingEdges(),
            ]
          : [edgeAngles, sinuosity]),
        csv('measurements', t('export.measurements'), 'measurements.csv', !!this.auto, () => measurementsCsv(st, this.auto, opts, this.regions?.totals ?? null, this.currentFile())),
        frames,
        profile,
        csv('manual', t('export.manualMeasurements'), 'manual_measurements.csv', st.measurements.length > 0, () => manualMeasurementsCsv(st, opts)),
        csv('planes', t('export.planes'), 'planes.csv', st.planes.length > 0, () => planesCsv(st, this.planes, opts)),
        csv('symmetry', t('export.symmetry'), 'symmetry.csv', st.symmetry.length > 0, () => symmetryCsv(st, this.symmetryValues(), opts)),
      ];
    }
    if (this.mode === 'compare') {
      // not while it is being recomputed (the previous result would be written)
      const a = this.agreementBusyFlag || this.agreementStale ? null : this.agreement;
      const id = st.specimen.id || stem;
      return [
        csv('agreement', t('export.agreement'), 'agreement.csv', !!a, () => agreementCsv(id, a?.rows ?? [], st.specimen.unit, opts)),
        csv('agreement-summary', t('export.agreementSummary'), 'agreement_summary.csv', !!a, () => agreementSummaryCsv(id, a?.summary ?? [], st.specimen.unit, opts)),
      ];
    }
    return [];
  }

  /**
   * The points for geometric morphometrics, in a folder of their own: one item for all the tables, one for the formats of other programs. By a flake's grids only when it has them all;
   * any other way what it lacks is written as NA.
   */
  private gmExportables(stem: string, opts: CsvOptions): Exportable[] {
    const st = this.store.state, g = this.gm, { type } = st.specimen;
    if (type !== 'flake' && !gmInUse(st.gm, type)) return [];
    const available = !!g && (type === 'flake' && g.method !== 'template' ? g.complete : g.rows.some((r) => !r.missing));
    const item = (key: string, label: string, kinds: GmKinds): Exportable => ({
      key,
      label,
      name: GM_FOLDER,
      available,
      chosen: false,
      text: () => gmFiles(st, this.gm!, this.currentFile(), opts, kinds).map((f) => ({ name: `${GM_FOLDER}${stem}_${f.suffix}`, text: f.text })),
    });
    return [
      { ...item('gm', t('export.gm'), { tables: true, other: false }), chosen: available, ...(available ? { beside: gmCountText(g.rows.length, 1) } : { why: t('gm.incomplete') }) },
      { ...item('gm-other', t('export.gmOther'), { tables: false, other: true }), under: true },
    ];
  }

  /** What a summary's tables of the points will hold, as far as the project files tell (null: none is asked for). */
  private gmOfFolderExpected(): { points: number; specimens: number } | null {
    const states = (this.workspace?.meshes ?? []).flatMap((p) => this.modelProject(p)?.state ?? []);
    return gmExpected(states, this.folderGm ?? this.store.state.gm);
  }

  /** profile.csv of the open specimen: worked out for the file alone. */
  private async profileText(opts: CsvOptions): Promise<string> {
    const st = this.store.state, { geometry, offset } = this.loaded!;
    const { profile } = await runSliced(alongFramesSteps(geometry.getAttribute('position').array as Float32Array, geometry.index!.array as Uint32Array, offset, { ...framesAsked(st), size: null }));
    return profileCsv(st, profile, opts);
  }

  /** edge_angles.csv and flake_angles.csv of the open specimen: at the distances added, and a sweep's. */
  private async edgeAnglesText(opts: CsvOptions): Promise<string> {
    const st = this.store.state;
    return edgeAnglesCsv(st, takesSweep(st, 'edge') ? await this.sweptEdgeAngles() : this.edgeAngleCurves(), opts, this.stationRegions());
  }

  private flakeAnglesText(opts: CsvOptions): string {
    const { edge, bulb } = this.store.state.sampling;
    return flakeAnglesCsv(this.store.state, this.flakeAnglesAt({ epa: allPcts(edge), bulb: allPcts(bulb) }), opts);
  }

  /** The edge angles at every distance, the sweep's and those added (in slices, with how far it is over the view), on the sections there are (cut again when they end too soon): nothing of it is kept. */
  private async sweptEdgeAngles(): Promise<Array<EdgeAngleResult & { curveId: string }>> {
    const st = this.store.state, loaded = this.loaded;
    const pcts = allPcts(st.sampling.edge), size = this.specimenSizeS(), reach = this.edgeReach();
    const curves = st.curves.filter((c) => measuresEdgeAngle(c, st.specimen.type));
    const out: Array<EdgeAngleResult & { curveId: string }> = [];
    try {
      for (const [i, c] of curves.entries()) {
        this.feedback.busy(`${t('sampling.sweep')} ${i + 1} / ${curves.length}`, this.viewportEl);
        const input = this.edgeInput(c);
        if (!input) break;
        const known = this.edgeResults.get(c.id)?.sections;
        const sections = known && known.reach >= reach ? known : await runSliced(edgeSectionsSteps(input, reach));
        if (!sections || this.loaded !== loaded) continue;
        out.push({ curveId: c.id, ...(await runSliced(edgeAnglesOnSteps({ ...input, size, pcts }, sections))) });
      }
    } finally {
      this.feedback.busy(null);
    }
    return out;
  }

  /** The open model's file: its path in the folder, else its file name. */
  private currentFile(): string {
    return this.modelPath ?? this.store.state.mesh?.fileName ?? '';
  }

  /**
   * Pick the files to export; several go into one ZIP archive. With a folder open, the
   * scope can be the whole folder (the summary export), and either goes into a new
   * folder LithicAnalyst/exports/<time>/ (a ZIP of that layout for a read-only folder);
   * the files of a model opened from elsewhere are downloaded, as without a folder.
   */
  openExport(): void {
    if (!this.hasMesh()) return;
    const files = this.exportables(false);
    if (!files.length) return;
    const ws = this.workspace, st = this.store.state;
    const boxes = files.map((f) =>
      h('input', { type: 'checkbox', id: `export-file-${f.key}`, 'data-key': f.key, checked: f.chosen, disabled: !f.available }) as HTMLInputElement,
    );
    const bom = h('input', { type: 'checkbox', id: 'export-bom', checked: this.display.excelBom }) as HTMLInputElement;
    /** A row of a list: its box (none: written anyway), what it is, what is said beside it, its file. */
    const row = (box: HTMLInputElement | null, label: string, beside: HTMLElement | null, file: string, cls = '') =>
      h(box ? 'label' : 'div', { class: `ctl-check export-item${cls}`, ...(box ? { for: box.id } : {}) }, box, h('span', {}, label), beside, h('span', { class: 'mono export-name' }, file));
    const said = (id: string, text: string) => h('span', { class: 'mono export-rows', id: `export-rows-${id}` }, text);
    const besideOf = (f: Exportable): HTMLElement | null => {
      if (f.rows !== undefined) return said(f.key, t('export.rows', { n: fmtCount(f.rows) }));
      if (f.beside) return said(f.key, f.beside);
      return !f.available && f.why ? h('span', { class: 'export-why' }, f.why) : null;
    };
    const list = h('div', { class: 'export-files', id: 'export-files' }, ...files.map((f, i) => row(boxes[i], f.label, besideOf(f), f.name, `${f.available ? '' : ' is-empty'}${f.under ? ' is-under' : ''}`)));
    // frames no one has checked, where the files go by them
    const toCheck = { specimen: files.some((f) => f.key === 'frames') && st.specimen.frame?.checked === false ? 1 : 0, folder: this.workspaceInfo()?.framesToCheck.filter(Boolean).length ?? 0 };
    const note = h('p', { class: 'export-note', id: 'export-frames-to-check' });
    const say = (n: number) => {
      note.hidden = !n;
      note.textContent = t(n === 1 ? 'export.framesToCheck.one' : 'export.framesToCheck', { n: fmtCount(n) });
    };
    say(toCheck.specimen);
    // the whole folder: every table there is; how much a sweep comes to, and whether the points for geometric morphometrics are made (a template's take a while) and in which formats
    const swept = ws ? this.folderAngleRows() : [];
    const points = ws ? this.gmOfFolderExpected() : null;
    const folderBox = (key: string, checked: boolean) => h('input', { type: 'checkbox', id: `export-folder-${key}`, checked }) as HTMLInputElement;
    const gmBox = folderBox('gm', !!points), gmOtherBox = folderBox('gm-other', false);
    const folderList = h(
      'div',
      { class: 'export-files', id: 'export-folder-files', hidden: true },
      ...swept.map((f) => row(null, t(f.label), said(`folder-${f.key}`, t('export.rows', { n: fmtCount(f.rows) })), f.name)),
      ...(points ? [row(gmBox, t('export.gm'), said('folder-gm', gmCountText(points.points, points.specimens)), GM_FOLDER), row(gmOtherBox, t('export.gmOther'), null, GM_FOLDER, ' is-under')] : []),
    );
    let scope: 'specimen' | 'folder' = 'specimen';
    const scopes = ws
      ? segmented('export-scope', t('export.scope'), [
          { value: 'specimen', label: t('export.scope.specimen') },
          { value: 'folder', label: t('export.scope.folder') },
        ], scope, (v) => {
          scope = v as typeof scope;
          list.hidden = scope === 'folder';
          folderList.hidden = scope !== 'folder' || !(swept.length || points);
          say(toCheck[scope]);
          // (no files to pick for the whole folder: the button just exports)
          const run = list.closest('.modal')?.querySelector('[data-choice="export"]');
          if (run) run.textContent = t(scope === 'folder' ? 'export.runAll' : 'export.run');
        })
      : null;
    if (this.batch) scopes?.el.querySelector<HTMLButtonElement>('[data-value="folder"]')?.setAttribute('disabled', '');
    const body = h(
      'div',
      { class: 'export-list' },
      scopes ? h('div', { class: 'export-scope' }, scopes.el) : null,
      list,
      folderList,
      note,
      h('hr', { class: 'rule' }),
      h('label', { class: 'ctl-check', for: 'export-bom' }, bom, h('span', {}, t('export.bom'))),
    );
    void this.feedback
      .choose(t('export.title'), body, [
        { id: 'cancel', label: t('dlg.cancel') },
        { id: 'export', label: t('export.run'), kind: 'primary' },
      ], { about: 'model' })
      .then(async (choice) => {
        if (choice !== 'export') return;
        if (bom.checked !== this.display.excelBom) this.setDisplay((d) => (d.excelBom = bom.checked), 'other');
        if (scope === 'folder') {
          await this.exportFolder(bom.checked, { tables: gmBox.checked, other: gmOtherBox.checked });
          return;
        }
        const picked = new Set(files.filter((f, i) => f.available && boxes[i].checked).map((f) => f.key));
        // not what was there before the last change
        const loaded = this.loaded;
        if (this.mode !== 'compare') await this.resultsOut();
        if (this.loaded !== loaded) return;
        const items = this.exportables(bom.checked).filter((f) => f.available && picked.has(f.key));
        if (!items.length) return;
        const chosen: Array<{ name: string; text: string }> = [];
        for (const f of items) {
          const made = await f.text();
          if (typeof made === 'string') chosen.push({ name: f.name, text: made });
          else chosen.push(...made);
        }
        const path = this.modelPath;
        if (ws && path !== null) {
          // into the folder's exports, never over an earlier export
          const sink = await this.exportSink('exports');
          for (const f of chosen) await sink.put(f.name, f.text);
          const st = this.store.state;
          const where = await sink.finish({
            ...this.manifestBase('specimen', 'tables', { excelBom: bom.checked, files: items.map((f) => f.key), ...(this.mode === 'compare' ? { agreement: this.agreementParameters() } : {}) }),
            specimens: [{ id: st.specimen.id, file: path, sha256: st.mesh?.sha256 ?? null, project: ws.has(projectPathFor(path)) ? projectPathFor(path) : null, annotator: st.specimen.annotator, size_s: this.specimenSizeS(), surface_slab_mm: this.edgeAngleCurves()[0]?.slab_mm ?? null }],
            failures: [],
            framesToCheck: framesToCheck([{ file: this.currentFile(), state: st }]),
          });
          if (where) this.feedback.toast(t('batch.written', { path: where }), 'info', 5000);
          return;
        }
        if (chosen.length === 1) {
          // (a download by itself is in no folder)
          const f = chosen[0], name = f.name.split('/').pop()!;
          await this.save(name, f.text, name.endsWith('.csv') ? 'text/csv' : 'text/plain');
          return;
        }
        const enc = new TextEncoder();
        const name = `${this.stem()}_export.zip`;
        const outcome = await saveFile(name, zipStored(chosen.map((f) => ({ name: f.name, data: enc.encode(f.text) }))), 'application/zip');
        if (outcome === 'saved') this.feedback.toast(t('toast.saved', { name }));
        else if (outcome === 'declined') this.feedback.toast(t('toast.declined'));
        else if (outcome === 'busy') this.feedback.toast(t('toast.busy'), 'warn');
        else this.feedback.toast(t('export.zipFailed'), 'error');
      })
      // (the folder could not be written to, or a file not made)
      .catch((e: Error) => this.feedback.toast(e.message, 'error'));
  }

  // ------------------------------------------------------------ compare mode

  observerList(): Array<{ id: string; label: string; fileName: string; included: boolean; color: string; current: boolean }> {
    const labels = this.observerLabels();
    return this.observers.map((o) => ({ id: o.id, label: labels.get(o.id)!, fileName: o.fileName, included: o.included, color: o.color, current: !o.state }));
  }

  /** Observer labels, made unique (" (2)", " (3)" …). */
  private observerLabels(): Map<string, string> {
    const out = new Map<string, string>();
    const seen = new Map<string, number>();
    for (const o of this.observers) {
      const base = (o.state ? o.label : this.store.state.specimen.annotator) || t('compare.current');
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      out.set(o.id, n > 1 ? `${base} (${n})` : base);
    }
    return out;
  }

  addObserverFiles(): void {
    this.compareInput.click();
  }

  /** The folder's other project files of this model (by checksum, from the index: each file read once). */
  async addFolderObservers(): Promise<void> {
    const ws = this.workspace, index = this.projectIndex;
    const sha = this.store.state.mesh?.sha256;
    if (!ws || !index || !sha) return;
    await this.flushFolderSave();
    await index.ready();
    if (this.store.state.mesh?.sha256 !== sha) return;
    const path = this.modelPath;
    const own = path === null ? [] : [projectPathFor(path), legacyProjectPathFor(path)];
    const have = new Set(this.observers.map((o) => o.fileName));
    let added = 0;
    for (const p of index.forMesh(sha)) {
      if (own.includes(p.path) || have.has(p.path)) continue;
      const st = structuredClone(p.state);
      const used = new Set(this.observers.map((o) => o.color));
      const color = OBSERVER_COLORS.find((c) => !used.has(c)) ?? OBSERVER_COLORS[this.observers.length % OBSERVER_COLORS.length];
      this.observers.push({ id: uuid(), label: st.specimen.annotator || p.path, fileName: p.path, state: st, included: true, color, layers: null, faces: null });
      added++;
    }
    if (!added) this.feedback.toast(t('compare.noneInFolder'), 'info', 2500);
    this.observersChanged();
  }

  private async addObservers(files: File[]): Promise<void> {
    const sha = this.store.state.mesh?.sha256;
    if (!sha) return;
    for (const f of files) {
      let st: ProjectState;
      try {
        st = parseProjectFile(JSON.parse(await f.text()));
      } catch (err) {
        this.feedback.toast(`${f.name}: ${err instanceof Error ? err.message : String(err)}`, 'error');
        continue;
      }
      if (st.mesh?.sha256 !== sha) {
        this.feedback.toast(t('compare.otherMesh', { name: f.name }), 'warn', 4000);
        continue;
      }
      const used = new Set(this.observers.map((o) => o.color));
      const color = OBSERVER_COLORS.find((c) => !used.has(c)) ?? OBSERVER_COLORS[this.observers.length % OBSERVER_COLORS.length];
      const label = st.specimen.annotator || f.name.replace(/\.json$/i, '').replace(/\.lithicanalyst$/i, '');
      this.observers.push({ id: uuid(), label, fileName: f.name, state: st, included: true, color, layers: null, faces: null });
    }
    this.observersChanged();
  }

  setObserverIncluded(id: string, included: boolean): void {
    const o = this.observers.find((x) => x.id === id);
    if (!o || o.included === included) return;
    o.included = included;
    this.observersChanged();
  }

  removeObserver(id: string): void {
    const o = this.observers.find((x) => x.id === id);
    if (!o || !o.state) return;
    this.disposeObserverLayers(o);
    this.observers = this.observers.filter((x) => x !== o);
    this.observersChanged();
  }

  /** A new mesh: only the open project is left to compare. */
  private resetObservers(): void {
    for (const o of this.observers) this.disposeObserverLayers(o);
    this.observers = this.observers.filter((o) => !o.state);
    this.observers[0].faces = null;
    this.faceAreas = null;
    this.gate = null;
    this.agreement = null;
    this.agreementStale = true;
  }

  private observersChanged(): void {
    this.syncCompare();
    this.agreementStale = true;
    this.scheduleAgreement();
    this.sidebar.refresh('compare');
  }

  /** What the comparison was made with, for the manifest: the distance limit of the pairing (coordinate units) and the curves' resampling. */
  private agreementParameters(): { distanceLimit: number; curveSamples: number; curveMatchSamples: number } {
    return { distanceLimit: this.compareGate(), curveSamples: AGREEMENT_CURVE_SAMPLES, curveMatchSamples: AGREEMENT_CURVE_MATCH_SAMPLES };
  }

  compareGate(): number {
    if (this.gate !== null) return this.gate;
    const d = this.viewer?.diagonal ?? 0;
    return d > 0 ? Number((d * 0.1).toPrecision(2)) : 1;
  }

  setCompareGate(v: number): void {
    if (!(v > 0) || v === this.gate) return;
    this.gate = v;
    this.agreementStale = true;
    this.scheduleAgreement();
  }

  agreementResult(): { rows: AgreementRow[]; summary: SummaryRow[] } | null {
    return this.agreement;
  }

  agreementBusy(): boolean {
    return this.agreementBusyFlag;
  }

  agreementFocus(): string | null {
    return this.agreementFocused?.key ?? null;
  }

  relationPending(): boolean {
    const tool = this.tools?.activeTool;
    return tool instanceof RelationTool && tool.pending() !== null;
  }

  toolId(): string | null {
    return this.tools?.activeId ?? null;
  }

  /** Show the pair of items that differ most in a metric, each in its observer's drawing (again: clear). */
  focusAgreement(itemType: string, metric: string, a: string, b: string): void {
    const key = `${itemType}|${metric}|${a}|${b}`;
    const rows = (this.agreement?.rows ?? []).filter((r) => r.itemType === itemType && r.metric === metric && r.a === a && r.b === b && r.itemKey !== 'all' && Number.isFinite(r.value));
    if (this.agreementFocused?.key === key || !rows.length) {
      this.agreementFocused = null;
    } else {
      const worst = rows.reduce((m, r) => (Math.abs(r.value) > Math.abs(m.value) ? r : m), rows[0]);
      const labels = this.observerLabels();
      const byLabel = (label: string) => this.observers.find((o) => labels.get(o.id) === label);
      const items = new Map<string, string>();
      const [ka, kb] = itemType === 'arrow' || itemType === 'curve' ? worst.itemKey.split('|') : [worst.itemKey, worst.itemKey];
      for (const [label, k] of [[a, ka], [b, kb]] as const) {
        const o = byLabel(label);
        const st = o ? (o.state ?? this.store.state) : null;
        if (!o || !st) continue;
        const id =
          itemType === 'arrow'
            ? st.scars.find((x) => x.label === k && x.vector)?.id
            : itemType === 'curve'
              ? st.curves.find((x) => x.label === k)?.id
              : landmarksByName(st).get(k)?.id;
        if (id) items.set(o.id, id);
      }
      this.agreementFocused = { key, items };
    }
    this.syncCompare();
    this.sidebar.refresh('compare');
  }

  /** Each observer's annotations in its colour (compare mode); the open project's own layers step aside. */
  private syncCompare(): void {
    const viewer = this.viewer;
    const show = this.mode === 'compare';
    if (!viewer) return;
    for (const o of this.observers) {
      if (!(show && o.included && this.hasMesh())) {
        this.disposeObserverLayers(o);
        continue;
      }
      if (!o.layers) {
        const arrows = new ArrowLayer(viewer), curves = new CurveLayer(viewer), landmarks = new LandmarkLayer(viewer);
        arrows.fixedColor = curves.fixedColor = landmarks.fixedColor = o.color;
        if (this.loaded) curves.setOrigin(this.loaded.offset);
        o.layers = { arrows, curves, landmarks };
      }
      const st = o.state ?? this.store.state;
      const focus = this.agreementFocused?.items.get(o.id) ?? null;
      // only the open project's labels: the others would stack on top of them
      const display = { ...this.display.arrows, labels: this.display.arrows.labels && !o.state };
      o.layers.arrows.sync(st, focus, display, false);
      o.layers.curves.sync(st, focus, display, false);
      o.layers.landmarks.sync(this.labelledLandmarks(st), focus, display.labels, this.display.arrows.showHidden);
    }
  }

  private disposeObserverLayers(o: Observer): void {
    const l = o.layers;
    if (!l || !this.viewer) return;
    l.arrows.clearAll();
    l.curves.clearAll();
    l.landmarks.clearAll();
    l.landmarks.dispose();
    for (const g of [l.arrows.group, l.curves.group, l.landmarks.group]) this.viewer.overlay.remove(g);
    o.layers = null;
    this.viewer.requestRender();
  }

  /** Recompute the comparison shortly (only in the compare mode; otherwise when it is entered). */
  private scheduleAgreement(): void {
    this.agreementStale = true;
    if (this.mode !== 'compare') return;
    this.computeSoon('agreement', 200, () => this.updateAgreement());
  }

  /** The number of a region type in FaceLabels: the codes, then the observers' own texts as they turn up. */
  private faceTypeIndex(type: string): number {
    let i = this.faceTypes.indexOf(type);
    if (i < 0) i = this.faceTypes.push(type) - 1;
    return i;
  }

  /** Region of each triangle by an observer's curves and region seeds, in the two layers (cached until they change). */
  private async observerFaces(o: Observer, st: Readonly<ProjectState>): Promise<{ labels: FaceLabels | null; upper: FaceLabels | null } | null> {
    if (!st.regions.length) return null;
    // (the arrows: which scars a core's faces hold)
    const key = JSON.stringify([st.specimen.type, st.flake.axis?.end, st.curves.map((c) => [c.points, c.closed, c.attributes.type, c.retouchSide]), st.regions.map((r) => [r.seed, r.type, r.face, r.auto, r.curveId, r.scarId]), st.specimen.type === 'core' && faceOutlines(st.curves).length ? st.scars.map((s) => [s.id, s.vector]) : null]);
    if (o.faces?.key === key) return o.faces;
    const finder = await this.meshFinder(), loaded = this.loaded;
    if (!finder || !loaded) return null;
    const g = loaded.geometry;
    const layers = await runSliced(projectLayersSteps(st, { positions: g.getAttribute('position').array as Float32Array, index: g.index!.array as Uint32Array, offset: loaded.offset }, finder, this.specimenSizeS()));
    if (this.loaded !== loaded) return null;
    const label = (p: Partition, component: readonly number[]): FaceLabels => {
      const owner = new Int32Array(p.count).fill(-1);
      component.forEach((c, i) => {
        if (c >= 0 && owner[c] < 0) owner[c] = i;
      });
      const n = p.region.length;
      const labels: FaceLabels = { type: new Uint8Array(n), region: new Int32Array(n).fill(-1) };
      for (let f = 0; f < n; f++) {
        const i = owner[p.region[f]];
        if (i < 0) continue;
        labels.type[f] = this.faceTypeIndex(st.regions[i].type);
        labels.region[f] = i;
      }
      return labels;
    };
    const labels = label(layers.lower, layers.lowerComponent);
    const upper = st.regions.some((r) => isFace(r, st.specimen.type)) ? label(layers.upper, layers.upperComponent) : null;
    o.faces = { key, labels, upper };
    return o.faces;
  }

  private triangleAreas(): Float32Array | null {
    if (this.faceAreas) return this.faceAreas;
    const g = this.loaded?.geometry;
    if (!g) return null;
    const pos = g.getAttribute('position').array as Float32Array;
    const idx = g.index!.array;
    const out = new Float32Array(idx.length / 3);
    for (let t = 0; t < out.length; t++) {
      const a = 3 * idx[3 * t], b = 3 * idx[3 * t + 1], c = 3 * idx[3 * t + 2];
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      out[t] = 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    }
    return (this.faceAreas = out);
  }

  private async updateAgreement(): Promise<void> {
    const token = ++this.agreementToken;
    const base = this.measureBase;
    const loaded = this.loaded;
    const included = this.observers.filter((o) => o.included);
    if (!base || !loaded || included.length < 2) {
      this.agreement = null;
      this.agreementBusyFlag = false;
      this.agreementStale = false;
      this.sidebar.refresh('compare');
      return;
    }
    this.agreementBusyFlag = true;
    this.sidebar.refresh('compare');
    const labels = this.observerLabels();
    const areas = this.triangleAreas();
    const data: ObserverData[] = [];
    for (const o of included) {
      const st = o.state ?? this.store.state;
      const layers = await this.observerFaces(o, st);
      const faces = layers?.labels ?? null;
      if (token !== this.agreementToken) return;
      data.push({ label: labels.get(o.id)!, state: st, faces, upper: layers?.upper ?? null });
      await nextFrame();
      if (token !== this.agreementToken) return;
    }
    const rows = compareObservers(data, { gate: this.compareGate(), faceArea: areas, faceTypes: this.faceTypes });
    if (token !== this.agreementToken) return;
    this.agreement = { rows, summary: summarize(rows) };
    this.agreementFocused = null;
    this.syncCompare();
    this.agreementBusyFlag = false;
    this.agreementStale = false;
    this.sidebar.refresh('compare');
  }

  // ------------------------------------------------------------ landmarks

  /** Landmark tool: a new landmark, named from the carried-over list while it lasts (and never as one of it that was skipped). */
  private placeLandmark(p: Vec3): void {
    const lm = addLandmark(this.store, p, this.nextName() ?? undefined, this.names?.skipped);
    this.selection.set(lm.id);
    // placed by hand: it pops in
    this.landmarkLayer?.pop(lm.id);
  }

  private nextName(): string | null {
    const q = this.names;
    if (!q) return null;
    const used = new Set(this.store.state.landmarks.map((l) => l.name));
    return q.list.find((n) => !used.has(n) && !q.skipped.has(n)) ?? null;
  }

  nameQueue(): { next: string | null } | null {
    return this.names ? { next: this.nextName() } : null;
  }

  /**
   * The names of the last specimen that had landmarks. The current one's names
   * are kept under 'landmarkNames' with its mesh checksum; when another mesh
   * gets landmarks, they move to 'landmarkNamesPrev'.
   */
  previousNames(): string[] {
    const sha = this.store.state.mesh?.sha256;
    const cur = readPref<{ sha: string; names: string[] } | null>('landmarkNames', null);
    if (cur && cur.sha !== sha && cur.names.length) return cur.names;
    return readPref<string[]>('landmarkNamesPrev', []);
  }

  private rememberLandmarkNames(): void {
    const sha = this.store.state.mesh?.sha256;
    if (!sha) return;
    const names = this.store.state.landmarks.filter((l) => !l.code).map((l) => l.name);
    const cur = readPref<{ sha: string; names: string[] } | null>('landmarkNames', null);
    if (cur?.sha === sha) writePref('landmarkNames', { sha, names });
    else if (names.length) {
      if (cur?.names.length) writePref('landmarkNamesPrev', cur.names);
      writePref('landmarkNames', { sha, names });
    }
  }

  reuseNames(): void {
    const list = this.previousNames();
    this.names = list.length ? { list: [...list], skipped: new Set() } : null;
    this.sidebar.refresh('landmarks');
  }

  skipName(): void {
    const n = this.nextName();
    if (n && this.names) this.names.skipped.add(n);
    this.sidebar.refresh('landmarks');
  }

  stopNames(): void {
    this.names = null;
    this.sidebar.refresh('landmarks');
  }

  private landmarkExport(kind: 'tps' | 'fcsv' | 'csv', bom: boolean): { text: string; name: string; mime: string } {
    const st = this.store.state;
    const tb = this.landmarks;
    switch (kind) {
      case 'tps':
        return { text: landmarksTps(st, tb), name: `${this.stem()}_landmarks.tps`, mime: 'text/plain' };
      case 'fcsv':
        return { text: landmarksFcsv(tb, st.specimen.unit), name: `${this.stem()}_landmarks.fcsv`, mime: 'text/plain' };
      default:
        return { text: landmarksCsv(st, tb, { excelBom: bom }), name: `${this.stem()}_landmarks.csv`, mime: 'text/csv' };
    }
  }

  // ------------------------------------------------------------ relations and sequences

  relationChecks(): RelationChecks {
    const { scarIds, edges, sequences } = relationInputs(this.store.state);
    return checkRelations(scarIds, edges, sequences);
  }

  problemFocus(): number | null {
    return this.problemsOpen ? this.focusedProblem : null;
  }

  setProblems(open: boolean, focus: number | null = null): void {
    if (open) this.showAnnotations();
    this.problemsOpen = open;
    this.focusedProblem = open ? focus : null;
    this.syncAnnotations();
    this.paintRegions();
    this.sidebar.refresh('relations');
  }

  /** Scars to draw highlighted: those of the selected relation, or of the opened problems. */
  private emphasis(): { ids: Set<string>; color: string } | null {
    if (this.mode !== 'annotate') return null;
    const sel = this.selection.id;
    // while sequencing, the colours are the sequences'
    const rel = sel && !this.sequencing() ? this.store.relation(sel) : undefined;
    if (rel) return { ids: new Set([rel.a, rel.b]), color: ARROW_COLORS.selected };
    if (!this.problemsOpen) return null;
    const found = relationProblems(this.relationChecks());
    const shown = this.focusedProblem !== null && found[this.focusedProblem] ? [found[this.focusedProblem]] : found;
    return shown.length ? { ids: new Set(shown.flatMap((p) => p.scars)), color: PROBLEM_COLOR } : null;
  }

  /** The scar under a click: an arrow near it, else the scar region it falls in. */
  private scarAt(x: number, y: number, hit: HitProvider): ScarPick | null {
    const arrow = this.arrows?.pickNearest(x, y);
    if (arrow) return { scarId: arrow.id, selectId: arrow.id };
    const h = hit();
    const part = this.partition;
    if (!h || !part || h.faceIndex < 0) return null;
    const c = part.region[h.faceIndex];
    const i = this.seedComponent.findIndex((x) => x === c);
    const r = i >= 0 ? this.store.state.regions[i] : undefined;
    // (a region hidden for the session is not picked)
    return r?.scarId && !this.isHidden(r.id) && this.store.scar(r.scarId) ? { scarId: r.scarId, selectId: r.id } : null;
  }

  /**
   * Relation tool: the scar clicked first cuts the one clicked second (the
   * order of the clicks is the order of the words), replacing what was
   * recorded for the pair. A small bar next to the click offers to change it.
   */
  private recordRelation(a: string, b: string, at: { x: number; y: number }, from: { x: number; y: number }): void {
    const rel = setRelation(this.store, a, b, 'a_cuts_b');
    if (!rel) return;
    this.selection.set(rel.id);
    this.showRelationChip(rel.id, a, b, at, [from, ...this.scarScreenPoints(a), ...this.scarScreenPoints(b)]);
  }

  /**
   * Change the relation the bar shows: `ab` the first scar cuts the second (key 1),
   * `reverse` the other way round, or back (2), `ind` cannot tell (3), `delete`.
   */
  private applyRelationChoice(choice: 'ab' | 'reverse' | 'ind' | 'delete'): void {
    const c = this.relationChip;
    const r = c ? this.store.relation(c.id) : undefined;
    if (!c || !r) return;
    this.showAnnotations();
    if (choice === 'delete') deleteRelation(this.store, r.id);
    else if (choice === 'ind') setRelation(this.store, c.a, c.b, 'indeterminate');
    else if (choice === 'ab' || (r.kind === 'a_cuts_b' && r.a === c.b)) setRelation(this.store, c.a, c.b, 'a_cuts_b');
    else setRelation(this.store, c.b, c.a, 'a_cuts_b');
    this.relationChip?.update();
  }

  /** Where a scar shows on screen: points along its arrow, or its regions' seeds. */
  private scarScreenPoints(id: string): Array<{ x: number; y: number }> {
    const v = this.viewer;
    const s = this.store.scar(id);
    if (!v || !s) return [];
    const vec = s.vector;
    const pts: Vec3[] = vec
      ? Array.from({ length: 9 }, (_, i): Vec3 => {
          const f = i / 8, [a, b] = [vec.start, vec.end];
          return [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])];
        })
      : this.store.state.regions.filter((r) => r.scarId === id).map((r) => r.seed);
    return pts.map((p) => v.project(new THREE.Vector3(p[0], p[1], p[2]))).filter((p) => p.visible);
  }

  /** The bar of the relation just recorded (`a` and `b` in the order clicked); null when none is shown. */
  private relationChip: { id: string; a: string; b: string; close: () => void; update: () => void } | null = null;

  /**
   * Place `el` (in the view) next to `at` (client coordinates), on whichever side
   * of the click leaves `avoid` (the two scars) in view.
   */
  private placeNear(el: HTMLElement, at: { x: number; y: number }, avoid: Array<{ x: number; y: number }>): void {
    el.style.visibility = 'hidden';
    const area = this.viewportEl.getBoundingClientRect();
    const w = el.offsetWidth, hgt = el.offsetHeight, gap = 14, margin = 8;
    const cx = at.x - area.left, cy = at.y - area.top;
    // [x, y, 1 when it had to be pushed into the view]
    const spots = [
      [cx + gap, cy + gap],
      [cx - gap - w, cy + gap],
      [cx + gap, cy - gap - hgt],
      [cx - gap - w, cy - gap - hgt],
    ].map(([x, y]) => {
      const fx = Math.max(margin, Math.min(area.width - w - margin, x)), fy = Math.max(margin, Math.min(area.height - hgt - margin, y));
      return [fx, fy, fx !== x || fy !== y ? 1 : 0];
    });
    const inside = (px: number, py: number, [x, y]: number[], pad: number) => px > x - pad && px < x + w + pad && py > y - pad && py < y + hgt + pad;
    // the clicked point counts most, then the scars; a spot that fits as it is beats one pushed into the view
    const cost = (s: number[]) =>
      (inside(cx, cy, s, gap) ? 100 : 0) + avoid.filter((p) => inside(p.x - area.left, p.y - area.top, s, margin)).length + 0.5 * s[2];
    const best = spots.reduce((b, p) => (cost(p) < cost(b) ? p : b), spots[0]);
    el.style.left = `${best[0]}px`;
    el.style.top = `${best[1]}px`;
    el.style.visibility = '';
  }

  /**
   * A small bar next to the second click: "S4 cuts S3" and buttons to reverse it (2),
   * make it "cannot tell" (3) or delete it (Delete); 1 brings back "S4 cuts S3".
   * It takes nothing away from the tool: it goes at the next press in the view, a
   * change of tool, Esc, or when something else is selected.
   */
  private showRelationChip(id: string, a: string, b: string, at: { x: number; y: number }, avoid: Array<{ x: number; y: number }>): void {
    this.relationChip?.close();
    const text = h('span', { class: 'relation-chip-text mono', id: 'relation-chip-text' });
    const button = (choice: 'reverse' | 'ind' | 'delete', key: string, label: string, extra = '') =>
      h('button', { type: 'button', class: `btn btn-sm btn-quiet${extra}`, 'data-choice': choice, 'aria-pressed': 'false', onclick: () => this.applyRelationChoice(choice) }, h('kbd', {}, key), h('span', {}, label));
    const reverse = button('reverse', '2', t('relation.reverse'));
    const ind = button('ind', '3', t('relation.indeterminate'));
    const del = button('delete', 'Del', t('arrows.delete'), ' relation-chip-delete');
    del.removeAttribute('aria-pressed');
    const el = h('div', { class: 'viewport-ui relation-chip', id: 'relation-chip', role: 'group' }, text, reverse, ind, del);
    this.viewportEl.append(el);
    this.placeNear(el, at, avoid);
    const label = (x: string) => this.store.scar(x)?.label ?? '?';
    const update = () => {
      const r = this.store.relation(id);
      if (!r) return close();
      text.textContent = r.kind === 'indeterminate' ? t('relation.pairUnknown', { a: label(a), b: label(b) }) : t('relation.cuts', { a: label(r.a), b: label(r.b) });
      el.setAttribute('aria-label', text.textContent);
      reverse.setAttribute('aria-pressed', String(r.kind === 'a_cuts_b' && r.a === b));
      ind.setAttribute('aria-pressed', String(r.kind === 'indeterminate'));
    };
    // a press in the view (not on the bar) lets it go, and goes on to the tool as usual
    const onDown = (e: PointerEvent) => {
      if (!el.contains(e.target as Node) && onViewport(e.target as Node)) close();
    };
    const close = () => {
      el.remove();
      document.removeEventListener('pointerdown', onDown, true);
      if (this.relationChip === handle) this.relationChip = null;
    };
    const handle = { id, a, b, close, update };
    this.relationChip = handle;
    document.addEventListener('pointerdown', onDown, true);
    update();
  }

  // ------------------------------------------------------------ borders of scars not judged yet

  /** What the borders were last computed from (the partition and the scar of each piece). */
  private bordersFor: { part: Partition | null; key: string } = { part: null, key: '' };

  /** Which scars' regions border on each other (in slices), after the regions are found again (only when the pieces or their scars changed). */
  private updateBorders(): void {
    const part = this.partition, base = this.measureBase, loaded = this.loaded;
    const st = this.store.state;
    // the scar of each piece of surface: its first scar region's
    const scars: string[] = [];
    const owner = new Int32Array(part?.count ?? 0).fill(-1);
    st.regions.forEach((r, i) => {
      const c = this.seedComponent[i];
      if (!part || r.type !== 'scar' || !r.scarId || !this.store.scar(r.scarId) || c < 0 || owner[c] >= 0) return;
      const k = scars.indexOf(r.scarId);
      owner[c] = k >= 0 ? k : scars.push(r.scarId) - 1;
    });
    const key = JSON.stringify([scars, [...owner].flatMap((k, c) => (k >= 0 ? [c, k] : []))]);
    if (part && part === this.bordersFor.part && key === this.bordersFor.key) return;
    this.bordersFor = { part, key };
    const token = ++this.bordersToken;
    this.borderCursor = -1;
    const done = (b: ScarBorder[]) => {
      if (token !== this.bordersToken) return;
      this.borders = b;
      this.showBorders();
      this.sidebar.refresh('relations');
    };
    if (!part || !base || !loaded || scars.length < 2) return done([]);
    const g = loaded.geometry;
    const o = loaded.offset;
    void runSliced(scarBordersSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, base.edges, part.region, owner, scars)).then((list) => {
      if (this.loaded !== loaded) return;
      // the mesh is re-centred: back to original coordinates
      done(list.map((x) => ({ ...x, mid: [x.mid[0] + o[0], x.mid[1] + o[1], x.mid[2] + o[2]] as Vec3 })));
    });
  }

  /** Bordering scars with no relation recorded (not even "cannot tell"). */
  private unjudgedBorders(): ScarBorder[] {
    const st = this.store.state;
    return this.borders.filter((b) => this.store.scar(b.a) && this.store.scar(b.b) && !relationBetween(st, b.a, b.b));
  }

  unjudgedPairs(): number {
    return this.unjudgedBorders().length;
  }

  /** The relation tool draws the borders of the scars not judged yet, dashed. */
  private showBorders(): void {
    const layer = this.borderLayer, loaded = this.loaded;
    if (!layer) return;
    const pairs = this.mode === 'annotate' && this.tools?.activeId === 'relation' && loaded ? this.unjudgedBorders() : [];
    if (!pairs.length || !loaded) {
      layer.clear();
      return;
    }
    const key = `${this.bordersToken}#${pairs.map((p) => `${p.a}|${p.b}`).join(',')}`;
    if (layer.shows(key)) return;
    const pos = loaded.geometry.getAttribute('position').array as Float32Array;
    const o = loaded.offset;
    const at = (v: number): Vec3 => [pos[3 * v] + o[0], pos[3 * v + 1] + o[1], pos[3 * v + 2] + o[2]];
    layer.sync(key, pairs.flatMap((p) => chainEdges(p.edges).map((c) => c.map(at))), o);
  }

  /** Turn the view to the middle of the next border of scars not judged yet. */
  nextUnjudgedPair(): void {
    const pairs = this.unjudgedBorders();
    const v = this.viewer;
    if (!pairs.length || !v) return;
    this.borderCursor = (this.borderCursor + 1) % pairs.length;
    const b = pairs[this.borderCursor];
    const snap = this.surfaceSnap;
    const toward = snap ? snap.normal(snap.nearestVertex(b.mid)) : v.towardViewer();
    v.viewFrom(toward, v.cameraUp(), b.mid, v.currentDistance(), true);
  }

  /** The Harris matrix panel: move it by its title bar, size it from its corner, fold it to one line (all remembered). */
  private buildHarrisPanel(): void {
    const panel = floatingPanel({
      id: 'harris',
      title: t('harris.title'),
      pref: 'harrisPanel',
      area: this.viewportEl,
      resizable: true,
      extras: [h('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'harris-svg', onclick: () => this.exportHarrisSvg() }, 'SVG')],
      onClose: () => {
        // shown by the relation or sequence tool: away until the tool changes
        if (this.harrisAuto()) this.harrisAutoOff = true;
        this.setDisplay((d) => (d.harris = false), 'harris');
      },
    });
    panel.body.addEventListener('click', (e) => {
      const at = e.target as Element;
      const id = at.closest?.('[data-id]')?.getAttribute('data-id'), region = at.closest?.('[data-region]')?.getAttribute('data-region');
      if (id) this.selectScar(id);
      else if (region && this.store.region(region)) this.selection.set(region);
    });
    if (this.harrisEl) this.harrisEl.replaceWith(panel.el);
    else this.viewportEl.append(panel.el);
    this.harrisEl = panel.el;
    this.harrisBody = panel.body;
    this.harrisFit = panel.fit;
    this.updateHarris();
  }

  private harrisFit: (() => void) | null = null;

  private harrisLayoutNow(): HarrisLayout {
    const { scarIds, edges, sequences } = relationInputs(this.store.state);
    return harrisLayout(scarIds, edges, sequences, checkRelations(scarIds, edges, sequences), { faces: this.harrisFaces(), unrelatedLabel: t('harris.unrelated') });
  }

  /** A core's faces for the matrix, each with the scars that are of it, as last found: while the surface is being parted again the picture stays as it was. */
  private harrisFaces(): HarrisGroup[] {
    const st = this.store.state;
    if (!this.isCore()) return [];
    const faces = facesOf(st), number = (r: Region) => Number(/\d+$/.exec(r.label)?.[0] ?? 0);
    return faces
      .sort((a, b) => faceRank(a) - faceRank(b) || number(a) - number(b))
      .map((r) => {
        const name = fieldText(REGION_FIELDS[0], r.type);
        return { id: r.id, label: faces.some((x) => x !== r && x.type === r.type) ? `${name} ${r.label}` : name, scarIds: this.scarFaces.flatMap((s) => (s.regionId === r.id ? [s.scarId] : [])) };
      });
  }

  private harrisStyle(selected: string | null): HarrisStyle {
    const st = this.store.state;
    return { labels: new Map(st.scars.map((s) => [s.id, s.label])), fills: sequenceColors(st.sequences), selected, swatches: new Map(st.sequences.map((q, i) => [q.id, sequenceSwatch(i)])) };
  }

  /** The relation or sequence tool is in use on scars: the matrix shows whatever the display setting says. */
  private harrisAuto(): boolean {
    return this.mode === 'annotate' && ['relation', 'sequence'].includes(this.tools?.activeId ?? '') && this.store.state.scars.length > 0;
  }

  /** Redraw the Harris matrix panel (annotate mode, when switched on or while the relation or sequence tool is used). */
  private updateHarris(): void {
    const el = this.harrisEl, body = this.harrisBody;
    if (!el || !body) return;
    const shown = (this.display.harris || (this.harrisAuto() && !this.harrisAutoOff)) && this.mode === 'annotate' && this.hasMesh() && !this.isGeneric();
    const wasShown = !el.hidden;
    el.hidden = !shown;
    if (!shown) return;
    if (!wasShown) this.harrisFit?.();
    body.innerHTML = this.store.state.scars.length ? harrisSvg(this.harrisLayoutNow(), this.harrisStyle(this.selectedScar() ?? this.selection.id), HARRIS_SCREEN) : '';
  }

  /** The scar the selection shows: a selected scar, or a selected region's scar. */
  private selectedScar(): string | null {
    const sel = this.selection.id;
    if (!sel) return null;
    if (this.store.scar(sel)) return sel;
    return this.store.region(sel)?.scarId ?? null;
  }

  /** Select a scar where it shows in 3D: its arrow, else its region. */
  private selectScar(id: string): void {
    const s = this.store.scar(id);
    if (!s) return;
    const region = s.vector ? undefined : this.store.state.regions.find((r) => r.scarId === id);
    this.selection.set(region?.id ?? id);
  }

  /** The Harris matrix for a publication, on the figures' background. */
  private harrisPrint(): HarrisPalette {
    return { ...HARRIS_PRINT, background: figureBackgroundColor(this.figure.background) };
  }

  exportHarrisSvg(): void {
    if (!this.hasMesh() || !this.store.state.scars.length) return;
    void this.save(`${this.stem()}_harris.svg`, harrisSvg(this.harrisLayoutNow(), this.harrisStyle(null), this.harrisPrint()), 'image/svg+xml');
  }

  /** The symmetry references' values as stored, in their order (those not computed in full yet left out). */
  symmetryValues(): SymmetryValues[] {
    return this.symmetry.values(this.store.state, this.loaded?.offset ?? null);
  }

  symmetryShown(id: string): SymmetryShown | null {
    const ref = this.store.symmetryRef(id);
    return ref ? this.symmetry.shown(ref, this.loaded?.offset ?? null) : null;
  }

  meshClosed(): boolean | null {
    return this.measureBase ? this.measureBase.topology.closed : null;
  }

  /** Ask for the parts of the symmetry references whose inputs changed (in the worker); the values before stand, faded, meanwhile. */
  private updateSymmetry(): void {
    const base = this.measureBase, loaded = this.loaded, snap = this.surfaceSnap;
    const g = loaded?.geometry;
    const model = base && loaded && g && snap
      ? {
          positions: g.getAttribute('position').array as Float32Array,
          index: g.index!.array as Uint32Array,
          offset: loaded.offset,
          closed: base.topology.closed,
          onMesh: (ring: EdgeRing) => this.edgeOnMesh(ring),
          lineOf: async (edge: PartingEdge) => {
            await snap.prepare('off');
            const search = snap.search(3);
            return runSliced(
              partingLineSteps(edge, (p) => snap.nearestVertex(p), base.edges, (a, b) => {
                if (!search) return null;
                search.start(a, null);
                return search.reach(b) ? search.path(b) : null;
              }),
            );
          },
        }
      : null;
    this.symmetry.update(this.store.state, this.planes, model);
  }

  /** A part of a reference came (or is asked for): its card, the bicone (when its volumes changed), what is shown of it. */
  private symmetryChanged(): void {
    this.sidebar?.refresh('symmetry');
    // the references the shading by deviation can go by
    this.sidebar?.refresh('display');
    // (the deviation or the shape coming in is nothing to the bicone: its sketch is not drawn again for them)
    const st = this.store.state, ref = biconeRefOf(st), offset = this.loaded?.offset ?? null;
    const key = JSON.stringify([ref?.id ?? null, biconeVolumes(st, this.symmetry.values(st, offset, true)), ref ? this.symmetry.shown(ref, offset).done.sides : null]);
    if (key !== this.biconeInputKey) {
      this.biconeInputKey = key;
      this.updateConfiguration();
    }
    this.refreshHint();
    this.updateSymmetryShading();
    this.resultsIn();
  }

  /** Only the progress moved: the card's line, the shading's legend. */
  private symmetryProgress(): void {
    this.sidebar?.refresh('symmetryProgress');
    if (this.display.shading === 'symmetry') this.updateSymmetryShading();
  }

  /** The references whose deviation at every vertex is wanted: the shading's, the one pointed at. */
  private wantSymmetryVertices(): void {
    const ids = [this.display.shading === 'symmetry' ? this.symmetryShadingRef() : null, this.symHoverRef].filter((x): x is string => !!x);
    this.symmetry.wantVertices([...new Set(ids)]);
  }

  /** The specimen frame's x axis (null: no specimen frame): the direction of a round section's rectangle. */
  private specimenFrameX(): Vec3 | null {
    const f = this.store.state.specimen.frame;
    return f ? frameAxes(f.matrix).x : null;
  }

  /** How a fitted plane, one of a group (`regionId`), or a symmetry reference's plane while its row is pointed at, is drawn now (tests); null: not drawn. */
  planeStyle(id: string, regionId?: string): PlaneStyleInfo | null {
    if (this.store.symmetryRef(id)) return this.symGroup?.visible && this.symDiscRef === id ? (this.symDisc?.info() ?? null) : null;
    return this.planesLayer?.info(id, regionId) ?? null;
  }

  /**
   * A symmetry reference's row is pointed at (`symmetry:id|…`): its plane as a fitted plane is drawn (the rectangle fitted to where
   * it cuts the model or to its curve, the normal toward side A), and over the deviation its colours. Anything else: none of it.
   */
  private syncSymmetryHint(key: string | null): void {
    const group = this.symGroup, disc = this.symDisc, loaded = this.loaded, base = this.measureBase;
    const [group0, item = ''] = key ? [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)] : [''];
    const [id, what] = item.split('|');
    const ref = group0 === 'symmetry' ? this.store.symmetryRef(id) : undefined;
    const c = ref ? this.symmetry.computed(ref.id) : null;
    // the deviation's colours: computed for it when pointed at
    const deviation = !!ref && !!c && (what === 'deviation' || what === 'shape');
    if ((deviation ? ref!.id : null) !== this.symHoverRef) {
      this.symHoverRef = deviation ? ref!.id : null;
      this.wantSymmetryVertices();
    }
    this.meshView?.setOverrideColors(deviation && !this.bare ? this.deviationColors(ref!.id) : null);
    // (its own line is drawn with it: not the shading's as well)
    if (this.symLine) this.symLine.group.visible = !ref;
    if (!group || !disc || !loaded || !base || !ref || !c) {
      this.symDiscRef = null;
      if (group?.visible) {
        group.visible = false;
        this.viewer?.requestRender();
      }
      return;
    }
    const o = loaded.offset;
    const s = ref.swap ? -1 : 1;
    const point: Vec3 = [c.plane.point[0] + o[0], c.plane.point[1] + o[1], c.plane.point[2] + o[2]];
    const normal: Vec3 = [s * c.plane.normal[0], s * c.plane.normal[1], s * c.plane.normal[2]];
    const colour = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#d98e04';
    // where the plane cuts the model: not along an edge (which parts the sides itself, and the rectangle is fitted to it)
    const ring = symmetryRing(ref, this.store.state), on = ring && !ring.closed ? this.edgeOnMesh(ring) : null;
    const edge = on ?? ring?.curves[0].points;
    const cutKey = edge ? '' : JSON.stringify([c.plane.point, c.plane.normal]);
    if (cutKey !== this.symCut.key) {
      this.symCut = { key: cutKey, lines: null };
      if (cutKey) {
        const g = loaded.geometry;
        void runSliced(intersectPlaneSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array, c.plane.point, c.plane.normal, base.edges)).then((lines) => {
          if (this.symCut.key !== cutKey || this.loaded !== loaded) return;
          this.symCut = { key: cutKey, lines: lines.map((l) => ({ closed: l.closed, points: l.points.map((p) => [p[0] + o[0], p[1] + o[1], p[2] + o[2]] as Vec3) })) };
          // (its rectangle, fitted to the section now: at once)
          this.refreshHint();
        });
      }
    }
    if (edge && this.symEdgeLine?.edge !== edge) this.symEdgeLine = { edge, lines: [{ points: on && typeof on !== 'string' ? ringStretches(ring!, on).flatMap(({ points, gap }) => [...points, ...gap]) : ring!.curves[0].points, closed: true }] };
    const lines = edge ? this.symEdgeLine!.lines : this.symCut.lines;
    disc.setShape({ point, normal, lines, box: { min: loaded.info.bboxMin, max: loaded.info.bboxMax }, frameX: this.specimenFrameX() }, o);
    disc.setColor(colour);
    // (the plane pointed at: as a selected one, at once)
    disc.setLook('selected', false);
    disc.setSections(this.symCut.lines, colour, true, o);
    this.symDiscRef = ref.id;
    group.visible = true;
    this.viewer?.requestRender();
  }

  /** The references the shading by deviation can go by: those with a plane, by label (not one hidden for the session). */
  symmetryReferences(): Array<{ value: string; label: string }> {
    return this.store.state.symmetry.filter((s) => this.symmetry.hasSource(s.id) && !this.isHidden(s.id)).map((s) => ({ value: s.id, label: s.label }));
  }

  /** The reference in use: the one chosen when there is such, else the first there is. */
  symmetryShadingRef(): string | null {
    const refs = this.symmetryReferences();
    return (refs.find((r) => r.value === this.display.symmetryRef) ?? refs[0])?.value ?? null;
  }

  /** The upper end of the colours by deviation (coordinate units): as set, else the reference's 95 % quantile; and the slider's range. */
  symmetryLimit(): { value: number; min: number; max: number; step: number; unit: string } | null {
    const id = this.symmetryShadingRef();
    const d = id ? this.symmetry.vertexDeviation(id) : null;
    if (!id || !d) return null;
    let top = 0;
    for (let i = 0; i < d.length; i++) if (d[i] > top) top = d[i];
    const q = this.symmetry.computed(id)?.deviation?.p95 ?? 0;
    const p95 = q > 0 ? q : top;
    const max = Math.max(top, p95, 1e-6 * (this.loaded?.diagonal ?? 1));
    return { value: Math.min(max, this.symLimit ?? p95 ?? max) || max, min: max / 200, max, step: max / 200, unit: this.store.state.specimen.unit };
  }

  setSymmetryLimit(value: number): void {
    this.symLimit = value;
    this.updateSymmetryShading();
  }

  /** A reference's deviation in colours, 0 to the limit (the shading's when it goes by this reference, else its 95 % quantile). */
  private deviationColors(id: string): Float32Array | null {
    const d = this.symmetry.vertexDeviation(id);
    if (!d) return null;
    const limit = id === this.symmetryShadingRef() ? this.symmetryLimit()?.value : this.symmetry.computed(id)?.deviation?.p95;
    return sequentialColors(d, limit && limit > 0 ? limit : 1);
  }

  /** Over the shading by mirror deviation, the line the reference's sides part along when it goes by open curves: nothing else shows how these are joined. `id`: the reference (null: no such shading). */
  private syncPartingLine(id: string | null): void {
    const layer = this.symLine, loaded = this.loaded;
    const filled = id ? this.symmetry.filled(id) : null;
    const parts = (filled && this.symmetry.computed(id!)?.sides?.parts) || null;
    if (!layer || parts === this.symLineOf) return;
    this.symLineOf = parts;
    if (parts && loaded) this.showHint(layer, partingLineHint(parts, loaded.offset, filled), loaded);
    else layer.clear();
  }

  /** Shading by mirror deviation: the chosen reference's d(v) on the sequential ramp, and its legend at the bottom left (its progress until then). */
  private updateSymmetryShading(): void {
    const mv = this.meshView, legend = this.symLegend;
    const on = this.display.shading === 'symmetry';
    const id = on ? this.symmetryShadingRef() : null;
    this.syncPartingLine(id);
    this.wantSymmetryVertices();
    const d = id ? this.symmetry.vertexDeviation(id) : null;
    const limit = d ? this.symmetryLimit() : null;
    if (mv && id && !d) {
      // being computed: how far, where the scale will be
      const share = this.symmetry.vertexProgress(id) ?? 0;
      mv.setSymmetryColors(null);
      this.symShadeKey = '';
      if (legend) {
        const text = t('symmetry.computingShare', { pct: String(Math.round(100 * share)) });
        const now = legend.querySelector('#symmetry-legend-progress');
        if (now) now.textContent = text;
        else {
          clear(legend);
          legend.append(h('span', { class: 'busy-inline edge-legend-value', id: 'symmetry-legend-progress' }, text));
        }
        legend.hidden = false;
      }
      this.viewer?.requestRender();
      return;
    }
    if (!mv || !id || !d || !limit) {
      if (on) mv?.setSymmetryColors(null);
      this.symShadeKey = '';
      if (legend) legend.hidden = true;
      this.viewer?.requestRender();
      return;
    }
    const key = JSON.stringify([id, limit.value, d.length, this.symmetry.computed(id)?.plane]);
    if (legend) {
      const u = quantityUnit('length', this.store.state.specimen.unit);
      clear(legend);
      legend.append(
        h('span', { class: 'edge-legend-value', id: 'symmetry-legend-min' }, `0${u ? ` ${u}` : ''}`),
        h('span', { class: 'edge-legend-ramp', style: `background:linear-gradient(to right,${SEQUENTIAL_RAMP.join(',')})` }),
        h('span', { class: 'edge-legend-value', id: 'symmetry-legend-max' }, `≥ ${fmtQuantity('length', limit.value, u)}${u ? ` ${u}` : ''}`),
      );
      legend.hidden = false;
    }
    if (key === this.symShadeKey) return;
    this.symShadeKey = key;
    mv.setSymmetryColors(sequentialColors(d, limit.value));
    this.viewer?.requestRender();
  }

  private paintRegions(): void {
    const loaded = this.loaded;
    const layer = this.regionLayer;
    if (!layer) return;
    const results = this.regions?.results ?? [];
    const st = this.store.state;
    layer.dimmed = this.mode === 'measure';
    const sequencing = this.sequencing();
    const seq = this.arrowColorMode() === 'sequence' || sequencing ? sequenceColors(st.sequences) : null;
    const loose = sequencing ? this.unsequenced() : null;
    const em = this.emphasis();
    // a region hidden for the session is not coloured (its piece still counts, and so does its area)
    const shownAt = (pieces: number[], c: number) => pieces.findIndex((x, j) => x === c && !this.isHidden(results[j]?.id ?? ''));
    const paints = this.display.regions
      ? results.flatMap((r, i) => {
          const c = this.seedComponent[i];
          if (c < 0 || this.isHidden(r.id) || shownAt(this.seedComponent, c) !== i) return [];
          const hl = !!em && !!r.scarId && em.ids.has(r.scarId);
          return [{ id: r.id, component: c, color: hl ? em!.color : regionColorOf(r, st.scars, seq), selected: hl || r.id === this.selection.id, faded: (!!loose && r.type === 'scar' && !!r.scarId && loose.has(r.scarId)) || (this.mode === 'retouch' && r.type !== 'retouch') }];
        })
      : [];
    this.paintedRegions = paints.map((p) => p.id);
    // what would be filled, fainter, and what is left to the user, grey; the piece of these that is looked at, as what is selected
    const looked = this.pending.active ? this.pendingPiece()?.piece : undefined;
    this.paintedFill = (this.mode === 'annotate' && this.fill && this.fill.of === this.partition ? this.fill.pieces : [])
      .filter((p) => p.piece === looked || (this.fillShown && p.verdict !== 'strip'))
      .map((p) => ({ component: p.piece, color: p.piece === looked ? ARROW_COLORS.selected : p.type ? regionColorOf({ type: p.type, scarId: p.scarId }, st.scars, seq) : UNASSIGNED_COLOR, selected: p.piece === looked, faded: !!p.type }));
    layer.sync(loaded?.geometry ?? null, this.partition?.region ?? null, [...paints, ...this.paintedFill], loaded?.offset ?? [0, 0, 0], this.partition && this.pieceTriangles.get(this.partition));
    this.paintedRegions.push(...this.paintFaces());
    this.viewer?.requestRender();
  }

  /** Paint the upper layer, fainter, under the regions in it; and the part of a core pointed at in the menu that makes it a face. Which regions are painted. */
  private paintFaces(): string[] {
    const layer = this.upperLayer, loaded = this.loaded;
    if (!layer) return [];
    const st = this.store.state, results = this.regions?.results ?? [];
    layer.dimmed = this.mode === 'measure' || this.mode === 'retouch';
    const at = this.upperComponent, hidden = (i: number) => this.isHidden(results[i]?.id ?? '');
    const above = this.display.regions
      ? results.flatMap((r, i) => (at[i] >= 0 && !hidden(i) && at.findIndex((c, j) => c === at[i] && !hidden(j)) === i ? [{ id: r.id, component: at[i], color: regionColorOf(r, st.scars, null), selected: r.id === this.selection.id }] : []))
      : [];
    const pointed = this.facePreview === null ? [] : [{ component: this.facePreview, color: regionColorOf({ type: 'flaking_surface', scarId: null }, st.scars, null), selected: true }];
    layer.sync(loaded?.geometry ?? null, this.upper?.partition.region ?? null, [...above, ...pointed], loaded?.offset ?? [0, 0, 0]);
    return above.map((p) => p.id);
  }

  /** Recompute the planes from their inputs, then their sections of the model (in slices). */
  private updatePlanes(): void {
    const st = this.store.state;
    const axes = this.vertexAxes();
    this.planes = st.planes.map((p) => computePlane(p, st, axes, this.regionFits.get(p.id) ?? null));
    const base = this.measureBase;
    const loaded = this.loaded;
    for (const id of [...this.cuts.keys()]) if (this.store.plane(id) && !this.planes.some((p) => p.id === id && p.valid)) this.cuts.delete(id);
    if (!base || !loaded) return;
    for (const r of this.planes) if (r.valid) this.cutModel(r.id, r.center!, r.normal!);
    // a reference on a plane goes with it
    this.updateSymmetry();
    this.sidebar?.refresh('planes');
    // a plane the shading goes by may have moved, come or gone
    this.sidebar?.refresh('display');
    void this.updateHeightShading();
  }

  measuringBusy(): boolean {
    return this.hasMesh() && !this.auto;
  }

  /**
   * Measure the mesh in slices after it is shown (area, volume, closedness, principal axes), then its length, width and thickness
   * (the longest measure, once per mesh: a flake's morphological dimensions are the same).
   */
  private startMeasuring(loaded: LoadedMesh): void {
    const token = ++this.measureToken;
    this.measureBase = null;
    this.auto = null;
    this.autoMorph = null;
    this.configBox = null;
    this.autoFrameKey = '';
    const g = loaded.geometry;
    const measure = () => runSliced(surfaceMeasuresSteps(g.getAttribute('position').array as Float32Array, g.index!.array as Uint32Array));
    const measuring = (this.measuring = this.measuresDelay ? new Promise((r) => setTimeout(r, this.measuresDelay)).then(measure) : measure());
    void this.derive('measures', async () => {
      const base = await measuring;
      if (token !== this.measureToken) return;
      this.measureBase = base;
      this.updateAuto();
      this.updatePlanes();
      this.updatePartition();
      this.updateSymmetry();
      this.syncAnnotations();
      // the specimen's size, and what the distances come to
      this.sidebar.refresh('sampling');
      this.queueCoverage();
      this.updateProfile();
      this.scheduleEdgeAngles();
      const morph = await this.morphOf(loaded);
      if (token !== this.measureToken) return;
      const r = autoMeasurements(g.getAttribute('position').array as Float32Array, base, loaded.offset, morph);
      this.auto = r.auto;
      this.autoMorph = r.construction;
      this.sidebar.refresh('measure');
      this.refreshHint();
    });
  }

  /** The box of the volumetric configuration follows the specimen frame: made again when it changes (length, width and thickness do not). */
  private updateAuto(): void {
    const base = this.measureBase;
    const loaded = this.loaded;
    if (!base || !loaded) return;
    const frame = this.store.state.specimen.frame;
    const key = JSON.stringify(frame);
    if (this.configBox && key === this.autoFrameKey) return;
    this.autoFrameKey = key;
    this.configBox = frameMeasures(loaded.geometry.getAttribute('position').array as Float32Array, base, frame, loaded.offset).box;
    this.updateConfiguration();
    if (this.pickedFace) this.syncAnnotations();
    this.refreshHint();
  }

  /**
   * Save the project where it is kept: a writable folder's copy, at once; else the file it was opened from or
   * first saved to; else (the first time) a file chosen in the browser's save dialog; where the browser has none
   * of that (or in the artifact viewer, or a read-only folder), a download. `as`: ask for a file (in a folder: a copy).
   * The dialog and the permission are asked for before anything is awaited: the browser grants them only to the
   * click or key press itself. Resolves with whether the annotations as they were at that moment are saved.
   */
  async saveProject(as = false): Promise<boolean> {
    if (!this.hasMesh()) return false;
    const st = this.store.state;
    // agreement analysis tells observers apart by their name
    if (!st.specimen.annotator.trim()) this.feedback.toast(t('toast.noAnnotator'), 'info', 5000);
    // (a model opened from elsewhere is not the open folder's)
    const folder = this.modelPath === null ? null : this.workspace;
    if (folder?.writable && !as && !runningInHost()) {
      await this.saveToFolder(true);
      return !this.unsaved;
    }
    const file = this.projectFile();
    const text = JSON.stringify(file, null, 2);
    // (what was saved is the state as it is now: edits made while the file is written stay unsaved)
    const savedAt = this.store.history.stateId;
    const loaded = this.loaded, sha256 = st.mesh!.sha256;
    const name = `${this.stem()}.lithicanalyst.json`;
    if (runningInHost() || (folder && !folder.writable)) return this.downloadProject(name, text, savedAt, false);
    // in a folder the folder's copy stays the project: this is a copy
    const written = folder ? () => undefined : this.savedMark(file, savedAt);
    const bound = !as && this.projectHandle?.sha256 === sha256 ? this.projectHandle : null;
    if (bound) {
      const permitted = askToWrite(bound.handle, bound.granted);
      return this.inTurn(() => this.writeProjectHandle(bound, permitted, text, written));
    }
    const pick = saveFilePicker();
    if (!pick) return this.downloadProject(name, text, savedAt, !folder);
    const chosen = pick(name).then((handle) => {
      const made = { handle, sha256, granted: true };
      if (!folder && this.loaded === loaded) this.projectHandle = made;
      return made;
    });
    return this.inTurn(async () => {
      try {
        const made = await chosen;
        if (await this.writeProjectHandle(made, Promise.resolve(true), text, written)) return true;
        // (another file can be chosen the next time)
        if (this.projectHandle === made) this.projectHandle = null;
        return false;
      } catch (e) {
        // closed without choosing: nothing; refused here: a download, as before
        return isAbort(e) ? false : this.downloadProject(name, text, savedAt, !folder);
      }
    });
  }

  /** Saves into files chosen by the user go one after the other, in the order they were asked for: on a slow disk too the last one stays. */
  private inTurn<T>(save: () => Promise<T>): Promise<T> {
    const done = this.fileWriting.then(save);
    this.fileWriting = done.catch(() => undefined);
    return done;
  }

  /** Overwrite the file the project came from or was saved to; a failure leaves the changes unsaved (no download instead). */
  private async writeProjectHandle(bound: NonNullable<App['projectHandle']>, permitted: Promise<boolean>, text: string, written: () => void): Promise<boolean> {
    const name = bound.handle.name;
    try {
      if (!(await permitted)) throw new Error(t('toast.notPermitted'));
      bound.granted = true;
      await writeHandle(bound.handle, text);
    } catch (e) {
      bound.granted = false;
      this.feedback.toast(t('toast.saveFailed', { name, msg: (e as Error).message }), 'error');
      return false;
    }
    written();
    this.feedback.toast(t('toast.saved', { name }));
    return true;
  }

  /** Download the project file; `note`: say (once a session) that this browser can only download. */
  private async downloadProject(name: string, text: string, savedAt: number, note: boolean): Promise<boolean> {
    const loaded = this.loaded, path = this.modelPath;
    const first = note && !this.downloadNoted;
    const outcome = await this.save(name, text, 'application/json', first ? t('toast.downloadOnly', { name }) : undefined);
    if (outcome !== 'saved') return false;
    if (first) this.downloadNoted = true;
    if (this.loaded !== loaded) return true;
    this.store.history.markSaved(savedAt);
    if (path !== null && this.unsaved && this.workspace?.session) await this.saveToFolder(false);
    if (this.loaded !== loaded || this.store.history.stateId !== savedAt) return true;
    // a read-only folder: this model's edits are downloaded now
    if (path !== null) this.undownloaded.delete(path);
    // (whether a download went through cannot be known: the browser's autosave stays)
    this.flushAutosave();
    this.unsaved = false;
    autosaveDownloaded(loaded!.info.sha256, path);
    this.sidebar.refresh('workspace');
    return true;
  }

  /** Open a project file: through the browser's open dialog where there is one (so that Save writes it again), else the file input. */
  openProject(): void {
    if (this.batch) return;
    const pick = openFilePicker();
    if (!pick) {
      this.projectInput.click();
      return;
    }
    const chosen = pick();
    void (async () => {
      let handle: ProjectFileHandle;
      try {
        handle = await chosen;
      } catch (e) {
        // not allowed here: the file input instead
        if (!isAbort(e)) this.projectInput.click();
        return;
      }
      let file: File;
      try {
        file = await handle.getFile();
      } catch (e) {
        this.feedback.toast(t('error.project', { msg: (e as Error).message }), 'error');
        return;
      }
      await this.openProjectFile(file, handle);
    })();
  }

  /** `savedText`: what the toast says once it is saved (instead of "Saved …"). */
  private async save(name: string, text: string, mime: string, savedText?: string): Promise<Awaited<ReturnType<typeof saveTextFile>>> {
    const outcome = await saveTextFile(name, text, mime);
    if (outcome === 'saved') this.feedback.toast(savedText ?? t('toast.saved', { name }), 'info', savedText ? 6000 : undefined);
    else if (outcome === 'declined') this.feedback.toast(t('toast.declined'));
    else if (outcome === 'busy') this.feedback.toast(t('toast.busy'), 'warn');
    else this.feedback.showCopy(name, text);
    return outcome;
  }

  private deleteSelection(e: KeyboardEvent): void {
    const sel = this.selection.id;
    if (!sel) return;
    e.preventDefault();
    this.showAnnotations();
    if (this.mode === 'measure') {
      if (this.store.measurement(sel)) deleteMeasurement(this.store, sel);
      else if (this.store.plane(sel)) deletePlane(this.store, sel);
      else if (this.store.symmetryRef(sel)) deleteSymmetry(this.store, sel);
      return;
    }
    if (this.mode === 'present') {
      if (this.store.section(sel)) deleteSection(this.store, sel);
      return;
    }
    if (this.mode !== 'annotate') return;
    if (this.store.state.flake.axis?.id === sel) deleteTechnologicalAxis(this.store);
    else if (this.store.workingEdge(sel)) deleteWorkingEdge(this.store, sel);
    else if (this.store.region(sel)) deleteRegion(this.store, sel);
    else if (this.store.relation(sel)) deleteRelation(this.store, sel);
    else if (this.store.sequence(sel)) deleteSequence(this.store, sel);
    else if (this.store.landmark(sel)) deleteLandmark(this.store, sel);
    else if (this.store.curve(sel)) deleteCurve(this.store, sel);
    else if (this.store.scar(sel)) deleteScar(this.store, sel);
  }

  undo(quiet = false): void {
    if (this.store.history.canUndo) this.showAnnotations();
    const c = this.store.history.undo();
    if (c && !quiet) this.feedback.toast(t('toast.undo', { what: t(c.labelKey) }), 'info', 1600);
  }

  redo(quiet = false): void {
    if (this.store.history.canRedo) this.showAnnotations();
    const c = this.store.history.redo();
    if (c && !quiet) this.feedback.toast(t('toast.redo', { what: t(c.labelKey) }), 'info', 1600);
  }

  // ------------------------------------------------------------ shading

  private applyShading(): void {
    const mv = this.meshView;
    if (!mv) return;
    if (this.display.shading === 'scan' && !mv.hasScanColors) this.display.shading = 'plain';
    mv.setShading(this.display.shading);
    if (this.display.shading === 'curvature') void this.updateCurvatureColors();
    void this.updateHeightShading();
    this.updateSymmetryShading();
    this.viewer?.requestRender();
  }

  /** What heights can be shown over: the ventral face's reference plane (a flake with one), then the valid fitted planes. */
  heightReferences(): Array<{ value: string; label: string }> {
    const out: Array<{ value: string; label: string }> = [];
    if (this.isFlake() && this.flake?.construction.plane) out.push({ value: 'ventral', label: t('height.ventral') });
    for (const p of this.planes) if (p.valid && p.center && p.normal) out.push({ value: p.id, label: p.label });
    return out;
  }

  /** The reference in use: the one chosen when there is such, else the first there is. */
  heightReference(): string | null {
    const refs = this.heightReferences();
    return (refs.find((r) => r.value === this.display.heightRef) ?? refs[0])?.value ?? null;
  }

  private heightPlane(): { point: Vec3; normal: Vec3; ventral: boolean } | null {
    const ref = this.heightReference();
    if (ref === 'ventral') {
      const p = this.flake!.construction.plane!;
      return { point: p.point, normal: p.normal, ventral: true };
    }
    const p = this.planes.find((x) => x.id === ref);
    return p?.center && p.normal ? { point: p.center, normal: p.normal, ventral: false } : null;
  }

  /** The range of the shading by height (±), as its slider shows it: mm with a stated unit, else the model's units. */
  heightRange(): { value: number; min: number; max: number; step: number; unit: string } {
    if (mmPerUnit(this.store.state.specimen.unit)) return { value: this.display.heightRangeMm, min: HEIGHT_RANGE_MM.min, max: HEIGHT_RANGE_MM.max, step: HEIGHT_RANGE_MM.step, unit: 'mm' };
    const d = HEIGHT_RANGE_DIAGONAL * (this.loaded?.diagonal ?? 1);
    return { value: this.heightRangeUnits ?? d, min: d / 10, max: d * 10, step: d / 10, unit: '' };
  }

  setHeightRange(value: number): void {
    if (mmPerUnit(this.store.state.specimen.unit)) this.setDisplay((d) => (d.heightRangeMm = value), 'height');
    else {
      this.heightRangeUnits = value;
      void this.updateHeightShading();
    }
  }

  /** The range in the model's units. */
  private heightRangeUnitsNow(): number {
    const mm = mmPerUnit(this.store.state.specimen.unit);
    return mm ? this.display.heightRangeMm / mm : this.heightRange().value;
  }

  /**
   * Shading by height over the reference plane: every vertex's height, coloured from slate (below) to ochre (above) at ±range; lines of
   * equal height every 0.4 of the range within it, and over the ventral reference plane the BSA's level, thicker. Only what changed is
   * done again (in slices).
   */
  private async updateHeightShading(): Promise<void> {
    const mv = this.meshView, loaded = this.loaded, layer = this.contourLayer;
    if (!mv || !loaded || !layer) return;
    const on = this.display.shading === 'height';
    layer.group.visible = on;
    const ref = on ? this.heightPlane() : null;
    if (!ref) {
      if (on) mv.setHeightColors(null);
      layer.clear();
      this.heightKey = '';
      this.viewer?.requestRender();
      return;
    }
    const range = this.heightRangeUnitsNow();
    const mm = mmPerUnit(this.store.state.specimen.unit);
    const level = ref.ventral && mm ? this.store.state.sampling.bsa_level_mm / mm : null;
    const key = JSON.stringify([ref.point, ref.normal, range, level, loaded.offset]);
    if (key === this.heightKey) return;
    this.heightKey = key;
    const token = ++this.heightToken;
    const o = loaded.offset;
    const g = loaded.geometry;
    const pos = g.getAttribute('position').array as Float32Array;
    const heights = await runSliced(heightsSteps(pos, [ref.point[0] - o[0], ref.point[1] - o[1], ref.point[2] - o[2]], ref.normal));
    if (token !== this.heightToken || this.loaded !== loaded) return;
    mv.setHeightColors(heightColors(heights, range));
    const interval = HEIGHT_CONTOUR_SHARE * range;
    const levels = [-2, -1, 0, 1, 2].map((k) => k * interval);
    const lines = await runSliced(isoSegmentsSteps(pos, g.index!.array as Uint32Array, heights, level !== null ? [...levels, level] : levels));
    if (token !== this.heightToken || this.loaded !== loaded) return;
    const thin = new Float32Array(levels.reduce((n, _, i) => n + lines[i].length, 0));
    let at = 0;
    for (let i = 0; i < levels.length; i++) {
      thin.set(lines[i], at);
      at += lines[i].length;
    }
    layer.sync(thin, level !== null ? lines[levels.length] : null, o);
    this.viewer?.requestRender();
  }

  private async updateCurvatureColors(): Promise<void> {
    const svc = this.curvature;
    const mv = this.meshView;
    if (!svc || !mv) return;
    const token = ++this.curvToken;
    this.curvBusy = true;
    this.sidebar.refresh('display');
    const colors = await svc.colors(this.display.curvScale, this.display.curvContrast);
    if (token !== this.curvToken || svc !== this.curvature) return;
    this.curvBusy = false;
    if (colors) mv.setCurvatureColors(colors);
    this.sidebar.refresh('display');
    this.viewer?.requestRender();
  }

  // ------------------------------------------------------------ meshes and projects

  /** Let go of the model and of everything drawn or computed for it (another model follows, or none). */
  private releaseMesh(): void {
    // what was still due stays so in the file written: of its points the folder's list knows nothing until they are made again
    if (this.due.size && this.modelPath !== null) this.gmSeen.delete(this.modelPath);
    this.due.clear();
    this.savedUnfinished = false;
    this.retouchPanelAsked = { section: false, plan: false };
    this.lowerBarrier = null;
    // what was hidden belongs to this model (a batch run comes back to it)
    if (!this.batch) {
      this.hiddenBy.clear();
      this.showAnnotations();
    }
    this.endAlign();
    this.relationChip?.close();
    this.clearHints();
    this.surfaceSnap?.dispose();
    this.curvature?.dispose();
    this.meshView?.dispose();
    this.surfaceSnap = null;
    this.rails = null;
    this.curvature = null;
    this.meshView = null;
    this.arrows?.clearAll();
    this.curves?.clearAll();
    this.landmarkLayer?.clearAll();
    this.resetObservers();
    this.measures?.clearAll();
    this.planesLayer?.clearAll();
    this.sectionLayer?.clearAll();
    this.regionLayer?.clear();
    this.contourLayer?.clear();
    this.heightKey = '';
    this.heightRangeUnits = null;
    this.upperLayer?.clear();
    this.borderLayer?.clear();
    this.partition = null;
    // (the next model's surface waits for its own measures: this one's edges would split it into thousands of pieces)
    this.measureBase = null;
    this.curveEdges = new Map();
    this.surfaceOutlines = [];
    this.fillBase = null;
    this.fill = null;
    this.fillShown = false;
    this.pending = { at: 0, active: false };
    this.pendingScar = null;
    this.curveEndsOf = new Map();
    this.rawLower = null;
    this.retouchBands = new Map();
    this.retouchSides.clear();
    this.bandPiece = new Map();
    this.bandKey = '';
    this.regions = null;
    this.seedComponent = [];
    this.upperCut = null;
    this.faceCuts = null;
    this.faceCutsKey = '';
    this.upper = null;
    this.upperComponent = [];
    this.forgetFaces();
    this.places.clear();
    this.outlineSeeds.clear();
    this.partitionToken++;
    this.cuts.clear();
    this.planes = [];
    this.borders = [];
    this.bordersToken++;
    this.symmetry.reset();
    this.syncPartingLine(null);
    this.symLimit = null;
    this.symShadeKey = '';
    this.symCut = { key: '', lines: null };
    this.configBox = null;
    this.configResult = null;
    this.pickedFace = null;
    this.flake = null;
    this.flakeToken++;
    this.edgeResults.clear();
    this.edgeToken++;
    this.edgesOnMesh.clear();
    this.sinuosityToken++;
    this.edgeAt = null;
    this.samplingTyped = { edge: null, bulb: null };
    this.coverageLayer?.clear();
    this.retouchResults.clear();
    this.retouchIndex = null;
    this.retouchIndexKey = '';
    this.retouchIndexToken++;
    this.retouchFrame = null;
    this.retouchFaces = null;
    this.retouchPieces = new Map();
    this.fitTyped = null;
    this.retouchStation = null;
    this.stationAuto = true;
    this.stationCache = null;
    this.planMarked = null;
    this.planShapeOf = null;
    this.planLoops = null;
    this.segmentLines = null;
    this.retouchExtrasToken++;
    this.retouchLayer?.clear();
    this.gm = null;
    this.gmDoneKey = '';
    this.edgeToken++;
    this.edgeLayer?.clear();
    this.workingEdgeLayer?.clear();
    this.edgeDetails = null;
    this.planEdgeId = null;
    this.edgeDrag = null;
    this.edgeColorKey = '';
    if (this.edgeLegend) this.edgeLegend.hidden = true;
    this.flakeMorph = null;
    this.flakeSection = null;
    this.platformAuto = null;
    this.platformToken++;
    this.regionFits = new Map();
    this.regionFitsOf = null;
    this.regionFitToken++;
    this.profileCross = null;
    this.profileAt = 0.5;
    this.ringLayer?.clear();
    this.loaded = null;
    this.previewLight = null;
    this.syncConfigViews();
  }

  /**
   * Put a model on the screen, with a new project. `specimenId`: the ID that gets (in a folder, see specimenIds); else the file name without its extension.
   * `path`: the model's place in the open folder (null: it is from elsewhere); from here on that is where its annotations are written.
   */
  private installMesh(loaded: LoadedMesh, specimenId?: string, path: string | null = null): void {
    const v = this.viewer;
    if (!v) return;
    // an unfinished curve is kept with the previous model, then saved
    this.tools?.cancel();
    if (this.folderSaveTimer) void this.saveToFolder(false);
    this.flushAutosave();
    this.releaseMesh();
    // what was still being asked about the previous model is of no interest now
    this.feedback.dismiss('model');
    this.modelPath = path;
    // the previous model's project file is not this one's
    this.projectHandle = null;
    this.putOff = false;
    this.baseHash = this.retiring = null;
    this.loaded = loaded;
    this.meshView = new MeshView(loaded);
    this.meshView.setRoughness(0.95 - 0.7 * GLOSS);
    const g = loaded.geometry;
    this.curvature = new CurvatureService(
      g.getAttribute('position').array as Float32Array,
      g.getAttribute('normal').array as Float32Array,
      g.index!.array as Uint32Array,
      loaded.orientationSign,
    );
    this.surfaceSnap = new SurfaceSnap(loaded, this.curvature, () => this.display.curvScale);
    this.curves?.setOrigin(loaded.offset);
    this.measures?.setOrigin(loaded.offset);
    this.planesLayer?.setOrigin(loaded.offset);
    this.symGroup?.position.set(loaded.offset[0], loaded.offset[1], loaded.offset[2]);
    this.symGroup?.updateMatrixWorld(true);
    this.sectionLayer?.setOrigin(loaded.offset);
    this.curvBusy = false;
    v.setMesh(this.meshView.mesh, loaded.offset, loaded.diagonal);

    const fresh = this.freshProject(loaded.info, specimenId, path !== null);
    this.selection.set(null);
    this.store.reset(fresh);
    this.startMeasuring(loaded);
    this.applyShading();
    this.updateMeshDependentUi();
    this.sidebar.refresh('all');
  }

  /** A new project for a model: its ID, the annotator and unit last used, the type chosen; for a model of the folder, the folder's rules. */
  private freshProject(info: MeshInfo, specimenId: string | undefined, inFolder: boolean): ProjectState {
    const prev = this.store.state;
    const fresh = emptyProject();
    fresh.mesh = info;
    fresh.specimen = {
      id: specimenId ?? info.fileName.replace(/\.[^.]+$/, ''),
      annotator: readPref('annotator', prev.specimen.annotator),
      unit: readPref('unit', prev.specimen.unit || 'mm'),
      notes: '',
      frame: null,
      // the type chosen on the start page, else as the last one (a project file then says what it is)
      type: this.newSpecimenType(prev.specimen.type),
    };
    return inFolder ? this.withFolderSettings(fresh) : fresh;
  }

  /** The settings a folder's models have in common, in place of a project's own. */
  private withFolderSettings(state: ProjectState): ProjectState {
    if (this.folderSampling) state.sampling = structuredClone(this.folderSampling);
    if (this.folderGm) state.gm = structuredClone(this.folderGm);
    return state;
  }

  /**
   * Close the model: finish the tool's work and the pending saves, let go of the
   * model and its layers, the undo history, the selection and the observers
   * compared with it, leave the folder, and go back to the start page. Asks first only
   * when edits would be lost (`lossOnLeaving`). With no model, only the last of that.
   */
  async closeModel(): Promise<void> {
    if (this.batch) return;
    if (!this.hasMesh()) {
      if (this.workspace) return;
      this.popovers.close();
      this.entered = false;
      this.updateMeshDependentUi();
      return;
    }
    this.popovers.close();
    this.relationChip?.close();
    this.tools?.cancel();
    await this.flushFolderSave();
    this.flushAutosave();
    if (!(await this.mayLeave())) return;
    this.stopOpening();
    this.setTool('select');
    this.clearScreen();
    this.pendingProject = null;
    this.workspace = null;
    this.files = null;
    clearTimeout(this.retryTimer);
    this.retryTimer = 0;
    this.folderTrouble = false;
    this.projectIndex = null;
    this.wsIds = new Map();
    this.wsDuplicates = [];
    this.undownloaded.clear();
    this.pendingAlign.clear();
    this.entered = false;
    this.updateMeshDependentUi();
    this.sidebar.refresh('all');
    this.queueCoords();
  }

  /** Take the model off the screen, with nothing in its place. */
  private clearScreen(): void {
    this.releaseMesh();
    this.feedback.dismiss('model');
    this.viewer?.clearMesh();
    this.measureToken++;
    this.measureBase = null;
    this.measuring = null;
    this.auto = null;
    this.autoMorph = null;
    this.autoFrameKey = '';
    this.faceAreas = null;
    this.curvBusy = false;
    this.projectHandle = null;
    this.lastHover = null;
    this.modelPath = null;
    this.baseHash = this.retiring = null;
    this.selection.set(null);
    this.store.reset(emptyProject());
    this.updateMeshDependentUi();
    this.sidebar.refresh('all');
  }

  private applyProject(state: ProjectState, toastKey: string | null = 'toast.projectLoaded'): void {
    withPlatformEnds(state);
    withRetouchCurvesKept(state);
    state.mesh = this.store.state.mesh;
    this.tools?.cancel();
    if (!this.batch) this.showAnnotations();
    this.selection.set(null);
    if (this.modelPath !== null) this.withFolderSettings(state);
    this.store.reset(state);
    // (nothing of what was there before is still to be written)
    clearTimeout(this.folderSaveTimer);
    this.folderSaveTimer = 0;
    if (toastKey) this.feedback.toast(t(toastKey, { what: countsText(state) }));
  }

  /** A model is asked for: what is on the screen is saved first, and an opening still under way is given up. The function returned tells whether this is still the one wanted. */
  private async beginOpening(path: string | null): Promise<() => boolean> {
    const files = this.files;
    this.stopOpening();
    const token = this.openToken;
    this.opening = path;
    await this.flushFolderSave();
    return () => token === this.openToken && this.files === files;
  }

  /** No opening is under way any more: one that is, is given up, and the screen stays as it is. */
  private stopOpening(): void {
    this.openToken++;
    this.opening = this.notOpened = null;
    this.feedback.busy(null);
  }

  /** Read a model file, saying over the view (or the start page) how far it is; only as long as it is the one wanted. */
  private async readModel(file: File, current: () => boolean): Promise<LoadedMesh> {
    const host = this.startShown() ? this.startEl : this.viewportEl;
    const step = async (stage: string) => {
      if (!current()) throw new Overtaken();
      this.feedback.busy(t(`load.${stage}`), host);
      await nextFrame();
      if (!current()) throw new Overtaken();
    };
    const raw = await readMeshFile(file, step);
    await step('indexing');
    return buildLoadedMesh(raw);
  }

  /**
   * Open a model file that is not the open folder's (the folder stays open, with none of its models on the screen, and nothing of this one is
   * written into it). `together`: a project file opened with it. One that cannot be read leaves the screen as it is.
   */
  private async openMeshFile(file: File, together: OpenedProject | null = null): Promise<void> {
    if (!this.viewer || this.batch) return;
    const current = await this.beginOpening(null);
    let loaded: LoadedMesh;
    try {
      if (!current() || !(await this.mayDrop())) throw new Overtaken();
      loaded = await this.readModel(file, current);
    } catch (e) {
      if (!current()) return;
      this.stopOpening();
      if (!(e instanceof Overtaken)) this.feedback.toast(openingError(e), 'error');
      return;
    }
    this.installMesh(loaded);
    this.stopOpening();
    this.saidLoaded(loaded, file.name);
    this.sidebar.refresh('workspace');
    const opened = together ?? this.takePending(loaded);
    const own = opened?.state.mesh?.sha256 === loaded.info.sha256 ? opened : null;
    this.baseHash = own && annotationsHash(own.state);
    const saved = await this.autosaveToRestore(loaded, own?.state ?? null);
    if (this.loaded !== loaded) return;
    if (saved) {
      this.applyProject(saved.state, null);
      this.feedback.toast(t('toast.restored', { what: countsText(saved.state) }));
      this.notInFile();
    } else if (own) this.applyProject(own.state);
    // the project's file goes with the model now that that is open
    if (own?.handle) this.projectHandle = { handle: own.handle, sha256: loaded.info.sha256, granted: false };
    if (opened && !own) await this.openProjectState(opened);
  }

  /** The model is open; and if it lies so far from the origin that its shape is not precise, that. */
  private saidLoaded(loaded: LoadedMesh, name: string): void {
    this.feedback.toast(t('toast.loaded', { name }));
    if (loaded.coarse) this.feedback.toast(t('error.coarse'), 'warn', 10000);
  }

  /** The project opened before its model, if this is that model; whatever it is, it waits no longer. */
  private takePending(loaded: LoadedMesh): OpenedProject | null {
    const pending = this.pendingProject;
    this.pendingProject = null;
    return pending?.state.mesh?.sha256 === loaded.info.sha256 ? pending : null;
  }

  /**
   * Annotations of the model just opened that the browser holds and no file does, as far as can be told, if the user wants them back: they are
   * not those of a new specimen, nor those of the project file (`kept`), and later than these, or changes this place in the folder has not seen
   * since (made on the file as it was before another window or computer wrote it). `goesOn`: they were made on the project file as it is now.
   */
  private async autosaveToRestore(loaded: LoadedMesh, kept: ProjectState | null): Promise<{ state: ProjectState; goesOn: boolean } | null> {
    const path = this.modelPath;
    const fresh = this.textHere(this.store.state), file = kept && this.textHere(kept), hash = kept && annotationsHash(kept);
    for (const entry of autosavesOf(loaded.info.sha256, path, this.workspace?.meshes ?? [])) {
      let state: ProjectState;
      try {
        state = parseProjectFile(entry.file);
      } catch (e) {
        this.feedback.toast(t('error.project', { msg: (e as Error).message }), 'error');
        continue;
      }
      const its = this.textHere(state);
      const unwritten = entry.path === path && entry.base !== undefined && !entry.downloaded && annotationsHash(state) !== entry.base;
      const wanted =
        its !== fresh &&
        (!kept || (its !== file && (state.modifiedAt > kept.modifiedAt || unwritten))) &&
        (await this.feedback.confirm(
          t('dlg.restore.title'),
          t('dlg.restore.body', { what: countsText(state), time: new Date(entry.savedAt).toLocaleString(dateLocale()) }),
          t('dlg.restore.yes'),
          t(kept ? 'dlg.restore.kept' : 'dlg.restore.no'),
          { about: 'model' },
        ));
      if (this.loaded !== loaded) return null;
      // taken back up or not, it may be written over from now on
      passAutosave(entry);
      if (wanted) return { state, goesOn: entry.base === hash };
    }
    return null;
  }

  /** Files dropped on the page: a model, a project file, or both together (the first of each). `handle`: the project file's. */
  private async openDropped(files: readonly File[], handle: Promise<ProjectFileHandle | null> | null): Promise<void> {
    if (!files.length) return;
    const isMesh = (f: File) => (SUPPORTED_EXTENSIONS as readonly string[]).includes(extensionOf(f.name));
    const mesh = files.find(isMesh), project = files.find((f) => extensionOf(f.name) === 'json');
    if (mesh) await this.openMeshFile(mesh, project && (await this.readProjectFile(project, handle && (await handle))));
    else if (project) await this.openProjectFile(project, handle && (await handle));
    else this.feedback.toast(t('error.unsupported'), 'error');
  }

  /** A project file as it is read (null: it cannot be, and that is said). `handle`: the file's (File System Access API), where there is one: Save then writes it again. */
  private async readProjectFile(file: File, handle: ProjectFileHandle | null): Promise<OpenedProject | null> {
    try {
      return { state: parseProjectFile(JSON.parse(await file.text())), handle };
    } catch (e) {
      this.feedback.toast(t('error.project', { msg: (e as Error).message }), 'error');
      return null;
    }
  }

  /** Open a project file for the model on the screen (`handle`: see `readProjectFile`). */
  private async openProjectFile(file: File, handle: ProjectFileHandle | null = null): Promise<void> {
    const opened = this.batch ? null : await this.readProjectFile(file, handle);
    if (opened) await this.openProjectState(opened);
  }

  /** The same, once it is read: one of another model only on the user's word. */
  private async openProjectState({ state, handle }: OpenedProject): Promise<void> {
    const loaded = this.loaded;
    if (state.mesh && state.mesh.sha256 !== loaded?.info.sha256) {
      const buttons = [
        { id: 'cancel', label: t('dlg.cancel') },
        ...(loaded ? [{ id: 'load', label: t('dlg.mismatch.yes') }] : []),
        { id: 'open', label: t('dlg.mismatch.openModel'), kind: 'primary' as const },
      ];
      const choice = await this.feedback.choose(t('dlg.mismatch.title'), t('dlg.mismatch.body', { file: state.mesh.fileName }), buttons, { about: 'model' });
      if (choice === 'open') {
        this.pendingProject = { state, handle };
        this.meshInput.click();
        return;
      }
      if (choice !== 'load' || this.loaded !== loaded) return;
      // the file is another model's project: this model's is not saved over it
      handle = null;
    }
    if (loaded) await this.replaceWith(state, handle);
  }

  /**
   * Put an opened project in the place of the annotations there are. Where these are in no file, or they are what the folder keeps for the
   * model, the user is asked first, told what is on either side. In a folder the project file replaced goes into the backups, and what was
   * opened is written in its place; without one, the annotations can be saved first.
   */
  private async replaceWith(state: ProjectState, handle: ProjectFileHandle | null): Promise<void> {
    const loaded = this.loaded, files = this.files, path = this.modelPath;
    if (!loaded || this.batch) return;
    const there = () => this.loaded === loaded && !this.batch;
    // (an unfinished curve is among what there is)
    this.tools?.cancel();
    let disk = NO_PROJECT;
    if (files && path !== null) {
      await this.flushFolderSave();
      try {
        disk = await files.look(projectPathFor(path));
      } catch (e) {
        this.feedback.toast(t('error.project', { msg: (e as Error).message }), 'error');
        return;
      }
      if (!there()) return;
    }
    const next = this.textHere(state);
    const lost = (st: Readonly<ProjectState>) => !nothingAnnotated(st) && this.textHere(st) !== next;
    const now = (path !== null || this.unsaved) && lost(this.store.state) ? this.store.state : disk.kind === 'project' && lost(disk.state) ? disk.state : null;
    if (now) {
      const replace: ChoiceButton = { id: 'replace', label: t('dlg.replace.yes') };
      const choice = await this.feedback.choose(
        t('dlg.replace.title'),
        dialogLines(path, t('dlg.replace.now', { what: countsText(now) }), t('dlg.replace.next', { what: countsText(state) })),
        [{ id: 'cancel', label: t('dlg.cancel') }, ...(path === null ? [replace, { id: 'save', label: t('dlg.replace.save'), kind: 'primary' as const }] : [{ ...replace, kind: 'primary' as const }])],
        { about: 'model' },
      );
      if ((choice !== 'replace' && !(choice === 'save' && (await this.saveProject()))) || !there()) return;
    }
    /** The folder has these very annotations of the model already. */
    const same = disk.kind === 'project' && disk.sha256 === loaded.info.sha256 && this.textHere(disk.state) === next;
    if (files && path !== null) {
      // what is on the screen and could not be written, or not without asking
      if (files.waiting(path) && (!(await this.backUpScreen(files, path)) || !there())) return;
      files.drop(path);
      files.took(path, disk, !same);
      this.baseHash = disk.kind === 'project' ? annotationsHash(disk.state) : null;
    }
    this.applyProject(state);
    this.projectHandle = handle ? { handle, sha256: loaded.info.sha256, granted: false } : null;
    if (path !== null && !same) this.notInFile();
  }

  // ------------------------------------------------------------ autosave

  /** A result is out: when it was the last one due, what was written without them is written again. */
  private resultsIn(): void {
    if (!this.savedUnfinished || this.resultsDue()) return;
    this.scheduleAutosave();
    this.scheduleFolderSave();
  }

  private scheduleAutosave(): void {
    if (!this.autosaveOk) return;
    clearTimeout(this.autosaveTimer);
    this.autosaveTimer = window.setTimeout(() => this.writeAutosaveNow(), 600);
  }

  /** Write a pending autosave immediately (before switching meshes or leaving the page). */
  private flushAutosave(): void {
    if (!this.autosaveTimer) return;
    clearTimeout(this.autosaveTimer);
    this.writeAutosaveNow();
  }

  private writeAutosaveNow(): void {
    this.autosaveTimer = 0;
    const st = this.store.state;
    // what its project file has needs no copy here, nor has a folder's default frame as it was given
    if (!st.mesh || !this.unsaved || this.store.history.stateId === this.givenAt) return;
    const ok = writeAutosave(st.mesh.sha256, this.keptProjectFile(), this.modelPath, this.baseHash);
    // the browser's storage is small; say so once instead of failing silently (a writable folder has the project file instead)
    if (!ok && !this.autosaveWarned && !(this.workspace?.writable && this.modelPath !== null)) {
      this.autosaveWarned = true;
      this.feedback.toast(t('toast.autosaveFull'), 'warn', 6000);
    }
  }

  // ------------------------------------------------------------ wiring

  private wireFiles(): void {
    this.meshInput.addEventListener('change', () => {
      const f = this.meshInput.files?.[0];
      this.meshInput.value = '';
      if (f) void this.openMeshFile(f);
      else this.pendingProject = null;
    });
    this.projectInput.addEventListener('change', () => {
      const f = this.projectInput.files?.[0];
      this.projectInput.value = '';
      if (f) void this.openProjectFile(f);
    });
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    let depth = 0;
    window.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      depth++;
      this.dropEl.hidden = false;
    });
    window.addEventListener('dragover', (e) => {
      if (hasFiles(e)) e.preventDefault();
    });
    window.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) this.dropEl.hidden = true;
    });
    window.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      this.dropEl.hidden = true;
      const files = Array.from(e.dataTransfer?.files ?? []);
      // a project file's handle is asked for now: the dropped items are gone after this event
      const items = Array.from(e.dataTransfer?.items ?? []).filter((x) => x.kind === 'file');
      const project = files.findIndex((f) => extensionOf(f.name) === 'json');
      void this.openDropped(files, project >= 0 ? droppedHandle(items[project]) : null);
    });
  }

  private wireKeyboard(): void {
    const boxes = new Boxes(() => this.store.history);
    keepPresses();
    window.addEventListener('keydown', (e) => {
      if (document.querySelector('.modal-backdrop')) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      // a box's keys are its own: Enter leaves it, Esc puts it back and leaves it (before a panel's Esc: the next Esc closes the panel), Ctrl+S still saves
      if (isTextBox(e.target) && !(mod && key === 's')) {
        boxes.key(e);
        return;
      }
      // a menu open (the start page's language menu too) goes with Esc
      if (e.key === 'Escape' && this.popovers.close()) {
        e.preventDefault();
        return;
      }
      // the start page's keys are its controls' own
      if (this.startShown()) return;
      // Ctrl+S saves, Ctrl+Shift+S asks for a file
      if (mod && key === 's') {
        e.preventDefault();
        this.saveProject(e.shiftKey);
        return;
      }
      // a list (select) with the focus: Esc leaves it
      if (isTyping(e.target)) {
        if (e.key === 'Escape') (e.target as HTMLElement).blur();
        return;
      }
      // the "Align vectors" mode: Esc leaves it, Enter confirms; the view still turns (Space) and the light moves (L), nothing else changes meanwhile
      if (this.align) {
        if (e.key === 'Escape') {
          e.preventDefault();
          this.endAlign();
        } else if ((e.key === 'Enter' || e.code === 'NumpadEnter') && !mod) {
          e.preventDefault();
          this.align.confirm();
        }
        if (!(e.code === 'Space' || e.code === 'KeyL') || mod) return;
      }
      // the bar of the relation just recorded: 1 / 2 / 3, Delete; Esc lets it go
      if (this.relationChip && !mod && !e.altKey && !e.shiftKey) {
        const choice = CHIP_KEYS[e.code];
        if (choice || e.key === 'Escape') {
          e.preventDefault();
          if (choice) this.applyRelationChoice(choice);
          else this.relationChip.close();
          return;
        }
      }
      const tool = this.tools?.activeTool ?? null;
      if (e.key === 'Shift') tool?.modifiersChanged?.(e);
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else if (tool?.undoStep?.()) this.showAnnotations();
        else this.undo();
        return;
      }
      if (mod && key === 'y') {
        e.preventDefault();
        this.redo();
        return;
      }
      if (mod || e.altKey) return;
      const sel = this.selection.id;
      if (e.code === 'Space') {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        this.tools?.setSpaceHeld(true);
        return;
      }
      if (e.code === 'KeyL') {
        if (!e.repeat) this.tools?.setLightHeld(true);
        return;
      }
      if (e.repeat && !['BracketLeft', 'BracketRight', 'Backspace', 'ArrowLeft', 'ArrowRight'].includes(e.code)) return;
      switch (e.code) {
        case 'KeyM':
          // Shift+M: M alone does nothing, so a letter typed where no box has the focus does not leave the mode (no model: the modes are not shown)
          if (e.shiftKey && this.hasMesh()) this.cycleMode();
          return;
        case 'KeyA':
          if (this.hasMesh() && this.mode === 'annotate') this.setTool('draw');
          return;
        case 'KeyR':
          if (this.hasMesh() && this.mode === 'annotate') this.setTool('region');
          return;
        case 'KeyP':
          if (this.hasMesh() && this.mode === 'annotate') this.setTool('curve');
          return;
        case 'KeyW':
          if (this.hasMesh() && this.mode === 'annotate' && this.isFlake()) this.setTool('working-edge');
          return;
        case 'KeyB':
          if (this.hasMesh() && this.mode === 'annotate' && !this.isGeneric()) this.setTool('relation');
          return;
        case 'KeyQ':
          if (this.hasMesh() && this.mode === 'annotate' && !this.isGeneric()) this.setTool('sequence');
          return;
        case 'KeyK':
          if (this.hasMesh() && this.mode === 'annotate') this.setTool('landmark');
          return;
        case 'KeyT':
          if (this.hasMesh() && this.mode === 'annotate' && this.isFlake()) this.setTool('axis');
          return;
        case 'KeyF':
          if (this.hasMesh() && this.mode !== 'compare') this.orientToAxis();
          return;
        case 'KeyX':
          if (this.hasMesh() && this.mode === 'present') this.setTool('section');
          return;
        case 'ArrowLeft':
        case 'ArrowRight':
          if (this.retouching()) {
            e.preventDefault();
            this.stepStation((e.code === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1));
          }
          return;
        case 'KeyD':
        case 'KeyG':
        case 'KeyN': {
          // N: a new sequence, in the sequence tool
          if (e.code === 'KeyN' && this.sequencing()) {
            this.newSequence();
            return;
          }
          const tool = MEASURE_TOOLS.find(([, , k]) => `Key${k}` === e.code);
          if (tool && this.hasMesh() && this.mode === 'measure') this.setTool(tool[0]);
          return;
        }
        case 'KeyV':
          this.setTool('select');
          return;
        case 'KeyS':
          if (['curve', 'landmark', 'axis'].includes(this.tools?.activeId ?? '')) this.cycleSnap();
          return;
        case 'Enter':
        case 'NumpadEnter':
          // what is being drawn first; else, with the focus on no control, the specimen frame is right
          if (tool?.commit?.() || (!controlOf(document.activeElement) && this.frameByEnter())) e.preventDefault();
          return;
        case 'Escape':
          // first what is fixed of a measure's drawing
          if (this.unpinHint()) return;
          if (this.leavePending()) return;
          if (!this.tools?.cancel()) {
            if (this.pickedFace) this.selectConfigFace(null);
            this.selection.set(null);
          }
          return;
        case 'Backspace':
          if (tool?.undoStep?.()) {
            e.preventDefault();
            this.showAnnotations();
            return;
          }
          if (e.repeat) return;
          this.deleteSelection(e);
          return;
        case 'Delete':
          this.deleteSelection(e);
          return;
        case 'KeyH':
          if (e.shiftKey) this.toggleAnnotations();
          else this.viewer?.viewAll(true);
          return;
        case 'PageDown':
        case 'PageUp':
          if (this.workspace) {
            e.preventDefault();
            // Shift + PageDown: the next model not started yet
            if (e.shiftKey && e.code === 'PageDown') this.nextUnstarted();
            else this.stepWorkspace(e.code === 'PageDown' ? 1 : -1);
          }
          return;
        case 'KeyC':
          if (this.lastHover) {
            this.viewer?.setRotationCenter(this.lastHover.point);
            this.feedback.toast(t('toast.rotationCentre'), 'info', 1200);
          }
          return;
        case 'BracketRight':
        case 'BracketLeft': {
          if (this.mode !== 'annotate') return;
          // step through the kind of item that is selected (arrows first when nothing is)
          const st = this.store.state;
          const ids = (sel && this.store.curve(sel)) || (!sel && !st.scars.length) ? st.curves.map((c) => c.id) : st.scars.map((a) => a.id);
          if (!ids.length) return;
          const i = sel ? ids.indexOf(sel) : -1;
          const step = e.code === 'BracketRight' ? 1 : -1;
          this.selection.set(ids[(i + step + ids.length) % ids.length] ?? ids[0]);
          return;
        }
        default:
          break;
      }
      if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
        this.showHelp('shortcuts');
        return;
      }
      // 1–9, and 0 for the tenth choice
      const digit = /^Digit([0-9])$/.exec(e.code) ?? /^Numpad([0-9])$/.exec(e.code);
      // the sequence tool: 1–9 choose the current sequence
      if (digit && digit[1] !== '0' && !e.shiftKey && this.sequencing()) {
        const q = this.store.state.sequences[Number(digit[1]) - 1];
        if (q) this.setCurrentSequence(q.id);
        return;
      }
      // a piece of surface left to the user: its type
      if (digit && !e.shiftKey && this.pending.active && this.mode === 'annotate') {
        const field = numberKeyField(REGION_FIELDS);
        const opt = field ? keyedOptions(field, this.store.state.specimen.type)[keyIndex(digit[1])] : undefined;
        if (opt === 'custom') {
          e.preventDefault();
          return this.sidebar.openCustomType();
        }
        if (opt) void this.setPendingType(opt.value);
        return;
      }
      if (digit && sel && this.mode === 'annotate') {
        this.showAnnotations();
        // a generic specimen's arrows have no attributes, nor its regions layers
        const generic = this.isGeneric();
        if (generic && (e.shiftKey || this.store.scar(sel))) return;
        // Shift + 1–5: the selected arrow's termination, or the selected retouch region's layer
        if (e.shiftKey) {
          const region = this.store.region(sel);
          if (region?.type === 'retouch') {
            const layer = Number(digit[1]);
            if ((RETOUCH_LAYERS as readonly number[]).includes(layer)) setRegionRetouchLayer(this.store, sel, layer);
            return;
          }
          const f = shiftNumberKeyField(SCAR_FIELDS);
          const opt = f?.options?.[keyIndex(digit[1])];
          if (f && opt && this.store.scar(sel)) setScarAttribute(this.store, sel, f.key, opt.value);
          return;
        }
        const specimenType = this.store.state.specimen.type;
        const region = this.store.region(sel);
        if (region) {
          const field = numberKeyField(REGION_FIELDS);
          // (a face of a core: what a face can be)
          const opt = field ? (specimenType === 'core' && isFace(region) ? faceOptions(field) : keyedOptions(field, specimenType))[keyIndex(digit[1])] : undefined;
          if (opt === 'custom') {
            // not typed into the box it opens
            e.preventDefault();
            return this.sidebar.openCustomType();
          }
          if (opt) this.setRegionTypeFor(sel, opt.value as RegionType);
          return;
        }
        const isCurve = !!this.store.curve(sel);
        const f = numberKeyField(isCurve ? CURVE_FIELDS : SCAR_FIELDS);
        if (!f) return;
        const opt = keyedOptions(f, specimenType)[keyIndex(digit[1])];
        // "custom": the user's own text
        if (opt === 'custom') {
          // not typed into the box it opens
          e.preventDefault();
          return this.sidebar.openCustomType();
        }
        if (!opt) return;
        if (isCurve) setCurveAttribute(this.store, sel, f.key, opt.value);
        else setScarAttribute(this.store, sel, f.key, opt.value);
      }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') this.tools?.setSpaceHeld(false);
      if (e.code === 'KeyL') this.tools?.setLightHeld(false);
      if (e.key === 'Shift' && !isTyping(e.target)) this.tools?.activeTool?.modifiersChanged?.(e);
    });
    window.addEventListener('blur', () => {
      this.tools?.setSpaceHeld(false);
      this.tools?.setLightHeld(false);
    });
  }

  /**
   * Select tool: the item under the cursor changed or the cursor moved over it; after a
   * pause its label and kind are shown next to the cursor ("S2 · Scar arrow").
   */
  private hoverTip(item: { id: string; x: number; y: number } | null): void {
    clearTimeout(this.hoverTipTimer);
    tips.hideAt();
    if (!item) return;
    this.hoverTipTimer = window.setTimeout(() => {
      const s = this.store;
      const scar = s.scar(item.id), curve = s.curve(item.id), landmark = s.landmark(item.id), m = s.measurement(item.id), section = s.section(item.id);
      const shownName = landmark ? this.labelledLandmarks(this.store.state).find((l) => l.id === landmark.id)?.name : '';
      const label = s.state.flake.axis?.id === item.id
        ? t('hover.axis')
        : scar
        ? `${scar.label} · ${t(this.isGeneric() ? 'hover.arrow.generic' : 'hover.arrow')}`
        : curve
          ? `${curve.label} · ${t('hover.curve')}`
          : landmark
            ? `${shownName} · ${t('hover.landmark')}`
            : m
              ? `${m.label} · ${t(`measure.type.${m.type}`)}`
              : section
                ? `${section.label} · ${t('tool.section')}`
                : null;
      if (label) tips.showAt(item.x, item.y, { label });
    }, 300);
  }

  /**
   * The "?" dialog: the about page (author, links, how to cite, licence) and the shortcuts (two columns: general and
   * mouse; the modes; keys as key caps, no explanations). The button opens it on the page last looked at, the shortcuts
   * the first time; the ? key on the shortcuts.
   */
  private showHelp(tab: 'about' | 'shortcuts' = this.helpTab): void {
    const specimen = this.store.state.specimen.type;
    const keyCount = (f: FieldDef | undefined) => (f ? keyedOptions(f, specimen).length : 0);
    const count = Math.max(keyCount(numberKeyField(SCAR_FIELDS)), keyCount(numberKeyField(CURVE_FIELDS)), keyCount(numberKeyField(REGION_FIELDS))) || 5;
    const generic = this.isGeneric();
    /** Keys ("Ctrl+Z / Ctrl+Shift+Z", "1 / 2 / 3 · Delete") as key caps; `hold`: to be held down. */
    const keys = (spec: string, hold: boolean): HTMLElement => {
      const dt = h('dt', {});
      if (hold) dt.append(h('span', { class: 'help-hold' }, t('help.hold')), ' ');
      spec.split(/( \/ | · | – )/).forEach((part, i) => dt.append(i % 2 ? h('span', { class: 'help-key-sep' }, part) : h('kbd', {}, part)));
      return dt;
    };
    /** A key or keys (`true`: held down), or what the mouse does (a text's key). */
    type Row = [string, string, boolean?];
    const group = (title: string, rows: Row[]): HTMLElement[] => [
      h('h3', {}, title),
      h('dl', {}, ...rows.flatMap(([k, v, hold]) => [k.startsWith('help.') ? h('dt', { class: 'help-mouse' }, t(k)) : keys(k, !!hold), h('dd', {}, t(v))])),
    ];
    const left = h(
      'div',
      { class: 'help-col' },
      ...group(t('help.group.general'), [
        ['Shift+M', 'help.k.mode'],
        ['V', 'help.k.select'],
        ['H', 'help.k.fit'],
        ['Shift+H', 'help.k.hide'],
        ['C', 'help.k.centre'],
        ['L', 'help.k.light', true],
        ['Space', 'help.k.space', true],
        ['Esc', 'help.k.esc'],
        ['Delete', 'help.k.delete'],
        ['Ctrl+Z / Ctrl+Shift+Z', 'help.k.undo'],
        ['Ctrl+S', 'help.k.save'],
        ['Ctrl+Shift+S', 'help.k.saveAs'],
        ['PageUp / PageDown', 'help.k.workspace'],
        ['Shift+PageDown', 'help.k.nextNew'],
      ]),
      ...group(t('help.group.mouse'), [
        ['help.m.leftDrag', 'help.m.rotate'],
        ['help.m.rightDrag', 'help.m.rotateDrawing'],
        ['help.m.middleDrag', 'help.m.pan'],
        ['help.m.wheel', 'help.m.zoom'],
        ['help.m.dblclick', 'help.m.centre'],
        ['help.m.firstPoint', 'help.m.close'],
      ]),
    );
    const right = h(
      'div',
      { class: 'help-col' },
      ...group(t('appMode.annotate'), [
        ...(this.isFlake() ? ([['T', 'help.k.axis'], ['F', 'help.k.orient']] as Row[]) : []),
        ['A', 'help.k.draw'],
        ['P', 'help.k.curve'],
        ...(this.isFlake() ? ([['W', 'help.k.workingEdge']] as Row[]) : []),
        ['R', 'help.k.region'],
        ...(generic ? [] : ([['B', 'help.k.relation'], ['Q', 'help.k.sequence']] as Row[])),
        ['K', 'help.k.landmark'],
        ...(generic
          ? ([['1', 'help.k.customType']] as Row[])
          : ([
              ['1 / 2 / 3 · Delete', 'help.k.relationPick'],
              ['1 – 9 / N', 'help.k.sequencePick'],
              // the tenth choice takes 0
              [count > 9 ? '1 – 9 · 0' : `1 – ${count}`, 'help.k.complete'],
              [`Shift+1 – ${shiftNumberKeyField(SCAR_FIELDS)?.options?.length ?? 5}`, 'help.k.termination'],
              // a retouch region's layer: only a flake has retouch layers
              ...((this.hasMesh() ? this.isFlake() : this.newSpecimenType() === 'flake') ? ([[`Shift+1 – ${RETOUCH_LAYERS.length}`, 'help.k.retouchLayer']] as Row[]) : []),
            ] as Row[])),
        ['S', 'help.k.snap'],
        ['Shift', 'help.k.shift', true],
        ['Enter', 'help.k.finish'],
        ...(this.hasMesh() && this.byFrameGrid() ? ([['Enter', 'help.k.confirmFrame']] as Row[]) : []),
        ['Backspace', 'help.k.back'],
        ['] / [', 'help.k.next'],
        ['Enter / Esc', 'help.k.align'],
      ]),
      ...group(t('appMode.measure'), [
        ['D / G / N', 'help.k.measure'],
        ['Backspace', 'help.k.back'],
      ]),
      ...((this.hasMesh() ? this.isFlake() : this.newSpecimenType() === 'flake')
        ? group(t('appMode.retouch'), [
            ['← / →', 'help.k.stationStep'],
            ['Shift+← / Shift+→', 'help.k.stationJump'],
          ])
        : []),
      ...group(t('appMode.present'), [
        ['X', 'help.k.section'],
        ['Enter', 'help.k.confirmFrame'],
        ['help.m.handleDrag', 'help.m.moveSection'],
        ['Shift', 'help.k.unaligned', true],
      ]),
    );
    const shortcuts = h('div', { class: 'help-cols', id: 'help-cols' }, left, right);
    const about = aboutPanel();
    const show = (page: 'about' | 'shortcuts') => {
      this.helpTab = page;
      about.hidden = page !== 'about';
      shortcuts.hidden = page !== 'shortcuts';
    };
    const tabs = segmented(
      'help-tab',
      null,
      [
        { value: 'about', label: t('help.tab.about') },
        { value: 'shortcuts', label: t('help.tab.shortcuts') },
      ],
      tab,
      (v) => show(v === 'shortcuts' ? 'shortcuts' : 'about'),
    );
    tabs.el.classList.add('help-tabs');
    tabs.el.setAttribute('aria-label', t('help.title'));
    show(tab);
    const body = h('div', { class: 'help-body' }, tabs.el, about, shortcuts);
    void this.feedback.choose(t('help.title'), body, [{ id: 'close', label: t('dlg.close'), kind: 'plain' }], { wide: true });

  }

  /** Small hook for automated tests and power users (window.lithicanalyst). */
  private exposeDebugApi(): void {
    const api = {
      version: __APP_VERSION__,
      /** The shell's appearance (light or dark). */
      theme: () => getTheme(),
      state: () => this.store.state,
      selection: () => this.selection.id,
      selectForTest: (id: string | null) => this.selection.set(id),
      project: (p: Vec3) => this.viewer?.project(new THREE.Vector3(p[0], p[1], p[2])),
      /** Surface point under a client position, or null. */
      pick: (x: number, y: number): Vec3 | null => {
        const hit = this.viewer?.pickSurface(x, y);
        return hit ? [hit.point.x, hit.point.y, hit.point.z] : null;
      },
      view: (toward: Vec3, up: Vec3) => this.viewer?.viewFrom(toward, up),
      setTool: (id: string) => this.setTool(id),
      mode: () => this.mode,
      setMode: (m: AppMode) => this.setMode(m),
      exportCsvText: () => scarVectorCsv(this.store.state, { excelBom: false }, this.configResult, this.startRegions()),
      /** The "Align vectors" mode (null: not in it): the ends as drawn and on the screen, the pairs, the residual. */
      align: () => this.align?.info() ?? null,
      /** What the preview draws. */
      alignDrawn: () => this.igesLayer?.counts() ?? null,
      /** Place an end as a drag would. */
      alignPlace: (end: number, to: Vec3) => this.align?.placeEnd(end, to),
      alignFit: () => this.align?.fit() ?? Promise.resolve(),
      /** Imported scars to be checked, not edited since. */
      toCheck: () => [...scarsToCheck(this.store.state)],
      /** A flake's frame and measurements (null for a core). */
      flake: () =>
        this.isFlake()
          ? { axis: this.store.state.flake.axis, frameSource: frameSource(this.store.state), measures: this.flake?.measures ?? null, reasons: this.flake?.reasons ?? null, geometry: this.flake?.geometry ?? null, parameters: FLAKE_PARAMETERS, platformAuto: this.platformAuto?.seed ?? null, bulb: this.flake?.construction.bulb ?? null, plane: this.flake?.construction.plane ?? null, ipaBand: this.flake?.ipaBand ?? null }
          : null,
      /** The profile panel: shown or not, where the section across is (share of the technological length), its width and thickness, and how many lines the ring on the model has. */
      sectionPanel: () => ({
        shown: !!this.profileEl && !this.profileEl.hidden,
        at: this.profileAt,
        width: this.profileCross?.width ?? null,
        thickness: this.profileCross?.thickness ?? null,
        ring: this.ringLayer?.group.children.length ?? 0,
      }),
      exportFlakesCsvText: () => flakesCsv(this.store.state, this.flake?.measures ?? null, { excelBom: false }, this.retouchIndex?.indices ?? null),
      /** A flake's retouch indices as stored, and why what is empty is empty. */
      retouch: () => {
        const r = this.retouchIndex;
        return r ? { ...r.indices, reasons: r.reasons, stationReasons: r.details.map((d) => ({ curveId: d.curveId, station: d.station, reason: d.reason, giurReason: d.giurReason })) } : null;
      },
      /** The retouch mode: the current station, and what each view says it is. */
      retouchView: () => {
        const panel = (id: string) => document.querySelector(id)?.getAttribute('data-station') ?? null;
        return {
          station: this.retouchStationNow(),
          marker: this.retouchLayer?.stationPoint() ?? null,
          lines: this.retouchLayer?.counts() ?? null,
          section: panel('#retouch-section-drawing'),
          plan: panel('#retouch-plan-station'),
          chart: document.querySelector('#retouch-chart-cursor')?.getAttribute('data-position') ?? null,
          tool: this.tools?.activeId ?? null,
          face: this.planFace,
          mark: this.planMarked,
          /** The fitted length being typed (% of S; null: none). */
          typed: this.fitTyped,
          /** The segments' middles on the model. */
          segments: this.retouchFrame?.frame.frame && this.planShapeOf
            ? this.planShapeOf.shape.segments.map((s) => {
                const f = this.retouchFrame!.frame.frame!, o = this.loaded?.offset ?? [0, 0, 0];
                return { segment: s.segment, model: [0, 1, 2].map((i) => f.origin[i] + o[i] + s.at[0] * f.x[i] + s.at[1] * f.y[i]) };
              })
            : null,
        };
      },
      /** The flake's own settings of them, through the actions. */
      retouchSettings: (change: { axis?: RetouchAxisChoice; flip?: boolean }) => {
        if (change.axis !== undefined) setRetouchAxis(this.store, change.axis);
        if (change.flip !== undefined) setRetouchFlip(this.store, change.flip);
      },
      /** The settings the folder's specimens share besides the distances: the fitted length (% of S), and the level of the bulb's outline (mm). */
      setRetouchFitPct: (pct: number) => setRetouchFitPct(this.store, pct),
      setBsaLevel: (mm: number) => setBsaLevel(this.store, mm),
      /** A curve's edge angles (null: not measured, or no unit stated). */
      edgeAngles: (curveId: string) => this.edgeAngleResult(curveId),
      edgeSinuosity: (curveId: string) => this.edgeSinuosity(curveId),
      exportEdgeSinuosityCsvText: () => edgeSinuosityCsv(this.store.state, this.edgeSinuosityRings(), { excelBom: false }),
      /** What the edge-angle colours show (null: none), and the two ends of their scale. */
      edgeColors: () => (this.edgeColorKey ? { key: this.edgeColorKey, min: this.edgeLegend?.querySelector('#edge-legend-min')?.textContent ?? null, max: this.edgeLegend?.querySelector('#edge-legend-max')?.textContent ?? null } : null),
      exportEdgeAnglesCsvText: () => this.edgeAnglesText({ excelBom: false }),
      flakeAngles: () => this.flakeAngles(),
      exportFlakeAnglesCsvText: () => this.flakeAnglesText({ excelBom: false }),
      /** What the angles are taken at: S, which distance of each kind is shown and which is being typed. */
      sampling: () => ({ size: this.specimenSizeS(), set: this.store.state.sampling, shown: Object.fromEntries(SAMPLING_KINDS.map((k) => [k, this.samplingPick(k)])), typed: { ...this.samplingTyped } }),
      addSampling: (kind: SamplingKind, pct: number) => this.addSampling(kind, pct),
      removeSampling: (kind: SamplingKind, pct: number) => removeSamplingValue(this.store, kind, pct),
      setSweep: (kind: SamplingKind, change: Partial<Sampling[SamplingKind]['sweep']>) => setSamplingSweep(this.store, kind, change),
      pickSampling: (kind: SamplingKind, pct: number) => this.pickSampling(kind, pct),
      samplingInfo: (kind: SamplingKind, pct: number) => this.samplingInfo(kind, pct),
      /** What the coverage draws on the model now. */
      coverage: () => this.coverageLayer?.info() ?? [],
      edgeStation: () => this.edgeStationNow(),
      setEdgeStation: (curveId: string, k: number) => this.setEdgeStation(curveId, k),
      /** Where the end of an arrow being dragged is shown. */
      endpointPreview: () => this.arrows?.endpointOverride?.point ?? null,
      // how strongly the selected arrow's two handles are drawn (null: it has none)
      arrowHandles: () => this.arrows?.handleOpacity() ?? null,
      gm: () => this.gm,
      exportGmText: (kind: 'tps' | 'csv' | 'curves' | 'surfaces' | 'pairs') => {
        const g = this.gm;
        if (!g) return '';
        const st = this.store.state;
        return kind === 'tps' ? landmarksTps(st, g) : kind === 'csv' ? gmLandmarksCsv(st, g, { excelBom: false }) : kind === 'curves' ? gmCurvesCsv(g) : kind === 'pairs' ? gmLandPairsCsv(g, st.gm) : gmSurfacesCsv(g);
      },
      gmTemplate: () => this.store.state.gm.template,
      gmTemplateInfo: () => this.gmTemplateInfo(),
      layGmTemplate: () => this.layGmTemplate(),
      gmDrawn: () => this.gmLayer?.counts() ?? null,
      retouchAngles: (curveId: string) => this.retouchAngleResult(curveId),
      exportRetouchAnglesCsvText: () => retouchAnglesCsv(this.store.state, this.retouchAngleCurves(), { excelBom: false }),
      /** Each working edge's row, why what is empty is empty, and how it is drawn. */
      workingEdges: () => ({ rows: this.workingEdgeDetails().map((d) => ({ ...d.row, reasons: d.reasons, focus: d.focus })), drawn: this.workingEdgeLayer?.counts() ?? null, picked: this.planEdgeId, pending: this.tools?.activeTool instanceof WorkingEdgeTool ? this.tools.activeTool.pending() : null }),
      exportFramesCsvText: () => framesCsv(this.store.state, this.frameSize(), { excelBom: false }),
      frameSize: () => this.frameSize(),
      exportProfileCsvText: () => this.profileText({ excelBom: false }),
      exportWorkingEdgesCsvText: () => workingEdgesCsv(this.store.state, this.workingEdgeDetails().map((d) => d.row), { excelBom: false }),
      /** What the 3D view draws now: arrows, curves, landmarks, working edges and painted regions by id. */
      drawn: () => {
        return { arrows: this.arrows?.drawnIds() ?? [], curves: this.curves?.drawnIds() ?? [], landmarks: this.landmarkLayer?.drawn() ?? [], regions: [...this.paintedRegions], workingEdges: this.workingEdgeLayer?.drawnIds() ?? [], edgeColored: this.edgeColorCurve };
      },
      /** The open curves' ends as the last partition found them (joined, distance, the curve they go to), and the rings drawn for them. */
      curveEnds: () => ({ states: Object.fromEntries(this.curveEndsOf), reach: this.measureBase ? JOIN_REACH_EDGES * this.measureBase.meanEdge : null, drawn: this.curves?.drawnEnds() ?? [] }),
      /** How many triangles a region's piece has (what its PLY holds). */
      regionFaceCount: async (id: string) => (await this.regionFaces(id))?.length ?? 0,
      /** Shading by height: the mode, the plane in use and those there are, the range, and the lines of equal height drawn. */
      heightShading: () => ({ shading: this.display.shading, reference: this.heightReference(), references: this.heightReferences(), range: this.heightRange(), contours: this.contourLayer?.counts() ?? null }),
      setProfilePage: (p: 'section' | 'bulb') => this.setProfilePage(p),
      /** The ids hidden for the session (of the open model). */
      hidden: () => [...(this.hiddenBy.get(this.store.state.mesh?.sha256 ?? '') ?? [])],
      setHidden: (id: string, hidden: boolean) => this.setHidden(id, hidden),
      /** Whether every annotation is out of the view (Shift+H). */
      annotationsHidden: () => this.bare,
      /** The volumetric configuration (null without arrows or before the mesh is measured). */
      configuration: () => this.configResult,
      bicone: () => (isBicone(this.configResult) ? this.configResult : null),
      light: () => ({ ...this.display.light }),
      configFace: () => this.pickedFace,
      selectConfigFace: (face: ConfigPick | null, turn = false) => this.selectConfigFace(face, turn),
      /** Why the bicone shows nothing (null: it does, or the box is used). */
      configStatus: () => this.configStatus(),
      /** Where a face's (or a cone's) middle is on the page, on the view cube and on the sketch (null when it faces away). */
      cubeFacePoint: (face: ConfigPick) => this.viewCube?.faceCentreClient(face) ?? null,
      sketchFacePoint: (face: ConfigPick) => this.sketch?.faceCentreClient(face) ?? null,
      /** The sketch's arrows: how many, and where the middle of a scar's is on the page (null when it faces away). */
      sketchArrowCount: () => this.sketch?.arrowCount() ?? 0,
      /** How many times the sketch and the view cube were drawn (the sketch only when it changes or is turned). */
      sketchRenders: () => this.sketch?.renders ?? 0,
      sketchOutlineWidth: () => this.sketch?.outlineWidth() ?? null,
      sketchOutlineBox: () => this.sketch?.outlineBox() ?? null,
      cubeDraws: () => this.viewCube?.draws ?? 0,
      sketchArrowPoint: (id: string) => this.sketch?.arrowClient(id) ?? null,
      /** Whether the configuration panel is shown. */
      configPanelShown: () => !!this.configEl && !this.configEl.hidden,
      exportConfigurationCsvText: () => configurationCsv(this.store.state, this.configResult, { excelBom: false }),
      exportFlakingSurfacesCsvText: () => flakingSurfacesCsv(this.store.state, this.configResult, { excelBom: false }),
      exportCurvesCsvText: () => curveCsv(this.store.state, { excelBom: false }, this.edgeSinuosityRings()),
      autoMeasurements: () => this.auto,
      /** Tests: when the flake's card warns of a sparse mesh round P (mm; null: as set). */
      setMeshWarnMm: (mm: number | null) => {
        this.meshWarn = mm ?? POP_MESH_WARN_MM;
        this.sidebar.refresh('flake');
      },
      planes: () => this.planes,
      /** Tests: planes take this much longer (ms) to be fitted to their regions, and as much again to have their lines on the model. */
      slowPlanes: (ms: number) => {
        this.planesDelay = ms;
      },
      /** Tests: a model opened from now on takes this much longer (ms) to be measured. */
      slowMeasures: (ms: number) => {
        this.measuresDelay = ms;
      },
      planeSectionCount: (id: string) => this.cuts.get(id)?.lines?.length ?? null,
      sectionFigure: async (id: string, format: 'png' | 'svg') => {
        const sec = this.store.section(id);
        const fig = sec ? this.makeFigure(sec) : null;
        if (!fig) return null;
        return { layout: fig.layout, data: format === 'svg' ? await fig.svg() : btoa(Array.from(await fig.png(), (c) => String.fromCharCode(c)).join('')) };
      },
      clipping: () => this.meshView?.material.clippingPlanes?.length ?? 0,
      /** The planes that cut the model open: normal (kept side) and constant. */
      clipPlanes: () => (this.meshView?.material.clippingPlanes ?? []).map((p) => [...p.normal.toArray(), p.constant]),
      /** A section as it is drawn (dragged: where it has come to), with where it cuts the model. */
      sectionDrawn: (id: string) => {
        const s = this.drawnSection(id);
        return s ? { point: s.point, normal: s.normal, across: s.across, keep: s.keep, lines: this.sectionLines(id) ?? [] } : null;
      },
      /** The selected section's handles that can be taken hold of, and a handle's outline on the page. */
      sectionHandles: () => this.sectionHandles?.usable() ?? [],
      sectionHandleOutline: (h: SectionHandle) => this.sectionHandles?.outline(h) ?? [],
      exportPlanesCsvText: () => planesCsv(this.store.state, this.planes, { excelBom: false }),
      towardViewer: () => this.viewer?.towardViewer() ?? null,
      cameraUp: () => this.viewer?.cameraUp() ?? null,
      /** The axes in the view's lower left: shown, the letters, the line below, which axes (`specimen` or `model`), and where each one's end is drawn. */
      axisGizmo: () => {
        const el = this.axisGizmo?.el;
        if (!el) return null;
        const ends = [...el.querySelectorAll('line')].map((l) => [Number(l.getAttribute('x2')), Number(l.getAttribute('y2'))]);
        return { shown: !el.hidden && el.getClientRects().length > 0, letters: this.axisGizmo!.letters(), caption: el.querySelector('.axis-gizmo-caption')?.textContent ?? '', frame: el.dataset.frame ?? '', ends };
      },
      /** The figure's preview: its picture's URL (null: none), and how many have been made. */
      // 'scheduled': made after the delay; 'held': waiting for the button to be let go; 'idle': nothing to come
      figurePreview: () => ({ url: this.previewUrl, made: this.previewMade, ...this.previewDrawn, timer: this.previewTimer < 0 ? 'held' : this.previewTimer > 0 || this.previewPending ? 'scheduled' : 'idle' }),
      /** Render the figure; PNG bytes as base64, or the SVG text. */
      figure: async (format: 'png' | 'svg') => {
        const fig = this.makeFigure();
        if (!fig) return null;
        if (format === 'svg') return { layout: fig.layout, data: await fig.svg() };
        const bytes = await fig.png();
        return { layout: fig.layout, data: btoa(Array.from(bytes, (c) => String.fromCharCode(c)).join('')) };
      },
      exportMeasurementsCsvText: () => measurementsCsv(this.store.state, this.auto, { excelBom: false }, this.regions?.totals ?? null, this.currentFile()),
      exportSymmetryCsvText: () => symmetryCsv(this.store.state, this.symmetryValues(), { excelBom: false }),
      /** The symmetry references' values, whether they are being computed, and the shading by deviation. */
      symmetry: () => ({ busy: this.symmetry.busy, values: this.symmetryValues(), partial: this.symmetry.values(this.store.state, this.loaded?.offset ?? null, true), worker: this.symmetry.inWorker }),
      /** Tests: hold back what the symmetry references ask for (they show as being computed), or let it go. */
      symmetryHold: (on: boolean) => this.symmetry.hold(on),
      symmetryShading: () => ({ shading: this.display.shading, reference: this.symmetryShadingRef(), limit: this.symmetryLimit(), legend: this.symLegend && !this.symLegend.hidden ? this.symLegend.textContent : null, colored: !!this.symShadeKey, line: this.symLine?.group.visible ? this.symLine.looks() : [] }),
      /** A vertex's mirror deviation by a reference (its index in the mesh), once computed for the shading. */
      symmetryDeviation: (id: string, vertex: number) => this.symmetry.vertexDeviation(id)?.[vertex] ?? null,
      /** The drawing of how a measure was taken: which row, what is fixed, its parts and what is on the view. */
      /** How a fitted plane (by its id; one of a group: and its region's) or a symmetry reference's plane (by the reference's id, while its row is pointed at) is drawn now. */
      planeStyle: (id: string, regionId?: string) => this.planeStyle(id, regionId),
      measureHint: () => ({
        key: this.hintShown?.key ?? null,
        pinned: this.hintPinned,
        prims: (this.hintShown?.hint ?? []).map((p) => ({ kind: p.kind, part: p.part, role: p.kind === 'faces' ? p.tint : p.kind === 'patch' ? 'current' : p.role, label: p.kind === 'line' || p.kind === 'arc' ? (p.label ?? null) : null, points: p.kind === 'faces' ? null : p.points })),
        drawn: this.hintLayer?.counts() ?? null,
        /** How each part is drawn: its opacity as a share of the current one's, and whether it carries its value. */
        looks: this.hintLayer?.looks() ?? null,
        labels: [...document.querySelectorAll<HTMLElement>('.hint-label')].map((el) => el.textContent ?? ''),
      }),
      regions: () => this.regions,
      regionCount: () => this.partition?.count ?? null,
      exportRegionsCsvText: () => regionsCsv(this.store.state, this.regions?.results ?? [], { excelBom: false }),
      exportCoreFacesCsvText: () => coreFacesCsv(this.store.state, this.regions?.results ?? [], this.coreFaces, { excelBom: false }),
      /** A core's faces: what each is made of, the parts that are none yet, and the one of these shown on the model (null: none). */
      coreFaces: () => ({ faces: this.coreFaces, free: this.freeFaces(), shown: this.facePreview }),
      exportManualMeasurementsCsvText: () => manualMeasurementsCsv(this.store.state, { excelBom: false }),
      exportRelationsCsvText: () => relationsCsv(this.store.state, { excelBom: false }),
      landmarkTable: () => this.landmarks,
      agreement: () => this.agreement,
      agreementBusy: () => this.agreementBusyFlag,
      /** The distance limit of the pairing in use (coordinate units). */
      compareGate: () => this.compareGate(),
      observers: () => this.observerList(),
      workspace: () => this.workspaceInfo(),
      /** Open a folder given as a directory handle (tests hand in one of their own). */
      openFolderHandle: async (handle: DirectoryHandle) => this.useWorkspace(await workspaceFromHandle(handle)),
      /** Specimen IDs of the folder's models, by path. */
      specimenIds: () => Object.fromEntries(this.wsIds),
      batch: () => this.batchInfo(),
      exportLandmarksText: (kind: 'tps' | 'fcsv' | 'csv') => this.landmarkExport(kind, false).text,
      exportSeriesCsvText: () => seriesCsv(this.store.state, { excelBom: false }),
      relationChecks: () => this.relationChecks(),
      harris: () => this.harrisLayoutNow(),
      harrisSvg: () => harrisSvg(this.harrisLayoutNow(), this.harrisStyle(null), this.harrisPrint()),
      /** Scars drawn highlighted (a selected relation's, or those of the opened problems). */
      highlighted: () => [...(this.emphasis()?.ids ?? [])],
      /** Scar clicked first with the relation tool (null when none). */
      relationPending: (): string | null => {
        const tool = this.tools?.activeTool;
        return tool instanceof RelationTool ? tool.pending() : null;
      },
      /** The sequence the sequence tool puts scars into. */
      currentSequence: () => this.currentSequence,
      /** Pairs of scars whose regions border on each other: all of them, and those with no relation yet. */
      borders: () => ({ all: this.borders.map((b) => [b.a, b.b, b.length] as const), unjudged: this.unjudgedBorders().map((b) => [b.a, b.b] as const) }),
      /** Whether the Harris matrix panel is shown. */
      harrisShown: () => !!this.harrisEl && !this.harrisEl.hidden,
      /** Arrows drawn faded (scars in no sequence, while sequencing). */
      fadedArrows: () => [...(this.arrows?.faded ?? [])],
      /** Lines drawn along the borders of scars not judged yet (two per chain: outline and core). */
      borderLines: () => this.borderLayer?.group.children.length ?? 0,
      /** The point the camera turns around. */
      viewTarget: (): Vec3 | null => (this.viewer ? [this.viewer.controls.target.x, this.viewer.controls.target.y, this.viewer.controls.target.z] : null),
      closeModel: () => this.closeModel(),
      module: () => (this.startShown() ? null : this.hasMesh() ? this.store.state.specimen.type : this.newSpecimenType()),
      /** What the specimen has of what it is annotated with. */
      annotationStatus: () => annotationStatus(this.store.state, this.regions?.results ?? []),
      /** The pieces of surface without a region: as the card says, what each would be filled with, and which are painted now. */
      fill: () => ({ info: this.fillInfo(), pieces: this.fill?.pieces ?? [], painted: this.paintedFill }),
      /** How near a line drawn now has to be to a curve to go on it (null: it follows none). */
      followReach: () => this.curveRails()?.reach ?? null,
      /** A platform end placed by hand at a point, on the outline, as in a file from before they followed the curves. */
      placePlatformEnd: (p: Vec3) => {
        const on = this.onPlatformOutline(p);
        if (on) this.selection.set(placePlatformEnd(this.store, on));
      },
      /** The type asked for the next curve drawn. */
      nextCurveType: () => this.nextCurveType,
      /** A landmark's diameter on the screen as drawn, in CSS pixels. */
      landmarkDiameter: (id: string) => this.landmarkLayer?.screenDiameter(id) ?? null,
      /**
       * Nothing is computed in the background or waits to be: no result is still to come for what was done so far (the mesh's and
       * a flake's measures, the regions and planes, symmetry, edge and retouch angles and indices, the GM points, curvature and
       * height colours, the comparison, a folder's batch). Saving and the figure's preview are not computations: see
       * `folderSavePending`, `folderWriting`, `figurePreview`.
       */
      idle: () => !this.waiting.size && ![...this.due.values()].some((d) => !d.failed) && !slicedRunning() && !this.symmetry.busy && !this.curvBusy && !this.agreementBusyFlag && !this.batch,
      /** Whether anything in the view is still coming in. */
      tweening: () => this.viewer?.tweening ?? false,
      unsaved: () => this.store.history.dirty,
      /** The folder's copy of the project is about to be written (the debounced save after a change). */
      folderSavePending: () => this.folderSaveTimer !== 0,
      /** The folder's project files are being read or written, or a file saved to is. */
      folderWriting: () => this.files?.busy ?? false,
      /** The busy overlay over the view, as loading shows it (null: gone). */
      busy: (text: string | null) => this.feedback.busy(text, this.viewportEl),
      /** Points of the measurement being taken (null when no measuring tool is active). */
      measureDraft: (): Vec3[] | null => {
        const tool = this.tools?.activeTool;
        return tool instanceof MeasureTool ? tool.draftPoints() : null;
      },
      /** Points of the curve being drawn (null when the curve tool is not active). */
      curveDraft: (): Vec3[] | null => {
        const tool = this.tools?.activeTool;
        return tool instanceof DrawCurveTool ? tool.draftPoints() : null;
      },
      projectJson: () => this.projectFile(),
      /** Snapping on the current mesh: readiness and per-vertex feature strength (for tests). */
      snap: {
        prepare: (mode: SnapMode) => this.surfaceSnap?.prepare(mode) ?? Promise.resolve(false),
        strongest: (mode: SnapMode, count: number) => this.surfaceSnap?.strongest(mode, count) ?? [],
        strengthAt: (mode: SnapMode, p: Vec3) => this.surfaceSnap?.strengthAt(mode, p) ?? null,
      },
    };
    (window as unknown as { lithicanalyst: typeof api }).lithicanalyst = api;
  }
}

