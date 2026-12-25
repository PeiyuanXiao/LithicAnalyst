/**
 * How numbers are written in the interface (exports keep their own formats). Pure, no DOM.
 * Each kind of quantity has one number of decimals wherever it is shown; counts get
 * thousands separators, nothing else does.
 */

/** Shown for a value that is missing (null, NaN, ±∞). */
export const MISSING = '—';

/** Decimals per kind of quantity (of lengths, areas and volumes: in millimetres). */
export const DIGITS = {
  length: 3,
  coord: 3,
  area: 2,
  volume: 2,
  angle: 1,
  ratio: 3,
  percent: 2,
} as const;

export type Quantity = keyof typeof DIGITS;

const missing = (v: number | null | undefined): v is null | undefined => v === null || v === undefined || !Number.isFinite(v);

/** Fixed decimals without thousands separators; a negative zero is written without its sign. */
export function fmtNum(v: number | null | undefined, digits = 3): string {
  if (missing(v)) return MISSING;
  const s = v.toFixed(digits);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
}

/** A percentage of the specimen's size, as the user gave it (at most two decimals): "2.5 %". */
export const fmtPct = (v: number): string => `${Math.round(v * 100) / 100} %`;

/** A share of a whole, in whole percent: "87%". */
export const fmtShare = (v: number | null | undefined): string => (missing(v) ? MISSING : `${fmtNum(v, 0)}%`);

/** How many decimals more than in millimetres a length in this unit takes to be as fine; an area (`power` 2), a volume (3). None without a stated unit. */
const finer = (unit: string, power = 1): number => Math.max(0, Math.round(power * Math.log10(mmPerUnit(unit) ?? 1)));

/** A length as a share of the specimen's size comes to, or that size itself: two decimals (or `digits`) in millimetres, as many more as the unit is larger. */
export const fmtSampling = (v: number | null | undefined, unit: string, digits = 2): string => fmtNum(v, digits + finer(unit));

/** What a length, an area and a volume are of the unit: its first, second and third power. */
const POWERS: Partial<Record<Quantity, number>> = { length: 1, coord: 1, area: 2, volume: 3 };

/** A quantity with the decimals of its kind, a length, area or volume with as many more as its unit is larger than the millimetre. */
export function fmtQuantity(kind: 'angle' | 'ratio' | 'percent', v: number | null | undefined): string;
export function fmtQuantity(kind: Quantity, v: number | null | undefined, unit: string): string;
export function fmtQuantity(kind: Quantity, v: number | null | undefined, unit = ''): string {
  const power = POWERS[kind];
  return fmtNum(v, DIGITS[kind] + (power ? finer(unit, power) : 0));
}

/** The length of a scale bar (1, 2 or 5 times a power of ten): whole numbers, two decimals under 1, more where it needs them. */
export const fmtScale = (length: number): string => fmtNum(length, length < 1 ? Math.max(2, Math.ceil(-Math.log10(length) - 1e-9)) : 0);

/** A whole count with thousands separators: "1,234,567". */
export function fmtCount(v: number | null | undefined): string {
  if (missing(v)) return MISSING;
  const n = Math.round(v);
  const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return n < 0 ? `-${s}` : s;
}

/** The unit a quantity is shown with: the stated length unit (squared, cubed), ° for angles, %, none for ratios or without a stated unit. */
export function quantityUnit(kind: Quantity, unit: string): string {
  if (kind === 'angle') return '°';
  if (kind === 'percent') return '%';
  if (kind === 'ratio' || !unit) return '';
  if (kind === 'area') return `${unit}²`;
  if (kind === 'volume') return `${unit}³`;
  return unit;
}

/** Millimetres per unit; null when the unit is not stated. */
export function mmPerUnit(unit: string): number | null {
  return ({ mm: 1, cm: 10, m: 1000, in: 25.4 } as Record<string, number>)[unit] ?? null;
}

/** A time left, rounded to what is worth saying: "45 s", "3 min", "1 h 05 min" (under 10 s: "< 10 s"). */
export function fmtDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return MISSING;
  if (seconds < 10) return '< 10 s';
  if (seconds < 60) return `${Math.round(seconds / 5) * 5} s`;
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}
