import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { sha256Hex } from '../compute/hash';
import { removeDegenerateTriangles, weldExact, weldIndexed } from '../compute/weld';
import type { MeshFormat, Vec3 } from '../core/types';
import { plyPolygons } from './plyPolygons';

/**
 * Reading mesh files into indexed meshes, without anything of the viewer, so
 * that a worker can do it too (batch runs). PLY, STL and OBJ are parsed with
 * the three.js loaders; vertices with identical coordinates are joined.
 */

export class MeshLoadError extends Error {
  constructor(readonly code: 'unsupported' | 'empty' | 'pointcloud' | 'coarse' | 'parse', message: string) {
    super(message);
  }
}

export const SUPPORTED_EXTENSIONS = ['ply', 'stl', 'obj'] as const;

export function extensionOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name.toLowerCase());
  return m ? m[1] : '';
}

/** Read and parse a mesh file (positions in original coordinates, indexed). */
export async function readMeshFile(file: File, onStage?: (stage: string) => Promise<void> | void): Promise<RawMesh> {
  const ext = extensionOf(file.name);
  if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext))
    throw new MeshLoadError('unsupported', `Unsupported file type ".${ext}".`);
  await onStage?.('reading');
  const buffer = await file.arrayBuffer();
  await onStage?.('hashing');
  const sha256 = await sha256Hex(buffer);
  await onStage?.('parsing');
  return parseMeshBuffer(file.name, file.size, buffer, sha256);
}

/**
 * A binary STL file up to its last triangle: three.js takes one that begins with "solid" and has some bytes more at its end for text. (Where a
 * binary file has its number of triangles, a text gives a number that there is no room for.)
 */
function stlWithoutTail(buffer: ArrayBuffer): ArrayBuffer {
  const count = buffer.byteLength > 84 ? new DataView(buffer).getUint32(80, true) : 0;
  const end = 84 + 50 * count;
  return count && end < buffer.byteLength ? buffer.slice(0, end) : buffer;
}

/** Parse the bytes of a mesh file whose checksum is known (positions in original coordinates, indexed). */
export function parseMeshBuffer(fileName: string, fileSize: number, buffer: ArrayBuffer, sha256: string): RawMesh {
  const ext = extensionOf(fileName);
  if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext))
    throw new MeshLoadError('unsupported', `Unsupported file type ".${ext}".`);
  let positions: Float32Array;
  let index: Uint32Array | null = null;
  let colors: Float32Array | null = null;

  try {
    if (ext === 'ply') {
      const polygons = plyPolygons(buffer);
      const loader = new PLYLoader();
      // (for colours and texture coordinates of the faces the loader takes the vertices apart; neither is used)
      if (polygons) loader.setPropertyNameMapping({ texcoord: '-', ...(polygons.colours ? { red: '-', green: '-', blue: '-' } : {}) });
      const g = loader.parse(buffer);
      positions = new Float32Array(g.getAttribute('position').array as ArrayLike<number>);
      if (g.index || polygons) {
        const own = g.index?.array ?? [];
        index = new Uint32Array(own.length + (polygons?.index.length ?? 0));
        index.set(own);
        if (polygons) index.set(polygons.index, own.length);
      }
      const c = g.getAttribute('color');
      if (c && c.count === positions.length / 3) colors = new Float32Array(c.array as ArrayLike<number>);
      if (!index) {
        if (positions.length % 9 !== 0 || positions.length === 0)
          throw new MeshLoadError('pointcloud', 'This PLY file has no faces (point cloud).');
        const w = weldExact(positions);
        positions = w.positions;
        index = w.index;
        colors = null;
      } else {
        // some writers give every face vertices of its own: join the faces at coincident corners
        const w = weldIndexed(positions, index, colors);
        positions = w.positions;
        index = removeDegenerateTriangles(w.index);
        colors = w.colors;
      }
    } else if (ext === 'stl') {
      const g = new STLLoader().parse(stlWithoutTail(buffer));
      const w = weldExact(new Float32Array(g.getAttribute('position').array as ArrayLike<number>));
      positions = w.positions;
      index = w.index;
    } else {
      const text = new TextDecoder().decode(buffer);
      const group = new OBJLoader().parse(text);
      const parts: Float32Array[] = [];
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && m.geometry) {
          const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
          parts.push(new Float32Array(g.getAttribute('position').array as ArrayLike<number>));
        }
      });
      const total = parts.reduce((s, p) => s + p.length, 0);
      const soup = new Float32Array(total);
      let o = 0;
      for (const p of parts) {
        soup.set(p, o);
        o += p.length;
      }
      const w = weldExact(soup);
      positions = w.positions;
      index = w.index;
    }
  } catch (e) {
    if (e instanceof MeshLoadError) throw e;
    throw new MeshLoadError('parse', `Could not read the file: ${(e as Error).message}`);
  }

  return {
    positions,
    index: index!,
    colors,
    fileName,
    format: ext as MeshFormat,
    fileSize,
    sha256,
  };
}

export interface RawMesh {
  /** Positions in original coordinates. */
  positions: Float32Array;
  index: Uint32Array;
  colors: Float32Array | null;
  fileName: string;
  format: MeshFormat;
  fileSize: number;
  sha256: string;
}

/**
 * How large the step between two coordinates may be, as a share of the mesh's mean edge. Coordinates are kept in 32 bits: the further from the
 * origin, the coarser. On a sphere far from it along all three axes the vertices, moved to the next step, make its area too large by
 * step² / (6 · edge²): 0.1 % here (tests/readMesh.test.ts).
 */
export const COARSE_COORDINATES = 0.08;

/** The triangles looked at for the mean edge, evenly spread over the mesh. */
const EDGE_SAMPLES = 100000;

/** A model no larger than so many steps has no triangle left. */
const COLLAPSED_STEPS = 8;

/** The step between two numbers of 32 bits as large as `x`. */
const floatStep = (x: number): number => (x > 0 ? 2 ** (Math.floor(Math.log2(x)) - 23) : 0);

/** The step of coordinates as large as `largest`, as a share of the mean length of the triangles' sides (`positions` may be moved to the origin). */
export function coordinateStep(positions: ArrayLike<number>, index: ArrayLike<number>, largest: number): number {
  const every = 3 * Math.ceil(index.length / 3 / EDGE_SAMPLES);
  let sum = 0, sides = 0;
  for (let i = 0; i + 2 < index.length; i += every)
    for (let k = 0; k < 3; k++) {
      const a = 3 * index[i + k], b = 3 * index[i + ((k + 1) % 3)];
      const l = Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]);
      // (a vertex may have an invalid coordinate)
      if (!(l >= 0)) continue;
      sum += l;
      sides++;
    }
  return sides ? (floatStep(largest) * sides) / sum : 0;
}

/**
 * The mesh as the app measures it: positions relative to the bounding-box
 * centre (float precision for large coordinates) and the triangles without
 * degenerate ones (a copy: the BVH build reorders the index in place).
 * `coarse`: it lies too far from the origin for its coordinates to be precise (COARSE_COORDINATES).
 */
export function centredMesh(raw: RawMesh): { positions: Float32Array; index: Uint32Array; offset: Vec3; min: Vec3; max: Vec3; coarse: boolean } {
  const cleaned = removeDegenerateTriangles(raw.index);
  const index = cleaned === raw.index ? cleaned.slice() : cleaned;
  const n = raw.positions.length / 3;

  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const v = raw.positions[3 * i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const largest = Math.max(...min.map(Math.abs), ...max.map(Math.abs));
  if (n < 3 || index.length < 3)
    throw Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) < COLLAPSED_STEPS * floatStep(largest)
      ? new MeshLoadError('coarse', 'The coordinates are too large to be precise.')
      : new MeshLoadError('empty', 'The file contains no triangles.');
  if (!min.every(Number.isFinite) || !max.every(Number.isFinite))
    throw new MeshLoadError('parse', 'The file contains invalid coordinates.');
  const offset: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const local = new Float32Array(raw.positions.length);
  for (let i = 0; i < n; i++) {
    local[3 * i] = raw.positions[3 * i] - offset[0];
    local[3 * i + 1] = raw.positions[3 * i + 1] - offset[1];
    local[3 * i + 2] = raw.positions[3 * i + 2] - offset[2];
  }
  return { positions: local, index, offset, min, max, coarse: coordinateStep(local, index, largest) > COARSE_COORDINATES };
}
