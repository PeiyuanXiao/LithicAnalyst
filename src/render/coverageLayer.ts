import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { Vec3 } from '../core/types';
import { lineMaterial } from './curveLayer';
import { dotsMaterial } from './hintLayer';
import type { Viewer } from './viewer';

/** What a distance is: the one shown, another one added, one being typed, one of a sweep. */
export type CoverageRole = 'selected' | 'other' | 'typed' | 'sweep';

type Points = ReadonlyArray<Vec3 | null>;

/** One distance on the model. Points are in the mesh's own coordinates. */
export interface CoverageItem {
  role: CoverageRole;
  /** % of the specimen's size. */
  pct: number;
  /** Its lines along an edge, one point a station (broken where one is null). */
  lines: ReadonlyArray<{ points: Points; closed: boolean }>;
  /** What lies between them and the edge: grids of points, one row a station. */
  strips?: ReadonlyArray<{ rows: ReadonlyArray<readonly Vec3[] | null>; closed: boolean }>;
  /** On a single section: what lies between its corner and the distance, drawn wide, and the point at the distance. */
  wide?: ReadonlyArray<readonly Vec3[]>;
  dots?: readonly Vec3[];
}

/**
 * How each is drawn. They lie on the model, whose colours are the same in the light and the dark theme: the accent for the one shown and
 * the one typed, near black for the others, the sweep a slate apart from both.
 */
const LOOK: Record<CoverageRole, { color: string; px: number; dash?: [number, number]; opacity: number; band: number; dot: number }> = {
  selected: { color: '#c97a10', px: 2.4, opacity: 1, band: 0.5, dot: 9 },
  typed: { color: '#c97a10', px: 2, dash: [1, 0.7], opacity: 1, band: 0.28, dot: 8 },
  other: { color: '#33332f', px: 1.6, dash: [1, 0.7], opacity: 0.9, band: 0, dot: 7 },
  sweep: { color: '#55738f', px: 1, opacity: 0.9, band: 0, dot: 4 },
};
const BAND_COLOR = '#f2a33a';
const DOT_RING = '#ffffff';
const WIDE_PX = 9;
/** Above the regions (2, 3), under the curves (10, 11). */
const ORDER: Record<CoverageRole | 'band' | 'dots', number> = { band: 6, sweep: 7, other: 8, typed: 9, selected: 9, dots: 12 };
/** Toward the eye by this share of the distance, so the strips lie over the surface they follow. */
const PULL = 0.997;

/** The stretches of a line between its nulls; a closed line's last one goes on into its first. */
function runsOf(points: Points, closed: boolean): Vec3[][] {
  const runs: Vec3[][] = [];
  let run: Vec3[] = [];
  for (const p of points) {
    if (p) run.push(p);
    else {
      if (run.length) runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  if (closed && runs.length && points[0] && points[points.length - 1]) {
    if (runs.length === 1) runs[0] = [...runs[0], runs[0][0]];
    else runs[0] = [...runs.pop()!, ...runs[0]];
  }
  return runs.filter((r) => r.length > 1);
}

/** Where the distances of the angles lie on the model: the points the angles are taken at, from the sections. Drawn in the overlay, never in a figure; nothing of it is picked. */
export class CoverageLayer {
  readonly group = new THREE.Group();
  private owned: Array<{ dispose: () => void }> = [];
  private drawn: Array<{ role: CoverageRole; pct: number; lines: number; strips: number; dots: number }> = [];

  constructor(private readonly viewer: Viewer) {
    this.group.name = 'coverage';
    viewer.overlay.add(this.group);
  }

  /** `origin`: where the mesh's own coordinates begin. `dash`: the length of a dash. */
  sync(items: readonly CoverageItem[], origin: Vec3, dash: number): void {
    this.clear();
    this.group.position.set(origin[0], origin[1], origin[2]);
    const sweep: number[] = [];
    for (const item of items) {
      const look = LOOK[item.role];
      for (const s of item.strips ?? []) this.strip(s.rows, s.closed, look.band);
      for (const w of item.wide ?? []) this.line(w, WIDE_PX, BAND_COLOR, look.band, ORDER.band);
      const runs = item.lines.flatMap((l) => runsOf(l.points, l.closed));
      // a sweep has many lines: all of them in one piece
      if (item.role === 'sweep') for (const r of runs) for (let i = 1; i < r.length; i++) sweep.push(...r[i - 1], ...r[i]);
      else for (const r of runs) this.line(r, look.px, look.color, look.opacity, ORDER[item.role], look.dash && [look.dash[0] * dash, look.dash[1] * dash]);
      if (item.dots?.length) this.dots(item.dots, look.color, look.dot);
      this.drawn.push({ role: item.role, pct: item.pct, lines: runs.length, strips: item.strips?.length ?? item.wide?.length ?? 0, dots: item.dots?.length ?? 0 });
    }
    if (sweep.length) {
      const g = new LineSegmentsGeometry();
      g.setPositions(new Float32Array(sweep));
      this.add(new LineSegments2(g, lineMaterial(LOOK.sweep.color, LOOK.sweep.px, { opacity: LOOK.sweep.opacity })), ORDER.sweep);
    }
    this.viewer.requestRender();
  }

  /** What is drawn, for the tests. */
  info(): ReadonlyArray<{ role: CoverageRole; pct: number; lines: number; strips: number; dots: number }> {
    return this.drawn;
  }

  private add(o: THREE.Object3D & { geometry: { dispose: () => void }; material: THREE.Material | THREE.Material[] }, order: number): void {
    o.frustumCulled = false;
    o.renderOrder = order;
    this.owned.push(o.geometry, o.material as THREE.Material);
    this.group.add(o);
  }

  private strip(rows: ReadonlyArray<readonly Vec3[] | null>, closed: boolean, opacity: number): void {
    const pos: number[] = [], index: number[] = [];
    const first = new Map<number, number>();
    const at = (k: number): number => {
      const known = first.get(k);
      if (known !== undefined) return known;
      const n = pos.length / 3;
      for (const p of rows[k]!) pos.push(p[0], p[1], p[2]);
      first.set(k, n);
      return n;
    };
    for (let k = 0; k < rows.length - (closed ? 0 : 1); k++) {
      const j = (k + 1) % rows.length;
      const a = rows[k], b = rows[j];
      if (!a || !b || j === k) continue;
      const p = at(k), q = at(j);
      for (let i = 0; i + 1 < a.length; i++) index.push(p + i, q + i, p + i + 1, p + i + 1, q + i, q + i + 1);
    }
    if (!index.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    const m = new THREE.MeshBasicMaterial({ color: BAND_COLOR, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
    m.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n\tmvPosition.xyz *= ${PULL};\n\tgl_Position = projectionMatrix * mvPosition;`);
    };
    m.customProgramCacheKey = () => 'lithicanalyst-pulled-band';
    this.add(new THREE.Mesh(g, m), ORDER.band);
  }

  private line(points: readonly Vec3[], px: number, color: string, opacity: number, order: number, dash?: [number, number]): void {
    if (points.length < 2 || !(opacity > 0)) return;
    const g = new LineGeometry();
    g.setPositions(new Float32Array(points.flat()));
    const l = new Line2(g, lineMaterial(color, px, { opacity, ...(dash ? { dash } : {}) }));
    if (dash) l.computeLineDistances();
    this.add(l, order);
  }

  private dots(points: readonly Vec3[], color: string, size: number): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3));
    this.add(new THREE.Points(g, dotsMaterial(color, DOT_RING, size * this.viewer.renderer.getPixelRatio(), PULL)), ORDER.dots);
  }

  clear(): void {
    this.drawn = [];
    if (!this.owned.length) return;
    this.group.clear();
    for (const x of this.owned) x.dispose();
    this.owned = [];
    this.viewer.requestRender();
  }
}
