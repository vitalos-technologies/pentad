// SEC-014: the recovery code can be copied to paper and typed back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readCode, writeCode } from '../src/recovery-code.ts';

test('a code is 26 characters in groups of four, and every bit of it counts', () => {
  assert.equal(writeCode(new Uint8Array(16)), '0000-0000-0000-0000-0000-0000-00');
  assert.equal(writeCode(new Uint8Array(16).fill(255)), '7ZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZZZ-ZZ');
  const bytes = randomBytes(16), codes = new Set([writeCode(bytes)]);
  for (let bit = 0; bit < 128; bit++) { const other = Buffer.from(bytes); other[bit >> 3]! ^= 1 << (bit & 7); codes.add(writeCode(other)); }
  assert.equal(codes.size, 129);
  assert.throws(() => writeCode(new Uint8Array(15)), RangeError);
});

test('typed back in any way a person would, it is the same code; anything else is none', () => {
  const code = '7ZZ1-0ABC-DEFG-HJKM-NPQR-STVW-X1', plain = code.replaceAll('-', '');
  for (const typed of [code, plain, code.toLowerCase(), ` ${code.replaceAll('-', ' ')}\n`, code.replaceAll('-', '–'), code.replace('0', 'O'), code.replace('0', 'o'), code.replaceAll('1', 'l'), code.replaceAll('1', 'I')]) assert.equal(readCode(typed), plain, typed);
  for (const typed of ['', plain.slice(1), `${plain}0`, plain.replace('A', 'U'), plain.replace('A', '*'), plain.replace('A', 'é')]) assert.equal(readCode(typed), null, typed);
});
