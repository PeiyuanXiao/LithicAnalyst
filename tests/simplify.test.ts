import { describe, expect, it } from 'vitest';
import { surfaceMeasures } from '../src/compute/measure';
import { PREVIEW_SIMPLIFY, simplify, simplifySteps } from '../src/compute/simplify';
import { mapped, sphere, type Mesh } from './meshes';

const corner = (m: Mesh, i: number) => [m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]];

describe('the lighter model of the preview', () => {
  const bumpy = mapped(sphere(30, 6), (p) => [2 * p[0], p[1], p[2] / 3 + 0.3 * Math.sin(p[0]) * Math.cos(p[1])]);

  it('has at most the faces asked for, and not far fewer', () => {
    for (const faces of [5_000, 20_000, 40_000]) {
      const s = simplify(bumpy.positions, bumpy.index, faces);
      expect(s.source.length).toBeLessThanOrEqual(faces);
      expect(s.source.length).toBeGreaterThan(0.5 * faces);
      expect(s.index).toHaveLength(3 * s.source.length);
    }
    expect(PREVIEW_SIMPLIFY.FACES).toBeLessThan(PREVIEW_SIMPLIFY.ABOVE);
  });

  it('stays on the original vertices and close to the surface: its area and volume within 3 %', () => {
    const s = simplify(bumpy.positions, bumpy.index, 20_000);
    const full = surfaceMeasures(bumpy.positions, bumpy.index), light = surfaceMeasures(bumpy.positions, s.index);
    expect(Math.abs(light.surfaceArea / full.surfaceArea - 1)).toBeLessThan(0.03);
    // (not every cell's surface stays closed: the volume by the divergence theorem all the same)
    let v = 0;
    for (let f = 0; f < s.index.length; f += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => corner(bumpy, s.index[f + k]));
      v += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(Math.abs(v / full.volume! - 1)).toBeLessThan(0.03);
  });

  it('says which triangle each came from: near it, each trio of vertices once, none degenerate', () => {
    const s = simplify(bumpy.positions, bumpy.index, 10_000);
    const seen = new Set<string>();
    let far = 0;
    for (let f = 0; f < s.source.length; f++) {
      const trio = [s.index[3 * f], s.index[3 * f + 1], s.index[3 * f + 2]];
      expect(new Set(trio).size).toBe(3);
      seen.add([...trio].sort((a, b) => a - b).join());
      const from = corner(bumpy, bumpy.index[3 * s.source[f]]), at = corner(bumpy, trio[0]);
      far = Math.max(far, Math.hypot(from[0] - at[0], from[1] - at[1], from[2] - at[2]));
    }
    expect(seen.size).toBe(s.source.length);
    // within a cell (its diagonal): the cells are about √(2.7 · area / faces) wide
    expect(far).toBeLessThan(2 * Math.sqrt((3 * surfaceMeasures(bumpy.positions, bumpy.index).surfaceArea) / 10_000));
  });

  it('keeps a small model as it is, and ends on one without area', () => {
    const ball = sphere(1, 1);
    const s = simplify(ball.positions, ball.index, 1000);
    expect([...s.index]).toEqual([...ball.index]);
    expect([...s.source]).toEqual(Array.from({ length: ball.index.length / 3 }, (_, i) => i));
    const flat = simplify(new Float32Array(9), new Uint32Array(30), 5);
    expect(flat.source).toHaveLength(0);
  });

  it('runs in slices', () => {
    const steps = simplifySteps(bumpy.positions, bumpy.index, 20_000);
    let n = 0;
    while (!steps.next().done) n++;
    expect(n).toBeGreaterThan(3);
  });
});
