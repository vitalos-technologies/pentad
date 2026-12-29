// Formatting shared by every screen (APP-008) and two small portfolio sums the mockup depends on.

const MINUS = '\u2212';

/** Cents to "$102,420.00", or "$102,420" with `whole`. Negative amounts use a true minus sign. */
export function money(cents: bigint, whole = false): string {
  const neg = cents < 0n;
  const abs = neg ? -cents : cents;
  const units = whole ? (abs + 50n) / 100n : abs / 100n;
  const grouped = units.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const tail = whole ? '' : `.${(abs % 100n).toString().padStart(2, '0')}`;
  return `${neg ? MINUS : ''}$${grouped}${tail}`;
}

/** Basis points to "+2.42%" / "−2.9%" with `dp` decimals (1 or 2), half away from zero. */
export function signedPct(bps: bigint, dp: 1 | 2): string {
  const abs = bps < 0n ? -bps : bps;
  const v = dp === 2 ? abs : (abs + 5n) / 10n;
  const div = dp === 2 ? 100n : 10n;
  const sign = bps > 0n ? '+' : bps < 0n ? MINUS : '';
  return `${sign}${v / div}.${(v % div).toString().padStart(dp, '0')}%`;
}

/** A position's share of the portfolio as "7.66%". */
export function weightPct(partCents: bigint, wholeCents: bigint): string {
  const hundredths = (partCents * 10_000n + wholeCents / 2n) / wholeCents; // hundredths of a percent, half up
  return `${hundredths / 100n}.${(hundredths % 100n).toString().padStart(2, '0')}%`;
}

/** Whole-percent shares that always sum to 100 (largest remainder), for the investment mix (APP-104). */
export function mixPercents(valuesCents: bigint[]): number[] {
  const total = valuesCents.reduce((a, b) => a + b, 0n);
  if (total === 0n) return valuesCents.map(() => 0);
  const floors = valuesCents.map(v => Number((v * 100n) / total));
  const remainders = valuesCents.map((v, idx) => ({ idx, r: (v * 100n) % total }));
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  remainders.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.idx - b.idx));
  for (const { idx } of remainders) {
    if (left <= 0) break;
    floors[idx]! += 1;
    left -= 1;
  }
  return floors;
}

/** Points ahead of the benchmark as "+1.32 pts". */
export function pointsAhead(pentadBps: bigint, benchmarkBps: bigint): string {
  const d = pentadBps - benchmarkBps;
  const abs = d < 0n ? -d : d;
  return `${d < 0n ? MINUS : '+'}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')} pts`;
}
