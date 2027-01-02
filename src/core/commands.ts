import type { ConfigCorrections, Curve, FlakeData, ImportRecord, Measurement, Plane, PlaneReference, Region, Relation, Scar, Section, Sequence, SpecimenInfo, GmConfig, Sampling, WorkingEdge } from './types';
import type { LandmarkData, ProjectStore, SymmetryData } from './store';

/**
 * Every change to project data goes through a Command. That single rule gives
 * undo/redo, autosave and an operation trail for free, and lets new features
 * (new annotation layers) plug into the same history.
 */
export interface Command {
  /** i18n key describing the change, e.g. "cmd.addArrow". */
  readonly labelKey: string;
  readonly createdAt: number;
  apply(store: ProjectStore): void;
  revert(store: ProjectStore): void;
  /** Absorb a following command of the same kind (e.g. typing in a note); the history offers it only while they keep coming (MERGE_WINDOW_MS). */
  merge?(next: Command): boolean;
}

/**
 * Commands that merge do so while they keep coming: each within this long of the one before. Typing a note is one undo step
 * however long it takes, on a slow computer too, as long as it does not pause.
 */
export const MERGE_WINDOW_MS = 1500;

/** How the state last changed: a new command, a step back or forward, or a fresh start (a model or project opened). */
export type HistoryStep = 'execute' | 'undo' | 'redo' | 'clear';

export class CommandHistory {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private listeners = new Set<() => void>();
  readonly limit = 1000;
  /**
   * Each state the history can return to has a number: the state after each command on the stacks (a merge makes a new one),
   * and `baseId` before the first. `savedId` is the state last saved, so stepping back to it is clean again.
   */
  private ids = new WeakMap<Command, number>();
  private nextId = 1;
  private baseId = 0;
  private savedId = 0;
  private step: HistoryStep = 'clear';
  /** When the command on top last took one in (its own `createdAt` or a merged one's); none after an undo, a redo or a fresh start. */
  private lastAt = -Infinity;

  constructor(private readonly store: ProjectStore) {}

  execute(cmd: Command): void {
    this.step = 'execute';
    cmd.apply(this.store);
    const last = this.undoStack[this.undoStack.length - 1];
    if (last && last.merge && cmd.createdAt - this.lastAt <= MERGE_WINDOW_MS && last.merge(cmd)) this.ids.set(last, this.nextId++);
    else {
      this.undoStack.push(cmd);
      this.ids.set(cmd, this.nextId++);
      if (this.undoStack.length > this.limit) this.baseId = this.ids.get(this.undoStack.shift()!) ?? this.nextId++;
    }
    this.lastAt = cmd.createdAt;
    this.redoStack = [];
    this.emit();
  }

  undo(): Command | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    this.step = 'undo';
    this.lastAt = -Infinity;
    cmd.revert(this.store);
    this.redoStack.push(cmd);
    this.emit();
    return cmd;
  }

  redo(): Command | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    this.step = 'redo';
    this.lastAt = -Infinity;
    cmd.apply(this.store);
    this.undoStack.push(cmd);
    this.emit();
    return cmd;
  }

  /**
   * Back to state `id`, the steps since it cancelled: undone and not kept for redo (a box left with Esc). Returns how many steps
   * were undone (0: it is the present state), or null when `id` is not on the way back (a step from before it took the later ones in).
   */
  revertTo(id: number): number | null {
    let n = 0;
    for (let i = this.undoStack.length - 1; i >= 0 && this.stateId !== id; i--) {
      const below = i > 0 ? this.ids.get(this.undoStack[i - 1])! : this.baseId;
      n++;
      if (below === id) break;
      if (i === 0) return null;
    }
    if (this.stateId !== id && n === 0) return null;
    for (let k = 0; k < n; k++) this.undo();
    if (n) {
      this.redoStack.splice(this.redoStack.length - n, n);
      this.emit();
    }
    return n;
  }

  /** The state as it is now, to hand to `markSaved` once a save of it has gone through. */
  get stateId(): number {
    const top = this.undoStack[this.undoStack.length - 1];
    return top ? this.ids.get(top)! : this.baseId;
  }

  /** The state `id` (by default the present one) was saved. */
  markSaved(id = this.stateId): void {
    if (id === this.savedId) return;
    this.savedId = id;
    this.emit();
  }

  /** What is there now is in no file, though nothing was changed yet (a copy taken back up, annotations taken over from another file). */
  markUnsaved(): void {
    this.savedId = -1;
    this.emit();
  }

  /** Changes since the last save (or since the model or project was opened). */
  get dirty(): boolean {
    return this.stateId !== this.savedId;
  }

  /** How the state last changed (set before the change is applied, so listeners of the store can read it). */
  get lastStep(): HistoryStep {
    return this.step;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }
  get undoLabelKey(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.labelKey ?? null;
  }
  get redoLabelKey(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.labelKey ?? null;
  }

  /** A fresh start: nothing to undo, and nothing unsaved. */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.baseId = this.savedId = this.nextId++;
    this.step = 'clear';
    this.lastAt = -Infinity;
    this.emit();
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }
}

const cloneScar = (a: Scar): Scar => structuredClone(a);

export class AddScarCommand implements Command {
  readonly labelKey = 'cmd.addArrow';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly scar: Scar, private readonly labelNumber: number | null) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextLabelNumber;
    store._insertScar(cloneScar(this.scar));
    if (this.labelNumber !== null) store._setNextLabelNumber(Math.max(this.prevNext, this.labelNumber + 1));
    store.notify({ kind: 'scars', ids: [this.scar.id] });
  }
  revert(store: ProjectStore): void {
    store._removeScar(this.scar.id);
    store._setNextLabelNumber(this.prevNext);
    store.notify({ kind: 'scars', ids: [this.scar.id] });
  }
}

/**
 * Scars brought in from a file, appended after those there are, with the record of the import: one undo step, and undoing takes
 * the record away too.
 */
export class ImportScarsCommand implements Command {
  readonly labelKey = 'cmd.importScars';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly scars: Scar[], private readonly record: ImportRecord, private readonly nextLabelNumber: number) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextLabelNumber;
    for (const s of this.scars) store._insertScar(cloneScar(s));
    store._setNextLabelNumber(Math.max(this.prevNext, this.nextLabelNumber));
    store._setImports([...store.state.imports, structuredClone(this.record)]);
    store.notify({ kind: 'scars', ids: this.scars.map((s) => s.id) });
    store.notify({ kind: 'imports' });
  }
  revert(store: ProjectStore): void {
    for (const s of this.scars) store._removeScar(s.id);
    store._setNextLabelNumber(this.prevNext);
    const key = (r: ImportRecord) => `${r.date}|${r.sha256}|${r.arrows.join(',')}`;
    const list = [...store.state.imports];
    const at = list.map(key).lastIndexOf(key(this.record));
    if (at >= 0) list.splice(at, 1);
    store._setImports(list);
    store.notify({ kind: 'scars', ids: this.scars.map((s) => s.id) });
    store.notify({ kind: 'imports' });
  }
}

export class DeleteScarCommand implements Command {
  readonly labelKey = 'cmd.deleteArrow';
  readonly createdAt = Date.now();
  private removed: { scar: Scar; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removeScar(this.id);
    store.notify({ kind: 'scars', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertScar(cloneScar(this.removed.scar), this.removed.index);
    store.notify({ kind: 'scars', ids: [this.id] });
  }
}

export class UpdateScarCommand implements Command {
  readonly createdAt = Date.now();
  private after: Scar;
  constructor(
    readonly labelKey: string,
    private readonly before: Scar,
    after: Scar,
    /** Commands with the same mergeKey issued within a short window collapse into one undo step. */
    private readonly mergeKey: string | null = null,
  ) {
    this.after = cloneScar(after);
  }
  apply(store: ProjectStore): void {
    store._putScar(cloneScar(this.after));
    store.notify({ kind: 'scars', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putScar(cloneScar(this.before));
    store.notify({ kind: 'scars', ids: [this.before.id] });
  }
  merge(next: Command): boolean {
    if (!(next instanceof UpdateScarCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = cloneScar(next.after);
    return true;
  }
}

/** Several scars changed at once: one step, and one change for what follows from them. */
export class UpdateScarsCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: readonly Scar[],
    private readonly after: readonly Scar[],
  ) {}
  apply(store: ProjectStore): void {
    this.put(store, this.after);
  }
  revert(store: ProjectStore): void {
    this.put(store, this.before);
  }
  private put(store: ProjectStore, scars: readonly Scar[]): void {
    for (const s of scars) store._putScar(cloneScar(s));
    store.notify({ kind: 'scars', ids: scars.map((s) => s.id) });
  }
}

const cloneCurve = (c: Curve): Curve => structuredClone(c);

export class AddCurveCommand implements Command {
  readonly labelKey = 'cmd.addCurve';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly curve: Curve, private readonly labelNumber: number | null) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextCurveNumber;
    store._insertCurve(cloneCurve(this.curve));
    if (this.labelNumber !== null) store._setNextCurveNumber(Math.max(this.prevNext, this.labelNumber + 1));
    store.notify({ kind: 'curves', ids: [this.curve.id] });
  }
  revert(store: ProjectStore): void {
    store._removeCurve(this.curve.id);
    store._setNextCurveNumber(this.prevNext);
    store.notify({ kind: 'curves', ids: [this.curve.id] });
  }
}

export class DeleteCurveCommand implements Command {
  readonly labelKey = 'cmd.deleteCurve';
  readonly createdAt = Date.now();
  private removed: { curve: Curve; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removeCurve(this.id);
    store.notify({ kind: 'curves', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertCurve(cloneCurve(this.removed.curve), this.removed.index);
    store.notify({ kind: 'curves', ids: [this.id] });
  }
}

export class UpdateCurveCommand implements Command {
  readonly createdAt = Date.now();
  private after: Curve;
  constructor(
    readonly labelKey: string,
    private readonly before: Curve,
    after: Curve,
    private readonly mergeKey: string | null = null,
  ) {
    this.after = cloneCurve(after);
  }
  apply(store: ProjectStore): void {
    store._putCurve(cloneCurve(this.after));
    store.notify({ kind: 'curves', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putCurve(cloneCurve(this.before));
    store.notify({ kind: 'curves', ids: [this.before.id] });
  }
  merge(next: Command): boolean {
    if (!(next instanceof UpdateCurveCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = cloneCurve(next.after);
    return true;
  }
}

/** Replace the working edges and their label counter (they are few); typing a name merges. */
export class SetWorkingEdgesCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: { edges: WorkingEdge[]; next: number },
    private after: { edges: WorkingEdge[]; next: number },
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    store._setWorkingEdges(structuredClone(this.after.edges), this.after.next);
    store.notify({ kind: 'workingEdges' });
  }
  revert(store: ProjectStore): void {
    store._setWorkingEdges(structuredClone(this.before.edges), this.before.next);
    store.notify({ kind: 'workingEdges' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetWorkingEdgesCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

export class AddMeasurementCommand implements Command {
  readonly labelKey = 'cmd.addMeasurement';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly measurement: Measurement, private readonly labelNumber: number) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextMeasureNumber;
    store._insertMeasurement(structuredClone(this.measurement));
    store._setNextMeasureNumber(Math.max(this.prevNext, this.labelNumber + 1));
    store.notify({ kind: 'measurements', ids: [this.measurement.id] });
  }
  revert(store: ProjectStore): void {
    store._removeMeasurement(this.measurement.id);
    store._setNextMeasureNumber(this.prevNext);
    store.notify({ kind: 'measurements', ids: [this.measurement.id] });
  }
}

export class DeleteMeasurementCommand implements Command {
  readonly labelKey = 'cmd.deleteMeasurement';
  readonly createdAt = Date.now();
  private removed: { measurement: Measurement; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removeMeasurement(this.id);
    store.notify({ kind: 'measurements', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertMeasurement(structuredClone(this.removed.measurement), this.removed.index);
    store.notify({ kind: 'measurements', ids: [this.id] });
  }
}

export class AddPlaneCommand implements Command {
  readonly labelKey = 'cmd.addPlane';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly plane: Plane, private readonly labelNumber: number) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextPlaneNumber;
    store._insertPlane(structuredClone(this.plane));
    store._setNextPlaneNumber(Math.max(this.prevNext, this.labelNumber + 1));
    store.notify({ kind: 'planes', ids: [this.plane.id] });
  }
  revert(store: ProjectStore): void {
    store._removePlane(this.plane.id);
    store._setNextPlaneNumber(this.prevNext);
    store.notify({ kind: 'planes', ids: [this.plane.id] });
  }
}

export class DeletePlaneCommand implements Command {
  readonly labelKey = 'cmd.deletePlane';
  readonly createdAt = Date.now();
  private removed: { plane: Plane; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removePlane(this.id);
    store.notify({ kind: 'planes', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertPlane(structuredClone(this.removed.plane), this.removed.index);
    store.notify({ kind: 'planes', ids: [this.id] });
  }
}

export class UpdatePlaneCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: Plane,
    private readonly after: Plane,
  ) {}
  apply(store: ProjectStore): void {
    store._putPlane(structuredClone(this.after));
    store.notify({ kind: 'planes', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putPlane(structuredClone(this.before));
    store.notify({ kind: 'planes', ids: [this.before.id] });
  }
}

/** Change what the planes' exported angles are taken against. */
export class SetPlaneReferenceCommand implements Command {
  readonly labelKey = 'cmd.planeReference';
  readonly createdAt = Date.now();
  constructor(
    private readonly before: PlaneReference,
    private readonly after: PlaneReference,
  ) {}
  apply(store: ProjectStore): void {
    store._setPlaneReference(this.after);
    store.notify({ kind: 'planes' });
  }
  revert(store: ProjectStore): void {
    store._setPlaneReference(this.before);
    store.notify({ kind: 'planes' });
  }
}

/** One section, or several at once (the equal divisions): one step. */
export class AddSectionsCommand implements Command {
  readonly labelKey: string;
  readonly createdAt = Date.now();
  private prevNext = 0;
  /** `nextNumber`: the next section's number after them. */
  constructor(private readonly sections: readonly Section[], private readonly nextNumber: number) {
    this.labelKey = sections.length > 1 ? 'cmd.addSections' : 'cmd.addSection';
  }
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextSectionNumber;
    for (const s of this.sections) store._insertSection(structuredClone(s));
    store._setNextSectionNumber(Math.max(this.prevNext, this.nextNumber));
    store.notify({ kind: 'sections', ids: this.sections.map((s) => s.id) });
  }
  revert(store: ProjectStore): void {
    for (const s of [...this.sections].reverse()) store._removeSection(s.id);
    store._setNextSectionNumber(this.prevNext);
    store.notify({ kind: 'sections', ids: this.sections.map((s) => s.id) });
  }
}

export class DeleteSectionCommand implements Command {
  readonly labelKey = 'cmd.deleteSection';
  readonly createdAt = Date.now();
  private removed: { section: Section; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removeSection(this.id);
    store.notify({ kind: 'sections', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertSection(structuredClone(this.removed.section), this.removed.index);
    store.notify({ kind: 'sections', ids: [this.id] });
  }
}

export class UpdateSectionCommand implements Command {
  readonly labelKey = 'cmd.editSection';
  readonly createdAt = Date.now();
  constructor(
    private readonly before: Section,
    private readonly after: Section,
  ) {}
  apply(store: ProjectStore): void {
    store._putSection(structuredClone(this.after));
    store.notify({ kind: 'sections', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putSection(structuredClone(this.before));
    store.notify({ kind: 'sections', ids: [this.before.id] });
  }
}

/** A section's label (shown in the list and on figures); typing merges into one step. */
export class SetSectionLabelCommand implements Command {
  readonly labelKey = 'cmd.renameSection';
  readonly createdAt = Date.now();
  private after: Section;
  constructor(
    private readonly before: Section,
    after: Section,
  ) {
    this.after = structuredClone(after);
  }
  apply(store: ProjectStore): void {
    store._putSection(structuredClone(this.after));
    store.notify({ kind: 'sections', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putSection(structuredClone(this.before));
    store.notify({ kind: 'sections', ids: [this.before.id] });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetSectionLabelCommand) || next.after.id !== this.after.id) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** Several commands as one undo step (e.g. a region and the scar created with it). */
export class CompoundCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly parts: Command[],
  ) {}
  apply(store: ProjectStore): void {
    for (const c of this.parts) c.apply(store);
  }
  revert(store: ProjectStore): void {
    for (const c of [...this.parts].reverse()) c.revert(store);
  }
}

export class AddRegionCommand implements Command {
  readonly labelKey = 'cmd.addRegion';
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(private readonly region: Region, private readonly labelNumber: number) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextRegionNumber;
    store._insertRegion(structuredClone(this.region));
    store._setNextRegionNumber(Math.max(this.prevNext, this.labelNumber + 1));
    store.notify({ kind: 'regions', ids: [this.region.id] });
  }
  revert(store: ProjectStore): void {
    store._removeRegion(this.region.id);
    store._setNextRegionNumber(this.prevNext);
    store.notify({ kind: 'regions', ids: [this.region.id] });
  }
}

/** Several regions at once: one step, and one change for what follows from them. */
export class AddRegionsCommand implements Command {
  readonly labelKey = 'cmd.fillRegions';
  readonly createdAt = Date.now();
  private prevNext = 0;
  /** `nextNumber`: the next region's number after them. */
  constructor(private readonly regions: readonly Region[], private readonly nextNumber: number) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextRegionNumber;
    for (const r of this.regions) store._insertRegion(structuredClone(r));
    store._setNextRegionNumber(Math.max(this.prevNext, this.nextNumber));
    store.notify({ kind: 'regions', ids: this.regions.map((r) => r.id) });
  }
  revert(store: ProjectStore): void {
    for (const r of this.regions) store._removeRegion(r.id);
    store._setNextRegionNumber(this.prevNext);
    store.notify({ kind: 'regions', ids: this.regions.map((r) => r.id) });
  }
}

export class DeleteRegionCommand implements Command {
  readonly labelKey = 'cmd.deleteRegion';
  readonly createdAt = Date.now();
  private removed: { region: Region; index: number } | null = null;
  constructor(private readonly id: string) {}
  apply(store: ProjectStore): void {
    this.removed = store._removeRegion(this.id);
    store.notify({ kind: 'regions', ids: [this.id] });
  }
  revert(store: ProjectStore): void {
    if (this.removed) store._insertRegion(structuredClone(this.removed.region), this.removed.index);
    store.notify({ kind: 'regions', ids: [this.id] });
  }
}

export class UpdateRegionCommand implements Command {
  readonly labelKey = 'cmd.editRegion';
  readonly createdAt = Date.now();
  constructor(
    private readonly before: Region,
    private after: Region,
    /** Commands with the same mergeKey issued within a short window collapse into one undo step (typing a note). */
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    store._putRegion(structuredClone(this.after));
    store.notify({ kind: 'regions', ids: [this.after.id] });
  }
  revert(store: ProjectStore): void {
    store._putRegion(structuredClone(this.before));
    store.notify({ kind: 'regions', ids: [this.before.id] });
  }
  merge(next: Command): boolean {
    if (!(next instanceof UpdateRegionCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** Replace the relations (they are few; the whole list is kept before and after). */
export class SetRelationsCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: Relation[],
    private readonly after: Relation[],
  ) {}
  apply(store: ProjectStore): void {
    store._setRelations(structuredClone(this.after));
    store.notify({ kind: 'relations' });
  }
  revert(store: ProjectStore): void {
    store._setRelations(structuredClone(this.before));
    store.notify({ kind: 'relations' });
  }
}

/** Replace the sequences; `next` is the label counter after the change (null: unchanged). */
export class SetSequencesCommand implements Command {
  readonly createdAt = Date.now();
  private prevNext = 0;
  constructor(
    readonly labelKey: string,
    private readonly before: Sequence[],
    private after: Sequence[],
    private readonly next: number | null = null,
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    this.prevNext = store.state.nextSequenceNumber;
    store._setSequences(structuredClone(this.after));
    if (this.next !== null) store._setNextSequenceNumber(Math.max(this.prevNext, this.next));
    store.notify({ kind: 'sequences' });
  }
  revert(store: ProjectStore): void {
    store._setSequences(structuredClone(this.before));
    store._setNextSequenceNumber(this.prevNext);
    store.notify({ kind: 'sequences' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetSequencesCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** Replace the landmarks (with their counter); typing a name merges. */
export class SetLandmarksCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: LandmarkData,
    private after: LandmarkData,
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    store._setLandmarkData(structuredClone(this.after));
    store.notify({ kind: 'landmarks' });
  }
  revert(store: ProjectStore): void {
    store._setLandmarkData(structuredClone(this.before));
    store.notify({ kind: 'landmarks' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetLandmarksCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** The symmetry references (and their label counter) as a whole: added, edited, deleted. `mergeKey`: quick edits of one field become one step. */
export class SetSymmetryCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: SymmetryData,
    private after: SymmetryData,
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    store._setSymmetry(structuredClone(this.after));
    store.notify({ kind: 'symmetry' });
  }
  revert(store: ProjectStore): void {
    store._setSymmetry(structuredClone(this.before));
    store.notify({ kind: 'symmetry' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetSymmetryCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** Replace the flake's own data (the technological axis, the frame of the other type). */
export class SetFlakeCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: FlakeData,
    private readonly after: FlakeData,
  ) {}
  apply(store: ProjectStore): void {
    store._setFlake(structuredClone(this.after));
    store.notify({ kind: 'flake' });
  }
  revert(store: ProjectStore): void {
    store._setFlake(structuredClone(this.before));
    store.notify({ kind: 'flake' });
  }
}

/** Replace the settings of the measurements (the distances the angles are taken at, the fitted length, the bulb's level). */
export class SetSamplingCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: Sampling,
    private after: Sampling,
    /** Commands with the same mergeKey issued within a short window collapse into one undo step (stepping through a level). */
    private readonly mergeKey: string | null = null,
  ) {}
  apply(store: ProjectStore): void {
    store._setSampling(structuredClone(this.after));
    store.notify({ kind: 'sampling' });
  }
  revert(store: ProjectStore): void {
    store._setSampling(structuredClone(this.before));
    store.notify({ kind: 'sampling' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetSamplingCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    return true;
  }
}

/** Replace which points a flake has for geometric morphometrics. */
export class SetGmConfigCommand implements Command {
  readonly labelKey = 'cmd.editField';
  readonly createdAt = Date.now();
  constructor(
    private readonly before: GmConfig,
    private readonly after: GmConfig,
  ) {}
  apply(store: ProjectStore): void {
    store._setGm(structuredClone(this.after));
    store.notify({ kind: 'gm' });
  }
  revert(store: ProjectStore): void {
    store._setGm(structuredClone(this.before));
    store.notify({ kind: 'gm' });
  }
}

/** Replace the manual corrections of the volumetric configuration. */
export class SetConfigurationCommand implements Command {
  readonly createdAt = Date.now();
  constructor(
    readonly labelKey: string,
    private readonly before: ConfigCorrections,
    private readonly after: ConfigCorrections,
  ) {}
  apply(store: ProjectStore): void {
    store._setConfiguration(structuredClone(this.after));
    store.notify({ kind: 'configuration' });
  }
  revert(store: ProjectStore): void {
    store._setConfiguration(structuredClone(this.before));
    store.notify({ kind: 'configuration' });
  }
}

/**
 * Edit the specimen. `config`: a change of the frame also clears the
 * configuration's corrections by face (they name faces of the old orientation),
 * in the same undo step.
 */
export class SetSpecimenCommand implements Command {
  readonly labelKey = 'cmd.editSpecimen';
  readonly createdAt = Date.now();
  private after: SpecimenInfo;
  constructor(
    private readonly before: SpecimenInfo,
    after: SpecimenInfo,
    private readonly mergeKey: string | null = null,
    private config: { before: ConfigCorrections; after: ConfigCorrections } | null = null,
  ) {
    this.after = structuredClone(after);
  }
  apply(store: ProjectStore): void {
    store._setSpecimen(structuredClone(this.after));
    if (this.config) store._setConfiguration(structuredClone(this.config.after));
    store.notify({ kind: 'specimen' });
  }
  revert(store: ProjectStore): void {
    store._setSpecimen(structuredClone(this.before));
    if (this.config) store._setConfiguration(structuredClone(this.config.before));
    store.notify({ kind: 'specimen' });
  }
  merge(next: Command): boolean {
    if (!(next instanceof SetSpecimenCommand)) return false;
    if (!this.mergeKey || next.mergeKey !== this.mergeKey) return false;
    this.after = structuredClone(next.after);
    if (next.config) this.config = { before: this.config?.before ?? next.config.before, after: next.config.after };
    return true;
  }
}
