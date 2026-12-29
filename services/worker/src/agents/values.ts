// Numbers as the Owner reads them (AGT-011). Exact until the last step; prices, amounts and counts are decimal text.
import { ONE, parseDecimal } from '@pentad/core/decimal';

const MINUS = '\u2212';
const abs = (n: bigint): bigint => (n < 0n ? -n : n);
const divide = (n: bigint, by: bigint): bigint => (n + by / 2n) / by; // half up, for n >= 0
const group = (n: bigint): string => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** A non-negative number of 10^-dp units, without trailing zeros. */
function plain(units: bigint, dp: number): string {
  const base = 10n ** BigInt(dp);
  const fraction = (units % base).toString().padStart(dp, '0').replace(/0+$/, '');
  return `${group(units / base)}${fraction && `.${fraction}`}`;
}

/** "1.24 billion", "850,000". */
function count(units: bigint): string {
  // Moves up a word only when the smaller one would round to a thousand: $999.99 million stays, $999,999,999 is $1 billion.
  for (const [name, power, reached] of [
    ['trillion', 12n, divide(units * 100n, ONE * 10n ** 9n) >= 100_000n],
    ['billion', 9n, divide(units * 100n, ONE * 10n ** 6n) >= 100_000n],
    ['million', 6n, divide(units, ONE) >= 1_000_000n],
  ] as const) if (reached) return `${plain(divide(units * 100n, ONE * 10n ** power), 2)} ${name}`;
  return units >= 1000n * ONE ? group(divide(units, ONE)) : plain(divide(units * 100n, ONE), 2);
}

/** An amount in units of 1e-9: "$1.24 billion", "−$310 million", "1.24 billion TWD". */
export function amount(units: bigint, currency = 'USD'): string {
  const sign = units < 0n ? MINUS : '';
  return currency === 'USD' ? `${sign}$${count(abs(units))}` : `${sign}${count(abs(units))} ${currency}`;
}

/** "$2.10": always two decimals. */
export function perShare(units: bigint, currency = 'USD'): string {
  const cents = divide(abs(units) * 100n, ONE);
  const text = `${group(cents / 100n)}.${(cents % 100n).toString().padStart(2, '0')}`;
  const sign = units < 0n && cents > 0n ? MINUS : '';
  return currency === 'USD' ? `${sign}$${text}` : `${sign}${text} ${currency}`;
}

export const quantity = (units: bigint): string => count(abs(units));

/** `part` / `whole` as a percentage with at most one decimal; `signed` puts a plus on a rise. */
export function percent(part: bigint, whole: bigint, signed: boolean): string {
  if (whole <= 0n) throw new RangeError('a percentage needs a whole above zero');
  const tenths = divide(abs(part) * 1000n, whole);
  const sign = tenths === 0n ? '' : part < 0n ? MINUS : signed ? '+' : '';
  return `${sign}${plain(tenths, 1)}%`;
}

/** A provider's own percentage text ("3.4182") to "+3.4%". */
export const givenPercent = (text: string): string => percent(parseDecimal(text, 'round'), 100n * ONE, true);
