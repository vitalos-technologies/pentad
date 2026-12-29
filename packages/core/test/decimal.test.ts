import test from 'node:test';
import assert from 'node:assert/strict';
import { formatDecimal, parseDecimal } from '../src/decimal.ts';

test('decimal text to units of 1e-9 and back', () => {
  const cases: [string, bigint, string][] = [
    ['0', 0n, '0'],
    ['-0', 0n, '0'],
    ['412.60', 412_600_000_000n, '412.6'],
    ['100', 100_000_000_000n, '100'],
    ['0.000000001', 1n, '0.000000001'],
    ['-0.5', -500_000_000n, '-0.5'],
    ['0.00001234', 12_340n, '0.00001234'],
    ['1.2e-6', 1_200n, '0.0000012'],
    ['1.5E+3', 1_500_000_000_000n, '1500'],
    ['1.0000000000', 1_000_000_000n, '1'], // ten decimals, but nothing is lost
    ['90071992547409.931', 90_071_992_547_409_931_000_000n, '90071992547409.931'], // past what a float holds
  ];
  for (const [text, units, back] of cases) {
    assert.equal(parseDecimal(text), units, text);
    assert.equal(formatDecimal(units), back, text);
  }
});

test('a tenth decimal is refused, or rounded half away from zero when asked', () => {
  for (const text of ['0.0000000015', '1e-10', '-0.0000000014']) assert.throws(() => parseDecimal(text), RangeError, text);
  assert.equal(parseDecimal('0.0000000014', 'round'), 1n);
  assert.equal(parseDecimal('0.0000000015', 'round'), 2n);
  assert.equal(parseDecimal('-0.0000000014', 'round'), -1n);
  assert.equal(parseDecimal('-0.0000000015', 'round'), -2n);
});

test('anything that is not a plain decimal is refused', () => {
  for (const text of ['', ' 1', '1 ', '1,000', '.5', '5.', '+1', '$1', 'NaN', 'Infinity', '0x10', '1e', '1e9999', '--1', '1\n']) {
    assert.throws(() => parseDecimal(text), RangeError, JSON.stringify(text));
  }
});
