import type { SnapMode } from '../compute/surfacePath';
import { moveEndpoint, moveLandmark, setCurveShape } from '../core/actions';
import { assembleCurve, curveSegments, type CurveShape } from '../core/curveGeometry';
import type { Vec3 } from '../core/types';
import { copy } from '../core/vec';
import type { SurfaceHit } from '../render/viewer';
import { pointVertex } from './drawArrowTool';
import { landmarkTarget } from './landmarkTool';
import { SNAP_PX } from './drawCurveTool';
import { CLICK_PX, Grab } from './grab';
import { SectionDrag } from './sectionDrag';
import type { EdgeEnd, HitProvider, Tool, ToolContext } from './tool';

const DRAG_BUDGET = 400_000;

interface CurveDrag {
  id: string;
  k: number;
  grab: Grab;
  closed: boolean;
  anchors: Vec3[];
  segments: Vec3[][];
  prevK: number;
  nextK: number;
  prevV: number;
  nextV: number;
  mode: SnapMode;
  seeded: boolean;
  shape: CurveShape | null;
  /** Vertex chains of the two retraced stretches (toward the previous / next point), for the final refinement. */
  chains: { prev: Uint32Array | null; next: Uint32Array | null; v: number } | null;
}

/**
 * Select arrows, curves, landmarks, measurements and sections, drag arrow endpoints, curve
 * points (the neighbouring stretches are traced again), landmarks and the selected section (by its
 * handles, in SectionDrag), double-click to set the rotation centre. What a click would select is
 * shown under the cursor (hover). A point the model covers is not taken hold of, and a click on one
 * that can be dragged only selects (`Grab`). While the annotations are hidden there is nothing to
 * take hold of, to select or to show: a press turns the view, a click leaves the selection as it is.
 */
export class SelectTool implements Tool {
  readonly id = 'select';
  private down: { x: number; y: number } | null = null;
  /** `to`: where the end goes (null: it has not been moved). */
  private drag: { id: string; which: 'start' | 'end'; grab: Grab; to: { point: Vec3; normal: Vec3 } | null; last?: SurfaceHit; exact?: boolean } | null = null;
  private curveDrag: CurveDrag | null = null;
  private overHandle: 'start' | 'end' | null = null;
  private overAnchor: number | null = null;
  /** The cursor is over an end of the technological axis that is not selected. */
  private overAxisEnd = false;
  private edgeDrag: { end: EdgeEnd; grab: Grab } | null = null;
  /** A landmark being moved (a platform end along the outline). */
  private landmarkMove: { id: string; grab: Grab; point: Vec3 | null } | null = null;
  private overEdgeEnd: EdgeEnd | null = null;
  /** The item a click would select now, and the pick waiting for the next frame. */
  private hovered: string | null = null;
  private hoverAt: { x: number; y: number } | null = null;
  private hoverFrame = 0;
  private readonly section: SectionDrag;

  constructor(private readonly ctx: ToolContext) {
    this.section = new SectionDrag(ctx.viewer, ctx.sectionGrips, ctx.changed);
  }

  activate(): void {
    this.ctx.arrows.setHover(null);
  }

  deactivate(): void {
    this.clearHover();
    this.section.reset();
    this.endDrag(false);
    this.endCurveDrag(false);
    this.endEdgeDrag(false);
    this.finishLandmarkMove(false);
    this.down = null;
    this.overHandle = null;
    this.overAnchor = null;
    this.overAxisEnd = false;
    this.overEdgeEnd = null;
    this.ctx.arrows.highlightHandle(null);
    this.ctx.curves.highlightAnchor(null);
    this.ctx.edgeEnds.highlight(null);
  }

  pointerDown(e: PointerEvent): boolean {
    this.clearHover();
    if (e.button !== 0) return false;
    if (this.section.press(e.clientX, e.clientY, e.shiftKey)) return true;
    if (!this.ctx.editable() || !this.ctx.viewer.annotationsShown) {
      this.down = { x: e.clientX, y: e.clientY };
      return false;
    }
    const id = this.ctx.selection.id;
    const curve = id ? this.ctx.store.curve(id) : undefined;
    // the selected working edge's ends come first
    if (id && this.ctx.store.workingEdge(id) && this.startEdgeDrag(e)) return true;
    if (curve) {
      const k = this.ctx.curves.anchorAt(e.clientX, e.clientY);
      if (k !== null && k < curve.anchors.length) {
        this.startCurveDrag(curve.id, k, e);
        return true;
      }
    }
    const axis = this.ctx.store.state.flake.axis;
    let which = this.ctx.arrows.handleAt(e.clientX, e.clientY);
    let grabbed = which ? id : null;
    // the technological axis's ends are taken hold of without selecting it first (and the press selects it)
    if (!which && axis) {
      which = this.ctx.arrows.axisHandleAt(e.clientX, e.clientY);
      if (which) {
        grabbed = axis.id;
        this.ctx.selection.set(axis.id);
      }
    }
    if (which && grabbed) {
      const a = this.ctx.store.scar(grabbed)?.vector ?? (axis?.id === grabbed ? axis : null);
      if (a) {
        this.drag = { id: grabbed, which, grab: this.grab(e, a[which]), to: null };
        // the point of percussion goes where it goes when the axis is drawn
        if (which === 'start' && axis?.id === grabbed) {
          const mode = this.ctx.snapMode();
          if (mode !== 'off') void this.ctx.snap()?.prepare(mode);
        }
        this.ctx.arrows.highlightHandle(which);
        this.ctx.changed();
        return true;
      }
    }
    if (this.startEdgeDrag(e)) return true;
    const near = this.ctx.store.landmark(this.ctx.landmarks.handleAt(e.clientX, e.clientY) ?? '');
    // (the point of percussion goes with the technological axis)
    if (near && near.code !== 'pop') {
      this.landmarkMove = { id: near.id, grab: this.grab(e, near.point), point: null };
      this.ctx.selection.set(near.id);
      const mode = this.ctx.snapMode();
      if (mode !== 'off') void this.ctx.snap()?.prepare(mode);
      this.ctx.changed();
      return true;
    }
    this.down = { x: e.clientX, y: e.clientY };
    return false;
  }

  private grab(e: PointerEvent, point: Vec3): Grab {
    return new Grab(this.ctx.viewer, e.clientX, e.clientY, point);
  }

  pointerMove(e: PointerEvent): void {
    if (this.section.dragging) {
      this.section.move(e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (this.edgeDrag) {
      const at = this.edgeDrag.grab.to(e.clientX, e.clientY);
      if (at) this.ctx.edgeEnds.drag(this.edgeDrag.end, at.x, at.y);
      return;
    }
    if (this.landmarkMove) {
      const h = this.landmarkMove.grab.hit(e.clientX, e.clientY);
      const l = this.ctx.store.landmark(this.landmarkMove.id);
      if (h && l) {
        const end = l.code === 'platform_end';
        const at = landmarkTarget(this.ctx, h, e.shiftKey, !end);
        const p = end ? this.ctx.onPlatformOutline(at) : at;
        if (p) {
          this.landmarkMove.point = p;
          this.ctx.landmarks.setPreview(p);
        }
      }
      return;
    }
    if (this.curveDrag) {
      this.moveCurveDrag(this.curveDrag.grab.hit(e.clientX, e.clientY));
      return;
    }
    if (this.drag) {
      const h = this.drag.grab.hit(e.clientX, e.clientY);
      if (h) {
        if (this.isAxisStart(this.drag)) {
          const at = pointVertex(this.ctx, h, e.shiftKey);
          this.drag.to = { point: at.p, normal: at.n };
          this.drag.last = h;
          this.drag.exact = e.shiftKey;
          // how far it lies from the platform, beside the cursor
          this.ctx.axisStartAt(at.p, e.clientX, e.clientY);
        } else this.drag.to = { point: [h.point.x, h.point.y, h.point.z], normal: [h.normal.x, h.normal.y, h.normal.z] };
        this.ctx.arrows.setEndpointOverride({ id: this.drag.id, which: this.drag.which, ...this.drag.to });
      }
      return;
    }
    if (e.buttons === 0) {
      if (this.section.hover(e.clientX, e.clientY)) {
        this.hoverAt = null;
        this.setHovered(null);
        return;
      }
      const seen = this.ctx.viewer.annotationsShown;
      const anchor = seen ? this.ctx.curves.anchorAt(e.clientX, e.clientY) : null;
      const over = seen && anchor === null ? this.ctx.arrows.handleAt(e.clientX, e.clientY) : null;
      // an end of the axis not selected can be taken hold of as well (only the cursor says so)
      const axisEnd = seen && anchor === null && !over && this.ctx.editable() && !!this.ctx.store.state.flake.axis && this.ctx.arrows.axisHandleAt(e.clientX, e.clientY) !== null;
      const end = seen && anchor === null && !over && !axisEnd ? this.ctx.edgeEnds.at(e.clientX, e.clientY) : null;
      if (over !== this.overHandle || anchor !== this.overAnchor || axisEnd !== this.overAxisEnd || end?.id !== this.overEdgeEnd?.id || end?.which !== this.overEdgeEnd?.which) {
        this.overHandle = over;
        this.overAnchor = anchor;
        this.overAxisEnd = axisEnd;
        this.overEdgeEnd = end;
        this.ctx.arrows.highlightHandle(over);
        this.ctx.curves.highlightAnchor(anchor);
        this.ctx.edgeEnds.highlight(end);
        this.ctx.changed();
      }
      if (over || anchor !== null || axisEnd || end) this.setHovered(null);
      else this.queueHover(e.clientX, e.clientY);
    }
  }

  pointerLeave(): void {
    this.clearHover();
  }

  /** The item nearest the cursor that a click would select (the same pick as a click). */
  private pick(x: number, y: number): { id: string; dist: number } | null {
    if (!this.ctx.viewer.annotationsShown) return null;
    const picks = [this.ctx.arrows.pickNearest(x, y), this.ctx.curves.pickNearest(x, y), this.ctx.landmarks.pickNearest(x, y), this.ctx.measures.pickNearest(x, y), this.ctx.sections.pickNearest(x, y)];
    return picks.reduce<{ id: string; dist: number } | null>((best, p) => (p && (!best || p.dist < best.dist) ? p : best), null);
  }

  /** Pick at most once a frame (the BVH answers each ray; nothing runs over the whole mesh). */
  private queueHover(x: number, y: number): void {
    this.hoverAt = { x, y };
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      const at = this.hoverAt;
      if (!at) return;
      const id = this.pick(at.x, at.y)?.id ?? null;
      this.setHovered(id);
      if (id) this.ctx.hovered({ id, x: at.x, y: at.y });
    });
  }

  private setHovered(id: string | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.ctx.arrows.setHoverItem(id);
    this.ctx.curves.setHoverItem(id);
    this.ctx.landmarks.setHoverItem(id);
    this.ctx.measures.setHoverItem(id);
    this.ctx.sections.setHoverItem(id);
    if (!id) this.ctx.hovered(null);
    this.ctx.changed();
  }

  clearHover(): void {
    cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = 0;
    this.hoverAt = null;
    this.setHovered(null);
    this.section.leave();
  }

  /** Shift: whether a section being tilted goes onto the axes. */
  modifiersChanged(e: KeyboardEvent): void {
    this.section.shift(e.shiftKey);
  }

  pointerUp(e: PointerEvent): void {
    if (this.section.dragging) {
      this.section.release();
      return;
    }
    if (this.edgeDrag) {
      this.endEdgeDrag(true);
      return;
    }
    if (this.landmarkMove) {
      this.finishLandmarkMove(true);
      return;
    }
    if (this.curveDrag) {
      this.endCurveDrag(true);
      return;
    }
    if (this.drag) {
      this.endDrag(true);
      return;
    }
    if (this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) <= CLICK_PX && e.button === 0 && this.ctx.viewer.annotationsShown) {
      const id = this.pick(e.clientX, e.clientY)?.id ?? null;
      if (id) this.ctx.selection.set(id);
      if (!this.ctx.clickEdge(e.clientX, e.clientY, id) && !id) this.ctx.selection.set(this.ctx.regionAt(e.clientX, e.clientY));
    }
    this.down = null;
  }

  doubleClick(_e: MouseEvent, hit: HitProvider): void {
    const h = hit();
    if (h) this.ctx.viewer.setRotationCenter(h.point);
  }

  // ---- landmarks

  private finishLandmarkMove(commit: boolean): void {
    const m = this.landmarkMove;
    if (!m) return;
    this.landmarkMove = null;
    this.ctx.landmarks.setPreview(null);
    if (commit && m.point) moveLandmark(this.ctx.store, m.id, m.point);
    this.ctx.changed();
  }

  // ---- the ends of the working edges

  private startEdgeDrag(e: PointerEvent): boolean {
    const end = this.ctx.edgeEnds.at(e.clientX, e.clientY);
    if (!end) return false;
    this.edgeDrag = { end: { id: end.id, which: end.which }, grab: this.grab(e, end.point) };
    this.ctx.selection.set(end.id);
    this.ctx.edgeEnds.highlight(end);
    this.ctx.changed();
    return true;
  }

  private endEdgeDrag(commit: boolean): void {
    if (!this.edgeDrag) return;
    this.edgeDrag = null;
    this.ctx.edgeEnds.finish(commit);
    this.ctx.edgeEnds.highlight(null);
    this.ctx.changed();
  }

  // ---- arrow endpoints

  private isAxisStart(d: { id: string; which: 'start' | 'end' }): boolean {
    return d.which === 'start' && this.ctx.store.state.flake.axis?.id === d.id;
  }

  private endDrag(commit: boolean): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.ctx.arrows.setEndpointOverride(null);
    if (this.isAxisStart(d)) this.ctx.axisStartAt(null, 0, 0);
    if (commit && d.to) {
      const snap = this.ctx.snap();
      const mode = this.ctx.snapMode();
      if (this.isAxisStart(d) && d.last && !d.exact && snap && mode !== 'off' && !snap.ready(mode)) {
        // what it snaps to was not ready while dragging
        const last = d.last;
        void snap.prepare(mode).then(() => {
          const at = pointVertex(this.ctx, last, false);
          this.ctx.moveAxisEnd('start', at.p, at.n);
        });
      } else if (this.ctx.store.state.flake.axis?.id === d.id) this.ctx.moveAxisEnd(d.which, d.to.point, d.to.normal);
      else moveEndpoint(this.ctx.store, d.id, d.which, d.to.point, d.to.normal);
    }
    this.ctx.arrows.highlightHandle(null);
    this.ctx.changed();
  }

  // ---- curve points

  private startCurveDrag(id: string, k: number, e: PointerEvent): void {
    const c = this.ctx.store.curve(id);
    if (!c) return;
    const A = c.anchors.length;
    const mode: SnapMode = e.shiftKey ? 'off' : this.ctx.snapMode();
    this.curveDrag = {
      id,
      k,
      grab: this.grab(e, c.anchors[k]),
      closed: c.closed,
      anchors: c.anchors.map(copy),
      segments: curveSegments(c),
      prevK: k > 0 ? k - 1 : c.closed ? A - 1 : -1,
      nextK: k < A - 1 ? k + 1 : c.closed ? 0 : -1,
      prevV: -1,
      nextV: -1,
      mode,
      seeded: false,
      shape: null,
      chains: null,
    };
    void this.ctx.snap()?.prepare(mode);
    this.ctx.curves.highlightAnchor(k);
    this.ctx.changed();
  }

  private moveCurveDrag(h: SurfaceHit | null): void {
    const d = this.curveDrag!;
    const snap = this.ctx.snap();
    if (!snap || !h || !snap.ready(d.mode)) return;
    if (!d.seeded) {
      const cost = snap.cost(d.mode);
      if (d.prevK >= 0) {
        d.prevV = snap.nearestVertex(d.anchors[d.prevK]);
        snap.search(1)!.start(d.prevV, cost);
      }
      if (d.nextK >= 0) {
        d.nextV = snap.nearestVertex(d.anchors[d.nextK]);
        snap.search(2)!.start(d.nextV, cost);
      }
      d.seeded = true;
    }
    const v0 = snap.vertexOfHit(h);
    const v1 = d.mode === 'off' ? v0 : snap.snap(v0, this.ctx.viewer.worldPerPixel(h.point) * SNAP_PX, d.mode);
    // on another curve near it, and the stretches on those they run along, as when drawing
    const rails = d.mode === 'off' ? null : this.ctx.rails();
    const near = rails?.nearest(snap.point(v1), d.id);
    const v = near ? snap.nearestVertex(near) : v1;
    if (v === d.prevV || v === d.nextV) return;
    const segments = d.segments.slice();
    let prev: Uint32Array | null = null;
    let next: Uint32Array | null = null;
    if (d.prevK >= 0) {
      const s = snap.search(1)!;
      if (!s.reach(v, DRAG_BUDGET)) return;
      prev = s.path(v)!;
      segments[d.prevK] = snap.line(prev, d.mode, false, rails, d.id);
    }
    if (d.nextK >= 0) {
      const s = snap.search(2)!;
      if (!s.reach(v, DRAG_BUDGET)) return;
      next = s.path(v)!.reverse();
      segments[d.k] = snap.line(next, d.mode, false, rails, d.id);
    }
    const anchors = d.anchors.slice();
    anchors[d.k] = snap.point(v);
    const { points, anchorIndex } = assembleCurve(segments, d.closed);
    d.shape = { anchors, points, anchorIndex, closed: d.closed };
    d.chains = { prev, next, v };
    this.ctx.curves.setOverride({ id: d.id, points, anchors });
  }

  private endCurveDrag(commit: boolean): void {
    const d = this.curveDrag;
    if (!d) return;
    this.curveDrag = null;
    if (commit && d.shape && d.chains) {
      // the stretches were shown as traced; store them pulled taut
      const snap = this.ctx.snap();
      const segments = curveSegments(d.shape);
      if (snap) {
        const rails = d.mode === 'off' ? null : this.ctx.rails();
        if (d.chains.prev && d.prevK >= 0) segments[d.prevK] = snap.line(d.chains.prev, d.mode, true, rails, d.id);
        if (d.chains.next && d.nextK >= 0) segments[d.k] = snap.line(d.chains.next, d.mode, true, rails, d.id);
      }
      const { points, anchorIndex } = assembleCurve(segments, d.closed);
      setCurveShape(this.ctx.store, d.id, { anchors: d.shape.anchors, points, anchorIndex, closed: d.closed });
    }
    this.ctx.curves.setOverride(null);
    this.ctx.curves.highlightAnchor(null);
    this.ctx.changed();
  }

  cancel(): boolean {
    if (this.section.dragging) {
      this.section.cancel();
      return true;
    }
    if (this.edgeDrag) {
      this.endEdgeDrag(false);
      return true;
    }
    if (this.landmarkMove) {
      this.finishLandmarkMove(false);
      return true;
    }
    if (this.curveDrag) {
      this.endCurveDrag(false);
      return true;
    }
    if (this.drag) {
      this.endDrag(false);
      return true;
    }
    if (this.ctx.selection.id) {
      this.ctx.selection.set(null);
      return true;
    }
    return false;
  }

  hintKey(): string {
    if (this.drag) return 'hint.dragEndpoint';
    return this.ctx.selection.id ? 'hint.selectWithSelection' : 'hint.select';
  }

  cursor(): string {
    const section = this.section.cursor();
    if (section) return section;
    if (this.drag || this.curveDrag || this.edgeDrag || this.landmarkMove) return 'grabbing';
    if (!this.ctx.viewer.annotationsShown) return 'default';
    if (this.overHandle || this.overAnchor !== null || this.overAxisEnd || this.overEdgeEnd) return 'grab';
    const landmark = this.hovered && this.ctx.editable() ? this.ctx.store.landmark(this.hovered) : undefined;
    if (landmark && landmark.code !== 'pop') return 'grab';
    return this.hovered ? 'pointer' : 'default';
  }
}
