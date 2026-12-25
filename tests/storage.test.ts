import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectFile } from '../src/core/schema';
import { STORAGE, storagePrefix } from '../src/io/storage';

const USUAL = 'lithicanalyst:', DEV = 'lithicanalyst-dev:';
const at = (url: string) => {
  const { protocol, pathname } = new URL(url);
  return { protocol, pathname };
};
const PAGES: Array<[url: string, prefix: string]> = [
  ['https://peiyuanxiao.github.io/LithicAnalyst/', USUAL],
  ['https://peiyuanxiao.github.io/LithicAnalyst/index.html', USUAL],
  ['https://peiyuanxiao.github.io/LithicAnalyst/dev/', DEV],
  ['https://peiyuanxiao.github.io/LithicAnalyst/dev/index.html', DEV],
  ['https://peiyuanxiao.github.io/LithicAnalyst/dev/?x=1#top', DEV],
  ['http://localhost:4173/dev/', DEV],
  ['http://localhost:4173/', USUAL],
  // a folder that only begins with the name, or is further up
  ['https://example.org/developers/', USUAL],
  ['https://example.org/dev/lithics/', USUAL],
  // a file on the disk, wherever it lies
  ['file:///C:/dev/index.html', USUAL],
  ['file:///home/me/dev/LithicAnalyst-1.0.0.html', USUAL],
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('what the entries in the browser’s storage begin with', () => {
  it('is another name on the web site’s development page only', () => {
    expect(PAGES.map(([url]) => [url, storagePrefix(at(url))])).toEqual(PAGES);
    // no page at all: Node
    expect([storagePrefix(undefined), STORAGE]).toEqual([USUAL, USUAL]);
  });

  it('is the same for the script that sets the appearance before the first frame', () => {
    const script = /<script id="theme-init">([\s\S]*?)<\/script>/.exec(readFileSync(new URL('../index.html', import.meta.url), 'utf8'))![1];
    const run = new Function('location', 'localStorage', 'window', 'document', script);
    const asked = PAGES.map(([url]) => {
      const keys: string[] = [], set: string[][] = [];
      run(at(url), { getItem: (key: string) => (keys.push(key), 'dark') }, {}, { documentElement: { setAttribute: (...a: string[]) => set.push(a) } });
      expect(set).toEqual([['data-theme', 'dark']]);
      return [url, ...keys];
    });
    expect(asked).toEqual(PAGES.map(([url, prefix]) => [url, `${prefix}theme`]));
  });

  it('keeps the two versions’ autosaves and preferences apart in one storage', async () => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      get length() {
        return items.size;
      },
      key: (i: number) => [...items.keys()][i] ?? null,
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
    const file = { modifiedAt: '2026-12-01T00:00:00.000Z' } as ProjectFile, model = 'a'.repeat(64);
    const opened = async (url: string) => {
      vi.resetModules();
      vi.stubGlobal('location', at(url));
      return import('../src/io/autosave');
    };
    const release = await opened('https://example.org/app/');
    release.writeAutosave(model, file, null);
    release.writePref('unit', 'mm');
    const dev = await opened('https://example.org/app/dev/');
    expect([dev.readAutosave(model, null, []), dev.readPref('unit', null)]).toEqual([null, null]);
    dev.writeAutosave(model, file, null);
    dev.writePref('unit', 'cm');
    expect([...items.keys()]).toEqual([`${USUAL}autosave:${model}`, `${USUAL}pref:unit`, `${DEV}autosave:${model}`, `${DEV}pref:unit`]);
    // the one's goes, once in a file; the other's stays
    dev.clearAutosave(model, null, file);
    expect([release.readAutosave(model, null, []) !== null, release.readPref('unit', null)]).toEqual([true, 'mm']);
    expect([...items.keys()]).toEqual([`${USUAL}autosave:${model}`, `${USUAL}pref:unit`, `${DEV}pref:unit`]);
  });
});
