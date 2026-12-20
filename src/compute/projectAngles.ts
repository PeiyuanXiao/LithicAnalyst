import { curveLength } from '../core/curveGeometry';
import { measuresEdgeAngle } from '../core/fields';
import { mmPerUnit } from '../core/format';
import type { EdgeAngleCurve } from '../core/derived';
import type { ProjectState } from '../core/types';
import { EDGE_ANGLE_METHODS, EDGE_ANGLE_STEP_MM, edgeAnglesSteps, pickPcts } from './edgeAngle';
import { EPA_METHODS, flakeAngles, flakeWalksSteps, type FlakeAngles } from './flake';
import { measuredLine } from './measuredLine';
import { surfaceMeasuresSteps } from './measure';
import { projectLayersSteps, type RegionMesh } from './projectRegions';
import { facesOfPiecesSteps } from './regions';
import { allPcts, specimenSize, sweepValues } from './sampling';
import type { Steps } from './steps';
import { triangleBvhSteps } from './triangleBvh';

/** A set of angles of a project: its curves' edge angles, and a flake's EPA and bulb angle. */
export interface AngleSet {
  edge: EdgeAngleCurve[];
  flake: FlakeAngles | null;
}

/** The angles of a project at the distances it states: those added one by one, and those of its sweeps. */
export interface ProjectAngles {
  values: AngleSet;
  sweep: AngleSet;
}

/**
 * How many rows a project's sweeps will have in edge_angle_sweep.csv and flake_angle_sweep.csv: by the stations of its curves' stored edge
 * angles, or (not measured yet) about one for each millimetre of the curve.
 */
export function expectedSweepRows(st: Readonly<ProjectState>, curves: ReadonlyArray<{ curveId?: string; stations: readonly unknown[] }>): { edge: number; flake: number } {
  const mm = mmPerUnit(st.specimen.unit);
  if (mm === null) return { edge: 0, flake: 0 };
  const { edge, epa, bulb } = st.sampling;
  let stations = 0;
  for (const c of st.curves) {
    if (!measuresEdgeAngle(c, st.specimen.type)) continue;
    const line = measuredLine(c, st);
    stations += curves.find((r) => r.curveId === c.id)?.stations.length ?? Math.round((curveLength(line) * mm) / EDGE_ANGLE_STEP_MM);
  }
  const flake = st.specimen.type === 'flake' && st.flake.axis?.matrix ? sweepValues(epa.sweep).length + sweepValues(bulb.sweep).length : 0;
  return { edge: stations * sweepValues(edge.sweep).length * EDGE_ANGLE_METHODS.length, flake: flake * EPA_METHODS.length };
}

/**
 * A project's angles on its mesh, from the project alone: for a batch export, where what a project file stored was taken at other distances
 * than the folder's, and for the sweeps, which no file stores. The same functions as the app's, with a tree of its own in place of the view's.
 */
export function* projectAnglesSteps(st: ProjectState, mesh: RegionMesh): Steps<ProjectAngles> {
  const { positions, index, offset } = mesh;
  const { unit, type } = st.specimen;
  const { edge, epa, bulb } = st.sampling;
  const base = yield* surfaceMeasuresSteps(positions, index);
  const size = specimenSize(base.volume);
  const candidates = (yield* triangleBvhSteps(positions, index)).planeCandidates;
  const out: ProjectAngles = { values: { edge: [], flake: null }, sweep: { edge: [], flake: null } };
  for (const c of st.curves) {
    if (!measuresEdgeAngle(c, type)) continue;
    const line = measuredLine(c, st);
    const r = yield* edgeAnglesSteps({ positions, index, offset, points: line.points, closed: line.closed, unit, meanEdge: base.meanEdge, candidates, size, pcts: allPcts(edge) });
    if (!r) continue;
    out.values.edge.push({ curveId: c.id, ...pickPcts([r], edge.values)! });
    if (sweepValues(edge.sweep).length) out.sweep.edge.push({ curveId: c.id, ...pickPcts([r], sweepValues(edge.sweep))! });
  }
  if (type === 'flake' && (allPcts(epa).length || allPcts(bulb).length)) {
    const { upper, upperComponent } = yield* projectLayersSteps(st, mesh);
    const platform = new Set(st.regions.flatMap((r, i) => (r.type === 'platform' && upperComponent[i] >= 0 ? [upperComponent[i]] : [])));
    const platformFaces = upper && platform.size ? yield* facesOfPiecesSteps(upper, platform) : null;
    const w = yield* flakeWalksSteps({ positions, index, offset, matrix: st.flake.axis?.matrix ?? null, P: st.flake.axis?.start ?? null, platformFaces, unit, meanEdge: base.meanEdge, candidates });
    out.values.flake = flakeAngles(w, size, unit, { epa: epa.values, bulb: bulb.values });
    out.sweep.flake = flakeAngles(w, size, unit, { epa: sweepValues(epa.sweep), bulb: sweepValues(bulb.sweep) });
  }
  return out;
}
