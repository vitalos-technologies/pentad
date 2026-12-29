import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { CENT, SHARE_PRICE_STEPS, costCents, isOnPriceStep, orderTerms, planBuy, roundPrice, singleStep, stopPrice, type BuyInput } from '../src/sizing.ts';

const BASE: BuyInput = {
  portfolioValueCents: 10_000_000n, weightBps: 400n, referencePrice: d('50'), limitBufferBps: 35n, stopLossBps: 800n,
  qtyStep: d('0.001'), priceSteps: SHARE_PRICE_STEPS,
};

test('share prices round half up to $0.01 below $100 and $0.10 from $100', () => {
  const cases: [string, string][] = [
    ['50.004999999', '50'], ['50.005', '50.01'],
    ['99.994', '99.99'], ['99.995', '100'], ['99.999999999', '100'],
    ['100', '100'], ['100.049999999', '100'], ['100.05', '100.1'],
    ['0.004999999', '0'], ['0.005', '0.01'],
  ];
  for (const [price, rounded] of cases) assert.equal(roundPrice(d(price), SHARE_PRICE_STEPS), d(rounded), price);
});

test('a price is on its step or it is not', () => {
  const cases: [string, boolean][] = [
    ['99.99', true], ['99.995', false], ['100', true], ['100.1', true], ['100.05', false], ['0', false], ['-1', false],
  ];
  for (const [price, on] of cases) assert.equal(isOnPriceStep(d(price), SHARE_PRICE_STEPS), on, price);
  assert.throws(() => roundPrice(ONE, singleStep(0n)), /step/);
});

test('coins use the asset\'s own steps', () => {
  // With the shares' $0.01 the stop on a $0.12 coin would be $0.11, and on a very small coin zero.
  assert.equal(stopPrice(d('0.12'), 800n, singleStep(d('0.0001'))), d('0.1104'));
  assert.equal(stopPrice(d('0.00001234'), 800n, singleStep(d('0.00000001'))), d('0.00001135'));
  assert.equal(stopPrice(d('0.00001234'), 800n, SHARE_PRICE_STEPS), 0n); // the gate blocks this
  const plan = planBuy({ ...BASE, referencePrice: d('0.00001234'), qtyStep: d('1'), priceSteps: singleStep(d('0.00000001')) });
  assert.equal(plan.limitPrice, d('0.00001238'));
  assert.equal(plan.qty, d('323101777')); // 4,000 / 0.00001238 = 323,101,777.06
  assert.equal(plan.maxCostCents, 400_000n);
});

test('cost rounds up to the cent, never down', () => {
  const cases: [string, string, bigint][] = [
    ['1', '10', 1000n],
    ['1', '10.000000001', 1001n],
    ['0.001', '10', 1n],
    ['0.001', '10.01', 2n],
    ['0', '10', 0n],
  ];
  for (const [qty, price, cents] of cases) assert.equal(costCents(d(qty), d(price)), cents, `${qty} at ${price}`);
});

test('a plan never costs more than its notional, and one more step would', () => {
  for (const price of ['0.37', '7.77', '23.75', '99.99', '100', '412.6', '7031.4']) {
    for (const portfolioValueCents of [250_013n, 10_242_000n, 98_765_432_199n]) {
      const i = { ...BASE, referencePrice: d(price), portfolioValueCents };
      const p = planBuy(i);
      assert.equal(p.notionalCents, (portfolioValueCents * 400n) / 10_000n);
      assert.ok(p.maxCostCents <= p.notionalCents, price);
      assert.ok(p.qty % i.qtyStep === 0n && isOnPriceStep(p.limitPrice, SHARE_PRICE_STEPS), price);
      assert.ok((p.qty + i.qtyStep) * p.limitPrice > p.notionalCents * CENT * ONE, price);
    }
  }
});

test('a notional too small for one step buys nothing', () => {
  const at = (portfolioValueCents: bigint) => planBuy({ ...BASE, portfolioValueCents, referencePrice: d('100'), limitBufferBps: 0n, qtyStep: ONE });
  assert.equal(at(250_000n).qty, ONE); // 4% is $100.00
  const none = at(249_999n); // $99.99
  assert.deepEqual([none.qty, none.maxCostCents], [0n, 0n]);
});

test('bad sizing input is refused', () => {
  const bad: Partial<BuyInput>[] = [
    { portfolioValueCents: 0n }, { weightBps: 0n }, { referencePrice: 0n }, { qtyStep: 0n }, { limitBufferBps: -1n },
    { stopLossBps: 0n }, { stopLossBps: 10_000n }, { referencePrice: d('0.00001234') },
  ];
  for (const change of bad) assert.throws(() => planBuy({ ...BASE, ...change }), RangeError, Object.keys(change)[0]);
});

test('order terms (ENG-061)', () => {
  assert.deepEqual(orderTerms('buy', 'us_equity'), { type: 'limit', timeInForce: 'day' });
  assert.deepEqual(orderTerms('sell', 'us_equity'), { type: 'market', timeInForce: 'day' });
  assert.deepEqual(orderTerms('buy', 'crypto'), { type: 'market', timeInForce: 'gtc' });
  assert.deepEqual(orderTerms('sell', 'crypto'), { type: 'market', timeInForce: 'gtc' });
});
