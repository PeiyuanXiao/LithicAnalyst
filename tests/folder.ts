import type { DirectoryHandle } from '../src/io/workspace';

/** What goes wrong with a folder in memory, by path; may be changed while it is open. */
export interface FolderTrouble {
  /** Reading this file, or listing this folder, fails. */
  read?: (path: string) => boolean;
  /** Writing this file fails. */
  write?: (path: string) => boolean;
  /** How many of the tasks waiting go first, before a write of this file is in. */
  slow?: (path: string) => number;
}

const missing = () => new DOMException('missing', 'NotFoundError');
const refused = () => new DOMException('refused', 'NoModificationAllowedError');

/** A folder in memory behind the File System Access API's handles. */
export function memoryFolder(name: string, files: Map<string, Uint8Array>, trouble: FolderTrouble = {}, prefix = ''): DirectoryHandle {
  const fileHandle = (path: string) => ({
    kind: 'file' as const,
    name: path.split('/').pop()!,
    getFile: async () => {
      if (trouble.read?.(path)) throw new DOMException('cannot be read', 'NotReadableError');
      if (!files.has(path)) throw missing();
      return new File([files.get(path)! as BlobPart], path.split('/').pop()!);
    },
    createWritable: async () => {
      const parts: Uint8Array[] = [];
      return {
        write: async (d: string | Uint8Array) => void parts.push(typeof d === 'string' ? new TextEncoder().encode(d) : d),
        close: async () => {
          for (let k = trouble.slow?.(path) ?? 0; k > 0; k--) await new Promise((r) => setTimeout(r));
          if (trouble.write?.(path)) throw refused();
          const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
          let o = 0;
          for (const p of parts) out.set(p, (o += p.length) - p.length);
          files.set(path, out);
        },
      };
    },
  });
  const children = () => {
    const dirs = new Set<string>(), own: string[] = [];
    for (const p of files.keys()) {
      if (!p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length).split('/');
      if (rest.length > 1) dirs.add(rest[0]);
      else own.push(p);
    }
    return { dirs, own };
  };
  return {
    kind: 'directory',
    name,
    values: async function* () {
      if (trouble.read?.(prefix.slice(0, -1))) throw new DOMException('cannot be listed', 'NotReadableError');
      const { dirs, own } = children();
      for (const d of dirs) yield memoryFolder(d, files, trouble, `${prefix}${d}/`);
      for (const p of own) yield fileHandle(p);
    },
    getFileHandle: async (n, opts) => {
      const path = `${prefix}${n}`;
      if (!files.has(path)) {
        if (!opts?.create) throw missing();
        files.set(path, new Uint8Array());
      }
      return fileHandle(path);
    },
    getDirectoryHandle: async (n, opts) => {
      const exists = [...files.keys()].some((p) => p.startsWith(`${prefix}${n}/`));
      if (!exists && !opts?.create) throw missing();
      return memoryFolder(n, files, trouble, `${prefix}${n}/`);
    },
    removeEntry: async (n) => {
      if (!files.delete(`${prefix}${n}`)) throw missing();
    },
  };
}
