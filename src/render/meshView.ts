import * as THREE from 'three';
import type { LoadedMesh } from '../io/loadMesh';

export type ShadingMode = 'plain' | 'scan' | 'curvature' | 'height' | 'symmetry';

const STONE = new THREE.Color().setRGB(0.78, 0.77, 0.74, THREE.SRGBColorSpace);

/** The scan's appearance: material, shading mode and colour attributes. */
export class MeshView {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshStandardMaterial;
  private mode: ShadingMode = 'plain';
  private curvatureColors: Float32Array | null = null;
  private heightColors: Float32Array | null = null;
  private symmetryColors: Float32Array | null = null;
  /** Colours shown for a while over any shading (the deviation of a symmetry reference whose row is pointed at). */
  private overrideColors: Float32Array | null = null;

  /** The lighter model in the scan's place while a preview is drawn. */
  private light: THREE.Mesh | null = null;

  constructor(readonly loaded: LoadedMesh) {
    this.material = new THREE.MeshStandardMaterial({
      color: STONE,
      roughness: 0.62,
      metalness: 0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    this.mesh = new THREE.Mesh(loaded.geometry, this.material);
    this.mesh.name = 'scan';
  }

  /** A lighter model for previews (compute/simplify.ts): its triangles, on the scan's own vertices. */
  setLight(index: Uint32Array): void {
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.BufferAttribute(index, 1));
    this.light = new THREE.Mesh(g, this.material);
    this.light.name = 'scan-light';
    this.light.frustumCulled = false;
  }

  /** Draw the lighter model instead of the scan, or the scan again. The scan stays what the pointer and the figure's overlays are tested on. */
  useLight(on: boolean): void {
    const light = this.light;
    if (!light) return;
    if (on) {
      // the same vertices, normals and colours, as they are now
      const from = this.loaded.geometry;
      for (const name of ['position', 'normal', 'color']) {
        const a = from.getAttribute(name);
        if (a) light.geometry.setAttribute(name, a);
        else light.geometry.deleteAttribute(name);
      }
      light.position.copy(this.mesh.position);
      light.quaternion.copy(this.mesh.quaternion);
      light.scale.copy(this.mesh.scale);
      light.castShadow = this.mesh.castShadow;
      light.receiveShadow = this.mesh.receiveShadow;
      this.mesh.parent?.add(light);
    } else light.removeFromParent();
    this.mesh.visible = !on;
  }

  private disposeLight(): void {
    const g = this.light?.geometry;
    if (!g) return;
    // (the scan's own buffers are not this mesh's to free)
    for (const name of Object.keys(g.attributes)) g.deleteAttribute(name);
    g.dispose();
  }

  get shading(): ShadingMode {
    return this.mode;
  }

  get hasScanColors(): boolean {
    return !!this.loaded.scanColors;
  }

  setRoughness(r: number): void {
    this.material.roughness = r;
  }

  setCurvatureColors(colors: Float32Array | null): void {
    this.curvatureColors = colors;
    if (this.mode === 'curvature') this.apply();
  }

  /** The colours of the shading by height (null: none yet, the stone colour meanwhile). */
  setHeightColors(colors: Float32Array | null): void {
    this.heightColors = colors;
    if (this.mode === 'height') this.apply();
  }

  /** The colours of the shading by mirror deviation (null: none yet, the stone colour meanwhile). */
  setSymmetryColors(colors: Float32Array | null): void {
    this.symmetryColors = colors;
    if (this.mode === 'symmetry') this.apply();
  }

  /** Colours over the shading for a while (null: the shading again). */
  setOverrideColors(colors: Float32Array | null): void {
    if (colors === this.overrideColors) return;
    this.overrideColors = colors;
    this.apply();
  }

  setShading(mode: ShadingMode): void {
    if (mode === 'scan' && !this.loaded.scanColors) mode = 'plain';
    this.mode = mode;
    this.apply();
  }

  private apply(): void {
    const g = this.loaded.geometry;
    const data =
      this.overrideColors ??
      (this.mode === 'scan' ? this.loaded.scanColors : this.mode === 'curvature' ? this.curvatureColors : this.mode === 'height' ? this.heightColors : this.mode === 'symmetry' ? this.symmetryColors : null);
    if (data) {
      const attr = g.getAttribute('color') as THREE.BufferAttribute | undefined;
      if (attr && attr.array.length === data.length) {
        (attr.array as Float32Array).set(data);
        attr.needsUpdate = true;
      } else {
        g.setAttribute('color', new THREE.BufferAttribute(data.slice(), 3));
      }
      this.material.vertexColors = true;
      this.material.color.set(0xffffff);
    } else {
      this.material.vertexColors = false;
      this.material.color.copy(STONE);
    }
    this.material.needsUpdate = true;
  }

  dispose(): void {
    this.disposeLight();
    this.loaded.geometry.disposeBoundsTree?.();
    this.loaded.geometry.dispose();
    this.material.dispose();
  }
}
