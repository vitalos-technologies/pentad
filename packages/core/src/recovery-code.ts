// The recovery code on the Owner's paper (ADR-018, section 2): 128 random bits, written so that a person can copy it. Crockford's
// base 32 has no I, L, O or U, so nothing on the paper can be read as something else.
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const LENGTH = 26;

/** Sixteen random bytes as the Owner sees them: 26 characters, in groups of four. */
export function writeCode(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new RangeError('a recovery code is made of 16 bytes');
  let n = bytes.reduce((all, b) => (all << 8n) | BigInt(b), 0n), text = '';
  for (let i = 0; i < LENGTH; i++, n >>= 5n) text = LETTERS[Number(n & 31n)]! + text;
  return text.match(/.{1,4}/g)!.join('-');
}

/** What the Owner typed, read kindly: small letters, spaces, dashes, O for 0 and I or L for 1 are all right. Null when it cannot be a code. */
export function readCode(typed: string): string | null {
  const text = typed.toUpperCase().replace(/[\s\p{Pd}]/gu, '').replaceAll('O', '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{26}$/.test(text) ? text : null;
}
