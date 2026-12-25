import { hashText } from '../compute/hash';
import { parseProjectFile, serializeProject } from '../core/schema';
import { emptyProject } from '../core/store';
import { DEFAULT_FRAMES, type MeshInfo, type ProjectState } from '../core/types';
import { backupPathFor, modelPathOf, projectPathFor, type Workspace } from './workspace';

/**
 * The project files of an open folder, written through one entry (`ProjectFiles.write`). Before a file is written, the one on
 * the disk is looked at, and annotations that would go with it are kept first: a file that cannot be read, or another model's,
 * goes into `LithicAnalyst/backups/`; one that another window or computer has changed is not written over before the user has
 * said which of the two stays. No DOM here: the app asks, and says what came of it.
 */

/** What a project file holds, as it is on the disk. */
export type ProjectText =
  | { kind: 'none' }
  /** `reason`: why it cannot be read (broken, or written by a newer version). */
  | { kind: 'unreadable'; bytes: Uint8Array; text: string; reason: string }
  /** `sha256`: the checksum of the model it was made on (null: it has none); `raw`: the file, parsed. */
  | { kind: 'project'; bytes: Uint8Array; text: string; raw: Record<string, unknown>; state: ProjectState; sha256: string | null };

export type ReadProject = Extract<ProjectText, { kind: 'project' }>;

/** Read what a path holds. An empty file holds nothing to lose: it is as good as none. */
export function readProjectText(bytes: Uint8Array | null): ProjectText {
  const text = bytes ? new TextDecoder().decode(bytes) : '';
  if (!bytes || !text.trim()) return { kind: 'none' };
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    const state = parseProjectFile(raw);
    return { kind: 'project', bytes, text, raw, state, sha256: typeof state.mesh?.sha256 === 'string' ? state.mesh.sha256 : null };
  } catch (e) {
    return { kind: 'unreadable', bytes, text, reason: (e as Error).message };
  }
}

/** Of a project, what says nothing of the annotations: the model it lies on, the numbers the next labels take; and of anything in it, its times. */
const isAside = (key: string): boolean => key === 'mesh' || /^next.*Number$/.test(key);
const isTime = (key: string): boolean => key === 'createdAt' || key === 'modifiedAt';
const ID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g;

/**
 * All the annotations of a project as one text, the same for the same annotations: two project files whose texts are equal differ
 * in nothing but their results, their times and the version that wrote them. Every kind of annotation is in it without being
 * named here, one added later too. Compare projects read from files (`parseProjectFile`), or both put through one.
 */
export function annotationsText(state: Readonly<ProjectState>): string {
  const own = Object.fromEntries(Object.entries(state).filter(([k]) => !isAside(k)));
  // (keys in one order, whatever made the object)
  const text = JSON.stringify(own, (_, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k]) => !isTime(k)).sort(([a], [b]) => (a < b ? -1 : 1))) : v,
  );
  // ids by the order they come in: what an older version's file has no id for is given another whenever it is read
  const ids = new Map<string, number>();
  return text.replace(ID, (id) => {
    if (!ids.has(id)) ids.set(id, ids.size);
    return `#${ids.get(id)}`;
  });
}

/**
 * The same text without what a folder gives all its specimens: its settings, which stand in files of their own while a project has
 * a copy that is brought up to date when it is written, and its default frame where nobody touched that.
 */
const ownText = (state: Readonly<ProjectState>): string => annotationsText({ ...withoutGivenFrame(state), sampling: undefined, gm: undefined } as unknown as ProjectState);

/** The same annotations, in two project files. */
export const sameAnnotations = (a: Readonly<ProjectState>, b: Readonly<ProjectState>): boolean => ownText(a) === ownText(b);

/** A short stand-in for them, kept with an autosave. */
export const annotationsHash = (state: Readonly<ProjectState>): string => hashText(ownText(state));

/** A project as it is read back from its file: what is left out there, or filled in on reading, is no difference then. */
export const asRead = (state: Readonly<ProjectState>): ProjectState => parseProjectFile(JSON.parse(JSON.stringify(serializeProject(state, '', null))));

/** A project without the default frame its folder gave it, as long as that is as it came: nobody did that. */
export function withoutGivenFrame(state: Readonly<ProjectState>): ProjectState {
  const { defaultFrameApplied, ...specimen } = state.specimen;
  const given = !!defaultFrameApplied && !specimen.frame?.checked && (DEFAULT_FRAMES as readonly string[]).includes(specimen.frame?.source ?? '');
  return given ? { ...state, specimen: { ...specimen, frame: null } } : state;
}

/** Nothing was annotated: a project holds no more than what any specimen is given (its ID, annotator, unit and type, a folder's default frame as it came) and the settings it is measured with. */
export function nothingAnnotated(state: Readonly<ProjectState>): boolean {
  const plain = asRead(emptyProject()), own = withoutGivenFrame(asRead(state));
  const { notes, frame } = own.specimen;
  return annotationsText({ ...own, specimen: { ...plain.specimen, notes, frame }, sampling: plain.sampling, gm: plain.gm }) === annotationsText(plain);
}

/** The corners of two boxes this near one another, as a share of the diagonal, are the same: a model exported anew, in another format or with fewer triangles. */
export const SAME_BOX_SHARE = 0.005;

/** How a model compares with the one annotations were made on, by what their project file says of that (null: it does not say). */
export interface ModelFit {
  size: 'same' | 'changed' | null;
  /** The same size, but not in the same place. */
  moved: boolean;
  triangles: 'same' | 'changed' | null;
  /** Nothing says that the annotations lie off its surface. */
  fits: boolean;
}

export function modelFit(was: Partial<MeshInfo> | null, now: Readonly<MeshInfo>): ModelFit {
  const { bboxMin: a, bboxMax: b, triangleCount: n } = was ?? {};
  const known = !!a && !!b && [...a, ...b].every(Number.isFinite) && b.some((v, k) => v > a[k]);
  const size = now.bboxMax.map((v, k) => v - now.bboxMin[k]);
  const near = SAME_BOX_SHARE * Math.hypot(...size);
  const sameSize = known && size.every((v, k) => Math.abs(v - (b[k] - a[k])) <= near);
  const samePlace = known && [0, 1, 2].every((k) => Math.abs(now.bboxMin[k] - a[k]) <= near && Math.abs(now.bboxMax[k] - b[k]) <= near);
  return { size: known ? (sameSize ? 'same' : 'changed') : null, moved: sameSize && !samePlace, triangles: n ? (n === now.triangleCount ? 'same' : 'changed') : null, fits: !known || samePlace };
}

/** What this window last read or wrote at a path, which its annotations go on from. */
export interface ProjectBase {
  text: string;
  /** What is to be written does not come from it, and the user has said it may take its place: it goes into the backups without another question. */
  replace: boolean;
}

/**
 * What a write has to do about the file on the disk: `write` over it, put it into the `backups` first, or `ask`, as it was
 * changed by another window or on another computer. Told by its contents, never its date (a synchronised folder changes that).
 */
export function judge(disk: ProjectText, sha256: string, base: ProjectBase | null, ours: string): 'write' | 'backup' | 'ask' {
  if (disk.kind === 'none') return 'write';
  if (disk.kind === 'unreadable' || disk.sha256 !== sha256) return 'backup';
  const was = base && (base.text === disk.text ? disk : readProjectText(new TextEncoder().encode(base.text)));
  if (was?.kind === 'project' && (was === disk || sameAnnotations(was.state, disk.state))) return base!.replace ? 'backup' : 'write';
  const own = readProjectText(new TextEncoder().encode(ours));
  return own.kind === 'project' && sameAnnotations(own.state, disk.state) ? 'write' : 'ask';
}

export interface ProjectSave {
  /** The model's path in the folder, and its checksum. */
  path: string;
  sha256: string;
  /** The project file to write. */
  text: string;
  /** The project file these annotations were taken over from (its model was renamed or moved): it goes into the backups with this write. */
  retire?: string;
}

export type SaveOutcome =
  /** `backups`: where the files are that this one took the place of; `left`: one that could not be taken away. */
  | { kind: 'written'; backups: string[]; left?: { path: string; error: Error } }
  | { kind: 'changed'; disk: ReadProject }
  | { kind: 'failed'; error: Error };

export class ProjectFiles<S extends ProjectSave = ProjectSave> {
  private readonly bases = new Map<string, ProjectBase>();
  /** What could not be written yet, by model: the folder could not be written to (`failed`: tried again), or the user has not said which stays (`changed`). */
  private readonly unwritten = new Map<string, { save: S; why: 'failed' | 'changed' }>();
  /** The last copy put into the backups of each model: a write tried again does not make another of the same. */
  private readonly aside = new Map<string, { text: string; at: string }>();
  private last: Promise<unknown> = Promise.resolve();
  private under = 0;

  constructor(
    private readonly ws: Workspace,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Something is being read or written. */
  get busy(): boolean {
    return this.under > 0;
  }

  /** All that was asked for up to now is done. */
  async settled(): Promise<void> {
    while (this.under > 0) await this.last;
  }

  /** Each read and write waits for the one before: a file ends up with what was written last, and is never read half way through. */
  private turn<T>(work: () => Promise<T>): Promise<T> {
    this.under++;
    const run = this.last.then(work);
    this.last = run.then(
      () => void this.under--,
      () => void this.under--,
    );
    return run;
  }

  /** What is on the disk at a path now (thrown when that cannot be known). */
  look(projectPath: string): Promise<ProjectText> {
    return this.turn(async () => readProjectText(await this.ws.bytesOf(projectPath)));
  }

  /** The annotations of model `path` go on from what was read (`none`: there was no file); `replace`: they take its place, as the user has said. */
  took(path: string, disk: ProjectText, replace = false): void {
    if (disk.kind === 'none') this.bases.delete(path);
    else this.bases.set(path, { text: disk.text, replace });
  }

  /** What still waits to be written of a model (null: nothing). */
  waiting(path: string): S | null {
    return this.unwritten.get(path)?.save ?? null;
  }

  allWaiting(): S[] {
    return [...this.unwritten.values()].map((u) => u.save);
  }

  /** Something could not be written, and is to be tried again (`retry`). */
  get failing(): boolean {
    return [...this.unwritten.values()].some((u) => u.why === 'failed');
  }

  /** What waits of a model is of no use any more (the file on the disk was taken up instead). */
  drop(path: string): void {
    this.unwritten.delete(path);
  }

  /** Copy a project into the backups; resolves with its place there. */
  keep(path: string, text: string): Promise<string> {
    return this.turn(() => this.putAside(path, new TextEncoder().encode(text)));
  }

  private async putAside(path: string, bytes: Uint8Array): Promise<string> {
    const text = new TextDecoder().decode(bytes), was = this.aside.get(path);
    if (was?.text === text && (await this.ws.exists(was.at))) return was.at;
    const at = await backupPathFor(path, this.now(), (p) => this.ws.exists(p));
    await this.ws.write(at, bytes);
    this.aside.set(path, { text, at });
    return at;
  }

  /** Write a model's project file, once the one on the disk has been looked at. */
  write(save: S): Promise<SaveOutcome> {
    return this.turn(() => this.put(save));
  }

  /** Try again what could not be written, but for what a later write of the same model has taken the place of meanwhile. */
  retry(): Promise<Array<{ save: S; outcome: SaveOutcome }>> {
    const failed = [...this.unwritten.values()].filter((u) => u.why === 'failed');
    return Promise.all(failed.map((u) => this.turn(async () => (this.unwritten.get(u.save.path) === u ? { save: u.save, outcome: await this.put(u.save) } : null)))).then((all) => all.filter((x) => x !== null));
  }

  private async put(save: S): Promise<SaveOutcome> {
    const at = projectPathFor(save.path);
    try {
      const disk = readProjectText(await this.ws.bytesOf(at));
      const verdict = judge(disk, save.sha256, this.bases.get(save.path) ?? null, save.text);
      if (verdict === 'ask') {
        this.unwritten.set(save.path, { save, why: 'changed' });
        return { kind: 'changed', disk: disk as ReadProject };
      }
      const backups: string[] = [];
      if (verdict === 'backup' && disk.kind !== 'none') backups.push(await this.putAside(save.path, disk.bytes));
      const old = save.retire === undefined ? null : await this.ws.bytesOf(save.retire);
      if (old) backups.push(await this.putAside(modelPathOf(save.retire!) ?? save.path, old));
      await this.ws.write(at, save.text);
      this.bases.set(save.path, { text: save.text, replace: false });
      this.unwritten.delete(save.path);
      if (!old) return { kind: 'written', backups };
      try {
        await this.ws.remove(save.retire!);
        return { kind: 'written', backups };
      } catch (e) {
        return { kind: 'written', backups, left: { path: save.retire!, error: e as Error } };
      }
    } catch (e) {
      this.unwritten.set(save.path, { save, why: 'failed' });
      return { kind: 'failed', error: e as Error };
    }
  }
}
