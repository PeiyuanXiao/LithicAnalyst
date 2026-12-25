import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { fieldByKey, type SpecimenType } from '../core/fields';
import { hasVector, type ProjectState, type Scar, type ScarVector, type Vec3 } from '../core/types';
import { sequenceColors, UNASSIGNED_COLOR } from './sequenceColor';
import type { Viewer } from './viewer';

export type ArrowColorMode = 'uniform' | 'completeness' | 'certainty' | 'direction' | 'sequence';

export interface ArrowDisplay {
  /** Multiplier on the default shaft radius. */
  /** Display-only lift of the endpoints along the surface normal, as a fraction of the model diagonal. */
  lift: number;
  /** Draw arrows hidden behind the surface as faint ghosts. */
  showHidden: boolean;
  labels: boolean;
  colorMode: ArrowColorMode;
}

export const DEFAULT_ARROW_DISPLAY: ArrowDisplay = {
  lift: 0.004,
  showHidden: true,
  labels: true,
  colorMode: 'uniform',
};

const UNIFORM = '#e0287d';

/** Yellow (`selected`) means selected and nothing else: an arrow being drawn has the single-colour mode's colour. */
export const ARROW_COLORS = {
  uniform: UNIFORM,
  selected: '#ffc61a',
  draft: UNIFORM,
  /** The flake's technological axis. */
  axis: '#2563c9',
  palette: ['#1f9e89', '#3a7fd5', '#7b5cd6', '#c8611f', '#d6336c', '#8a8f98'],
};

/** A handle under the cursor (dark, so it is not taken for a selection). */
export const HOT_HANDLE = '#141a18';

const UP = new THREE.Vector3(0, 1, 0);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 14, 1, false).translate(0, 0.5, 0);
const CONE = new THREE.ConeGeometry(1, 1, 20).translate(0, 0.5, 0);
const SPHERE = new THREE.SphereGeometry(1, 18, 12);
const RING = new THREE.RingGeometry(0.55, 1, 40);
const DOT = new THREE.CircleGeometry(0.18, 20);

const solidCache = new Map<string, THREE.MeshStandardMaterial>();
const ghostCache = new Map<string, THREE.MeshBasicMaterial>();

function solidMaterial(color: string): THREE.MeshStandardMaterial {
  let m = solidCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.42,
      metalness: 0,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.28,
    });
    solidCache.set(color, m);
  }
  return m;
}

const dimCache = new Map<string, THREE.MeshBasicMaterial>();

/** Faded arrows (annotations in the measure mode). */
function dimMaterial(color: string): THREE.MeshBasicMaterial {
  let m = dimCache.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false });
    dimCache.set(color, m);
  }
  return m;
}

function ghostMaterial(color: string): THREE.MeshBasicMaterial {
  let m = ghostCache.get(color);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthTest: false, depthWrite: false });
    ghostCache.set(color, m);
  }
  return m;
}

/** One arrow: shaft + head + tail bead, a ghost copy, and a label. */
class ArrowVisual {
  readonly root = new THREE.Group();
  private readonly solid = new THREE.Group();
  private readonly ghost = new THREE.Group();
  private readonly parts: THREE.Mesh[];
  private readonly ghostParts: THREE.Mesh[];
  label: CSS2DObject | null = null;
  shownStart = new THREE.Vector3();
  shownEnd = new THREE.Vector3();
  /** The two ends on the surface, from which the arrow is lifted. */
  ends: readonly [Vec3, Vec3] = [[0, 0, 0], [0, 0, 0]];
  radius = 1;

  constructor(withLabel: boolean, onLabelClick?: () => void) {
    this.parts = [new THREE.Mesh(CYL), new THREE.Mesh(CONE), new THREE.Mesh(SPHERE)];
    this.ghostParts = [new THREE.Mesh(CYL), new THREE.Mesh(CONE), new THREE.Mesh(SPHERE)];
    for (const g of this.ghostParts) g.renderOrder = 900;
    this.solid.add(...this.parts);
    this.ghost.add(...this.ghostParts);
    this.root.add(this.solid, this.ghost);
    if (withLabel) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'arrow-label';
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onLabelClick?.();
      });
      this.label = new CSS2DObject(el);
      this.label.center.set(1.15, 1.25);
    }
  }

  update(
    start: THREE.Vector3,
    end: THREE.Vector3,
    startNormal: THREE.Vector3,
    radius: number,
    color: string,
    ghostOn: boolean,
    labelText: string | null,
    selected: boolean,
    dim = false,
    hovered = false,
  ): void {
    this.shownStart.copy(start);
    this.shownEnd.copy(end);
    this.radius = radius;
    const dir = end.clone().sub(start);
    const L = dir.length();
    this.root.visible = L > 0;
    if (L === 0) return;
    this.root.position.copy(start);
    this.root.quaternion.setFromUnitVectors(UP, dir.divideScalar(L));
    const headLen = Math.min(0.42 * L, 8.5 * radius);
    const headR = 2.6 * radius;
    const set = (meshes: THREE.Mesh[]) => {
      meshes[0].scale.set(radius, Math.max(L - headLen, 1e-6), radius);
      meshes[1].position.set(0, L - headLen, 0);
      meshes[1].scale.set(headR, headLen, headR);
      meshes[2].scale.setScalar(1.6 * radius);
    };
    set(this.parts);
    set(this.ghostParts);
    const sm = dim ? dimMaterial(color) : solidMaterial(color);
    const gm = ghostMaterial(color);
    for (const p of this.parts) p.material = sm;
    for (const p of this.ghostParts) p.material = gm;
    this.ghost.visible = ghostOn && !dim;
    if (this.label) {
      this.label.visible = labelText !== null;
      if (labelText !== null) {
        const el = this.label.element;
        if (el.textContent !== labelText) el.textContent = labelText;
        el.classList.toggle('is-selected', selected);
        el.classList.toggle('is-hover', hovered && !selected);
        el.style.setProperty('--chip', color);
        // anchor slightly above the tail, in world space (root is rotated, so place it on the scene)
        const anchor = start.clone().addScaledVector(startNormal, radius * 3);
        this.label.position.copy(anchor).sub(this.root.position).applyQuaternion(this.root.quaternion.clone().invert());
      }
    }
  }

  setLabelOccluded(occluded: boolean): void {
    this.label?.element.classList.toggle('is-occluded', occluded);
  }

  attachLabel(): void {
    if (this.label && this.label.parent !== this.root) this.root.add(this.label);
  }

  dispose(): void {
    if (this.label) {
      this.label.element.remove();
      this.root.remove(this.label);
    }
  }
}

export interface EndpointOverride {
  id: string;
  which: 'start' | 'end';
  point: Vec3;
  normal: Vec3;
}

const toV = (v: Vec3) => new THREE.Vector3(v[0], v[1], v[2]);

function hsl(h: number, s: number, l: number): string {
  return `#${new THREE.Color().setHSL(h, s, l, THREE.SRGBColorSpace).getHexString(THREE.SRGBColorSpace)}`;
}

/** `sequences`: scar id → sequence colour (for the `sequence` mode; see sequenceColors). */
/** What arrows can be coloured by on this type of specimen: a generic specimen's have no attributes and no sequences. */
export const arrowColorModeOf = (mode: ArrowColorMode, type: SpecimenType): ArrowColorMode => (type === 'generic' && mode !== 'direction' ? 'uniform' : mode);

export function arrowColor(a: Scar, mode: ArrowColorMode, sequences: Map<string, string> | null = null): string {
  if (mode === 'sequence') return sequences?.get(a.id) ?? UNASSIGNED_COLOR;
  if (mode === 'completeness' || mode === 'certainty') {
    const field = fieldByKey(mode);
    const i = field?.options?.findIndex((o) => o.value === a.attributes[mode]) ?? -1;
    return i >= 0 ? ARROW_COLORS.palette[i % ARROW_COLORS.palette.length] : ARROW_COLORS.palette[5];
  }
  if (mode === 'direction' && a.vector) {
    // hue from the azimuth in the file's XY plane, lightness from the Z component
    const { start, end } = a.vector;
    const d: Vec3 = [end[0] - start[0], end[1] - start[1], end[2] - start[2]];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const az = (Math.atan2(d[1], d[0]) / (2 * Math.PI) + 1) % 1;
    return hsl(az, 0.78, 0.5 + 0.18 * (d[2] / len));
  }
  return ARROW_COLORS.uniform;
}

/** Draws the direction arrows of all scars, the drawing preview, the hover marker and endpoint handles. */
export class ArrowLayer {
  readonly group = new THREE.Group();
  private visuals = new Map<string, ArrowVisual>();
  private preview = new ArrowVisual(false);
  private hover = new THREE.Group();
  private handles: [THREE.Mesh, THREE.Mesh];
  private handleMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.95 });
  private handleHotMat = new THREE.MeshBasicMaterial({ color: HOT_HANDLE, depthTest: false, transparent: true, opacity: 1 });
  /** An end the model covers from here: it cannot be taken hold of. */
  private handleCoveredMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.35 });
  /** The end under the cursor. */
  private hotHandle: 'start' | 'end' | null = null;
  private readonly hoverDot: THREE.MeshBasicMaterial;
  /** The arrow under the cursor of the select tool (drawn a little thicker). */
  private hovered: string | null = null;
  private override: EndpointOverride | null = null;
  private last: { state: Readonly<ProjectState>; selected: string | null; display: ArrowDisplay; handles: boolean } | null = null;
  private highlight: { ids: ReadonlySet<string>; color: string } | null = null;
  /** Draw every arrow in this colour (another observer's annotations), instead of the colour mode. */
  fixedColor: string | null = null;
  /** Draw the arrows faded (they are not what the current work mode is about). */
  dimmed = false;
  /** Draw these scars' arrows faded (e.g. scars in no sequence while sequences are being made), from the next sync. */
  faded: ReadonlySet<string> | null = null;
  /** The flake's technological axis, drawn and handled as an arrow of its own colour, from the next sync. */
  axis: { id: string; label: string; vector: ScarVector } | null = null;
  onLabelClick: (id: string) => void = () => {};

  constructor(private readonly viewer: Viewer) {
    this.group.name = 'arrows';
    this.preview.root.visible = false;
    this.group.add(this.preview.root);

    const ringMat = new THREE.MeshBasicMaterial({ color: '#ffffff', depthTest: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide });
    this.hoverDot = new THREE.MeshBasicMaterial({ color: ARROW_COLORS.draft, depthTest: false, transparent: true, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(RING, ringMat);
    const dot = new THREE.Mesh(DOT, this.hoverDot);
    ring.renderOrder = dot.renderOrder = 950;
    this.hover.add(ring, dot);
    this.hover.visible = false;
    this.group.add(this.hover);

    this.handles = [new THREE.Mesh(SPHERE, this.handleMat), new THREE.Mesh(SPHERE, this.handleMat)];
    for (const h of this.handles) {
      h.renderOrder = 960;
      h.visible = false;
      this.group.add(h);
    }
    viewer.overlay.add(this.group);
  }

  get radius(): number {
    return this.viewer.diagonal * 0.0028;
  }

  private liftDistance(display: ArrowDisplay): number {
    return this.viewer.diagonal * display.lift;
  }

  /** Re-draw from project state. Cheap enough to call on every change. */
  sync(state: Readonly<ProjectState>, selected: string | null, display: ArrowDisplay, showHandles: boolean): void {
    this.last = { state, selected, display, handles: showHandles };
    const seen = new Set<string>();
    const radius = this.viewer.diagonal * 0.0028;
    const lift = this.liftDistance(display);
    const seq = display.colorMode === 'sequence' ? sequenceColors(state.sequences) : null;
    const hl = this.highlight;
    const items: Array<{ id: string; label: string; vector: ScarVector; scar: Scar | null }> = state.scars.filter(hasVector).map((s) => ({ id: s.id, label: s.label, vector: s.vector, scar: s }));
    if (this.axis) items.push({ ...this.axis, scar: null });
    for (const a of items) {
      seen.add(a.id);
      let v = this.visuals.get(a.id);
      if (!v) {
        const id = a.id;
        v = new ArrowVisual(true, () => this.onLabelClick(id));
        v.attachLabel();
        this.visuals.set(a.id, v);
        this.group.add(v.root);
      }
      let { start, end, startNormal: sn, endNormal: en } = a.vector;
      if (this.override && this.override.id === a.id) {
        if (this.override.which === 'start') {
          start = this.override.point;
          sn = this.override.normal;
        } else {
          end = this.override.point;
          en = this.override.normal;
        }
      }
      const s = toV(start).addScaledVector(toV(sn), lift);
      const e = toV(end).addScaledVector(toV(en), lift);
      const isSel = a.id === selected;
      const isHl = !isSel && !!hl?.ids.has(a.id);
      // hovered: between the normal and the selected thickness
      const isHov = !isSel && !isHl && a.id === this.hovered;
      const color = isSel ? ARROW_COLORS.selected : isHl ? hl!.color : this.fixedColor ?? (a.scar ? arrowColor(a.scar, display.colorMode, seq) : ARROW_COLORS.axis);
      const r = isSel || isHl ? radius * 1.15 : isHov ? radius * 1.08 : radius;
      const faded = !isSel && (this.dimmed || (!isHl && !!this.faded?.has(a.id)));
      v.update(s, e, toV(sn), r, color, display.showHidden, display.labels ? a.label : null, isSel, faded, isHov);
      v.ends = [start, end];
    }
    for (const [id, v] of this.visuals) {
      if (!seen.has(id)) {
        v.dispose();
        this.group.remove(v.root);
        this.visuals.delete(id);
      }
    }
    this.hotHandle = null;
    this.updateHandles();
    this.viewer.requestRender();
  }

  resync(): void {
    if (this.last) this.sync(this.last.state, this.last.selected, this.last.display, this.last.handles);
  }

  /** The scars whose arrows are drawn (for tests; not the technological axis). */
  drawnIds(): string[] {
    return [...this.visuals.keys()].filter((id) => id !== this.axis?.id);
  }

  /** The arrow under the select tool's cursor (an id of another layer, or null: none). */
  setHoverItem(id: string | null): void {
    const own = id !== null && this.visuals.has(id) ? id : null;
    if (own === this.hovered) return;
    this.hovered = own;
    this.resync();
  }

  /** Draw these scars' arrows in `color` (e.g. scars involved in a problem), from the next sync; null for none. */
  setHighlight(h: { ids: ReadonlySet<string>; color: string } | null): void {
    this.highlight = h;
  }

  /** Where an end being dragged is shown. */
  get endpointOverride(): EndpointOverride | null {
    return this.override;
  }

  setEndpointOverride(o: EndpointOverride | null): void {
    this.override = o;
    this.resync();
  }

  private updateHandles(): void {
    const last = this.last;
    const v = last && last.selected && last.handles ? this.visuals.get(last.selected) : undefined;
    const r = (last ? this.viewer.diagonal * 0.0028 : 1) * 2.4;
    this.handles.forEach((h, i) => {
      h.visible = !!v;
      if (!v) return;
      h.position.copy(i === 0 ? v.shownStart : v.shownEnd);
      h.scale.setScalar(r);
      h.material = this.hotHandle === (i === 0 ? 'start' : 'end') ? this.handleHotMat : this.viewer.covers(v.ends[i]) ? this.handleCoveredMat : this.handleMat;
    });
  }

  highlightHandle(which: 'start' | 'end' | null): void {
    this.hotHandle = which;
    this.updateHandles();
    this.viewer.requestRender();
  }

  /** How strongly the two handles are drawn (for tests; null: there are none). */
  handleOpacity(): [number, number] | null {
    return this.handles[0].visible ? (this.handles.map((h) => (h.material as THREE.MeshBasicMaterial).opacity) as [number, number]) : null;
  }

  setPreview(start: Vec3, end: Vec3, startNormal: Vec3, endNormal: Vec3): void {
    const display = this.last?.display ?? DEFAULT_ARROW_DISPLAY;
    const lift = this.liftDistance(display);
    const s = toV(start).addScaledVector(toV(startNormal), lift);
    const e = toV(end).addScaledVector(toV(endNormal), lift);
    this.preview.update(s, e, toV(startNormal), this.radius * 1.1, ARROW_COLORS.draft, true, null, false);
    this.preview.root.visible = s.distanceTo(e) > 0;
    this.viewer.requestRender();
  }

  clearPreview(): void {
    if (this.preview.root.visible) {
      this.preview.root.visible = false;
      this.viewer.requestRender();
    }
  }

  /** The marker under the cursor of a drawing tool, in that tool's colour. */
  setHover(point: THREE.Vector3 | null, normal?: THREE.Vector3, color: string = ARROW_COLORS.draft): void {
    if (!point || !normal) {
      if (this.hover.visible) {
        this.hover.visible = false;
        this.viewer.requestRender();
      }
      return;
    }
    this.hoverDot.color.set(color);
    const size = this.viewer.diagonal * 0.0065;
    this.hover.position.copy(point).addScaledVector(normal, this.viewer.diagonal * 0.0008);
    this.hover.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    this.hover.scale.setScalar(size);
    this.hover.visible = true;
    this.viewer.requestRender();
  }

  /** Arrow under the cursor, in screen space (forgiving for thin shafts). */
  pickAt(clientX: number, clientY: number, maxPx = 9): string | null {
    return this.pickNearest(clientX, clientY, maxPx)?.id ?? null;
  }

  /** Arrow under the cursor with its distance in pixels. */
  pickNearest(clientX: number, clientY: number, maxPx = 9): { id: string; dist: number } | null {
    if (!this.group.visible) return null;
    let best: string | null = null;
    let bestD = maxPx;
    for (const [id, v] of this.visuals) {
      if (!v.root.visible) continue;
      const s = this.viewer.project(v.shownStart);
      const e = this.viewer.project(v.shownEnd);
      if (!s.visible && !e.visible) continue;
      const { dist, t } = pointSegment2D(clientX, clientY, s.x, s.y, e.x, e.y);
      if (dist >= bestD) continue;
      const p = v.shownStart.clone().lerp(v.shownEnd, t);
      if (this.viewer.isOccluded(p, v.radius * 6)) continue;
      best = id;
      bestD = dist;
    }
    return best ? { id: best, dist: bestD } : null;
  }

  /** Endpoint handle of the selected arrow under the cursor (an end the model covers from here is none). */
  handleAt(clientX: number, clientY: number): 'start' | 'end' | null {
    const last = this.last;
    return last?.selected && last.handles ? this.endAt(this.visuals.get(last.selected), clientX, clientY) : null;
  }

  /** An end of the technological axis under the cursor, selected or not. */
  axisHandleAt(clientX: number, clientY: number): 'start' | 'end' | null {
    const v = this.axis ? this.visuals.get(this.axis.id) : undefined;
    return v?.root.visible ? this.endAt(v, clientX, clientY) : null;
  }

  private endAt(v: ArrowVisual | undefined, clientX: number, clientY: number, maxPx = 13): 'start' | 'end' | null {
    if (!v) return null;
    const ends = (['start', 'end'] as const)
      .map((which, i) => {
        const s = this.viewer.project(which === 'start' ? v.shownStart : v.shownEnd);
        return { which, point: v.ends[i], d: s.visible ? Math.hypot(clientX - s.x, clientY - s.y) : Infinity };
      })
      .filter((e) => e.d <= maxPx)
      .sort((a, b) => a.d - b.d);
    return ends.find((e) => !this.viewer.covers(e.point))?.which ?? null;
  }

  /** Fade what is hidden behind the surface: labels by their anchor, and the selected arrow's ends. */
  updateOcclusion(): void {
    this.updateHandles();
    for (const v of this.visuals.values()) {
      if (!v.label || !v.label.visible) continue;
      const p = v.label.getWorldPosition(new THREE.Vector3());
      v.setLabelOccluded(this.viewer.isOccluded(p, v.radius * 4));
    }
  }

  clearAll(): void {
    for (const v of this.visuals.values()) {
      v.dispose();
      this.group.remove(v.root);
    }
    this.visuals.clear();
    this.override = null;
    this.hovered = null;
    this.clearPreview();
    this.setHover(null);
    this.last = null;
    this.updateHandles();
  }
}

export function pointSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): { dist: number; t: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { dist: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), t };
}
