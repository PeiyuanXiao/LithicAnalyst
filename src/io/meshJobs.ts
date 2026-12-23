import { sha256Hex } from '../compute/hash';
import type { ConfigBox } from '../compute/configuration';
import type { GmResult } from '../compute/gm';
import { alongFramesSteps, type AlongFrames, type FramesAsked } from '../compute/profile';
import { autoMeasurementsSteps, frameMeasuresSteps, surfaceMeasuresSteps } from '../compute/measure';
import type { PrincipalAxes } from '../compute/meshGeometry';
import { projectResultsSteps, type ProjectResults, type ResultsAsked } from '../compute/projectResults';
import { gmOfProjectSteps } from '../compute/projectRegions';
import type { Steps } from '../compute/steps';
import type { AutoMeasurements } from '../core/derived';
import type { ProjectState, SpecimenFrame, Vec3 } from '../core/types';
import { centredMesh, parseMeshBuffer } from './readMesh';
import { judgeUnits, meshSurfaceSteps, placeArrows, placementOf, type PlacedArrow, type Segment, type UnitJudgement } from '../compute/igesAlign';
import { signedVolume } from '../compute/curvature';
import type { MeshInfo } from '../core/types';

/** A model and the vectors of its IGES file: its checksum and details, the unit judged, and the arrows when they lie on it already. */
export interface IgesCheck {
  info: MeshInfo;
  judgement: UnitJudgement;
  /** On the surface, when `judgement.aligned`; else null. */
  arrows: PlacedArrow[] | null;
}

/** What a batch export needs from a model: its size and shape, its box along each frame asked for, and the vertices' principal axes. */
export interface MeshMeasures {
  /** Whatever the frame. */
  auto: AutoMeasurements;
  /** The model's box along each frame (volumetric configuration), original coordinates. */
  boxes: ConfigBox[];
  /** Principal axes of all vertices, original coordinates. */
  vertices: PrincipalAxes;
}

/** Runs a computation: at once (in a worker) or in slices between frames (on the page). */
export type Runner = <T>(steps: Steps<T>) => Promise<T>;

/**
 * The work of a batch export on each model, one model per id: first its
 * checksum (the file is read once and kept), then its size and profile along
 * the frames of its projects, if they have any, and, only when their saved
 * results cannot be used, the measurements (parsing, joining vertices,
 * measuring). The same code runs in the batch worker and, where a worker
 * cannot be made, on the page.
 */
export class MeshJobs {
  private files = new Map<number, { name: string; size: number; buffer: ArrayBuffer; sha256: string; mesh?: ReturnType<typeof centredMesh> }>();

  constructor(private readonly run: Runner) {}

  async hash(id: number, file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    const sha256 = await sha256Hex(buffer);
    this.files.set(id, { name: file.name, size: file.size, buffer, sha256 });
    return sha256;
  }

  /** The model of file `id`, parsed once. */
  private meshOf(id: number): ReturnType<typeof centredMesh> {
    const f = this.files.get(id);
    if (!f) throw new Error('The model was not read.');
    return (f.mesh ??= centredMesh(parseMeshBuffer(f.name, f.size, f.buffer, f.sha256)));
  }

  /** Model `id` along the frames of each of its projects: its size and its profile. The file is kept (`measure`, `drop`). */
  async along(id: number, asked: readonly FramesAsked[]): Promise<AlongFrames[]> {
    const mesh = this.meshOf(id);
    const out: AlongFrames[] = [];
    for (const a of asked) out.push(await this.run(alongFramesSteps(mesh.positions, mesh.index, mesh.offset, a)));
    return out;
  }

  /** Measure model `id` along each frame (null: its principal axes); the file is let go. */
  async measure(id: number, frames: ReadonlyArray<SpecimenFrame | null>): Promise<MeshMeasures> {
    const mesh = this.meshOf(id);
    this.files.delete(id);
    const base = await this.run(surfaceMeasuresSteps(mesh.positions, mesh.index));
    const o = mesh.offset;
    const { auto } = await this.run(autoMeasurementsSteps(mesh.positions, base, o));
    const boxes: ConfigBox[] = [];
    for (const frame of frames) boxes.push((await this.run(frameMeasuresSteps(mesh.positions, base, frame, o))).box);
    const mean: Vec3 = [base.vertices.mean[0] + o[0], base.vertices.mean[1] + o[1], base.vertices.mean[2] + o[2]];
    return { auto, boxes, vertices: { ...base.vertices, mean } };
  }

  drop(id: number): void {
    this.files.delete(id);
  }

  /** Which unit the IGES vectors of model `id` (read by `hash`) are in and whether they lie on it (`fileFactor`: what the file's header says, in the model's unit); the file is let go. */
  async iges(id: number, segments: Segment[], fileFactor: number | null): Promise<IgesCheck> {
    const f = this.files.get(id);
    if (!f) throw new Error('The model was not read.');
    this.files.delete(id);
    const sha256 = f.sha256;
    const raw = parseMeshBuffer(f.name, f.size, f.buffer, sha256);
    const mesh = centredMesh(raw);
    const sign = signedVolume(mesh.positions, mesh.index) < 0 ? -1 : 1;
    const surface = await this.run(meshSurfaceSteps(mesh.positions, mesh.index, mesh.offset, sign));
    const judgement = judgeUnits(segments, fileFactor, surface);
    const info: MeshInfo = { fileName: raw.fileName, format: raw.format, fileSize: raw.fileSize, sha256, vertexCount: mesh.positions.length / 3, triangleCount: mesh.index.length / 3, bboxMin: mesh.min, bboxMax: mesh.max };
    return { info, judgement, arrows: judgement.aligned ? placeArrows(segments, placementOf(judgement.factor), surface) : null };
  }

  /** A specimen's points by the template, on its model: the model is read for this, and let go. */
  async gm(file: File, state: ProjectState, templateAvailable: boolean): Promise<GmResult> {
    const mesh = centredMesh(parseMeshBuffer(file.name, file.size, await file.arrayBuffer(), ''));
    return this.run(gmOfProjectSteps(state, { positions: mesh.positions, index: mesh.index, offset: mesh.offset }, templateAvailable));
  }

  /** A specimen's results with the settings its state has, on its model: the model is read for this, and let go. */
  async results(file: File, state: ProjectState, asked: ResultsAsked): Promise<ProjectResults> {
    const mesh = centredMesh(parseMeshBuffer(file.name, file.size, await file.arrayBuffer(), ''));
    return this.run(projectResultsSteps(state, { positions: mesh.positions, index: mesh.index, offset: mesh.offset }, asked));
  }
}

/** Messages to the batch worker, and its answers (by `seq`). */
export type JobRequest =
  | { seq: number; type: 'ping' }
  | { seq: number; type: 'hash'; id: number; file: File }
  | { seq: number; type: 'along'; id: number; asked: FramesAsked[] }
  | { seq: number; type: 'measure'; id: number; frames: Array<SpecimenFrame | null> }
  | { seq: number; type: 'drop'; id: number }
  | { seq: number; type: 'gm'; file: File; state: ProjectState; templateAvailable: boolean }
  | { seq: number; type: 'results'; file: File; state: ProjectState; asked: ResultsAsked }
  | { seq: number; type: 'iges'; id: number; segments: Segment[]; fileFactor: number | null };

export type JobReply = { seq: number; ok: true; value: unknown } | { seq: number; ok: false; error: string };
