import { mmPerUnit } from '../core/format';
import * as THREE from 'three';
import { simplifyLoop, traceOutlines } from '../compute/contour';
import { frameAxes } from '../core/frame';
import type { Vec3 } from '../core/types';
import { pngWithDpi } from '../io/png';
import type { LightRig, LightSettings } from './lighting';

/**
 * Figures for publication: standard orthographic views of the specimen in its
 * frame, laid out by the European convention (ISO first-angle projection),
 * at a stated physical scale. The model's shading is rendered off screen; the
 * overlays (arrows, curves, plane sections, landmarks), the outline and the scale bar are
 * drawn as vectors, leaving out what the model hides.
 */

export type FigureView = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';
export const FIGURE_VIEWS: FigureView[] = ['front', 'back', 'left', 'right', 'top', 'bottom'];

/** Under the drawing of an exported file (what is on screen is not affected). */
export type FigureBackground = 'white' | 'transparent';
export const FIGURE_BACKGROUNDS: FigureBackground[] = ['white', 'transparent'];

export interface FigureSettings {
  views: FigureView[];
  /** Height of the raking light above the page (degrees); it comes from the upper left. */
  lightElevation: number;
  /** `sections`: where the sections in the figure cut the model, marked on the views, with their labels at the ends. `legend`: what the colours drawn stand for. */
  overlays: { arrows: boolean; curves: boolean; planes: boolean; regions: boolean; landmarks: boolean; scaleBar: boolean; sections: boolean; legend: boolean };
  /** Paper size / real size. */
  scale: number;
  dpi: number;
  background: FigureBackground;
}

/** A landmark's diameter on the paper, its outline included. */
export const FIGURE_LANDMARK_MM = 1.2;

export const DEFAULT_FIGURE: FigureSettings = {
  views: ['front', 'left'],
  lightElevation: 35,
  overlays: { arrows: true, curves: true, planes: false, regions: true, landmarks: true, scaleBar: true, sections: true, legend: false },
  scale: 1,
  dpi: 600,
  background: 'white',
};

/** The colour under an exported drawing, or none. */
export const figureBackgroundColor = (b: FigureBackground): string | null => (b === 'white' ? '#ffffff' : null);

/** A section's position is marked on the views whose line of sight lies within this angle of its plane. */
export const SECTION_TRACE_MAX_DEG = 30;
/** Section labels on the paper (mm): their size, and how far out of a marked position's ends they stand. */
export const SECTION_LABEL_MM = 2.6;
export const SECTION_LABEL_GAP_MM = 1.5;
/** A marked position's dashes on the paper (mm): drawn, left out. */
export const SECTION_DASH_MM: readonly [number, number] = [1.5, 0.8];
const LABEL_FONT = 'Helvetica, Arial, sans-serif';

/**
 * A section drawing: closed loops in the section plane (x along the drawn line, y up), in model units; `trace`:
 * where the section cuts the model (original coordinates) and its plane's normal, to mark it on the views.
 */
export interface SectionDrawing {
  label: string;
  loops: Array<Array<[number, number]>>;
  fill: 'solid' | 'hatch';
  trace: { normal: Vec3; lines: Array<{ points: Vec3[]; closed: boolean }> } | null;
}

/** The legend's text and samples on the paper (mm): the text, a block of colour, a line or an arrow, the gaps, the rows. */
export const LEGEND_MM = { text: 2.6, block: 3, line: 6, gap: 1.2, between: 3, afterBar: 4, row: 4.5 } as const;

/** What an object drawn on a figure stands for in its legend: its category (`key`), words, colours, and place among its kind's (`rank`). */
export interface LegendEntry {
  key: string;
  label: string;
  /** One, or several drawn under one category (a region type whose regions differ in colour). */
  colors: string[];
  rank: number;
}

export type LegendKind = 'arrow' | 'region' | 'curve' | 'plane' | 'landmark';
export const LEGEND_KINDS: readonly LegendKind[] = ['arrow', 'region', 'curve', 'plane', 'landmark'];

/** An item of the legend: a landmark's key is `fixed` or `semi`. */
export interface LegendItem extends LegendEntry {
  kind: LegendKind;
}

/** The objects a figure draws (each with what it stands for, when its colour means something) and the regions painted. */
export interface LegendSource {
  arrows: ReadonlyArray<{ legend?: LegendEntry }>;
  curves: ReadonlyArray<{ legend?: LegendEntry }>;
  planes: ReadonlyArray<{ legend?: LegendEntry }>;
  landmarks: ReadonlyArray<{ legend?: LegendEntry }>;
  regions: readonly LegendEntry[];
}

/**
 * What goes into the legend: with it switched on, the categories of the objects given (those the figure draws) whose overlay is on, each
 * once with all its colours; arrows, regions, curves, planes, landmarks, each kind by rank. Objects without an entry (arrows of one colour or
 * coloured by direction) are not listed.
 */
export function legendItems(overlays: FigureSettings['overlays'], drawn: LegendSource): LegendItem[] {
  if (!overlays.legend) return [];
  const on: Record<LegendKind, boolean> = { arrow: overlays.arrows, region: overlays.regions, curve: overlays.curves, plane: overlays.planes, landmark: overlays.landmarks };
  const from: Record<LegendKind, ReadonlyArray<LegendEntry | undefined>> = {
    arrow: drawn.arrows.map((x) => x.legend),
    region: drawn.regions,
    curve: drawn.curves.map((x) => x.legend),
    plane: drawn.planes.map((x) => x.legend),
    landmark: drawn.landmarks.map((x) => x.legend),
  };
  const out: LegendItem[] = [];
  for (const kind of LEGEND_KINDS) {
    if (!on[kind]) continue;
    const byKey = new Map<string, LegendItem>();
    for (const e of from[kind]) {
      if (!e) continue;
      const item = byKey.get(e.key);
      if (!item) byKey.set(e.key, { kind, key: e.key, label: e.label, colors: [...new Set(e.colors)], rank: e.rank });
      else for (const c of e.colors) if (!item.colors.includes(c)) item.colors.push(c);
    }
    out.push(...[...byKey.values()].sort((a, b) => a.rank - b.rank));
  }
  return out;
}

export interface FigureOverlays {
  arrows: Array<{ start: Vec3; end: Vec3; startNormal: Vec3; endNormal: Vec3; color: string; legend?: LegendEntry }>;
  curves: Array<{ points: Vec3[]; closed: boolean; color: string; legend?: LegendEntry }>;
  planes: Array<{ lines: Array<{ points: Vec3[]; closed: boolean }>; color: string; legend?: LegendEntry }>;
  /** Fixed landmarks (`fixed`) and semilandmarks, drawn as dots where they are seen. */
  landmarks: Array<{ point: Vec3; color: string; fixed: boolean; legend?: LegendEntry }>;
  /** Section drawings placed to the right of the views. */
  sections: SectionDrawing[];
  /** The regions painted on the model, as the legend lists them (none: no legend items for regions). */
  regions?: LegendEntry[];
}

export interface FigureContext {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  /** Hidden while rendering (annotations are drawn as vectors instead). */
  overlay: THREE.Object3D;
  /** Region colours on the surface: rendered with the shading when the figure asks for them. */
  regions?: THREE.Object3D;
  mesh: THREE.Mesh;
  lights: LightRig;
  /** Mesh vertices relative to `offset` (original = local + offset). */
  positions: ArrayLike<number>;
  offset: Vec3;
  diagonal: number;
}

export class FigureError extends Error {
  constructor(readonly code: 'tooLarge' | 'noViews', message: string) {
    super(message);
  }
}

export { mmPerUnit };

type Axis = 'x' | 'y' | 'z';
interface ViewDef {
  /** Direction toward the camera, right and up on the page, as signed specimen axes. */
  toward: [Axis, number];
  right: [Axis, number];
  up: [Axis, number];
  /** Cell in the first-angle layout (front at column 1, row 1). */
  col: number;
  row: number;
}

/** First-angle projection: the view from the left goes to the right of the front view, the view from above below it, the back at the far right. */
const VIEWS: Record<FigureView, ViewDef> = {
  front: { toward: ['z', 1], right: ['x', 1], up: ['y', 1], col: 1, row: 1 },
  left: { toward: ['x', -1], right: ['z', 1], up: ['y', 1], col: 2, row: 1 },
  right: { toward: ['x', 1], right: ['z', -1], up: ['y', 1], col: 0, row: 1 },
  back: { toward: ['z', -1], right: ['x', -1], up: ['y', 1], col: 3, row: 1 },
  top: { toward: ['y', 1], right: ['x', 1], up: ['z', -1], col: 1, row: 2 },
  bottom: { toward: ['y', -1], right: ['x', 1], up: ['z', 1], col: 1, row: 0 },
};

/** A standard view's direction toward the camera and its up direction, from the specimen axes (as the view cube turns to a face). */
export function viewAxes(view: FigureView, axes: Record<Axis, Vec3>): { toward: Vec3; up: Vec3 } {
  const d = VIEWS[view];
  const along = ([a, s]: [Axis, number]): Vec3 => axes[a].map((x) => x * s) as Vec3;
  return { toward: along(d.toward), up: along(d.up) };
}

export interface FigureLayoutView {
  view: FigureView;
  /** Position and size on the figure, pixels. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A section drawing's place (pixels); its label above it, left-aligned, on the line `labelY` (none when the label is empty). */
export interface FigureLayoutSection {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  labelY: number;
}

/** A legend item's place (pixels): its sample from `x`, its text from `textX`, both on the line `y` (the middle of the row). */
export interface FigureLayoutLegend extends LegendItem {
  x: number;
  y: number;
  textX: number;
}

export interface FigureLayout {
  width: number;
  height: number;
  pxPerUnit: number;
  /** Null when the unit is not stated (no physical size). */
  mmPerPx: number | null;
  views: FigureLayoutView[];
  sections: FigureLayoutSection[];
  scaleBar: { x0: number; x1: number; y: number; length: number; unit: string } | null;
  /** The bottom row (the scale bar's): its middle line, where it begins, how far it may go, and the margin. */
  bottom: { y: number; left: number; right: number; margin: number };
  legend: FigureLayoutLegend[];
}

export interface Figure {
  layout: FigureLayout;
  png: () => Promise<Uint8Array>;
  svg: () => Promise<string>;
}

interface RenderedView extends FigureLayoutView {
  image: ImageData;
  outline: Array<Array<[number, number]>>;
  arrows: Array<{ runs: Array<Array<[number, number]>>; head: [number, number, number, number] | null; color: string }>;
  lines: Array<{ runs: Array<Array<[number, number]>>; color: string; kind: 'curve' | 'plane' }>;
  dots: Array<{ at: [number, number]; color: string; fixed: boolean }>;
  /** Sections marked on this view: the seen runs of the cut, and where its label goes at either end (the centre of the text). */
  traces: Array<{ runs: Array<Array<[number, number]>>; label: string; ends: Array<[number, number]> }>;
}

const vadd = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];
const vdot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vcross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function traceViews(normal: Vec3, views: readonly FigureView[], axes: Record<Axis, Vec3>): FigureView[] {
  const off = (v: FigureView) => Math.abs(vdot(normal, viewAxes(v, axes).toward));
  const limit = Math.sin((SECTION_TRACE_MAX_DEG * Math.PI) / 180) + 1e-9;
  const near = views.filter((v) => off(v) <= limit);
  if (near.length || !views.length) return near;
  return [views.reduce((a, b) => (off(b) < off(a) ? b : a))];
}

/**
 * The views a section's position is marked on: those whose line of sight lies within SECTION_TRACE_MAX_DEG of the
 * section plane (|n · toward| ≤ sin 30°, `normal` a unit vector); when none of `views` does, the one closest to it.
 * `frame`: the specimen frame matrix.
 */
export function sectionTraceViews(normal: Vec3, views: readonly FigureView[], frame: readonly number[]): FigureView[] {
  return traceViews(normal, views, frameAxes(frame));
}

/** A label's width on the paper, about (pixels, for a font of `font` pixels). */
const labelWidth = (label: string, font: number) => 0.6 * font * label.length;

/** A text's width, about: Chinese, Japanese and Korean characters a whole font size, others 0.6 of it. */
export const textWidth = (text: string, font: number): number => [...text].reduce((w, ch) => w + (ch.codePointAt(0)! >= 0x2e80 ? 1 : 0.6) * font, 0);

/** The text of the scale bar. */
const barText = (bar: NonNullable<FigureLayout['scaleBar']>) => `${bar.length} ${bar.unit}`;

/**
 * The legend placed at the bottom of the figure: on the scale bar's row, right of its text (from the left without a bar), on as many rows
 * as it needs, each item where it fits, else at the start of the next row. The figure grows by those rows (and by the bottom row
 * itself without a scale bar), and wider when an item alone is wider than the row. `mmToPx`: as the figure's.
 */
export function placeLegend(layout: FigureLayout, items: readonly LegendItem[], mmToPx: (mm: number) => number): FigureLayout {
  if (!items.length) return { ...layout, legend: [] };
  const font = mmToPx(LEGEND_MM.text);
  const { bottom } = layout;
  const bar = layout.scaleBar;
  const sampleW = (it: LegendItem) => mmToPx(it.kind === 'region' || it.kind === 'landmark' ? LEGEND_MM.block : LEGEND_MM.line);
  const pitch = Math.round(mmToPx(LEGEND_MM.row));
  let x = bar ? bar.x1 + font * 0.5 + textWidth(barText(bar), font) + mmToPx(LEGEND_MM.afterBar) : bottom.left;
  let y = bottom.y;
  let used = false;
  let right = 0;
  const placed: FigureLayoutLegend[] = [];
  for (const it of items) {
    const w = sampleW(it) + mmToPx(LEGEND_MM.gap) + textWidth(it.label, font);
    if (x + w > bottom.right && (used || x > bottom.left)) {
      x = bottom.left;
      y += pitch;
      used = false;
    }
    placed.push({ ...it, x, y, textX: x + sampleW(it) + mmToPx(LEGEND_MM.gap) });
    right = Math.max(right, x + w);
    x += w + mmToPx(LEGEND_MM.between);
    used = true;
  }
  // the bottom row had no room of its own without a scale bar
  const grow = (bar ? 0 : Math.round(mmToPx(9))) + (y - bottom.y);
  return { ...layout, height: layout.height + grow, width: Math.max(layout.width, Math.ceil(right + bottom.margin)), legend: placed };
}

/** A round scale-bar length, about a third of `span`, and its divisions. */
export function scaleBarLength(span: number): { length: number; step: number } {
  const target = span / 3;
  const k = Math.floor(Math.log10(target));
  const base = 10 ** k;
  const d = [5, 2, 1].find((m) => m * base <= target) ?? 1;
  const length = d * base;
  return { length, step: d === 1 ? base / 5 : base };
}

/**
 * The figure's size and layout without rendering it (for showing the size before exporting). `legend`: the items of all the objects
 * given (what the model hides is only known once the views are rendered, so the figure may have fewer).
 */
export function figureLayout(ctx: FigureContext, frame: number[], unit: string, settings: FigureSettings, sections: SectionDrawing[] = [], legend: readonly LegendItem[] = [], pixelScale = 1): FigureLayout {
  const plan = planFigure(ctx, frame, unit, settings, sections, pixelScale);
  return placeLegend(plan.layout, plan.layout.views.length ? legend : [], plan.mmToPx);
}

/**
 * Lay out and render the figure. `frame`: the specimen frame matrix; `unit`:
 * the specimen unit (no physical scale when it is not stated). `pixelScale`: every size in pixels times this (a preview
 * drawn small: the same figure, fewer pixels; the PNG's dpi is not changed).
 */
export function renderFigure(ctx: FigureContext, frame: number[], unit: string, settings: FigureSettings, overlays: FigureOverlays, pixelScale = 1): Figure {
  const plan = planFigure(ctx, frame, unit, settings, overlays.sections, pixelScale);
  const { layout, size } = plan;
  const max = ctx.renderer.capabilities.maxTextureSize;
  for (const v of layout.views) {
    const s = size(v.view);
    if (s.w > max || s.h > max) throw new FigureError('tooLarge', `A view would be ${s.w} × ${s.h} pixels; the limit here is ${max}.`);
  }
  if (layout.width > 16384 || layout.height > 16384) throw new FigureError('tooLarge', `The figure would be ${layout.width} × ${layout.height} pixels.`);
  const layoutViews = layout.views;
  return drawFigure(ctx, settings, overlays, { ...plan, layoutViews });
}

/** The last extents of each mesh's vertices (by its positions, which never change), with the frame and offset they were taken along. */
const extentCache = new WeakMap<object, { key: string; lo: Record<Axis, number>; hi: Record<Axis, number> }>();

/** The model's extent along each specimen axis (original coordinates); the same frame again (the preview, the size shown) is not measured again. */
function extentsAlong(ctx: FigureContext, frame: readonly number[], axes: Record<Axis, Vec3>): { lo: Record<Axis, number>; hi: Record<Axis, number> } {
  const p = ctx.positions;
  const key = `${frame.join()}|${ctx.offset.join()}`;
  const hit = typeof p === 'object' ? extentCache.get(p) : undefined;
  if (hit?.key === key) return { lo: { ...hit.lo }, hi: { ...hit.hi } };
  // (plain numbers: a million vertices are gone through each time the specimen is turned)
  const [ox, oy, oz] = ctx.offset;
  const [xx, xy, xz] = axes.x, [yx, yy, yz] = axes.y, [zx, zy, zz] = axes.z;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i + 2 < p.length; i += 3) {
    const a = p[i] + ox, b = p[i + 1] + oy, c = p[i + 2] + oz;
    const x = a * xx + b * xy + c * xz, y = a * yx + b * yy + c * yz, z = a * zx + b * zy + c * zz;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const lo = { x: x0, y: y0, z: z0 };
  const hi = { x: x1, y: y1, z: z1 };
  if (typeof p === 'object') extentCache.set(p, { key, lo: { ...lo }, hi: { ...hi } });
  return { lo, hi };
}

function planFigure(ctx: FigureContext, frame: number[], unit: string, settings: FigureSettings, sections: SectionDrawing[], pixelScale = 1) {
  const views = FIGURE_VIEWS.filter((v) => settings.views.includes(v));
  if (!views.length && !sections.length) throw new FigureError('noViews', 'No view chosen.');
  const axes = frameAxes(frame);
  const axis = ([a, s]: [Axis, number]): Vec3 => [axes[a][0] * s, axes[a][1] * s, axes[a][2] * s];

  const { lo, hi } = extentsAlong(ctx, frame, axes);
  const range = (a: [Axis, number]): [number, number] => (a[1] > 0 ? [lo[a[0]], hi[a[0]]] : [-hi[a[0]], -lo[a[0]]]);

  const mm = mmPerUnit(unit);
  const pxPerMm = (settings.dpi / 25.4) * pixelScale;
  // without a unit: the largest extent 1500 px across
  const across = 1500 * pixelScale;
  const pxPerUnit = mm ? mm * settings.scale * pxPerMm : across / Math.max(hi.x - lo.x, hi.y - lo.y, hi.z - lo.z, 1e-9);
  const mmToPx = (v: number) => (mm ? v * pxPerMm : (v * across) / 100);
  // the labels at the ends of the marked sections reach out of their view: room for them around and between the views
  const font = mmToPx(SECTION_LABEL_MM);
  const traced = settings.overlays.sections && views.length > 0 && sections.some((d) => d.trace && d.label);
  const reach = traced ? mmToPx(SECTION_LABEL_GAP_MM) + Math.max(font, ...sections.map((d) => labelWidth(d.label, font))) : 0;
  const gap = Math.round(Math.max(mmToPx(6), 2 * reach + mmToPx(1)));
  const margin = Math.round(Math.max(mmToPx(3), reach + mmToPx(0.5)));

  // column widths and row heights from the views that are shown
  const colW = [0, 0, 0, 0];
  const rowH = [0, 0, 0];
  const size = (v: FigureView) => {
    const d = VIEWS[v];
    const [h0, h1] = range(d.right);
    const [v0, v1] = range(d.up);
    return { w: Math.max(1, Math.ceil((h1 - h0) * pxPerUnit)), h: Math.max(1, Math.ceil((v1 - v0) * pxPerUnit)), h0, v1 };
  };
  for (const v of views) {
    const s = size(v);
    colW[VIEWS[v].col] = Math.max(colW[VIEWS[v].col], s.w);
    rowH[VIEWS[v].row] = Math.max(rowH[VIEWS[v].row], s.h);
  }
  const colX: number[] = [];
  let x = margin;
  for (let c = 0; c < 4; c++) {
    colX[c] = x;
    if (colW[c]) x += colW[c] + gap;
  }
  const rowY: number[] = [];
  let y = margin;
  for (let r = 0; r < 3; r++) {
    rowY[r] = y;
    if (rowH[r]) y += rowH[r] + gap;
  }
  const bar = settings.overlays.scaleBar && mm ? scaleBarLength((hi.x - lo.x) || 1) : null;
  const barSpace = bar ? Math.round(mmToPx(9)) : 0;
  // section drawings: a column to the right of the views, top-aligned with the front row, each under its label
  const layoutSections: FigureLayoutSection[] = [];
  let sx = x;
  let sy = rowY[1];
  let colWidth = 0;
  for (const d of sections) {
    const b = loopsBounds(d.loops);
    const w = Math.max(1, Math.ceil((b.x1 - b.x0) * pxPerUnit));
    const h = Math.max(1, Math.ceil((b.y1 - b.y0) * pxPerUnit));
    const title = d.label ? Math.round(font * 1.4) : 0;
    layoutSections.push({ label: d.label, x: sx, y: sy + title, width: w, height: h, labelY: sy + font });
    sy += title + h + gap;
    colWidth = Math.max(colWidth, w, d.label ? Math.ceil(labelWidth(d.label, font)) : 0);
  }
  if (sections.length) x = sx + colWidth + gap;
  const width = Math.max(x - gap + margin, 2 * margin + 1);
  const height = Math.max(y - gap, sy - gap) + barSpace + margin;

  const layoutViews: FigureLayoutView[] = views.map((v) => {
    const d = VIEWS[v];
    const s = size(v);
    // centre each view in its cell (cells of a row share its height, of a column its width)
    return { view: v, x: colX[d.col] + Math.floor((colW[d.col] - s.w) / 2), y: rowY[d.row] + Math.floor((rowH[d.row] - s.h) / 2), width: s.w, height: s.h };
  });
  // the bottom row: the scale bar, and the legend on from it
  const left = layoutViews[0]?.x ?? layoutSections[0]?.x ?? margin;
  const bottomY = Math.max(y - gap, sy - gap) + Math.round(mmToPx(9)) - Math.round(mmToPx(3));
  const barLayout = bar ? { x0: left, x1: left + bar.length * pxPerUnit, y: bottomY, length: bar.length, unit } : null;
  const layout: FigureLayout = { width, height, pxPerUnit, mmPerPx: mm ? 1 / pxPerMm : null, views: layoutViews, sections: layoutSections, scaleBar: barLayout, bottom: { y: bottomY, left, right: width - margin, margin }, legend: [] };
  return { layout, size, axes, axis, lo, hi, pxPerUnit, mm, mmToPx, pixelScale };
}

type Plan = ReturnType<typeof planFigure> & { layoutViews: FigureLayoutView[] };

function drawFigure(ctx: FigureContext, settings: FigureSettings, overlays: FigureOverlays, plan: Plan): Figure {
  const { layoutViews, size, axes, axis, lo, hi, pxPerUnit, mm, mmToPx } = plan;
  const viewNames = layoutViews.map((v) => v.view);
  const labelFont = mmToPx(SECTION_LABEL_MM);
  // what is seen in at least one view (for the legend)
  const seen = { arrows: new Set<number>(), curves: new Set<number>(), planes: new Set<number>(), landmarks: new Set<number>() };
  // ------------------------------------------------------------ render the views
  const rendered: RenderedView[] = layoutViews.map((lv) => {
    const d = VIEWS[lv.view];
    const s = size(lv.view);
    const toward = axis(d.toward), right = axis(d.right), up = axis(d.up);
    const centre = vadd(vadd([0, 0, 0], right, s.h0), up, s.v1);
    // camera: orthographic, its top-left corner at (h0, v1) of the view, one pixel = 1 / pxPerUnit
    const depth = ctx.diagonal * 4;
    const mid: Vec3 = [(lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2];
    const midWorld = vadd(vadd(vadd([0, 0, 0], axes.x, mid[0]), axes.y, mid[1]), axes.z, mid[2]);
    const camPos = vadd(midWorld, toward, depth / 2);
    const cam = new THREE.OrthographicCamera(0, 1, 0, -1, 0.001 * depth, 2 * depth);
    cam.position.set(...camPos);
    cam.up.set(...up);
    cam.lookAt(new THREE.Vector3(...midWorld));
    cam.updateMatrixWorld(true);
    // frustum in camera space: x along `right`, y along `up`, relative to the camera position
    const cx = vdot(camPos, right), cy = vdot(camPos, up);
    cam.left = vdot(centre, right) - cx;
    cam.right = cam.left + s.w / pxPerUnit;
    cam.top = vdot(centre, up) - cy;
    cam.bottom = cam.top - s.h / pxPerUnit;
    cam.updateProjectionMatrix();
    const image = renderView(ctx, cam, s.w, s.h, settings.lightElevation, depth, settings.overlays.regions);

    const toPx = (q: Vec3): [number, number] => [(vdot(q, right) - s.h0) * pxPerUnit, (s.v1 - vdot(q, up)) * pxPerUnit];
    const raycaster = new THREE.Raycaster();
    (raycaster as unknown as { firstHitOnly: boolean }).firstHitOnly = true;
    const eps = ctx.diagonal * 2e-3;
    const towardV = new THREE.Vector3(...toward);
    const visible = (q: Vec3): boolean => {
      raycaster.set(new THREE.Vector3(q[0] + toward[0] * eps, q[1] + toward[1] * eps, q[2] + toward[2] * eps), towardV);
      return raycaster.intersectObject(ctx.mesh, false).length === 0;
    };
    // visible runs of a polyline (a segment counts when both of its ends are seen)
    const runs = (pts: Vec3[], closed: boolean): Array<Array<[number, number]>> => {
      const out: Array<Array<[number, number]>> = [];
      const seen = pts.map(visible);
      let cur: Array<[number, number]> = [];
      const n = pts.length + (closed ? 1 : 0);
      for (let i = 0; i < n; i++) {
        const k = i % pts.length;
        if (seen[k]) cur.push(toPx(pts[k]));
        else {
          if (cur.length > 1) out.push(cur);
          cur = [];
        }
      }
      if (cur.length > 1) out.push(cur);
      return out;
    };
    // an arrow on a surface seen edge-on is unreadable: only draw arrows on surfaces facing this view
    const facing = (a: FigureOverlays['arrows'][number]) => vdot(vadd(a.startNormal, a.endNormal), toward) > 0.5;
    const arrows = settings.overlays.arrows
      ? overlays.arrows.flatMap((a, k) => (facing(a) ? [{ a, k }] : [])).map(({ a, k }) => {
          // like the 3D arrows: straight, lifted along the normals
          const lift = ctx.diagonal * 0.004;
          const pts: Vec3[] = [];
          for (let i = 0; i <= 24; i++) {
            const t = i / 24;
            const base: Vec3 = [a.start[0] + t * (a.end[0] - a.start[0]), a.start[1] + t * (a.end[1] - a.start[1]), a.start[2] + t * (a.end[2] - a.start[2])];
            const n: Vec3 = [a.startNormal[0] + t * (a.endNormal[0] - a.startNormal[0]), a.startNormal[1] + t * (a.endNormal[1] - a.startNormal[1]), a.startNormal[2] + t * (a.endNormal[2] - a.startNormal[2])];
            pts.push(vadd(base, n, lift));
          }
          const r = runs(pts, false);
          const tip = visible(pts[24]) ? toPx(pts[24]) : null;
          const back = toPx(pts[0]);
          if (r.length || tip) seen.arrows.add(k);
          return { runs: r, head: tip ? ([back[0], back[1], tip[0], tip[1]] as [number, number, number, number]) : null, color: a.color };
        })
      : [];
    const lines: RenderedView['lines'] = [];
    if (settings.overlays.curves)
      overlays.curves.forEach((c, k) => {
        const r = runs(c.points, c.closed);
        if (r.length) seen.curves.add(k);
        lines.push({ runs: r, color: c.color, kind: 'curve' });
      });
    if (settings.overlays.planes)
      overlays.planes.forEach((pl, k) => {
        for (const l of pl.lines) {
          const r = runs(l.points, l.closed);
          if (r.length) seen.planes.add(k);
          lines.push({ runs: r, color: pl.color, kind: 'plane' });
        }
      });
    const dots = settings.overlays.landmarks
      ? overlays.landmarks.flatMap((l, k) => {
          if (!visible(l.point)) return [];
          seen.landmarks.add(k);
          return [{ at: toPx(l.point), color: l.color, fixed: l.fixed }];
        })
      : [];

    // the sections' positions, on the views that look along them, with the label beyond either end
    const traces: RenderedView['traces'] = [];
    if (settings.overlays.sections)
      for (const sec of overlays.sections) {
        if (!sec.trace || !traceViews(sec.trace.normal, viewNames, axes).includes(lv.view)) continue;
        const all = sec.trace.lines.flatMap((l) => l.points);
        if (!all.length) continue;
        // its ends along the plane, across the line of sight (seen edge-on, the line it is drawn as)
        let along = vcross(sec.trace.normal, toward);
        if (Math.hypot(...along) < 1e-9) along = right;
        const a2: [number, number] = [vdot(along, right), -vdot(along, up)];
        const len = Math.hypot(a2[0], a2[1]) || 1;
        const dir: [number, number] = [a2[0] / len, a2[1] / len];
        let lo = all[0], hi = all[0];
        for (const q of all) {
          if (vdot(q, along) < vdot(lo, along)) lo = q;
          if (vdot(q, along) > vdot(hi, along)) hi = q;
        }
        // the text's centre: the gap, then half the text, out from the end
        const out = mmToPx(SECTION_LABEL_GAP_MM) + Math.abs(dir[0]) * (labelWidth(sec.label, labelFont) / 2) + Math.abs(dir[1]) * labelFont * 0.36;
        const end = (q: Vec3, sign: number): [number, number] => {
          const p = toPx(q);
          return [p[0] + sign * dir[0] * out, p[1] + sign * dir[1] * out];
        };
        traces.push({ runs: sec.trace.lines.flatMap((l) => runs(l.points, l.closed)), label: sec.label, ends: sec.label ? [end(lo, -1), end(hi, 1)] : [] });
      }

    // outline from the coverage of the rendered model
    const alpha = new Uint8Array(s.w * s.h);
    for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[4 * i + 3];
    const outline = traceOutlines(alpha, s.w, s.h).map((l) => simplifyLoop(l, 0.35));
    return { ...lv, image, outline, arrows, lines, dots, traces };
  });

  const stroke: Strokes = {
    arrow: mmToPx(0.35),
    line: mmToPx(0.3),
    outline: mmToPx(0.25),
    head: mmToPx(2.2),
    dot: mmToPx(FIGURE_LANDMARK_MM / 2),
    dash: [mmToPx(SECTION_DASH_MM[0]), mmToPx(SECTION_DASH_MM[1])],
    label: labelFont,
  };
  // the legend: of what was seen (the regions as painted, when there are views)
  const pick = <T>(list: readonly T[], keep: Set<number>) => list.filter((_, k) => keep.has(k));
  const items = legendItems(settings.overlays, {
    arrows: pick(overlays.arrows, seen.arrows),
    curves: pick(overlays.curves, seen.curves),
    planes: pick(overlays.planes, seen.planes),
    landmarks: pick(overlays.landmarks, seen.landmarks),
    regions: rendered.length ? overlays.regions ?? [] : [],
  });
  const layout = placeLegend(plan.layout, items, mmToPx);
  const drawn = sectionsInPixels(overlays.sections, layout, pxPerUnit);
  const background = figureBackgroundColor(settings.background);
  return {
    layout,
    png: () => composePng(rendered, drawn, layout, stroke, settings.dpi, !!mm, background, mmToPx, plan.pixelScale),
    svg: () => composeSvg(rendered, drawn, layout, stroke, mmToPx, background),
  };
}

function renderView(ctx: FigureContext, cam: THREE.OrthographicCamera, w: number, h: number, elevation: number, depth: number, regions: boolean): ImageData {
  const r = ctx.renderer;
  const target = new THREE.WebGLRenderTarget(w, h, { samples: 4 });
  target.texture.colorSpace = THREE.SRGBColorSpace;
  const prevTarget = r.getRenderTarget();
  const prevColor = r.getClearColor(new THREE.Color());
  const prevAlpha = r.getClearAlpha();
  const prevLight: LightSettings = { ...ctx.lights.settings };
  const overlayShown = ctx.overlay.visible;
  const regionsShown = ctx.regions?.visible ?? false;
  try {
    ctx.overlay.visible = false;
    if (ctx.regions) ctx.regions.visible = regions;
    ctx.lights.set({ azimuthDeg: 135, elevationDeg: elevation });
    ctx.lights.update(cam, new THREE.Vector3().copy(cam.position).addScaledVector(cam.getWorldDirection(new THREE.Vector3()), depth / 2), depth);
    r.setRenderTarget(target);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(ctx.scene, cam);
    const buf = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(target, 0, 0, w, h, buf);
    // WebGL rows run bottom-up
    const out = new ImageData(w, h);
    for (let row = 0; row < h; row++) out.data.set(buf.subarray((h - 1 - row) * w * 4, (h - row) * w * 4), row * w * 4);
    return out;
  } finally {
    r.setRenderTarget(prevTarget);
    r.setClearColor(prevColor, prevAlpha);
    ctx.lights.set(prevLight);
    ctx.overlay.visible = overlayShown;
    if (ctx.regions) ctx.regions.visible = regionsShown;
    target.dispose();
  }
}

function loopsBounds(loops: Array<Array<[number, number]>>): { x0: number; x1: number; y0: number; y1: number } {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const l of loops)
    for (const [px, py] of l) {
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
  return Number.isFinite(x0) ? { x0, x1, y0, y1 } : { x0: 0, x1: 0, y0: 0, y1: 0 };
}

interface DrawnSection {
  fill: 'solid' | 'hatch';
  /** Loops in figure pixels (y down). */
  loops: Array<Array<[number, number]>>;
}

function sectionsInPixels(sections: SectionDrawing[], layout: FigureLayout, pxPerUnit: number): DrawnSection[] {
  return sections.map((d, i) => {
    const b = loopsBounds(d.loops);
    const at = layout.sections[i];
    return { fill: d.fill, loops: d.loops.map((l) => l.map(([px, py]) => [at.x + (px - b.x0) * pxPerUnit, at.y + (b.y1 - py) * pxPerUnit] as [number, number])) };
  });
}

const SECTION_FILL = '#9aa39d';

function hatchPattern(g: CanvasRenderingContext2D, spacing: number, width: number): CanvasPattern | string {
  const n = Math.max(4, Math.round(spacing));
  const tile = document.createElement('canvas');
  tile.width = tile.height = n;
  const t = tile.getContext('2d')!;
  t.fillStyle = '#ffffff';
  t.fillRect(0, 0, n, n);
  t.strokeStyle = '#000';
  t.lineWidth = width;
  t.lineCap = 'square';
  t.beginPath();
  for (const o of [-n, 0, n]) {
    t.moveTo(o, n);
    t.lineTo(o + n, 0);
  }
  t.stroke();
  return g.createPattern(tile, 'repeat') ?? '#ffffff';
}

function drawSections(g: CanvasRenderingContext2D, sections: DrawnSection[], stroke: Strokes, hatchSpacing: number): void {
  for (const s of sections) {
    g.save();
    g.beginPath();
    for (const l of s.loops) {
      l.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.closePath();
    }
    g.fillStyle = s.fill === 'hatch' ? hatchPattern(g, hatchSpacing, stroke.line * 0.8) : SECTION_FILL;
    g.fill('evenodd');
    g.strokeStyle = '#000';
    g.lineWidth = stroke.outline;
    g.lineJoin = 'round';
    g.stroke();
    g.restore();
  }
}

interface Strokes {
  arrow: number;
  line: number;
  outline: number;
  head: number;
  /** Radius of a fixed landmark to the outside of its outline (semilandmarks are smaller). */
  dot: number;
  /** A marked section position's dashes: drawn, left out. */
  dash: [number, number];
  /** Font size of the section labels. */
  label: number;
}

const dotOutline = (stroke: Strokes) => stroke.outline * 0.8;
/** The radius to draw at: the outline lies half outside it. */
const dotRadius = (d: { fixed: boolean }, stroke: Strokes) => (d.fixed ? stroke.dot : stroke.dot * 0.65) - dotOutline(stroke) / 2;

/** Arrowhead triangle at the tip (x1, y1) of the segment from (x0, y0). */
function headPoints(seg: [number, number, number, number], size: number): Array<[number, number]> {
  const [x0, y0, x1, y1] = seg;
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
  const s = Math.min(size, len * 0.6);
  return [
    [x1, y1],
    [x1 - ux * s - uy * s * 0.45, y1 - uy * s + ux * s * 0.45],
    [x1 - ux * s + uy * s * 0.45, y1 - uy * s - ux * s * 0.45],
  ];
}

const barTicks = (bar: NonNullable<FigureLayout['scaleBar']>, pxPerUnit: number): number[] => {
  const { step } = scaleBarLength(bar.length * 3);
  const ticks: number[] = [];
  for (let v = 0; v <= bar.length + 1e-9; v += step) ticks.push(bar.x0 + v * pxPerUnit);
  return ticks;
};

async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Could not encode the PNG.');
  return new Uint8Array(await blob.arrayBuffer());
}

function drawOverlays(g: CanvasRenderingContext2D, v: RenderedView, stroke: Strokes): void {
  g.save();
  g.translate(v.x, v.y);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  for (const l of v.lines) {
    g.strokeStyle = l.color;
    g.lineWidth = stroke.line;
    for (const run of l.runs) {
      g.beginPath();
      run.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.stroke();
    }
  }
  for (const a of v.arrows) {
    g.strokeStyle = g.fillStyle = a.color;
    g.lineWidth = stroke.arrow;
    for (const run of a.runs) {
      g.beginPath();
      run.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.stroke();
    }
    if (a.head) {
      const h = headPoints(a.head, stroke.head);
      g.beginPath();
      h.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.closePath();
      g.fill();
    }
  }
  for (const d of v.dots) {
    g.beginPath();
    g.arc(d.at[0], d.at[1], dotRadius(d, stroke), 0, 2 * Math.PI);
    g.fillStyle = d.color;
    g.fill();
    g.strokeStyle = '#000';
    g.lineWidth = dotOutline(stroke);
    g.stroke();
  }
  g.restore();
}

/** The sections' positions (dashed) and their labels at either end. */
function drawTraces(g: CanvasRenderingContext2D, v: RenderedView, stroke: Strokes): void {
  if (!v.traces.length) return;
  g.save();
  g.translate(v.x, v.y);
  g.strokeStyle = g.fillStyle = '#000';
  g.lineWidth = stroke.line;
  g.lineJoin = 'round';
  g.lineCap = 'butt';
  g.setLineDash(stroke.dash);
  for (const tr of v.traces)
    for (const run of tr.runs) {
      g.beginPath();
      run.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.stroke();
    }
  g.setLineDash([]);
  g.font = `${stroke.label}px ${LABEL_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  for (const tr of v.traces) for (const [px, py] of tr.ends) g.fillText(tr.label, px, py + stroke.label * 0.36);
  g.restore();
}

/** Each section drawing's label, above it on the left. */
function drawSectionLabels(g: CanvasRenderingContext2D, layout: FigureLayout, stroke: Strokes): void {
  g.save();
  g.fillStyle = '#000';
  g.font = `${stroke.label}px ${LABEL_FONT}`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  for (const s of layout.sections) if (s.label) g.fillText(s.label, s.x, s.labelY);
  g.restore();
}

function drawScaleBar(g: CanvasRenderingContext2D, layout: FigureLayout, stroke: Strokes, font: number): void {
  const bar = layout.scaleBar;
  if (!bar) return;
  g.save();
  g.strokeStyle = g.fillStyle = '#000';
  g.lineWidth = stroke.line;
  g.beginPath();
  g.moveTo(bar.x0, bar.y);
  g.lineTo(bar.x1, bar.y);
  for (const tx of barTicks(bar, layout.pxPerUnit)) {
    g.moveTo(tx, bar.y);
    g.lineTo(tx, bar.y - font * 0.6);
  }
  g.stroke();
  g.font = `${font}px Helvetica, Arial, sans-serif`;
  g.textBaseline = 'top';
  g.textAlign = 'left';
  g.fillText(barText(bar), bar.x1 + font * 0.5, bar.y - font * 0.55);
  g.restore();
}

/** A colour too light to be seen on white paper by itself (`#rgb` or `#rrggbb`): a curve of no type, say. */
export function lightColor(color: string): boolean {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color);
  if (!m) return false;
  const hex = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.85 * 255;
}

interface LegendShapes {
  blocks?: Array<{ x: number; y: number; w: number; h: number; color: string }>;
  /** A thin dark edge round the blocks, or under the line (`casing`: its width), for a colour too light to be seen on white. */
  edged?: boolean;
  casing?: number;
  dot?: { x: number; y: number; r: number; color: string };
  line?: [number, number, number, number];
  width?: number;
  color?: string;
  head?: Array<[number, number]>;
}

/** A legend sample's shapes (pixels): a block of colour (in stripes, for several), a line, an arrow (its head), or a dot. */
function legendSample(it: FigureLayoutLegend, stroke: Strokes, mmToPx: (mm: number) => number): LegendShapes {
  const block = mmToPx(LEGEND_MM.block), line = mmToPx(LEGEND_MM.line);
  if (it.kind === 'region') return { blocks: it.colors.map((c, i) => ({ x: it.x + (i * block) / it.colors.length, y: it.y - block / 2, w: block / it.colors.length, h: block, color: c })), edged: it.colors.some(lightColor) };
  if (it.kind === 'landmark') return { dot: { x: it.x + block / 2, y: it.y, r: dotRadius({ fixed: it.key === 'fixed' }, stroke), color: it.colors[0] } };
  const seg: [number, number, number, number] = [it.x, it.y, it.x + line, it.y];
  const width = it.kind === 'arrow' ? stroke.arrow : stroke.line;
  const casing = lightColor(it.colors[0]) ? width + 2 * dotOutline(stroke) : undefined;
  if (it.kind === 'arrow') return { line: seg, width, casing, color: it.colors[0], head: headPoints(seg, stroke.head) };
  return { line: seg, width, casing, color: it.colors[0] };
}

function drawLegend(g: CanvasRenderingContext2D, layout: FigureLayout, stroke: Strokes, mmToPx: (mm: number) => number): void {
  if (!layout.legend.length) return;
  const font = mmToPx(LEGEND_MM.text);
  g.save();
  g.lineCap = 'round';
  for (const it of layout.legend) {
    const s = legendSample(it, stroke, mmToPx);
    for (const b of s.blocks ?? []) {
      g.fillStyle = b.color;
      g.fillRect(b.x, b.y, b.w, b.h);
    }
    if (s.edged && s.blocks?.length) {
      const first = s.blocks[0], last = s.blocks[s.blocks.length - 1];
      g.strokeStyle = '#000';
      g.lineWidth = dotOutline(stroke);
      g.strokeRect(first.x, first.y, last.x + last.w - first.x, first.h);
    }
    if (s.dot) {
      g.beginPath();
      g.arc(s.dot.x, s.dot.y, s.dot.r, 0, 2 * Math.PI);
      g.fillStyle = s.dot.color;
      g.fill();
      g.strokeStyle = '#000';
      g.lineWidth = dotOutline(stroke);
      g.stroke();
    }
    if (s.line) {
      g.strokeStyle = s.color!;
      g.lineWidth = s.width!;
      const [x0, y0, x1, y1] = s.head ? [s.line[0], s.line[1], s.head[0][0] - (s.head[0][0] - s.line[0]) * 0.2, s.line[3]] : s.line;
      if (s.casing) {
        g.strokeStyle = '#000';
        g.lineWidth = s.casing;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x1, y1);
        g.stroke();
        g.strokeStyle = s.color!;
        g.lineWidth = s.width!;
      }
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x1, y1);
      g.stroke();
      if (s.head) {
        g.fillStyle = s.color!;
        g.beginPath();
        s.head.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
        g.closePath();
        g.fill();
      }
    }
    g.fillStyle = '#000';
    g.font = `${font}px ${LABEL_FONT}`;
    g.textAlign = 'left';
    g.textBaseline = 'alphabetic';
    g.fillText(it.label, it.textX, it.y + font * 0.36);
  }
  g.restore();
}

async function composePng(views: RenderedView[], sections: DrawnSection[], layout: FigureLayout, stroke: Strokes, dpi: number, physical: boolean, background: string | null, mmToPx: (mm: number) => number, pixelScale = 1): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = layout.width;
  canvas.height = layout.height;
  const g = canvas.getContext('2d')!;
  // (the ground goes under the views here: their outlines come from the renders' own coverage)
  if (background) {
    g.fillStyle = background;
    g.fillRect(0, 0, layout.width, layout.height);
  }
  for (const v of views) {
    const tile = document.createElement('canvas');
    tile.width = v.width;
    tile.height = v.height;
    tile.getContext('2d')!.putImageData(v.image, 0, 0);
    g.drawImage(tile, v.x, v.y);
  }
  for (const v of views) drawOverlays(g, v, stroke);
  for (const v of views) drawTraces(g, v, stroke);
  drawSections(g, sections, stroke, layout.mmPerPx ? 1.2 / layout.mmPerPx : 12 * pixelScale);
  drawSectionLabels(g, layout, stroke);
  drawScaleBar(g, layout, stroke, layout.mmPerPx ? 2.6 / layout.mmPerPx : 24 * pixelScale);
  drawLegend(g, layout, stroke, mmToPx);
  const png = await canvasPng(canvas);
  return physical ? pngWithDpi(png, dpi) : png;
}

const f2 = (v: number) => (Math.round(v * 100) / 100).toString();
const pts = (run: Array<[number, number]>) => run.map(([px, py]) => `${f2(px)},${f2(py)}`).join(' ');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

async function composeSvg(views: RenderedView[], sections: DrawnSection[], layout: FigureLayout, stroke: Strokes, mmToPx: (v: number) => number, background: string | null): Promise<string> {
  const out: string[] = [];
  const mmPerPx = layout.mmPerPx;
  const size = mmPerPx ? `width="${f2(layout.width * mmPerPx)}mm" height="${f2(layout.height * mmPerPx)}mm"` : `width="${layout.width}" height="${layout.height}"`;
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" version="1.1" ${size} viewBox="0 0 ${layout.width} ${layout.height}">`);
  if (background) out.push(`<rect width="100%" height="100%" fill="${background}"/>`);
  const text = `font-family="${LABEL_FONT}" font-size="${f2(stroke.label)}" fill="#000" stroke="none"`;
  for (const v of views) {
    const tile = document.createElement('canvas');
    tile.width = v.width;
    tile.height = v.height;
    tile.getContext('2d')!.putImageData(v.image, 0, 0);
    const b64 = btoa(Array.from(await canvasPng(tile), (c) => String.fromCharCode(c)).join(''));
    out.push(`<g id="view-${v.view}" transform="translate(${v.x} ${v.y})">`);
    out.push(`<image width="${v.width}" height="${v.height}" xlink:href="data:image/png;base64,${b64}"/>`);
    out.push(`<g class="outline" fill="none" stroke="#000" stroke-width="${f2(stroke.outline)}" stroke-linejoin="round">`);
    for (const loop of v.outline) out.push(`<path d="M${pts(loop).replace(/ /g, ' L')} Z"/>`);
    out.push('</g>');
    out.push(`<g class="lines" fill="none" stroke-width="${f2(stroke.line)}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const l of v.lines) for (const run of l.runs) out.push(`<polyline class="${l.kind}" stroke="${esc(l.color)}" points="${pts(run)}"/>`);
    out.push('</g>');
    out.push(`<g class="arrows" stroke-width="${f2(stroke.arrow)}" stroke-linecap="round" stroke-linejoin="round">`);
    for (const a of v.arrows) {
      for (const run of a.runs) out.push(`<polyline fill="none" stroke="${esc(a.color)}" points="${pts(run)}"/>`);
      if (a.head) out.push(`<polygon fill="${esc(a.color)}" stroke="none" points="${pts(headPoints(a.head, stroke.head))}"/>`);
    }
    out.push('</g>');
    if (v.dots.length) {
      out.push(`<g class="landmarks" stroke="#000" stroke-width="${f2(dotOutline(stroke))}">`);
      for (const d of v.dots) out.push(`<circle class="${d.fixed ? 'fixed' : 'curve'}" cx="${f2(d.at[0])}" cy="${f2(d.at[1])}" r="${f2(dotRadius(d, stroke))}" fill="${esc(d.color)}"/>`);
      out.push('</g>');
    }
    if (v.traces.length) {
      out.push(`<g class="sections" fill="none" stroke="#000" stroke-width="${f2(stroke.line)}" stroke-linejoin="round">`);
      const dash = `${f2(stroke.dash[0])} ${f2(stroke.dash[1])}`;
      for (const tr of v.traces) for (const run of tr.runs) out.push(`<polyline class="section" stroke-dasharray="${dash}" points="${pts(run)}"/>`);
      out.push('</g>');
      out.push(`<g class="section-labels" text-anchor="middle" ${text}>`);
      for (const tr of v.traces) for (const [px, py] of tr.ends) out.push(`<text x="${f2(px)}" y="${f2(py + stroke.label * 0.36)}">${esc(tr.label)}</text>`);
      out.push('</g>');
    }
    out.push('</g>');
  }
  if (sections.length) {
    const sp = f2(mmToPx(1.2));
    out.push(`<defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="${sp}" height="${sp}"><rect width="${sp}" height="${sp}" fill="#fff"/><path d="M0 ${sp} L${sp} 0" stroke="#000" stroke-width="${f2(stroke.line * 0.8)}"/></pattern></defs>`);
    out.push('<g id="sections" stroke="#000" stroke-linejoin="round">');
    sections.forEach((s, i) => {
      const d = s.loops.map((l) => `M${pts(l).replace(/ /g, ' L')} Z`).join(' ');
      out.push(`<path id="section-${esc(layout.sections[i].label)}" d="${d}" fill="${s.fill === 'hatch' ? 'url(#hatch)' : SECTION_FILL}" fill-rule="evenodd" stroke-width="${f2(stroke.outline)}"/>`);
    });
    out.push('</g>');
    out.push(`<g id="section-titles" text-anchor="start" ${text}>`);
    for (const s of layout.sections) if (s.label) out.push(`<text x="${f2(s.x)}" y="${f2(s.labelY)}">${esc(s.label)}</text>`);
    out.push('</g>');
  }
  const bar = layout.scaleBar;
  if (bar) {
    const font = mmToPx(2.6);
    const ticks = barTicks(bar, layout.pxPerUnit).map((tx) => `M${f2(tx)} ${f2(bar.y)} V${f2(bar.y - font * 0.6)}`).join(' ');
    out.push(`<g id="scale-bar" stroke="#000" stroke-width="${f2(stroke.line)}" fill="none">`);
    out.push(`<path d="M${f2(bar.x0)} ${f2(bar.y)} H${f2(bar.x1)} ${ticks}"/>`);
    out.push(`<text x="${f2(bar.x1 + font * 0.5)}" y="${f2(bar.y + font * 0.35)}" font-family="Helvetica, Arial, sans-serif" font-size="${f2(font)}" fill="#000" stroke="none">${esc(barText(bar))}</text>`);
    out.push('</g>');
  }
  if (layout.legend.length) {
    const font = mmToPx(LEGEND_MM.text);
    out.push(`<g id="legend" font-family="${LABEL_FONT}" font-size="${f2(font)}">`);
    for (const it of layout.legend) {
      const s = legendSample(it, stroke, mmToPx);
      out.push(`<g class="legend-item" data-kind="${it.kind}" data-key="${esc(it.key)}">`);
      for (const b of s.blocks ?? []) out.push(`<rect x="${f2(b.x)}" y="${f2(b.y)}" width="${f2(b.w)}" height="${f2(b.h)}" fill="${esc(b.color)}" stroke="none"/>`);
      if (s.edged && s.blocks?.length) {
        const first = s.blocks[0], last = s.blocks[s.blocks.length - 1];
        out.push(`<rect x="${f2(first.x)}" y="${f2(first.y)}" width="${f2(last.x + last.w - first.x)}" height="${f2(first.h)}" fill="none" stroke="#000" stroke-width="${f2(dotOutline(stroke))}"/>`);
      }
      if (s.dot) out.push(`<circle cx="${f2(s.dot.x)}" cy="${f2(s.dot.y)}" r="${f2(s.dot.r)}" fill="${esc(s.dot.color)}" stroke="#000" stroke-width="${f2(dotOutline(stroke))}"/>`);
      if (s.line) {
        const end = s.head ? s.head[0][0] - (s.head[0][0] - s.line[0]) * 0.2 : s.line[2];
        if (s.casing) out.push(`<line x1="${f2(s.line[0])}" y1="${f2(s.line[1])}" x2="${f2(end)}" y2="${f2(s.line[3])}" stroke="#000" stroke-width="${f2(s.casing)}" stroke-linecap="round"/>`);
        out.push(`<line x1="${f2(s.line[0])}" y1="${f2(s.line[1])}" x2="${f2(end)}" y2="${f2(s.line[3])}" stroke="${esc(s.color!)}" stroke-width="${f2(s.width!)}" stroke-linecap="round"/>`);
        if (s.head) out.push(`<polygon points="${pts(s.head)}" fill="${esc(s.color!)}" stroke="none"/>`);
      }
      out.push(`<text x="${f2(it.textX)}" y="${f2(it.y + font * 0.36)}" fill="#000" stroke="none">${esc(it.label)}</text>`);
      out.push('</g>');
    }
    out.push('</g>');
  }
  out.push('</svg>');
  return out.join('\n');
}
