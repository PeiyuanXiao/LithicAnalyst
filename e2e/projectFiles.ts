import { createHash } from 'node:crypto';
import { addLandmark, addScarVector } from '../src/core/actions';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { MeshInfo } from '../src/core/types';
import type { Mesh } from '../tests/meshes';
import { boxPoint, toBinaryPly, type Vec3 } from './fixtures/meshes';

export const sha256 = (b: Buffer): string => createHash('sha256').update(b).digest('hex');

/** Where a folder keeps a model's project file. */
export const projectPath = (model: string): string => `LithicAnalyst/projects/${model}.lithicanalyst.json`;

/** Of the paths of a folder, where it keeps the files another one took the place of; `model`: those of one model. */
export const backupsAmong = (paths: readonly string[], model = ''): string[] => paths.filter((p) => p.startsWith(`LithicAnalyst/backups/${model}`));

/** How much a project file holds (null: there is none), and which model it was made on. */
export function held(text: string | null): { arrows: number; landmarks: number; notes: string; annotator: string; sha256: string | null } | null {
  if (text === null) return null;
  const { scars, landmarks, specimen, mesh } = parseProjectFile(JSON.parse(text));
  return { arrows: scars.length, landmarks: landmarks.length, notes: specimen.notes, annotator: specimen.annotator, sha256: mesh?.sha256 ?? null };
}

/** Annotations on the top of a box of height `h`: this many arrows side by side, landmarks in a row. */
export const annotated = (arrows: number, landmarks = 0, h = 10) => (s: ProjectStore): void => {
  const up: Vec3 = [0, 0, 1];
  for (let i = 0; i < arrows; i++) addScarVector(s, { start: boxPoint(-15, -8 + i, h / 2), end: boxPoint(-6, -8 + i, h / 2), startNormal: up, endNormal: up });
  for (let i = 0; i < landmarks; i++) addLandmark(s, boxPoint(-15 + 5 * i, 8, h / 2));
};

/** The project file of a model in a folder, made in another session (its checksum binds it to the model's bytes); `about`: what it says of the model besides. */
export function projectOn(path: string, model: Buffer, annotate: (s: ProjectStore) => void, about: Partial<MeshInfo> = {}): Record<string, Buffer> {
  const name = path.split('/').pop()!;
  const s = new ProjectStore({
    ...emptyProject(),
    mesh: { fileName: name, format: 'ply', fileSize: model.length, sha256: sha256(model), vertexCount: 0, triangleCount: 0, bboxMin: [0, 0, 0], bboxMax: [0, 0, 0], ...about },
  });
  s.state.specimen.id = name.replace(/\.[^.]+$/, '');
  s.state.specimen.unit = 'mm';
  annotate(s);
  return { [projectPath(path)]: Buffer.from(JSON.stringify(serializeProject(s.state, '0.1.0'))) };
}

/** A model in a folder, with its project of another session. */
export function inFolder(name: string, mesh: Pick<Mesh, 'positions' | 'index'>, annotate: (s: ProjectStore) => void): Record<string, Buffer> {
  const buffer = toBinaryPly({ positions: mesh.positions, index: mesh.index } as never);
  return { [name]: buffer, ...projectOn(name, buffer, annotate, { vertexCount: mesh.positions.length / 3, triangleCount: mesh.index.length / 3 }) };
}
