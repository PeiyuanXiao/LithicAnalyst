import { test as base, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { pageVersion } from '../scripts/webApp';
import type { ProjectFile } from '../src/core/schema';
import type { ProjectState, SamplingKind } from '../src/core/types';
import type { MeshFile, Vec3 } from './fixtures/meshes';

/** The test hook the app exposes as window.lithicanalyst (see the end of src/ui/app.ts). */
export interface LithicApi {
  version: string;
  theme(): 'light' | 'dark';
  state(): ProjectState;
  selection(): string | null;
  project(p: Vec3): { x: number; y: number; visible: boolean } | undefined;
  pick(x: number, y: number): Vec3 | null;
  view(toward: Vec3, up: Vec3): void;
  setTool(id: string): void;
  exportCsvText(): string;
  /** The "Align vectors" mode (null: not in it). */
  align(): {
    file: string;
    factor: number;
    flip: boolean;
    pairs: number;
    residual: { median: number; p90: number; max: number };
    tol: number;
    aligned: boolean;
    fitted: boolean;
    placement: { scale: number; rotation: number[]; translation: Vec3 };
    ends: Array<{ end: number; point: Vec3; x: number; y: number; visible: boolean }>;
  } | null;
  alignDrawn(): { arrows: number; warned: number } | null;
  alignPlace(end: number, to: Vec3): void;
  alignFit(): Promise<void>;
  /** Imported scars to be checked, not edited since. */
  toCheck(): string[];
  /** A flake's frame and measurements (null for a core). */
  flake(): {
    axis: ProjectState['flake']['axis'];
    frameSource: string;
    measures: import('../src/compute/flake').FlakeMeasures | null;
    reasons: import('../src/compute/flake').FlakeResult['reasons'] | null;
    geometry: import('../src/compute/flake').FlakeGeometry | null;
    parameters: unknown;
    platformAuto: Vec3 | null;
    /** The bulb as last measured (its level, ends, outline, strips), and the ventral reference plane. */
    bulb: import('../src/compute/flake').BulbConstruction | null;
    plane: import('../src/compute/bulb').BulbPlane | null;
    /** IPA's band as fitted (as stored), or null. */
    ipaBand: import('../src/compute/ipa').IpaBand | null;
  } | null;
  sectionPanel(): { shown: boolean; at: number; width: number | null; thickness: number | null; ring: number };
  /** The open curves' ends: joined or not, how far the nearest curve they go to lies, which; the rings drawn. */
  curveEnds(): { states: Record<string, Array<{ joined: boolean; distance: number | null; to: string | null }>>; reach: number | null; drawn: Array<{ id: string; which: 0 | 1; joined: boolean }> };
  exportFlakesCsvText(): string;
  /** A flake's retouch indices as stored, and why what is empty is empty. */
  retouch(): (import('../src/compute/retouchIndex').RetouchIndices & { reasons: Partial<Record<import('../src/compute/retouchIndex').RetouchSummaryKey, import('../src/compute/retouchIndex').RetouchEmptyReason>>; stationReasons: Array<{ curveId: string; station: number; reason: string | null; giurReason: string | null }> }) | null;
  retouchSettings(change: { axis?: 'auto' | 'technological' | 'longest'; flip?: boolean }): void;
  /** The settings a folder shares besides the distances: the fitted length (% of S), and the level of the bulb's outline (mm). */
  setRetouchFitPct(pct: number): void;
  setBsaLevel(mm: number): void;
  retouchView(): {
    station: { curveId: string; station: number; position: number } | null;
    marker: Vec3 | null;
    lines: { station: number; edge: number; segments: number } | null;
    section: string | null;
    plan: string | null;
    chart: string | null;
    tool: string | null;
    face: string;
    mark: number | null;
    /** The fitted length being typed (% of S; null: none). */
    typed: number | null;
    segments: Array<{ segment: number; model: number[] }> | null;
  };
  edgeSinuosity(curveId: string): import('../src/compute/sinuosity').EdgeSinuosity | null;
  exportEdgeSinuosityCsvText(): string;
  edgeAngles(curveId: string): import('../src/compute/edgeAngle').EdgeAngleResult | null;
  edgeColors(): { key: string; min: string | null; max: string | null } | null;
  /** (a sweep that is on is measured for it) */
  exportEdgeAnglesCsvText(): Promise<string>;
  flakeAngles(): import('../src/compute/flake').FlakeAngles | null;
  exportFlakeAnglesCsvText(): string;
  sampling(): { size: number | null; set: import('../src/core/types').Sampling; shown: Record<SamplingKind, number | null>; typed: Record<SamplingKind, number | null> };
  addSampling(kind: SamplingKind, pct: number): void;
  removeSampling(kind: SamplingKind, pct: number): void;
  setSweep(kind: SamplingKind, change: Partial<import('../src/core/types').SamplingSweep>): void;
  pickSampling(kind: SamplingKind, pct: number): void;
  samplingInfo(kind: SamplingKind, pct: number): import('../src/ui/appApi').SamplingInfo;
  coverage(): Array<{ role: 'selected' | 'other' | 'typed' | 'sweep'; pct: number; lines: number; strips: number; dots: number }>;
  edgeStation(): { curveId: string; station: number; count: number; position: number } | null;
  setEdgeStation(curveId: string, k: number): void;
  endpointPreview(): Vec3 | null;
  arrowHandles(): [number, number] | null;
  gm(): import('../src/compute/gm').GmResult | null;
  exportGmText(kind: 'tps' | 'csv' | 'curves' | 'surfaces' | 'pairs'): string;
  gmTemplate(): import('../src/core/types').GmTemplate | null;
  gmTemplateInfo(): { file: string; seed: number; isThis: boolean; changed: boolean; missing: boolean } | null;
  layGmTemplate(): Promise<void>;
  /** The points on the view. */
  gmDrawn(): { shown: boolean; points: number; flagged: number } | null;
  retouchAngles(curveId: string): import('../src/compute/retouchAngle').RetouchAngleResult | null;
  exportRetouchAnglesCsvText(): string;
  workingEdges(): {
    rows: Array<import('../src/compute/workingEdge').WorkingEdgeRow & { reasons: Partial<Record<string, string>>; focus: number | null }>;
    drawn: { edges: number; lines: number; handles: number } | null;
    picked: string | null;
    pending: Vec3 | null;
  };
  exportWorkingEdgesCsvText(): string;
  exportFramesCsvText(): string;
  /** Length, width and thickness along the specimen frame; null without one. */
  frameSize(): import('../src/compute/profile').FrameSize | null;
  /** (computed for it: nothing keeps it) */
  exportProfileCsvText(): Promise<string>;
  /** What the 3D view draws now, by id, and the curve coloured by its edge angles. */
  drawn(): { arrows: string[]; curves: string[]; landmarks: string[]; regions: string[]; workingEdges: string[]; edgeColored: string | null };
  /** The ids hidden for the session. */
  hidden(): string[];
  setHidden(id: string, hidden: boolean): void;
  /** Whether every annotation is out of the view (Shift+H). */
  annotationsHidden(): boolean;
  /** How many triangles a region's piece has. */
  regionFaceCount(id: string): Promise<number>;
  annotationStatus(): import('../src/core/annotationStatus').AnnotationStatus;
  /** The pieces of surface without a region: as the card says, what each would be filled with, and which are painted now. */
  fill(): { info: ReturnType<import('../src/ui/appApi').AppApi['fillInfo']>; pieces: import('../src/compute/fillRegions').FillPiece[]; painted: import('../src/render/regionLayer').RegionPaint[] };
  /** How near a line drawn now has to be to a curve to go on it (null: it follows none). */
  followReach(): number | null;
  nextCurveType(): string | null;
  placePlatformEnd(point: Vec3): void;
  landmarkDiameter(id: string): number | null;
  /** Nothing is computed in the background or waits to be (see src/ui/app.ts). */
  idle(): boolean;
  tweening(): boolean;
  unsaved(): boolean;
  folderSavePending(): boolean;
  folderWriting(): boolean;
  /** How far a run over the whole folder is; null: none is under way. */
  batch(): { kind: 'measure' | 'figures'; done: number; total: number; failed: number } | null;
  busy(text: string | null): void;
  selectForTest(id: string | null): void;
  exportCurvesCsvText(): string;
  curveDraft(): Vec3[] | null;
  measureDraft(): Vec3[] | null;
  planes(): import('../src/compute/planes').PlaneResult[];
  /** How a fitted plane (by its id; one of a group: and its region's) or a symmetry reference's plane (by the reference's id, while its row is pointed at) is drawn now; null: not drawn. */
  planeStyle(id: string, regionId?: string): import('../src/render/planeLayer').PlaneStyleInfo | null;
  planeSectionCount(id: string): number | null;
  exportPlanesCsvText(): string;
  towardViewer(): Vec3 | null;
  cameraUp(): Vec3 | null;
  sectionFigure(id: string, format: 'png' | 'svg'): Promise<{ layout: import('../src/render/figure').FigureLayout; data: string } | null>;
  clipping(): number;
  /** The planes that cut the model open: [nx, ny, nz, constant], the kept side positive. */
  clipPlanes(): number[][];
  /** A section as it is drawn: while it is dragged, where it has come to. */
  sectionDrawn(id: string): (Pick<ProjectState['sections'][number], 'point' | 'normal' | 'across' | 'keep'> & { lines: Array<{ points: Vec3[]; closed: boolean }> }) | null;
  /** The selected section's handles that can be taken hold of in this view; the outline of one on the page. */
  sectionHandles(): Array<'move' | 'across' | 'square'>;
  sectionHandleOutline(handle: 'move' | 'across' | 'square'): Array<{ x: number; y: number }>;
  regions(): { results: import('../src/compute/regions').RegionResult[]; totals: import('../src/compute/regions').RegionTotals } | null;
  regionCount(): number | null;
  /** The symmetry references' values (those computed in full; `partial`: whatever parts are there), whether any is being computed, and whether in the worker. */
  symmetry(): { busy: boolean; values: import('../src/compute/symmetry').SymmetryValues[]; partial: import('../src/compute/symmetry').SymmetryValues[]; worker: boolean };
  /** Hold back what the symmetry references ask for (they show as being computed), or let it go. */
  symmetryHold(on: boolean): void;
  /** Shading by mirror deviation: the shading, the reference and the upper end of its colours, its legend's text, and whether it is coloured. */
  symmetryShading(): { shading: string; reference: string | null; limit: { value: number; min: number; max: number; step: number; unit: string } | null; legend: string | null; colored: boolean; line: Array<{ kind: string; part: string; role: string; opacity: number; label: boolean }> };
  /** A vertex's mirror deviation by a reference. */
  symmetryDeviation(id: string, vertex: number): number | null;
  exportSymmetryCsvText(): string;
  /** The drawing of how a measure was taken: which row, what is fixed, its parts and what is on the view. */
  measureHint(): {
    key: string | null;
    pinned: string | null;
    prims: Array<{ kind: 'line' | 'dots' | 'arc' | 'faces' | 'patch'; part: string; role: string; label: string | null; points: Vec3[] | null }>;
    drawn: { lines: number; dots: number; arcs: number; faces: number; patches?: number; labels: number } | null;
    /** How each part is drawn: its opacity as a share of the current one's, and whether it carries its value. */
    looks: Array<{ kind: string; part: string; role: string; opacity: number; label: boolean }> | null;
    labels: string[];
  };
  /** Shading by height: the shading, its reference plane and those offered, its range, and how many contour segments (thin, the BSA level's thick). */
  heightShading(): {
    shading: string;
    reference: string | null;
    references: Array<{ value: string; label: string }>;
    range: { value: number; min: number; max: number; step: number; unit: string };
    contours: { thin: number; thick: number; shown: boolean } | null;
  };
  exportRegionsCsvText(): string;
  exportCoreFacesCsvText(): string;
  coreFaces(): { faces: import('../src/compute/projectRegions').FaceContent[]; free: import('../src/compute/projectRegions').FreeFace[]; shown: number | null };
  figure(format: 'png' | 'svg'): Promise<{ layout: import('../src/render/figure').FigureLayout; data: string } | null>;
  axisGizmo(): { shown: boolean; letters: string[]; caption: string; frame: string; ends: Array<[number, number]> } | null;
  /** The figure's preview: how many made, and the faces and the time (ms) of the last. */
  figurePreview(): { url: string | null; made: number; faces: number; ms: number; timer: 'idle' | 'scheduled' | 'held' };
  autoMeasurements(): import('../src/core/derived').AutoMeasurements | null;
  /** When the flake's card warns of a sparse mesh round P (mm; null: as set). */
  setMeshWarnMm(mm: number | null): void;
  /** Planes take this much longer (ms) to be fitted to their regions, and as much again to have their lines on the model. */
  slowPlanes(ms: number): void;
  /** A model opened from now on takes this much longer (ms) to be measured. */
  slowMeasures(ms: number): void;
  exportMeasurementsCsvText(): string;
  exportManualMeasurementsCsvText(): string;
  exportRelationsCsvText(): string;
  exportSeriesCsvText(): string;
  relationChecks(): import('../src/compute/relations').RelationChecks;
  harris(): import('../src/compute/relations').HarrisLayout;
  harrisSvg(): string;
  highlighted(): string[];
  relationPending(): string | null;
  currentSequence(): string | null;
  borders(): { all: Array<[string, string, number]>; unjudged: Array<[string, string]> };
  harrisShown(): boolean;
  fadedArrows(): string[];
  borderLines(): number;
  viewTarget(): Vec3 | null;
  closeModel(): Promise<void>;
  /** The module the workspace is in; null on the start page. */
  module(): 'core' | 'flake' | 'generic' | null;
  openFolderHandle(handle: never): Promise<void>;
  specimenIds(): Record<string, string>;
  workspace(): { name: string; writable: boolean; meshes: string[]; index: number; started: boolean[]; toAlign: boolean[]; types: Array<'core' | 'flake' | 'generic' | null>; completion: Array<{ done: number; total: number } | null>; gm: Array<{ done: boolean; flagged: number; uncertain: string[] } | null>; template: string | null; framesToCheck: boolean[]; undownloaded: number } | null;
  landmarkTable(): import('../src/compute/landmarks').LandmarkTable;
  exportLandmarksText(kind: 'tps' | 'fcsv' | 'csv'): string;
  mode(): string;
  setMode(m: 'annotate' | 'measure' | 'retouch' | 'present' | 'compare'): void;
  agreement(): { rows: import('../src/compute/agreement').AgreementRow[]; summary: import('../src/compute/agreement').SummaryRow[] } | null;
  agreementBusy(): boolean;
  compareGate(): number;
  observers(): Array<{ id: string; label: string; fileName: string; included: boolean; color: string; current: boolean }>;
  projectJson(): ProjectFile;
  configuration(): import('../src/compute/configuration').ConfigurationResult | null;
  /** The bicone's result (with the bicone model). */
  bicone(): import('../src/compute/bicone').BiconeResult | null;
  light(): import('../src/render/lighting').LightSettings;
  configStatus(): import('../src/ui/appApi').ConfigStatus | null;
  configFace(): import('../src/ui/appApi').ConfigPick | null;
  selectConfigFace(face: import('../src/ui/appApi').ConfigPick | null, turn?: boolean): void;
  cubeFacePoint(face: import('../src/ui/appApi').ConfigPick): { x: number; y: number } | null;
  sketchFacePoint(face: import('../src/ui/appApi').ConfigPick): { x: number; y: number } | null;
  sketchArrowCount(): number;
  sketchRenders(): number;
  cubeDraws(): number;
  /** The bicone's outline width on the page, in the sketch's default view (null: no bicone). */
  sketchOutlineWidth(): number | null;
  sketchOutlineBox(): { left: number; right: number; top: number; bottom: number } | null;
  sketchArrowPoint(id: string): { x: number; y: number } | null;
  configPanelShown(): boolean;
  exportConfigurationCsvText(): string;
  exportFlakingSurfacesCsvText(): string;
  snap: {
    prepare(mode: 'ridge' | 'valley' | 'off'): Promise<boolean>;
    strengthAt(mode: 'ridge' | 'valley' | 'off', p: Vec3): number | null;
  };
}

declare global {
  interface Window {
    lithicanalyst: LithicApi;
  }
}

export const APP_URL = new URL('../dist/index.html', import.meta.url).href;
/** The version of the build being tested: package.json's, and what a build between releases adds to it. */
export const appVersion = (): string => pageVersion(readFileSync(new URL(APP_URL), 'utf8'));

/** Fails a test on any uncaught exception in the page. */
export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await use(errors);
      expect(errors, 'uncaught errors in the page').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Open the built app (`url`: a site it is on) and wait until it has started with a working WebGL view: it is on its start page. */
export async function openStart(page: Page, url = APP_URL): Promise<void> {
  // the save and open dialogs of the File System Access API stay away, so that saving downloads (unless the test has mockFilePickers)
  await page.addInitScript(() => {
    if ((window as unknown as { __pickers?: unknown }).__pickers) return;
    for (const name of ['showSaveFilePicker', 'showOpenFilePicker']) Object.defineProperty(window, name, { value: undefined, configurable: true });
  });
  await page.goto(url);
  await page.waitForFunction(() => !!window.lithicanalyst);
  await expect(page.locator('.vp-error')).toHaveCount(0);
  await expect(page.locator('canvas.viewport-canvas')).toBeVisible();
  await expect(page.locator('#start-page')).toBeVisible();
}

/** From the start page into a module: `type`, or the one last chosen (its card has the focus). */
export async function enterModule(page: Page, type?: 'core' | 'flake' | 'generic'): Promise<void> {
  await page.locator(type ? `#start-type-${type}` : '.start-card:focus').click();
  await expect(page.locator('#start-page')).toBeHidden();
}

/** Open the built app and go into a module: `type`, or the one last chosen. */
export async function openApp(page: Page, type?: 'core' | 'flake' | 'generic'): Promise<void> {
  await openStart(page);
  await enterModule(page, type);
}

/** Choose an item of the File menu in the top bar (#btn-open, #btn-open-project, #btn-open-folder). */
export async function fileMenu(page: Page, item: string): Promise<void> {
  await page.locator('#btn-file').click();
  await page.locator(item).click();
}

/** Open a model through the File menu (or another button) and wait until it is shown. */
export async function loadMesh(page: Page, file: MeshFile, button = '#btn-open'): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  if (button === '#btn-open') await fileMenu(page, button);
  else await page.locator(button).click();
  await (await chooser).setFiles(file);
  await waitForMesh(page, file.name);
}

export async function waitForMesh(page: Page, fileName: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => window.lithicanalyst.state().mesh?.fileName ?? null)).toBe(fileName);
  await expect(page.locator('.busy')).toBeHidden();
}

export async function nextFrames(page: Page, n = 2): Promise<void> {
  await page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        const step = (left: number) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
        step(count);
      }),
    n,
  );
}

/** Look straight down at the model (+y up on screen), so screen x/y follow model x/y. */
export async function viewFromTop(page: Page): Promise<void> {
  await page.evaluate(() => window.lithicanalyst.view([0, 0, 1], [0, 1, 0]));
  await nextFrames(page);
}

/** Client (page) position of a point given in original coordinates. */
export async function toScreen(page: Page, p: Vec3): Promise<{ x: number; y: number }> {
  const s = await page.evaluate((q) => window.lithicanalyst.project(q), p);
  if (!s || !s.visible) throw new Error(`point ${p.join(', ')} is not in view`);
  return { x: s.x, y: s.y };
}

/** Everything computed, and the folder's copy written since (without a folder there is none to write). */
export const settled = (page: Page) =>
  expect.poll(() => page.evaluate(() => window.lithicanalyst.idle() && !window.lithicanalyst.folderSavePending() && !window.lithicanalyst.folderWriting()), { timeout: 60_000 }).toBe(true);

export const state = (page: Page): Promise<ProjectState> => page.evaluate(() => window.lithicanalyst.state());

export const counts = (page: Page): Promise<{ arrows: number; curves: number }> =>
  page.evaluate(() => {
    const s = window.lithicanalyst.state();
    return { arrows: s.scars.length, curves: s.curves.length };
  });

export const draftLength = (page: Page): Promise<number> => page.evaluate(() => window.lithicanalyst.curveDraft()?.length ?? 0);

/** Press at `a`, drag to `b`, release (arrow tool active). */
export async function dragArrow(page: Page, a: Vec3, b: Vec3): Promise<void> {
  const before = (await counts(page)).arrows;
  const s = await toScreen(page, a);
  const e = await toScreen(page, b);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(e.x, e.y, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async () => (await counts(page)).arrows).toBe(before + 1);
}

/** Press at one place of the screen, drag to another, let go. */
export async function pressAndDrag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await nextFrames(page);
}

/** Click at `a`, then click at `b` (arrow tool active). */
export async function clickArrow(page: Page, a: Vec3, b: Vec3): Promise<void> {
  const before = (await counts(page)).arrows;
  const s = await toScreen(page, a);
  const e = await toScreen(page, b);
  await page.mouse.click(s.x, s.y);
  await page.mouse.move((s.x + e.x) / 2, (s.y + e.y) / 2, { steps: 4 });
  await page.mouse.click(e.x, e.y);
  await expect.poll(async () => (await counts(page)).arrows).toBe(before + 1);
}

/**
 * One click of the curve tool at a screen position; waits until the point is
 * placed (clicks are ignored while the previous one is still being traced).
 */
export async function curveClick(page: Page, at: { x: number; y: number }, opts: { shift?: boolean } = {}): Promise<void> {
  const before = await draftLength(page);
  await page.mouse.move(at.x, at.y, { steps: 3 });
  if (opts.shift) await page.keyboard.down('Shift');
  await page.mouse.click(at.x, at.y);
  if (opts.shift) await page.keyboard.up('Shift');
  await expect.poll(() => draftLength(page)).toBe(before + 1);
}

/** Close the curve being drawn: its first point is on the model's outline, so a click a few pixels from it toward `inside` (within closing reach). */
export async function closeDraftToward(page: Page, inside: Vec3): Promise<void> {
  const first = await toScreen(page, (await page.evaluate(() => window.lithicanalyst.curveDraft()))![0]);
  const c = await toScreen(page, inside);
  const k = 5 / Math.hypot(c.x - first.x, c.y - first.y);
  const at = { x: first.x + k * (c.x - first.x), y: first.y + k * (c.y - first.y) };
  await page.mouse.move(at.x, at.y, { steps: 3 });
  await page.mouse.click(at.x, at.y);
}

/** Run `trigger` and return the file it downloads. */
export async function download(page: Page, trigger: () => Promise<void>): Promise<{ name: string; text: string }> {
  const [dl] = await Promise.all([page.waitForEvent('download'), trigger()]);
  return { name: dl.suggestedFilename(), text: await readFile(await dl.path(), 'utf8') };
}

/** Minimal CSV reader for the app's exports (quoted cells allowed, no line breaks inside cells). */
export function parseCsv(text: string): Array<Record<string, string>> {
  const lines = text.replace(/^﻿/, '').trimEnd().split('\n');
  const split = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') {
        out.push(cur);
        cur = '';
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const header = split(lines[0]);
  return lines.slice(1).map((line) => {
    const cells = split(line);
    return Object.fromEntries(header.map((h, i) => [h, cells[i] ?? '']));
  });
}

export const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** Two directions or places that are the same, but for rounding. */
export const closeAt = (a: Vec3, b: Vec3): boolean => dist(a, b) < 1e-6;

/** Points of the measurement being taken. */
export const measureDraftLength = (page: Page): Promise<number> => page.evaluate(() => window.lithicanalyst.measureDraft()?.length ?? 0);

/** Distances added to one of the two samplings (the edge's, which is EPA's too, and the bulb angle's), in % of the specimen's size: without one its angles are not measured. The last is the one shown. */
export async function addDistances(page: Page, kind: SamplingKind, pcts: readonly number[]): Promise<void> {
  for (const p of pcts) await page.evaluate(([k, v]) => window.lithicanalyst.addSampling(k, v), [kind, p] as [SamplingKind, number]);
}

/** Open a sidebar section (sections fold when another tool is chosen). */
/** Unfold what a card keeps folded away (its `<details>` by id). */
export async function unfold(page: Page, id: string): Promise<void> {
  if (!(await page.locator(`#${id}`).evaluate((d) => (d as HTMLDetailsElement).open))) await page.locator(`#${id} > summary`).click();
}

export async function openSection(page: Page, id: string): Promise<void> {
  await page.locator(`#sec-${id}`).evaluate((d) => ((d as HTMLDetailsElement).open = true));
}

/** Open the specimen panel of the top bar (the specimen button). */
export async function specimenPanel(page: Page): Promise<void> {
  if (!(await page.locator('#specimen-panel').isVisible())) await page.locator('#specimen-more').click();
}

/** Set the annotator in the specimen panel of the top bar. */
export async function setAnnotator(page: Page, name: string): Promise<void> {
  await specimenPanel(page);
  await page.locator('#specimen-annotator').fill(name);
  // Enter takes it and leaves the box (Esc there would put the old name back); Esc closes the panel
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
}

/** Set the coordinate unit in the specimen panel ('' = not stated). */
export async function setUnit(page: Page, unit: string): Promise<void> {
  await specimenPanel(page);
  await page.locator('#specimen-unit').selectOption(unit);
  await page.keyboard.press('Escape');
  await expect(page.locator('#specimen-panel')).toBeHidden();
}

/** Open the display settings panel over the view. */
export async function displayPanel(page: Page): Promise<void> {
  if (!(await page.locator('#display-panel').isVisible())) await page.locator('#btn-display').click();
}

/** Open the export dialog and tick these of its items alone (`keys`: the dialog's file keys, e.g. "curves"). */
async function tickForExport(page: Page, keys: readonly string[]): Promise<void> {
  await page.locator('#btn-export').click();
  const boxes = page.locator('.export-list input[data-key]');
  for (let i = 0; i < (await boxes.count()); i++) {
    const box = boxes.nth(i);
    if (await box.isDisabled()) continue;
    if (keys.includes((await box.getAttribute('data-key'))!)) await box.check();
    else await box.uncheck();
  }
}

/** Export one file through the export dialog. */
export async function exportFile(page: Page, key: string): Promise<{ name: string; text: string }> {
  await tickForExport(page, [key]);
  return download(page, () => page.locator('.modal [data-choice="export"]').click());
}

/** Export what comes as several files, in one ZIP: their texts by their paths in it. */
export async function exportZip(page: Page, ...keys: string[]): Promise<Record<string, string>> {
  await tickForExport(page, keys);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('.modal [data-choice="export"]').click()]);
  expect(dl.suggestedFilename()).toMatch(/_export\.zip$/);
  return unzip(await readFile(await dl.path()));
}

/** Add a plane in the measure mode by the menu: `what`, the end of the item's id (`plane-add-…`), or a type of regions, one plane for each of them. */
export async function addPlane(page: Page, what: 'core-edge' | 'all-vertices' | 'curves' | 'region' | 'scar-directions' | 'scar-starts' | { each: string }): Promise<void> {
  await page.locator('#plane-add').click();
  await page.locator(typeof what === 'string' ? `#plane-add-${what}` : `#plane-add-menu [data-region-type="${what.each}"]`).click();
}

/** What the menu of a new plane offers, in words; it is closed again. */
export async function planeChoicesShown(page: Page): Promise<string[]> {
  await page.locator('#plane-add').click();
  const items = await page.locator('#plane-add-menu .menu-item').allTextContents();
  await page.locator('#plane-add').click();
  await expect(page.locator('#plane-add-menu')).toBeHidden();
  return items;
}

/** Whether the export dialog offers a file (it has data); the dialog is closed again. */
export async function exportAvailable(page: Page, key: string): Promise<boolean> {
  await page.locator('#btn-export').click();
  const enabled = await page.locator(`.export-list input[data-key="${key}"]`).isEnabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  return enabled;
}

/** A folder on a disk that several windows or computers have open at once: the test keeps its files, and each page is given it (`mockFolder`). */
export class SharedFolder {
  readonly files: Map<string, Buffer>;
  constructor(files: Record<string, Buffer>) {
    this.files = new Map(Object.entries(files));
  }
  text(path: string): string | null {
    return this.files.get(path)?.toString('utf8') ?? null;
  }
}

/** What the mocked folder's handles go by, in the page. */
interface MockFolderWindow {
  __folder: Map<string, Uint8Array>;
  __folderRoot: unknown;
  __folderWrites: Record<string, number>;
  /** Files and subfolders that cannot be read, a folder that cannot be written to, and files whose reading waits (with those waiting). */
  __folderTrouble: { unreadable: string[]; unwritable: boolean; held: Map<string, Array<() => void>> };
  __sharedFolder?: (op: 'list' | 'read' | 'write' | 'remove', path?: string, data?: string) => Promise<string[] | string | null>;
}

/**
 * A writable folder in memory behind the File System Access API's handles (files by path,
 * subfolders made as they are written), set up before the page loads. Open it with openMockFolder.
 */
export async function mockFolder(page: Page, name: string, files: Record<string, Buffer> | SharedFolder): Promise<void> {
  const shared = files instanceof SharedFolder ? files : null;
  if (shared)
    await page.exposeFunction('__sharedFolder', (op: string, path = '', data = '') => {
      if (op === 'list') return [...shared.files.keys()];
      if (op === 'read') return shared.files.get(path)?.toString('base64') ?? null;
      if (op === 'write') shared.files.set(path, Buffer.from(data, 'base64'));
      else shared.files.delete(path);
      return null;
    });
  const initial = shared ? null : Object.fromEntries(Object.entries(files as Record<string, Buffer>).map(([p, b]) => [p, b.toString('base64')]));
  await page.addInitScript(
    ([folderName, init]: [string, Record<string, string> | null]) => {
      const bytes = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0));
      const files = new Map<string, Uint8Array>(Object.entries(init ?? {}).map(([p, b]) => [p, bytes(b)]));
      const w = window as unknown as MockFolderWindow;
      w.__folder = files;
      w.__folderWrites = {};
      const trouble = (w.__folderTrouble = { unreadable: [], unwritable: false, held: new Map() } as MockFolderWindow['__folderTrouble']);
      const disk = init
        ? {
            list: async () => [...files.keys()],
            read: async (p: string) => files.get(p) ?? null,
            write: async (p: string, d: Uint8Array) => void files.set(p, d),
            remove: async (p: string) => void files.delete(p),
          }
        : {
            list: async () => (await w.__sharedFolder!('list')) as string[],
            read: async (p: string) => {
              const b = (await w.__sharedFolder!('read', p)) as string | null;
              return b === null ? null : bytes(b);
            },
            write: async (p: string, d: Uint8Array) => void (await w.__sharedFolder!('write', p, btoa(d.reduce((s, c) => s + String.fromCharCode(c), '')))),
            remove: async (p: string) => void (await w.__sharedFolder!('remove', p)),
          };
      const missing = () => new DOMException('A requested file or directory could not be found.', 'NotFoundError');
      const mayWrite = () => {
        if (trouble.unwritable) throw new DOMException('The folder cannot be written to.', 'NoModificationAllowedError');
      };
      const fileHandle = (path: string) => ({
        kind: 'file' as const,
        name: path.split('/').pop()!,
        getFile: async () => {
          const held = trouble.held.get(path);
          if (held) await new Promise<void>((go) => held.push(go));
          if (trouble.unreadable.includes(path)) throw new DOMException('The file could not be read.', 'NotReadableError');
          const data = await disk.read(path);
          if (!data) throw missing();
          return new File([data as BlobPart], path.split('/').pop()!);
        },
        createWritable: async () => {
          mayWrite();
          const parts: Uint8Array[] = [];
          return {
            write: async (d: string | Uint8Array) => void parts.push(typeof d === 'string' ? new TextEncoder().encode(d) : d),
            close: async () => {
              mayWrite();
              const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
              let o = 0;
              for (const p of parts) out.set(p, (o += p.length) - p.length);
              await disk.write(path, out);
              w.__folderWrites[path] = (w.__folderWrites[path] ?? 0) + 1;
            },
          };
        },
      });
      const dir = (dirName: string, prefix: string): unknown => ({
        kind: 'directory',
        name: dirName,
        values: async function* () {
          if (trouble.unreadable.includes(prefix.slice(0, -1))) throw new DOMException('The folder could not be read.', 'NotAllowedError');
          const dirs = new Set<string>();
          for (const p of await disk.list()) {
            if (!p.startsWith(prefix)) continue;
            const rest = p.slice(prefix.length).split('/');
            if (rest.length > 1) dirs.add(rest[0]);
            else yield fileHandle(p);
          }
          for (const d of dirs) yield dir(d, `${prefix}${d}/`);
        },
        getFileHandle: async (n: string, opts?: { create?: boolean }) => {
          const path = `${prefix}${n}`;
          if (!(await disk.list()).includes(path)) {
            if (!opts?.create) throw missing();
            mayWrite();
            await disk.write(path, new Uint8Array());
          }
          return fileHandle(path);
        },
        getDirectoryHandle: async (n: string, opts?: { create?: boolean }) => {
          if (!opts?.create && !(await disk.list()).some((p) => p.startsWith(`${prefix}${n}/`))) throw missing();
          return dir(n, `${prefix}${n}/`);
        },
        removeEntry: async (n: string) => {
          mayWrite();
          await disk.remove(`${prefix}${n}`);
        },
      });
      w.__folderRoot = dir(folderName, '');
    },
    [name, initial] as [string, Record<string, string> | null],
  );
}

/** What goes wrong with the mocked folder from now on: files and subfolders that cannot be read, and whether it cannot be written to. */
export const folderTrouble = (page: Page, trouble: { unreadable?: string[]; unwritable?: boolean }): Promise<void> =>
  page.evaluate((o) => void Object.assign((window as unknown as MockFolderWindow).__folderTrouble, o), trouble);

/** Reading this file of the mocked folder takes until `letRead`. */
export const holdRead = (page: Page, path: string): Promise<void> => page.evaluate((p) => void (window as unknown as MockFolderWindow).__folderTrouble.held.set(p, []), path);
export const letRead = (page: Page, path: string): Promise<void> => page.evaluate(letGo, path);
/** The same, in the page. */
export const letGo = (path: string): void => {
  const { held } = (window as unknown as MockFolderWindow).__folderTrouble;
  const waiting = held.get(path) ?? [];
  held.delete(path);
  for (const go of waiting) go();
};
/** How many readings of the file wait for that. */
export const readsHeld = (page: Page, path: string): Promise<number> => page.evaluate((p) => (window as unknown as MockFolderWindow).__folderTrouble.held.get(p)?.length ?? 0, path);

/** Another program puts a file into the mocked folder, or (null) takes it away. */
export const putInFolder = (page: Page, path: string, data: Buffer | string | null): Promise<void> =>
  page.evaluate(
    ([p, b]) => {
      const { __folder } = window as unknown as MockFolderWindow;
      if (b === null) __folder.delete(p);
      else __folder.set(p, Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
    },
    [path, data === null ? null : Buffer.from(data as string).toString('base64')] as [string, string | null],
  );

/** What the dialogs of mockFilePickers saw: dialogs shown, permissions asked, files written, and the files by name. */
export interface PickerLog {
  save: number;
  open: number;
  permission: number;
  writes: number;
  files: Record<string, string>;
}

/**
 * The File System Access API's save and open dialogs, in memory, set up before the page loads (call it
 * before openApp). Files by name. The save dialog gives a handle that may be written, named `saveName` or the
 * suggested name; the open dialog gives `openName`'s, which needs a permission first. `cancel`: both
 * are closed without choosing. Set these with setPickers; read with pickerLog.
 */
export async function mockFilePickers(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const files = new Map<string, string>();
    const log = { save: 0, open: 0, permission: 0, writes: 0, saveName: null as string | null, openName: '', cancel: false, files, held: null as Array<() => void> | null };
    (window as unknown as { __pickers: typeof log }).__pickers = log;
    const handle = (name: string, writable: boolean) => ({
      kind: 'file' as const,
      name,
      getFile: async () => new File([files.get(name) ?? ''], name, { type: 'application/json' }),
      createWritable: async () => {
        if (!writable) throw new DOMException('Not allowed to write the file.', 'NotAllowedError');
        let text = '';
        return {
          write: async (d: string) => void (text += d),
          close: async () => {
            if (log.held) await new Promise<void>((go) => log.held!.push(go));
            files.set(name, text);
            log.writes++;
          },
        };
      },
      queryPermission: async () => (writable ? 'granted' : 'prompt'),
      requestPermission: async () => {
        log.permission++;
        writable = true;
        return 'granted';
      },
    });
    const aborted = () => new DOMException('The user aborted a request.', 'AbortError');
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (o: { suggestedName: string }) => {
        log.save++;
        if (log.cancel) throw aborted();
        return handle(log.saveName ?? o.suggestedName, true);
      },
    });
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => {
        log.open++;
        if (log.cancel) throw aborted();
        return [handle(log.openName, false)];
      },
    });
  });
}

/** Change what the dialogs of mockFilePickers do next; `files`: put files in; `slow`: files written from now on are not done before the first `slow: false`, those written later first. */
export const setPickers = (page: Page, o: { saveName?: string | null; openName?: string; cancel?: boolean; files?: Record<string, string>; slow?: boolean }): Promise<void> =>
  page.evaluate((opts) => {
    const log = (window as unknown as { __pickers: { saveName: string | null; openName: string; cancel: boolean; files: Map<string, string>; held: Array<() => void> | null } }).__pickers;
    if (opts.slow !== undefined) {
      for (const go of (log.held ?? []).reverse()) go();
      log.held = opts.slow ? [] : null;
    }
    if (opts.saveName !== undefined) log.saveName = opts.saveName;
    if (opts.openName !== undefined) log.openName = opts.openName;
    if (opts.cancel !== undefined) log.cancel = opts.cancel;
    for (const [n, text] of Object.entries(opts.files ?? {})) log.files.set(n, text);
  }, o);

export const pickerLog = (page: Page): Promise<PickerLog> =>
  page.evaluate(() => {
    const l = (window as unknown as { __pickers: PickerLog & { files: Map<string, string> } }).__pickers;
    return { save: l.save, open: l.open, permission: l.permission, writes: l.writes, files: Object.fromEntries(l.files) };
  });

/** Open the folder set up by mockFolder (the app gets its handle through window.lithicanalyst). */
export async function openMockFolder(page: Page): Promise<void> {
  await page.evaluate(() => window.lithicanalyst.openFolderHandle((window as unknown as { __folderRoot: never }).__folderRoot));
}

/** The same without waiting until its first model is open: a question may stand in between. */
export const beginMockFolder = (page: Page): Promise<void> =>
  page.evaluate(() => void window.lithicanalyst.openFolderHandle((window as unknown as { __folderRoot: never }).__folderRoot));

/** How often the app has written a file of the mock folder. */
export const folderWrites = (page: Page, path: string): Promise<number> => page.evaluate((p) => (window as unknown as { __folderWrites: Record<string, number> }).__folderWrites[p] ?? 0, path);

/** Files dropped on the page, all at once. */
export const dropFiles = (page: Page, ...files: Array<{ name: string; buffer: Buffer }>): Promise<void> =>
  page.evaluate(
    (list) => {
      const dataTransfer = new DataTransfer();
      for (const f of list) dataTransfer.items.add(new File([Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0))], f.name));
      window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true }));
    },
    files.map((f) => ({ name: f.name, data: f.buffer.toString('base64') })),
  );

/** The paths of the mock folder, sorted, and one file's text (null when missing). */
export const folderPaths = (page: Page): Promise<string[]> => page.evaluate(() => [...(window as unknown as { __folder: Map<string, Uint8Array> }).__folder.keys()].sort());
export const folderText = (page: Page, path: string): Promise<string | null> =>
  page.evaluate((p) => {
    const f = (window as unknown as { __folder: Map<string, Uint8Array> }).__folder.get(p);
    return f ? new TextDecoder().decode(f) : null;
  }, path);

/** The last file of this name among the exports in the mock folder; null: none yet. */
export const exported = async (page: Page, name: string): Promise<string | null> => (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith(`/${name}`)).at(-1) ?? null;

/** Export these items of the open specimen into the mock folder: the texts it wrote, by their paths in the export. */
export async function exportHere(page: Page, ...keys: string[]): Promise<Record<string, string>> {
  const before = await exported(page, 'manifest.json');
  await tickForExport(page, keys);
  await page.locator('.modal [data-choice="export"]').click();
  // (the manifest is written last)
  await expect.poll(async () => (await exported(page, 'manifest.json')) !== before).toBe(true);
  const dir = (await exported(page, 'manifest.json'))!.replace(/manifest\.json$/, '');
  const paths = (await folderPaths(page)).filter((p) => p.startsWith(dir));
  return Object.fromEntries(await Promise.all(paths.map(async (p) => [p.slice(dir.length), (await folderText(page, p))!])));
}

/** Export the whole mock folder; what reads one of its files, by name. */
export async function exportFolder(page: Page): Promise<(name: string) => Promise<string>> {
  const manifests = async () => (await folderPaths(page)).filter((p) => p.startsWith('LithicAnalyst/exports/') && p.endsWith('/manifest.json'));
  const before = await manifests();
  await page.locator('#btn-export').click();
  await page.locator('#export-scope-folder').click();
  await page.locator('.modal [data-choice="export"]').click();
  await expect.poll(async () => (await manifests()).length, { timeout: 60_000 }).toBe(before.length + 1);
  const dir = (await manifests()).find((p) => !before.includes(p))!.replace(/manifest\.json$/, '');
  return async (name) => (await folderText(page, dir + name))!;
}

/** Names and texts of the files in a stored (uncompressed) ZIP, as the app writes them. */
export function unzip(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let o = 0;
  while (o + 30 <= buf.length && buf.readUInt32LE(o) === 0x04034b50) {
    const size = buf.readUInt32LE(o + 18), nameLen = buf.readUInt16LE(o + 26), extra = buf.readUInt16LE(o + 28);
    const name = buf.toString('utf8', o + 30, o + 30 + nameLen);
    const start = o + 30 + nameLen + extra;
    out[name] = buf.toString('utf8', start, start + size);
    o = start + size;
  }
  return out;
}
