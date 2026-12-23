import { describe, expect, it } from 'vitest';
import { FILL_STRIP_SIZE_PCT, piecesLeftOut } from '../src/compute/fillRegions';
import type { Partition } from '../src/compute/regions';
import { addRegion, deleteScar } from '../src/core/actions';
import { parseProjectFile, serializeProject } from '../src/core/schema';
import type { ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { arrowOf, curveOf, drawBoth, drawLoops, drawRidges, filling, lengthsOf, projectOf } from './drawing';
import { discoid, type Discoid, type Mesh } from './meshes';

/** A sheet of squares of side 1 in the plane z = 0, each two triangles: `w` by `h` of them. Mean edge length about 1.14. */
function sheet(w: number, h: number): Mesh {
  const positions = new Float32Array(3 * (w + 1) * (h + 1));
  const v = (x: number, y: number) => y * (w + 1) + x;
  for (let y = 0; y <= h; y++) for (let x = 0; x <= w; x++) positions.set([x, y, 0], 3 * v(x, y));
  const index: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) index.push(v(x, y), v(x + 1, y), v(x + 1, y + 1), v(x, y), v(x + 1, y + 1), v(x, y + 1));
  return { positions, index: Uint32Array.from(index) };
}
/** A line across the sheet at `x`, and one round a rectangle. */
const across = (x: number, h: number): Vec3[] => Array.from({ length: h + 1 }, (_, y): Vec3 => [x, y, 0]);
const round = (x0: number, y0: number, x1: number, y1: number): Vec3[] => [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]];

/** Every arrow of a discoid, by the scar it is of. */
const arrows = (s: ProjectStore, c: Discoid): string[] => c.scars.map((k) => arrowOf(s, k.start, k.end));

describe('filling a discoid core', () => {
  const c = discoid(35, 25, 1.5, 1);
  for (const [name, draw] of [
    ['every scar outlined by itself', drawLoops],
    ['the ridges only, each shared by the scars on its two sides', drawRidges],
    ['half of each', drawBoth],
  ] as const)
    it(`${name}: 18 scars, each with its own arrow, of the same area`, () => {
      const s = projectOf(c, 'core');
      const ids = arrows(s, c);
      draw(s, c);
      const f = filling(s, c);
      expect(f.plan.map((p) => p.verdict)).toEqual(Array(18).fill('fill'));
      f.fill();
      // in the arrows' order
      expect(s.state.regions.map((r) => r.scarId)).toEqual(ids);
      // each arrow's region is that of the scar it lies on
      const { layers, plan } = filling(s, c);
      expect(plan).toEqual([]);
      const seedPiece = (p: Vec3) => layers.lower.region[nearestTriangle(c, p)];
      c.scars.forEach((k, i) => {
        const at = s.state.regions.findIndex((r) => r.scarId === ids[i]);
        expect(layers.lowerComponent[at]).toBe(seedPiece(k.seed));
      });
      for (const side of ['up', 'down']) {
        const areas = c.scars.flatMap((k, i) => (k.side === side ? [layers.lower.areas[layers.lowerComponent[s.state.regions.findIndex((r) => r.scarId === ids[i])]]] : []));
        expect(areas).toHaveLength(9);
        expect(Math.max(...areas) / Math.min(...areas)).toBeLessThan(1.002);
      }
    });

  it('changes only the pieces without a region, in one step that undoes whole', () => {
    const s = projectOf(c, 'core');
    const ids = arrows(s, c);
    drawRidges(s, c);
    const mine = addRegion(s, c.scars[3].seed, 'scar', ids[3]), cortex = addRegion(s, c.scars[5].seed, 'cortex', null);
    const before = structuredClone(s.state);
    const f = filling(s, c);
    expect(f.plan).toHaveLength(16);
    f.fill();
    expect(s.state.regions).toHaveLength(18);
    expect(s.state.regions.slice(0, 2)).toEqual([mine, cortex]);
    expect(s.state.regions.slice(2).map((r) => r.scarId)).toEqual(ids.filter((_, i) => i !== 3 && i !== 5));
    expect(s.state.regions.map((r) => r.label)).toEqual(Array.from({ length: 18 }, (_, i) => `R${i + 1}`));
    expect(s.history.undo()).not.toBeNull();
    // (the time of the last change apart)
    expect({ ...s.state, modifiedAt: '' }).toEqual({ ...before, modifiedAt: '' });
    s.history.redo();
    expect(s.state.regions).toHaveLength(18);
    // the next region goes on from there
    expect(addRegion(s, c.scars[5].seed, 'joint', null).label).toBe('R19');
    // and the regions are as any others in the project file
    expect(parseProjectFile(JSON.parse(JSON.stringify(serializeProject(s.state, 'test')))).regions).toEqual(s.state.regions);
  });

  it('puts the regions where they stay in their piece when a curve is moved a little', () => {
    const s = projectOf(c, 'core');
    arrows(s, c);
    drawLoops(s, c);
    const f = filling(s, c);
    for (const [piece, seed] of f.seeds) {
      const own = c.scars.find((k) => f.layers.lower.region[nearestTriangle(c, k.seed)] === piece)!;
      // the nearest point of its outline is about as far as the middle of a triangle is from its sides (its inscribed circle: 8.7 mm)
      expect(Math.min(...own.outline.map((q) => Math.hypot(q[0] - seed[0], q[1] - seed[1], q[2] - seed[2])))).toBeGreaterThan(7);
    }
  });
});

/** The triangle whose middle is nearest a point. */
function nearestTriangle(m: Mesh, p: Vec3): number {
  let best = -1, least = Infinity;
  for (let t = 0; t < m.index.length / 3; t++) {
    let d = 0;
    for (let k = 0; k < 3; k++) d += ((m.positions[3 * m.index[3 * t] + k] + m.positions[3 * m.index[3 * t + 1] + k] + m.positions[3 * m.index[3 * t + 2] + k]) / 3 - p[k]) ** 2;
    if (d < least) {
      least = d;
      best = t;
    }
  }
  return best;
}

describe('what a piece without a region is filled with', () => {
  /** The verdict on the piece at a point. */
  const at = (f: ReturnType<typeof filling>, m: Mesh, p: Vec3) => f.plan.find((x) => x.piece === f.layers.lower.region[nearestTriangle(m, p)]);
  const m = sheet(60, 20);

  it('nothing while no curve parts the surface', () => {
    const s = projectOf(m, 'core');
    arrowOf(s, [10, 5, 0], [10, 15, 0]);
    expect(filling(s, m).plan).toEqual([]);
    // a line that stops in the middle parts nothing
    curveOf(s, across(20, 12).slice(0, 8), 'scar_boundary', false);
    expect(filling(s, m).plan).toEqual([]);
  });

  it('a strip two edges wide is left alone, one that is wider is not, nor one an arrow starts in', () => {
    const s = projectOf(m, 'core');
    for (const x of [20, 22, 40, 43]) curveOf(s, across(x, 20), 'scar_boundary', false);
    const f = filling(s, m);
    // twice the area over the border: 2 × 40 / 44 = 1.8 and 2 × 60 / 46 = 2.6, to 2 × 1.14
    expect(at(f, m, [21, 10, 0])).toMatchObject({ verdict: 'strip', type: null, reason: null, scarId: null, area: 40 });
    expect(at(f, m, [41.5, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow', area: 60 });
    // a narrow scar, as its arrow says; and what holds for any other piece holds for it
    const a = arrowOf(s, [21, 5, 0], [21, 15, 0]);
    expect(at(filling(s, m), m, [21, 10, 0])).toMatchObject({ verdict: 'fill', type: 'scar', scarId: a, area: 40 });
    const b = arrowOf(s, [21, 6, 0], [21, 16, 0]);
    expect(at(filling(s, m), m, [21, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'many_arrows', arrows: [a, b] });
  });

  it('a narrow scar has all of its arrow, however short; one that only starts in the gap between two outlines is of the scar it runs in', () => {
    const s = projectOf(m, 'core');
    for (const x of [20, 22, 40]) curveOf(s, across(x, 20), 'scar_boundary', false);
    // 1.5 long, all in the strip: less than 3 % of a size of 60, and than two edges
    const inside = arrowOf(s, [20.5, 5, 0], [21.5, 6, 0]);
    // from the same strip, a twelfth of the arrow in it
    const beyond = arrowOf(s, [21, 10, 0], [33, 10, 0]);
    for (const size of [60, null]) {
      const f = filling(s, m, size);
      expect(at(f, m, [30, 10, 0])).toMatchObject({ verdict: 'fill', scarId: beyond, arrows: [beyond], area: 360 });
      // (an arrow that short says nothing of 40 of surface)
      expect(at(f, m, [21, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'too_large', arrows: [inside], area: 40 });
    }
    // without it the gap is a strip again
    deleteScar(s, inside);
    expect(at(filling(s, m), m, [21, 10, 0])).toMatchObject({ verdict: 'strip', arrows: [] });
  });

  it('a scar cut through its middle by a later one keeps its arrow, though more of it lies in the later one', () => {
    const s = projectOf(m, 'core');
    curveOf(s, round(20, 1, 40, 19), 'scar_boundary');
    curveOf(s, round(22, 5, 38, 17), 'scar_boundary');
    // 3 long before the later scar, 12 in it, 1 after
    const cut = arrowOf(s, [30, 2, 0], [30, 18, 0]), later = arrowOf(s, [23, 11, 0], [37, 11, 0]);
    for (const size of [60, null]) {
      const f = filling(s, m, size);
      expect(at(f, m, [21, 10, 0])).toMatchObject({ verdict: 'fill', scarId: cut, arrows: [cut], area: 360 - 192 });
      expect(at(f, m, [30, 10, 0])).toMatchObject({ verdict: 'fill', scarId: later, arrows: [later], area: 192 });
    }
  });

  it('a strip may be as wide as 4 % of the specimen’s size where that is more', () => {
    expect(FILL_STRIP_SIZE_PCT).toBe(4);
    const s = projectOf(m, 'core');
    for (const x of [20, 23, 40, 44]) curveOf(s, across(x, 20), 'scar_boundary', false);
    // (the sheet is open, so there is no size but the one given)
    expect(lengthsOf(m).size).toBeNull();
    // 2.6 and 3.3 wide: 4 % of 75 is 3, of 50 less than two edges
    const wide = [21.5, 10, 0] as Vec3, wider = [42, 10, 0] as Vec3;
    expect([at(filling(s, m, 75), m, wide), at(filling(s, m, 75), m, wider)]).toMatchObject([{ verdict: 'strip', area: 60 }, { verdict: 'pending', area: 80 }]);
    for (const size of [50, null]) expect([at(filling(s, m, size), m, wide), at(filling(s, m, size), m, wider)]).toMatchObject([{ verdict: 'pending' }, { verdict: 'pending' }]);
  });

  it('within a closed cortex or joint curve: that type, the innermost one', () => {
    const s = projectOf(m, 'core');
    curveOf(s, round(5, 2, 35, 18), 'cortex');
    curveOf(s, across(15, 20), 'scar_boundary', false);
    curveOf(s, round(20, 6, 30, 14), 'joint');
    // an open curve of the type outlines nothing
    curveOf(s, across(50, 20), 'cortex', false);
    const f = filling(s, m);
    expect(at(f, m, [10, 10, 0])).toMatchObject({ verdict: 'fill', type: 'cortex', scarId: null, area: 160 });
    expect(at(f, m, [18, 10, 0])).toMatchObject({ verdict: 'fill', type: 'cortex', scarId: null, area: 20 * 16 - 80 });
    expect(at(f, m, [25, 10, 0])).toMatchObject({ verdict: 'fill', type: 'joint', scarId: null, area: 80 });
    expect(at(f, m, [2, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow' });
    expect(at(f, m, [55, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow' });
    f.fill();
    expect(s.state.regions.map((r) => r.type).sort()).toEqual(['cortex', 'cortex', 'joint']);
    expect(s.state.scars).toEqual([]);
  });

  describe('within a closed cortex or joint curve, the arrows first', () => {
    /** A closed curve of the type, 30 by 16 (less than half the sheet: its inside), and a scar of 10 by 10 outlined in its middle. */
    const within = (type: 'cortex' | 'joint') => {
      const s = projectOf(m, 'core');
      curveOf(s, round(15, 2, 45, 18), type);
      curveOf(s, round(25, 5, 35, 15), 'scar_boundary');
      return s;
    };
    const middle: Vec3 = [30, 10, 0], beside: Vec3 = [20, 10, 0];
    const verdicts = (s: ProjectStore) => {
      const f = filling(s, m);
      return [at(f, m, middle), at(f, m, beside)];
    };

    for (const type of ['cortex', 'joint'] as const) {
      it(`${type}: the piece with an arrow of its own is that scar, the rest is ${type}`, () => {
        const s = within(type), a = arrowOf(s, [30, 6, 0], [30, 14, 0]);
        expect(verdicts(s)).toMatchObject([{ verdict: 'fill', type: 'scar', scarId: a, area: 100 }, { verdict: 'fill', type, scarId: null, area: 480 - 100 }]);
      });

      it(`${type}: one arrow the piece is much too large for: ${type}`, () => {
        // 4 × 4.9² = 96 of surface at most, and 4 × 5² = 100
        const s = within(type);
        arrowOf(s, [30, 6, 0], [30, 10.9, 0]);
        expect(verdicts(s)[0]).toMatchObject({ verdict: 'fill', type, scarId: null, reason: null });
        const t = within(type), a = arrowOf(t, [30, 6, 0], [30, 11, 0]);
        expect(verdicts(t)[0]).toMatchObject({ verdict: 'fill', type: 'scar', scarId: a });
      });
    }

    it('without an arrow: the type of the curve', () => {
      expect(verdicts(within('cortex'))).toMatchObject([{ verdict: 'fill', type: 'cortex', scarId: null }, { verdict: 'fill', type: 'cortex', scarId: null }]);
    });

    it('two arrows in one: the user says', () => {
      const s = within('cortex'), a = arrowOf(s, [28, 6, 0], [28, 14, 0]), b = arrowOf(s, [32, 6, 0], [32, 14, 0]);
      expect(verdicts(s)).toMatchObject([{ verdict: 'pending', type: null, reason: 'many_arrows', arrows: [a, b] }, { verdict: 'fill', type: 'cortex' }]);
    });

    it('an arrow whose scar has a region already: the user says', () => {
      const s = within('cortex'), a = arrowOf(s, [30, 6, 0], [30, 14, 0]);
      addRegion(s, [55, 10, 0], 'scar', a);
      expect(verdicts(s)).toMatchObject([{ verdict: 'pending', type: null, reason: 'arrow_linked', arrows: [a] }, { verdict: 'fill', type: 'cortex' }]);
    });

    it('a strip with no arrow is left alone there too', () => {
      const s = projectOf(m, 'core');
      curveOf(s, round(15, 2, 45, 18), 'cortex');
      for (const x of [30, 32]) curveOf(s, across(x, 20), 'scar_boundary', false);
      expect(at(filling(s, m), m, [31, 10, 0])).toMatchObject({ verdict: 'strip', type: null });
    });
  });

  it('one arrow: a scar with it; two or more, none, or too much surface for it: the user says', () => {
    const s = projectOf(m, 'core');
    for (const x of [10, 20, 30, 40]) curveOf(s, across(x, 20), 'scar_boundary', false);
    const a = arrowOf(s, [5, 2, 0], [5, 17, 0]);
    const b = arrowOf(s, [13, 2, 0], [13, 17, 0]), b2 = arrowOf(s, [17, 2, 0], [17, 17, 0]);
    // 200 of surface, and an arrow 7 long: 4 × 49 = 196; and one 7.1 long: 201.6
    const short = arrowOf(s, [35, 2, 0], [35, 9, 0]);
    const f = filling(s, m);
    expect(at(f, m, [5, 10, 0])).toEqual({ piece: expect.any(Number), area: 200, verdict: 'fill', type: 'scar', scarId: a, reason: null, arrows: [a] });
    expect(at(f, m, [15, 10, 0])).toMatchObject({ verdict: 'pending', type: null, scarId: null, reason: 'many_arrows', arrows: [b, b2] });
    expect(at(f, m, [25, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow', arrows: [] });
    expect(at(f, m, [35, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'too_large', arrows: [short] });
    // the scar first, then the others by their size: the rest of the sheet before those between two lines
    expect(f.plan.map((p) => p.area)).toEqual([200, 400, 200, 200, 200]);
    const t = projectOf(m, 'core');
    for (const x of [30, 40]) curveOf(t, across(x, 20), 'scar_boundary', false);
    const longer = arrowOf(t, [35, 2, 0], [35, 9.1, 0]);
    expect(at(filling(t, m), m, [35, 10, 0])).toMatchObject({ verdict: 'fill', scarId: longer });
  });

  it('an arrow whose scar has a region already is not taken again: that is the reason given', () => {
    const s = projectOf(m, 'core');
    for (const x of [10, 20]) curveOf(s, across(x, 20), 'scar_boundary', false);
    const a = arrowOf(s, [5, 2, 0], [5, 17, 0]);
    addRegion(s, [15, 10, 0], 'scar', a);
    const f = filling(s, m);
    expect(at(f, m, [15, 10, 0])).toBeUndefined();
    expect(at(f, m, [5, 10, 0])).toMatchObject({ verdict: 'pending', type: null, scarId: null, reason: 'arrow_linked', arrows: [a] });
  });

  it('a generic specimen has no scars: strips, cortex and joint surfaces, and the rest', () => {
    const s = projectOf(m, 'generic');
    curveOf(s, round(5, 2, 35, 18), 'cortex');
    curveOf(s, across(50, 20), 'ridge', false);
    arrowOf(s, [55, 2, 0], [55, 17, 0]);
    const f = filling(s, m);
    expect(at(f, m, [20, 10, 0])).toMatchObject({ verdict: 'fill', type: 'cortex' });
    expect(at(f, m, [55, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow', arrows: [] });
  });

  it('a flake with neither an arrow nor a closed cortex or joint curve has none to be filled; a core and a generic specimen do', () => {
    const drawn = (type: 'core' | 'flake' | 'generic') => {
      const s = projectOf(m, type);
      for (const x of [20, 40]) curveOf(s, across(x, 20), 'scar_boundary', false);
      // (an open one outlines nothing; a scar that has no arrow says nothing of any piece)
      curveOf(s, across(50, 20), 'cortex', false);
      if (type !== 'generic') addRegion(s, [55, 10, 0], 'scar', null);
      return s;
    };
    const s = drawn('flake');
    expect(filling(s, m).plan).toEqual([]);
    const a = arrowOf(s, [30, 2, 0], [30, 17, 0]);
    const f = filling(s, m);
    expect(at(f, m, [30, 10, 0])).toMatchObject({ verdict: 'fill', type: 'scar', scarId: a });
    expect(at(f, m, [10, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow' });
    deleteScar(s, a);
    expect(filling(s, m).plan).toEqual([]);
    curveOf(s, round(2, 2, 10, 18), 'joint');
    expect(at(filling(s, m), m, [5, 10, 0])).toMatchObject({ verdict: 'fill', type: 'joint' });
    for (const type of ['core', 'generic'] as const) expect(at(filling(drawn(type), m), m, [30, 10, 0])).toMatchObject({ verdict: 'pending', reason: 'no_arrow' });
  });

  it('a piece that is a part of the specimen whole is that part, and a flake is filled on its dorsal side only', () => {
    const part = (region: number[], areas: number[]) => ({ region: Uint32Array.from(region), count: areas.length, areas: Float64Array.from(areas) }) as unknown as Partition;
    // lower pieces 0 and 1 in upper piece 0, 2 in 1, 3 in 2
    const lower = part([0, 1, 2, 3], [5, 6, 7, 8]), upper = part([0, 0, 1, 2], [11, 7, 8]);
    const layers = { lower, upper, over: [0, 0, 1, 2] };
    const out = (types: string[], lowerComponent: number[], upperComponent: number[], specimen: 'core' | 'flake') => [...piecesLeftOut(types.map((type) => ({ type })), { ...layers, lowerComponent, upperComponent }, specimen)].sort();
    // a core: the piece with a scar region, and the platform that is one piece
    expect(out(['scar', 'platform'], [0, -1], [-1, 1], 'core')).toEqual([0, 2]);
    // one that is divided further is to be filled
    expect(out(['platform'], [-1], [0], 'core')).toEqual([]);
    expect(out(['ventral', 'dorsal'], [-1, -1], [0, 1], 'flake')).toEqual([0, 1, 2]);
    expect(out(['dorsal', 'platform', 'ventral'], [-1, -1, -1], [0, 1, 2], 'flake')).toEqual([2, 3]);
  });
});
