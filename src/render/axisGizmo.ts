import * as THREE from 'three';
import type { Vec3 } from '../core/types';
import type { Viewer } from './viewer';

/** Size of the drawing (px, square), and the length of an axis seen side on. */
const SIZE = 98;
const LENGTH = 34;
/** The letter's centre this far beyond the axis's end (px). */
const LETTER_GAP = 9;
/** An axis pointing away from the viewer more than this (the cosine) is drawn faint, behind the others. */
const AWAY = -0.15;

const SVG = 'http://www.w3.org/2000/svg';
const KEYS = ['x', 'y', 'z'] as const;

/**
 * The axes in the lower left of the view: three lines and their letters, turned as the camera sees them, in the theme's
 * red, green and blue. The specimen frame's X, Y, Z when it is set, else the model file's x, y, z, with a line below
 * saying which. An element of the page over the view: figures, rendered apart, never have it. It is set after each frame
 * of the view, and only when its pose changed.
 */
export class AxisGizmo {
  readonly el: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly axes: Array<{ group: SVGGElement; line: SVGLineElement; text: SVGTextElement }>;
  private readonly caption: HTMLElement;
  private directions: [Vec3, Vec3, Vec3] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  private specimen = false;
  private shown = false;
  private key = '';
  private readonly inverse = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();

  constructor(private readonly viewer: Viewer) {
    this.el = document.createElement('div');
    this.el.className = 'viewport-ui axis-gizmo';
    this.el.id = 'axis-gizmo';
    this.el.hidden = true;
    this.el.setAttribute('aria-hidden', 'true');
    this.svg = document.createElementNS(SVG, 'svg');
    this.svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);
    this.svg.setAttribute('width', String(SIZE));
    this.svg.setAttribute('height', String(SIZE));
    this.axes = KEYS.map((k) => {
      const group = document.createElementNS(SVG, 'g');
      group.setAttribute('class', `axis-gizmo-axis axis-${k}`);
      group.dataset.axis = k;
      const line = document.createElementNS(SVG, 'line');
      line.setAttribute('x1', String(SIZE / 2));
      line.setAttribute('y1', String(SIZE / 2));
      const text = document.createElementNS(SVG, 'text');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'central');
      group.append(line, text);
      this.svg.append(group);
      return { group, line, text };
    });
    this.caption = document.createElement('span');
    this.caption.className = 'axis-gizmo-caption';
    this.caption.id = 'axis-gizmo-caption';
    this.el.append(this.svg, this.caption);
    viewer.onAfterRender(() => this.draw());
  }

  /**
   * What to show: the specimen frame's axes (its matrix's rows X, Y, Z, in original coordinates) or, with null, the model
   * file's; `caption` the line below; `shown` whether it is there at all.
   */
  set(frame: readonly number[] | null, caption: string, shown: boolean): void {
    this.specimen = !!frame;
    this.directions = frame
      ? [
          [frame[0], frame[1], frame[2]],
          [frame[4], frame[5], frame[6]],
          [frame[8], frame[9], frame[10]],
        ]
      : [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ];
    this.shown = shown;
    this.el.hidden = !shown;
    this.el.dataset.frame = this.specimen ? 'specimen' : 'model';
    this.caption.textContent = caption;
    this.axes.forEach((a, i) => (a.text.textContent = this.specimen ? KEYS[i].toUpperCase() : KEYS[i]));
    this.key = '';
    this.draw();
  }

  /** The letters as shown (for the tests). */
  letters(): string[] {
    return this.axes.map((a) => a.text.textContent ?? '');
  }

  private draw(): void {
    if (!this.shown) return;
    this.inverse.copy(this.viewer.camera.quaternion).invert();
    const seen = this.directions.map((d) => this.v.set(d[0], d[1], d[2]).normalize().applyQuaternion(this.inverse).toArray() as Vec3);
    const key = seen.map((s) => s.map((c) => c.toFixed(3)).join()).join(';');
    if (key === this.key) return;
    this.key = key;
    const c = SIZE / 2;
    seen.forEach(([x, y, z], i) => {
      const a = this.axes[i];
      a.line.setAttribute('x2', (c + LENGTH * x).toFixed(2));
      a.line.setAttribute('y2', (c - LENGTH * y).toFixed(2));
      // the letter beyond the end, along the axis as seen (an axis seen end on: next to the centre)
      const flat = Math.hypot(x, y);
      const ux = flat > 1e-3 ? x / flat : 0.7, uy = flat > 1e-3 ? y / flat : 0.7;
      const r = LENGTH * flat + LETTER_GAP;
      a.text.setAttribute('x', (c + r * ux).toFixed(2));
      a.text.setAttribute('y', (c - r * uy).toFixed(2));
      a.group.classList.toggle('is-away', z < AWAY);
    });
    // the nearest drawn last, over the others
    for (const i of [0, 1, 2].sort((p, q) => seen[p][2] - seen[q][2])) this.svg.append(this.axes[i].group);
  }
}
