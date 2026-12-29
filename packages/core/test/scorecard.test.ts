import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { basketValueCents, equalBasket, maxDrawdownBps, sinceStartBps, valueCents } from '../src/scorecard.ts';

test('since start', () => {
  const cases: [bigint, bigint, bigint][] = [[110n, 100n, 1000n], [90n, 100n, -1000n], [100n, 100n, 0n], [0n, 100n, -10_000n], [20_001n, 20_000n, 1n], [19_999n, 20_000n, -1n]];
  for (const [now, start, bps] of cases) assert.equal(sinceStartBps(now, start), bps, `${now} from ${start}`);
  for (const [now, start] of [[100n, 0n], [-1n, 100n], [0n, 0n]] as const) assert.throws(() => sinceStartBps(now, start), RangeError);
});

test('max drawdown, worked by hand', () => {
  const cases: [bigint[], bigint][] = [
    [[], 0n], [[100n], 0n], [[100n, 110n, 120n], 0n],
    [[100n, 90n], -1000n],
    [[100n, 90n, 200n, 150n, 210n], -2500n], // the later, deeper fall
    [[200n, 100n, 300n, 200n], -5000n], // the earlier one; the later falls as far in money but less in share
    [[100n, 80n, 90n, 79n], -2100n], // measured from the peak, not from the last bounce
    [[100n, 0n], -10_000n],
    [[0n, 100n, 50n], -5000n],
    [[20_000n, 19_999n], -1n], // half a basis point rounds away from zero
  ];
  for (const [values, bps] of cases) assert.equal(maxDrawdownBps(values), bps, values.join(' '));
  assert.throws(() => maxDrawdownBps([100n, -1n]), RangeError);
});

test('the benchmark basket starts at exactly its cash and is never touched (SCR-001)', () => {
  const members = [{ symbol: 'A', price: d('3') }, { symbol: 'B', price: d('412.6') }, { symbol: 'C', price: d('0.00001234') }];
  const basket = equalBasket(10_000_000n, members);
  const prices = new Map(members.map(m => [m.symbol, m.price]));
  assert.equal(basketValueCents(basket, prices), 10_000_000n);
  assert.ok(basket.cashCents >= 0n && basket.cashCents < 3n, String(basket.cashCents));
  for (const { symbol, qty } of basket.lines) assert.ok(valueCents([{ symbol, qty }], prices) <= 3_333_333n);
  // One of three equal parts doubles: the whole gains a third.
  assert.equal(basketValueCents(basket, new Map([...prices, ['A', d('6')]])), 13_333_333n);
});

test('two equal parts, worked by hand', () => {
  const basket = equalBasket(10_000n, [{ symbol: 'A', price: 10n * ONE }, { symbol: 'B', price: 25n * ONE }]);
  assert.deepEqual(basket, { lines: [{ symbol: 'A', qty: 5n * ONE }, { symbol: 'B', qty: 2n * ONE }], cashCents: 0n });
  assert.equal(basketValueCents(basket, new Map([['A', 11n * ONE], ['B', 20n * ONE]])), 9_500n);
});

test('values are summed exactly and rounded once', () => {
  const half = { symbol: 'A', qty: d('0.005') };
  const prices = new Map([['A', ONE]]);
  assert.equal(valueCents([half], prices), 1n); // half a cent
  assert.equal(valueCents([half, half], prices), 1n); // one cent, not two
  assert.equal(valueCents([{ symbol: 'A', qty: d('0.004999999') }], prices), 0n);
  assert.equal(valueCents([], prices), 0n);
});

test('a basket with something missing is refused', () => {
  const a = { symbol: 'A', price: ONE };
  assert.throws(() => equalBasket(0n, [a]), RangeError);
  assert.throws(() => equalBasket(100n, []), RangeError);
  assert.throws(() => equalBasket(100n, [a, a]), /twice/);
  assert.throws(() => equalBasket(100n, [{ symbol: 'A', price: 0n }]), /no price for A/);
  const basket = equalBasket(100n, [a]);
  assert.throws(() => basketValueCents(basket, new Map()), /no price for A/);
  assert.throws(() => basketValueCents(basket, new Map([['A', 0n]])), /no price for A/);
});
