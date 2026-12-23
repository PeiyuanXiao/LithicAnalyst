import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { autoEdges, midPointIndex } from '../core/curveGeometry';
import { defaultCurveAttributes } from '../core/fields';
import type { Curve, ProjectState, Vec3 } from '../core/types';
import { HOT_HANDLE, pointSegment2D, type ArrowDisplay } from './arrowLayer';
import type { Viewer } from './viewer';

/** Curve colours by type; chosen to stay apart from the curvature ramp (ochre/slate) and the arrow colours. Unset and custom types are drawn as 'other'. */
export const CURVE_COLORS = {
  types: {
    scar_boundary: '#b867f2',
    core_edge: '#ff6b3d',
    cortex: '#d0884f',
    joint: '#5fb0ea',
    // the outline of a core's face: a deep blue, apart from the joints' and the scars' purple
    face_outline: '#3d63f5',
    edge: '#ff5b4f',
    platform_outline: '#2fb5a8',
    retouch: '#e0559b',
    // the back's ridge: a lime, the back's green made bright
    back_ridge: '#8fcf3c',
    ridge: '#36c26a',
    other: '#f2f5f3',
  } as Record<string, string>,
  selected: '#ffc61a',
  halo: '#141a18',
};

export const curveColor = (c: Pick<Curve, 'attributes'>): string => CURVE_COLORS.types[String(c.attributes.type)] ?? CURVE_COLORS.types.other;

/** A curve being drawn has the colour of the type it will get. */
export const draftCurveColor = (): string => curveColor({ attributes: defaultCurveAttributes() });

/** A line on the surface is hidden where the surface is nearer than this (a share of the model's diagonal). */
export const HIDDEN_BEHIND = 0.004;

export const WIDTH = 2.6;
export const WIDTH_SELECTED = 3.4;
/** The item under the select tool's cursor: between the normal and the selected width. */
export const WIDTH_HOVER = WIDTH + 0.6;
/** How much wider than the core the dark halo is. */
export const HALO = 2.6;

/**
 * Lines lie exactly on the surface. Moving every vertex a little toward the
 * camera along its view ray keeps it at the same screen position but in front
 * of the triangles it lies on (a scale-free depth offset).
 */
const PULL = 0.996;

/** `dash`: dash and gap lengths along the line (world units; the line needs its distances computed). */
export function lineMaterial(color: string, width: number, opts: { ghost?: boolean; opacity?: number; halo?: boolean; dash?: [number, number] } = {}): LineMaterial {
  const m = new LineMaterial({
    color: new THREE.Color(color),
    linewidth: width,
    transparent: !!opts.ghost || (opts.opacity ?? 1) < 1,
    opacity: opts.ghost ? 0.2 : (opts.opacity ?? 1),
    depthTest: !opts.ghost,
    // the halo must not write depth: its caps would hide the core at every joint
    depthWrite: !opts.ghost && !opts.halo,
  });
  if (opts.dash) {
    m.dashed = true;
    m.dashSize = opts.dash[0];
    m.gapSize = opts.dash[1];
  }
  if (!opts.ghost) {
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        'vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );',
        `vec4 end = modelViewMatrix * vec4( instanceEnd, 1.0 );\n\t\t\tstart.xyz *= ${PULL};\n\t\t\tend.xyz *= ${PULL};`,
      );
    };
    m.customProgramCacheKey = () => 'lithicanalyst-pulled-line';
  }
  return m;
}

/**
 * One curve on screen: dark halo + coloured core (+ faint copy through the surface) and a label.
 * The part a loop was completed with is drawn dashed (its core only).
 */
export class CurveVisual {
  readonly root = new THREE.Group();
  readonly label: CSS2DObject | null = null;
  /** The lines without the label. */
  readonly lines = new THREE.Group();
  private geometry: LineGeometry | null = null;
  private parts: LineSegmentsGeometry[] = [];
  private readonly halo: Line2;
  private readonly core: LineSegments2;
  private readonly dash: LineSegments2;
  private readonly ghost: Line2;
  /** Points currently drawn (original coordinates). */
  points: Vec3[] = [];
  closed = false;
  private dashKey = '';

  constructor(withLabel: boolean, onLabelClick?: () => void) {
    this.halo = new Line2(undefined, lineMaterial(CURVE_COLORS.halo, WIDTH + HALO, { halo: true }));
    this.core = new LineSegments2(undefined, lineMaterial(CURVE_COLORS.types.other, WIDTH));
    this.dash = new LineSegments2(undefined, lineMaterial(CURVE_COLORS.types.other, WIDTH, { dash: [1, 1] }));
    this.ghost = new Line2(undefined, lineMaterial(CURVE_COLORS.types.other, WIDTH, { ghost: true }));
    this.halo.renderOrder = 10;
    this.core.renderOrder = 11;
    this.dash.renderOrder = 11;
    this.dash.visible = false;
    this.ghost.renderOrder = 900;
    for (const l of [this.halo, this.core, this.dash, this.ghost]) l.frustumCulled = false;
    this.lines.add(this.halo, this.core, this.dash, this.ghost);
    this.root.add(this.lines);
    if (withLabel) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'arrow-label curve-label';
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onLabelClick?.();
      });
      this.label = new CSS2DObject(el);
      this.label.center.set(-0.15, 1.3);
      this.root.add(this.label);
    }
  }

  /**
   * Points in original coordinates; `origin` is subtracted for float precision on the GPU.
   * `dashed`: for each edge, drawn dashed (`dash` long dashes and gaps, world units).
   */
  setPoints(points: Vec3[], closed: boolean, origin: Vec3, dashed: boolean[] | null = null, dash = 1): void {
    const dashKey = dashed ? `${dash}:${dashed.map(Number).join('')}` : '';
    if (points === this.points && closed === this.closed && dashKey === this.dashKey && this.geometry) return;
    this.points = points;
    this.closed = closed;
    this.dashKey = dashKey;
    this.geometry?.dispose();
    this.geometry = null;
    for (const g of this.parts) g.dispose();
    this.parts = [];
    this.dash.visible = false;
    const n = points.length + (closed && points.length > 2 ? 1 : 0);
    this.root.visible = points.length >= 2;
    if (points.length < 2) return;
    const flat = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = points[i % points.length];
      flat[3 * i] = p[0] - origin[0];
      flat[3 * i + 1] = p[1] - origin[1];
      flat[3 * i + 2] = p[2] - origin[2];
    }
    const g = new LineGeometry();
    g.setPositions(flat);
    this.geometry = g;
    this.halo.geometry = g;
    this.core.geometry = g;
    this.ghost.geometry = g;
    if (dashed?.some(Boolean)) {
      // the core in two sets of edges: plain and dashed
      const pairs = (on: boolean) => {
        const out: number[] = [];
        for (let i = 0; i + 1 < n; i++) if (!!dashed[i] === on) for (const k of [i, i + 1]) out.push(flat[3 * k], flat[3 * k + 1], flat[3 * k + 2]);
        return out;
      };
      const plain = new LineSegmentsGeometry().setPositions(pairs(false));
      const dashes = new LineSegmentsGeometry().setPositions(pairs(true));
      this.parts = [plain, dashes];
      this.core.geometry = plain;
      this.dash.geometry = dashes;
      this.dash.computeLineDistances();
      const m = this.dash.material as LineMaterial;
      m.dashSize = dash;
      m.gapSize = 0.7 * dash;
      this.dash.visible = true;
    }
    if (this.label) {
      const m = points[midPointIndex(points)];
      this.label.position.set(m[0] - origin[0], m[1] - origin[1], m[2] - origin[2]);
    }
  }

  /** `halo`: how much wider than the core the dark outline is. */
  style(color: string, width: number, ghostOn: boolean, opacity = 1, halo = HALO): void {
    const core = this.core.material as LineMaterial;
    core.color.set(color);
    core.linewidth = width;
    if (core.opacity !== opacity) {
      core.opacity = opacity;
      core.transparent = opacity < 1;
      core.needsUpdate = true;
    }
    const outline = this.halo.material as LineMaterial;
    outline.linewidth = width + halo;
    if (outline.opacity !== opacity) {
      outline.opacity = opacity;
      outline.transparent = opacity < 1;
      outline.needsUpdate = true;
    }
    const ghost = this.ghost.material as LineMaterial;
    ghost.color.set(color);
    ghost.linewidth = width;
    this.ghost.visible = ghostOn;
    const dash = this.dash.material as LineMaterial;
    dash.color.set(color);
    dash.linewidth = width;
    if (dash.opacity !== opacity) {
      dash.opacity = opacity;
      dash.transparent = opacity < 1;
      dash.needsUpdate = true;
    }
  }

  setLabel(text: string | null, color: string, selected: boolean, hovered = false): void {
    if (!this.label) return;
    this.label.visible = text !== null && this.root.visible;
    if (text === null) return;
    const el = this.label.element;
    if (el.textContent !== text) el.textContent = text;
    el.classList.toggle('is-selected', selected);
    el.classList.toggle('is-hover', hovered && !selected);
    el.style.setProperty('--chip', color);
  }

  labelWorld(origin: Vec3): THREE.Vector3 | null {
    if (!this.label || !this.label.visible) return null;
    return this.label.position.clone().add(new THREE.Vector3(origin[0], origin[1], origin[2]));
  }

  dispose(): void {
    this.geometry?.dispose();
    for (const g of this.parts) g.dispose();
    for (const l of [this.halo, this.core, this.dash, this.ghost]) (l.material as LineMaterial).dispose();
    if (this.label) {
      this.label.element.remove();
      this.root.remove(this.label);
    }
  }
}

/**
 * The line (of these, by id) nearest a client position within `maxPx`, in screen space,
 * with its distance in pixels; lines hidden there (behind the surface) are skipped.
 */
export function pickPolylines(
  viewer: Viewer,
  visuals: Iterable<[string, CurveVisual]>,
  clientX: number,
  clientY: number,
  maxPx: number,
  hidden: (p: THREE.Vector3) => boolean = (p) => viewer.isOccluded(p, viewer.diagonal * HIDDEN_BEHIND),
): { id: string; dist: number; point: Vec3 } | null {
  const rect = viewer.renderer.domElement.getBoundingClientRect();
  const cam = viewer.camera;
  const v = new THREE.Vector3();
  const toScreen = (p: Vec3): [number, number, boolean] => {
    v.set(p[0], p[1], p[2]).project(cam);
    return [rect.left + ((v.x + 1) / 2) * rect.width, rect.top + ((1 - v.y) / 2) * rect.height, v.z > -1 && v.z < 1];
  };
  let best: { id: string; dist: number; point: Vec3 } | null = null;
  for (const [id, vis] of visuals) {
    if (!vis.root.visible || vis.points.length < 2) continue;
    const pts = vis.points;
    const n = pts.length + (vis.closed ? 1 : 0);
    let prev = toScreen(pts[0]);
    let local: { dist: number; i: number; t: number } | null = null;
    for (let i = 1; i < n; i++) {
      const cur = toScreen(pts[i % pts.length]);
      if (prev[2] && cur[2]) {
        const { dist, t } = pointSegment2D(clientX, clientY, prev[0], prev[1], cur[0], cur[1]);
        if (dist < (local?.dist ?? maxPx)) local = { dist, i, t };
      }
      prev = cur;
    }
    if (!local || (best && local.dist >= best.dist)) continue;
    const a = pts[local.i - 1];
    const b = pts[local.i % pts.length];
    const p = new THREE.Vector3(a[0] + (b[0] - a[0]) * local.t, a[1] + (b[1] - a[1]) * local.t, a[2] + (b[2] - a[2]) * local.t);
    if (hidden(p)) continue;
    best = { id, dist: local.dist, point: [p.x, p.y, p.z] };
  }
  return best;
}

/** Screen-size round handles for curve anchors, always drawn on top; hidden ones are left out. */
export class AnchorDots {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private world: Vec3[] = [];
  private colors: string[] = [];

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: { size: { value: 10 } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        uniform float size;
        varying vec3 vColor;
        void main() {
          vColor = aColor;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main() {
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float r = length(c);
          if (r > 1.0) discard;
          gl_FragColor = vec4(r > 0.6 ? vec3(0.08, 0.1, 0.1) : vColor, 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.material);
    this.points.renderOrder = 970;
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  set(world: Vec3[], colors: string[]): void {
    this.world = world;
    this.colors = colors;
  }

  get anchors(): Vec3[] {
    return this.world;
  }

  /** Rebuild the drawn dots, leaving out those hidden behind the surface. */
  rebuild(viewer: Viewer, origin: Vec3, pixelRatio: number): boolean[] {
    const visible = this.world.map((p) => !viewer.isOccluded(new THREE.Vector3(p[0], p[1], p[2]), viewer.diagonal * 0.003));
    const n = visible.filter(Boolean).length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const c = new THREE.Color();
    let k = 0;
    this.world.forEach((p, i) => {
      if (!visible[i]) return;
      pos[3 * k] = p[0] - origin[0];
      pos[3 * k + 1] = p[1] - origin[1];
      pos[3 * k + 2] = p[2] - origin[2];
      c.set(this.colors[i] ?? '#ffffff');
      col[3 * k] = c.r;
      col[3 * k + 1] = c.g;
      col[3 * k + 2] = c.b;
      k++;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    this.points.geometry.dispose();
    this.points.geometry = g;
    this.points.visible = n > 0;
    this.material.uniforms.size.value = 10 * pixelRatio;
    return visible;
  }
}

/** An open curve's end as drawn: `which` 0 its start, 1 its end. */
interface DrawnEnd {
  id: string;
  which: 0 | 1;
  point: Vec3;
  color: string;
  joined: boolean;
}

/**
 * The ends of the open curves: screen-size rings as large as the anchor handles, in each curve's colour, drawn on top (those hidden
 * behind the surface are left out). Filled: the end is joined to another curve; hollow: it is not.
 */
export class EndRings {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private world: DrawnEnd[] = [];
  private shown: DrawnEnd[] = [];

  constructor() {
    this.material = new THREE.ShaderMaterial({
      uniforms: { size: { value: 10 }, halo: { value: new THREE.Color(CURVE_COLORS.halo) } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aFilled;
        uniform float size;
        varying vec3 vColor;
        varying float vFilled;
        void main() {
          vColor = aColor;
          vFilled = aFilled;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 halo;
        varying vec3 vColor;
        varying float vFilled;
        void main() {
          vec2 c = gl_PointCoord * 2.0 - 1.0;
          float r = length(c);
          if (r > 1.0) discard;
          // a dark rim outside; hollow: the colour as a ring, a dark rim inside it, and nothing in the middle
          if (r > 0.78) { gl_FragColor = vec4(halo, 1.0); return; }
          if (vFilled > 0.5 || r > 0.5) { gl_FragColor = vec4(vColor, 1.0); return; }
          if (r > 0.34) { gl_FragColor = vec4(halo, 1.0); return; }
          discard;
        }`,
      depthTest: false,
      depthWrite: false,
      transparent: true,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), this.material);
    // under the anchor handles of the selected curve
    this.points.renderOrder = 965;
    this.points.frustumCulled = false;
    this.points.visible = false;
  }

  set(ends: DrawnEnd[]): void {
    this.world = ends;
  }

  /** The ends drawn (not hidden behind the surface). */
  get drawn(): ReadonlyArray<{ id: string; which: 0 | 1; joined: boolean }> {
    return this.shown;
  }

  rebuild(viewer: Viewer, origin: Vec3, pixelRatio: number): void {
    this.shown = this.world.filter((e) => !viewer.isOccluded(new THREE.Vector3(e.point[0], e.point[1], e.point[2]), viewer.diagonal * 0.003));
    const n = this.shown.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const filled = new Float32Array(n);
    const c = new THREE.Color();
    this.shown.forEach((e, k) => {
      pos[3 * k] = e.point[0] - origin[0];
      pos[3 * k + 1] = e.point[1] - origin[1];
      pos[3 * k + 2] = e.point[2] - origin[2];
      c.set(e.color);
      col[3 * k] = c.r;
      col[3 * k + 1] = c.g;
      col[3 * k + 2] = c.b;
      filled[k] = e.joined ? 1 : 0;
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aFilled', new THREE.BufferAttribute(filled, 1));
    this.points.geometry.dispose();
    this.points.geometry = g;
    this.points.visible = n > 0;
    this.material.uniforms.size.value = 10 * pixelRatio;
  }
}

/** Whether each end of an open curve is joined to another curve (start, end), by the curve's id. */
export type CurveEndStates = ReadonlyMap<string, readonly [boolean, boolean]>;

export interface CurveOverride {
  id: string;
  points: Vec3[];
  anchors: Vec3[];
}

/**
 * Draws traced curves, the curve being drawn (committed part + live segment to
 * the cursor) and anchor handles for the selected curve or the drawing.
 */
export class CurveLayer {
  readonly group = new THREE.Group();
  private visuals = new Map<string, CurveVisual>();
  private readonly draft = new CurveVisual(false);
  private readonly live = new CurveVisual(false);
  private readonly dots = new AnchorDots();
  private readonly endRings = new EndRings();
  /** Whether the open curves' ends are joined (null: their rings are not drawn). */
  private endStates: CurveEndStates | null = null;
  private origin: Vec3 = [0, 0, 0];
  private override: CurveOverride | null = null;
  private draftAnchors: Vec3[] | null = null;
  private hotAnchor: number | null = null;
  private dotsVisible: boolean[] = [];
  private last: { state: Readonly<ProjectState>; selected: string | null; display: ArrowDisplay; handles: boolean } | null = null;
  onLabelClick: (id: string) => void = () => {};

  constructor(private readonly viewer: Viewer) {
    this.group.name = 'curves';
    this.draft.root.visible = false;
    this.live.root.visible = false;
    this.group.add(this.draft.root, this.live.root, this.dots.points, this.endRings.points);
    viewer.overlay.add(this.group);
  }

  /** Mesh offset (original coordinates of the scene origin used for geometry). */
  setOrigin(origin: Vec3): void {
    this.origin = [origin[0], origin[1], origin[2]];
    this.group.position.set(origin[0], origin[1], origin[2]);
    this.group.updateMatrixWorld(true);
  }

  /** Draw every curve in this colour (another observer's annotations), instead of by type. */
  fixedColor: string | null = null;
  /** Draw the curves faded (they are not what the current work mode is about). */
  dimmed = false;
  /** The curve another layer draws (by its edge angles): only its label here. */
  drawnElsewhere: string | null = null;
  /** The curve under the select tool's cursor. */
  private hovered: string | null = null;

  /** The curve under the select tool's cursor (an id of another layer, or null: none). */
  setHoverItem(id: string | null): void {
    const own = id !== null && this.visuals.has(id) ? id : null;
    if (own === this.hovered) return;
    this.hovered = own;
    this.resync();
  }

  /** The curves drawn (for tests). */
  drawnIds(): string[] {
    return [...this.visuals.keys()];
  }

  sync(state: Readonly<ProjectState>, selected: string | null, display: ArrowDisplay, showHandles: boolean): void {
    this.last = { state, selected, display, handles: showHandles };
    const seen = new Set<string>();
    for (const c of state.curves) {
      seen.add(c.id);
      let v = this.visuals.get(c.id);
      if (!v) {
        const id = c.id;
        v = new CurveVisual(true, () => this.onLabelClick(id));
        this.visuals.set(c.id, v);
        this.group.add(v.root);
      }
      const isSel = c.id === selected;
      const isHov = !isSel && c.id === this.hovered;
      const dragged = this.override?.id === c.id;
      const pts = dragged ? this.override!.points : c.points;
      // the stretch filled in by "Complete loop" (not while an anchor is dragged)
      v.setPoints(pts, c.closed, this.origin, dragged ? null : autoEdges(c), this.viewer.diagonal * 0.012);
      const color = isSel ? CURVE_COLORS.selected : this.fixedColor ?? curveColor(c);
      const dim = this.dimmed && !isSel;
      v.style(color, isSel ? WIDTH_SELECTED : isHov ? WIDTH_HOVER : WIDTH, display.showHidden && !dim, dim ? 0.3 : 1);
      v.setLabel(display.labels ? c.label : null, color, isSel, isHov);
      v.lines.visible = c.id !== this.drawnElsewhere;
    }
    for (const [id, v] of this.visuals) {
      if (!seen.has(id)) {
        v.dispose();
        this.group.remove(v.root);
        this.visuals.delete(id);
      }
    }
    this.updateDots();
    this.updateEnds();
    this.viewer.requestRender();
  }

  /** Draw the open curves' ends as joined or not (null: not at all; a curve with no state yet has none). */
  setEnds(states: CurveEndStates | null): void {
    this.endStates = states;
    this.updateEnds();
    this.viewer.requestRender();
  }

  /** The ends drawn, and whether each is joined (for tests). */
  drawnEnds(): ReadonlyArray<{ id: string; which: 0 | 1; joined: boolean }> {
    return this.endRings.drawn.map(({ id, which, joined }) => ({ id, which, joined }));
  }

  private updateEnds(): void {
    const states = this.endStates;
    const last = this.last;
    const ends: Parameters<EndRings['set']>[0] = [];
    if (states && last) {
      for (const c of last.state.curves) {
        const st = states.get(c.id);
        // a curve drawn by another layer, or one being dragged, has none for now
        if (!st || c.closed || c.points.length < 2 || c.id === this.drawnElsewhere || this.override?.id === c.id) continue;
        const color = c.id === last.selected ? CURVE_COLORS.selected : this.fixedColor ?? curveColor(c);
        ends.push({ id: c.id, which: 0, point: c.points[0], color, joined: st[0] }, { id: c.id, which: 1, point: c.points[c.points.length - 1], color, joined: st[1] });
      }
    }
    this.endRings.set(ends);
    this.endRings.rebuild(this.viewer, this.origin, this.viewer.renderer.getPixelRatio());
  }

  resync(): void {
    if (this.last) this.sync(this.last.state, this.last.selected, this.last.display, this.last.handles);
  }

  /** Temporary geometry for a curve while one of its anchors is dragged. */
  setOverride(o: CurveOverride | null): void {
    this.override = o;
    this.resync();
  }

  /** The curve being drawn: committed part and its anchors (null clears). */
  setDraft(points: Vec3[] | null, anchors: Vec3[] | null): void {
    this.draftAnchors = anchors && anchors.length ? anchors : null;
    if (points && points.length >= 2) {
      this.draft.setPoints(points, false, this.origin);
      this.draft.style(draftCurveColor(), WIDTH_SELECTED, true);
    } else this.draft.root.visible = false;
    this.updateDots();
    this.viewer.requestRender();
  }

  /** Live segment from the last anchor to the cursor (null hides it). */
  setLive(points: Vec3[] | null): void {
    if (points && points.length >= 2) {
      this.live.setPoints(points, false, this.origin);
      this.live.style(draftCurveColor(), WIDTH, true, 0.75);
    } else this.live.root.visible = false;
    this.viewer.requestRender();
  }

  /** Highlight one anchor handle (index into the shown anchors), or none. */
  highlightAnchor(i: number | null): void {
    if (i === this.hotAnchor) return;
    this.hotAnchor = i;
    this.updateDots();
    this.viewer.requestRender();
  }

  private handleAnchors(): Vec3[] {
    if (this.draftAnchors) return this.draftAnchors;
    const last = this.last;
    if (!last?.selected || !last.handles) return [];
    const c = last.state.curves.find((x) => x.id === last.selected);
    if (!c) return [];
    return this.override?.id === c.id ? this.override.anchors : c.anchors;
  }

  private updateDots(): void {
    const anchors = this.handleAnchors();
    const colors = anchors.map((_, i) => (i === this.hotAnchor ? HOT_HANDLE : '#ffffff'));
    this.dots.set(anchors, colors);
    this.dotsVisible = this.dots.rebuild(this.viewer, this.origin, this.viewer.renderer.getPixelRatio());
  }

  /** Re-check which handles and labels are hidden behind the surface (after camera moves). */
  updateOcclusion(): void {
    if (this.dots.anchors.length) {
      this.dotsVisible = this.dots.rebuild(this.viewer, this.origin, this.viewer.renderer.getPixelRatio());
    }
    if (this.endStates) this.updateEnds();
    for (const v of this.visuals.values()) {
      const p = v.labelWorld(this.origin);
      if (p) v.label?.element.classList.toggle('is-occluded', this.viewer.isOccluded(p, this.viewer.diagonal * 0.004));
    }
  }

  /** Index of the anchor handle under the cursor. */
  anchorAt(clientX: number, clientY: number, maxPx = 11): number | null {
    const anchors = this.dots.anchors;
    let best: number | null = null;
    let bestD = maxPx;
    anchors.forEach((p, i) => {
      if (!this.dotsVisible[i]) return;
      const s = this.viewer.project(new THREE.Vector3(p[0], p[1], p[2]));
      const d = Math.hypot(s.x - clientX, s.y - clientY);
      if (d <= bestD) {
        bestD = d;
        best = i;
      }
    });
    return best;
  }

  /** Curve under the cursor, in screen space, with its distance in pixels. */
  pickNearest(clientX: number, clientY: number, maxPx = 8): { id: string; dist: number } | null {
    if (!this.group.visible) return null;
    return pickPolylines(this.viewer, this.visuals, clientX, clientY, maxPx);
  }

  /** Of these curves, the one under the cursor, with the point on it. */
  pickAmong(ids: ReadonlySet<string>, clientX: number, clientY: number, maxPx: number): { id: string; dist: number; point: Vec3 } | null {
    if (!this.group.visible) return null;
    return pickPolylines(this.viewer, [...this.visuals].filter(([id]) => ids.has(id)), clientX, clientY, maxPx);
  }

  /** The point of a curve nearest the cursor on the screen, however far (null: it is not in view). */
  nearestPointOn(id: string, clientX: number, clientY: number): Vec3 | null {
    const v = this.visuals.get(id);
    return v ? (pickPolylines(this.viewer, [[id, v]], clientX, clientY, Infinity, () => false)?.point ?? null) : null;
  }

  clearAll(): void {
    for (const v of this.visuals.values()) {
      v.dispose();
      this.group.remove(v.root);
    }
    this.visuals.clear();
    this.override = null;
    this.draftAnchors = null;
    this.hotAnchor = null;
    this.hovered = null;
    this.draft.root.visible = false;
    this.live.root.visible = false;
    this.last = null;
    this.updateDots();
    this.updateEnds();
  }
}
