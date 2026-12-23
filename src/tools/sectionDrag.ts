import { alongLine, angleAbout, keepSide, slidePlane, snapPlane, tiltDirection, tiltPlane, type SectionPlane, type SightLine } from '../compute/sectionPlane';
import type { FrameAxes } from '../core/frame';
import type { Section, Vec3 } from '../core/types';
import type { SectionHandle } from '../render/sectionHandles';
import type { Viewer } from '../render/viewer';

/** Moved less than this (px) since the press, a handle was only clicked. */
const DRAG_PX = 3;

/** Where a section cuts and what stays of the model. */
export type SectionCut = SectionPlane & Pick<Section, 'keep'>;

/** What a drag starts from. */
export interface SectionGrip {
  /** The section, its point where the handles stand. */
  from: SectionCut;
  /** How far it may be moved along its normal, either way. */
  range: readonly [number, number];
  /** The axes of the specimen frame, which a tilt goes onto; null without one. */
  axes: FrameAxes | null;
}

/** The selected section and its handles, for the select tool. */
export interface SectionGrips {
  /** The handle under the cursor; none unless a section is selected in the present mode. */
  at(x: number, y: number): SectionHandle | null;
  /** `round`: while a ring is dragged, the direction the section turns about. */
  highlight(h: SectionHandle | null, round?: Vec3): void;
  /** Take hold of the section (null: there is none). */
  grab(): SectionGrip | null;
  /** Show it as dragged so far. False when it was changed or left meanwhile: the drag is over. */
  preview(s: SectionCut): boolean;
  /** Let go: stored where it is shown, in one step (none when it was not moved), or put back. */
  finish(commit: boolean): void;
}

/**
 * Dragging a section by its handles: along its normal, or round a direction in its plane, onto an axis of the specimen frame when it comes
 * near one (not with Shift). Everything is worked out from where the drag started, so that nothing adds up on the way; the project is
 * changed once, on letting go.
 */
export class SectionDrag {
  private over: SectionHandle | null = null;
  private drag: {
    handle: SectionHandle;
    grip: SectionGrip;
    press: { x: number; y: number };
    /** What the line of sight at the cursor says: how far along the normal, or the angle round the axis; null where it says nothing. */
    read: (x: number, y: number) => number | null;
    zero: number;
    value: number;
    axis: Vec3;
    last: { x: number; y: number; shift: boolean };
    moved: boolean;
    /** Given up (Esc) with the button still down: nothing more until it is let go. */
    over: boolean;
  } | null = null;

  constructor(
    private readonly viewer: Viewer,
    private readonly grips: SectionGrips,
    private readonly changed: () => void,
  ) {}

  get dragging(): boolean {
    return !!this.drag;
  }

  /** The cursor over the view with no button down; true over a handle. */
  hover(x: number, y: number): boolean {
    const h = this.grips.at(x, y);
    if (h !== this.over) {
      this.over = h;
      this.grips.highlight(h);
      this.changed();
    }
    return h !== null;
  }

  /** A press; true when it took hold of a handle. */
  press(x: number, y: number, shift: boolean): boolean {
    const handle = this.grips.at(x, y);
    if (!handle) return false;
    // a position still being typed is taken first, and the drag starts from there
    (document.activeElement as HTMLElement | null)?.blur?.();
    const grip = this.grips.grab();
    if (!grip) return false;
    const { from } = grip;
    const axis = handle === 'move' ? from.normal : tiltDirection(from, handle);
    const read = (px: number, py: number): number | null => (handle === 'move' ? alongLine(from.point, axis, this.sight(px, py)) : angleAbout(from.point, axis, from.normal, this.sight(px, py)));
    const zero = read(x, y) ?? 0;
    this.drag = { handle, grip, press: { x, y }, read, zero, value: zero, axis, last: { x, y, shift }, moved: false, over: false };
    this.over = handle;
    this.grips.highlight(handle, handle === 'move' ? undefined : axis);
    this.changed();
    return true;
  }

  private sight(x: number, y: number): SightLine {
    const { origin, direction } = this.viewer.setRayFromClient(x, y).ray;
    return { origin: origin.toArray() as Vec3, dir: direction.toArray() as Vec3 };
  }

  move(x: number, y: number, shift: boolean): void {
    const d = this.drag;
    if (!d || d.over) return;
    d.last = { x, y, shift };
    if (!d.moved && Math.hypot(x - d.press.x, y - d.press.y) < DRAG_PX) return;
    d.moved = true;
    d.value = d.read(x, y) ?? d.value;
    if (!this.grips.preview(this.dragged(d.value - d.zero, shift))) d.over = true;
  }

  /** The section with the drag's movement on it. */
  private dragged(by: number, shift: boolean): SectionCut {
    const { handle, grip } = this.drag!;
    const { from, range, axes } = grip;
    if (handle === 'move') return { ...from, ...slidePlane(from, Math.min(range[1], Math.max(range[0], by))) };
    const tilted = tiltPlane(from, handle, by);
    const on = shift || !axes ? null : snapPlane(tilted, axes);
    return on ? { ...on, keep: keepSide(from.keep, tilted.normal, on.normal) } : { ...tilted, keep: from.keep };
  }

  /** Shift pressed or let go: on or off the axes. */
  shift(on: boolean): void {
    const d = this.drag;
    if (d?.moved && on !== d.last.shift) this.move(d.last.x, d.last.y, on);
  }

  /** The button is let go. */
  release(): void {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.over) this.grips.finish(true);
    this.grips.highlight(null);
    this.over = null;
    this.changed();
  }

  /** Esc: back to where it was (nothing more until the button is let go). */
  cancel(): void {
    const d = this.drag;
    if (!d || d.over) return;
    d.over = true;
    this.grips.finish(false);
    this.grips.highlight(null);
    this.changed();
  }

  /** The tool is left. */
  reset(): void {
    this.cancel();
    this.drag = null;
    this.leave();
  }

  /** Nothing is under the cursor any more. */
  leave(): void {
    if (this.drag || !this.over) return;
    this.over = null;
    this.grips.highlight(null);
    this.changed();
  }

  cursor(): string | null {
    if (this.drag && !this.drag.over) return 'grabbing';
    return this.over && !this.drag ? 'grab' : null;
  }
}
