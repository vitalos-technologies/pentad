// ULIDs: 48 bits of time, then 80 random bits, in Crockford's base 32 (docs/46-database.md section 1).
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export function ulid(ms: number): string {
  let time = '';
  for (let n = ms, k = 0; k < 10; k++, n = Math.floor(n / 32)) time = ALPHABET.charAt(n % 32) + time;
  return time + Array.from(crypto.getRandomValues(new Uint8Array(16)), b => ALPHABET.charAt(b % 32)).join('');
}
