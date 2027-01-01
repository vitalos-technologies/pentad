// Formatting shared by every screen (APP-008) and two small portfolio sums the mockup depends on.
import { londonDate } from './days.ts';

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

/** A quantity as text ("9000", "9.895") with separators: "9,000", "9.895". */
export const grouped = (decimal: string): string => decimal.replace(/\d+/, whole => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ','));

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

/** How many UK days after that of `asOf` a moment is: 0 today, 1 tomorrow. Counted on the calendar, so the two days a year that are not 24 hours long count as one. */
export const ukDaysAhead = (iso: string, asOf: string): number => (Date.parse(londonDate(iso)) - Date.parse(londonDate(asOf))) / 86_400_000;

/** When a US session opens, by the UK clock: "14:30 UK" today or tomorrow, "Mon 14:30 UK" on any other day. */
export const ukSession = (iso: string, asOf: string): string => `${[0, 1].includes(ukDaysAhead(iso, asOf)) ? '' : `${WEEKDAY.format(new Date(iso)).slice(0, 3)} `}${ukClock(iso)} UK`;

/** UTC time to its UK day in full: "Tuesday, 12 Jan". */
export const ukLongDay = (iso: string): string => `${WEEKDAY.format(new Date(iso))}, ${ukDay(iso)}`;

/** UTC time to "Today, 21:42", "28 Dec, 21:42", or "28 Dec 2026, 21:42" when the year is not the year of `asOf`. */
export function ukWhen(iso: string, asOf: string): string {
  const d = dateParts(iso), now = dateParts(asOf);
  const sameYear = d.year === now.year;
  const day = sameYear && d.month === now.month && d.day === now.day ? 'Today' : `${d.day} ${d.month}${sameYear ? '' : ` ${d.year}`}`;
  return `${day}, ${ukClock(iso)}`;
}

/** How often something was right, in whole percent, half up. Null while there is nothing final. The one calculation for Scorecard, Performance breakdown and the weekly report. */
export const rightPct = (right: number, final: number): number | null => (final === 0 ? null : Math.floor((right * 200 + final) / (final * 2)));
