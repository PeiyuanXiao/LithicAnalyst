import { sectionBallAt, sectionChordsAt, sectionPointsAt, wayWithin, type EdgeAngleMethod, type EdgeSection } from '../compute/edgeAngle';
import { distanceAt } from '../compute/sampling';
import { fmtNum, fmtPct, fmtQuantity, quantityUnit } from '../core/format';
import type { Vec3 } from '../core/types';
import type { CoverageRole } from '../render/coverageLayer';
import { scaleBarLength } from '../render/figure';
import { clear, h } from './dom';
import { t } from './i18n';

const SVG = 'http://www.w3.org/2000/svg';

function svg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

/** One station of an edge, and the distances on its section. */
export interface EdgeSectionContent {
  curveId: string;
  /** The curve's label. */
  curve: string;
  station: number;
  count: number;
  position: number;
  unit: string;
  /** The specimen's size (null: the mesh is not closed, no distance is drawn). */
  size: number | null;
  section: EdgeSection;
  marks: ReadonlyArray<{ role: CoverageRole; pct: number; d: number }>;
  method: EdgeAngleMethod;
  /** The angle of the method at the distance shown; null while one is being typed. */
  angle: number | null;
  /** The chord of the two lines. */
  chord: number;
}

const WIDTH = 420;
const HEIGHT = 210;
const MARGIN = { x: 34, top: 24, bottom: 26 };
/** The outline goes this much past the farthest distance; without any, this share of the specimen's size each way. */
const PAST = 1.3;
const FALLBACK_PCT = 15;
const DOT_PX: Record<CoverageRole, number> = { selected: 4.5, typed: 4, other: 3.2, sweep: 0 };
const TICK_PX = 7;
const ARC_PX = 22;
/** The two lines are drawn to where they meet, unless that lies farther off than this many of their distance. */
const MEET_REACH = 2;

type P2 = [number, number];

/**
 * The profile panel's page for an edge angle: the section at one station, its edge at the top, with every distance on both sides of it, and how
 * the method shown takes the angle at the distance shown. Everything drawn is of the section the angles were measured on (compute/edgeAngle.ts).
 */
export class EdgeSectionPage {
  readonly el: HTMLElement;
  private readonly plot: SVGSVGElement;
  private readonly slider: HTMLInputElement;
  private readonly station: HTMLElement;
  private readonly position: HTMLElement;
  /** The slider went to another station. */
  onMove: (station: number) => void = () => {};

  constructor() {
    this.station = h('span', { id: 'edge-section-station' });
    this.position = h('span', { class: 'mono', id: 'edge-section-position' });
    this.slider = h('input', { type: 'range', id: 'edge-section-slider', class: 'profile-slider', min: 0, max: 0, step: 1, value: 0, 'aria-label': t('edge.station') }) as HTMLInputElement;
    this.slider.addEventListener('input', () => this.onMove(Number(this.slider.value)));
    this.plot = svg('svg', { id: 'edge-section', class: 'profile-svg edge-section', width: WIDTH, height: HEIGHT, viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: 'img', 'aria-label': t('profile.page.edge') }) as SVGSVGElement;
    this.el = h('div', { class: 'profile-content', id: 'edge-section-page', hidden: true }, h('div', { class: 'edge-section-head' }, this.station, this.position), this.plot, this.slider);
  }

  set(c: EdgeSectionContent | null): void {
    clear(this.plot);
    if (!c) return;
    const u = quantityUnit('length', c.unit);
    this.station.textContent = `${c.curve} · ${t('edge.station')} ${c.station + 1} / ${c.count}`;
    this.position.textContent = `${fmtQuantity('length', c.position)}${u ? ` ${u}` : ''}`;
    this.slider.max = String(c.count - 1);
    if (Number(this.slider.value) !== c.station) this.slider.value = String(c.station);
    this.plot.setAttribute('data-station', String(c.station));
    this.draw(c);
  }

  private draw(c: EdgeSectionContent): void {
    const s = this.plot;
    const { edge: A, ways, normal, out } = c.section;
    if (!A || !ways || !normal || !out) return;
    // across the edge to the right (the first way's side), out of the specimen up
    const right: Vec3 = [normal[1] * out[2] - normal[2] * out[1], normal[2] * out[0] - normal[0] * out[2], normal[0] * out[1] - normal[1] * out[0]];
    const flat = (p: Vec3): P2 => {
      const v = [p[0] - A[0], p[1] - A[1], p[2] - A[2]];
      return [v[0] * right[0] + v[1] * right[1] + v[2] * right[2], v[0] * out[0] + v[1] * out[1] + v[2] * out[2]];
    };
    const whole = Math.max(...ways.map((w) => w.along[w.along.length - 1]));
    const farthest = c.marks.reduce((m, x) => Math.max(m, x.d), 0) || (distanceAt(c.size, FALLBACK_PCT) ?? whole);
    const arms = ways.map((w) => wayWithin(w, PAST * farthest).map(flat));
    const line = [...[...arms[1]].reverse(), ...arms[0].slice(1)];
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (const [x, y] of line) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const scale = Math.min((WIDTH - 2 * MARGIN.x) / Math.max(x1 - x0, 1e-9), (HEIGHT - MARGIN.top - MARGIN.bottom) / Math.max(y1 - y0, 1e-9));
    const cx = WIDTH / 2 - ((x0 + x1) / 2) * scale, cy = MARGIN.top + y1 * scale + (HEIGHT - MARGIN.top - MARGIN.bottom - (y1 - y0) * scale) / 2;
    const at = (p: P2): P2 => [cx + p[0] * scale, cy - p[1] * scale];
    const path = (pts: readonly P2[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${at(p).map((v) => v.toFixed(2)).join(' ')}`).join('');
    const stroke = (pts: readonly P2[], cls: string, id?: string) => s.append(svg('path', { d: path(pts), class: cls, ...(id ? { id } : {}) }));
    s.append(svg('path', { d: `${path(line)}Z`, class: 'edge-section-body' }));
    stroke(line, 'profile-line', 'edge-section-line');

    // the sweep: ticks out of the surface, as on a ruler
    for (const m of c.marks) {
      if (m.role !== 'sweep') continue;
      sectionPointsAt(c.section, m.d).forEach((p, side) => {
        if (!p) return;
        const w = ways[side], q = flat(p);
        const before = flat(wayWithin(w, m.d * 0.98).at(-1)!);
        const l = Math.hypot(q[0] - before[0], q[1] - before[1]) || 1;
        const tx = (q[0] - before[0]) / l, ty = (q[1] - before[1]) / l;
        const n: P2 = side === 0 ? [-ty, tx] : [ty, -tx];
        const a = at(q);
        s.append(svg('line', { x1: a[0], y1: a[1], x2: a[0] + n[0] * TICK_PX, y2: a[1] - n[1] * TICK_PX, class: 'edge-section-tick', 'data-pct': m.pct }));
      });
    }
    const shown = c.marks.find((m) => m.role === 'selected');
    if (shown) this.construction(c, shown.d, flat, at, stroke);
    for (const m of c.marks) {
      if (m.role === 'sweep') continue;
      sectionPointsAt(c.section, m.d).forEach((p, side) => {
        if (!p) return;
        const [x, y] = at(flat(p));
        s.append(svg('circle', { cx: x, cy: y, r: DOT_PX[m.role], class: `edge-section-dot is-${m.role}`, 'data-pct': m.pct }));
        const label = svg('text', { x: x + (side === 0 ? 8 : -8), y: y + 3.5, class: `profile-label${m.role === 'other' ? '' : ' is-shown'}`, 'text-anchor': side === 0 ? 'start' : 'end' });
        label.textContent = fmtPct(m.pct);
        s.append(label);
      });
    }
    const e = at([0, 0]);
    s.append(svg('circle', { cx: e[0], cy: e[1], r: 3, class: 'profile-point' }));
    if (c.angle !== null) {
      const text = svg('text', { x: WIDTH - 8, y: 16, class: 'edge-section-angle', id: 'edge-section-angle', 'text-anchor': 'end' });
      text.textContent = `${fmtQuantity('angle', c.angle)}°`;
      s.append(text);
    }
    const len = scaleBarLength((WIDTH - 2 * MARGIN.x) / scale).length;
    if (len > 0) {
      s.append(svg('line', { x1: 8, x2: 8 + len * scale, y1: HEIGHT - 6, y2: HEIGHT - 6, class: 'profile-scale' }));
      const text = svg('text', { x: 8, y: HEIGHT - 11, class: 'profile-label' });
      text.textContent = `${fmtNum(len, len < 1 ? 2 : 0)}${c.unit ? ` ${c.unit}` : ''}`;
      s.append(text);
    }
  }

  /** How the method takes the angle at `d`: the two chords from the edge; the two lines, carried to where they meet; what the surface average takes on each side. */
  private construction(c: EdgeSectionContent, d: number, flat: (p: Vec3) => P2, at: (p: P2) => P2, stroke: (pts: readonly P2[], cls: string, id?: string) => void): void {
    const cls = 'edge-section-construction';
    const arc = (from: P2, a: P2, b: P2) => {
      const [x, y] = at(from);
      const dir = (p: P2) => Math.atan2(-(p[1] - from[1]), p[0] - from[0]);
      const a0 = dir(a);
      let sweep = dir(b) - a0;
      while (sweep > Math.PI) sweep -= 2 * Math.PI;
      while (sweep < -Math.PI) sweep += 2 * Math.PI;
      this.plot.append(svg('path', { d: `M${x + ARC_PX * Math.cos(a0)} ${y + ARC_PX * Math.sin(a0)}A${ARC_PX} ${ARC_PX} 0 0 ${sweep > 0 ? 1 : 0} ${x + ARC_PX * Math.cos(a0 + sweep)} ${y + ARC_PX * Math.sin(a0 + sweep)}`, class: 'edge-section-arc' }));
    };
    if (c.method === 'three_points') {
      const [p, q] = sectionPointsAt(c.section, d);
      if (!p || !q) return;
      const a = flat(p), b = flat(q);
      stroke([a, [0, 0], b], cls, 'edge-section-three-points');
      arc([0, 0], a, b);
      return;
    }
    if (c.method === 'two_lines') {
      const chords = sectionChordsAt(c.section, d, c.chord);
      if (!chords) return;
      const [one, other] = chords.map((k) => [flat(k[0]), flat(k[1])] as [P2, P2]);
      const u: P2 = [one[1][0] - one[0][0], one[1][1] - one[0][1]], v: P2 = [other[1][0] - other[0][0], other[1][1] - other[0][1]];
      const det = u[0] * v[1] - u[1] * v[0];
      const k = det ? ((other[0][0] - one[0][0]) * v[1] - (other[0][1] - one[0][1]) * v[0]) / det : NaN;
      const meet: P2 = [one[0][0] + k * u[0], one[0][1] + k * u[1]];
      if (Math.hypot(...meet) <= MEET_REACH * d) {
        stroke([one[1], meet, other[1]], 'edge-section-extended');
        arc(meet, one[1], other[1]);
      }
      stroke(one, cls, 'edge-section-two-lines');
      stroke(other, cls);
      return;
    }
    const sides = sectionBallAt(c.section, d);
    sides?.forEach((pts, i) => stroke(pts.map(flat), cls, i ? undefined : 'edge-section-surface'));
  }
}
