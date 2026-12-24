import { describe, expect, it } from 'vitest';
import { nestLoops, signedArea, simplifyLoop, traceOutlines } from '../src/compute/contour';
import { crc32, pngDpi, pngWithDpi } from '../src/io/png';
import { DEFAULT_FIGURE, FIGURE_VIEWS, figureLayout, LEGEND_MM, legendItems, lightColor, placeLegend, SECTION_LABEL_GAP_MM, SECTION_LABEL_MM, sectionTraceViews, textWidth, type FigureContext, type FigureSettings, type LegendEntry, type LegendItem, type SectionDrawing } from '../src/render/figure';
import { numbers } from './drawing';

const area = (loop: Array<[number, number]>) => Math.abs(loop.reduce((s, p, i) => s + p[0] * loop[(i + 1) % loop.length][1] - loop[(i + 1) % loop.length][0] * p[1], 0) / 2);

describe('outlines', () => {
  it('trace a filled rectangle and a ring as closed loops', () => {
    const w = 20, h = 12;
    const mask = new Uint8Array(w * h);
    for (let y = 2; y < 8; y++) for (let x = 3; x < 13; x++) mask[y * w + x] = 255;
    const loops = traceOutlines(mask, w, h);
    expect(loops).toHaveLength(1);
    // the outline runs half way between inside and outside pixel centres: 10 × 6 pixels
    expect(Math.abs(area(loops[0]) - (10 * 6 - 0.5))).toBeLessThan(0.1);
    const simple = simplifyLoop(loops[0], 0.3);
    expect(simple.length).toBeLessThanOrEqual(8);
    expect(area(simple)).toBeCloseTo(area(loops[0]), 6);

    // a ring: outer and inner outline
    const ring = new Uint8Array(w * h);
    for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) if (x < 3 || x > 8 || y < 3 || y > 8) ring[y * w + x] = 255;
    expect(traceOutlines(ring, w, h)).toHaveLength(2);
    // touching the border still closes
    expect(traceOutlines(new Uint8Array(w * h).fill(255), w, h)).toHaveLength(1);
  });

  /** The longest step from one point to the next, the one that closes the line included. */
  const longestStep = (loop: Array<[number, number]>) => Math.max(...loop.map((p, i) => Math.hypot(loop[(i + 1) % loop.length][0] - p[0], loop[(i + 1) % loop.length][1] - p[1])));

  it('are one closed line round a piece drawn with four samples a pixel, where many pixels are covered by exactly half', () => {
    const w = 240, h = 200;
    // where the samples of a pixel lie; two of the four make 127.5, which a graphics card rounds to 127 or to 128
    const samples = [[-2, -6], [6, -2], [-6, 2], [2, 6]].map(([x, y]) => [0.5 + x / 16, 0.5 + y / 16]);
    for (const half of [127, 128])
      for (let turn = 0; turn < 12; turn++) {
        // an oval with a wavy edge, turned a little further each time
        const a = (turn * Math.PI) / 12 + 0.1, cx = 120 + turn / 7, cy = 100 + turn / 11;
        const inside = (x: number, y: number) => {
          const u = ((x - cx) * Math.cos(a) + (y - cy) * Math.sin(a)) / 88, v = ((y - cy) * Math.cos(a) - (x - cx) * Math.sin(a)) / 61;
          return Math.hypot(u, v) < 1 + 0.03 * Math.sin(9 * Math.atan2(v, u) + turn);
        };
        const mask = new Uint8Array(w * h);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = [0, 64, half, 191, 255][samples.filter(([sx, sy]) => inside(x + sx, y + sy)).length];
        expect(mask.filter((v) => v === half).length).toBeGreaterThan(50);
        const loops = traceOutlines(mask, w, h);
        expect(loops, `half as ${half}, turn ${turn}`).toHaveLength(1);
        expect(longestStep(loops[0])).toBeLessThanOrEqual(1.5);
        // it holds as much as the pixels are covered
        const covered = mask.reduce((sum, v) => sum + v, 0) / 255;
        expect(Math.abs(area(loops[0]) / covered - 1)).toBeLessThan(1e-3);
      }
  });

  it('never jump, whatever the pixels are', () => {
    const w = 40, h = 30, next = numbers(5);
    for (let k = 0; k < 40; k++) {
      const mask = Uint8Array.from({ length: w * h }, () => [0, 64, 128, 191, 255][Math.floor(5 * next())]);
      const loops = traceOutlines(mask, w, h);
      expect(loops.length).toBeGreaterThan(10);
      expect(Math.max(...loops.map(longestStep))).toBeLessThanOrEqual(1.5);
    }
  });
});

describe('PNG resolution', () => {
  it('writes a pHYs chunk with the dpi and a valid CRC', () => {
    expect(crc32(new TextEncoder().encode('IEND'))).toBe(0xae426082);
    // a 1 × 1 PNG: signature, IHDR, IDAT, IEND
    const hex = '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082';
    const png = new Uint8Array(hex.match(/../g)!.map((b) => parseInt(b, 16)));
    const out = pngWithDpi(png, 600);
    expect(out.length).toBe(png.length + 21);
    expect(pngDpi(out)).toBeCloseTo(600, 1);
    expect(pngDpi(pngWithDpi(out, 300))).toBeCloseTo(300, 1);
    expect(pngWithDpi(out, 300).length).toBe(out.length);
  });
});

describe('section loops', () => {
  it('nest outlines and holes', () => {
    const square = (c: number, r: number): Array<[number, number]> => [[c - r, c - r], [c + r, c - r], [c + r, c + r], [c - r, c + r]];
    const shapes = nestLoops([square(0, 1), square(0, 5), square(20, 2), square(0, 3)]);
    // 5 with a hole of 3 (inside which 1 is an island again), and 2 on its own
    expect(shapes.map((s) => [Math.abs(signedArea(s.outer)), s.holes.map((h) => Math.abs(signedArea(h)))])).toEqual([
      [100, [36]],
      [16, []],
      [4, []],
    ]);
  });
});

describe('section positions on the views', () => {
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const s45 = Math.SQRT1_2;

  it('are marked on the views that look along the section plane, within 30°', () => {
    // a horizontal section: seen edge-on from the four sides, face-on from above and below
    expect(sectionTraceViews([0, 1, 0], FIGURE_VIEWS, I)).toEqual(['front', 'back', 'left', 'right']);
    // 45° between the plane and the front, back, left and right lines of sight: only from above and below
    expect(sectionTraceViews([s45, 0, s45], FIGURE_VIEWS, I)).toEqual(['top', 'bottom']);
    // the limit itself counts (30° from the top and bottom lines of sight), 31° does not
    const deg = (d: number): [number, number, number] => [0, Math.sin((d * Math.PI) / 180), Math.cos((d * Math.PI) / 180)];
    expect(sectionTraceViews(deg(30), FIGURE_VIEWS, I)).toEqual(['left', 'right', 'top', 'bottom']);
    expect(sectionTraceViews(deg(31), FIGURE_VIEWS, I)).toEqual(['left', 'right']);
  });

  it('fall back to the view nearest to edge-on when none of the chosen ones is', () => {
    expect(sectionTraceViews([s45, 0, s45], ['front'], I)).toEqual(['front']);
    expect(sectionTraceViews([0, 0, 1], ['front', 'back'], I)).toEqual(['front']);
    expect(sectionTraceViews([0, 0.3, 0.954], ['front', 'top'], I)).toEqual(['top']);
    expect(sectionTraceViews([0, 1, 0], [], I)).toEqual([]);
  });

  it('follow the specimen frame, not the file axes', () => {
    // specimen Y along the file's Z
    const frame = [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1];
    expect(sectionTraceViews([0, 0, 1], FIGURE_VIEWS, frame)).toEqual(['front', 'back', 'left', 'right']);
  });
});

describe('figure layout', () => {
  // a 20 mm cube around the origin, in millimetres, at 1:1 and 600 dpi
  const cube: number[] = [];
  for (const x of [-10, 10]) for (const y of [-10, 10]) for (const z of [-10, 10]) cube.push(x, y, z);
  const ctx = { positions: cube, offset: [0, 0, 0] } as unknown as FigureContext;
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const px = (mm: number) => (mm * 600) / 25.4;
  const square: Array<[number, number]> = [[-10, -10], [10, -10], [10, 10], [-10, 10]];
  const drawing = (label: string, trace: SectionDrawing['trace'] = null): SectionDrawing => ({ label, loops: [square], fill: 'hatch', trace });
  const settings = (o: Partial<FigureSettings> = {}): FigureSettings => ({ ...DEFAULT_FIGURE, views: ['front'], ...o, overlays: { ...DEFAULT_FIGURE.overlays, ...(o.overlays ?? {}) } });

  it('puts each section drawing under its label', () => {
    const plain = figureLayout(ctx, I, 'mm', settings(), [drawing('')]);
    const named = figureLayout(ctx, I, 'mm', settings(), [drawing('X1')]);
    const title = Math.round(px(SECTION_LABEL_MM) * 1.4);
    expect(named.sections[0].y - plain.sections[0].y).toBe(title);
    expect(named.sections[0].labelY).toBeCloseTo(plain.sections[0].y + px(SECTION_LABEL_MM), 6);
    expect(named.height - plain.height).toBe(title);
    // the front view does not move
    expect(named.views[0]).toEqual(plain.views[0]);
  });

  it('makes room around the views for the labels at the ends of a marked section', () => {
    const trace = { normal: [0, 1, 0] as [number, number, number], lines: [{ points: [[-10, 0, -10], [10, 0, -10], [10, 0, 10], [-10, 0, 10]] as Array<[number, number, number]>, closed: true }] };
    const off = figureLayout(ctx, I, 'mm', settings({ overlays: { ...DEFAULT_FIGURE.overlays, sections: false } }), [drawing('X1', trace)]);
    const on = figureLayout(ctx, I, 'mm', settings(), [drawing('X1', trace)]);
    // without marks: the usual 3 mm margin
    expect(off.views[0].x).toBe(Math.round(px(3)));
    // with them: the gap and the label's width beyond the view's edge
    const reach = px(SECTION_LABEL_GAP_MM) + 0.6 * px(SECTION_LABEL_MM) * 2;
    expect(on.views[0].x).toBe(Math.round(reach + px(0.5)));
    expect(on.sections[0].x - (on.views[0].x + on.views[0].width)).toBe(Math.round(2 * reach + px(1)));
  });

  const item = (kind: LegendItem['kind'], key: string, label = key): LegendItem => ({ kind, key, label, colors: ['#000'], rank: 0 });

  it('puts the legend on the scale bar\'s row, right of its text, and on new rows when it does not fit', () => {
    // three views side by side: room on the scale bar's row
    const base = figureLayout(ctx, I, 'mm', settings({ views: ['front', 'left', 'back'] }));
    expect(base.legend).toEqual([]);
    const bar = base.scaleBar!;
    const font = px(LEGEND_MM.text);
    const one = placeLegend(base, [item('curve', 'edge', 'Edge')], px);
    expect(one.height).toBe(base.height);
    expect(one.legend[0].y).toBe(bar.y);
    expect(one.legend[0].x).toBeCloseTo(bar.x1 + font * 0.5 + textWidth(`${bar.length} ${bar.unit}`, font) + px(LEGEND_MM.afterBar), 6);
    // a 6 mm line, the gap, then the text
    expect(one.legend[0].textX - one.legend[0].x).toBeCloseTo(px(LEGEND_MM.line + LEGEND_MM.gap), 6);
    // many: the rows go on under it from the left, and the figure grows by them
    const many = placeLegend(base, Array.from({ length: 12 }, (_, i) => item('region', `r${i}`, `Region type ${i}`)), px);
    const rows = [...new Set(many.legend.map((x) => x.y))];
    expect(rows.length).toBeGreaterThan(1);
    expect(rows[0]).toBe(bar.y);
    expect(many.height - base.height).toBe(rows[rows.length - 1] - bar.y);
    expect(many.legend.find((x) => x.y === rows[1])!.x).toBe(base.bottom.left);
    expect(many.width).toBe(base.width);
    expect(many.legend.every((x) => x.textX + textWidth(x.label, font) <= base.bottom.right + 1e-6)).toBe(true);
    // a figure too narrow for anything beside the bar: the legend starts on the next row
    const narrow = figureLayout(ctx, I, 'mm', settings());
    const below = placeLegend(narrow, [item('curve', 'edge', 'Edge')], px);
    expect(below.legend[0]).toMatchObject({ x: narrow.bottom.left, y: narrow.scaleBar!.y + Math.round(px(LEGEND_MM.row)) });
    // a region's sample is a 3 mm block
    expect(many.legend[0].textX - many.legend[0].x).toBeCloseTo(px(LEGEND_MM.block + LEGEND_MM.gap), 6);
    // without a scale bar the row is the legend's own: from the left, the figure 9 mm taller
    const bare = figureLayout(ctx, I, 'mm', settings({ overlays: { ...DEFAULT_FIGURE.overlays, scaleBar: false } }));
    const legendOnly = placeLegend(bare, [item('plane', 'p', 'P1')], px);
    expect(legendOnly.legend[0].x).toBe(bare.bottom.left);
    expect(legendOnly.height - bare.height).toBe(Math.round(px(9)));
    // and figureLayout takes the items it is given
    expect(figureLayout(ctx, I, 'mm', settings(), [], [item('curve', 'edge')]).legend).toHaveLength(1);
  });
});

describe('legend items', () => {
  const on = { ...DEFAULT_FIGURE.overlays, legend: true, planes: true };
  const e = (key: string, rank: number, color = '#111', label = key): { legend: LegendEntry } => ({ legend: { key, label, colors: [color], rank } });
  const drawn = {
    arrows: [e('completeness:bulb_complete', 1, '#a'), e('completeness:point_complete', 0, '#b'), e('completeness:bulb_complete', 1, '#a'), {}],
    curves: [e('edge', 2), e('scar_boundary', 0), e('edge', 2)],
    planes: [e('P2', 1), e('P1', 0)],
    landmarks: [e('fixed', 0), e('fixed', 0)],
    regions: [{ key: 'scar', label: 'Scar', colors: ['#1'], rank: 0 }, { key: 'cortex', label: 'Cortex', colors: ['#2'], rank: 10 }, { key: 'scar', label: 'Scar', colors: ['#3'], rank: 0 }],
  };

  it('a colour too light for white paper is told apart (its sample gets a dark edge)', () => {
    expect(lightColor('#f2f5f3')).toBe(true);
    expect(lightColor('#fff')).toBe(true);
    expect(lightColor('#ff5b4f')).toBe(false);
    expect(lightColor('#ffc61a')).toBe(false);
    expect(lightColor('var(--x)')).toBe(false);
  });

  it('off by default: none', () => {
    expect(DEFAULT_FIGURE.overlays.legend).toBe(false);
    expect(legendItems(DEFAULT_FIGURE.overlays, drawn)).toEqual([]);
  });

  it('each category drawn once, by kind and rank; a type in several colours keeps them all; arrows without an entry left out', () => {
    const items = legendItems(on, drawn);
    expect(items.map((x) => `${x.kind}:${x.key}`)).toEqual([
      'arrow:completeness:point_complete',
      'arrow:completeness:bulb_complete',
      'region:scar',
      'region:cortex',
      'curve:scar_boundary',
      'curve:edge',
      'plane:P1',
      'plane:P2',
      'landmark:fixed',
    ]);
    expect(items.find((x) => x.key === 'scar')!.colors).toEqual(['#1', '#3']);
  });

  it('only the overlays switched on', () => {
    const items = legendItems({ ...on, arrows: false, regions: false, landmarks: false }, drawn);
    expect([...new Set(items.map((x) => x.kind))]).toEqual(['curve', 'plane']);
    expect(legendItems(on, { arrows: [{}, {}], curves: [], planes: [], landmarks: [], regions: [] })).toEqual([]);
  });
});
