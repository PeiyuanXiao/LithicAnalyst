import { FACE_OUTLINE, regionsInUse, regionsOfType } from '../core/fields';
import type { Curve, GmConfig, ProjectState, Vec3 } from '../core/types';
import type { GmMesh, GmRegionSource } from './gm';
import { GM_TEMPLATE_PARAMETERS } from './gmTemplate';
import { arcLengths, nearestArc, pointAtArc } from './landmarks';
import type { Steps } from './steps';

/**
 * The lists of the configuration (landmarks, curves, surface patches) as one specimen's own annotations give them, so that it can be the template at once. Only what other
 * specimens can have too is listed: named landmarks, and the types of curves and regions this specimen has exactly one of.
 */

export const GM_LIST_PARAMETERS = {
  /** A landmark stands at an open curve's end, or on a closed curve, when it is no further from it than this share of the curve's length. */
  NEAR_SHARE: 0.1,
  /** The points of a curve that is added to the list. */
  CURVE_POINTS: 20,
} as const;

export type GmLists = Pick<GmConfig, 'landmarks' | 'curves' | 'patches'>;

type Annotated = Pick<ProjectState, 'specimen' | 'landmarks' | 'curves' | 'regions'>;

const tally = (values: readonly string[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const v of values) if (v.trim() !== '') out.set(v, (out.get(v) ?? 0) + 1);
  return out;
};

const typeOf = (c: Pick<Curve, 'attributes'>): string => (typeof c.attributes.type === 'string' ? c.attributes.type : '');

/** What a specimen has to list, and how often: names of landmarks, types of curves (not the outlines of a core's faces, which may be drawn anyhow) and of regions, in the order they were made. */
const has = (st: Annotated) => {
  const regions = regionsInUse(st);
  return {
    landmark: tally(st.landmarks.filter((l) => !l.code).map((l) => l.name)),
    curve: tally(st.curves.filter((c) => c.points.length > 1).map(typeOf).filter((type) => type !== FACE_OUTLINE)),
    region: new Map([...tally(regions.map((r) => r.type)).keys()].map((type) => [type, regionsOfType(regions, type, st.specimen.type).length])),
  };
};

/** Whether a specimen has anything that can be listed. */
export const gmListable = (st: Annotated): boolean => Object.values(has(st)).some((m) => [...m.values()].includes(1));

export interface GmLeftOut {
  what: 'landmark' | 'curve' | 'region';
  /** The landmarks' name, or the type. */
  name: string;
  n: number;
}

/** What a specimen has more than one of, so it cannot be told which is meant, and the lists do not name. */
export function gmLeftOut(st: Annotated, lists: GmLists): GmLeftOut[] {
  const named = { landmark: new Set(lists.landmarks.map((l) => l.name)), curve: new Set(lists.curves.map((q) => q.curveType)), region: new Set(lists.patches.map((p) => p.regionType)) };
  const all = has(st);
  return (['landmark', 'curve', 'region'] as const).flatMap((what) => [...all[what]].flatMap(([name, n]) => (n > 1 && !named[what].has(name) ? [{ what, name, n }] : [])));
}

/** An item of the curves' list can be laid only when it says where to begin, and an open one where to end; and a closed one which way to run. */
export const curveLacks = (q: GmConfig['curves'][number]): 'ends' | 'way' | null => (!q.start || (!q.closed && !q.end) ? 'ends' : q.closed && !q.leftRegion && !q.via ? 'way' : null);

/**
 * The lists by a specimen's own annotations (in slices): every landmark of a name of its own; each curve that is the only one of its type, an open one between the landmarks nearest its ends, a
 * closed one from the landmark nearest it, with the first of the regions listed that lies along it on one side only always on its left (none: by the next nearest landmark); each region that is the only one of its
 * type. A curve without its landmarks is listed, but not ticked. `find`, `sides`: the specimen's regions and what lies along its curves (compute/projectRegions.ts).
 */
export function* gmListsSteps(st: Annotated, find: GmRegionSource['find'], sides: NonNullable<GmMesh['sides']>): Steps<GmLists> {
  const all = has(st);
  const marks = st.landmarks.filter((l) => !l.code && all.landmark.get(l.name) === 1);
  const patches = [...all.region].filter(([type, n]) => n === 1 && !('reason' in find(type))).map(([regionType]) => ({ on: true, regionType, count: GM_TEMPLATE_PARAMETERS.PATCH_DEFAULT }));
  /** The landmarks within reach of a place that depends on the landmark, the nearest first. */
  const near = (reach: number, place: (p: Vec3) => Vec3): string[] =>
    marks
      .map((l) => ({ name: l.name, d: Math.hypot(...place(l.point).map((v, k) => v - l.point[k])) }))
      .filter((x) => x.d <= reach)
      .sort((a, b) => a.d - b.d)
      .map((x) => x.name);
  const curves: GmConfig['curves'] = [];
  for (const c of st.curves) {
    yield;
    const curveType = typeOf(c);
    if (all.curve.get(curveType) !== 1 || c.points.length < 2) continue;
    const cum = arcLengths(c.points, c.closed);
    const reach = GM_LIST_PARAMETERS.NEAR_SHARE * cum[cum.length - 1];
    const asked = { curveType, count: GM_LIST_PARAMETERS.CURVE_POINTS };
    let item: GmConfig['curves'][number];
    if (c.closed) {
      const [start = '', next = ''] = near(reach, (p) => pointAtArc(c.points, true, cum, nearestArc(c.points, true, cum, p)));
      let leftRegion = '';
      for (const p of patches) {
        const beside = yield* sides(c, p.regionType);
        if ((beside.left > 0) === (beside.right > 0)) continue;
        leftRegion = p.regionType;
        break;
      }
      item = { on: true, ...asked, closed: true, start, via: leftRegion ? '' : next, leftRegion };
    } else {
      const [start = ''] = near(reach, () => c.points[0]), [end = ''] = near(reach, () => c.points[c.points.length - 1]);
      // (one landmark near both ends stands at one of them)
      item = { on: true, ...asked, start, end: end === start ? '' : end };
    }
    curves.push({ ...item, on: !curveLacks(item) });
  }
  return { landmarks: marks.map((l) => ({ on: true, name: l.name })), curves, patches };
}
