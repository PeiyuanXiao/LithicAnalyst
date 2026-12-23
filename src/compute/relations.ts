/**
 * Stratigraphy of scars: "A cuts B" means A is later than B. Checks the
 * recorded relations against each other and against the removal sequences,
 * and lays out a Harris matrix. Pure functions on ids.
 */

import type { ProjectState } from '../core/types';

export interface RelationEdge {
  /** The later scar. */
  later: string;
  earlier: string;
}

export interface SequenceInput {
  id: string;
  label: string;
  /** Members; their order counts only when `ordered`. Sequences are listed earliest first. */
  scarIds: string[];
  ordered: boolean;
}

export interface RelationChecks {
  /** Groups of scars whose relations go round in a circle. */
  cycles: string[][];
  /** Relations inside such a group (they cannot all be true). */
  cycleEdges: RelationEdge[];
  /** A cuts B, but A's sequence comes before B's. */
  sequenceConflicts: Array<RelationEdge & { laterSequence: string; earlierSequence: string }>;
  /** A cuts B in the same ordered sequence, but A is listed before B. */
  orderConflicts: Array<RelationEdge & { sequence: string }>;
  /** Scars in no sequence (only reported when there are sequences). */
  unassigned: string[];
  /** Number of problems (the unassigned scars count as one hint). */
  count: number;
}

/** The scars, the "cuts" relations (indeterminate ones are left out) and the sequences of a project. */
export function relationInputs(state: Pick<ProjectState, 'scars' | 'relations' | 'sequences'>): { scarIds: string[]; edges: RelationEdge[]; sequences: SequenceInput[] } {
  return {
    scarIds: state.scars.map((s) => s.id),
    edges: state.relations.filter((r) => r.kind === 'a_cuts_b').map((r) => ({ later: r.a, earlier: r.b })),
    sequences: state.sequences.map((q) => ({ id: q.id, label: q.label, scarIds: q.scarIds, ordered: q.ordered })),
  };
}

const key = (e: RelationEdge) => `${e.later}>${e.earlier}`;

/** Strongly connected components with more than one scar (Tarjan). */
function cyclesOf(nodes: string[], edges: RelationEdge[]): string[][] {
  const out = new Map<string, string[]>();
  for (const n of nodes) out.set(n, []);
  for (const e of edges) out.get(e.later)?.push(e.earlier);
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const comps: string[][] = [];
  const visit = (v: string) => {
    index.set(v, counter);
    low.set(v, counter++);
    stack.push(v);
    onStack.add(v);
    for (const w of out.get(v) ?? []) {
      if (!index.has(w)) {
        visit(w);
        low.set(v, Math.min(low.get(v)!, low.get(w)!));
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!));
    }
    if (low.get(v) === index.get(v)) {
      const comp: string[] = [];
      let w: string;
      do {
        w = stack.pop()!;
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) comps.push(comp.reverse());
    }
  };
  for (const n of nodes) if (!index.has(n)) visit(n);
  return comps;
}

export function checkRelations(scarIds: string[], edges: RelationEdge[], sequences: SequenceInput[]): RelationChecks {
  const known = new Set(scarIds);
  const valid = edges.filter((e) => known.has(e.later) && known.has(e.earlier) && e.later !== e.earlier);
  const cycles = cyclesOf(scarIds, valid);
  const inCycle = new Map<string, number>();
  cycles.forEach((c, i) => c.forEach((id) => inCycle.set(id, i)));
  const cycleEdges = valid.filter((e) => inCycle.has(e.later) && inCycle.get(e.later) === inCycle.get(e.earlier));

  const seqOf = new Map<string, number>();
  sequences.forEach((s, i) => s.scarIds.forEach((id) => known.has(id) && !seqOf.has(id) && seqOf.set(id, i)));
  const sequenceConflicts: RelationChecks['sequenceConflicts'] = [];
  const orderConflicts: RelationChecks['orderConflicts'] = [];
  for (const e of valid) {
    const a = seqOf.get(e.later), b = seqOf.get(e.earlier);
    if (a === undefined || b === undefined) continue;
    if (a < b) sequenceConflicts.push({ ...e, laterSequence: sequences[a].id, earlierSequence: sequences[b].id });
    else if (a === b && sequences[a].ordered) {
      const list = sequences[a].scarIds;
      if (list.indexOf(e.later) < list.indexOf(e.earlier)) orderConflicts.push({ ...e, sequence: sequences[a].id });
    }
  }
  const unassigned = sequences.length ? scarIds.filter((id) => !seqOf.has(id)) : [];
  return {
    cycles,
    cycleEdges,
    sequenceConflicts,
    orderConflicts,
    unassigned,
    count: cycles.length + sequenceConflicts.length + orderConflicts.length + (unassigned.length ? 1 : 0),
  };
}

/** One problem found by the checks, with the scars it involves (for listing and highlighting). */
export type RelationProblem =
  | { kind: 'cycle'; scars: string[] }
  | { kind: 'sequence'; scars: [string, string]; sequences: [string, string] }
  | { kind: 'order'; scars: [string, string]; sequence: string }
  | { kind: 'unassigned'; scars: string[] };

export function relationProblems(c: RelationChecks): RelationProblem[] {
  return [
    ...c.cycles.map((scars): RelationProblem => ({ kind: 'cycle', scars })),
    ...c.sequenceConflicts.map((e): RelationProblem => ({ kind: 'sequence', scars: [e.later, e.earlier], sequences: [e.laterSequence, e.earlierSequence] })),
    ...c.orderConflicts.map((e): RelationProblem => ({ kind: 'order', scars: [e.later, e.earlier], sequence: e.sequence })),
    ...(c.unassigned.length ? [{ kind: 'unassigned', scars: c.unassigned } as RelationProblem] : []),
  ];
}

export type RelationResults = RelationChecks & {
  /** The relations left after the transitive reduction (those a Harris matrix draws). */
  direct: RelationEdge[];
};

export function relationResults(state: Pick<ProjectState, 'scars' | 'relations' | 'sequences'>): RelationResults {
  const { scarIds, edges, sequences } = relationInputs(state);
  const checks = checkRelations(scarIds, edges, sequences);
  const known = new Set(scarIds);
  return { ...checks, direct: directRelations(edges.filter((e) => known.has(e.later) && known.has(e.earlier) && e.later !== e.earlier), checks.cycleEdges) };
}

/** Relations implied by others are left out (transitive reduction); relations in a cycle are kept. */
export function directRelations(edges: RelationEdge[], cycleEdges: RelationEdge[]): RelationEdge[] {
  const cyc = new Set(cycleEdges.map(key));
  const dag = edges.filter((e) => !cyc.has(key(e)));
  const out = new Map<string, string[]>();
  for (const e of dag) (out.get(e.later) ?? out.set(e.later, []).get(e.later)!).push(e.earlier);
  const reachableAvoiding = (from: string, to: string): boolean => {
    // is `to` reachable from `from` without using the direct edge from → to?
    const seen = new Set<string>();
    const stack = (out.get(from) ?? []).filter((x) => x !== to);
    while (stack.length) {
      const v = stack.pop()!;
      if (v === to) return true;
      if (seen.has(v)) continue;
      seen.add(v);
      stack.push(...(out.get(v) ?? []));
    }
    return false;
  };
  const unique = new Map(dag.map((e) => [key(e), e]));
  return [...[...unique.values()].filter((e) => !reachableAvoiding(e.later, e.earlier)), ...cycleEdges];
}

/** Which scar is later than which, from all "cuts" relations chained (the transitive closure). */
export interface Stratigraphy {
  /** `a` is later than `b` through one or more relations. */
  later(a: string, b: string): boolean;
  /** `a` comes before (is earlier than) `b`: `b` is later and not also earlier (a cycle). */
  before(a: string, b: string): boolean;
  /** The relations leading from `later` down to `earlier` (fewest steps), or null. */
  chain(later: string, earlier: string): RelationEdge[] | null;
  /** Sequence `p` comes before `q`: a member of q is later than one of p, and no member of p is later than one of q. */
  sequenceBefore(p: readonly string[], q: readonly string[]): boolean;
}

export function stratigraphy(scarIds: readonly string[], edges: readonly RelationEdge[]): Stratigraphy {
  const known = new Set(scarIds);
  const out = new Map<string, string[]>();
  for (const e of edges) if (known.has(e.later) && known.has(e.earlier) && e.later !== e.earlier) (out.get(e.later) ?? out.set(e.later, []).get(e.later)!).push(e.earlier);
  // breadth first from each scar: what lies below it, and the step each was reached from
  const below = new Map<string, Map<string, string>>();
  const reach = (from: string): Map<string, string> => {
    let seen = below.get(from);
    if (seen) return seen;
    seen = new Map();
    const queue = [from];
    for (let i = 0; i < queue.length; i++)
      for (const w of out.get(queue[i]) ?? [])
        if (!seen.has(w)) {
          seen.set(w, queue[i]);
          queue.push(w);
        }
    below.set(from, seen);
    return seen;
  };
  const later = (a: string, b: string) => a !== b && reach(a).has(b);
  return {
    later,
    before: (a, b) => later(b, a) && !later(a, b),
    chain: (a, b) => {
      const seen = reach(a);
      if (a === b || !seen.has(b)) return null;
      const path: RelationEdge[] = [];
      for (let v = b; v !== a; v = seen.get(v)!) path.unshift({ later: seen.get(v)!, earlier: v });
      return path;
    },
    sequenceBefore: (p, q) => q.some((y) => p.some((x) => later(y, x))) && !p.some((x) => q.some((y) => later(x, y))),
  };
}

/**
 * Items reordered so that `before(a, b)` puts a ahead of b, otherwise keeping
 * their order: each step takes the first item nothing left must precede.
 * Items caught in a cycle of `before` keep their order among themselves.
 */
export function stableOrder<T>(items: readonly T[], before: (a: T, b: T) => boolean): T[] {
  const n = items.length;
  const pred: number[][] = items.map((_, i) => items.flatMap((_, j) => (i !== j && before(items[j], items[i]) ? [j] : [])));
  // strongly connected components (Tarjan); constraints inside one are dropped
  const comp = new Int32Array(n).fill(-1);
  const index = new Int32Array(n).fill(-1), low = new Int32Array(n);
  const stack: number[] = [];
  const onStack = new Uint8Array(n);
  let counter = 0, comps = 0;
  const visit = (v: number) => {
    index[v] = low[v] = counter++;
    stack.push(v);
    onStack[v] = 1;
    for (const w of pred[v]) {
      if (index[w] < 0) {
        visit(w);
        low[v] = Math.min(low[v], low[w]);
      } else if (onStack[w]) low[v] = Math.min(low[v], index[w]);
    }
    if (low[v] === index[v]) {
      let w: number;
      do {
        w = stack.pop()!;
        onStack[w] = 0;
        comp[w] = comps;
      } while (w !== v);
      comps++;
    }
  };
  for (let v = 0; v < n; v++) if (index[v] < 0) visit(v);
  const placed = new Uint8Array(n);
  const out: T[] = [];
  while (out.length < n) {
    let next = -1;
    for (let i = 0; i < n && next < 0; i++) if (!placed[i] && pred[i].every((j) => placed[j] || comp[j] === comp[i])) next = i;
    placed[next] = 1;
    out.push(items[next]);
  }
  return out;
}

/**
 * The sequences in the order the relations call for (earliest first), and
 * the members of each ordered sequence likewise. Whatever the relations do not
 * decide keeps the order it had; scars or sequences caught in a cycle keep
 * theirs among themselves (the checks report the cycle).
 */
export function orderSequences<T extends Pick<SequenceInput, 'scarIds' | 'ordered'>>(scarIds: readonly string[], edges: readonly RelationEdge[], sequences: readonly T[]): T[] {
  const s = stratigraphy(scarIds, edges);
  const inner = sequences.map((q) => {
    if (!q.ordered || q.scarIds.length < 2) return q;
    const ids = stableOrder(q.scarIds, s.before);
    return ids.every((id, i) => id === q.scarIds[i]) ? q : { ...q, scarIds: ids };
  });
  return stableOrder(inner, (p, q) => s.sequenceBefore(p.scarIds, q.scarIds));
}

/** What the matrix frames: a sequence's scars, or those of a core's face. */
export interface HarrisGroup {
  id: string;
  label: string;
  scarIds: readonly string[];
}

export interface HarrisLayout {
  width: number;
  height: number;
  nodes: Array<{ id: string; x: number; y: number }>;
  edges: Array<{ from: string; to: string; cycle: boolean }>;
  /** The frames, by the sequence or the face they are of ('': the scars of none that have no relation either); `divider`: where a line sets the scars without a relation apart from the others in it (null: it has not both). */
  boxes: Array<{ id: string; label: string; x: number; y: number; w: number; h: number; divider: number | null }>;
  /** Whether the frames are a core's faces: then the colours alone tell the sequences, and `legend` names them, under the matrix. */
  byFace: boolean;
  legend: Array<{ sequence: string; label: string; x: number; y: number }>;
  /** Scars without any "cuts" relation (none, or only "cannot tell"): how early or late they are nobody has said. */
  unrelated: string[];
}

/** The scars without a relation in a frame stand below one another, as many as the matrix has rows, and no fewer than this. */
const LOOSE_ROWS = 4;
/** The size of the frames' labels and of the legend's, and the legend's measures: its swatches, from a swatch to its label, from one item to the next, a line of them (px). */
export const HARRIS_LABEL = { size: 10, swatch: 10, gap: 5, between: 14, row: 18 } as const;

/** About how wide a label is in the panel's type (the export's is narrower): a Chinese character is as wide as the type is high, a Latin letter 0.62 of that. */
const labelWidth = (text: string): number => [...text].reduce((w, c) => w + (c.codePointAt(0)! > 0x2e7f ? 1 : 0.62), 0) * HARRIS_LABEL.size;

export interface HarrisOptions {
  /** A core's faces in the order of the frames, each with its scars: the frames are theirs once one of them has any. */
  faces?: readonly HarrisGroup[];
  /** The label of the scars that no frame has and that have no relation. */
  unrelatedLabel?: string;
  cell?: { w: number; h: number; pad: number };
}

/**
 * Harris matrix: one node per scar, later scars higher up (rows by the longest
 * chain of relations below them, cycles ignored), grouped side by side by
 * sequence, or by a core's faces, with only the direct relations drawn. The
 * scars that no group has come last, without a frame. Scars without any "cuts"
 * relation stand on the right in their group's frame, set apart by a line; those
 * of no group in a last column, framed and labelled `unrelatedLabel`. By faces the
 * frames are all as high, and within a row a sequence's scars stand side by side.
 */
export function harrisLayout(scarIds: readonly string[], edges: readonly RelationEdge[], sequences: readonly SequenceInput[], checks: RelationChecks, { faces = [], unrelatedLabel = '', cell = { w: 64, h: 52, pad: 14 } }: HarrisOptions = {}): HarrisLayout {
  const all = new Set(scarIds);
  const valid = edges.filter((e) => all.has(e.later) && all.has(e.earlier) && e.later !== e.earlier);
  const known = new Set(valid.flatMap((e) => [e.later, e.earlier]));
  const related = scarIds.filter((id) => known.has(id)), unrelated = scarIds.filter((id) => !known.has(id));
  const cyc = new Set(checks.cycleEdges.map(key));
  // rank = longest chain of earlier scars (without cycle edges)
  const below = new Map<string, string[]>();
  for (const e of valid) if (!cyc.has(key(e))) (below.get(e.later) ?? below.set(e.later, []).get(e.later)!).push(e.earlier);
  const rank = new Map<string, number>();
  const rankOf = (v: string, trail: Set<string>): number => {
    if (rank.has(v)) return rank.get(v)!;
    if (trail.has(v)) return 0;
    trail.add(v);
    const r = Math.max(-1, ...(below.get(v) ?? []).map((w) => rankOf(w, trail))) + 1;
    trail.delete(v);
    rank.set(v, r);
    return r;
  };
  related.forEach((id) => rankOf(id, new Set()));
  const top = Math.max(0, ...rank.values());
  const rows = related.length ? top + 1 : 0, deep = Math.max(rows, LOOSE_ROWS);
  // groups: the faces, or the sequences, in their order, then the related scars in none
  const byFace = faces.some((f) => f.scarIds.some((id) => all.has(id)));
  const turn = new Map(sequences.flatMap((q, i) => q.scarIds.map((id) => [id, i] as const)));
  const turnOf = (id: string) => turn.get(id) ?? sequences.length;
  const inOrder = (ids: readonly string[]) => (byFace ? [...ids].sort((a, b) => turnOf(a) - turnOf(b)) : [...ids]);
  const groups = (byFace ? faces : sequences).map((g) => ({ id: g.id, label: g.label, ids: inOrder(g.scarIds.filter((id) => all.has(id))) }));
  const grouped = new Set(groups.flatMap((g) => g.ids));
  groups.push({ id: '', label: '', ids: inOrder(related.filter((id) => !grouped.has(id))) });
  const nodes: HarrisLayout['nodes'] = [];
  const boxes: HarrisLayout['boxes'] = [];
  const yOf = (row: number) => cell.pad * 2 + row * cell.h + cell.h / 2;
  const frame = (from: number, to: number) => ({ y: yOf(from) - cell.h / 2 - 4, h: (to - from + 1) * cell.h + 8 });
  let x0 = cell.pad, last = rows - 1;
  for (const g of groups) {
    if (!g.ids.length) continue;
    const used: number[] = [];
    const place = (id: string, x: number, row: number) => {
      nodes.push({ id, x: x + cell.w / 2, y: yOf(row) });
      used.push(row);
    };
    // columns within the group: as many as the busiest row
    const perRow = new Map<number, number>();
    for (const id of g.ids) {
      if (!known.has(id)) continue;
      const r = rank.get(id)!, c = perRow.get(r) ?? 0;
      perRow.set(r, c + 1);
      place(id, x0 + cell.pad + c * cell.w, top - r);
    }
    const cols = Math.max(0, ...perRow.values());
    // on its right those without a relation: from its first row down, or from higher up when they would not have the room
    const loose = g.ids.filter((id) => !known.has(id));
    const apart = cols && loose.length ? cell.pad : 0;
    const from = byFace || !used.length ? 0 : Math.max(0, Math.min(Math.min(...used), deep - loose.length));
    loose.forEach((id, i) => place(id, x0 + cell.pad + cols * cell.w + apart + Math.floor(i / deep) * cell.w, from + (i % deep)));
    const inner = (cols + Math.ceil(loose.length / deep)) * cell.w + apart;
    const w = Math.max(inner + 2 * cell.pad, byFace && g.id ? labelWidth(g.label) + 2 * 5 : 0);
    if (g.id) {
      boxes.push({ id: g.id, label: g.label, x: x0, ...frame(Math.min(...used), Math.max(...used)), w, divider: apart ? x0 + cell.pad + cols * cell.w + apart / 2 : null });
      last = Math.max(last, ...used);
    }
    x0 += w + cell.pad;
  }
  if (byFace) for (const b of boxes) Object.assign(b, frame(0, last));
  // the scars of no group without a relation: one column, from the top
  const alone = unrelated.filter((id) => !grouped.has(id));
  if (alone.length) {
    alone.forEach((id, i) => nodes.push({ id, x: x0 + cell.pad + cell.w / 2, y: yOf(i) }));
    boxes.push({ id: '', label: unrelatedLabel, x: x0, ...frame(0, alone.length - 1), w: cell.w + 2 * cell.pad, divider: null });
    x0 += cell.w + 3 * cell.pad;
    last = Math.max(last, alone.length - 1);
  }
  let width = Math.max(x0, 2 * cell.pad + cell.w), height = Math.max(1, last + 1) * cell.h + 4 * cell.pad;
  // the sequences by their colours: as many of them in a line as there is room for
  const legend: HarrisLayout['legend'] = [];
  if (byFace) {
    const { swatch, gap, between, row } = HARRIS_LABEL;
    const items = sequences.filter((q) => q.scarIds.some((id) => all.has(id))).map((q) => ({ sequence: q.id, label: q.label, w: swatch + gap + labelWidth(q.label) }));
    width = Math.max(width, ...items.map((i) => i.w + 2 * cell.pad));
    let x = cell.pad, y = height - cell.pad + row / 2;
    for (const { w, ...item } of items) {
      if (x > cell.pad && x + w > width - cell.pad) {
        x = cell.pad;
        y += row;
      }
      legend.push({ ...item, x, y });
      x += w + between;
    }
    if (items.length) height = y + row / 2 + cell.pad;
  }
  return {
    width,
    height,
    nodes,
    edges: directRelations(valid, checks.cycleEdges).map((e) => ({ from: e.later, to: e.earlier, cycle: cyc.has(key(e)) })),
    boxes,
    byFace,
    legend,
    unrelated,
  };
}
