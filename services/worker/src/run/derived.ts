// Figures worked out from two stored facts of matching periods and units (DAT-033). Pure, whole-number maths. Null whenever
// the two do not match: nothing is estimated.
import { parseDecimal } from '@pentad/core/decimal';

export interface FactFigure { key: string; unit: string; value: string; periodStart: string | null; periodEnd: string }
export interface Derived { /** Basis points: 1234 is 12.34%. */ bps: number; from: [FactFigure, FactFigure] }

const DAY = 86_400_000;
const days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
const lengthOf = (f: FactFigure): number | null => (f.periodStart === null ? null : days(f.periodStart, f.periodEnd));
/** To the nearest basis point, half away from zero. */
const ratioBps = (top: bigint, bottom: bigint): number => {
  const twice = top * 20_000n, half = twice < 0n ? -bottom : bottom;
  return Number((twice + half) / (2n * bottom));
};

/** A period against the same one a year before. Fiscal years can end on a weekday, so the dates may be a week apart. */
export function yearOverYear(facts: readonly FactFigure[], now: FactFigure): Derived | null {
  const length = lengthOf(now);
  if (length === null) return null;
  const before = facts.filter(f => {
    const other = lengthOf(f);
    return f.key === now.key && f.unit === now.unit && other !== null && Math.abs(other - length) <= 8 && Math.abs(days(f.periodEnd, now.periodEnd) - 365) <= 8;
  });
  const [then] = before;
  if (!then || before.some(f => f.value !== then.value)) return null; // two different figures for one period: we do not choose
  const was = parseDecimal(then.value);
  return was > 0n ? { bps: ratioBps(parseDecimal(now.value) - was, was), from: [now, then] } : null; // no percentage from a loss or from nothing
}

/** One fact as a share of another, for the same period: a margin. */
export function shareOf(part: FactFigure, whole: FactFigure): Derived | null {
  if (part.unit !== whole.unit || part.periodStart !== whole.periodStart || part.periodEnd !== whole.periodEnd) return null;
  const of = parseDecimal(whole.value);
  return of > 0n ? { bps: ratioBps(parseDecimal(part.value), of), from: [part, whole] } : null;
}
