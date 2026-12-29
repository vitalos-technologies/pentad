// Prices and quantities are decimal text in the database and BigInt units of 1e-9 in the rules (docs/46-database.md
// section 1). Nothing here goes through a floating-point number.

export const DECIMAL_SCALE = 9;
/** One dollar, share or coin, in units of 1e-9. */
export const ONE = 1_000_000_000n;

/**
 * Decimal text to units of 1e-9. Accepts an exponent ("1.2e-6"), because that is how JavaScript prints small numbers.
 * More than nine decimals is an error unless `excess` is 'round' (half away from zero).
 */
export function parseDecimal(text: string, excess: 'reject' | 'round' = 'reject'): bigint {
  const m = /^(-?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d{1,3}))?$/.exec(text);
  if (!m) throw new RangeError(`not a decimal: ${JSON.stringify(text)}`);
  const [, sign, whole, fraction = '', exponent = '0'] = m;
  const digits = BigInt(whole! + fraction);
  const shift = DECIMAL_SCALE + Number(exponent) - fraction.length;
  let units: bigint;
  if (shift >= 0) {
    units = digits * 10n ** BigInt(shift);
  } else {
    const div = 10n ** BigInt(-shift);
    if (excess === 'reject' && digits % div !== 0n) throw new RangeError(`more than ${DECIMAL_SCALE} decimals: ${text}`);
    units = (digits + div / 2n) / div;
  }
  return sign ? -units : units;
}

/** Units of 1e-9 to plain decimal text with no trailing zeros: 412600000000n is "412.6". */
export function formatDecimal(units: bigint): string {
  const abs = units < 0n ? -units : units;
  const fraction = (abs % ONE).toString().padStart(DECIMAL_SCALE, '0').replace(/0+$/, '');
  return `${units < 0n ? '-' : ''}${abs / ONE}${fraction ? `.${fraction}` : ''}`;
}
