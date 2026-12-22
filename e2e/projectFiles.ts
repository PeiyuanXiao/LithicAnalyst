import { createHash } from 'node:crypto';
import { serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Mesh } from '../tests/meshes';
import { toBinaryPly } from './fixtures/meshes';

/** A model in a folder, with its project of another session (its checksum binds it to the model). */
export function inFolder(name: string, mesh: Pick<Mesh, 'positions' | 'index'>, annotate: (s: ProjectStore) => void): Record<string, Buffer> {
  const buffer = toBinaryPly({ positions: mesh.positions, index: mesh.index } as never);
  const s = new ProjectStore({
    ...emptyProject(),
    mesh: { fileName: name, format: 'ply', fileSize: buffer.length, sha256: createHash('sha256').update(buffer).digest('hex'), vertexCount: mesh.positions.length / 3, triangleCount: mesh.index.length / 3, bboxMin: [0, 0, 0], bboxMax: [0, 0, 0] },
  });
  s.state.specimen.id = name.replace(/\.ply$/, '');
  s.state.specimen.unit = 'mm';
  annotate(s);
  return { [name]: buffer, [`LithicAnalyst/projects/${name}.lithicanalyst.json`]: Buffer.from(JSON.stringify(serializeProject(s.state, '0.1.0'))) };
}
