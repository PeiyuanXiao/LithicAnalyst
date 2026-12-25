import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { APPLE_TOUCH_ICON, CACHE_NAME, DEV_DIR, ICON_DIR, keptFiles, packWebApp, pageVersion, serviceWorker, WEB_APP, WEB_APP_ICONS, webManifest, withWebApp } from '../scripts/webApp';

const ICONS = new URL('../src/assets/brand/app-icon/', import.meta.url);
const icon = (file: string): Uint8Array => readFileSync(new URL(file, ICONS));
/** A PNG's signature, and its width and height from the header. */
const png = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { signature: Buffer.from(bytes.subarray(0, 8)).toString('hex'), size: `${view.getUint32(16)}x${view.getUint32(20)}` };
};
const PNG_SIGNATURE = '89504e470d0a1a0a';

// a page as the build writes it: the theme script, then the app, whose code may say </head>
const PAGE = [
  '<!doctype html>',
  '<html lang="en">',
  '  <head>',
  '    <title>LithicAnalyst</title>',
  `    <script id="theme-init">document.documentElement.setAttribute('data-theme','light')</script>`,
  '    <script type="module">const page = "<head></head>";</script>',
  '  </head>',
  '  <body><div id="app"></div></body>',
  '</html>',
  '',
].join('\n');

describe('the page', () => {
  it('gains the manifest, the title bar colour, the touch icon and the worker right after the theme script, and nothing else changes', () => {
    const out = withWebApp(PAGE);
    const at = PAGE.indexOf('</script>') + '</script>'.length;
    const rest = PAGE.length - at;
    expect(out.slice(0, at)).toBe(PAGE.slice(0, at));
    expect(out.slice(out.length - rest)).toBe(PAGE.slice(at));
    const added = out.slice(at, out.length - rest);
    expect(added).toContain('<link rel="manifest" href="manifest.webmanifest" />');
    expect(added).toContain(`<meta name="theme-color" content="${WEB_APP.theme.light}" />`);
    expect(added).toContain(`<link rel="apple-touch-icon" href="${ICON_DIR}/${APPLE_TOUCH_ICON}" />`);
    expect(added).toContain("navigator.serviceWorker.register('sw.js')");
    expect(added).toContain(WEB_APP.theme.dark);
    expect(added.match(/<script/g)).toHaveLength(1);
    // all of it on the site itself
    expect(added).not.toMatch(/[a-z]+:\/\//i);
  });

  it('goes after the title when there is no theme script', () => {
    const page = PAGE.replace(/ *<script id="theme-init">.*<\/script>\n/, '');
    const out = withWebApp(page);
    expect(out.indexOf('rel="manifest"')).toBeGreaterThan(out.indexOf('</title>'));
    expect(out.indexOf('rel="manifest"')).toBeLessThan(out.indexOf('<script type="module">'));
  });

  it('is not given a second manifest, and needs a place for its tags', () => {
    expect(() => withWebApp(withWebApp(PAGE))).toThrow(/manifest/);
    expect(() => withWebApp('<html><body></body></html>')).toThrow(/nowhere/);
  });
});

describe('the manifest', () => {
  const manifest = webManifest() as { icons: Array<{ src: string; sizes: string; type: string; purpose: string }> };

  it('names the app and opens it in a window of its own, wherever the site is put', () => {
    expect(manifest).toMatchObject({
      id: './',
      name: 'LithicAnalyst',
      short_name: 'LithicAnalyst',
      start_url: './',
      scope: './',
      display: 'standalone',
      background_color: WEB_APP.background,
      theme_color: WEB_APP.theme.light,
    });
  });

  it('lists PNG icons that are there, at the size it says, one of them maskable', () => {
    expect(manifest.icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(manifest.icons.filter((i) => i.purpose === 'maskable')).toHaveLength(1);
    for (const i of manifest.icons) {
      expect(i.src.startsWith(`${ICON_DIR}/`)).toBe(true);
      expect(i.type).toBe('image/png');
      expect(png(icon(i.src.slice(ICON_DIR.length + 1)))).toEqual({ signature: PNG_SIGNATURE, size: i.sizes });
    }
  });

  it('has a touch icon of 180 px beside it', () => {
    expect(png(icon(APPLE_TOUCH_ICON))).toEqual({ signature: PNG_SIGNATURE, size: '180x180' });
  });
});

describe('the site', () => {
  const DEV = PAGE.replace('<title>LithicAnalyst</title>', '<title>LithicAnalyst, as it is today</title>');
  const files = packWebApp(PAGE, '9.9.9', icon, DEV);
  const next = (page: string) => page.replace('<div id="app">', '<div id="app" class="next">');

  it('has the release’s page, the manifest, the worker and the icons, and the development version’s page as it is; the worker keeps the release’s', () => {
    const icons = [...WEB_APP_ICONS.map((i) => i.file), APPLE_TOUCH_ICON].map((f) => `${ICON_DIR}/${f}`);
    expect([...files.keys()].sort()).toEqual(['index.html', 'manifest.webmanifest', 'sw.js', 'dev/index.html', ...icons].sort());
    expect(keptFiles().map((f) => (f === './' ? 'index.html' : f)).sort()).toEqual([...files.keys()].filter((f) => f !== 'sw.js' && f !== 'dev/index.html').sort());
    expect(files.get('index.html')).toBe(withWebApp(PAGE));
    expect(files.get('dev/index.html')).toBe(DEV);
    expect(JSON.parse(files.get('manifest.webmanifest') as string)).toEqual(webManifest());
  });

  it('gets a new worker with every new release, and the same one with a new development version', () => {
    const worker = files.get('sw.js') as string;
    expect(worker).toContain('LithicAnalyst 9.9.9');
    expect(worker).toContain(JSON.stringify(CACHE_NAME));
    expect(packWebApp(next(PAGE), '9.9.9', icon, DEV).get('sw.js')).not.toBe(worker);
    const later = packWebApp(PAGE, '9.9.9', icon, next(DEV));
    expect(later.get('dev/index.html')).not.toBe(DEV);
    for (const [path, body] of files) if (path !== 'dev/index.html') expect(later.get(path), path).toEqual(body);
  });

  it('has a worker that answers for the release, and leaves the development version to the browser', () => {
    const scope = 'https://example.org/app/';
    const on = new Map<string, (event: unknown) => void>();
    const self = { registration: { scope }, location: new URL('sw.js', scope), addEventListener: (type: string, fn: (event: unknown) => void) => on.set(type, fn) };
    const kept = { match: () => Promise.resolve('kept'), open: () => Promise.resolve({ put: () => undefined }) };
    new Function('self', 'caches', 'fetch', serviceWorker('9.9.9', 'abc'))(self, kept, () => Promise.reject(new Error('offline')));
    const answers = (path: string, mode = 'navigate') => {
      let answered = false;
      on.get('fetch')!({ request: { method: 'GET', url: new URL(path, scope).href, mode }, waitUntil: () => undefined, respondWith: () => (answered = true) });
      return answered;
    };
    for (const path of ['', 'index.html', '?x=1', '#dev/', 'developers/', 'x/dev/']) expect(answers(path), path).toBe(true);
    expect(answers(`${ICON_DIR}/icon-192.png`, 'no-cors')).toBe(true);
    for (const path of [`${DEV_DIR}/`, DEV_DIR, `${DEV_DIR}/index.html`, `${DEV_DIR}/?x=1`, `${DEV_DIR}?x=1`]) expect(answers(path), path).toBe(false);
    // another site's, and what is above the scope, as ever
    for (const path of ['https://example.com/', '../']) expect(answers(path), path).toBe(false);
  });

  it('goes by the version at the top of the page', () => {
    const credited = (version: string) => PAGE.replace('\n', `\n<!-- LithicAnalyst ${version} · © 2026 Somebody · MIT License -->\n`);
    expect(pageVersion(credited('1.0.0'))).toBe('1.0.0');
    expect(pageVersion(credited('1.0.0+20261223.562f265.modified'))).toBe('1.0.0+20261223.562f265.modified');
    expect(() => pageVersion(PAGE)).toThrow(/no version/);
  });
});

describe('the app icon drawings', () => {
  for (const name of ['app-icon.svg', 'app-icon-maskable.svg']) {
    it(`${name} holds no address but its namespace`, () => {
      const svg = readFileSync(new URL(name, ICONS), 'utf8');
      expect(svg.match(/xmlns="[^"]+"/g)).toEqual(['xmlns="http://www.w3.org/2000/svg"']);
      const rest = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
      expect(rest).not.toMatch(/[a-z]+:\/\//i);
      expect(rest).not.toMatch(/\bhref\s*=/i);
    });
  }
});
