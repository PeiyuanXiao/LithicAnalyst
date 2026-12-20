import type { ProjectFile } from '../core/schema';

/**
 * Crash recovery in this browser only (localStorage): the changes not yet in a project file. It is a convenience: the project
 * file is the durable copy, and once it is written the autosave goes. Keyed by the mesh's hash, and for a model of a folder by
 * its path as well, so that two models with the same bytes each keep their own.
 */
const PREFIX = 'lithicanalyst:autosave:';

export interface AutosaveEntry {
  savedAt: string;
  /** Where the model was in the folder it was opened from (null: not from a folder; absent in an earlier version's). */
  path?: string | null;
  /** A project file as written by this or an earlier version (read it with parseProjectFile). */
  file: unknown;
}

const keyOf = (sha256: string, path: string | null): string => PREFIX + sha256 + (path === null ? '' : `:${path}`);

/** The browser's storage is full (Firefox has had a name of its own for it). */
const isFull = (e: unknown): boolean => ['QuotaExceededError', 'NS_ERROR_DOM_QUOTA_REACHED'].includes((e as { name?: string } | null)?.name ?? '');

/** Whether there is a storage at all; a full one counts (`writeAutosave` makes room in it). */
export function autosaveAvailable(): boolean {
  try {
    const k = `${PREFIX}__probe`;
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) {
    return isFull(e);
  }
}

function entryAt(key: string): AutosaveEntry | null {
  try {
    const entry = JSON.parse(localStorage.getItem(key) ?? 'null') as AutosaveEntry | null;
    return entry?.file ? entry : null;
  } catch {
    return null;
  }
}

/** The keys of the autosaves other than `key`, the oldest first (before them, any that cannot be read). */
function othersByAge(key: string): string[] {
  const found: Array<{ key: string; savedAt: string }> = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(PREFIX) && k !== key) found.push({ key: k, savedAt: entryAt(k)?.savedAt ?? '' });
  }
  return found.sort((a, b) => Number(a.savedAt > b.savedAt) - Number(a.savedAt < b.savedAt)).map((x) => x.key);
}

/**
 * Write the autosave of a model (`path`: its place in the folder it was opened from, else null). Where the storage is full, the
 * other models' autosaves make room, the oldest first and no more of them than it takes; nothing else in the storage is touched.
 * False when it could not be written even then.
 */
export function writeAutosave(sha256: string, file: ProjectFile, path: string | null): boolean {
  const key = keyOf(sha256, path);
  const entry: AutosaveEntry = { savedAt: new Date().toISOString(), path, file };
  const text = JSON.stringify(entry);
  let others: string[] | null = null;
  for (;;) {
    try {
      localStorage.setItem(key, text);
      return true;
    } catch (e) {
      if (!isFull(e)) return false;
      others ??= othersByAge(key);
      const oldest = others.shift();
      if (oldest === undefined) return false;
      localStorage.removeItem(oldest);
    }
  }
}

/** Whether an autosave can be model `path`'s (null: not from a folder), and not that of another model of the folder with the same bytes. */
export const autosaveFits = (entry: Pick<AutosaveEntry, 'path'>, path: string | null, models: readonly string[]): boolean => !path || !entry.path || entry.path === path || !models.includes(entry.path);

/**
 * The autosave of a model: its own; else, for a model of a folder (`models`: all of them), the one under the hash alone (an
 * earlier version's, or of the model opened on its own) when it can be this model's.
 */
export function readAutosave(sha256: string, path: string | null, models: readonly string[]): AutosaveEntry | null {
  const own = entryAt(keyOf(sha256, path));
  if (own || path === null) return own;
  const byHash = entryAt(keyOf(sha256, null));
  return byHash && autosaveFits(byHash, path, models) ? byHash : null;
}

/**
 * Drop a model's autosave once its project file (`written`) has been written, unless it has later changes than the file. The one
 * under the hash alone goes with a folder model's only where it names that very model: else it may be the only copy of another's.
 */
export function clearAutosave(sha256: string, path: string | null, written: Pick<ProjectFile, 'modifiedAt'>): void {
  const drop = (key: string, of: (e: AutosaveEntry) => boolean) => {
    const entry = entryAt(key);
    if (entry && of(entry) && !(((entry.file as Partial<ProjectFile>).modifiedAt ?? '') > written.modifiedAt)) localStorage.removeItem(key);
  };
  drop(keyOf(sha256, path), () => true);
  if (path !== null) drop(keyOf(sha256, null), (e) => e.path === path);
}

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`lithicanalyst:pref:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`lithicanalyst:pref:${key}`, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
