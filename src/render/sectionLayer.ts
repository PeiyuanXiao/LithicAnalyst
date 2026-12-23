import * as THREE from 'three';
import { nestLoops, simplifyLoop } from '../compute/contour';
import type { Polyline } from '../compute/meshGeometry';
import type { Section, Vec3 } from '../core/types';
import { CurveVisual, HIDDEN_BEHIND, pickPolylines, WIDTH, WIDTH_HOVER, WIDTH_SELECTED } from './curveLayer';
import type { Viewer } from './viewer';

export const SECTION_COLORS = { line: '#1d2421', selected: '#ffc61a', fill: '#8d9690' };

/** The hatching's spacing, as a share of the model's diagonal. */
const HATCH_SIZE = 0.012;
/**
 * How far the edge of a cut face may be from the outline, as a share of the model's diagonal: far less than a pixel. The points left out
 * make its triangles some fifty times quicker, so that a section can be dragged through a large model cut open.
 */
const CAP_TOLERANCE = 5e-5;

/** 2D coordinates in the section plane: x along the drawn line, y = normal × x. */
export function sectionBasis(s: Section): { x: Vec3; y: Vec3 } {
  const x = s.across;
  const n = s.normal;
  return { x, y: [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]] };
}

/** Closed loops of a section in plane coordinates (open pieces are left out). */
export function sectionLoops2D(s: Section, lines: Polyline[]): Array<Array<[number, number]>> {
  const { x, y } = sectionBasis(s);
  const p0 = s.point;
  return lines
    .filter((l) => l.closed && l.points.length >= 3)
    .map((l) =>
      l.points.map((p) => {
        const d = [p[0] - p0[0], p[1] - p0[1], p[2] - p0[2]];
        return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]] as [number, number];
      }),
    );
}

let hatchTexture: THREE.CanvasTexture | null = null;
function hatch(): THREE.CanvasTexture {
  if (hatchTexture) return hatchTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8ebe7';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = '#3a423e';
  g.lineWidth = 5;
  for (const o of [-64, 0, 64]) {
    g.beginPath();
    g.moveTo(o, 64);
    g.lineTo(o + 64, 0);
    g.stroke();
  }
  hatchTexture = new THREE.CanvasTexture(c);
  hatchTexture.wrapS = hatchTexture.wrapT = THREE.RepeatWrapping;
  hatchTexture.colorSpace = THREE.SRGBColorSpace;
  return hatchTexture;
}

/** One section on screen: its outline, and (when the model is cut open) the cut face. */
class SectionVisual {
  readonly root = new THREE.Group();
  outlines: CurveVisual[] = [];
  cap: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null = null;
  private lines: Polyline[] | null = null;
  private key = '';

  /** `size`: the model's diagonal. */
  update(s: Section, lines: Polyline[] | null, selected: boolean, hovered: boolean, origin: Vec3, size: number, clip: THREE.Plane[]): void {
    // (the hatching runs along `across`)
    const key = JSON.stringify([s.fill, s.keep, s.across, size]);
    if (key !== this.key || lines !== this.lines) {
      this.key = key;
      this.lines = lines;
      this.setOutlines(lines ?? [], origin);
      this.setCap(s.fill, s.keep === 'both' ? null : this.cutFace(s, lines ?? [], origin, size));
    }
    const color = selected ? SECTION_COLORS.selected : SECTION_COLORS.line;
    for (const o of this.outlines) o.style(color, selected ? WIDTH_SELECTED : hovered ? WIDTH_HOVER : WIDTH, false);
    if (this.cap) this.cap.material.clippingPlanes = clip;
  }

  /** (What is drawn already takes the new lines, and one stays when there are none: a drag would compile its materials anew in every frame.) */
  private setOutlines(lines: Polyline[], origin: Vec3): void {
    while (this.outlines.length > Math.max(1, lines.length)) this.drop(this.outlines.pop()!);
    lines.forEach((l, i) => {
      const v = this.outlines[i] ?? new CurveVisual(false);
      if (!this.outlines[i]) {
        this.outlines.push(v);
        this.root.add(v.root);
      }
      v.setPoints(l.points, l.closed, origin);
    });
    if (!lines.length) this.outlines[0]?.setPoints([], false, origin);
  }

  private setCap(fill: Section['fill'], face: THREE.BufferGeometry | null): void {
    if (this.cap && face && !!this.cap.material.map === (fill === 'hatch')) {
      this.cap.geometry.dispose();
      this.cap.geometry = face;
      return;
    }
    if (this.cap) {
      this.cap.geometry.dispose();
      this.cap.material.dispose();
      this.root.remove(this.cap);
      this.cap = null;
    }
    if (!face) return;
    const m = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    if (fill === 'hatch') m.map = hatch();
    else m.color.set(SECTION_COLORS.fill);
    this.cap = new THREE.Mesh(face, m);
    this.cap.renderOrder = 4;
    this.root.add(this.cap);
  }

  /** The cut face: the closed loops, triangulated in the plane (without triangles where nothing is cut). */
  private cutFace(s: Section, lines: Polyline[], origin: Vec3, size: number): THREE.BufferGeometry {
    const hatchSize = size * HATCH_SIZE;
    const { x, y } = sectionBasis(s);
    const pos: number[] = [];
    const uv: number[] = [];
    for (const shape of nestLoops(sectionLoops2D(s, lines).map((l) => simplifyLoop(l, size * CAP_TOLERANCE)))) {
      const contour = shape.outer.map(([u, v]) => new THREE.Vector2(u, v));
      const holes = shape.holes.map((h) => h.map(([u, v]) => new THREE.Vector2(u, v)));
      const all = [contour, ...holes].flat();
      for (const tri of THREE.ShapeUtils.triangulateShape(contour, holes))
        for (const k of tri) {
          const p = all[k];
          pos.push(
            s.point[0] - origin[0] + p.x * x[0] + p.y * y[0],
            s.point[1] - origin[1] + p.x * x[1] + p.y * y[1],
            s.point[2] - origin[2] + p.x * x[2] + p.y * y[2],
          );
          uv.push(p.x / hatchSize, p.y / hatchSize);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  }

  private drop(outline: CurveVisual): void {
    outline.dispose();
    this.root.remove(outline.root);
  }

  dispose(): void {
    for (const o of this.outlines) this.drop(o);
    this.outlines = [];
    this.setCap('hatch', null);
  }
}

/** Draws sections in the present mode and cuts the model open where asked. */
export class SectionLayer {
  readonly group = new THREE.Group();
  private visuals = new Map<string, SectionVisual>();
  private origin: Vec3 = [0, 0, 0];
  private hoverItem: string | null = null;
  private last: Parameters<SectionLayer['sync']> | null = null;
  private readonly ray = new THREE.Raycaster();

  constructor(private readonly viewer: Viewer) {
    this.group.name = 'sections';
    viewer.overlay.add(this.group);
    viewer.renderer.localClippingEnabled = true;
  }

  setOrigin(origin: Vec3): void {
    this.origin = [origin[0], origin[1], origin[2]];
    this.group.position.set(origin[0], origin[1], origin[2]);
    this.group.updateMatrixWorld(true);
  }

  /** Clipping planes (world coordinates) that keep the chosen side of each cutting section. */
  static clipPlanes(sections: readonly Section[]): Array<{ id: string; plane: THREE.Plane }> {
    return sections
      .filter((s) => s.keep !== 'both')
      .map((s) => {
        // three.js keeps the side where normal · p + constant ≥ 0
        const n = new THREE.Vector3(...s.normal).multiplyScalar(s.keep === 'front' ? 1 : -1);
        return { id: s.id, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(...s.point)) };
      });
  }

  sync(sections: readonly Section[], lines: (id: string) => Polyline[] | null, selected: string | null, shown: boolean): void {
    this.last = [sections, lines, selected, shown];
    this.group.visible = shown;
    const clips = SectionLayer.clipPlanes(sections);
    const seen = new Set<string>();
    for (const s of sections) {
      seen.add(s.id);
      let v = this.visuals.get(s.id);
      if (!v) {
        v = new SectionVisual();
        this.visuals.set(s.id, v);
        this.group.add(v.root);
      }
      const others = clips.filter((c) => c.id !== s.id).map((c) => c.plane);
      v.update(s, lines(s.id), s.id === selected, s.id === this.hoverItem, this.origin, this.viewer.diagonal, others);
    }
    for (const [id, v] of this.visuals) {
      if (!seen.has(id)) {
        v.dispose();
        this.group.remove(v.root);
        this.visuals.delete(id);
      }
    }
    this.viewer.requestRender();
  }

  /** The outline under the cursor with its distance in pixels, as the curves are picked. */
  pickNearest(clientX: number, clientY: number, maxPx = 9): { id: string; dist: number } | null {
    if (!this.group.visible || !this.last) return null;
    const visuals = [...this.visuals];
    const cut = SectionLayer.clipPlanes(this.last[0]).map((c) => c.plane);
    const caps = visuals.flatMap(([, v]) => v.cap ?? []);
    const behind = this.viewer.diagonal * HIDDEN_BEHIND;
    // behind what is left of the model, or behind a cut face: not behind what is cut away of either
    const hidden = (p: THREE.Vector3): boolean => {
      if (this.viewer.isOccluded(p, behind, cut)) return true;
      const eye = this.viewer.camera.position;
      this.ray.set(eye, p.clone().sub(eye).normalize());
      this.ray.far = p.distanceTo(eye) - behind;
      return this.ray.intersectObjects(caps, false).some((h) => cut.every((c) => c.distanceToPoint(h.point) >= -behind));
    };
    return pickPolylines(this.viewer, visuals.flatMap(([id, v]) => v.outlines.map((o): [string, CurveVisual] => [id, o])), clientX, clientY, maxPx, hidden);
  }

  /** The section under the select tool's cursor: its outline a little wider. */
  setHoverItem(id: string | null): void {
    if (id === this.hoverItem) return;
    this.hoverItem = id;
    if (this.last) this.sync(...this.last);
  }

  clearAll(): void {
    for (const v of this.visuals.values()) {
      v.dispose();
      this.group.remove(v.root);
    }
    this.visuals.clear();
    this.last = null;
  }
}
