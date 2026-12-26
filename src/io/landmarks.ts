import { gmLandPairs, type GmResult } from '../compute/gm';
import type { StoredGmConfig } from '../compute/gmTemplate';
import { shownLandmarks, type LandmarkRow, type LandmarkTable } from '../compute/landmarks';
import type { ProjectState } from '../core/types';
import { csvCell, numbersIn, type CsvOptions } from './csv';

/**
 * The exports of the landmarks, and of the points for geometric morphometrics. The files of one kind list the same points in the
 * same order: row k of one is point k of the others, and the sliding definitions refer to these numbers.
 */

/** A point's coordinates as text, in a specimen's unit: NA where it has no such point (for `geomorph::estimate.missing`). */
const coordinates = (r: LandmarkRow, unit: string): string[] => (r.missing ? ['NA', 'NA', 'NA'] : r.point.map(numbersIn(unit).fmt));

/** TPS with 3D coordinates (LM3), for geomorph::readland.tps and Morpho. */
export function landmarksTps(state: Readonly<ProjectState>, table: Pick<LandmarkTable, 'rows'>): string {
  const lines = [`LM3=${table.rows.length}`, ...table.rows.map((r) => coordinates(r, state.specimen.unit).join(' ')), `ID=${state.specimen.id.replace(/[\r\n]/g, ' ')}`];
  return lines.join('\n') + '\n';
}

/**
 * 3D Slicer markups (.fcsv). The coordinates are the mesh file's own; Slicer
 * reads model files as LPS by default, so the points land on the model.
 */
export function landmarksFcsv(table: Pick<LandmarkTable, 'rows'>, unit: string): string {
  const head = ['# Markups fiducial file version = 4.11', '# CoordinateSystem = LPS', '# columns = id,x,y,z,ow,ox,oy,oz,vis,sel,lock,label,desc,associatedNodeID'];
  const rows = table.rows.map((r) => [String(r.index), ...coordinates(r, unit), '0', '0', '0', '1', '1', '1', '0', csvCell(r.name), csvCell(r.setId), ''].join(','));
  return [...head, ...rows].join('\n') + '\n';
}

/** The landmarks' table (`landmarkTable` of the state), one row each, last its `note`. */
export function landmarksCsv(state: Readonly<ProjectState>, table: Pick<LandmarkTable, 'rows'>, opts: CsvOptions): string {
  const landmarks = shownLandmarks(state);
  const header = 'specimen_id,index,name,x,y,z,note';
  const rows = table.rows.map((r) => [csvCell(state.specimen.id), String(r.index), csvCell(r.name), ...coordinates(r, state.specimen.unit), csvCell(landmarks[r.index - 1]?.note ?? '')].join(','));
  return (opts.excelBom ? '﻿' : '') + [header, ...rows].join('\n') + '\n';
}

/** The sliding curve semilandmarks, for geomorph's `curves`: by point number, the ends of a curve not among them. */
export function gmCurvesCsv(gm: Pick<GmResult, 'curves'>): string {
  return ['before,slide,after', ...gm.curves.map((s) => s.join(','))].join('\n') + '\n';
}

/** The points by a grid in left–right pairs, for geomorph's `bilat.symmetry(…, object.sym = TRUE, land.pairs = …)`: by point number. */
export function gmLandPairsCsv(gm: Pick<GmResult, 'rows'>, config: Pick<StoredGmConfig, 'edge' | 'platformOutline'>): string {
  return ['left,right', ...gmLandPairs(gm, config).map((p) => p.join(','))].join('\n') + '\n';
}

/** The surface semilandmarks, for geomorph's `surfaces`: by point number. */
export function gmSurfacesCsv(gm: Pick<GmResult, 'surfaces'>): string {
  return ['index', ...gm.surfaces.map(String)].join('\n') + '\n';
}

/**
 * The points by a configuration: `kind` is `fixed`, `curve` or `surface`, `set_id` the curve, the part of a grid or the patch of surface. By a template each row also says its number within its curve or
 * patch (`set_index`; `index` stays the point's number in the file, which the sliding definitions go by) and whether the check flagged it; `name` is the landmark's name, the curve's or the region's type, to take a part in R.
 * Last, for a point of a grid, its row and its column (one of them for a point of an outline).
 */
export function gmLandmarksCsv(state: Readonly<ProjectState>, gm: Pick<GmResult, 'rows' | 'method'>, opts: CsvOptions): string {
  const template = gm.method === 'template';
  const whole = (n: number | undefined) => (n === undefined ? '' : String(n));
  const header = `specimen_id,index,name,kind,set_id,x,y,z${template ? ',set_index,flagged' : ''},row,col`;
  const rows = gm.rows.map((r) => [csvCell(state.specimen.id), String(r.index), csvCell(r.name), r.kind, csvCell(r.setId), ...coordinates(r, state.specimen.unit), ...(template ? [whole(r.setIndex), r.flagged ? '1' : '0'] : []), whole(r.row), whole(r.col)].join(','));
  return (opts.excelBom ? '﻿' : '') + [header, ...rows].join('\n') + '\n';
}

/** Which files of the points an export has: the tables, with what slides and what is paired; the coordinates in the formats of other programs. */
export interface GmKinds {
  tables: boolean;
  other: boolean;
}

/** The definitions that go with the points, by their numbers and what their names end in: by a grid geomorph's (with the pairs left and right), by a template Morpho's as well. */
export function gmDefinitions(gm: GmResult, config: Pick<StoredGmConfig, 'edge' | 'platformOutline'>): Array<{ suffix: string; text: string }> {
  const morpho = gm.method === 'template';
  const out: Array<{ suffix: string; text: string }> = [];
  if (gm.curves.length) out.push({ suffix: 'gm_curves.csv', text: gmCurvesCsv(gm) });
  if ((gm.curves.length || gm.surfaces.length) && morpho) out.push({ suffix: 'gm_smvector.csv', text: gmSmvectorCsv(gm) });
  if (gm.curves.length && morpho) out.push({ suffix: 'gm_outlines.csv', text: gmOutlinesCsv(gm) });
  if (gm.surfaces.length) out.push({ suffix: 'gm_surfaces.csv', text: gmSurfacesCsv(gm) });
  if (!morpho && gmLandPairs(gm, config).length) out.push({ suffix: 'gm_land_pairs.csv', text: gmLandPairsCsv(gm, config) });
  if (gm.surfaces.length && morpho) out.push({ suffix: 'gm_surp.csv', text: gmSurpCsv(gm) });
  return out;
}

/** The files of one specimen's points, by what their names end in; `model`: its model's path. */
export function gmFiles(state: Readonly<ProjectState>, gm: GmResult, model: string, opts: CsvOptions, kinds: GmKinds): Array<{ suffix: string; text: string }> {
  const out: Array<{ suffix: string; text: string }> = [];
  if (kinds.tables) {
    out.push({ suffix: 'gm_landmarks.csv', text: gmLandmarksCsv(state, gm, opts) }, ...gmDefinitions(gm, state.gm));
    if (gm.method === 'template') out.push({ suffix: 'gm_models.csv', text: gmModelsCsv([{ id: state.specimen.id, file: model }]) });
  }
  if (kinds.other) out.push({ suffix: 'gm_landmarks.tps', text: landmarksTps(state, gm) }, { suffix: 'gm_landmarks.fcsv', text: landmarksFcsv(gm, state.specimen.unit) });
  return out;
}

/** The curves of a sliding definition as lists of point numbers in their order, both ends among them (Morpho's `outlines`). */
export function gmOutlines(curves: GmResult['curves']): number[][] {
  const out: number[][] = [];
  let last: [number, number, number] | null = null;
  for (const c of curves) {
    if (last && c[0] === last[1] && c[1] === last[2]) out[out.length - 1].push(c[2]);
    else out.push([c[0], c[1], c[2]]);
    last = c;
  }
  return out;
}

/** Morpho `slider3d`, `SMvector`: all the points that slide, along curves and on surfaces, by point number in ascending order. One that is not in it stays fixed there, whatever `surp` says. */
export function gmSmvectorCsv(gm: Pick<GmResult, 'curves' | 'surfaces'>): string {
  const sliding = new Set([...gm.curves.map((c) => c[1]), ...gm.surfaces]);
  return ['index', ...[...sliding].sort((a, b) => a - b).map(String)].join('\n') + '\n';
}

/** Morpho `slider3d`, `outlines`: which curve, and its points in their order; in R, `split(index, outline)`. */
export function gmOutlinesCsv(gm: Pick<GmResult, 'curves'>): string {
  return ['outline,index', ...gmOutlines(gm.curves).flatMap((line, k) => line.map((p) => `${k + 1},${p}`))].join('\n') + '\n';
}

/** Morpho `slider3d`, `surp`: those of `SMvector` that slide on surfaces, by point number. */
export const gmSurpCsv = (gm: Pick<GmResult, 'surfaces'>): string => ['index', ...gm.surfaces.map(String)].join('\n') + '\n';

/** Each specimen's model, by its path relative to the folder (Morpho `slider3d`, `sur.path` and `sur.name`). */
export function gmModelsCsv(rows: ReadonlyArray<{ id: string; file: string }>): string {
  return ['specimen_id,model', ...rows.map((r) => `${csvCell(r.id)},${csvCell(r.file)}`)].join('\n') + '\n';
}
