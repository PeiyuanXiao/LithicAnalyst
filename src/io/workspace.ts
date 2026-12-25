import { extensionOf, SUPPORTED_EXTENSIONS } from './readMesh';

/**
 * A folder of models, read with its subfolders. Chrome and Edge open it through
 * the File System Access API and can write into it; elsewhere the folder is read
 * from a directory upload and is read-only (files are downloaded instead).
 *
 * The app's own files go into `LithicAnalyst/` at the top of the folder:
 * `projects/<model path>.lithicanalyst.json`, `backups/<model path>.<time>.json`
 * (project files that others took the place of), `exports/<time>/…` and
 * `figures/<time>/…`. Paths are relative to the folder, with `/`.
 */
export interface Workspace {
  name: string;
  /** False: what is written is kept for the session only (`session`), to be downloaded. */
  writable: boolean;
  /** Model files, by path, sorted. */
  meshes: string[];
  /** Project files, by path: those in LithicAnalyst/projects/ and (from earlier versions) any next to the models. */
  projects: string[];
  /** IGES files (scar vectors from other programs), by path. */
  iges: string[];
  /** Project files that a subfolder has of its own, from when it was opened by itself: where each is, and where this folder would keep it. */
  nested: NestedProject[];
  /** Subfolders that could not be read, by path: left out, the rest is open. */
  unread: string[];
  has(path: string): boolean;
  /** A file or folder at this path (also one the listing leaves out, such as earlier exports). */
  exists(path: string): Promise<boolean>;
  read(path: string): Promise<File>;
  /** What a file holds on the disk now, whatever the listing says; null: there is none. */
  bytesOf(path: string): Promise<Uint8Array | null>;
  /** Folders on the way are created. */
  write(path: string, data: string | Uint8Array): Promise<void>;
  /** Take a file away (a read-only folder: out of the listing). */
  remove(path: string): Promise<void>;
  /** A read-only folder's files written since it was opened, by path, and what a file holds in the folder itself (null: a writable folder). */
  session: { written: ReadonlyMap<string, string | Uint8Array>; original(path: string): Promise<Uint8Array | null> } | null;
}

export interface NestedProject {
  from: string;
  to: string;
}

interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string | Uint8Array): Promise<void>; close(): Promise<void>; abort?(): Promise<void> }>;
}

export interface DirectoryHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<FileHandle | DirectoryHandle>;
  getFileHandle(name: string, opts?: { create?: boolean }): Promise<FileHandle>;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirectoryHandle>;
  removeEntry?(name: string): Promise<void>;
}

/** The folder the app keeps its files in. */
export const APP_DIR = 'LithicAnalyst';

/** What the models of this folder are all measured with alike: the angles' distances, the length fitted under a retouch, the level of the bulb's outline. */
export const SAMPLING_FILE = `${APP_DIR}/sampling.json`;

/** Which points the flakes of this folder have for geometric morphometrics: every one the same. */
export const GM_CONFIG_FILE = `${APP_DIR}/gm-config.json`;

/** The frame the cores and generic specimens of this folder are given when they are opened without one. */
export const DEFAULT_FRAME_FILE = `${APP_DIR}/default-frame.json`;

/** The folder's own settings: neither model nor project, but they are read when it is opened. */
const isFolderSettings = (path: string): boolean => path === SAMPLING_FILE || path === GM_CONFIG_FILE || path === DEFAULT_FRAME_FILE;

/** Where the folder keeps its models' project files, and where those go that others took the place of. */
export const PROJECTS_DIR = `${APP_DIR}/projects`;
export const BACKUPS_DIR = `${APP_DIR}/backups`;

const PROJECT_END = '.lithicanalyst.json';

/** Where a model's project file goes: `site1/EXP03.ply` → `LithicAnalyst/projects/site1/EXP03.ply.lithicanalyst.json`. */
export const projectPathFor = (meshPath: string): string => `${PROJECTS_DIR}/${meshPath}${PROJECT_END}`;

/** The model a project file is kept for by its place in `LithicAnalyst/projects/`, whether the folder has it or not (null: not kept there for a model). */
export const modelPathOf = (projectPath: string): string | null =>
  projectPath.startsWith(`${PROJECTS_DIR}/`) && projectPath.endsWith(PROJECT_END) ? projectPath.slice(PROJECTS_DIR.length + 1, -PROJECT_END.length) : null;

/** A file's name without its folders. */
export const baseName = (path: string): string => path.split('/').pop() ?? path;

/** Where earlier versions kept it: next to the model, without the extension (`site1/EXP03.lithicanalyst.json`). */
export const legacyProjectPathFor = (meshPath: string): string => `${meshPath.replace(/\.[^./]+$/, '')}${PROJECT_END}`;

const isMesh = (name: string) => (SUPPORTED_EXTENSIONS as readonly string[]).includes(extensionOf(name));
const isJson = (name: string) => extensionOf(name) === 'json';
const isIges = (name: string) => ['igs', 'iges'].includes(extensionOf(name));
const byPath = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** A folder that is not read: one starting with ".", or the app's own (other than its projects at the top). */
function skipDir(parts: readonly string[]): boolean {
  if (parts.some((p) => p.startsWith('.'))) return true;
  const app = parts.indexOf(APP_DIR);
  if (app < 0) return false;
  // only LithicAnalyst/projects/… at the top of the folder is read
  return app > 0 || (parts.length > 1 && parts[1] !== 'projects');
}

/**
 * A subfolder's own project file, from when it was opened by itself (`site1/LithicAnalyst/projects/EXP03.ply.lithicanalyst.json`), and
 * where this folder would keep it (`LithicAnalyst/projects/site1/EXP03.ply.lithicanalyst.json`); null: not one of those.
 */
export function nestedProject(path: string): NestedProject | null {
  const parts = path.split('/');
  const app = parts.indexOf(APP_DIR);
  if (app < 1 || parts.lastIndexOf(APP_DIR) !== app || parts[app + 1] !== 'projects' || parts.length < app + 3 || !path.endsWith(PROJECT_END) || parts.some((p) => p.startsWith('.'))) return null;
  return { from: path, to: [PROJECTS_DIR, ...parts.slice(0, app), ...parts.slice(app + 2)].join('/') };
}

/** A folder on the way to such project files: only they are read in it. */
const toNested = (parts: readonly string[]): boolean => {
  const app = parts.indexOf(APP_DIR);
  return app > 0 && parts.lastIndexOf(APP_DIR) === app && !parts.some((p) => p.startsWith('.')) && (parts.length === app + 1 || parts[app + 1] === 'projects');
};

/** What a file of the folder is: a model, a project file, an IGES file, or none of them. */
export function classify(path: string): 'mesh' | 'project' | 'iges' | null {
  const parts = path.split('/');
  const name = parts.pop()!;
  if (skipDir(parts)) return null;
  if (parts[0] === APP_DIR) return parts[1] === 'projects' && isJson(name) ? 'project' : null;
  if (isMesh(name)) return 'mesh';
  if (isIges(name)) return 'iges';
  return isJson(name) ? 'project' : null;
}

/** The IGES file of a model: in its folder, of the same name (`site1/stone01.ply` → `site1/stone01.igs` or `.iges`, any case). */
export function igesFor(meshPath: string, igesPaths: readonly string[]): string | null {
  const stem = meshPath.replace(/\.[^./]+$/, '').toLowerCase();
  return igesPaths.find((p) => p.replace(/\.[^./]+$/, '').toLowerCase() === stem) ?? null;
}

function listing(paths: Iterable<string>): { meshes: string[]; projects: string[]; iges: string[] } {
  const meshes: string[] = [];
  const projects: string[] = [];
  const iges: string[] = [];
  for (const p of paths) {
    const k = classify(p);
    if (k === 'mesh') meshes.push(p);
    else if (k === 'project') projects.push(p);
    else if (k === 'iges') iges.push(p);
  }
  return { meshes: meshes.sort(byPath), projects: projects.sort(byPath), iges: iges.sort(byPath) };
}

/** The folder picker, where the browser has one and allows it (not inside a frame); null otherwise. */
export function folderPicker(): (() => Promise<DirectoryHandle>) | null {
  const w = window as unknown as { showDirectoryPicker?: (o: { mode: string }) => Promise<DirectoryHandle> };
  if (typeof w.showDirectoryPicker !== 'function' || window.self !== window.top) return null;
  return () => w.showDirectoryPicker!({ mode: 'readwrite' });
}

/** Nothing is at the path looked for (any other trouble with it is another matter: what is there is then not known). */
const isMissing = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'NotFoundError';

export async function workspaceFromHandle(root: DirectoryHandle): Promise<Workspace> {
  const files = new Map<string, FileHandle>();
  const nested: NestedProject[] = [];
  const unread: string[] = [];
  const walk = async (dir: DirectoryHandle, parts: string[]): Promise<void> => {
    for await (const h of dir.values()) {
      const at = [...parts, h.name];
      if (h.kind === 'directory') {
        if (skipDir(at) && !toNested(at)) continue;
        // (one that cannot be read leaves the rest alone)
        await walk(h, at).catch(() => void unread.push(at.join('/')));
      } else {
        const path = at.join('/');
        const own = nestedProject(path);
        if (own) nested.push(own);
        if (own || classify(path) || isFolderSettings(path)) files.set(path, h);
      }
    }
  };
  await walk(root, []);
  /** The folder of a file and its name, looked up now: folders and files may have come, gone or been put anew since the folder was opened. */
  const place = async (path: string, create: boolean): Promise<[DirectoryHandle, string]> => {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir = root;
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    return [dir, name];
  };
  /** The listing follows what is on the disk. */
  const note = (path: string, h: FileHandle | null) => {
    const had = files.has(path);
    if (h) files.set(path, h);
    else files.delete(path);
    if (had === !!h || classify(path) !== 'project') return;
    ws.projects = h ? [...ws.projects, path].sort(byPath) : ws.projects.filter((p) => p !== path);
  };
  const { meshes, projects, iges } = listing(files.keys());
  const ws: Workspace = {
    name: root.name,
    writable: true,
    meshes,
    projects,
    iges,
    nested: nested.sort((a, b) => byPath(a.from, b.from)),
    unread: unread.sort(byPath),
    session: null,
    has: (path) => files.has(path),
    exists: async (path) => {
      if (files.has(path)) return true;
      const parts = path.split('/');
      let dir = root;
      for (const [i, p] of parts.entries()) {
        try {
          dir = await dir.getDirectoryHandle(p);
        } catch {
          if (i < parts.length - 1) return false;
          try {
            await dir.getFileHandle(p);
            return true;
          } catch {
            return false;
          }
        }
      }
      return true;
    },
    read: async (path) => {
      const h = files.get(path);
      if (!h) throw new Error(`${path} is not in the folder.`);
      return h.getFile();
    },
    bytesOf: async (path) => {
      let h: FileHandle, bytes: Uint8Array;
      try {
        const [dir, name] = await place(path, false);
        h = await dir.getFileHandle(name);
        bytes = new Uint8Array(await (await h.getFile()).arrayBuffer());
      } catch (e) {
        if (!isMissing(e)) throw e;
        note(path, null);
        return null;
      }
      note(path, h);
      return bytes;
    },
    write: async (path, data) => {
      const [dir, name] = await place(path, true);
      const h = await dir.getFileHandle(name, { create: true });
      const w = await h.createWritable();
      try {
        await w.write(data);
        await w.close();
      } catch (e) {
        // (what the file had stays; the copy half written goes)
        await w.abort?.().catch(() => undefined);
        throw e;
      }
      note(path, h);
    },
    remove: async (path) => {
      const [dir, name] = await place(path, false);
      if (!dir.removeEntry) throw new Error(`${path} cannot be removed.`);
      await dir.removeEntry(name);
      note(path, null);
    },
  };
  return ws;
}

/**
 * A directory upload (`<input webkitdirectory>`), read-only; paths are taken below the chosen folder. What is written stays in
 * memory (`session`) and takes the place of the folder's file of that path, for all that reads it.
 */
export function workspaceFromFiles(list: readonly File[]): Workspace | null {
  if (!list.length) return null;
  const rel = (f: File) => (f.webkitRelativePath || f.name).split('/').slice(f.webkitRelativePath ? 1 : 0).join('/');
  const all = list.map((f) => [rel(f), f] as const);
  const nested = all.map(([p]) => nestedProject(p)).filter((n) => n !== null);
  const files = new Map(all.filter(([p]) => classify(p) || isFolderSettings(p) || nestedProject(p)));
  const written = new Map<string, string | Uint8Array>();
  // a file read once is not read again: the folder's may be another by then (a ZIP downloaded and unpacked over it), which the browser refuses to read
  const read = new Map<string, Uint8Array>();
  const original = async (path: string): Promise<Uint8Array | null> => {
    const f = files.get(path);
    if (!f) return null;
    if (!read.has(path)) read.set(path, new Uint8Array(await f.arrayBuffer()));
    return read.get(path)!;
  };
  const gone = new Set<string>();
  const relist = () => {
    ws.projects = listing([...new Set([...files.keys(), ...written.keys()])].filter((p) => !gone.has(p))).projects;
  };
  const has = (path: string) => !gone.has(path) && (written.has(path) || files.has(path));
  const { meshes, projects, iges } = listing(files.keys());
  const ws: Workspace = {
    name: (list[0].webkitRelativePath || '').split('/')[0] || 'folder',
    writable: false,
    meshes,
    projects,
    iges,
    nested: nested.sort((a, b) => byPath(a.from, b.from)),
    unread: [],
    session: { written, original },
    has,
    exists: async (path) => has(path) || [...files.keys(), ...written.keys()].some((k) => k.startsWith(`${path}/`)),
    read: async (path) => {
      const data = written.get(path);
      if (data !== undefined) return new File([data as BlobPart], baseName(path));
      const f = has(path) ? files.get(path) : undefined;
      if (!f) throw new Error(`${path} is not in the folder.`);
      return f;
    },
    bytesOf: async (path) => {
      if (!has(path)) return null;
      const data = written.get(path);
      return data === undefined ? original(path) : typeof data === 'string' ? new TextEncoder().encode(data) : data;
    },
    write: async (path, data) => {
      written.set(path, data);
      gone.delete(path);
      relist();
    },
    remove: async (path) => {
      written.delete(path);
      gone.add(path);
      relist();
    },
  };
  return ws;
}

/**
 * The specimen ID of each model: its file name without the extension; where
 * two models share that name (in different subfolders, or with different
 * extensions), the path without the extension (`site1/EXP03`), and with it
 * when that is still the same (`EXP03.ply`, `EXP03.stl`). `duplicates` lists
 * the names that were shared.
 */
export function specimenIds(paths: readonly string[]): { ids: Map<string, string>; duplicates: Array<{ name: string; files: string[] }> } {
  const base = (p: string) => p.split('/').pop()!.replace(/\.[^.]+$/, '');
  const noExt = (p: string) => p.replace(/\.[^./]+$/, '');
  const group = <T>(list: readonly T[], key: (x: T) => string) => {
    const out = new Map<string, T[]>();
    for (const x of list) (out.get(key(x)) ?? out.set(key(x), []).get(key(x))!).push(x);
    return out;
  };
  const ids = new Map<string, string>();
  const duplicates: Array<{ name: string; files: string[] }> = [];
  for (const [name, list] of group(paths, base)) {
    if (list.length === 1) {
      ids.set(list[0], name);
      continue;
    }
    duplicates.push({ name, files: [...list] });
    for (const same of group(list, noExt).values()) for (const p of same) ids.set(p, same.length === 1 ? noExt(p) : p);
  }
  return { ids, duplicates };
}

/** Name of an export folder: the local time, `YYYY-MM-DD_HHMMSS`. */
export function timeStamp(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

/** Where the project file that another takes the place of goes: `LithicAnalyst/backups/site1/EXP03.ply.<time>.json` (outside `projects/`, so that no summary or comparison takes it for one more observer's). */
export async function backupPathFor(meshPath: string, when: Date, exists: (path: string) => boolean | Promise<boolean>): Promise<string> {
  const base = `${BACKUPS_DIR}/${meshPath}.${timeStamp(when)}`;
  let path = `${base}.json`;
  for (let k = 2; await exists(path); k++) path = `${base}-${k}.json`;
  return path;
}

/** `base`, or `base-2`, `base-3` … when that folder exists already: an export never overwrites. */
export async function freshFolder(base: string, exists: (path: string) => boolean | Promise<boolean>): Promise<string> {
  let name = base;
  for (let k = 2; await exists(name); k++) name = `${base}-${k}`;
  return name;
}
