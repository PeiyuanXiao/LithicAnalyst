import { EPA_METHODS, FLAKE_ANGLES, flakeAngles, type FlakeAngleReason, type FlakeAngles, type FlakeResult } from '../src/compute/flake';
import { mmPerUnit } from '../src/core/format';

const MM = [1, 2, 3] as const;
const SHORT = { three_points: '3pt', two_lines: '2ln' } as const;
export type AngleName = `${'epa' | 'bulb'}_${'3pt' | '2ln'}_${(typeof MM)[number]}mm`;

/** A flake's EPA and bulb angle at 1, 2 and 3 mm: 1, 2 and 3 % of a specimen of 100 mm. */
export const anglesAtMm = (r: Pick<FlakeResult, 'walks' | 'walksEmpty'>, unit = 'mm'): FlakeAngles => flakeAngles(r, 100 / (mmPerUnit(unit) ?? 1), unit, { epa: MM, bulb: MM });

/** The same by name (`epa_3pt_1mm`, `bulb_2ln_3mm`): the values, and why one is empty. */
export function namedAngles(r: Pick<FlakeResult, 'walks' | 'walksEmpty'>, unit = 'mm'): { values: Record<AngleName, number | null>; reasons: Partial<Record<AngleName, FlakeAngleReason>> } {
  const a = anglesAtMm(r, unit);
  const values = {} as Record<AngleName, number | null>, reasons: Partial<Record<AngleName, FlakeAngleReason>> = {};
  for (const kind of FLAKE_ANGLES)
    for (const m of EPA_METHODS)
      MM.forEach((d, i) => {
        const name: AngleName = `${kind}_${SHORT[m]}_${d}mm`;
        values[name] = a[kind][m][i];
        const why = a[kind].reasons[i][m];
        if (why) reasons[name] = why;
      });
  return { values, reasons };
}
