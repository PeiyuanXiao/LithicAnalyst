import type { FlakeEmptyReason, FlakeMeasure } from '../compute/flake';
import type { GmResult } from '../compute/gm';
import type { RetouchAngleResult } from '../compute/retouchAngle';
import type { SnapMode } from '../compute/surfacePath';
import type { PlaneChoice, PlaneResult } from '../compute/planes';
import type { FrameSize } from '../compute/profile';
import type { SectionDirection, SectionPlace } from '../compute/sectionPlane';
import type { FigureLayout, FigureSettings } from '../render/figure';
import type { FillReason } from '../compute/fillRegions';
import type { FaceContent, FreeFace } from '../compute/projectRegions';
import type { RegionResult, RegionTotals } from '../compute/regions';
import type { AutoMeasurements } from '../core/derived';
import type { ProjectStore } from '../core/store';
import type { Measurement, SamplingKind, Vec3 } from '../core/types';
import type { ArrowDisplay } from '../render/arrowLayer';
import type { LightSettings } from '../render/lighting';
import type { ShadingMode } from '../render/meshView';
import type { Selection } from '../tools/selection';
import type { Feedback } from './feedback';
import type { Popovers } from './popover';

/** Work modes; each shows only its own tools and sidebar sections. */
export const APP_MODES = ['annotate', 'measure', 'retouch', 'present', 'compare'] as const;
export type AppMode = (typeof APP_MODES)[number];

export interface DisplaySettings {
  shading: ShadingMode;
  /** Light direction and height (the fill light keeps its default). */
  light: LightSettings;
  /** Smoothing passes for the curvature map (0–100). */
  curvScale: number;
  curvContrast: number;
  /** Shading by height: over which plane (`ventral`, or a fitted plane's id), and its range (±) in mm with a stated unit. */
  heightRef: string;
  heightRangeMm: number;
  /** Shading by mirror deviation: by which symmetry reference (its id; else the first). */
  symmetryRef: string;
  /** Arrow display; `labels` and `showHidden` apply to curves too. */
  arrows: ArrowDisplay;
  /** What traced curves are drawn toward. */
  curveSnap: SnapMode;
  /** Colour the surface regions. */
  regions: boolean;
  /** Show the Harris matrix panel (annotate mode). */
  harris: boolean;
  /** Show the volumetric configuration panel and the view cube (annotate mode). */
  configuration: boolean;
  /** Show a flake's profile panel. */
  profile: boolean;
  /** Show a flake's semilandmarks for geometric morphometrics. */
  gmPoints: boolean;
  /** Show the surface semilandmarks of the open specimen. */
  gmSurface: boolean;
  /** The retouch mode's section and plan panels, the segments' lines and the original edge on the model. */
  retouchSection: boolean;
  retouchPlan: boolean;
  retouchLines: boolean;
  retouchEdge: boolean;
  excelBom: boolean;
  /** The axes in the view's lower left. */
  axes: boolean;
  /** Where the sampling distances of the angles lie on the model (measure mode, while their card is open). */
  coverage: boolean;
}

/** What a share of the specimen's size comes to on the open one. */
export interface DistanceInfo {
  /** In the coordinate unit; null without the specimen's size. */
  distance: number | null;
  /** Too short for the mesh's triangles (COARSE_DISTANCE_EDGES). */
  coarse: boolean;
}

/** And as a sampling distance. */
export interface SamplingInfo extends DistanceInfo {
  /** How many stations of the curves measured end before it. */
  stationsBeyond: number;
  /** A flake's EPA (with the edge's distances) or its bulb angle: whether the section ends before it. */
  proximalBeyond: boolean;
}

export type DisplayAspect = 'height' | 'symmetry' | 'retouch' | 'gm' | 'light' | 'shading' | 'curvature' | 'arrows' | 'snap' | 'regions' | 'harris' | 'configuration' | 'profile' | 'axes' | 'coverage' | 'other';

/** What can be picked in the configuration: a face of the box or a cone of the bicone. */
export type ConfigPick = import('../core/fields').ConfigFace | import('../core/fields').BiconeCone;

/** Why the bicone shows nothing: its symmetry reference is being computed, the mesh is not closed, or the curve gives no volumes. */
export type ConfigStatus = 'computing' | 'not_closed' | 'split_invalid' | 'curve_crosses' | 'negative_volume';

/** What the retouch mode's chart of the layers shows: one of their methods. */
export type EdgeChartMethod = import('../compute/retouchAngle').RetouchAngleMethod;

/** What the sidebar panels may ask of the application. */
/** An open curve's end: joined or not, and how far the nearest curve it goes to lies (coordinate units; null: none) and which that is (its id). */
export interface CurveEndInfo {
  joined: boolean;
  distance: number | null;
  to: string | null;
}

export interface AppApi {
  readonly store: ProjectStore;
  readonly selection: Selection;
  readonly display: DisplaySettings;
  readonly feedback: Feedback;
  /** Menus and small panels: one open at a time. */
  readonly popovers: Popovers;
  readonly mode: AppMode;
  setDisplay(change: (d: DisplaySettings) => void, aspect: DisplayAspect): void;
  hasMesh(): boolean;
  /** The open model's type, or with none the module chosen (what the next model will be). */
  moduleType(): import('../core/fields').SpecimenType;
  /** What a model not yet annotated becomes (the `specimenType` preference: the start page and the specimen panel set it too). */
  newSpecimenTypeOf(): import('../core/fields').SpecimenType;
  setNewSpecimenType(type: import('../core/fields').SpecimenType): void;
  /** The frame the open folder gives to cores and generic specimens opened without one. */
  defaultFrame(): import('../core/types').DefaultFrame;
  setDefaultFrame(source: import('../core/types').DefaultFrame): void;
  /** The last change was the user's own (not a model or project opened, undo or redo): what it changed may flash. */
  userChanged(): boolean;
  hasScanColors(): boolean;
  /** Why a shading cannot be chosen now ("Height: needs …"), or null when it can: what greys it out is what it says. */
  shadingWhyNot(mode: import('../render/meshView').ShadingMode): string | null;
  curvatureBusy(): boolean;
  focusArrow(id: string): void;
  focusCurve(id: string): void;
  /** Null while the mesh is being measured (or without a mesh). */
  autoMeasurements(): AutoMeasurements | null;
  /** The model's size along the specimen frame as it is now (null: there is none, or no model). */
  frameSize(): FrameSize | null;
  /** The row of a measure (`group:item`) the pointer is on, after a moment drawn on the model (null: none). */
  hoverHint(key: string | null): void;
  /** The row of a measure with the keyboard's focus: drawn at once. */
  focusHint(key: string | null): void;
  /** A click on such a row: fixed; again to let go. */
  pinHint(key: string): void;
  /** The rows were made anew: mark those shown and fixed. */
  paintHintRows(): void;
  measuringBusy(): boolean;
  formatMeasurement(m: Measurement): string;
  planeResults(): PlaneResult[];
  /** A new plane, or a group of them, of what the menu offered. */
  addPlane(choice: PlaneChoice): void;
  viewAlongPlane(id: string): void;
  /** Where a section lies as it is drawn (dragged by its handles: where it has come to), and whether it cuts the model there; null without a model. */
  sectionWhere(id: string): (SectionPlace & { cuts: boolean }) | null;
  /** Turn a section to a standard direction of the specimen frame, about its point. */
  orientSection(id: string, direction: SectionDirection): void;
  /** Move a section to `value`: % of the model's extent when it has a standard direction, else its distance from the model's centre (what is beyond the model is its end). */
  placeSection(id: string, value: number): void;
  /** New sections in a standard direction at these places (%): a single one is selected, of several only those not there yet are added (one step). */
  addSectionsAt(direction: SectionDirection, pcts: readonly number[]): void;
  /**
   * Specimen frame: front view from the current view or a plane's normal, the model file's axes, or by the surface normals;
   * vertical from an arrow; turn about Z (on the page), X or Y; the other face.
   */
  setFrameFromView(): void;
  setFrameFromPlane(id: string): void;
  setFrameFromModel(): void;
  setFrameFromNormals(): void;
  setFrameVertical(scarId: string): void;
  /** `base`: the matrix to turn from (fine turning keeps turning the same start); `axis`: the frame's own, Z when left out. */
  turnFrame(deg: number, base?: number[], axis?: import('../core/frame').FrameAxis): void;
  flipFrame(): void;
  clearFrame(): void;
  /** What tells the faces and the ends apart along a frame that a computation made, or was turned from one (null: none such, or nothing to tell them by); `pending`: being worked out, the last known meanwhile. */
  frameEvidence(): { evidence: import('../compute/normalFrame').FrameEvidence | null; pending: boolean } | null;
  /** The user has seen that the frame puts the right face and the right end first. */
  confirmFrame(): void;
  /** Put the camera on the specimen frame (in a short transition). */
  viewFrame(): void;
  readonly figure: FigureSettings;
  setFigure(change: (f: FigureSettings) => void): void;
  /** Size of the figure with the current settings (null without a mesh). */
  figureLayout(): FigureLayout | null;
  exportFigure(format: 'png' | 'svg'): void;
  /** Whether the figure asked for in this format has been waiting for a moment for what it shows to be computed. */
  figureWaiting(format: 'png' | 'svg'): boolean;
  /** The figure's preview (an image URL), or null while there is none. */
  figurePreview(): string | null;
  /** Make the preview again shortly (the figure's card was opened). */
  schedulePreview(): void;
  exportSection(id: string, format: 'png' | 'svg'): void;
  /** Surface regions as found on the mesh (null before it is partitioned). */
  regionInfo(): { results: RegionResult[]; totals: RegionTotals } | null;
  setRegionType(id: string, type: string): void;
  /**
   * The pieces of surface without a region: how many can be filled at once, are left to the user, are strips; and of those left the
   * current one (`at`, from 1), why it is left, the labels of the arrows in it, whether it is being looked at (highlighted, the number
   * keys its own). Null: not known yet.
   */
  fillInfo(): { fill: number; pending: number; strips: number; current: { at: number; piece: number; reason: FillReason; arrows: string[]; active: boolean } | null } | null;
  /** Fill those that can be, in one undo step. */
  fillRegions(): Promise<void>;
  /** The terminations left empty (files of before 34w) filled in, in one undo step. */
  fillTerminations(): void;
  /** Undo and redo; `quiet`: without the message what it was (from a box that shows it). */
  undo(quiet?: boolean): void;
  redo(quiet?: boolean): void;
  /** Show on the model what would be filled, and what is left to the user. */
  previewFill(on: boolean): void;
  /** Turn the view to the current one of those left to the user, or to the one `step` further. */
  showPending(step?: number): void;
  /** Give the one being looked at a region of this type, and go on to the next. */
  setPendingType(type: string): Promise<void>;
  /** The parts of a core's surface that are no face yet, the largest first (none while no edge and no outline parts it). */
  freeFaces(): readonly FreeFace[];
  /** Show one of them on the model as it would be (null: none). */
  previewFace(piece: number | null): void;
  /** Make one of them a face, a flaking surface, and select it. */
  addFace(piece: number): Promise<void>;
  /** What one of a core's faces is made of, as last found (null: it lies nowhere on the mesh, or is no face). */
  faceContent(id: string): FaceContent | null;
  /** Whether a region has triangles to export (its seed on the mesh). */
  regionHasFaces(id: string): boolean;
  /** Whether a back ridge parts a back from the dorsal face (null: not known yet, or no back follows it). */
  backCut(curveId: string): boolean | null;
  /** An open curve's two ends (start, end) as the last partition found them, and how near an end must come to join (coordinate units); null: not known (closed, or not partitioned yet). */
  curveEnds(curveId: string): { ends: [CurveEndInfo, CurveEndInfo]; reach: number } | null;
  /** A region as a PLY mesh of its own (a download). */
  exportRegionPly(id: string): void;
  /** The symmetry references' values (those computed in full). */
  symmetryValues(): import('../compute/symmetry').SymmetryValues[];
  /** A reference as its card shows it: its values so far, those before, how far the rest is (null: no such reference). */
  symmetryShown(id: string): import('./symmetryRunner').SymmetryShown | null;
  /** Null before the mesh is measured. */
  meshClosed(): boolean | null;
  /** Direction toward the viewer (for orienting a curve's normal). */
  towardViewer(): Vec3;
  /** Checks of the relations and sequences. */
  relationChecks(): import('../compute/relations').RelationChecks;
  /** Problem list opened (its scars are highlighted); `focus`: highlight only this problem's scars. */
  readonly problemsOpen: boolean;
  setProblems(open: boolean, focus?: number | null): void;
  problemFocus(): number | null;
  /** Landmark names carried over from the last specimen: the next one to use (null when used up), or null when not in use. */
  nameQueue(): { next: string | null } | null;
  /** The landmark names of the last specimen (empty when there are none). */
  previousNames(): string[];
  reuseNames(): void;
  skipName(): void;
  stopNames(): void;
  /** Compare mode: the open project first, then the project files read for comparison. */
  observerList(): Array<{ id: string; label: string; fileName: string; included: boolean; color: string; current: boolean }>;
  addObserverFiles(): void;
  setObserverIncluded(id: string, included: boolean): void;
  removeObserver(id: string): void;
  /** Largest distance for matching arrows and curves, in the specimen unit. */
  compareGate(): number;
  setCompareGate(v: number): void;
  agreementResult(): { rows: import('../compute/agreement').AgreementRow[]; summary: import('../compute/agreement').SummaryRow[] } | null;
  agreementBusy(): boolean;
  /** Show in 3D the pair of items that differ most in a metric (a row of the table); again to clear. */
  focusAgreement(itemType: string, metric: string, a: string, b: string): void;
  /** The row whose pair is shown (`type|metric|a|b`), or null. */
  agreementFocus(): string | null;
  /**
   * The open folder: its models (paths), which one is open (−1: none of them), which have a
   * project and of which type (null: no project, or not read yet), and (read-only folder) how many edited models were not downloaded.
   */
  workspaceInfo(): { name: string; writable: boolean; meshes: string[]; index: number; started: boolean[]; toAlign: boolean[]; types: Array<import('../core/fields').SpecimenType | null>; completion: Array<{ done: number; total: number } | null>; gm: Array<import('../compute/gmTemplate').GmStanding | null>; template: string | null; framesToCheck: boolean[]; undownloaded: number } | null;
  openWorkspaceMesh(i: number): Promise<void>;
  stepWorkspace(step: number): void;
  /** Open the next model without a project. */
  nextUnstarted(): void;
  /** Read-only folder: this session's projects as one ZIP. */
  downloadProjects(): Promise<void>;
  /** A batch run: progress, failures so far, paused (figures while the page is in the background), seconds left (null: not known yet). */
  batchInfo(): { kind: 'measure' | 'figures'; done: number; total: number; failed: number; paused: boolean; eta: number | null } | null;
  cancelBatch(): void;
  /** Figures: PNG and SVG render every model of the folder. */
  figureFolder: boolean;
  /** Compare mode: add the folder's other project files of this model. */
  addFolderObservers(): Promise<void>;
  saveProject(): void;
  openProject(): void;
  openFolder(): Promise<void>;
  /** The export dialog of the current mode's data files. */
  openExport(): void;
  /** The relation tool has its first scar and waits for the second. */
  relationPending(): boolean;
  /** The tool in use (null before the view is ready). */
  toolId(): string | null;
  /** Pairs of scars whose regions border on each other and have no relation recorded. */
  unjudgedPairs(): number;
  /** Turn the view to the next such border. */
  nextUnjudgedPair(): void;
  /** Volumetric configuration by the box or the bicone (null without arrows, before the mesh is measured, or for the bicone without its volumes). */
  configuration(): import('../compute/bicone').CoreConfiguration | null;
  /** Why the bicone shows nothing (null: it shows, or the box is used). */
  configStatus(): ConfigStatus | null;
  /** The configuration panel's content changed: keep it inside the view. */
  fitConfigPanel(): void;
  /** Which side of an edge's plane is A for a new symmetry reference on it (`curveId`: one of its curves): the side with more scars, when even toward the viewer. */
  symmetryUpHint(curveId: string): Vec3;
  /** Stand the bicone on this closed curve: the symmetry reference on it (found or made) and the model, in one step. */
  useEdgeCurve(curveId: string): void;
  /** The face (box) or cone (bicone) picked in the configuration panel or the view cube (null: none). */
  configFace(): ConfigPick | null;
  /** Pick a face or cone (null: none); `turn`: also turn the view to it. */
  selectConfigFace(face: ConfigPick | null, turn?: boolean): void;
  /** Carry an open curve round the model's edge until it closes. */
  completeLoop(id: string): void;
  /** A curve is being completed. */
  completingLoop(): boolean;
  /** The sketch of the configuration (its canvas goes into the panel). */
  configSketch(): import('../render/configSketch').ConfigSketch;
  /** A flake's measurements (null for a core, or before they are computed). */
  flakeMeasures(): import('../compute/flake').FlakeMeasures | null;
  /** The user's own values of a curve's or a region's field used so far: in this specimen and in the folder's project files already read. */
  customValues(field: import('../core/fields').FieldDef): string[];
  /** A flake's edge does not part its ventral and dorsal faces. */
  facesOpen(): boolean;
  /** A curve's edge angles (null: not measured, or not yet). */
  edgeAngleResult(curveId: string): import('../compute/edgeAngle').EdgeAngleResult | null;
  /** The waviness and roughness of the edge a curve is of (null: not measured, or not yet). */
  edgeSinuosity(curveId: string): import('../compute/sinuosity').EdgeSinuosity | null;
  /** The mesh's mean edge length in mm when it is too coarse for the surface average at a distance, in % of S (null: it is not). */
  coarseMesh(pct: number): number | null;
  /** The method the chart and the colours show. */
  readonly edgeMethod: import('../compute/edgeAngle').EdgeAngleMethod;
  flakeEmptyReasons(): Partial<Record<FlakeMeasure, FlakeEmptyReason>> | null;
  /** How far P lies from the platform region and how far it may (coordinate units; null: not looked at). */
  flakePopOff(): import('../compute/flake').FlakeResult['popOff'];
  /** The scars whose arrows start in a region's piece (the start walked toward the end when it lies on a boundary), in their order. */
  regionScarCandidates(id: string): string[];
  /** Above this mean edge length round P (mm) the flake's card warns that the mesh is sparse there. */
  meshWarnMm(): number;
  gmResult(): GmResult | null;
  /** How the template stands (null: there is none). */
  gmTemplateInfo(): { file: string; seed: number; isThis: boolean; changed: boolean; missing: boolean } | null;
  /** What the folder holds to choose from in the lists of the configuration. */
  gmCandidates(): { landmarks: string[]; curves: string[]; regions: string[] };
  /** The open specimen as the template, its points laid (again, by another seed, when it is). */
  layGmTemplate(): Promise<void>;
  /** The same with the lists filled anew by the specimen's own annotations (asked first when there are any). */
  useAsGmTemplate(): Promise<void>;
  /** A template is being laid. */
  gmLayingNow(): boolean;
  retouchAngleResult(curveId: string): RetouchAngleResult | null;
  /** The specimen's size S: the cube root of its volume (coordinate unit); null while it is not measured, and for a mesh that is not closed. */
  specimenSizeS(): number | null;
  /** The mesh is measured and not closed: it has no size. */
  meshOpen(): boolean;
  /** The curve measured whose angles the card of the edge angles shows and whose distances are drawn: the one selected, or the only one there is (null: neither). */
  edgeCurveShown(): string | null;
  /** The distance of a kind that is shown (%; null: there is none). */
  samplingPick(kind: SamplingKind): number | null;
  pickSampling(kind: SamplingKind, pct: number, page?: 'edge' | 'section'): void;
  /** The distance being typed and not added yet (%; null: none). */
  samplingTypedNow(kind: SamplingKind): number | null;
  typeSampling(kind: SamplingKind, pct: number | null): void;
  /** Add a distance and show it; one there already is only shown. */
  addSampling(kind: SamplingKind, pct: number): void;
  samplingInfo(kind: SamplingKind, pct: number): SamplingInfo;
  /** To the box where the edge's distances are typed, which a flake's EPA is taken at too. */
  openEdgeSampling(): void;
  /** A flake's EPA and bulb angle at its distances (null for a core, or before they are computed). */
  flakeAngles(): import('../compute/flake').FlakeAngles | null;
  /** The station of the selected curve (else of the last one, or the first) whose section the profile panel shows. */
  edgeStationNow(): { curveId: string; station: number; count: number; position: number } | null;
  setEdgeStation(curveId: string, k: number): void;
  /** The profile panel has something to show. */
  profileReady(): boolean;
  setEdgeMethod(method: import('../compute/edgeAngle').EdgeAngleMethod): void;
  /** The method whose EPA and bulb angle a flake's card shows. */
  readonly epaMethod: import('../compute/flake').EpaMethod;
  setEpaMethod(method: import('../compute/flake').EpaMethod): void;
  /** A flake's retouch indices (null for a core, or before they are computed). */
  retouchResult(): import('../compute/retouchIndex').RetouchIndexResult | null;
  /** The retouch mode's section or plan panel is to be shown: so set, and there are retouch regions or the panel was asked for. */
  retouchPanelShown(which: 'section' | 'plan'): boolean;
  /** The current station of the retouch mode (null: no curve has stations). */
  retouchStationNow(): { curveId: string; station: number; position: number } | null;
  moveRetouchStation(curveId: string, k: number): void;
  /** To the station nearest a position along the curve. */
  moveRetouchPosition(curveId: string, position: number): void;
  /** Another curve: its station with the largest missing area. */
  useRetouchCurve(curveId: string): void;
  /** A row of the table of retouch regions: the middle of its stretch, and the region selected. */
  focusRetouchSegment(i: number): void;
  /** What a length the original surface lines are fitted to (% of S) comes to. */
  fitLengthInfo(pct: number): DistanceInfo;
  /** That length as it is typed (null: none): the section shows the stretches it would take, nothing is measured with it. */
  typeFitPct(pct: number | null): void;
  /** A segment of the sixteen: shown on the plan, on its face; again to let go. */
  focusPlanSegment(segment: number): void;
  planMark(): number | null;
  /** The chart of the retouch layers: what it shows, on its own, apart from the measure mode's. */
  readonly retouchMethod: EdgeChartMethod;
  readonly retouchSeries: string;
  setRetouchMethod(method: EdgeChartMethod): void;
  setRetouchSeries(series: string): void;
  /** The working edges of the curves measured and the whole of each curve without any, with what is measured on them. */
  workingEdgeDetails(): import('../compute/workingEdge').WorkingEdgeDetail[];
  /** A curve's working edges along it, in order. */
  workingEdgesOn(curveId: string): Array<{ id: string; label: string; from: number; to: number; color: string }>;
  /** The label of the working edge a position along a curve lies in (empty: none). */
  workingEdgeAt(curveId: string, position: number): string;
  /** A retouched stretch of each curve measured that has no working edge: one each. */
  generateWorkingEdges(): void;
  /** The other stretch round a closed curve; says so when it cannot. */
  otherEdgeStretch(id: string): void;
  /** A row of the table of working edges: to its largest missing area, and drawn on the plan; again to let go. */
  focusWorkingEdge(id: string): void;
  /** The row picked (its id; null: none). */
  planEdge(): string | null;
  /** What heights can be shown over (the ventral reference plane, the fitted planes), the one in use, and the range's slider. */
  heightReferences(): Array<{ value: string; label: string }>;
  heightReference(): string | null;
  heightRange(): { value: number; min: number; max: number; step: number; unit: string };
  setHeightRange(value: number): void;
  /** Shading by mirror deviation: the references it can go by, the one in use, and the upper end of its colours (null: none to go by). */
  symmetryReferences(): Array<{ value: string; label: string }>;
  symmetryShadingRef(): string | null;
  symmetryLimit(): { value: number; min: number; max: number; step: number; unit: string } | null;
  setSymmetryLimit(value: number): void;
  /** An annotation hidden for the session (view state: not drawn, not picked, not in figures; never in the file, never undone). */
  isHidden(id: string): boolean;
  setHidden(id: string, hidden: boolean): void;
  /** Show these again (a list's "n hidden"). */
  showAll(ids: readonly string[]): void;
}
