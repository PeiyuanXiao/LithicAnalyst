import * as THREE from 'three';
import type { CurveRails } from '../compute/curveFollow';
import type { SnapMode } from '../compute/surfacePath';
import { addCurve, addCurveOfType } from '../core/actions';
import { assembleCurve } from '../core/curveGeometry';
import { FACE_OUTLINE } from '../core/fields';
import type { Vec3 } from '../core/types';
import { draftCurveColor } from '../render/curveLayer';
import type { SurfaceHit } from '../render/viewer';
import type { HitProvider, Tool, ToolContext } from './tool';

const CLICK_PX = 4;
/** Clicks snap to a ridge or valley within this many screen pixels. */
export const SNAP_PX = 12;
/** A click this close to the first point closes the curve. */
const CLOSE_PX = 11;
/** A point this close to an existing curve lands on it (T-junctions close regions). */
const CURVE_SNAP_PX = 10;
/** Vertices settled per pointer move while the live segment is computed. */
const FRAME_BUDGET = 150_000;

interface Anchor {
  v: number;
  p: Vec3;
}

interface Target extends Anchor {
  closing: boolean;
}

const vec = (p: Vec3) => new THREE.Vector3(p[0], p[1], p[2]);

/**
 * Trace a curve on the surface: each click adds a point (snapped onto the
 * nearest ridge or valley), and the stretch between points follows that
 * feature, or a curve there already is where it runs along one. Double-click, Enter or Esc finishes (a single point is dropped);
 * clicking the first point closes the curve; Backspace removes the last
 * point; holding Shift places points without snapping. Dragging still turns
 * the view.
 */
export class DrawCurveTool implements Tool {
  readonly id = 'curve';
  private anchors: Anchor[] = [];
  private segments: Vec3[][] = [];
  private down: { x: number; y: number } | null = null;
  private pointer: { x: number; y: number; shift: boolean } | null = null;
  private target: Target | null = null;
  private busy = false;
  /** Clicks made while one was being placed (the snap getting ready): placed after it, in order. */
  private queued: Array<{ h: SurfaceHit | null; shift: boolean; x: number; y: number }> = [];
  private searchMode: SnapMode | null = null;
  private searchCost: Float32Array | null | undefined = undefined;
  private raf = 0;

  constructor(private readonly ctx: ToolContext) {}

  get drawing(): boolean {
    return this.anchors.length > 0;
  }

  /** Points placed so far on the curve being drawn (original coordinates). */
  draftPoints(): Vec3[] {
    return this.anchors.map((a) => a.p);
  }

  activate(): void {
    this.reset();
    void this.ctx.snap()?.prepare(this.ctx.snapMode());
  }

  deactivate(): void {
    if (this.anchors.length >= 2) this.finish(false);
    else this.reset();
    this.ctx.arrows.setHover(null);
  }

  private reset(): void {
    this.queued = [];
    this.anchors = [];
    this.segments = [];
    this.target = null;
    this.searchMode = null;
    this.searchCost = undefined;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ctx.curves.setDraft(null, null);
    this.ctx.curves.setLive(null);
    this.ctx.curves.highlightAnchor(null);
  }

  private mode(shift: boolean): SnapMode {
    return shift ? 'off' : this.ctx.snapMode();
  }

  pointerDown(e: PointerEvent): boolean {
    this.down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    return false; // dragging keeps turning the view
  }

  pointerMove(e: PointerEvent, hit: HitProvider): void {
    this.pointer = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
    if (e.buttons !== 0) {
      // the view is being turned
      this.ctx.arrows.setHover(null);
      this.ctx.curves.setLive(null);
      return;
    }
    this.updateTarget(hit());
  }

  pointerUp(e: PointerEvent, hit: HitProvider): void {
    const d = this.down;
    this.down = null;
    if (e.button !== 0 || !d) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_PX) {
      this.pointer = { x: e.clientX, y: e.clientY, shift: e.shiftKey };
      this.updateTarget(hit());
      return;
    }
    void this.click(hit(), e.shiftKey, e.clientX, e.clientY);
  }

  doubleClick(_e: MouseEvent, hit: HitProvider): void {
    if (this.anchors.length >= 2) {
      this.finish(false);
      return;
    }
    // Not drawing: as in select mode, set the rotation centre (and drop the point the first click made).
    this.reset();
    this.ctx.changed();
    const h = hit();
    if (h) this.ctx.viewer.setRotationCenter(h.point);
  }

  /** Re-evaluate the point under the cursor (snap mode, modifier or curvature scale changed). */
  refresh(): void {
    const p = this.pointer;
    if (!p) return;
    this.updateTarget(this.ctx.viewer.pickSurface(p.x, p.y));
  }

  modifiersChanged(e: KeyboardEvent): void {
    if (!this.pointer || this.pointer.shift === e.shiftKey) return;
    this.pointer.shift = e.shiftKey;
    this.refresh();
  }

  private viewNormal(n: Vec3, p: Vec3): THREE.Vector3 {
    const nv = vec(n);
    if (nv.dot(this.ctx.viewer.camera.position.clone().sub(vec(p))) < 0) nv.negate();
    return nv;
  }

  /** The point a click at (x, y) places: the first point (closing), a point of an existing curve near it, else where it hit the surface (`h`; null: missed it). */
  private resolveTarget(h: SurfaceHit | null, mode: SnapMode, x: number, y: number): Target | null {
    const snap = this.ctx.snap();
    if (!snap) return null;
    if (this.anchors.length >= 3) {
      const first = this.anchors[0];
      const s = this.ctx.viewer.project(vec(first.p));
      if (Math.hypot(s.x - x, s.y - y) <= CLOSE_PX) return { ...first, closing: true };
    }
    if (mode !== 'off') {
      const onCurve = this.onExistingCurve(x, y);
      if (onCurve !== null) return { v: onCurve, p: snap.point(onCurve), closing: false };
    }
    // (an existing curve along the outline is taken even where the ray just misses the model)
    if (!h) return null;
    const v0 = snap.vertexOfHit(h);
    if (mode === 'off') return { v: v0, p: snap.point(v0), closing: false };
    const v1 = snap.snap(v0, this.ctx.viewer.worldPerPixel(h.point) * SNAP_PX, mode);
    // as near a curve as a line goes on it: on it
    const near = this.ctx.rails()?.nearest(snap.point(v1));
    const v = near ? snap.nearestVertex(near) : v1;
    return { v, p: snap.point(v), closing: false };
  }

  /** The curves the line goes on where it runs along them (none while it keeps to nothing). */
  private rails(mode: SnapMode): CurveRails | null {
    return mode === 'off' ? null : this.ctx.rails();
  }

  /** The mesh vertex under the nearest point of an existing curve near (x, y), if any (not of the outline of a core's face, which no line goes on). */
  private onExistingCurve(x: number, y: number): number | null {
    const snap = this.ctx.snap();
    const near = this.ctx.curves.pickAmong(new Set(this.ctx.store.state.curves.flatMap((c) => (c.attributes.type === FACE_OUTLINE ? [] : [c.id]))), x, y, CURVE_SNAP_PX);
    const c = near ? this.ctx.store.curve(near.id) : undefined;
    if (!snap || !c) return null;
    let best: Vec3 | null = null;
    let bd = Infinity;
    for (const p of c.points) {
      const s = this.ctx.viewer.project(vec(p));
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best && bd <= CURVE_SNAP_PX * 1.5 ? snap.nearestVertex(best) : null;
  }

  private updateTarget(h: SurfaceHit | null): void {
    const snap = this.ctx.snap();
    const ptr = this.pointer;
    // off the model but on a curve along its outline: that curve's point
    const offModel = !h && snap && ptr && snap.ready(this.mode(ptr.shift)) ? this.resolveTarget(null, this.mode(ptr.shift), ptr.x, ptr.y) : null;
    if (offModel && snap) {
      this.target = offModel;
      this.ctx.curves.highlightAnchor(offModel.closing ? 0 : null);
      this.ctx.arrows.setHover(vec(offModel.p), this.viewNormal(snap.normal(offModel.v), offModel.p), draftCurveColor());
      this.updateLive();
      return;
    }
    if (!h || !snap || !ptr) {
      this.target = null;
      this.ctx.arrows.setHover(null);
      this.ctx.curves.setLive(null);
      this.ctx.curves.highlightAnchor(null);
      return;
    }
    const mode = this.mode(ptr.shift);
    if (!snap.ready(mode)) {
      this.ctx.arrows.setHover(h.point, h.normal, draftCurveColor());
      void snap.prepare(mode).then((ok) => {
        if (ok) this.refresh();
      });
      return;
    }
    this.target = this.resolveTarget(h, mode, ptr.x, ptr.y);
    if (!this.target) return;
    // a click here would close the curve: light up its first point
    this.ctx.curves.highlightAnchor(this.target.closing ? 0 : null);
    this.ctx.arrows.setHover(vec(this.target.p), this.viewNormal(snap.normal(this.target.v), this.target.p), draftCurveColor());
    this.updateLive();
  }

  /** The search from the last point, restarted when the point or the snap mode changes. */
  private ensureSearch() {
    const snap = this.ctx.snap();
    const last = this.anchors[this.anchors.length - 1];
    if (!snap || !last) return null;
    const mode = this.mode(this.pointer?.shift ?? false);
    if (!snap.ready(mode)) return null;
    const search = snap.search(0);
    if (!search) return null;
    const cost = snap.cost(mode);
    if (search.seed !== last.v || this.searchMode !== mode || this.searchCost !== cost) {
      search.start(last.v, cost);
      this.searchMode = mode;
      this.searchCost = cost;
    }
    return search;
  }

  private updateLive(): void {
    const last = this.anchors[this.anchors.length - 1];
    const t = this.target;
    const search = last && t ? this.ensureSearch() : null;
    if (!last || !t || !search) {
      this.ctx.curves.setLive(null);
      return;
    }
    if (search.reach(t.v, FRAME_BUDGET)) {
      const mode = this.searchMode ?? this.ctx.snapMode();
      this.ctx.curves.setLive(this.ctx.snap()!.line(search.path(t.v)!, mode, false, this.rails(mode)));
    } else if (search.unreachable(t.v)) {
      this.ctx.curves.setLive(null);
    } else {
      // far away on a big mesh: keep expanding over the next frames
      this.ctx.curves.setLive([last.p, t.p]);
      if (!this.raf)
        this.raf = requestAnimationFrame(() => {
          this.raf = 0;
          this.updateLive();
        });
    }
  }

  /** A click: placed now, or after the one being placed (none is dropped unsaid). */
  private async click(h: SurfaceHit | null, shift: boolean, x: number, y: number): Promise<void> {
    if (this.busy) {
      this.queued.push({ h, shift, x, y });
      return;
    }
    this.busy = true;
    try {
      await this.place(h, shift, x, y);
      for (let q = this.queued.shift(); q; q = this.queued.shift()) await this.place(q.h, q.shift, q.x, q.y);
    } finally {
      this.busy = false;
    }
  }

  private async place(h: SurfaceHit | null, shift: boolean, x: number, y: number): Promise<void> {
    const snap = this.ctx.snap();
    if (!snap) return;
    this.pointer = { x, y, shift };
    const mode = this.mode(shift);
    if (!(await snap.prepare(mode)) || snap !== this.ctx.snap()) {
      this.ctx.notify('toast.curveNotReady', 'warn');
      return;
    }
    const t = this.resolveTarget(h, mode, x, y);
    if (!t) {
      // off the model and off any curve: said when it was aimed at the model (drawing, or next to its outline)
      if (this.anchors.length || this.nearModel(x, y)) this.ctx.notify('toast.curveMissed', 'warn');
      return;
    }
    if (this.anchors.length === 0) {
      this.ctx.selection.set(null);
      this.anchors.push({ v: t.v, p: t.p });
      this.ctx.changed();
    } else {
      const last = this.anchors[this.anchors.length - 1];
      // (the second click of a double click: it finishes the curve)
      if (t.v === last.v) return;
      const search = this.ensureSearch();
      if (!search) {
        this.ctx.notify('toast.curveNotReady', 'warn');
        return;
      }
      if (!search.reach(t.v)) {
        this.ctx.notify('toast.curveUnreachable', 'warn');
        return;
      }
      this.segments.push(snap.line(search.path(t.v)!, this.searchMode ?? mode, true, this.rails(this.searchMode ?? mode)));
      if (t.closing) {
        this.finish(true);
        return;
      }
      this.anchors.push({ v: t.v, p: t.p });
    }
    this.showDraft();
    this.target = t;
    this.updateLive();
  }

  /** The model is within a few pixels of (x, y). */
  private nearModel(x: number, y: number): boolean {
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      if (this.ctx.viewer.pickSurface(x + CURVE_SNAP_PX * Math.cos(a), y + CURVE_SNAP_PX * Math.sin(a))) return true;
    }
    return false;
  }

  private showDraft(): void {
    const pts = this.segments.length ? assembleCurve(this.segments, false).points : null;
    this.ctx.curves.setDraft(pts, this.anchors.map((a) => a.p));
  }

  private finish(closed: boolean): boolean {
    if (this.anchors.length < 2) {
      this.reset();
      this.ctx.changed();
      return false;
    }
    const { points, anchorIndex } = assembleCurve(this.segments, closed);
    const anchors = this.anchors.map((a) => a.p);
    this.reset();
    const type = this.ctx.takeNextCurveType();
    const shape = { anchors, points, anchorIndex, closed };
    const curve = type ? addCurveOfType(this.ctx.store, shape, type) : addCurve(this.ctx.store, shape);
    this.ctx.selection.set(curve.id);
    this.ctx.changed();
    return true;
  }

  undoStep(): boolean {
    if (!this.anchors.length) return false;
    this.anchors.pop();
    this.segments.length = Math.max(0, this.anchors.length - 1);
    if (!this.anchors.length) {
      this.reset();
    } else {
      this.showDraft();
      this.searchMode = null;
      this.refresh();
    }
    this.ctx.changed();
    return true;
  }

  commit(): boolean {
    if (!this.anchors.length) return false;
    this.finish(false);
    return true;
  }

  /** Esc: keep what has been traced (two points or more), drop a lone first point. */
  cancel(): boolean {
    if (!this.anchors.length) return false;
    this.finish(false);
    return true;
  }

  hintKey(): string {
    return '';
  }

  cursor(): string {
    return 'crosshair';
  }
}
