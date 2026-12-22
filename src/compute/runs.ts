/** Runs of stations along a curve: which hold, and which short gaps between them are bridged. */

/** The runs of true in a mask, each [first, count]; round a closed curve a run may go on past the end. */
export function runsOf(mask: readonly boolean[], closed: boolean): Array<[number, number]> {
  const n = mask.length;
  const runs: Array<[number, number]> = [];
  // a closed curve is read from a station outside any run
  const from = closed ? mask.indexOf(false) : 0;
  if (from < 0) return n ? [[0, n]] : [];
  let start = -1;
  for (let k = 0; k <= n; k++) {
    const on = k < n && mask[(from + k) % n];
    if (on && start < 0) start = k;
    if (!on && start >= 0) {
      runs.push([(from + start) % n, k - start]);
      start = -1;
    }
  }
  return runs;
}

/** A mask with its short gaps filled (at most `gap` long, stations `step` apart, in one unit); the two ends of an open curve lie between nothing. */
export function withGapsFilled(raw: readonly boolean[], closed: boolean, step: number, gap: number): boolean[] {
  const mask = [...raw];
  const n = raw.length;
  if (step > 0 && raw.some(Boolean)) {
    for (const [first, count] of runsOf(raw.map((on) => !on), closed)) {
      if (!closed && (first === 0 || first + count === n)) continue;
      if (count * step <= gap + 1e-9) for (let k = 0; k < count; k++) mask[(first + k) % n] = true;
    }
  }
  return mask;
}
