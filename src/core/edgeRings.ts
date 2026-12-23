import { mayBeEdge, measuresEdgeAngle, type SpecimenType } from './fields';
import type { Curve, ProjectState } from './types';

/**
 * An edge that goes all round a specimen, by the curves drawn along it: a closed curve, or the open ones that are its pieces, between
 * which cortex or a blunt stretch was left out. (Where the ring runs over those gaps is found on the model: `compute/edgeRing.ts`.)
 */
export interface EdgeRing {
  /** The id of its first curve, in the project's order. */
  id: string;
  curves: Curve[];
  closed: boolean;
}

type WithCurves = { curves: readonly Curve[]; specimen: Pick<ProjectState['specimen'], 'type'> };

/** Whether an open curve is a piece of an edge: its type is one whose edge angles are measured unless the user says otherwise (then it is one whatever the user says), or the user has them measured. */
const isPiece = (c: Curve, specimen: SpecimenType): boolean => measuresEdgeAngle(c, specimen) || measuresEdgeAngle({ attributes: c.attributes }, specimen);

/** The edges among a project's curves: each closed curve by itself (not the outline of a core's face, unless its edge angles are measured), and the open pieces of the same type together. */
export function edgeRings({ curves, specimen }: WithCurves): EdgeRing[] {
  const rings: EdgeRing[] = [];
  for (const c of curves) {
    if (c.closed) {
      if (mayBeEdge(c)) rings.push({ id: c.id, curves: [c], closed: true });
    } else if (isPiece(c, specimen.type)) {
      const ring = rings.find((r) => !r.closed && r.curves[0].attributes.type === c.attributes.type);
      if (ring) ring.curves.push(c);
      else rings.push({ id: c.id, curves: [c], closed: false });
    }
  }
  return rings;
}

/** Those with waviness and roughness: the edge angles of one of their curves are measured. */
export const measuredRings = (state: WithCurves): EdgeRing[] => edgeRings(state).filter((r) => r.curves.some((c) => measuresEdgeAngle(c, state.specimen.type)));

/** The edge a curve is of (null: of none). */
export const ringOf = (state: WithCurves, curveId: string): EdgeRing | null => edgeRings(state).find((r) => r.curves.some((c) => c.id === curveId)) ?? null;

/** Whether two edges run along the same line. */
export const sameLine = (a: Omit<EdgeRing, 'id'>, b: Omit<EdgeRing, 'id'>): boolean =>
  a.closed === b.closed && a.curves.length === b.curves.length && a.curves.every(({ points }, i) => {
    const other = b.curves[i].points;
    return points === other || (points.length === other.length && points.every((p, j) => p.every((x, k) => x === other[j][k])));
  });

/** An edge by its curves' labels: `C1+C2` in the tables, `C1 + C2` on screen. */
export const ringLabel = (ring: Pick<EdgeRing, 'curves'>, plus = '+'): string => ring.curves.map((c) => c.label).join(plus);
