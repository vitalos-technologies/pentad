import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { CENT, SHARE_PRICE_STEPS, costCents, isLeftover, isOnPriceStep, orderTerms, planBuy, roundPrice, sellQty, singleStep, stopPrice, type BuyInput } from '../src/sizing.ts';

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
  // At the threshold itself the higher step counts.
  const steps = { high: d('0.3'), low: d('0.01'), threshold: d('1') };
  assert.deepEqual([isOnPriceStep(d('0.99'), steps), isOnPriceStep(d('1'), steps), isOnPriceStep(d('1.2'), steps)], [true, false, true]);
});

test('an exact product is rounded once, half up, even on the smallest step', () => {
  const finest = singleStep(1n);
  // 8% below 0.00001234 is 0.0000113528: half up is 11,353 units, and cutting it first would give 11,352.
  assert.equal(stopPrice(d('0.00001234'), 800n, finest), 11_353n);
  assert.equal(stopPrice(12_500n, 800n, finest), 11_500n); // exact
  assert.equal(roundPrice(5n, finest, 10n), 1n); // a half
  assert.equal(roundPrice(4n, finest, 10n), 0n);
  assert.equal(roundPrice(14n, singleStep(3n), 10n), 0n); // 1.4 on a step of 3
  assert.equal(roundPrice(15n, singleStep(3n), 10n), 3n); // 1.5
  // 0.00001234 plus 35 basis points is 12,383.19 units.
  assert.equal(planBuy({ ...BASE, referencePrice: d('0.00001234'), qtyStep: ONE, priceSteps: finest }).limitPrice, 12_383n);
  assert.equal(planBuy({ ...BASE, referencePrice: d('0.00001230'), qtyStep: ONE, priceSteps: finest }).limitPrice, 12_343n); // 12,343.05
  assert.equal(planBuy({ ...BASE, referencePrice: 100n, limitBufferBps: 50n, qtyStep: ONE, priceSteps: finest }).limitPrice, 101n); // 100.5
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

test('a coin buy is sized from its own limit: the reference plus 1%, on its own step (ADR-015)', () => {
  // The mockup's ORBT at $57.30, with a $4,000 notional: 57.873 on a $0.01 step is $57.87, and 4,000 / 57.87 = 69.1204.
  const plan = planBuy({ ...BASE, referencePrice: d('57.30'), limitBufferBps: 100n, qtyStep: d('0.0001'), priceSteps: singleStep(d('0.01')) });
  assert.deepEqual([plan.limitPrice, plan.qty, plan.maxCostCents, plan.stopPrice], [d('57.87'), d('69.1204'), 400_000n, d('52.72')]);
});

test('a share under $100 is priced to the cent', () => {
  const plan = planBuy({ ...BASE, referencePrice: d('50.01') });
  assert.deepEqual([plan.limitPrice, plan.stopPrice], [d('50.19'), d('46.01')]);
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
  // By our own words, each by itself: a division by zero further on is a RangeError too.
  for (const change of bad.slice(0, 4)) assert.throws(() => planBuy({ ...BASE, ...change }), /must be above zero/, Object.keys(change)[0]);
});

test('order terms (ENG-061)', () => {
  assert.deepEqual(orderTerms('buy', 'us_equity'), { type: 'limit', timeInForce: 'day' });
  assert.deepEqual(orderTerms('sell', 'us_equity'), { type: 'market', timeInForce: 'day' });
  assert.deepEqual(orderTerms('buy', 'crypto'), { type: 'limit', timeInForce: 'gtc' });
  assert.deepEqual(orderTerms('sell', 'crypto'), { type: 'market', timeInForce: 'gtc' });
});

test('a leftover is a coin worth less than the smallest order, and never $10 or more', () => {
  const at = (held: string, price: string, min: bigint, assetClass: 'crypto' | 'us_equity' = 'crypto'): boolean => isLeftover(d(held), assetClass, d(price), min);
  assert.equal(at('0.0999', '100', 1_000n), true); // $9.99
  assert.equal(at('0.099900001', '100', 1_000n), false); // a hair over $9.99 is rounded up to $10
  assert.equal(at('0.1', '100', 1_000n), false);
  assert.equal(at('0.000000001', '100', 1n), false); // rounded up to a cent, which is not under a cent
  assert.equal(at('0.000000001', '100', 1_000n), true);
  assert.equal(at('0.000000001', '100', 1_001n), false); // a smallest order above $10 is a wrong setting: nothing is a leftover
  assert.equal(at('0.000000001', '100', 1_000n, 'us_equity'), false);
  for (const [held, price] of [['0', '100'], ['0.01', '0']] as const) assert.equal(at(held, price, 1_000n), false);
  assert.equal(isLeftover(-1n, 'crypto', d('100'), 1_000n), false);
  assert.equal(isLeftover(1n, 'crypto', null, 1_000n), false); // no fresh price: a holding
  assert.equal(isLeftover(1n, 'crypto', d('100'), null), false);
});

test('a coin sale never sells more than is held, and leaves less than one step', () => {
  let seed = 11; // a fixed sequence, so a failure repeats
  const pick = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
  let odd = 0;
  for (let k = 0; k < 5000; k++) {
    const step = 10n ** BigInt(pick(10));
    const held = BigInt(pick(2_000_000_000)) * BigInt(1 + pick(50));
    const price = BigInt(1 + pick(2_000_000_000)) * BigInt(1 + pick(50));
    const sold = sellQty(held, 'crypto', step);
    const left = held - sold;
    assert.ok(sold >= 0n && sold <= held && sold % step === 0n && left < step);
    if (left > 0n) odd++;
    assert.ok(costCents(left, price) <= costCents(step, price));
  }
  assert.ok(odd > 1000);
  assert.equal(sellQty(d('1.000000001'), 'us_equity', d('0.001')), d('1.000000001')); // a share is sold exactly
});
