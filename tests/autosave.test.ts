import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectFile } from '../src/core/schema';
import { autosaveAvailable, clearAutosave, readAutosave, readPref, writeAutosave, writePref } from '../src/io/autosave';

/** A localStorage holding `limit` characters (keys and values); writing more throws, as a browser does. */
class SmallStorage {
  readonly items = new Map<string, string>();
  constructor(public limit: number) {}
  get length(): number {
    return this.items.size;
  }
  get used(): number {
    return [...this.items].reduce((n, [k, v]) => n + k.length + v.length, 0);
  }
  key(i: number): string | null {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    const old = this.items.get(k);
    const freed = old === undefined ? 0 : k.length + old.length;
    if (this.used - freed + k.length + v.length > this.limit) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    this.items.set(k, v);
  }
  removeItem(k: string): void {
    this.items.delete(k);
  }
}

const A = 'a'.repeat(64), B = 'b'.repeat(64), C = 'c'.repeat(64), D = 'd'.repeat(64);
const key = (sha: string, path?: string) => `lithicanalyst:autosave:${sha}${path === undefined ? '' : `:${path}`}`;
/** A project file of some size, told apart by its note. */
const file = (note: string, modifiedAt = '2026-12-01T00:00:00.000Z', size = 0) => ({ modifiedAt, specimen: { notes: note }, pad: 'x'.repeat(size) }) as unknown as ProjectFile;
const note = (e: { file: unknown } | null) => (e ? (e.file as { specimen: { notes: string } }).specimen.notes : null);

let storage: SmallStorage;
beforeEach(() => {
  storage = new SmallStorage(5000);
  vi.stubGlobal('localStorage', storage);
  vi.useFakeTimers();
  vi.setSystemTime('2026-12-10T10:00:00Z');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const later = () => vi.advanceTimersByTime(60_000);

describe('autosaves by model', () => {
  const models = ['one.ply', 's/two.ply'];

  it('two models of a folder with the same bytes keep one each', () => {
    writeAutosave(A, file('one'), 'one.ply');
    writeAutosave(A, file('two'), 's/two.ply');
    expect([...storage.items.keys()]).toEqual([key(A, 'one.ply'), key(A, 's/two.ply')]);
    expect(note(readAutosave(A, 'one.ply', models))).toBe('one');
    expect(note(readAutosave(A, 's/two.ply', models))).toBe('two');
    // the one is written again, and cleared: the other stays as it was
    writeAutosave(A, file('one again'), 'one.ply');
    expect(note(readAutosave(A, 's/two.ply', models))).toBe('two');
    clearAutosave(A, 'one.ply', file('', '2026-12-02T00:00:00.000Z'));
    expect(readAutosave(A, 'one.ply', models)).toBeNull();
    expect(note(readAutosave(A, 's/two.ply', models))).toBe('two');
  });

  it('a model opened on its own is under the hash alone', () => {
    writeAutosave(A, file('alone'), null);
    expect([...storage.items.keys()]).toEqual([key(A)]);
    expect(note(readAutosave(A, null, []))).toBe('alone');
    clearAutosave(A, null, file(''));
    expect(storage.length).toBe(0);
  });

  it('an earlier version’s, under the hash alone, is read where it can be the model’s; the model’s own comes first', () => {
    const old = (path?: string) => storage.setItem(key(A), JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', ...(path ? { path } : {}), file: file('old') }));
    old();
    expect(note(readAutosave(A, 'one.ply', models))).toBe('old');
    expect(note(readAutosave(A, 's/two.ply', models))).toBe('old');
    // it says it is the one's: the other does not get it
    old('one.ply');
    expect(note(readAutosave(A, 'one.ply', models))).toBe('old');
    expect(readAutosave(A, 's/two.ply', models)).toBeNull();
    writeAutosave(A, file('own'), 'one.ply');
    expect(note(readAutosave(A, 'one.ply', models))).toBe('own');
  });

  it('what cannot be read is no autosave', () => {
    storage.setItem(key(A), '{"savedAt":');
    storage.setItem(key(B), '{"savedAt":"2026-11-01"}');
    expect([readAutosave(A, null, []), readAutosave(B, null, [])]).toEqual([null, null]);
  });
});

describe('clearing an autosave once the project file is written', () => {
  it('keeps one with later changes than the file', () => {
    writeAutosave(A, file('later', '2026-12-01T00:00:02.000Z'), 'one.ply');
    clearAutosave(A, 'one.ply', file('', '2026-12-01T00:00:01.000Z'));
    expect(note(readAutosave(A, 'one.ply', []))).toBe('later');
    clearAutosave(A, 'one.ply', file('', '2026-12-01T00:00:02.000Z'));
    expect(storage.length).toBe(0);
  });

  it('takes the one under the hash alone with it only where that names the model', () => {
    const put = (path: string | null | undefined) => storage.setItem(key(A), JSON.stringify({ savedAt: '2026-11-01T00:00:00.000Z', path, file: file('old', '2026-11-01T00:00:00.000Z') }));
    // (an earlier version's that does not say whose it is, the model's opened on its own, the other model's)
    for (const path of [undefined, null, 's/two.ply']) {
      put(path);
      clearAutosave(A, 'one.ply', file(''));
      expect(storage.items.has(key(A))).toBe(true);
    }
    put('one.ply');
    clearAutosave(A, 'one.ply', file(''));
    expect(storage.length).toBe(0);
  });
});

describe('a full storage', () => {
  it('makes room from the oldest of the other models’ autosaves, one at a time, and touches nothing else', () => {
    writePref('display', { axes: true, pad: 'p'.repeat(200) });
    storage.setItem('lithicanalyst:theme', 'dark');
    storage.setItem('another:app', 'x'.repeat(200));
    // written out of order: the age is what counts, not the place in the storage
    const put = (sha: string, savedAt: string) => storage.setItem(key(sha), JSON.stringify({ savedAt, path: null, file: file(sha[0], undefined, 1000) }));
    put(B, '2026-12-03T00:00:00.000Z');
    put(C, '2026-12-01T00:00:00.000Z');
    put(D, '2026-12-02T00:00:00.000Z');
    expect(writeAutosave(A, file('new', undefined, 1000), 'one.ply')).toBe(true);
    expect([...storage.items.keys()].filter((k) => k.includes('autosave'))).toEqual([key(B), key(D), key(A, 'one.ply')]);
    // a larger one takes both
    later();
    expect(writeAutosave(A, file('larger', undefined, 3600), 'one.ply')).toBe(true);
    expect([...storage.items.keys()].filter((k) => k.includes('autosave'))).toEqual([key(A, 'one.ply')]);
    expect(readPref('display', null)).toEqual({ axes: true, pad: 'p'.repeat(200) });
    expect(storage.getItem('lithicanalyst:theme')).toBe('dark');
    expect(storage.getItem('another:app')).toHaveLength(200);
  });

  it('the same model at another place of the folder is another model; one that cannot be read is the first to go', () => {
    writeAutosave(A, file('two', undefined, 1500), 's/two.ply');
    storage.setItem(key(C), `broken ${'x'.repeat(1500)}`);
    later();
    expect(writeAutosave(A, file('one', undefined, 1500), 'one.ply')).toBe(true);
    expect([...storage.items.keys()]).toEqual([key(A, 's/two.ply'), key(A, 'one.ply')]);
    later();
    expect(writeAutosave(A, file('one', undefined, 4000), 'one.ply')).toBe(true);
    expect([...storage.items.keys()]).toEqual([key(A, 'one.ply')]);
  });

  it('an autosave larger than the storage fails, and what the model had stays', () => {
    writePref('unit', 'mm');
    writeAutosave(A, file('first'), 'one.ply');
    expect(writeAutosave(A, file('too large', undefined, 6000), 'one.ply')).toBe(false);
    expect(note(readAutosave(A, 'one.ply', []))).toBe('first');
    expect(readPref('unit', '')).toBe('mm');
  });

  it('is a storage all the same; one that refuses for another reason is not', () => {
    storage.limit = 0;
    expect(autosaveAvailable()).toBe(true);
    const refuses = new SmallStorage(5000);
    refuses.setItem(key(B), JSON.stringify({ savedAt: '', path: null, file: file('kept') }));
    refuses.setItem = () => {
      throw Object.assign(new Error('no'), { name: 'SecurityError' });
    };
    vi.stubGlobal('localStorage', refuses);
    expect(autosaveAvailable()).toBe(false);
    expect(writeAutosave(A, file('x'), null)).toBe(false);
    expect(refuses.length).toBe(1);
  });
});
