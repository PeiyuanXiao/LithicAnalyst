import type { RetouchAngleCurve } from '../core/derived';
import { isBicone, type CoreConfiguration } from '../compute/bicone';
import { EPA_METHODS, FLAKE_ANGLES, FLAKE_MEASURES, FLAKE_PROXIMAL_COLUMNS, type FlakeAngles, type FlakeMeasures } from '../compute/flake';
import { bsaSettingsOf } from '../compute/bulb';
import { techAngleDeg } from '../compute/technologicalFrame';
import type { PlaneResult } from '../compute/planes';
import { curveLength } from '../core/curveGeometry';
import type { RegionResult, RegionTotals } from '../compute/regions';
import type { AgreementRow, SummaryRow } from '../compute/agreement';
import { EDGE_ANGLE_METHODS, edgeAngleMeans, type MeanStation } from '../compute/edgeAngle';
import { RETOUCH_ANGLE_METHODS } from '../compute/retouchAngle';
import { RETOUCH_SUMMARY, type RetouchIndices } from '../compute/retouchIndex';
import { sharpOfCurve } from '../compute/sharpEdge';
import { symmetrySourceCode, type SymmetryValues } from '../compute/symmetry';
import { measuredLine } from '../compute/measuredLine';
import { edgeAxis, edgeLabels, placedEdges, sharpPieces, type WorkingEdgeRow } from '../compute/workingEdge';
import { frameSource, type AutoMeasurements, type EdgeAngleCurve } from '../core/derived';
import { CURVE_FIELDS, SCAR_FIELDS, takesWorkingEdges } from '../core/fields';
import { measurementUnit, measurementValue } from '../core/measurements';
import { frameAxes } from '../core/frame';
import { vectorLength } from '../core/store';
import { hasVector, scarSources, type ProjectState } from '../core/types';
import { distance } from '../core/vec';

export interface CsvOptions {
  /** Prefix a UTF-8 byte-order mark so Excel shows non-ASCII notes correctly. */
  excelBom: boolean;
}

export const fmt = (n: number): string => {
  if (!Number.isFinite(n)) return '';
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? '0' : String(r);
};

export const csvCell = (v: unknown): string => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * One row per scar with a direction arrow, coordinates in the original mesh
 * coordinate system (scars without an arrow are left out).
 * Enumerated fields are written as their codes (e.g. "bulb_truncated"), which
 * stay the same in every interface language. `platform_face` and
 * `flaking_surface` come from the volumetric configuration (empty without it,
 * or for a scar on a face or cone that is no flaking surface; the bicone has no
 * platforms). `source` says where an imported arrow came from (`iges:<file name>`), empty for one drawn here.
 */
export function scarVectorCsv(state: Readonly<ProjectState>, opts: CsvOptions, config: CoreConfiguration | null = null): string {
  const header = [
    'specimen_id',
    'scar_id',
    'start_x',
    'start_y',
    'start_z',
    'end_x',
    'end_y',
    'end_z',
    'length',
    ...SCAR_FIELDS.map((f) => f.key),
    'platform_face',
    'flaking_surface',
    'unit',
    'tech_angle_deg',
    'source',
  ];
  const sources = scarSources(state);
  const placed = new Map<string, { platform?: string; surface: string | null }>((config?.scars ?? []).map((p) => [p.id, p]));
  const flakeFrame = state.specimen.type === 'flake' ? state.flake.axis?.matrix ?? null : null;
  // a generic specimen's arrows have no scar attributes but the note, whatever they held on another type
  const attribute = (a: { attributes: Record<string, unknown> }, key: string) => (state.specimen.type === 'generic' && key !== 'note' ? '' : csvCell(a.attributes[key]));
  const rows = state.scars.filter(hasVector).map((a) =>
    [
      csvCell(state.specimen.id),
      csvCell(a.label),
      fmt(a.vector.start[0]),
      fmt(a.vector.start[1]),
      fmt(a.vector.start[2]),
      fmt(a.vector.end[0]),
      fmt(a.vector.end[1]),
      fmt(a.vector.end[2]),
      fmt(vectorLength(a.vector)),
      ...SCAR_FIELDS.map((f) => attribute(a, f.key)),
      placed.get(a.id)?.platform ?? '',
      placed.get(a.id)?.surface ?? '',
      csvCell(state.specimen.unit),
      // a flake's scars, in its technological frame
      flakeFrame ? cell(techAngleDeg(flakeFrame, a.vector.start, a.vector.end)) : '',
      csvCell(sources.get(a.id) ?? ''),
    ].join(','),
  );
  const body = [header.join(','), ...rows].join('\n') + '\n';
  return (opts.excelBom ? '﻿' : '') + body;
}

/** The rows of edge_angles.csv, or (`sweep`) of edge_angle_sweep.csv, which has no working edges. */
function edgeAngleRows(state: Readonly<ProjectState>, curves: readonly EdgeAngleCurve[], sweep: boolean): string[] {
  const rows: string[] = [];
  const edgeAt = edgeLabels(state);
  const pct = new Map<number, string>();
  for (const r of curves) {
    const c = state.curves.find((x) => x.id === r.curveId);
    if (!c) continue;
    for (const k of r.pcts) pct.set(k, fmt(k));
    const line = [csvCell(state.specimen.id), csvCell(c.label), csvCell(c.attributes.type)].join(',');
    r.stations.forEach((s, k) => {
      const at = `${line},${k},${fmt(s.position)}`;
      const edge = sweep ? '' : ',' + csvCell(edgeAt(c.id, s.position));
      r.pcts.forEach((p, i) => {
        for (const m of EDGE_ANGLE_METHODS) rows.push(`${at},${pct.get(p)},${cell(r.distances[i])},${m},${cell(s[m][i])}${edge}`);
      });
    });
  }
  return rows;
}

/**
 * Long format: one row per station, distance and method of each curve measured. `distance_pct`: % of the specimen's size S; `distance`: the
 * same in the coordinate unit (empty without S: the mesh is not closed, and no angle is taken). `angle_deg` empty where the section ends
 * before the distance, or one side has no triangles.
 */
export function edgeAnglesCsv(state: Readonly<ProjectState>, curves: readonly EdgeAngleCurve[], opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,curve_type,station,position,distance_pct,distance,method,angle_deg,working_edge';
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...edgeAngleRows(state, curves, false)].join('\n') + '\n';
}

/** The same at the distances of the sweep, without the working edges. */
export function edgeAngleSweepCsv(state: Readonly<ProjectState>, curves: readonly EdgeAngleCurve[], opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,curve_type,station,position,distance_pct,distance,method,angle_deg';
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...edgeAngleRows(state, curves, true)].join('\n') + '\n';
}

/** A flake's exterior platform angle (`epa`) and bulb angle (`bulb`): one row per angle, method and distance (flake_angles.csv, and at the distances of the sweeps flake_angle_sweep.csv). */
export function flakeAnglesCsv(state: Readonly<ProjectState>, angles: FlakeAngles | null, opts: CsvOptions): string {
  const rows = FLAKE_ANGLES.flatMap((kind) => {
    const set = angles?.[kind];
    return (set?.pcts ?? []).flatMap((p, i) => EPA_METHODS.map((m) => [csvCell(state.specimen.id), kind, m, fmt(p), cell(set!.distances[i]), cell(set![m][i])].join(',')));
  });
  return (opts.excelBom ? '\uFEFF' : '') + ['specimen_id,angle,method,distance_pct,distance,angle_deg', ...rows].join('\n') + '\n';
}

/**
 * Long format: one row per station, retouch layer and method of each curve measured. `distance`: from the edge to the layer's
 * outer end, along the section; `retouch_region`: the region where the layer begins; `angle_deg` empty where the other side ends first.
 */
export function retouchAnglesCsv(state: Readonly<ProjectState>, curves: readonly RetouchAngleCurve[], opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,station,position,retouch_region,retouch_layer,distance,method,angle_deg,working_edge';
  const rows: string[] = [];
  const edgeAt = edgeLabels(state);
  for (const r of curves) {
    const c = state.curves.find((x) => x.id === r.curveId);
    if (!c) continue;
    r.stations.forEach((s, k) => {
      const edge = csvCell(edgeAt(c.id, s.position));
      for (const x of s.stretches) {
        const region = state.regions.find((g) => g.id === x.region)?.label ?? '';
        for (const m of RETOUCH_ANGLE_METHODS) rows.push([csvCell(state.specimen.id), csvCell(c.label), String(k), fmt(s.position), csvCell(region), String(x.layer), fmt(x.distance), m, cell(x[m]), edge].join(','));
      }
    });
  }
  return (opts.excelBom ? '﻿' : '') + [header, ...rows].join('\n') + '\n';
}

/** One row per retouched station of each curve measured (`filled`: its missing area comes from the stations on either side). */
export function retouchSectionsCsv(state: Readonly<ProjectState>, r: RetouchIndices | null, opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,station,position,segment,x,y,depth_dorsal,depth_ventral,removed_area,filled,original_angle_deg,recession,retouch_height,thickness,giur,working_edge';
  const label = new Map(state.curves.map((c) => [c.id, c.label]));
  const edgeAt = edgeLabels(state);
  const rows = (r?.stations ?? []).filter((s) => label.has(s.curveId)).map((s) =>
    [csvCell(state.specimen.id), csvCell(label.get(s.curveId)), String(s.station), fmt(s.position), cell(s.segment), cell(s.x), cell(s.y), cell(s.depth_dorsal), cell(s.depth_ventral), cell(s.removed_area), String(s.filled), cell(s.original_angle_deg), cell(s.recession), cell(s.retouch_height), cell(s.thickness), cell(s.giur), csvCell(edgeAt(s.curveId, s.position))].join(','),
  );
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...rows].join('\n') + '\n';
}

/** One row per retouch region on each curve measured; regions by label; `chord` and `depth` empty where it goes all round the curve. */
export function retouchSegmentsCsv(state: Readonly<ProjectState>, r: RetouchIndices | null, opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,retouch_region,retouch_layer,face,start_position,end_position,length,chord,depth,working_edge';
  const label = new Map(state.curves.map((c) => [c.id, c.label]));
  const edgeAt = edgeLabels(state);
  const rows = (r?.segments ?? []).filter((s) => label.has(s.curveId)).map((s) =>
    [csvCell(state.specimen.id), csvCell(label.get(s.curveId)), csvCell(state.regions.find((g) => g.id === s.region)?.label ?? ''), String(s.layer), s.face ?? '', fmt(s.start_position), fmt(s.end_position), fmt(s.length), cell(s.chord), cell(s.depth), csvCell(edgeAt(s.curveId, s.middle ?? (s.start_position + s.end_position) / 2))].join(','),
  );
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...rows].join('\n') + '\n';
}

/** The sixteen segments of a flake: how far in the retouch reaches (`penetration`, 0–1) and the score. */
export function invasivenessCsv(state: Readonly<ProjectState>, r: RetouchIndices | null, opts: CsvOptions): string {
  const rows = (r?.penetration ?? []).map((s) => [csvCell(state.specimen.id), s.face, String(s.segment), fmt(s.penetration), fmt(s.score)].join(','));
  return (opts.excelBom ? '\uFEFF' : '') + ['specimen_id,face,segment,penetration,score', ...rows].join('\n') + '\n';
}

/** One row per sharp stretch of each curve measured, under the project's rule (none without a threshold); lengths in the coordinate unit. */
export function edgeSharpCsv(state: Readonly<ProjectState>, curves: readonly EdgeAngleCurve[], opts: CsvOptions): string {
  const header = 'specimen_id,curve_id,method,distance_pct,distance,threshold_deg,segment,start_position,end_position,length,working_edge';
  const rows: string[] = [];
  const rule = state.sharpEdge;
  for (const r of curves) {
    // (of a flake's edge alone)
    const c = state.curves.find((x) => x.id === r.curveId && takesWorkingEdges(x, state.specimen.type));
    const line = c ? measuredLine(c, state) : null;
    const sharp = line ? sharpOfCurve(r, line.closed, rule, state.specimen.unit) : null;
    if (!c || !line || !sharp) continue;
    const distance = r.distances[r.pcts.indexOf(rule.distance_pct!)] ?? null;
    // cut where a working edge begins or ends
    const axis = edgeAxis(line, state.specimen.unit);
    const placed = placedEdges(axis, state.workingEdges.filter((e) => e.curveId === c.id));
    for (const s of sharpPieces(sharp.segments, placed, r.length, line.closed)) rows.push([csvCell(state.specimen.id), csvCell(c.label), rule.method, cell(rule.distance_pct), cell(distance), cell(rule.threshold), String(s.segment), fmt(s.start), fmt(s.end), fmt(s.length), csvCell(s.edge)].join(','));
  }
  return (opts.excelBom ? '﻿' : '') + [header, ...rows].join('\n') + '\n';
}

/** A component of a frame, as its matrix is stored (to 9 decimals). */
const frameCell = (v: number): string => String(Math.round(v * 1e9) / 1e9 + 0);

/** The columns of frames.csv after `specimen_id`. */
export const FRAME_COLUMNS = ['source', ...(['x_axis', 'y_axis', 'z_axis', 'origin'] as const).flatMap((v) => ['x', 'y', 'z'].map((c) => `${v}_${c}`))];

/**
 * The specimen frame, one row (also without one: its source and numbers empty): the unit axes and the origin in original
 * coordinates, so that specimen = R · (p − origin) with the axes X, Y, Z as the rows of R (core/frame.ts).
 */
export function framesCsv(state: Readonly<ProjectState>, opts: CsvOptions): string {
  const f = state.specimen.frame;
  const a = f ? frameAxes(f.matrix) : null;
  const cells = f && a ? [csvCell(f.source), ...[a.x, a.y, a.z, a.origin].flat().map(frameCell)] : FRAME_COLUMNS.map(() => '');
  return (opts.excelBom ? '\ufeff' : '') + [['specimen_id', ...FRAME_COLUMNS].join(','), [csvCell(state.specimen.id), ...cells].join(',')].join('\n') + '\n';
}

/** The columns of working_edges.csv after `specimen_id`. */
export const WORKING_EDGE_COLUMNS = ['working_edge', 'name', 'curve_id', 'start_position', 'end_position', 'length', 'sharp_length', 'retouched_length', 'retouch_perimeter', 'retouch_perimeter_dorsal', 'retouch_perimeter_ventral', 'removed_volume', 'erp', 'erp_filled_share', 'giur', 'giur_stations', 'edge_curvature', 'edge_curvature_chord', 'edge_curvature_depth', 'note'] as const;

/** An angle as edge_angles.csv writes it (to 6 decimals), read back. */
const asWritten = (v: number | null): number | null => (v === null || !Number.isFinite(v) ? null : Number(fmt(v)));

/** A mean edge angle: to 10 decimals, so that the mean of the values in edge_angles.csv is it to 1e-9. */
const meanCell = (v: number | null): string => (v === null ? '' : String(Math.round(v * 1e10) / 1e10));

/**
 * The mean edge angles of each working edge of the curves measured, and of the whole of each curve without any (`working_edge` empty: any
 * curve but a flake's edge), one row per method and distance: of the stations whose `working_edge` in edge_angles.csv is the row's, from the
 * values as that file has them, so that grouping it in R gives them again.
 */
export function edgeAngleMeansCsv(state: Readonly<ProjectState>, curves: readonly EdgeAngleCurve[], opts: CsvOptions): string {
  const edgeAt = edgeLabels(state);
  const rows = curves.flatMap((r) => {
    const c = state.curves.find((x) => x.id === r.curveId);
    if (!c) return [];
    const stations: MeanStation[] = r.stations.map((s) => ({ three_points: s.three_points.map(asWritten), two_lines: s.two_lines.map(asWritten), surface_average: s.surface_average.map(asWritten) }));
    const own = takesWorkingEdges(c, state.specimen.type) ? placedEdges(edgeAxis(measuredLine(c, state), state.specimen.unit), state.workingEdges.filter((e) => e.curveId === c.id)) : [];
    return (own.length ? own.map((p) => p.edge.label) : ['']).flatMap((edge) => {
      const scope = r.stations.flatMap((s, k) => (edgeAt(c.id, s.position) === edge ? [k] : []));
      const means = edgeAngleMeans({ pcts: r.pcts, stations }, scope);
      return EDGE_ANGLE_METHODS.flatMap((m) => r.pcts.map((p, i) => [csvCell(state.specimen.id), csvCell(c.label), csvCell(edge), m, fmt(p), cell(r.distances[i]), meanCell(means[m][i].mean)].join(',')));
    });
  });
  return (opts.excelBom ? '\uFEFF' : '') + ['specimen_id,curve_id,working_edge,method,distance_pct,distance,mean_deg', ...rows].join('\n') + '\n';
}

/**
 * One row per working edge of the curves measured, and one per such curve without any (`working_edge` empty): lengths in the coordinate
 * unit, ratios as 0–1. The columns from the retouch indices are empty but for a flake. The sharp length is judged anew by the
 * state's rule (in a folder, the folder's), from the curves' edge angles. Last the edge's note.
 */
export function workingEdgesCsv(state: Readonly<ProjectState>, edges: readonly WorkingEdgeRow[], curves: readonly EdgeAngleCurve[], opts: CsvOptions): string {
  const label = new Map(state.curves.map((c) => [c.id, c.label]));
  const rule = state.sharpEdge;
  const sharpLength = (e: WorkingEdgeRow): number | null => {
    const c = state.curves.find((x) => x.id === e.curveId && takesWorkingEdges(x, state.specimen.type)), r = curves.find((x) => x.curveId === e.curveId);
    const line = c ? measuredLine(c, state) : null;
    const sharp = line && r ? sharpOfCurve(r, line.closed, rule, state.specimen.unit) : null;
    if (!c || !line || !r || !sharp) return null;
    if (!e.label) return sharp.length;
    const placed = placedEdges(edgeAxis(line, state.specimen.unit), state.workingEdges.filter((x) => x.curveId === c.id));
    return sharpPieces(sharp.segments, placed, r.length, line.closed).filter((p) => p.edge === e.label).reduce((s, p) => s + p.length, 0);
  };
  const rows = edges.filter((e) => label.has(e.curveId)).map((e) =>
    [
      csvCell(state.specimen.id),
      csvCell(e.label),
      csvCell(e.name),
      csvCell(label.get(e.curveId)),
      fmt(e.start_position),
      fmt(e.end_position),
      fmt(e.length),
      cell(sharpLength(e)),
      cell(e.retouched_length),
      cell(e.retouch_perimeter),
      cell(e.retouch_perimeter_dorsal),
      cell(e.retouch_perimeter_ventral),
      cell(e.removed_volume),
      cell(e.erp),
      cell(e.erp_filled_share),
      cell(e.giur),
      cell(e.giur_stations),
      cell(e.edge_curvature),
      cell(e.edge_curvature_chord),
      cell(e.edge_curvature_depth),
      // (an implied edge is no working edge: no note)
      csvCell(e.label ? state.workingEdges.find((x) => x.id === e.id)?.note ?? '' : ''),
    ].join(','),
  );
  return (opts.excelBom ? '\uFEFF' : '') + [['specimen_id', ...WORKING_EDGE_COLUMNS].join(','), ...rows].join('\n') + '\n';
}

/** What flakes.csv has of the retouch indices, after the measurements. */
export const RETOUCH_FLAKE_COLUMNS = ['retouch_axis', 'retouch_fit_length', ...RETOUCH_SUMMARY] as const;

/**
 * One row per flake: where its frame came from, and its measurements (empty where there is no value; lengths in the specimen's unit), then
 * its retouch indices (`retouch`: null when they have not been computed; left out: the measurements alone), then the proximal measures:
 * PSIA, the BSA with its level and whether its ends were set by hand (`true` / `false`), the vertical intervals and the
 * mesh's mean edge length round P.
 */
export function flakesCsv(state: Readonly<ProjectState>, measures: Partial<FlakeMeasures> | null, opts: CsvOptions, retouch?: RetouchIndices | null): string {
  const header: string[] = ['specimen_id', 'unit', 'frame_source', ...FLAKE_MEASURES];
  const row = [csvCell(state.specimen.id), csvCell(state.specimen.unit), csvCell(frameSource(state)), ...FLAKE_MEASURES.map((k) => cell(measures?.[k] ?? null))];
  if (retouch !== undefined) {
    header.push(...RETOUCH_FLAKE_COLUMNS);
    row.push(retouch?.axis ?? '', cell(retouch?.fitLength ?? null), ...RETOUCH_SUMMARY.map((k) => cell(retouch?.[k] ?? null)));
  }
  const bsa = bsaSettingsOf(state.flake);
  header.push(...FLAKE_PROXIMAL_COLUMNS);
  row.push(...FLAKE_PROXIMAL_COLUMNS.map((k) => (k === 'bsa_level_mm' ? fmt(bsa.level) : k === 'bsa_ends_moved' ? String(!!bsa.ends) : cell(measures?.[k] ?? null))));
  return (opts.excelBom ? '﻿' : '') + [header.join(','), row.join(',')].join('\n') + '\n';
}

/**
 * One row per curve point, in order along each curve (long format).
 * `arc_length` is the distance along the curve from its first point; `anchor`
 * marks points placed by the user; a closed curve's last point connects back
 * to its first, and `length` (the whole curve) includes that closing segment.
 */
export function curveCsv(state: Readonly<ProjectState>, opts: CsvOptions): string {
  const header = [
    'specimen_id',
    'curve_id',
    'point_index',
    'x',
    'y',
    'z',
    'arc_length',
    'anchor',
    'closed',
    'length',
    ...CURVE_FIELDS.map((f) => f.key),
    'unit',
  ];
  const rows: string[] = [];
  for (const c of state.curves) {
    const anchors = new Set(c.anchorIndex);
    const total = fmt(curveLength(c));
    const tail = [...CURVE_FIELDS.map((f) => csvCell(c.attributes[f.key])), csvCell(state.specimen.unit)].join(',');
    let arc = 0;
    c.points.forEach((p, i) => {
      if (i > 0) arc += distance(c.points[i - 1], p);
      rows.push(
        [
          csvCell(state.specimen.id),
          csvCell(c.label),
          String(i),
          fmt(p[0]),
          fmt(p[1]),
          fmt(p[2]),
          fmt(arc),
          anchors.has(i) ? 'true' : 'false',
          c.closed ? 'true' : 'false',
          total,
          tail,
        ].join(','),
      );
    });
  }
  const body = [header.join(','), ...rows].join('\n') + '\n';
  return (opts.excelBom ? '\uFEFF' : '') + body;
}

const cell = (n: number | null): string => (n === null ? '' : fmt(n));

/**
 * One row per specimen: the automatic measurements. Lengths are in the
 * specimen unit, the area in unit², the volume in unit³, `size_s` (the cube root of the volume) in the unit; volume-based values
 * are empty when the mesh is not closed (or not yet measured). `file` is the
 * model (its path in a folder; by default its file name).
 */
export function measurementsCsv(
  state: Readonly<ProjectState>,
  auto: AutoMeasurements | null,
  opts: CsvOptions,
  regions: RegionTotals | null = null,
  nodule: { radius: number; rms: number } | null = null,
  file: string = state.mesh?.fileName ?? '',
): string {
  const header = [
    'specimen_id',
    'unit',
    'length',
    'width',
    'thickness',
    'surface_area',
    'volume',
    'size_s',
    'closed',
    'area_scar',
    'area_cortex',
    'area_joint',
    'area_damage',
    'cortex_ratio',
    'nodule_radius',
    'nodule_fit_rms',
    'file',
  ];
  const row = [
    csvCell(state.specimen.id),
    csvCell(state.specimen.unit),
    cell(auto?.length ?? null),
    cell(auto?.width ?? null),
    cell(auto?.thickness ?? null),
    cell(auto?.surfaceArea ?? null),
    cell(auto?.volume ?? null),
    cell(auto?.sizeS ?? null),
    auto ? String(auto.closed) : '',
    cell(regions?.scar ?? null),
    cell(regions?.cortex ?? null),
    cell(regions?.joint ?? null),
    cell(regions?.damage ?? null),
    cell(regions?.cortexRatio ?? null),
    cell(nodule?.radius ?? null),
    cell(nodule?.rms ?? null),
    csvCell(file),
  ];
  return (opts.excelBom ? '﻿' : '') + [header.join(','), row.join(',')].join('\n') + '\n';
}

export const SYMMETRY_COLUMNS = ['specimen_id', 'symmetry_id', 'source', 'source_id', 'volume_symmetry', 'area_symmetry', 'shape_symmetry', 'volume_a', 'volume_b', 'area_a', 'area_b', 'deviation_mean', 'deviation_rms', 'deviation_p95', 'unit', 'note'] as const;

/**
 * One row per symmetry reference: its source (`plane` / `curve` by label, `frame` as `technological_x`, `specimen_y`, …), the three
 * symmetries (0–1, no unit), the sides' volumes (unit³) and areas (unit²), and the mirror deviation (unit). Empty: not computed,
 * or the reason the details give (an open mesh has no volume or shape symmetry; a plane that does not cut the mesh, no sides).
 */
export function symmetryCsv(state: Readonly<ProjectState>, values: readonly SymmetryValues[], opts: CsvOptions): string {
  const rows = state.symmetry.map((s) => {
    const v = values.find((x) => x.id === s.id);
    const src = symmetrySourceCode(s, state);
    return [
      csvCell(state.specimen.id),
      csvCell(s.label),
      src.kind,
      csvCell(src.id),
      cell(v?.volumeSymmetry ?? null),
      cell(v?.areaSymmetry ?? null),
      cell(v?.shapeSymmetry ?? null),
      cell(v?.volumeA ?? null),
      cell(v?.volumeB ?? null),
      cell(v?.areaA ?? null),
      cell(v?.areaB ?? null),
      cell(v?.deviationMean ?? null),
      cell(v?.deviationRms ?? null),
      cell(v?.deviationP95 ?? null),
      csvCell(state.specimen.unit),
      csvCell(s.note),
    ].join(',');
  });
  return (opts.excelBom ? '﻿' : '') + [SYMMETRY_COLUMNS.join(','), ...rows].join('\n') + '\n';
}

/** One row per manual measurement; points it does not use are left empty; angles are in degrees. */
export function manualMeasurementsCsv(state: Readonly<ProjectState>, opts: CsvOptions): string {
  const header = ['specimen_id', 'measure_id', 'type', 'value', 'unit'];
  for (let i = 1; i <= 3; i++) header.push(`p${i}_x`, `p${i}_y`, `p${i}_z`);
  const rows = state.measurements.map((m) => {
    const pts: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = m.points[i];
      pts.push(...(p ? [fmt(p[0]), fmt(p[1]), fmt(p[2])] : ['', '', '']));
    }
    return [csvCell(state.specimen.id), csvCell(m.label), m.type, fmt(measurementValue(m)), csvCell(measurementUnit(m, state.specimen.unit)), ...pts].join(',');
  });
  return (opts.excelBom ? '﻿' : '') + [header.join(','), ...rows].join('\n') + '\n';
}

/** One row per fitted plane; `m00 … m33` is the row-major matrix from original to plane coordinates. Invalid planes have empty numbers. */
export function planesCsv(state: Readonly<ProjectState>, planes: PlaneResult[], opts: CsvOptions): string {
  const header = ['specimen_id', 'plane_id', 'method', 'center_x', 'center_y', 'center_z', 'normal_x', 'normal_y', 'normal_z'];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) header.push(`m${r}${c}`);
  const rows = planes.map((p) => {
    const nums = p.valid && p.center && p.normal && p.matrix ? [...p.center, ...p.normal, ...p.matrix].map(fmt) : new Array<string>(22).fill('');
    return [csvCell(state.specimen.id), csvCell(p.label), p.method, ...nums].join(',');
  });
  return (opts.excelBom ? '﻿' : '') + [header.join(','), ...rows].join('\n') + '\n';
}

/** One row per surface region; `scar_id` is the label of the scar it belongs to; area in unit²; `note`: the annotator's. */
export function regionsCsv(state: Readonly<ProjectState>, regions: RegionResult[], opts: CsvOptions): string {
  const header = ['specimen_id', 'region_id', 'type', 'scar_id', 'area', 'unit', 'parent_region', 'retouch_layer', 'note'];
  // those that follow a flake's annotations belong to the flake
  const hidden = state.specimen.type === 'flake' ? [] : state.regions.filter((r) => r.auto).map((r) => r.id);
  const rows = regions.filter((r) => !hidden.includes(r.id)).map((r) => {
    const scar = r.scarId ? state.scars.find((s) => s.id === r.scarId)?.label ?? '' : '';
    const parent = r.parent ? regions.find((x) => x.id === r.parent)?.label ?? '' : '';
    const note = state.regions.find((x) => x.id === r.id)?.note ?? '';
    return [csvCell(state.specimen.id), csvCell(r.label), csvCell(r.type), csvCell(scar), cell(r.area), csvCell(state.specimen.unit), csvCell(parent), cell(r.retouchLayer ?? null), csvCell(note)].join(',');
  });
  return (opts.excelBom ? '\uFEFF' : '') + [header.join(','), ...rows].join('\n') + '\n';
}

/** One row per recorded relation: `a_cuts_b` (scar_a is later than scar_b) or `indeterminate`; scars by label. */
export function relationsCsv(state: Readonly<ProjectState>, opts: CsvOptions): string {
  const label = new Map(state.scars.map((s) => [s.id, s.label]));
  const rows = state.relations
    .filter((r) => label.has(r.a) && label.has(r.b))
    .map((r) => [csvCell(state.specimen.id), csvCell(label.get(r.a)), csvCell(label.get(r.b)), r.kind].join(','));
  return (opts.excelBom ? '﻿' : '') + [['specimen_id', 'scar_a', 'scar_b', 'relation'].join(','), ...rows].join('\n') + '\n';
}

/**
 * One row per scar in a sequence: `series_order` counts the sequences from the
 * earliest (1); `order_in_series` counts the scars from the earliest, and is
 * empty when the order within the sequence is not set.
 */
export function seriesCsv(state: Readonly<ProjectState>, opts: CsvOptions): string {
  const label = new Map(state.scars.map((s) => [s.id, s.label]));
  const rows: string[] = [];
  state.sequences.forEach((q, i) => {
    q.scarIds
      .filter((id) => label.has(id))
      .forEach((id, k) => rows.push([csvCell(state.specimen.id), csvCell(q.label), String(i + 1), csvCell(label.get(id)), q.ordered ? String(k + 1) : ''].join(',')));
  });
  return (opts.excelBom ? '﻿' : '') + [['specimen_id', 'series_id', 'series_order', 'scar_id', 'order_in_series'].join(','), ...rows].join('\n') + '\n';
}

/**
 * Volumetric configuration, one row per specimen (codes; empty without a flaking surface,
 * or without arrows). The bicone gives no relations and no polarity. `file`: the
 * model's path, in a summary export only.
 */
export function configurationCsv(state: Readonly<ProjectState>, config: CoreConfiguration | null, opts: CsvOptions, file?: string): string {
  const header = ['specimen_id', 'model', 'frame', 'facial_character', 'flaking_surface_relation', 'platform_relation', 'polarity'];
  const box = config && !isBicone(config) ? config : null;
  const row = [csvCell(state.specimen.id), config?.model ?? state.configuration.model, config?.frame ?? '', config?.facialCharacter ?? '', box?.flakingSurfaceRelation ?? '', box?.platformRelation ?? '', box?.polarity ?? ''];
  if (file !== undefined) {
    header.push('file');
    row.push(csvCell(file));
  }
  return (opts.excelBom ? '﻿' : '') + [header.join(','), row.join(',')].join('\n') + '\n';
}

/**
 * One row per flaking surface: its faces and platforms (face codes joined by ";"), scars,
 * type and exploitation axis; for the bicone, its cone (`upper` / `lower`) and scars only.
 */
export function flakingSurfacesCsv(state: Readonly<ProjectState>, config: CoreConfiguration | null, opts: CsvOptions, file?: string): string {
  const header = ['specimen_id', 'surface_id', 'faces', 'platforms', 'also_platform', 'n_scars', 'surface_type', 'exploitation_axis'];
  if (file !== undefined) header.push('file');
  const surfaces = !config ? [] : isBicone(config)
    ? config.surfaces.map((s) => [s.id, s.cone, '', '', String(s.scarIds.length), '', ''])
    : config.surfaces.map((s) => [s.id, s.faces.join(';'), s.platforms.join(';'), String(s.alsoPlatform), String(s.scarIds.length), s.type, s.axis]);
  const rows = surfaces.map((cells) => {
    const row = [csvCell(state.specimen.id), ...cells];
    if (file !== undefined) row.push(csvCell(file));
    return row.join(',');
  });
  return (opts.excelBom ? '﻿' : '') + [header.join(','), ...rows].join('\n') + '\n';
}

/** Observer agreement, one row per value (long format); `value` is empty when undefined (e.g. κ with one category). */
export function agreementCsv(specimenId: string, rows: readonly AgreementRow[], opts: CsvOptions): string {
  const header = 'specimen_id,item_type,item_key,annotator_a,annotator_b,metric,value';
  const body = rows.map((r) => [csvCell(specimenId), r.itemType, csvCell(r.itemKey), csvCell(r.a), csvCell(r.b), r.metric, fmt(r.value)].join(','));
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...body].join('\n') + '\n';
}

/** The agreement table summarised by item type, metric and pair of observers. */
export function agreementSummaryCsv(specimenId: string, rows: readonly SummaryRow[], opts: CsvOptions): string {
  const header = 'specimen_id,item_type,metric,annotator_a,annotator_b,n,mean,sd,min,max';
  const body = rows.map((r) => [csvCell(specimenId), r.itemType, r.metric, csvCell(r.a), csvCell(r.b), String(r.n), fmt(r.mean), fmt(r.sd), fmt(r.min), fmt(r.max)].join(','));
  return (opts.excelBom ? '\uFEFF' : '') + [header, ...body].join('\n') + '\n';
}
