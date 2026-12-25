// `npm run pages`: the site of the app in dist/pages/, ready for a static host such as GitHub Pages: the
// release as an installable web app (the page with its web app tags, manifest.webmanifest, sw.js and the
// icons), and in dev/ the built app, dist/index.html, as it is (scripts/webApp.ts).
// `npm run pages -- --release <file>` takes the release's page from the file attached to it,
// LithicAnalyst-<version>.html (without it, the built app is both); `--serve` then serves the site on
// http://localhost:4173/ (`--port <n>` for another port) to install and try it in Chrome or Edge.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { DEV_DIR, packWebApp, pageVersion, serveDir } from './webApp';

const ROOT = process.cwd();
const PAGE = join(ROOT, 'dist', 'index.html');
const OUT = join(ROOT, 'dist', 'pages');
const ICONS = join(ROOT, 'src', 'assets', 'brand', 'app-icon');

const args = process.argv.slice(2);
/** What follows a flag (nothing: an empty text); undefined without the flag. */
const given = (flag: string): string | undefined => (args.includes(flag) ? args[args.indexOf(flag) + 1] ?? '' : undefined);
const release = given('--release');
const port = given('--port') ?? '4173';

if (!existsSync(PAGE)) {
  console.error('dist/index.html is missing: run `npm run build` first');
  process.exit(1);
}
if (release !== undefined && !existsSync(release)) {
  console.error(`the release's page is not there: ${release}`);
  process.exit(1);
}
const dev = readFileSync(PAGE, 'utf8');
const page = release === undefined ? dev : readFileSync(release, 'utf8');
const files = packWebApp(page, pageVersion(page), (file) => readFileSync(join(ICONS, file)), dev);

rmSync(OUT, { recursive: true, force: true });
for (const [path, body] of files) {
  mkdirSync(dirname(join(OUT, path)), { recursive: true });
  writeFileSync(join(OUT, path), body);
}
console.log(`${relative(ROOT, OUT).replace(/\\/g, '/')}/: ${[...files.keys()].join(', ')}`);
console.log(`the release: ${pageVersion(page)}; ${DEV_DIR}/: ${pageVersion(dev)}`);

if (args.includes('--serve')) {
  if (!/^\d{1,5}$/.test(port) || Number(port) > 65535) {
    console.error(`not a port: ${port}`);
    process.exit(1);
  }
  const server = await serveDir(OUT, Number(port));
  const address = server.address();
  const at = typeof address === 'object' && address ? address.port : port;
  console.log(`http://localhost:${at}/  (Chrome or Edge: the install button is at the right of the address bar; Ctrl+C stops)`);
}
