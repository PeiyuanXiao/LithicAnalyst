import type { Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEV_DIR, packWebApp, serveDir, WEB_APP } from '../scripts/webApp';
import { boxPly, boxPoint } from './fixtures/meshes';
import { dragArrow, enterModule, expect, loadMesh, openStart, state, test, viewFromTop } from './helpers';

// The site (`npm run pages`): the release as an installable web app, with its manifest, worker and icons,
// and the development version beside it in dev/, served over http as a static host would.
const PAGE = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const ICONS = new URL('../src/assets/brand/app-icon/', import.meta.url);
/** The page, told from another build of it by a name. */
const build = (name: string) => PAGE.replace('<title>', `<meta name="la-build" content="${name}" />\n    <title>`);
const shown = (page: Page) => page.evaluate(() => document.querySelector('meta[name="la-build"]')?.getAttribute('content') ?? null);

let site = '';
let server: Server;
let url = '';

/** Put a site up, as `npm run pages` would. `worker`: what becomes of the release's worker on the way. */
function deploy(release = PAGE, dev = PAGE, worker = (text: string) => text): void {
  for (const [path, body] of packWebApp(release, 'test', (file) => readFileSync(new URL(file, ICONS)), dev)) {
    mkdirSync(dirname(join(site, path)), { recursive: true });
    writeFileSync(join(site, path), path === 'sw.js' ? worker(body as string) : body);
  }
}

test.beforeAll(async () => {
  site = mkdtempSync(join(tmpdir(), 'lithicanalyst-pages-'));
  deploy();
  server = await serveDir(site, 0);
  const address = server.address();
  url = `http://localhost:${typeof address === 'object' && address ? address.port : 0}/`;
});

test.afterAll(async () => {
  await new Promise<void>((done) => server.close(() => done()));
  rmSync(site, { recursive: true, force: true });
});

/** Open the site and wait until its worker keeps the files and has the page in hand. */
async function openKept(page: Page): Promise<void> {
  await page.goto(url);
  await expect(page.locator('#start-page')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test('the single file is left as it is: no manifest, no worker', () => {
  expect(PAGE).not.toMatch(/rel="manifest"/);
  expect(PAGE).not.toContain('serviceWorker.register');
});

test('served with its web app, the page can be installed, and opens offline once visited', async ({ page, context }) => {
  await openKept(page);
  const cdp = await context.newCDPSession(page);
  const manifest = await cdp.send('Page.getAppManifest');
  expect(manifest.errors).toEqual([]);
  const data = JSON.parse(manifest.data ?? '{}') as { icons: Array<{ src: string }> };
  expect(data).toMatchObject({ name: 'LithicAnalyst', display: 'standalone', start_url: './' });
  // the browser does not fetch the icons to judge; they are on the site
  for (const icon of data.icons) {
    const response = await page.request.get(new URL(icon.src, url).href);
    expect(response.status(), icon.src).toBe(200);
    expect(response.headers()['content-type']).toBe('image/png');
  }
  // (a test browser is a private window, which no browser installs from)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('#start-page')).toBeVisible();
  await page.waitForFunction(() => !!window.lithicanalyst);
  await page.locator('#start-type-core').click();
  await expect(page.locator('#start-page')).toBeHidden();
});

test('a new version on the site is there at the next launch, not in the open one', async ({ page }) => {
  await openKept(page);
  deploy(build('next'));
  try {
    // this launch still has the version it opened with; a later one has the new
    await page.reload();
    expect(await shown(page)).toBeNull();
    await expect
      .poll(async () => {
        await page.reload();
        return shown(page);
      })
      .toBe('next');
  } finally {
    deploy();
  }
});

test('the development version opens at its address at once, for whoever was never here, and every new one at the next opening; the release is left as it was, and opens offline', async ({ page, context }) => {
  deploy(build('release'), build('dev 1'));
  try {
    await page.goto(`${url}${DEV_DIR}/`);
    await expect(page.locator('#start-page')).toBeVisible();
    expect(await shown(page)).toBe('dev 1');
    // it is a page and no more: nothing to install, and no worker
    await expect(page.locator('link[rel="manifest"]')).toHaveCount(0);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
    // (the address as one may type it)
    await page.goto(`${url}${DEV_DIR}`);
    expect([page.url(), await shown(page)]).toEqual([`${url}${DEV_DIR}/`, 'dev 1']);

    // with the release opened too, and its worker at work
    await openKept(page);
    expect(await shown(page)).toBe('release');
    const worker = readFileSync(join(site, 'sw.js'), 'utf8');
    for (const name of ['dev 1', 'dev 2', 'dev 3']) {
      deploy(build('release'), build(name));
      await page.goto(`${url}${DEV_DIR}/`);
      expect(await shown(page)).toBe(name);
    }
    // the release's worker is the same, and so is what it keeps
    expect(readFileSync(join(site, 'sw.js'), 'utf8')).toBe(worker);
    await page.goto(url);
    expect(await shown(page)).toBe('release');
    const kept = await page.evaluate(async () => Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname))));
    expect(kept.flat().filter((p) => p.startsWith(`/${DEV_DIR}`))).toEqual([]);

    await context.setOffline(true);
    await page.goto(url);
    await expect(page.locator('#start-page')).toBeVisible();
    expect(await shown(page)).toBe('release');
    await expect(page.goto(`${url}${DEV_DIR}/`)).rejects.toThrow();
  } finally {
    deploy();
  }
});

test('whoever has the worker of 1.0.0, from before there was a development version: the release once more at its address, and after one reload the development version', async ({ page, pageErrors }) => {
  // that one takes every page of the site for its own
  const of100 = (worker: string) => {
    const old = worker.replace(/^const DEV = .*\n/m, '').replace(/^  \/\/ the development version .*\n.*\n/m, '');
    expect([worker.match(/\bDEV\b/g)?.length, old.match(/\bDEV\b/g)]).toEqual([3, null]);
    return old;
  };
  deploy(build('release'), build('none'), of100);
  try {
    await openKept(page);
    deploy(build('release'), build('dev'));
    await page.goto(`${url}${DEV_DIR}/`);
    await expect(page.locator('#start-page')).toBeVisible();
    expect(await shown(page)).toBe('release');
    // (it looks for its worker beside it, where there is none: nothing comes of that)
    await expect.poll(() => pageErrors.splice(0)).toEqual([expect.stringContaining(`/${DEV_DIR}/sw.js`)]);
    // (the browser has looked for a new worker by itself: until that is at work)
    await page.evaluate(async () => {
      const at = (await navigator.serviceWorker.getRegistration())!;
      await at.update();
      const next = at.installing ?? at.waiting;
      if (next)
        await new Promise<void>((done) => {
          const look = () => next.state === 'activated' && done();
          next.addEventListener('statechange', look);
          look();
        });
    });
    await page.reload();
    expect(await shown(page)).toBe('dev');
    await page.goto(url);
    expect(await shown(page)).toBe('release');
    await page.goto(`${url}${DEV_DIR}/`);
    expect(await shown(page)).toBe('dev');
  } finally {
    deploy();
  }
});

test('the two versions share a browser’s storage, and each has its own autosave, appearance and language there', async ({ page }) => {
  const box = boxPly(), sha = createHash('sha256').update(box.buffer).digest('hex');
  const arrow = async (y: number) => {
    await viewFromTop(page);
    await page.evaluate(() => window.lithicanalyst.setTool('draw'));
    await dragArrow(page, boxPoint(-10, y, 5), boxPoint(10, y + 3, 5));
  };
  /** The arrows of an autosave; null: there is none. */
  const autosaved = (prefix: string) =>
    page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? 'null')?.file.annotations.scars.length ?? null) as number | null, `${prefix}autosave:${sha}`);
  const theme = () => page.evaluate(() => window.lithicanalyst.theme());
  const dialog = page.locator('.modal');

  await openStart(page, url);
  const usual = await theme();
  await enterModule(page, 'core');
  await loadMesh(page, box);
  await arrow(0);
  await expect.poll(() => autosaved('lithicanalyst:')).toBe(1);

  // the same model in the other: nothing to restore
  await openStart(page, `${url}${DEV_DIR}/`);
  await page.locator('#start-theme').click();
  await expect.poll(theme).not.toBe(usual);
  await enterModule(page, 'core');
  await loadMesh(page, box);
  await expect(dialog).toHaveCount(0);
  expect((await state(page)).scars).toHaveLength(0);
  await arrow(-4);
  await arrow(4);
  await expect.poll(() => autosaved('lithicanalyst-dev:')).toBe(2);
  expect(await autosaved('lithicanalyst:')).toBe(1);
  await page.reload();
  await page.waitForFunction(() => !!window.lithicanalyst);
  expect(await theme()).not.toBe(usual);

  // and back: its own, as it was left
  await openStart(page, url);
  expect(await theme()).toBe(usual);
  await enterModule(page, 'core');
  await loadMesh(page, box);
  await expect(dialog).toContainText('1 arrow(s)');
  await page.locator('.modal [data-choice="yes"]').click();
  await expect.poll(async () => (await state(page)).scars.length).toBe(1);
  expect(await autosaved('lithicanalyst-dev:')).toBe(2);
  // every entry is the one's or the other's
  const keys = await page.evaluate(() => Object.keys(localStorage));
  expect(keys.filter((k) => !/^lithicanalyst(-dev)?:/.test(k))).toEqual([]);
  expect(keys).toContain('lithicanalyst-dev:theme');
});

test("the window's title bar follows the appearance", async ({ page }) => {
  await page.goto(url);
  await expect(page.locator('#start-page')).toBeVisible();
  const colour = () => page.locator('meta[name="theme-color"]').getAttribute('content');
  const dark = (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark';
  expect(await colour()).toBe(dark ? WEB_APP.theme.dark : WEB_APP.theme.light);
  await page.locator('#start-theme').click();
  await expect.poll(colour).toBe(dark ? WEB_APP.theme.light : WEB_APP.theme.dark);
});
