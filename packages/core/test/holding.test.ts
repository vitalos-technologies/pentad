import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDecimal as d } from '../src/decimal.ts';
import { costOf, type Fill } from '../src/holding.ts';

const fill = (side: 'buy' | 'sell', qty: string, cents: number, at = 'day 1'): Fill => ({ side, qty: d(qty), cents: BigInt(cents), at });
const cost = (fills: Fill[], held: string, coin = false): [number, bigint, string] | null => { const c = costOf(fills, d(held), coin ? 'crypto' : 'us_equity'); return c && [Number(c.cents), c.average, c.since]; };

test("the mockup's Meridian: 40 shares for $7,400.00 cost $185.00 each", () => assert.deepEqual(cost([fill('buy', '40', 740_000)], '40'), [740_000, d('185'), 'day 1']));

test('two buys are averaged, and a sale takes its share of the cost', () => {
  assert.deepEqual(cost([fill('buy', '10', 100_000), fill('buy', '30', 420_000, 'day 2')], '40'), [520_000, d('130'), 'day 1']);
  assert.deepEqual(cost([fill('buy', '10', 100_000), fill('sell', '4', 90_000, 'day 2')], '6'), [60_000, d('100'), 'day 1']);
  assert.deepEqual(cost([fill('buy', '3', 10_000)], '3'), [10_000, d('33.33'), 'day 1']);
});

test('a holding that was sold and bought again starts again', () =>
  assert.deepEqual(cost([fill('buy', '10', 100_000), fill('sell', '10', 90_000, 'day 2'), fill('buy', '5', 60_000, 'day 3')], '5'), [60_000, d('120'), 'day 3']));

test('fills that do not add up to what is held give no cost: a split, a trade made elsewhere, nothing written down', () => {
  assert.equal(cost([fill('buy', '10', 100_000)], '20'), null);
  assert.equal(cost([fill('buy', '10', 100_000)], '9.99'), null);
  assert.equal(cost([fill('sell', '10', 100_000)], '1'), null);
  assert.equal(cost([], '5'), null);
  assert.equal(cost([fill('buy', '1', 100)], '0'), null);
  assert.equal(cost([fill('buy', '1', 100), fill('sell', '1', 100, 'day 2')], '0'), null); // they add up, and nothing is held
});

test("a coin's fee may come out of the coin; more than that is not a fee, and a cheap coin keeps its digits", () => {
  assert.deepEqual(cost([fill('buy', '2', 40_000)], '1.995', true), [40_000, d('200.5'), 'day 1']);
  assert.deepEqual(cost([fill('buy', '2', 40_000)], '1.98', true)?.[0], 40_000); // one percent, the most
  assert.equal(cost([fill('buy', '2', 40_000)], '1.979999999', true), null);
  assert.deepEqual(cost([fill('buy', '10000', 1234)], '10000', true), [1234, d('0.001234'), 'day 1']);
});
