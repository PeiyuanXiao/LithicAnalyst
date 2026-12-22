import { describe, expect, it } from 'vitest';
import { runsOf, withGapsFilled } from '../src/compute/runs';

/** n stations, on at the given ranges of them. */
const mask = (n: number, ranges: Array<[number, number]>): boolean[] => Array.from({ length: n }, (_, k) => ranges.some(([a, b]) => k >= a && k <= b));

describe('runs of stations', () => {
  it('an open curve: each run by its first station and how many it has', () => {
    expect(runsOf(mask(41, [[10, 25]]), false)).toEqual([[10, 16]]);
    expect(runsOf(mask(41, [[0, 4], [7, 7], [30, 40]]), false)).toEqual([[0, 5], [7, 1], [30, 11]]);
    expect(runsOf(mask(41, []), false)).toEqual([]);
    expect(runsOf(mask(41, [[0, 40]]), false)).toEqual([[0, 41]]);
    expect(runsOf([], false)).toEqual([]);
  });

  it('round a closed curve a run goes on past the start; all of it is one run', () => {
    expect(runsOf(mask(40, [[0, 5], [30, 39]]), true)).toEqual([[30, 16]]);
    // (an open one has two there)
    expect(runsOf(mask(40, [[0, 5], [30, 39]]), false)).toEqual([[0, 6], [30, 10]]);
    expect(runsOf(mask(40, [[0, 39]]), true)).toEqual([[0, 40]]);
    expect(runsOf(mask(40, []), true)).toEqual([]);
  });
});

describe('short gaps between runs', () => {
  it('are filled up to the length given, longer ones stay', () => {
    // two stations missing, then three: 2 and 3 mm of a station every 1 mm
    expect(withGapsFilled(mask(41, [[5, 14], [17, 25]]), false, 1, 2)).toEqual(mask(41, [[5, 25]]));
    expect(withGapsFilled(mask(41, [[5, 14], [18, 25]]), false, 1, 2)).toEqual(mask(41, [[5, 14], [18, 25]]));
    // the length counts, not the number of stations: every 0.1 cm, up to 0.2 cm
    expect(withGapsFilled(mask(41, [[5, 14], [17, 25]]), false, 0.1, 0.2)).toEqual(mask(41, [[5, 25]]));
    expect(withGapsFilled(mask(41, [[5, 14], [17, 25]]), false, 0.5, 0.9)).toEqual(mask(41, [[5, 14], [17, 25]]));
  });

  it('what lies between a run and the end of an open curve is no gap; across the start of a closed one it is', () => {
    expect(withGapsFilled(mask(41, [[1, 38]]), false, 1, 2)).toEqual(mask(41, [[1, 38]]));
    expect(withGapsFilled(mask(40, [[1, 38]]), true, 1, 2)).toEqual(mask(40, [[0, 39]]));
  });

  it('nothing on, or no step: as it was; the mask given is not changed', () => {
    expect(withGapsFilled(mask(10, []), true, 1, 20)).toEqual(mask(10, []));
    const own = mask(10, [[1, 3], [5, 8]]);
    expect(withGapsFilled(own, false, 0, 20)).toEqual(own);
    withGapsFilled(own, false, 1, 2);
    expect(own).toEqual(mask(10, [[1, 3], [5, 8]]));
  });
});
