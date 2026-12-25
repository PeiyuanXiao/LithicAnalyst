import { describe, expect, it } from 'vitest';
import { autoMeasurements, surfaceMeasures } from '../src/compute/measure';
import { computePlane } from '../src/compute/planes';
import { addCurve, addLandmark, addMeasurement, addPlane, addScarVector, updateSpecimen } from '../src/core/actions';
import { emptyProject, ProjectStore } from '../src/core/store';
import type { Vec3 } from '../src/core/types';
import { batchOutputs, type BatchSpecimen } from '../src/io/batch';
import { numbersIn } from '../src/io/csv';
import { landmarksFcsv, landmarksTps } from '../src/io/landmarks';
import { landmarkTable } from '../src/compute/landmarks';
import { box, mapped } from './meshes';

/** How every file has written its numbers so far. */
const sixDecimals = (n: number) => String(Math.round(n * 1e6) / 1e6 + 0);

/** Numbers of all sizes, the same at every run. */
function* numbers(count: number): Generator<number> {
  let s = 20261224;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) yield (next() < 0.5 ? -1 : 1) * 10 ** (12 * next() - 8);
}

describe('numbers in files', () => {
  it('in millimetres six decimals, as ever', () => {
    const { fmt, cell } = numbersIn('mm');
    for (const n of [0, -0, 1, 0.05, 4.8918e-6, -0.0000004, 12.3456789, 123456.7891234, ...numbers(3000)]) expect(fmt(n)).toBe(sixDecimals(n));
    expect([fmt(NaN), fmt(Infinity), cell(null), cell(0.0123456789)]).toEqual(['', '', '', '0.012346']);
  });

  it.each(['m', 'cm', 'in', ''])('in %j a small number has its six digits, in plain notation; the others are as they were', (unit) => {
    const { fmt, cell } = numbersIn(unit);
    // a volume in m³ (4891.8 mm³), a length, and what is no small number
    expect([4.8918e-6, 0.0531234567, -0.000123456789, 1e-9, 0.05, 0.1234567, 12.3456789, 7].map(fmt)).toEqual(['0.0000048918', '0.0531235', '-0.000123457', '0.000000001', '0.05', '0.123457', '12.345679', '7']);
    expect([0, -0, 1e-17, -1e-17, NaN, -Infinity].map(fmt)).toEqual(['0', '0', '0', '0', '', '']);
    expect([null, 0.0123456789].map(cell)).toEqual(['', '0.0123457']);
    for (const n of numbers(3000)) {
      const text = fmt(n);
      expect(text).toMatch(/^-?\d+(\.\d*[1-9])?$/);
      expect(Math.abs(Number(text) - n)).toBeLessThanOrEqual(5.0001e-6 * Math.abs(n));
      if (Math.abs(n) >= 0.1) expect(text).toBe(sixDecimals(n));
    }
  });

  /** A box with an annotation of each kind that is a number of its own, `f` times as large. */
  function specimen(f: number, unit: string): BatchSpecimen {
    const s = new ProjectStore(emptyProject());
    updateSpecimen(s, { id: 'SDG-1', unit });
    const at = (x: number, y: number, z: number): Vec3 => [f * x, f * y, f * z];
    addScarVector(s, { start: at(1.234567, 2.345678, 9.5), end: at(17.1, 14.123456, 9.5), startNormal: [0, 0, 1], endNormal: [0, 0, 1] });
    addLandmark(s, at(3.333333, 0.123456, -7.654321), 'apex');
    addMeasurement(s, { type: 'distance', points: [at(0.5, 0.25, 0), at(20.123457, 1, 2)] });
    const line = [at(0, 0, 0), at(12.345678, 0.5, 0.25), at(11, 9.876543, 0.125), at(0.75, 10, 0.5)];
    const c = addCurve(s, { anchors: line, points: line, anchorIndex: [0, 1, 2, 3], closed: false });
    addPlane(s, { method: 'curves', curveIds: [c.id] }, [0, 0, 1]);
    const b = mapped(box([40.123456, 20.654321, 10.111111], 3), (p) => at(...p));
    const surface = surfaceMeasures(b.positions, b.index);
    return {
      file: 'SDG-1.ply', state: s.state, auto: autoMeasurements(b.positions, surface).auto,
      planes: s.state.planes.map((p) => computePlane(p, s.state, null)), configuration: null, regions: [], regionTotals: null, symmetry: [], flake: null, edgeAngles: [], retouchAngles: [], gm: null, observers: new Map(),
    };
  }

  it('a specimen in metres has the numbers of the same one in millimetres, to five digits, in every table', () => {
    const [mm, m] = [specimen(1, 'mm'), specimen(0.001, 'm')];
    const [a, b] = [mm, m].map((x) => batchOutputs([x], { excelBom: false }));
    expect(b.map((x) => x.suffix)).toEqual(a.map((x) => x.suffix));
    expect(a.map((x) => x.suffix)).toEqual(expect.arrayContaining(['measurements.csv', 'scar_vectors.csv', 'landmarks.csv', 'landmarks.tps', 'curves.csv', 'planes.csv', 'manual_measurements.csv']));
    /** The power of the unit a column is in. */
    const power = (name: string) => (/volume/.test(name) ? 3 : /area/.test(name) ? 2 : /^(normal_|m[0-2][0-2]$|m3)|deg|pct|index|anchor|station/.test(name) ? 0 : 1);
    let compared = 0;
    for (const [i, file] of a.entries()) {
      if (!file.suffix.endsWith('.csv')) continue;
      const [x, y] = [file, b[i]].map((q) => q.text.trim().split('\n').map((l) => l.split(',')));
      expect(y.length).toBe(x.length);
      x.slice(1).forEach((row, r) =>
        row.forEach((text, k) => {
          const n = Number(text), other = Number(y[r + 1][k]) * 1000 ** power(x[0][k]);
          if (text === '' || Number.isNaN(n)) return;
          // (what is nothing but rounding in either)
          expect(Math.abs(other - n), `${file.suffix} ${x[0][k]}: ${text} mm, ${y[r + 1][k]} m`).toBeLessThanOrEqual(Math.max(2e-5 * Math.abs(n), 2e-6));
          if (n) compared++;
        }),
      );
    }
    expect(compared).toBeGreaterThan(50);
  });

  it('the landmarks in the formats of other programs too', () => {
    const s = specimen(0.001, 'm').state;
    expect(landmarksTps(s, landmarkTable(s)).split('\n')[1]).toBe('0.00333333 0.000123456 -0.00765432');
    expect(landmarksFcsv(landmarkTable(s), 'm').split('\n')[3].split(',').slice(1, 4)).toEqual(['0.00333333', '0.000123456', '-0.00765432']);
  });
});
