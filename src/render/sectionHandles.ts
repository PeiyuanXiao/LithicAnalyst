import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { TILT_AXES, tiltDirection, type SectionPlane, type TiltAxis } from '../compute/sectionPlane';
import type { Vec3 } from '../core/types';
import { HOT_HANDLE, pointSegment2D } from './arrowLayer';
import { SECTION_COLORS } from './sectionLayer';
import type { Viewer } from './viewer';

/** What a section can be taken hold of by: the arrow along its normal, and a ring round each direction it is tilted about. */
export type SectionHandle = 'move' | TiltAxis;
const HANDLES: readonly SectionHandle[] = ['move', ...TILT_AXES];

/** On the screen (px): the arrow from tip to tip, the rings' radius, and how far from either the cursor takes hold of it. */
export const SECTION_HANDLE_PX = { arrow: 56, ring: 48, reach: 12 } as const;
/** The arrow this near to end on, or a ring this near to edge on (degrees), cannot be taken hold of: one pixel would move the section a long way. */
const HANDLE_MIN_DEG = 10;
/** It is gone below the first angle and whole from the second. */
const HANDLE_FADE_DEG: readonly [number, number] = [8, 14];
const HALO = '#141a18';
/** Widths and the arrow's heads (px); what is under them stands out by as much all round. */
const LINE_PX = 3;
const RIM_PX = 1.6;
const HEAD_PX = { length: 12, radius: 5.5 };
const RING_STEPS = 96;

/** One handle: its outline for the cursor (px, in the handles' own axes) and the colours of what is drawn. */
interface Part {
  root: THREE.Group;
  outline: THREE.Vector3[];
  core: Array<LineMaterial | THREE.MeshBasicMaterial>;
  rim: Array<LineMaterial | THREE.MeshBasicMaterial>;
}

/**
 * The handles of the selected section, at one size on the screen and in front of the model: a double arrow along the normal to move it,
 * a ring round each of the two directions in its plane to tilt it. In their own axes x is the section's `across`, y its normal.
 */
export class SectionHandles {
  readonly group = new THREE.Group();
  private readonly parts: Record<SectionHandle, Part>;
  private readonly normal = new THREE.Vector3();
  private readonly tilt: Record<TiltAxis, THREE.Vector3> = { across: new THREE.Vector3(), square: new THREE.Vector3() };
  private readonly sight = new THREE.Vector3();
  private hot: SectionHandle | null = null;
  /** While a ring is dragged, the direction the section turns about. */
  private round: Vec3 | null = null;

  constructor(private readonly viewer: Viewer) {
    this.group.name = 'section-handles';
    this.group.visible = false;
    const half = SECTION_HANDLE_PX.arrow / 2;
    const circle = (point: (c: number, s: number) => THREE.Vector3): THREE.Vector3[] =>
      Array.from({ length: RING_STEPS + 1 }, (_, i) => point(SECTION_HANDLE_PX.ring * Math.cos((2 * Math.PI * i) / RING_STEPS), SECTION_HANDLE_PX.ring * Math.sin((2 * Math.PI * i) / RING_STEPS)));
    this.parts = {
      // (round `across`, and round the other direction, normal × across: −z here)
      across: this.part(circle((c, s) => new THREE.Vector3(0, c, s)), 961),
      square: this.part(circle((c, s) => new THREE.Vector3(c, s, 0)), 961),
      move: this.part([new THREE.Vector3(0, -half, 0), new THREE.Vector3(0, half, 0)], 963, HEAD_PX.length),
    };
    viewer.overlay.add(this.group);
    viewer.onFrame(() => this.place());
  }

  /** `heads`: the line ends this much before its ends, in a cone's middle, each with a cone to its tip. */
  private part(outline: THREE.Vector3[], order: number, heads = 0): Part {
    const p: Part = { root: new THREE.Group(), outline, core: [], rim: [] };
    const drawn = outline.map((v) => v.clone());
    if (heads) for (const v of drawn) v.setLength(v.length() - heads / 2);
    const g = new LineGeometry();
    g.setPositions(drawn.flatMap((v) => v.toArray()));
    const shared = { transparent: true, depthTest: false, depthWrite: false } as const;
    for (const [list, width, at] of [[p.rim, LINE_PX + 2 * RIM_PX, order], [p.core, LINE_PX, order + 1]] as const) {
      const m = new LineMaterial({ linewidth: width, ...shared });
      const line = new Line2(g, m);
      line.renderOrder = at;
      line.frustumCulled = false;
      list.push(m);
      p.root.add(line);
      if (!heads) continue;
      const rim = list === p.rim ? RIM_PX : 0;
      const cone = new THREE.ConeGeometry(HEAD_PX.radius + rim, HEAD_PX.length + 2.5 * rim, 20);
      const cm = new THREE.MeshBasicMaterial(shared);
      list.push(cm);
      for (const v of outline) {
        const c = new THREE.Mesh(cone, cm);
        const up = Math.sign(v.y);
        // (its tip at the outline's end, the rim's a little beyond)
        c.position.set(0, v.y - up * (HEAD_PX.length / 2 - rim * 0.5), 0);
        c.rotation.z = up > 0 ? 0 : Math.PI;
        c.renderOrder = at;
        c.frustumCulled = false;
        p.root.add(c);
      }
    }
    this.group.add(p.root);
    return p;
  }

  /** Put the handles on a section, `centre` in its plane (null: none are shown). */
  show(s: SectionPlane | null, centre: Vec3 | null): void {
    const shown = !!s && !!centre;
    if (!shown && !this.group.visible) return;
    this.group.visible = shown;
    if (shown) {
      const x = new THREE.Vector3(...s.across);
      this.normal.set(...s.normal);
      for (const k of TILT_AXES) this.tilt[k].set(...tiltDirection(s, k));
      this.group.position.set(...centre);
      this.group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, this.normal, x.clone().cross(this.normal)));
      this.paint();
      this.place();
    }
    this.viewer.requestRender();
  }

  /**
   * The one under the cursor or being dragged in the hover colour, on an edge of its own colour so that it shows on a dark ground as
   * well. `round`: the direction a dragged ring turns the section about; put onto an axis the section may have it as the other ring's.
   */
  highlight(h: SectionHandle | null, round: Vec3 | null = null): void {
    if (h === this.hot && round === this.round) return;
    this.hot = h;
    this.round = round;
    this.paint();
    this.viewer.requestRender();
  }

  private paint(): void {
    const hot = this.hot && this.hot !== 'move' && this.round ? this.ringRound(this.round) : this.hot;
    for (const h of HANDLES) {
      const on = h === hot;
      for (const m of this.parts[h].core) m.color.set(on ? HOT_HANDLE : SECTION_COLORS.selected);
      for (const m of this.parts[h].rim) m.color.set(on ? SECTION_COLORS.selected : HALO);
    }
  }

  /** How far a handle is from what cannot be used (degrees): the arrow from end on, a ring from edge on. */
  private openness(h: SectionHandle): number {
    this.sight.copy(this.group.position).sub(this.viewer.camera.position).normalize();
    const along = Math.min(1, Math.abs(this.sight.dot(h === 'move' ? this.normal : this.tilt[h])));
    return THREE.MathUtils.radToDeg(h === 'move' ? Math.acos(along) : Math.asin(along));
  }

  /** One size on the screen whatever the view, and fading out as they turn end or edge on. */
  private place(): void {
    if (!this.group.visible) return;
    this.group.scale.setScalar(this.viewer.worldPerPixel(this.group.position));
    this.group.updateMatrixWorld(true);
    const [gone, whole] = HANDLE_FADE_DEG;
    for (const h of HANDLES) {
      const p = this.parts[h];
      const opacity = THREE.MathUtils.clamp((this.openness(h) - gone) / (whole - gone), 0, 1);
      p.root.visible = opacity > 0;
      for (const m of [...p.core, ...p.rim]) m.opacity = opacity;
    }
  }

  /** The handle under the cursor: the arrow first, then the nearer ring; null when it is not within reach of one that can be used. */
  at(clientX: number, clientY: number): SectionHandle | null {
    if (!this.group.visible) return null;
    const dist = (h: SectionHandle): number => (this.openness(h) < HANDLE_MIN_DEG ? Infinity : this.distance(h, clientX, clientY));
    if (dist('move') <= SECTION_HANDLE_PX.reach) return 'move';
    const [a, b] = TILT_AXES.map((h) => ({ h, d: dist(h) }));
    const near = b.d < a.d ? b : a;
    return near.d <= SECTION_HANDLE_PX.reach ? near.h : null;
  }

  /** From the cursor to a handle's outline as it is on the screen (px). */
  private distance(h: SectionHandle, clientX: number, clientY: number): number {
    const points = this.outline(h);
    let least = Infinity;
    for (let i = 1; i < points.length; i++) least = Math.min(least, pointSegment2D(clientX, clientY, points[i - 1].x, points[i - 1].y, points[i].x, points[i].y).dist);
    return least;
  }

  /** A handle's outline on the screen, in client coordinates. */
  outline(h: SectionHandle): Array<{ x: number; y: number }> {
    const rect = this.viewer.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector3();
    return this.parts[h].outline.map((p) => {
      v.copy(p).applyMatrix4(this.group.matrixWorld).project(this.viewer.camera);
      return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height };
    });
  }

  /** The handles that can be taken hold of in this view (none: they are not shown). */
  usable(): SectionHandle[] {
    return this.group.visible ? HANDLES.filter((h) => this.openness(h) >= HANDLE_MIN_DEG) : [];
  }

  /** The tilt ring that runs (nearest) round a direction. */
  private ringRound(axis: Vec3): TiltAxis {
    const v = new THREE.Vector3(...axis);
    return Math.abs(this.tilt.square.dot(v)) > Math.abs(this.tilt.across.dot(v)) ? 'square' : 'across';
  }
}
