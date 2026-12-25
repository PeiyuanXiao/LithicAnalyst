import { parseProjectFile, PROJECT_FORMAT, upgradeDerived } from '../core/schema';
import type { ProjectState } from '../core/types';
import { baseName, legacyProjectPathFor, projectPathFor } from './workspace';

/** A project file of the folder, read once. */
export interface IndexedProject {
  path: string;
  /** Checksum of the model it was made on (null when the file has none). */
  sha256: string | null;
  state: ProjectState;
  /** The results it stored (`derived`), as `upgradeDerived` reads them. */
  derived: Record<string, unknown>;
  /** Version of the app that wrote it. */
  appVersion: string;
}

/**
 * Every project file of a folder by the model it belongs to (checksum →
 * projects), for batch exports and comparisons. The files are read the first
 * time the index is needed, each once; files the app writes afterwards are
 * put in as they are written.
 */
export class ProjectIndex {
  private byPath = new Map<string, IndexedProject>();
  /** The others, which could not be read (any .json next to the models is tried, so not all of them are project files). */
  private unreadable = new Set<string>();
  private building: Promise<void> | null = null;

  constructor(
    /** The project files to read (paths). */
    private readonly paths: () => readonly string[],
    private readonly read: (path: string) => Promise<string>,
  ) {}

  /** Read the files (once; later calls wait for the same reading). */
  ready(): Promise<void> {
    this.building ??= this.load(this.paths());
    return this.building;
  }

  /** Read those of these files that were not read yet. */
  async load(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      if (this.byPath.has(path) || this.unreadable.has(path)) continue;
      try {
        const raw: unknown = JSON.parse(await this.read(path));
        // (written by the app meanwhile: that is the later one)
        if (this.byPath.has(path) || this.add(path, raw)) continue;
      } catch {
        // (broken, or written by a newer version)
      }
      if (!this.byPath.has(path)) this.unreadable.add(path);
    }
  }

  get built(): boolean {
    return this.building !== null;
  }

  /** The file is no longer there, or cannot be read. */
  remove(path: string, unreadable = false): void {
    this.byPath.delete(path);
    if (unreadable) this.unreadable.add(path);
    else this.unreadable.delete(path);
  }

  /** A project file as written by the app (parsed JSON), in place of what the path held. */
  add(path: string, raw: unknown): IndexedProject | null {
    const r = raw as { format?: unknown; mesh?: { sha256?: unknown } | null; derived?: unknown; app?: { version?: unknown } } | null;
    if (!r || r.format !== PROJECT_FORMAT) return null;
    const entry: IndexedProject = {
      path,
      sha256: typeof r.mesh?.sha256 === 'string' ? r.mesh.sha256 : null,
      state: parseProjectFile(r),
      derived: r.derived && typeof r.derived === 'object' ? upgradeDerived(r.derived as Record<string, unknown>) : {},
      appVersion: typeof r.app?.version === 'string' ? r.app.version : '',
    };
    this.byPath.set(path, entry);
    this.unreadable.delete(path);
    return entry;
  }

  /** Every project file read so far. */
  all(): IndexedProject[] {
    return [...this.byPath.values()];
  }

  get(path: string): IndexedProject | undefined {
    return this.byPath.get(path);
  }

  /**
   * The project files whose rows a summary gives with model `path`, in path order. Each file goes with one model, also when the
   * folder has the same model more than once (files with the same bytes): the one it is kept for by its path
   * (LithicAnalyst/projects/…, or next to the model), else one with the name it was made on, else the first asked about.
   * `hashOf`: another model's checksum, asked only when a project file points at that model (null: it cannot be read).
   * `given`: the files given out so far, kept over the models of one export.
   */
  async forModel(path: string, sha256: string, models: readonly string[], hashOf: (model: string) => Promise<string | null>, given: Set<string>): Promise<IndexedProject[]> {
    const out: IndexedProject[] = [];
    for (const p of this.forMesh(sha256)) {
      if (given.has(p.path)) continue;
      const kept = models.filter((m) => projectPathFor(m) === p.path || legacyProjectPathFor(m) === p.path);
      const named = models.filter((m) => baseName(m) === p.state.mesh?.fileName);
      let another = false;
      for (const group of [kept, named]) {
        if (group.includes(path)) break;
        // (a model replaced by another file does not keep the project made on the old one)
        for (const m of group) another ||= (await hashOf(m)) === sha256;
        if (another) break;
      }
      if (another) continue;
      given.add(p.path);
      out.push(p);
    }
    return out;
  }

  /** The project files made on the model with this checksum, in path order. */
  forMesh(sha256: string): IndexedProject[] {
    return [...this.byPath.values()].filter((p) => p.sha256 === sha256).sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  }
}
