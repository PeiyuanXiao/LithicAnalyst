import { readFileSync } from 'node:fs';
import type { Vec3 } from '../../src/core/types';
import type { Mesh } from '../meshes';

/**
 * Two edges made by a program (stage 34p), with the numbers a script written apart from this code (after Muller, Sharon & Grosman 2025)
 * gives for them: edge.csv, a curve alone; blunt-edge.csv, a curve along the mesh edges of blunt.obj, a handaxe with a blunt stretch.
 */
const read = (name: string): string[] => readFileSync(new URL(`./${name}`, import.meta.url), 'utf8').trim().split(/\r?\n/);
const points = (name: string): Vec3[] => read(name).slice(1).map((l) => l.split(',').map(Number) as Vec3);

export const exampleEdge = (): Vec3[] => points('edge.csv');
/** The same edge, and others along it or along its sharp part alone (blunt-open, blunt-open-2). */
export const bluntLine = (name: string): Vec3[] => points(`${name}.csv`);
export const bluntEdge = (): Vec3[] => bluntLine('blunt-edge');
export function bluntMesh(): Mesh {
  const positions: number[] = [], index: number[] = [];
  for (const l of read('blunt.obj')) {
    const [kind, ...x] = l.split(' ');
    if (kind === 'v') positions.push(...x.map(Number));
    else if (kind === 'f') index.push(...x.map((v) => Number(v) - 1));
  }
  return { positions: Float32Array.from(positions), index: Uint32Array.from(index) };
}
