import type { ProjectFile } from '../core/schema';
import { STORAGE } from './storage';

/**
 * Crash recovery in this browser only (localStorage): the changes not yet in a project file. It is a convenience: the project
 * file is the durable copy, and once it is written the autosave goes. Keyed by the mesh's hash, and for a model of a folder by
 * its path as well, so that two models with the same bytes each keep their own. A window writes over its own autosaves and those
 * it has looked at (`passAutosave`); one that another window has written meanwhile stays, and this window's goes beside it.
 */
const PREFIX = `${STORAGE}autosave:`;

/** This window, among those of the browser that may have the same model open. */
const WINDOW = Math.random().toString(36).slice(2, 10).padEnd(8, '0');

export interface AutosaveEntry {
  savedAt: string;
  /** Where the model was in the folder it was opened from (null: not from a folder; absent in an earlier version's). */
  path?: string | null;
  /** The window that wrote it (absent in an earlier version's). */
  window?: string;
  /** The annotations of the project file its changes were made on, hashed (`annotationsHash`; null: there was no file; absent in an earlier version's). */
  base?: string | null;
  /** All it holds was downloaded since (whether the file arrived cannot be known). */
  downloaded?: boolean;
  /** A project file as written by this or an earlier version (read it with parseProjectFile). */
  file: unknown;
}

/** An autosave with its place in the storage. */
export interface StoredAutosave extends AutosaveEntry {
  key: string;
}

const keyOf = (sha256: string, path: string | null): string => PREFIX + sha256 + (path === null ? '' : `:${path}`);

/** The key of a window that found another's autosave under `key`. */
const besideKey = (key: string, win: string): string => `${key}#${win}`;
const isBeside = (k: string, key: string): boolean => k.startsWith(`${key}#`) && /^[a-z0-9]{8}$/.test(k.slice(key.length + 1));

/** The autosaves of other windows and sessions that this one has looked at, by key, as they were then: it may write over them. */
const looked = new Map<string, string>();
const ownedHere = (key: string, e: AutosaveEntry): boolean => e.window === undefined || e.window === WINDOW || looked.get(key) === e.savedAt;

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

function allKeys(): string[] {
  return Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k): k is string => !!k?.startsWith(PREFIX));
}

/** The keys of the autosaves other than `key` that have been downloaded since, the oldest first. */
function downloadedByAge(key: string): string[] {
  const found = allKeys().filter((k) => k !== key).flatMap((k) => {
    const e = entryAt(k);
    return e?.downloaded === true ? [{ key: k, savedAt: e.savedAt }] : [];
  });
  return found.sort((a, b) => Number(a.savedAt > b.savedAt) - Number(a.savedAt < b.savedAt)).map((x) => x.key);
}

/** The autosaves under a key and beside it, the latest first. */
function storedAt(key: string): StoredAutosave[] {
  const out: StoredAutosave[] = [];
  let keys: string[] = [];
  try {
    keys = allKeys().filter((k) => k === key || isBeside(k, key));
  } catch {
    // (no storage)
  }
  for (const k of keys) {
    const e = entryAt(k);
    if (e) out.push({ ...e, key: k });
  }
  return out.sort((a, b) => Number(a.savedAt < b.savedAt) - Number(a.savedAt > b.savedAt));
}

/**
 * Write the autosave of a model (`path`: its place in the folder it was opened from, else null; `base`: the project file its
 * changes are made on, see `AutosaveEntry`). Where the storage is full, those of the other models' autosaves that were downloaded
 * since make room, the oldest first and no more of them than it takes; one that may be the only copy of its annotations stays,
 * like anything else in the storage. False when it could not be written even then.
 */
export function writeAutosave(sha256: string, file: ProjectFile, path: string | null, base?: string | null): boolean {
  const own = keyOf(sha256, path);
  const there = entryAt(own);
  const key = !there || ownedHere(own, there) ? own : besideKey(own, WINDOW);
  const entry: AutosaveEntry = { savedAt: new Date().toISOString(), path, window: WINDOW, ...(base === undefined ? {} : { base }), file };
  const text = JSON.stringify(entry);
  let spare: string[] | null = null;
  for (;;) {
    try {
      localStorage.setItem(key, text);
      // (the other window's is gone, and this one's has its place)
      if (key === own) localStorage.removeItem(besideKey(own, WINDOW));
      return true;
    } catch (e) {
      if (!isFull(e)) return false;
      spare ??= downloadedByAge(key);
      const oldest = spare.shift();
      if (oldest === undefined) return false;
      localStorage.removeItem(oldest);
    }
  }
}

/** Whether an autosave can be model `path`'s (null: not from a folder), and not that of another model of the folder with the same bytes. */
export const autosaveFits = (entry: Pick<AutosaveEntry, 'path'>, path: string | null, models: readonly string[]): boolean => !path || !entry.path || entry.path === path || !models.includes(entry.path);

/**
 * The autosaves of a model, best first: its own (the latest first, where several windows left one); then, for a model of a folder
 * (`models`: all of them), those under the hash alone (an earlier version's, or of the model opened on its own) that can be this model's.
 */
export function autosavesOf(sha256: string, path: string | null, models: readonly string[]): StoredAutosave[] {
  const own = storedAt(keyOf(sha256, path));
  return path === null ? own : [...own, ...storedAt(keyOf(sha256, null)).filter((e) => autosaveFits(e, path, models))];
}

/** The first of them. */
export const readAutosave = (sha256: string, path: string | null, models: readonly string[]): AutosaveEntry | null => autosavesOf(sha256, path, models)[0] ?? null;

/** This autosave was offered, or holds nothing the model lacks: this window may write over it from now on. */
export function passAutosave(e: StoredAutosave): void {
  looked.set(e.key, e.savedAt);
}

/**
 * Drop a model's autosaves once its project file (`written`) has been written, unless they have later changes than the file, or are
 * another window's. One under the hash alone goes with a folder model's only where it names that very model: else it may be the
 * only copy of another's.
 */
export function clearAutosave(sha256: string, path: string | null, written: Pick<ProjectFile, 'modifiedAt'>): void {
  const drop = (key: string, of: (e: AutosaveEntry) => boolean) => {
    for (const e of storedAt(key)) if (ownedHere(e.key, e) && of(e) && !(((e.file as Partial<ProjectFile>).modifiedAt ?? '') > written.modifiedAt)) localStorage.removeItem(e.key);
  };
  drop(keyOf(sha256, path), () => true);
  if (path !== null) drop(keyOf(sha256, null), (e) => e.path === path);
}

/** Whether the browser holds this window's changes of a model up to `modifiedAt` (what is not written to a file would be lost otherwise). */
export const autosaveHolds = (sha256: string, path: string | null, modifiedAt: string): boolean =>
  storedAt(keyOf(sha256, path)).some((e) => ownedHere(e.key, e) && ((e.file as Partial<ProjectFile>).modifiedAt ?? '') >= modifiedAt);

/** The project file of a model was downloaded: its autosave stays, saying so. */
export function autosaveDownloaded(sha256: string, path: string | null): void {
  for (const { key, ...e } of storedAt(keyOf(sha256, path))) {
    if (!ownedHere(key, e)) continue;
    try {
      localStorage.setItem(key, JSON.stringify({ ...e, downloaded: true }));
    } catch {
      // (a few characters too many: it stays as it is)
    }
  }
}

export function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`${STORAGE}pref:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`${STORAGE}pref:${key}`, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}
