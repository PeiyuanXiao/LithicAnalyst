import type { Page } from '@playwright/test';
import { BOX, boxPoint, cuboidMesh, toBinaryPly, type Vec3 } from './fixtures/meshes';
import { dropFiles, enterModule, expect, folderTrouble, holdRead, letRead, mockFolder, nextFrames, openApp, openSection, SharedFolder, state, test, viewFromTop } from './helpers';
import { annotated, projectOn, projectPath } from './projectFiles';

/**
 * Whatever is done in whatever order, no arrow that was ever drawn is gone: after every step each one is in a project file, in the
 * backups or in the browser's autosave. (The screen does not count.) Steps are drawn at random, the same ones for a seed; one that fails
 * says which it was. KEEP_SEEDS=5,6,7 and KEEP_STEPS=200 try others and more, KEEP_LOG=1 lists them.
 */

const SEEDS = (process.env.KEEP_SEEDS ?? '1,2,3').split(',').map(Number);
const STEPS = Number(process.env.KEEP_STEPS ?? 40);

/** The same numbers for the same seed (mulberry32). */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** A small box; `version`: exported anew, which changes the file and not the box. */
function model(h: number, version = 0): Buffer {
  const ply = toBinaryPly(cuboidMesh(BOX.center, [BOX.size[0], BOX.size[1], h], 2));
  const at = ply.indexOf('\n', ply.indexOf('format ')) + 1;
  return version ? Buffer.concat([ply.subarray(0, at), Buffer.from(`comment version ${version}\n`), ply.subarray(at)]) : ply;
}

interface Project {
  annotations: { scars: Array<{ id: string }> };
  modifiedAt: string;
}

class World {
  readonly folder: SharedFolder;
  /** Every arrow drawn, or found in a project file, that the user has not let go of: what it was. */
  readonly arrows = new Map<string, string>();
  readonly log: string[] = [];
  heights = new Map<string, number>([['a/core.ply', 10], ['b/core.ply', 12], ['c.ply', 14], ['d.ply', 14]]);
  versions = 0;
  unwritable = false;

  constructor(
    readonly page: Page,
    readonly random: () => number,
  ) {
    const files: Record<string, Buffer> = {};
    for (const [path, h] of this.heights) files[path] = model(h);
    Object.assign(files, projectOn('a/core.ply', files['a/core.ply'], annotated(3, 1)), projectOn('b/core.ply', files['b/core.ply'], annotated(4, 0, 12)));
    this.folder = new SharedFolder(files);
    for (const [path] of this.heights) for (const id of this.idsIn(projectPath(path))) this.arrows.set(id, `in ${path} from the start`);
  }

  pick<T>(from: readonly T[]): T {
    return from[Math.floor(this.random() * from.length)];
  }

  models(): string[] {
    return [...this.heights.keys()];
  }

  /** One of the folder's models: more often than not the one on the screen, where there is the most to lose. */
  async model(): Promise<string> {
    const on = await this.page.evaluate(() => {
      const ws = window.lithicanalyst.workspace();
      return ws?.meshes[ws.index] ?? null;
    });
    return on !== null && this.heights.has(on) && this.random() < 0.7 ? on : this.pick(this.models());
  }

  /** The arrows a file of the folder holds; of one that is broken, those its text still names. */
  idsIn(path: string): string[] {
    const text = this.folder.text(path);
    if (text === null) return [];
    try {
      return (JSON.parse(text) as Project).annotations.scars.map((s) => s.id);
    } catch {
      return [...this.arrows.keys()].filter((id) => text.includes(id));
    }
  }

  async inBrowser(): Promise<string[]> {
    // (what a page being left does: the autosave still waiting for its moment)
    return this.page.evaluate(() => {
      window.dispatchEvent(new Event('pagehide'));
      return Object.keys(localStorage)
        .filter((k) => k.startsWith('lithicanalyst:autosave:'))
        .flatMap((k) => (JSON.parse(localStorage.getItem(k)!).file.annotations.scars as Array<{ id: string }>).map((s) => s.id));
    });
  }

  onDisk(): Set<string> {
    return new Set([...this.folder.files.keys()].filter((p) => /^LithicAnalyst\/(projects|backups)\//.test(p)).flatMap((p) => this.idsIn(p)));
  }

  /** Nothing is being read, computed or written any more; the questions that come up are answered, at random. */
  async calm(): Promise<void> {
    const { page } = this;
    const until = Date.now() + 40_000;
    for (let quiet = 0; quiet < 2; ) {
      const now = await page.evaluate(() => {
        const a = window.lithicanalyst, modal = document.querySelector('.modal-backdrop:not(.is-closing) .modal');
        const buttons = [...(modal?.querySelectorAll('[data-choice]') ?? [])].map((b) => (b as HTMLElement).dataset.choice!);
        const goingOn = { computing: !a.idle(), 'to be saved': a.folderSavePending(), writing: a.folderWriting(), reading: !document.querySelector<HTMLElement>('.busy')!.hidden, batch: !!a.batch() };
        return { title: modal?.querySelector('.modal-title')?.textContent ?? null, buttons, busy: Object.entries(goingOn).flatMap(([what, on]) => (on ? [what] : [])) };
      });
      if (Date.now() > until) throw new Error(`still ${now.title ?? now.busy.join(', ')} after:\n${this.log.join('\n')}`);
      if (now.title !== null) {
        quiet = 0;
        await this.reply(now.title, now.buttons);
      } else if (now.busy.length) {
        quiet = 0;
        await page.waitForTimeout(40);
      } else {
        quiet++;
        await nextFrames(page);
      }
    }
  }

  private async reply(title: string, buttons: string[]): Promise<void> {
    // ("open the matching model" asks for a file)
    const choices = [...buttons.filter((b) => b !== 'open'), 'Escape'];
    const choice = this.pick(choices);
    this.log.push(`   ${title} ${choice}`);
    const st = await state(this.page);
    if (title.startsWith('Restore') && choice !== 'yes') {
      // not wanted back: the user has let go of what only the browser had
      this.letGo(await this.page.evaluate((s) => Object.keys(localStorage).filter((k) => k.startsWith(`lithicanalyst:autosave:${s}`)).flatMap((k) => (JSON.parse(localStorage.getItem(k)!).file.annotations.scars as Array<{ id: string }>).map((x) => x.id)), st.mesh!.sha256));
    } else if (title.startsWith('Replace') && choice === 'replace' && (await this.page.evaluate(() => window.lithicanalyst.workspace()!.index)) < 0) {
      // of a model that is not the folder's, and not saved first though that was offered
      this.letGo(st.scars.map((x) => x.id));
    }
    if (choice === 'Escape') return this.page.keyboard.press('Escape');
    const button = this.page.locator(`.modal [data-choice="${choice}"]`);
    try {
      await button.click({ timeout: 3000 });
    } catch (e) {
      if (await button.count()) throw e;
      // (a question about a model goes with it)
      this.log.push('   … which went before it was answered');
    }
  }

  /** Arrows the user has said they do not want: those that are in no file need not be anywhere. */
  private letGo(ids: readonly string[]): void {
    const disk = this.onDisk();
    for (const id of ids) if (!disk.has(id)) this.arrows.delete(id);
  }

  async check(): Promise<void> {
    const there = new Set([...this.onDisk(), ...(await this.inBrowser())]);
    const lost = [...this.arrows].filter(([id]) => !there.has(id)).map(([id, what]) => `${id} (${what})`);
    expect(lost, `arrows that are nowhere any more, after:\n${this.log.join('\n')}\n`).toEqual([]);
  }

  /** The folder opened again, with the models and the files it has by now. */
  async openFolder(): Promise<void> {
    await this.page.evaluate(() => void window.lithicanalyst.openFolderHandle((window as unknown as { __folderRoot: never }).__folderRoot));
    await expect.poll(async () => (await this.page.evaluate(() => window.lithicanalyst.workspace()?.meshes.length ?? 0)) === this.heights.size || (await this.page.locator('.modal').count()) > 0).toBe(true);
  }
}

type Step = (w: World) => Promise<string | null>;

/** What can be done, and how often: each says what it did (null: nothing to do it with). */
const STEPS_OF: Record<string, [number, Step]> = {
  draw: [
    12,
    async (w) => {
      const st = await state(w.page);
      if (!st.mesh) return null;
      const z = st.mesh.bboxMax[2] - BOX.center[2], [x, y] = [-14 + 10 * w.random(), -8 + 16 * w.random()];
      await viewFromTop(w.page);
      await w.page.evaluate(() => window.lithicanalyst.setTool('draw'));
      const [a, b] = await w.page.evaluate((ends) => ends.map((p) => window.lithicanalyst.project(p)!), [boxPoint(x, y, z), boxPoint(x + 10, y, z)] as Vec3[]);
      // (a notice may lie over the model for a while)
      await expect.poll(() => w.page.evaluate((ends) => ends.map((p) => document.elementFromPoint(p.x, p.y)?.tagName), [a, b])).toEqual(['CANVAS', 'CANVAS']);
      await w.page.mouse.move(a.x, a.y);
      await w.page.mouse.down();
      await w.page.mouse.move(b.x, b.y, { steps: 3 });
      await w.page.mouse.up();
      await expect.poll(async () => (await state(w.page)).scars.length).toBe(st.scars.length + 1);
      w.arrows.set((await state(w.page)).scars.at(-1)!.id, `drawn on ${st.mesh.fileName} in step ${w.log.length + 1}`);
      return `an arrow on ${st.mesh.fileName}`;
    },
  ],
  'step on': [
    5,
    async (w) => {
      const keys = Array.from({ length: 1 + Math.floor(2.5 * w.random()) }, () => (w.random() < 0.6 ? 'PageDown' : 'PageUp'));
      for (const k of keys) await w.page.keyboard.press(k);
      return keys.join(' ');
    },
  ],
  'choose in the list': [
    2,
    async (w) => {
      const rows = w.page.locator('.ws-row');
      const n = await rows.count();
      if (!n) return null;
      const i = Math.floor(w.random() * n);
      await rows.nth(i).click();
      return `row ${i}`;
    },
  ],
  'open a project': [
    2,
    async (w) => {
      const { mesh } = await state(w.page);
      if (!mesh) return null;
      const kind = w.pick(['theirs', 'another model’s', 'broken'] as const);
      const project = projectOn(mesh.fileName, model(kind === 'theirs' ? 0 : 99), annotated(2), kind === 'theirs' ? { sha256: mesh.sha256 } : {});
      const [text] = Object.values(project).map(String);
      await dropFiles(w.page, { name: 'opened.lithicanalyst.json', buffer: Buffer.from(kind === 'broken' ? text.slice(0, 200) : text) });
      await nextFrames(w.page, 4);
      return kind;
    },
  ],
  'open a model from elsewhere': [
    2,
    async (w) => {
      const same = w.random() < 0.5, h = same ? w.pick([10, 12, 14]) : 17;
      await dropFiles(w.page, { name: 'core.ply', buffer: model(h) });
      await nextFrames(w.page, 4);
      return `core.ply, ${same ? `the same bytes as one of the folder’s, ${h} high` : 'of its own'}`;
    },
  ],
  'rename a model': [
    1.5,
    async (w) => {
      const from = await w.model(), to = `${w.random() < 0.5 ? 'e/' : ''}renamed ${w.log.length}.ply`;
      w.folder.files.set(to, w.folder.files.get(from)!);
      w.folder.files.delete(from);
      w.heights = new Map([...w.heights].map(([p, h]) => [p === from ? to : p, h]));
      await w.openFolder();
      return `${from} → ${to}, and the folder opened again`;
    },
  ],
  'export a model anew': [
    1.5,
    async (w) => {
      const path = await w.model();
      w.folder.files.set(path, model(w.heights.get(path)!, ++w.versions));
      if (w.random() < 0.3) await w.openFolder();
      return path;
    },
  ],
  'the folder’s disk': [
    2,
    async (w) => {
      w.unwritable = !w.unwritable;
      await folderTrouble(w.page, { unwritable: w.unwritable });
      return w.unwritable ? 'cannot be written to' : 'can be written to again';
    },
  ],
  'a model cannot be read': [
    1,
    async (w) => {
      const path = w.random() < 0.4 ? null : w.pick(w.models());
      await folderTrouble(w.page, { unreadable: path ? [path] : [] });
      return path ?? 'none, all can';
    },
  ],
  'a slow model': [
    2,
    async (w) => {
      const path = w.pick(w.models());
      await holdRead(w.page, path);
      await w.page.locator('.ws-row').nth(Math.floor(w.random() * w.heights.size)).click();
      await nextFrames(w.page, 4);
      // (it is waited for no longer than this)
      await w.page.keyboard.press(w.random() < 0.5 ? 'PageDown' : 'PageUp');
      await letRead(w.page, path);
      return path;
    },
  ],
  'another computer': [
    5,
    async (w) => {
      const path = projectPath(await w.model()), text = w.folder.text(path);
      if (text === null) return null;
      if (w.random() < 0.25) {
        w.folder.files.set(path, Buffer.from(text.slice(0, -30)));
        return `breaks ${path}`;
      }
      let project: Project;
      try {
        project = JSON.parse(text) as Project;
      } catch {
        return null;
      }
      const theirs = JSON.parse(Object.values(projectOn('x.ply', model(10), annotated(1))).map(String)[0]) as Project;
      project.annotations.scars.push(...theirs.annotations.scars);
      project.modifiedAt = new Date().toISOString();
      w.folder.files.set(path, Buffer.from(JSON.stringify(project)));
      w.arrows.set(theirs.annotations.scars[0].id, `added to ${path} by another computer in step ${w.log.length + 1}`);
      return `adds an arrow to ${path}`;
    },
  ],
  save: [1, async (w) => ((await state(w.page)).mesh ? (await w.page.keyboard.press('ControlOrMeta+s'), '') : null)],
  'the page is gone': [
    1.5,
    async (w) => {
      await w.page.reload();
      await w.page.waitForFunction(() => !!window.lithicanalyst);
      await enterModule(w.page, 'core');
      w.unwritable = false;
      await w.openFolder();
      return 'and back, the folder opened again';
    },
  ],
  'figures of the folder': [
    0.7,
    async (w) => {
      if (!(await w.page.evaluate(() => !!window.lithicanalyst.workspace() && !!window.lithicanalyst.state().mesh))) return null;
      await w.page.locator('#app-mode-present').click();
      await openSection(w.page, 'figure');
      await w.page.locator('#fig-folder').check();
      await w.page.locator('#fig-svg').click();
      await nextFrames(w.page, 4);
      return '';
    },
  ],
};

for (const seed of SEEDS)
  test(`nothing drawn is ever lost: steps at random, seed ${seed}`, async ({ page }) => {
    test.setTimeout(Math.max(60_000, STEPS * 3000));
    const w = new World(page, generator(seed));
    await mockFolder(page, 'cores', w.folder);
    // (Save, for a model that is not the folder's, downloads: that is no place to look for arrows)
    await openApp(page, 'core');
    await w.openFolder();
    await w.calm();
    await w.check();
    const total = Object.values(STEPS_OF).reduce((n, [weight]) => n + weight, 0);
    while (w.log.filter((l) => !l.startsWith(' ')).length < STEPS) {
      let at = w.random() * total;
      const [name, [, step]] = Object.entries(STEPS_OF).find(([, [weight]]) => (at -= weight) < 0)!;
      // (what a step brings up is on the list before it is known how the step ended)
      const place = w.log.push(`${w.log.length + 1}. ${name}`) - 1;
      const what = await step(w).catch((e: Error) => {
        throw new Error(`${e.message}\nafter:\n${w.log.join('\n')}`);
      });
      if (what === null) {
        w.log.splice(place, 1);
        continue;
      }
      w.log[place] += what && `: ${what}`;
      await w.calm();
      if (w.random() < 0.15) await page.locator('#app-mode-annotate').click();
      await w.check();
    }
    expect(w.arrows.size).toBeGreaterThan(7);
    if (process.env.KEEP_LOG) console.log(`seed ${seed}, ${w.arrows.size} arrows\n${w.log.join('\n')}`);
  });
