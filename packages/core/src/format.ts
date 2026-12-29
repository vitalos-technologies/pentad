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

/** Cents to "+$440.80", "−$93.00" or "$0.00": a gain or a loss, never a balance. */
export const signedMoney = (cents: bigint): string => `${cents > 0n ? '+' : ''}${money(cents)}`;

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

/** A decimal price as text ("412.6") to "$412.60": at least two decimals, never fewer than it was given. */
export function price(decimal: string): string {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(decimal);
  if (!m) throw new Error('not a decimal price');
  return `$${m[1]!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${(m[2] ?? '').padEnd(2, '0')}`;
}

/** Basis points as a plain weight: "4%", "4.5%". */
export function plainPct(bps: bigint): string {
  const text = `${bps / 100n}.${(bps % 100n).toString().padStart(2, '0')}`;
  return `${text.replace(/\.?0+$/, '') || '0'}%`;
}

const london = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', ...options });
const CLOCK = london({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const WEEKDAY = london({ weekday: 'long' });
const PARTS = london({ day: 'numeric', month: 'short', year: 'numeric' });
const dateParts = (iso: string): { day: string; month: string; year: string } => {
  const p = Object.fromEntries(PARTS.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return { day: p.day!, month: p.month!.slice(0, 3), year: p.year! };
};

/** UTC time to the UK clock: "21:42". */
export const ukClock = (iso: string): string => CLOCK.format(new Date(iso));

/** UTC time to its UK day: "28 Dec". With `asOf`, "28 Dec 2025" when the year is not the year of `asOf`. */
export function ukDay(iso: string, asOf?: string): string {
  const { day, month, year } = dateParts(iso);
  return `${day} ${month}${asOf === undefined || year === dateParts(asOf).year ? '' : ` ${year}`}`;
}

/** UTC time to its UK day in full: "Tuesday, 12 Jan". */
export const ukLongDay = (iso: string): string => `${WEEKDAY.format(new Date(iso))}, ${ukDay(iso)}`;

/** UTC time to "Today, 21:42", "28 Dec, 21:42", or "28 Dec 2026, 21:42" when the year is not the year of `asOf`. */
export function ukWhen(iso: string, asOf: string): string {
  const d = dateParts(iso), now = dateParts(asOf);
  const sameYear = d.year === now.year;
  const day = sameYear && d.month === now.month && d.day === now.day ? 'Today' : `${d.day} ${d.month}${sameYear ? '' : ` ${d.year}`}`;
  return `${day}, ${ukClock(iso)}`;
}
