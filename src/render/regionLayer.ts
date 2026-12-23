import * as THREE from 'three';
import { trianglesOfPiecesSteps } from '../compute/regions';
import type { SimplifiedMesh } from '../compute/simplify';
import { runSync } from '../compute/steps';
import type { Region, RegionCode, RegionType, Scar, Vec3 } from '../core/types';
import { UNASSIGNED_COLOR } from './sequenceColor';

/** No yellow among them: yellow means selected. */
export const REGION_COLORS: Record<Exclude<RegionCode, 'scar'>, string> = {
  cortex: '#a0673a',
  joint: '#4f9fd6',
  damage: '#9a9a9a',
  flaking_surface: '#7a8f3c',
  platform: '#3f8f8a',
  // both at once: apart from either
  flaking_platform: '#7d6bc0',
  ventral: '#6a86c9',
  dorsal: '#a97ab5',
  // a core-edge flake's back: a leaf green, apart from the platform's teal, the ventral blue and the dorsal mauve
  back: '#5c9e3c',
  retouch: '#cf4488',
};

/** Retouch layers: one hue, the deepest nearest the edge. */
export const RETOUCH_LAYER_COLORS = ['#8f1b58', '#b52a75', '#cf4488', '#e27aae', '#f0aecd'];

/** The user's own types: each text its colour. */
const CUSTOM_PALETTE = ['#c05f8a', '#5f9ea0', '#7d7fc9', '#8f9a44', '#b5654a', '#4f8f6b'];

function customRegionColor(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) >>> 0;
  return CUSTOM_PALETTE[h % CUSTOM_PALETTE.length];
}

/** Scar regions are told apart by scar (its number picks the colour). */
const SCAR_PALETTE = ['#e4572e', '#29a36a', '#8e5cd9', '#17a2b8', '#2b8ac4', '#d84f9b', '#6aa84f', '#c97b2a'];

export function regionColor(type: RegionType, scarLabel: string | null, layer: number | null = null): string {
  if (type === 'retouch' && layer !== null) return RETOUCH_LAYER_COLORS[Math.min(layer, RETOUCH_LAYER_COLORS.length) - 1] ?? REGION_COLORS.retouch;
  if (type !== 'scar') return REGION_COLORS[type as Exclude<RegionCode, 'scar'>] ?? customRegionColor(type);
  const n = Number(/(\d+)$/.exec(scarLabel ?? '')?.[1] ?? 1);
  return SCAR_PALETTE[(Math.max(1, n) - 1) % SCAR_PALETTE.length];
}

/** A region's colour; with sequence colours (scar id → colour), scar regions take their scar's. */
export function regionColorOf(r: Pick<Region, 'type' | 'scarId'> & { retouchLayer?: number | null }, scars: readonly Scar[], sequences: Map<string, string> | null): string {
  if (r.type === 'scar' && sequences) return (r.scarId && sequences.get(r.scarId)) || UNASSIGNED_COLOR;
  return regionColor(r.type, r.scarId ? scars.find((s) => s.id === r.scarId)?.label ?? null : null, r.retouchLayer ?? null);
}

export interface RegionPaint {
  /** Piece of surface (component of the partition). */
  component: number;
  color: string;
  selected: boolean;
  /** Fainter than the others (e.g. a scar in no sequence while sequences are being made). */
  faded?: boolean;
}

/**
 * Translucent colour over the surface regions: one mesh per coloured piece,
 * sharing the scan's vertex buffer. It sits in the scene (not the annotation
 * overlay) so figures can include it.
 */
export class RegionLayer {
  readonly group = new THREE.Group();
  private meshes: THREE.Mesh[] = [];
  private figureStyle = false;
  /** The scan and each triangle's piece, as last synced. */
  private scan: THREE.BufferGeometry | null = null;
  private region: Uint32Array | null = null;
  /** The lighter model the pieces' lighter triangles were taken from (null: none since the last sync). */
  private lightOf: SimplifiedMesh | null = null;
  /** Fainter colours (the measure mode); applies from the next sync. */
  dimmed = false;

  /** `faint`: the upper layer, under the regions lying in it. */
  constructor(
    parent: THREE.Object3D,
    private readonly faint = false,
  ) {
    this.group.name = 'regions';
    parent.add(this.group);
  }

  /** `region[t]` is the piece of the scan's triangle t (never written to again); its vertices are re-centred, at `offset`. `triangles`: those of its pieces, where they are at hand (otherwise all of `region` is gone through for the pieces not painted yet). */
  sync(scan: THREE.BufferGeometry | null, region: Uint32Array | null, paints: RegionPaint[], offset: Vec3, triangles: ReadonlyMap<number, Uint32Array> | null = null): void {
    const wanted = new Map(paints.map((p) => [p.component, p]));
    // while the surface is parted as it was, a piece painted before keeps its triangles, whatever its colour now
    const built = new Map<number, THREE.BufferGeometry>();
    if (scan && scan === this.scan && region === this.region) {
      for (const m of this.meshes) {
        if (!wanted.has(m.userData.piece as number)) continue;
        built.set(m.userData.piece as number, m.userData.full as THREE.BufferGeometry);
        m.userData.full = undefined;
      }
    }
    this.clear();
    if (!scan?.index || !region || !paints.length) return;
    // the pieces share the scan's vertices, and so its sphere: three.js would go through all the vertices for it, once for each piece
    if (!scan.boundingSphere) scan.computeBoundingSphere();
    this.scan = scan;
    this.region = region;
    this.group.position.set(offset[0], offset[1], offset[2]);
    this.group.updateMatrixWorld(true);
    const missing = [...wanted.keys()].filter((c) => !built.has(c)), found = triangles ?? runSync(trianglesOfPiecesSteps(scan.index.array, region, missing));
    for (const c of missing) {
      const its = found.get(c);
      if (!its?.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', scan.getAttribute('position'));
      g.setIndex(new THREE.BufferAttribute(its, 1));
      g.boundingSphere = scan.boundingSphere;
      built.set(c, g);
    }
    // (always in the same order: where two pieces meet, a pixel goes by which is drawn first)
    for (const [c, g] of [...built].sort((a, b) => a[0] - b[0])) {
      const p = wanted.get(c)!;
      const common = { depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 };
      // in the view the colour multiplies the shading, so the relief of the scars shows through
      const tint = new THREE.Color(1, 1, 1).lerp(new THREE.Color(p.color), p.selected ? 0.72 : this.dimmed || p.faded ? 0.2 : this.faint ? 0.3 : 0.5);
      const view = new THREE.MeshBasicMaterial({ ...common, color: tint, transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true });
      // figures keep the plain translucent colour
      const figure = new THREE.MeshBasicMaterial({ ...common, color: p.color, transparent: true, opacity: p.selected ? 0.62 : this.faint ? 0.25 : 0.42 });
      const mesh = new THREE.Mesh(g, this.figureStyle ? figure : view);
      mesh.userData = { view, figure, piece: c, full: g };
      mesh.renderOrder = this.faint ? 2 : 3;
      this.meshes.push(mesh);
      this.group.add(mesh);
    }
  }

  /** Draw the colours as figures show them (plain translucent) instead of multiplied onto the shading. */
  useFigureStyle(on: boolean): void {
    this.figureStyle = on;
    for (const m of this.meshes) m.material = on ? m.userData.figure : m.userData.view;
  }

  /**
   * Colour the lighter model drawn in the scan's place (MeshView.useLight), or the scan again (null). A piece has the lighter
   * triangles that came from its own, so that its colour lies flush on them.
   */
  useLight(light: SimplifiedMesh | null): void {
    const region = this.region;
    // (nothing painted: nothing to colour)
    if (!region) return;
    if (light && light !== this.lightOf) {
      this.lightOf = light;
      const lists = new Map<number, number[]>(this.meshes.map((m) => [m.userData.piece as number, []]));
      for (let t = 0; t < light.source.length; t++) lists.get(region[light.source[t]])?.push(light.index[3 * t], light.index[3 * t + 1], light.index[3 * t + 2]);
      for (const m of this.meshes) {
        (m.userData.light as THREE.BufferGeometry | undefined)?.dispose();
        const g = new THREE.BufferGeometry(), full = m.userData.full as THREE.BufferGeometry;
        g.setAttribute('position', full.getAttribute('position'));
        g.setIndex(lists.get(m.userData.piece as number)!);
        g.boundingSphere = full.boundingSphere;
        m.userData.light = g;
      }
    }
    for (const m of this.meshes) m.geometry = light ? m.userData.light : m.userData.full;
  }

  clear(): void {
    this.lightOf = null;
    this.scan = null;
    this.region = null;
    for (const m of this.meshes) {
      for (const g of [m.userData.full, m.userData.light] as Array<THREE.BufferGeometry | undefined>) {
        g?.setIndex(null);
        g?.dispose();
      }
      (m.userData.view as THREE.Material).dispose();
      (m.userData.figure as THREE.Material).dispose();
      this.group.remove(m);
    }
    this.meshes = [];
  }
}
