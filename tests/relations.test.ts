import { describe, expect, it } from 'vitest';
import { checkRelations, directRelations, harrisLayout, orderSequences, relationInputs, relationProblems, relationResults, stableOrder, stratigraphy, type HarrisGroup, type HarrisLayout, type RelationEdge, type SequenceInput } from '../src/compute/relations';
import { addScarVector, addSequence, deleteRelation, deleteScar, moveInSequence, moveSequence, setRelation, setScarSequence, updateSequence, updateSpecimen } from '../src/core/actions';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import { emptyProject, ProjectStore } from '../src/core/store';
import { relationsCsv, seriesCsv } from '../src/io/csv';
import { HARRIS_PRINT, HARRIS_SCREEN, harrisSvg } from '../src/render/harris';
import { sequenceColor } from '../src/render/sequenceColor';
import { numbers } from './drawing';

const cut = (later: string, earlier: string): RelationEdge => ({ later, earlier });

describe('scar relations', () => {
  it('find cycles', () => {
    const c = checkRelations(['a', 'b', 'c', 'd'], [cut('a', 'b'), cut('b', 'c'), cut('c', 'a'), cut('d', 'a')], []);
    expect(c.cycles.map((x) => x.sort())).toEqual([['a', 'b', 'c']]);
    expect(c.cycleEdges).toHaveLength(3);
    expect(c.count).toBe(1);
    expect(checkRelations(['a', 'b'], [cut('a', 'b')], []).count).toBe(0);
  });

  it('find contradictions with the sequences and their order, and scars in none', () => {
    const seqs = [
      { id: 'q1', label: 'Q1', scarIds: ['a', 'b'], ordered: true },
      { id: 'q2', label: 'Q2', scarIds: ['c'], ordered: false },
    ];
    // c (Q2, later sequence) cuts a: fine. a (Q1) cuts c (Q2): contradiction.
    const c = checkRelations(['a', 'b', 'c', 'd'], [cut('c', 'a'), cut('a', 'c'), cut('a', 'b')], seqs);
    expect(c.sequenceConflicts.map((x) => [x.later, x.earlier])).toEqual([['a', 'c']]);
    // a is listed before b in Q1 (earlier), yet a cuts b
    expect(c.orderConflicts.map((x) => [x.later, x.earlier, x.sequence])).toEqual([['a', 'b', 'q1']]);
    expect(c.unassigned).toEqual(['d']);
    // the a ↔ c cycle, both conflicts, and the unassigned hint
    expect(c.count).toBe(4);
    // an unordered sequence has no order to contradict
    expect(checkRelations(['a', 'b'], [cut('a', 'b')], [{ ...seqs[0], ordered: false }]).orderConflicts).toEqual([]);
  });

  it('draw only direct relations, later scars higher up', () => {
    const edges = [cut('a', 'b'), cut('b', 'c'), cut('a', 'c'), cut('x', 'y'), cut('y', 'x')];
    const checks = checkRelations(['a', 'b', 'c', 'x', 'y'], edges, []);
    expect(directRelations(edges, checks.cycleEdges).map((e) => `${e.later}>${e.earlier}`).sort()).toEqual(['a>b', 'b>c', 'x>y', 'y>x']);
    const layout = harrisLayout(['a', 'b', 'c', 'x', 'y'], edges, [], checks);
    const y = Object.fromEntries(layout.nodes.map((n) => [n.id, n.y]));
    expect(y.a).toBeLessThan(y.b);
    expect(y.b).toBeLessThan(y.c);
    expect(layout.edges.filter((e) => e.cycle)).toHaveLength(2);
    // groups by sequence get a box
    const boxed = harrisLayout(['a', 'b', 'c'], edges.slice(0, 3), [{ id: 'q', label: 'Q1', scarIds: ['a', 'b'], ordered: false }], checkRelations(['a', 'b', 'c'], edges.slice(0, 3), []));
    expect(boxed.boxes.map((b) => b.label)).toEqual(['Q1']);
  });
});

describe('the matrix\'s frames', () => {
  const cell = { w: 64, h: 52, pad: 14 };
  const lay = (ids: string[], edges: RelationEdge[], sequences: SequenceInput[], faces: HarrisGroup[] = []): HarrisLayout => harrisLayout(ids, edges, sequences, checkRelations(ids, edges, sequences), { faces, unrelatedLabel: 'No relation', cell });
  const seq = (id: string, scarIds: string[]): SequenceInput => ({ id, label: id, scarIds, ordered: true });
  const face = (id: string, label: string, scarIds: string[]): HarrisGroup => ({ id, label, scarIds });
  const at = (l: HarrisLayout, id: string) => l.nodes.find((n) => n.id === id)!;
  const inside = (l: HarrisLayout, id: string, box: HarrisLayout['boxes'][number]) => {
    const n = at(l, id);
    return n.x - 22 >= box.x && n.x + 22 <= box.x + box.w && n.y - 12 >= box.y && n.y + 12 <= box.y + box.h;
  };
  /** Nothing on top of anything else, and nothing outside the picture. */
  function clear(l: HarrisLayout, ids: string[]): void {
    expect(l.nodes.map((n) => n.id).sort()).toEqual([...ids].sort());
    for (const [i, a] of l.nodes.entries()) {
      expect(a.x - 22 >= 0 && a.x + 22 <= l.width && a.y - 12 >= 0 && a.y + 12 <= l.height).toBe(true);
      for (const b of l.nodes.slice(i + 1)) expect(Math.abs(a.x - b.x) >= 50 || Math.abs(a.y - b.y) >= 30, `${a.id} and ${b.id}`).toBe(true);
    }
    for (const [i, a] of l.boxes.entries()) {
      expect(a.x + a.w <= l.width && a.y + a.h <= l.height).toBe(true);
      for (const b of l.boxes.slice(i + 1)) expect(a.x + a.w < b.x || b.x + b.w < a.x || a.y + a.h < b.y || b.y + b.h < a.y, `${a.label} and ${b.label}`).toBe(true);
    }
  }

  // S1–S5 on the flaking surface, S6–S8 on the platform; Q2 on both; S4 and S8 have no relation, S9 lies on no face
  const ids = Array.from({ length: 10 }, (_, i) => `S${i + 1}`);
  const edges = [cut('S2', 'S1'), cut('S3', 'S2'), cut('S5', 'S2'), cut('S7', 'S6'), cut('S6', 'S1'), cut('S9', 'S1')];
  const sequences = [seq('Q1', ['S1', 'S2']), seq('Q2', ['S3', 'S6', 'S4']), seq('Q3', ['S5', 'S7', 'S10']), seq('Q4', [])];
  const faces = [face('f', 'Flaking surface', ['S1', 'S2', 'S3', 'S4', 'S5']), face('p', 'Platform', ['S6', 'S7', 'S8'])];

  it('by faces: a frame for each, one height, the same rows; what has no relation on the right in its own; the sequences in the legend', () => {
    const l = lay(ids, edges, sequences, faces);
    clear(l, ids);
    expect(l.byFace).toBe(true);
    expect(l.boxes.map((b) => [b.id, b.label])).toEqual([['f', 'Flaking surface'], ['p', 'Platform'], ['', 'No relation']]);
    const [f, p, none] = l.boxes;
    expect([f.y, f.h]).toEqual([p.y, p.h]);
    for (const id of faces[0].scarIds) expect(inside(l, id, f), id).toBe(true);
    for (const id of faces[1].scarIds) expect(inside(l, id, p), id).toBe(true);
    // S9 has a relation and no face: beside the frames; S10 has neither
    expect(l.boxes.some((b) => inside(l, 'S9', b))).toBe(false);
    expect(at(l, 'S9').x).toBeGreaterThan(p.x + p.w);
    expect(inside(l, 'S10', none)).toBe(true);
    // the rows by the relations alone, across the frames
    const y = (id: string) => at(l, id).y;
    expect([y('S3'), y('S5'), y('S7')]).toEqual([y('S3'), y('S3'), y('S3')]);
    expect([y('S2'), y('S6'), y('S9')]).toEqual([y('S2'), y('S2'), y('S2')]);
    expect(y('S3')).toBeLessThan(y('S2'));
    expect(y('S2')).toBeLessThan(y('S1'));
    // to the right of a line
    expect(at(l, 'S4').x - 22).toBeGreaterThan(f.divider!);
    for (const id of ['S1', 'S2', 'S3', 'S5']) expect(at(l, id).x + 22).toBeLessThan(f.divider!);
    expect(at(l, 'S8').x - 22).toBeGreaterThan(p.divider!);
    expect(l.unrelated).toEqual(['S4', 'S8', 'S10']);
    // under it all the sequences that have scars
    expect(l.legend.map((x) => x.label)).toEqual(['Q1', 'Q2', 'Q3']);
    expect(Math.min(...l.legend.map((x) => x.y))).toBeGreaterThan(Math.max(...l.boxes.map((b) => b.y + b.h)));
    // no scar on a face: the frames are the sequences', as before there were any
    const bare = lay(ids, edges, sequences, [face('f', 'Flaking surface', []), face('p', 'Platform', ['gone'])]);
    expect(bare).toEqual(lay(ids, edges, sequences));
    expect([bare.byFace, bare.legend]).toEqual([false, []]);
    expect(bare.boxes.map((b) => b.label)).toEqual(['Q1', 'Q2', 'Q3', 'No relation']);
  });

  it('by sequences: the scars with a relation stand where they did; the others on the right in their sequence\'s frame', () => {
    const l = lay(ids, edges, sequences);
    clear(l, ids);
    // (as it was before the scars without a relation came into the frames)
    expect(l.boxes.slice(0, 1)).toEqual([{ id: 'Q1', label: 'Q1', x: 14, y: 76, w: 92, h: 112, divider: null }]);
    expect(['S2', 'S1'].map((id) => at(l, id))).toEqual([{ id: 'S2', x: 60, y: 106 }, { id: 'S1', x: 60, y: 158 }]);
    const q2 = l.boxes[1];
    expect(q2.label).toBe('Q2');
    expect(['S3', 'S6'].map((id) => [at(l, id).x - q2.x, at(l, id).y])).toEqual([[46, 54], [46, 106]]);
    expect(at(l, 'S4').x - 22).toBeGreaterThan(q2.divider!);
    expect(inside(l, 'S4', q2)).toBe(true);
    // S8 is in none
    expect(inside(l, 'S8', l.boxes[3])).toBe(true);
  });

  it('as many of them below one another as the matrix has rows, and no fewer than four; then the next column', () => {
    const many = Array.from({ length: 21 }, (_, i) => `x${i}`);
    const columns = (l: HarrisLayout, own: string[]) => {
      const by = new Map<number, number>();
      for (const id of own) by.set(at(l, id).x, (by.get(at(l, id).x) ?? 0) + 1);
      return [...by].sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    };
    for (const [chain, deep] of [[0, 4], [3, 4], [6, 6]] as const) {
      const line = Array.from({ length: chain }, (_, i) => `c${i}`), steps = line.slice(1).map((id, i) => cut(id, line[i]));
      const all = [...line, ...many];
      for (const l of [lay(all, steps, [], [face('f', 'Flaking surface', all)]), lay(all, steps, [seq('Q1', all)])]) {
        clear(l, all);
        expect(l.boxes).toHaveLength(1);
        for (const id of all) expect(inside(l, id, l.boxes[0])).toBe(true);
        expect(columns(l, many)).toEqual([...Array(Math.floor(21 / deep)).fill(deep), ...(21 % deep ? [21 % deep] : [])]);
        expect(l.boxes[0].divider !== null).toBe(chain > 0);
      }
    }
  });

  it('whatever the scars, relations, sequences and faces: nothing covers anything else, each in its own frame, a sequence\'s scars side by side', () => {
    let framed = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const r = numbers(seed * 104_729), n = 1 + Math.floor(r() * 26), own = Array.from({ length: n }, (_, i) => `s${i}`);
      const steps: RelationEdge[] = [];
      for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) if (r() < 0.12) steps.push(r() < 0.95 ? cut(own[i], own[j]) : cut(own[j], own[i]));
      const deal = (parts: number, most: number) => {
        const pool = [...own].sort((a, b) => Number(a.slice(1)) * 7 % 13 - Number(b.slice(1)) * 7 % 13);
        return Array.from({ length: parts }, () => pool.splice(0, Math.floor(r() * most)));
      };
      const qs = deal(Math.floor(r() * 6), 7).map((x, i) => seq(`Q${i + 1}`, x));
      const fs = deal(1 + Math.floor(r() * 4), 12).map((x, i) => face(`f${i}`, i % 2 ? `剥片面 R${i}` : `Flaking surface and platform R${i}`, x));
      const l = lay(own, steps, qs, fs);
      clear(l, own);
      if (!l.byFace) continue;
      framed++;
      const turn = (id: string) => qs.findIndex((q) => q.scarIds.includes(id)), related = new Set(steps.flatMap((e) => [e.later, e.earlier]));
      expect(new Set(l.boxes.filter((b) => b.id).map((b) => `${b.y} ${b.h}`)).size).toBe(1);
      expect(l.boxes.filter((b) => b.id).map((b) => b.id)).toEqual(fs.filter((f) => f.scarIds.length).map((f) => f.id));
      for (const f of fs) {
        const box = l.boxes.find((b) => b.id === f.id);
        if (!box) continue;
        for (const id of f.scarIds) expect(inside(l, id, box)).toBe(true);
        // row by row, from the left: the sequences follow one another
        const rows = new Map<number, string[]>();
        for (const id of f.scarIds.filter((x) => related.has(x)).sort((a, b) => at(l, a).x - at(l, b).x)) rows.set(at(l, id).y, [...(rows.get(at(l, id).y) ?? []), id]);
        for (const row of rows.values()) {
          const turns = row.map(turn).filter((t, i, all) => t !== all[i - 1]);
          expect(new Set(turns).size).toBe(turns.length);
        }
      }
      // the legend's items: beside or below one another, within the picture
      for (const [i, x] of l.legend.entries()) expect(x.x >= 14 && x.x < l.width && x.y < l.height && l.legend.slice(i + 1).every((o) => o.y > x.y || o.x > x.x)).toBe(true);
    }
    expect(framed).toBeGreaterThan(150);
  });

  it('as SVG: the faces\' names to click, dashed outlines where there is no relation, the legend in the sequences\' colours', () => {
    const l = lay(ids, edges, sequences, faces);
    const style = { labels: new Map(ids.map((id) => [id, id])), fills: new Map([['S1', '#3f7fd1']]), selected: 'f', swatches: new Map([['Q1', '#3f7fd1'], ['Q2', '#c2562e'], ['Q3', '#2f8f6b']]) };
    const svg = harrisSvg(l, style);
    expect([...svg.matchAll(/class="hm-face" data-region="([^"]*)"[^>]*>([^<]*)</g)].map((m) => [m[1], m[2]])).toEqual([['f', 'Flaking surface'], ['p', 'Platform']]);
    expect(svg.match(/class="hm-box is-selected"/g)).toHaveLength(1);
    expect(svg.match(/class="hm-divider"/g)).toHaveLength(2);
    expect([...svg.matchAll(/class="hm-node[^>]*data-id="([^"]*)"><rect [^>]*stroke-dasharray/g)].map((m) => m[1]).sort()).toEqual(['S10', 'S4', 'S8']);
    expect([...svg.matchAll(/class="hm-legend"><rect [^>]*fill="([^"]*)"\/><text [^>]*>([^<]*)</g)].map((m) => [m[2], m[1]])).toEqual([['Q1', '#3f7fd1'], ['Q2', '#c2562e'], ['Q3', '#2f8f6b']]);
    expect(svg).not.toContain('var(--');
    // (by sequences the frames have no face to choose)
    const plainly = harrisSvg(lay(ids, edges, sequences), { ...style, selected: null });
    expect([plainly.includes('data-region'), plainly.includes('hm-legend')]).toEqual([false, false]);
  });
});

describe('sequence order from the relations', () => {
  const ordered = (id: string, scarIds: string[]) => ({ id, label: id, scarIds, ordered: true });
  const members = (scarIds: string[], edges: RelationEdge[], ids: string[]) => orderSequences(scarIds, edges, [ordered('q', ids)])[0].scarIds;

  it('follows a chain of relations within a sequence (earliest first)', () => {
    // c cuts b cuts a: a, b, c
    expect(members(['a', 'b', 'c'], [cut('c', 'b'), cut('b', 'a')], ['c', 'a', 'b'])).toEqual(['a', 'b', 'c']);
    // the transitive closure counts: c cuts b, b cuts a, nothing direct between a and c
    expect(members(['a', 'b', 'c'], [cut('c', 'b'), cut('b', 'a')], ['c', 'b', 'a'])).toEqual(['a', 'b', 'c']);
  });

  it('counts relations through scars outside the sequence', () => {
    // b cuts x, x cuts a; x is in no sequence: a comes before b
    expect(members(['a', 'b', 'x'], [cut('b', 'x'), cut('x', 'a')], ['b', 'a'])).toEqual(['a', 'b']);
    const s = stratigraphy(['a', 'b', 'x'], [cut('b', 'x'), cut('x', 'a')]);
    expect(s.later('b', 'a')).toBe(true);
    expect(s.before('a', 'b')).toBe(true);
    expect(s.chain('b', 'a')).toEqual([cut('b', 'x'), cut('x', 'a')]);
    expect(s.chain('a', 'b')).toBeNull();
  });

  it('keeps the order where the relations decide nothing', () => {
    expect(members(['a', 'b', 'c', 'd'], [], ['d', 'b', 'c', 'a'])).toEqual(['d', 'b', 'c', 'a']);
    // only "c cuts a" is decided: c waits until a is placed; d, b and a keep their order
    expect(members(['a', 'b', 'c', 'd'], [cut('c', 'a')], ['d', 'c', 'b', 'a'])).toEqual(['d', 'b', 'a', 'c']);
    // already in order: nothing moves; an unordered sequence is left alone
    const q = ordered('q', ['a', 'b']);
    expect(orderSequences(['a', 'b'], [cut('b', 'a')], [q])[0]).toBe(q);
    const loose = { ...q, scarIds: ['b', 'a'], ordered: false };
    expect(orderSequences(['a', 'b'], [cut('b', 'a')], [loose])[0]).toBe(loose);
  });

  it('leaves a cycle in its order, and still orders the rest around it', () => {
    // a ↔ b cut each other: no order between them
    expect(members(['a', 'b'], [cut('a', 'b'), cut('b', 'a')], ['a', 'b'])).toEqual(['a', 'b']);
    expect(members(['a', 'b'], [cut('a', 'b'), cut('b', 'a')], ['b', 'a'])).toEqual(['b', 'a']);
    // a ↔ b, and both later than c (through a): c first, a and b as they were
    expect(members(['a', 'b', 'c'], [cut('a', 'b'), cut('b', 'a'), cut('a', 'c')], ['b', 'a', 'c'])).toEqual(['c', 'b', 'a']);
  });

  it('orders the sequences: P before Q when a member of Q is later than one of P and none of P later than one of Q', () => {
    const P = ordered('P', ['a']), Q = ordered('Q', ['b']), R = ordered('R', ['c']);
    // b cuts a: P before Q; c is unrelated and keeps its place
    expect(orderSequences(['a', 'b', 'c'], [cut('b', 'a')], [Q, R, P]).map((q) => q.id)).toEqual(['R', 'P', 'Q']);
    // through a scar in no sequence
    expect(orderSequences(['a', 'b', 'x'], [cut('b', 'x'), cut('x', 'a')], [Q, P]).map((q) => q.id)).toEqual(['P', 'Q']);
    // each later than the other somewhere: no order between them
    const P2 = ordered('P', ['a', 'd']);
    expect(orderSequences(['a', 'b', 'd'], [cut('b', 'a'), cut('d', 'b')], [Q, P2]).map((q) => q.id)).toEqual(['Q', 'P']);
    // members and sequences together
    const both = orderSequences(['a', 'b', 'c'], [cut('c', 'b'), cut('b', 'a')], [ordered('Q', ['c', 'b']), ordered('P', ['a'])]);
    expect(both.map((q) => [q.id, q.scarIds])).toEqual([
      ['P', ['a']],
      ['Q', ['b', 'c']],
    ]);
  });

  it('a sequence-level cycle keeps its order', () => {
    // P = {p1, p2}, Q = {q1, q2}, R = {r1, r2}: q1 > p1, r1 > q2, p2 > r2 and no scar cycle
    const P = ordered('P', ['p1', 'p2']), Q = ordered('Q', ['q1', 'q2']), R = ordered('R', ['r1', 'r2']);
    const edges = [cut('q1', 'p1'), cut('r1', 'q2'), cut('p2', 'r2')];
    expect(orderSequences(['p1', 'p2', 'q1', 'q2', 'r1', 'r2'], edges, [R, Q, P]).map((q) => q.id)).toEqual(['R', 'Q', 'P']);
  });

  it('stableOrder takes the first item that nothing left must precede', () => {
    const before = (x: number, y: number) => x === 3 && y === 1;
    expect(stableOrder([1, 2, 3, 4], before)).toEqual([2, 3, 1, 4]);
    expect(stableOrder([], before)).toEqual([]);
  });

  it('reorders in the same undo step as the change of relation or membership', () => {
    const s = new ProjectStore();
    const [a, b, c] = Array.from({ length: 3 }, (_, i) => addScarVector(s, { start: [i, 0, 0], end: [i, 1, 0], startNormal: [0, 0, 1], endNormal: [0, 0, 1] }).id);
    const q = addSequence(s, [a]);
    setScarSequence(s, b, q.id);
    setScarSequence(s, c, q.id);
    updateSequence(s, q.id, { ordered: true });
    expect(s.state.sequences[0].scarIds).toEqual([a, b, c]);
    // a cuts c: a goes after c
    setRelation(s, a, c, 'a_cuts_b');
    expect(s.state.sequences[0].scarIds).toEqual([b, c, a]);
    s.history.undo();
    expect([s.state.relations.length, s.state.sequences[0].scarIds]).toEqual([0, [a, b, c]]);
    s.history.redo();
    // reversing: c cuts a
    setRelation(s, c, a, 'a_cuts_b');
    expect(s.state.sequences[0].scarIds).toEqual([b, a, c]);
    // "cannot tell" decides nothing: the order stays
    setRelation(s, c, a, 'indeterminate');
    expect(s.state.sequences[0].scarIds).toEqual([b, a, c]);
    // a second sequence whose scar cuts b moves after the first … and b cuts it puts it first
    const r = addSequence(s);
    const d = addScarVector(s, { start: [9, 0, 0], end: [9, 1, 0], startNormal: [0, 0, 1], endNormal: [0, 0, 1] }).id;
    setRelation(s, b, d, 'a_cuts_b');
    setScarSequence(s, d, r.id);
    expect(s.state.sequences.map((x) => x.id)).toEqual([r.id, q.id]);
    s.history.undo();
    expect(s.state.sequences.map((x) => x.id)).toEqual([q.id, r.id]);
    // deleting the relation keeps the order (nothing is decided the other way)
    s.history.redo();
    deleteRelation(s, s.state.relations.find((x) => x.a === b)!.id);
    expect(s.state.sequences.map((x) => x.id)).toEqual([r.id, q.id]);
  });
});

describe('relations and sequences in a project', () => {
  const scars = (s: ProjectStore, n: number) =>
    Array.from({ length: n }, (_, i) => addScarVector(s, { start: [i, 0, 0], end: [i, 1, 0], startNormal: [0, 0, 1], endNormal: [0, 0, 1] }).id);

  it('keep one relation per pair, keep "cannot tell", and undo', () => {
    const s = new ProjectStore();
    const [a, b, c] = scars(s, 3);
    setRelation(s, a, b, 'a_cuts_b');
    setRelation(s, b, c, 'indeterminate');
    expect(s.state.relations.map((r) => [r.a, r.b, r.kind])).toEqual([
      [a, b, 'a_cuts_b'],
      [b, c, 'indeterminate'],
    ]);
    // the other way round replaces the pair's relation (same id)
    const id = s.state.relations[0].id;
    setRelation(s, b, a, 'a_cuts_b');
    expect(s.state.relations).toHaveLength(2);
    expect(s.state.relations[0]).toMatchObject({ id, a: b, b: a, kind: 'a_cuts_b' });
    expect(setRelation(s, a, a, 'a_cuts_b')).toBeNull();
    s.history.undo();
    expect(s.state.relations[0]).toMatchObject({ a, b });
    deleteRelation(s, id);
    expect(s.state.relations).toHaveLength(1);
    s.history.undo();
    expect(s.state.relations).toHaveLength(2);
  });

  it('build sequences, order them, and drop a deleted scar in one undo step', () => {
    const s = new ProjectStore();
    const [a, b, c] = scars(s, 3);
    const q1 = addSequence(s);
    const q2 = addSequence(s);
    expect([q1.label, q2.label, s.state.nextSequenceNumber]).toEqual(['Q1', 'Q2', 3]);
    // new sequences are ordered: their members follow the relations
    expect([q1.ordered, q2.ordered]).toEqual([true, true]);
    setScarSequence(s, a, q1.id);
    setScarSequence(s, b, q1.id);
    setScarSequence(s, c, q2.id);
    setScarSequence(s, c, q1.id);
    expect(s.state.sequences.map((q) => q.scarIds)).toEqual([[a, b, c], []]);
    moveInSequence(s, c, -1);
    expect(s.state.sequences[0].scarIds).toEqual([a, c, b]);
    moveSequence(s, q2.id, -1);
    expect(s.state.sequences.map((q) => q.label)).toEqual(['Q2', 'Q1']);
    updateSequence(s, q1.id, { ordered: true });
    updateSequence(s, q1.id, { label: 'A' });
    setRelation(s, a, c, 'a_cuts_b');
    const before = structuredClone(s.state);
    deleteScar(s, c);
    expect(s.state.relations).toEqual([]);
    expect(s.state.sequences[1].scarIds).toEqual([a, b]);
    s.history.undo();
    expect(s.state.relations).toEqual(before.relations);
    expect(s.state.sequences).toEqual(before.sequences);
    expect(s.state.scars).toHaveLength(3);
    // undoing the first sequence also gives its number back
    while (s.history.canUndo) s.history.undo();
    expect([s.state.sequences.length, s.state.nextSequenceNumber]).toEqual([0, 1]);
  });

  it('save and read back; unknown scars and duplicates are dropped', () => {
    const s = new ProjectStore(emptyProject());
    updateSpecimen(s, { id: 'LB-2' });
    const [a, b, c] = scars(s, 3);
    setRelation(s, b, a, 'a_cuts_b');
    setRelation(s, c, a, 'indeterminate');
    const q = addSequence(s);
    setScarSequence(s, a, q.id);
    setScarSequence(s, b, q.id);
    updateSequence(s, q.id, { ordered: true });
    addSequence(s);
    const file = JSON.parse(JSON.stringify(serializeProject(s.state, '0.2.0')));
    const back = parseProjectFile(file);
    expect(back.relations).toEqual(s.state.relations);
    expect(back.sequences).toEqual(s.state.sequences);
    expect(back.nextSequenceNumber).toBe(3);
    expect(file.derived.relations).toMatchObject({ count: 1, unassigned: [c], direct: [{ later: b, earlier: a }] });

    // a file keeps its own value: unordered as written, or (an earlier file without the key) unordered
    file.annotations.sequences[1].ordered = false;
    expect(parseProjectFile(file).sequences[1].ordered).toBe(false);
    delete file.annotations.sequences[1].ordered;
    expect(parseProjectFile(file).sequences[1].ordered).toBe(false);
    file.annotations.relations.push({ a, b, kind: 'indeterminate' }, { a, b: 'gone', kind: 'a_cuts_b' });
    file.annotations.sequences[1].scarIds = [a, c, 'gone'];
    const again = parseProjectFile(file);
    expect(again.relations).toHaveLength(2);
    expect(again.sequences[1].scarIds).toEqual([c]);
    file.annotations.relations[0].kind = 'before';
    expect(() => parseProjectFile(file)).toThrow(/Relation 1: unknown kind/);

    expect(relationsCsv(s.state, { excelBom: false })).toBe('specimen_id,scar_a,scar_b,relation\nLB-2,S2,S1,a_cuts_b\nLB-2,S3,S1,indeterminate\n');
    expect(seriesCsv(s.state, { excelBom: false })).toBe('specimen_id,series_id,series_order,scar_id,order_in_series\nLB-2,Q1,1,S1,1\nLB-2,Q1,1,S2,2\n');
    updateSequence(s, q.id, { ordered: false });
    expect(seriesCsv(s.state, { excelBom: false }).split('\n')[1]).toBe('LB-2,Q1,1,S1,');
  });

  it('list the problems with their scars, and redraw the matrix as relations change', () => {
    const s = new ProjectStore();
    const [a, b, c] = scars(s, 3);
    setRelation(s, a, b, 'a_cuts_b');
    setRelation(s, b, c, 'a_cuts_b');
    const layout = () => {
      const { scarIds, edges, sequences } = relationInputs(s.state);
      return harrisLayout(scarIds, edges, sequences, checkRelations(scarIds, edges, sequences));
    };
    const rows = () => Object.fromEntries(layout().nodes.map((n) => [s.scar(n.id)!.label, n.y]));
    expect(new Set(Object.values(rows())).size).toBe(3);
    setRelation(s, c, a, 'a_cuts_b');
    const r = relationResults(s.state);
    expect(relationProblems(r)).toEqual([{ kind: 'cycle', scars: expect.arrayContaining([a, b, c]) }]);
    expect(layout().edges.every((e) => e.cycle)).toBe(true);
    s.history.undo();
    expect(relationResults(s.state).count).toBe(0);
    expect(rows().S1).toBeLessThan(rows().S2);
    // the SVG: one node per scar, one line per direct relation
    const svg = harrisSvg(layout(), { labels: new Map(s.state.scars.map((x) => [x.id, x.label])), fills: new Map(), selected: a });
    expect(svg.match(/class="hm-node( is-selected)?"/g)).toHaveLength(3);
    expect(svg.match(/<line /g)).toHaveLength(2);
    expect(svg).toContain(`data-id="${a}"`);
    // exported in print colours (hex only); on the page in the shell's, which follow the theme
    expect(svg).not.toContain('var(--');
    expect(svg.match(/class="hm-node is-selected"/g)).toHaveLength(1);
    const screen = harrisSvg(layout(), { labels: new Map(), fills: new Map([[b, '#3f7fd1']]), selected: a }, HARRIS_SCREEN);
    expect(screen).toContain(`fill="${HARRIS_SCREEN.selectedFill}"`);
    expect(screen).toContain(`stroke="${HARRIS_SCREEN.line}"`);
    expect(screen).toContain('fill="#3f7fd1"');
    expect(screen.match(/fill="var\(--surface\)"/g)).toHaveLength(1);
    expect(HARRIS_PRINT.background).toBeNull();
    const q = addSequence(s);
    setScarSequence(s, b, q.id);
    const p = relationProblems(relationResults(s.state));
    expect(p).toEqual([{ kind: 'unassigned', scars: [a, c] }]);
  });

  it('colour a sequence from light (earliest) to dark (latest)', () => {
    const lum = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0);
    const cols = [0, 1, 2].map((k) => sequenceColor(0, k, 3, true));
    expect(lum(cols[0])).toBeGreaterThan(lum(cols[1]));
    expect(lum(cols[1])).toBeGreaterThan(lum(cols[2]));
    expect(sequenceColor(1, 0, 3, false)).toBe(sequenceColor(1, 2, 3, false));
    expect(sequenceColor(0, 0, 1, false)).not.toBe(sequenceColor(1, 0, 1, false));
  });
});
