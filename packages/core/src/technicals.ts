// The Technicals check (docs/30-engine-spec.md section 3). Code, not AI. Closes are micro-dollars, oldest first.

export type Signal = '+' | '=' | '-' | 'none';
export interface Technicals { signal: Signal; label: string; avg200Micros?: bigint; aboveBps?: bigint; risingWeeks?: number; text: string }

const WINDOW = 200;
const avgAt = (closes: bigint[], end: number): bigint => {
  let sum = 0n;
  for (let k = end - WINDOW; k < end; k++) sum += closes[k]!;
  return sum / BigInt(WINDOW);
};

/** `week` is 5 sessions for shares and 7 days for coins. */
export function technicals(closes: bigint[], week: number): Technicals {
  if (closes.length < WINDOW) return { signal: 'none', label: 'Not enough history', text: 'Not enough history for a 200-day average.' };
  const n = closes.length;
  const last = closes[n - 1]!;
  const avg = avgAt(closes, n);
  const aboveBps = ((last - avg) * 10_000n) / avg;
  let risingWeeks = 0;
  for (let end = n; end - week >= WINDOW; end -= week) {
    if (avgAt(closes, end) > avgAt(closes, end - week)) risingWeeks++;
    else break;
  }
  const canLookBack4 = n - 4 * week >= WINDOW;
  const lowerThan4WeeksAgo = canLookBack4 && avg < avgAt(closes, n - 4 * week);
  const signal: Signal = last > avg && risingWeeks >= 4 ? '+' : last < avg && lowerThan4WeeksAgo ? '-' : '=';
  const label = signal === '+' ? 'Pass' : signal === '-' ? 'Fail' : 'Mixed';
  const absPct = ((aboveBps < 0n ? -aboveBps : aboveBps) + 50n) / 100n;
  const side = aboveBps >= 0n ? 'above' : 'below';
  const trend = risingWeeks > 0 ? `has risen for ${risingWeeks} week${risingWeeks === 1 ? '' : 's'}` : 'is not rising';
  return { signal, label, avg200Micros: avg, aboveBps, risingWeeks, text: `${absPct}% ${side} the 200-day average, which ${trend}.` };
}
