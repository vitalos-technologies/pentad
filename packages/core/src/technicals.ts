// The Technicals check (docs/30-engine-spec.md section 3). Code, not AI. Closes are in units of 1e-9, oldest first.
import { averageSeries, rollingSums, type AssetClass } from './indicators.ts';

export type Signal = '+' | '=' | '-' | 'none';
export interface Technicals {
  signal: Signal;
  label: string;
  /** The average of the last 200 closes, in units of 1e-9. Absent when there is no signal. */
  avg200?: bigint;
  /** Last close against the average in basis points, cut (not rounded) to a whole one. */
  aboveBps?: bigint;
  risingWeeks?: number;
  text: string;
}

export interface TechnicalsRules {
  /** TECHNICALS_WINDOW in config/trading.json. */
  window: number;
  /** TECHNICALS_RISING_WEEKS in config/trading.json. */
  risingWeeks: number;
}
export const DEFAULT_TECHNICALS_RULES: TechnicalsRules = { window: 200, risingWeeks: 4 };

/** Closes in a week: 5 sessions for shares, 7 days for coins. */
export const WEEK_CLOSES: Record<AssetClass, number> = { us_equity: 5, crypto: 7 };

/** `week` is the closes in a week, from `WEEK_CLOSES`. */
export function technicals(closes: readonly bigint[], week: number, rules: TechnicalsRules = DEFAULT_TECHNICALS_RULES): Technicals {
  if (!Number.isInteger(week) || week < 1) throw new RangeError('week must be a whole number above zero');
  if (closes.some(c => c <= 0n)) throw new RangeError('every close must be above zero');
  const { window } = rules;
  const sums = rollingSums(closes, window);
  const sum = sums.at(-1) ?? null;
  if (sum === null) return { signal: 'none', label: 'Not enough history', text: `Not enough history for a ${window}-day average.` };

  /** The window's sum this many weeks ago, or null before there was a full window. */
  const weeksAgo = (weeks: number): bigint | null => sums[closes.length - 1 - weeks * week] ?? null;
  let risingWeeks = 0;
  for (let now = sum, before = weeksAgo(1); before !== null && now > before; now = before, before = weeksAgo(risingWeeks + 1)) risingWeeks++;

  // Exact: the last close is compared with the average by comparing (close x window) with the sum.
  const gap = closes.at(-1)! * BigInt(window) - sum;
  const past = weeksAgo(rules.risingWeeks);
  const signal: Signal = gap > 0n && risingWeeks >= rules.risingWeeks ? '+' : gap < 0n && past !== null && sum < past ? '-' : '=';
  const label = signal === '+' ? 'Pass' : signal === '-' ? 'Fail' : 'Mixed';

  const aboveBps = (gap * 10_000n) / sum;
  const absPct = ((aboveBps < 0n ? -aboveBps : aboveBps) + 50n) / 100n;
  const side = gap >= 0n ? 'above' : 'below';
  const trend = risingWeeks > 0 ? `has risen for ${risingWeeks} week${risingWeeks === 1 ? '' : 's'}` : 'is not rising';
  const avg200 = averageSeries(closes.slice(-window), window).at(-1)!;
  return { signal, label, avg200, aboveBps, risingWeeks, text: `${absPct}% ${side} the ${window}-day average, which ${trend}.` };
}
