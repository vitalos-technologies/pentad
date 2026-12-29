import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { precheck, type PrecheckInput, type PrecheckKey } from '../src/prechecks.ts';
import { SHARE_PRICE_STEPS, costCents, singleStep } from '../src/sizing.ts';

const SANITY = 200n;
// 79.721 shares at a $50.18 limit cost $4,000.40 at most (4,000.39978, rounded up).
const BUY: PrecheckInput = {
  stage: 'propose', side: 'buy', assetClass: 'us_equity', inUniverse: true, tradable: true, fractionable: true, priceFresh: true,
  limitPrice: d('50.18'), priceCap: d('50.18'), lastTradePrice: null, priceSteps: SHARE_PRICE_STEPS, qty: d('79.721'), qtyStep: d('0.001'), heldQty: 0n,
  maxCostCents: 400_040n, sellValueCents: null, minOrderValueCents: 100n, availableCashCents: 1_000_000n, hasOpenOrder: false, accountMode: 'paper', tradingMode: 'paper',
};
/** 10 shares about to be sent at this limit, with the last trade at $100. */
const at = (price: string) => ({ limitPrice: d(price), priceCap: d(price), qty: 10n * ONE, maxCostCents: costCents(10n * ONE, d(price)) });
const SEND: PrecheckInput = { ...BUY, stage: 'send', ...at('102'), lastTradePrice: d('100') };
const SELL: PrecheckInput = { ...BUY, side: 'sell', limitPrice: null, priceCap: null, heldQty: BUY.qty, maxCostCents: null, sellValueCents: 400_040n, availableCashCents: null, qtyStep: null };
// 0.0423 of a coin with its cost worked out at $94,560.10: $3,999.90 (3,999.89223, rounded up).
const COIN: PrecheckInput = { ...BUY, assetClass: 'crypto', limitPrice: null, priceCap: d('94560.1'), fractionable: null, qty: d('0.0423'), qtyStep: d('0.0001'), maxCostCents: 399_990n };
const COIN_SEND: PrecheckInput = { ...COIN, stage: 'send', lastTradePrice: d('94560.1') };

type Case = [name: string, base: PrecheckInput, change: { [K in keyof PrecheckInput]?: unknown }, fails: PrecheckKey[]];
const CASES: Case[] = [
  ['a clean share buy', BUY, {}, []],
  ['a clean share sell', SELL, {}, []],
  ['a clean coin buy', COIN, {}, []],
  ['not in the universe', BUY, { inUniverse: false }, ['universe']],
  ['universe unknown', BUY, { inUniverse: null }, ['universe']],
  ['not tradable', BUY, { tradable: false }, ['tradable']],
  ['tradable unknown', BUY, { tradable: undefined }, ['tradable']],
  ['a fraction of a name with none', BUY, { fractionable: false }, ['fractionable']],
  ['whole shares of a name with no fractions', BUY, { fractionable: false, qty: 79n * ONE, maxCostCents: 396_422n }, []],
  ['a fraction, fractionable unknown', BUY, { fractionable: null }, ['fractionable']],
  ['a stale price', BUY, { priceFresh: false }, ['fresh_price']],
  ['freshness unknown', BUY, { priceFresh: null }, ['fresh_price']],
  ['limit 2% above the last trade', SEND, {}, []],
  ['limit one step more than 2% above', SEND, at('102.1'), ['price_near_last']],
  ['limit 2% below the last trade', SEND, at('98'), []],
  ['limit one step more than 2% below', SEND, at('97.99'), ['price_near_last']],
  ['last trade unknown when sending', SEND, { lastTradePrice: null }, ['price_near_last']],
  ['last trade far away, but only proposing', BUY, { lastTradePrice: d('10') }, []],
  ['an unknown stage is treated as sending', BUY, { stage: undefined }, ['price_near_last']],
  ['a market sell when sending needs no last trade', SELL, { stage: 'send' }, []],
  ['a coin\'s market order at its price cap', COIN_SEND, {}, []],
  ['a coin whose price has risen 2% above its cap is refused', COIN_SEND, { lastTradePrice: d('96500') }, ['price_near_last']],
  ['a coin whose last trade is double its cap', COIN_SEND, { lastTradePrice: d('189120.2') }, ['price_near_last']],
  ['a coin buy with no price cap', COIN_SEND, { priceCap: null }, ['price_near_last', 'maximum_cost', 'cash', 'minimum_value']],
  ['a coin buy with no price cap, only proposing', COIN, { priceCap: null }, ['maximum_cost', 'cash', 'minimum_value']],
  ['a coin sent as a limit order at its cap', COIN_SEND, { limitPrice: d('94560.1'), priceSteps: singleStep(d('0.1')) }, []],
  ['a coin sent as a limit order away from its cap', COIN_SEND, { limitPrice: d('94560.2'), priceSteps: singleStep(d('0.1')) }, ['price_step']],
  ['a share limit that is not the price its cost was worked out at', BUY, { limitPrice: d('50.19') }, ['price_step']],
  ['ten times the quantity with the cost left as it was', SEND, { qty: d('98.95'), limitPrice: d('414'), priceCap: d('414'), lastTradePrice: d('412.6'), maxCostCents: 409_653n, availableCashCents: 9_999_999n }, ['maximum_cost']],
  ['a stated cost one cent low', BUY, { maxCostCents: 400_039n }, ['maximum_cost']],
  ['a stated cost one cent high', BUY, { maxCostCents: 400_041n }, ['maximum_cost']],
  ['no stated cost', BUY, { maxCostCents: null }, ['maximum_cost']],
  ['cash exactly covers the cost', BUY, { availableCashCents: 400_040n }, []],
  ['cash one cent short', BUY, { availableCashCents: 400_039n }, ['cash']],
  ['cash unknown', BUY, { availableCashCents: null }, ['cash']],
  ['an open order', BUY, { hasOpenOrder: true }, ['open_order']],
  ['open orders unknown', SELL, { hasOpenOrder: null }, ['open_order']],
  ['a buy of a name already held', BUY, { heldQty: 1n }, ['holding']],
  ['a buy with the holding unknown', BUY, { heldQty: null }, ['holding']],
  ['a sell of part of a position', SELL, { heldQty: BUY.qty! + 1n }, ['holding']],
  ['a sell of more than is held', SELL, { heldQty: BUY.qty! - 1n }, ['holding']],
  ['a sell of nothing', SELL, { heldQty: 0n, qty: 0n }, ['holding', 'quantity_step']],
  ['a whole position that is off the step can still be sold', SELL, { heldQty: d('1.000000001'), qty: d('1.000000001') }, []],
  ['a quantity off its step', BUY, { qty: d('79.7215'), maxCostCents: 400_043n }, ['quantity_step']],
  ['a quantity of zero', BUY, { qty: 0n }, ['quantity_step', 'maximum_cost', 'cash', 'minimum_value']],
  ['a quantity of one step', BUY, { qty: d('0.001'), maxCostCents: 6n, minOrderValueCents: 6n }, []],
  ['no quantity step', BUY, { qtyStep: 0n }, ['quantity_step']],
  ['a limit off its step', BUY, { limitPrice: d('50.185'), priceCap: d('50.185'), maxCostCents: 400_080n }, ['price_step']],
  ['a share buy with no limit', BUY, { limitPrice: null }, ['price_step']],
  ['a limit of zero', BUY, { limitPrice: 0n }, ['price_step']],
  ['no price step', BUY, { priceSteps: null }, ['price_step']],
  ['a price step of zero', BUY, { priceSteps: singleStep(0n) }, ['price_step']],
  ['the minimum order value exactly', BUY, { minOrderValueCents: 400_040n }, []],
  ['one cent under the minimum', BUY, { minOrderValueCents: 400_041n }, ['minimum_value']],
  ['minimum unknown', SELL, { minOrderValueCents: null }, ['minimum_value']],
  ['a sell under the minimum', SELL, { minOrderValueCents: 400_041n }, ['minimum_value']],
  ['a sell of unknown value', SELL, { sellValueCents: null }, ['minimum_value']],
  ['a live account in paper mode', BUY, { accountMode: 'live' }, ['account']],
  ['a paper account in live mode', BUY, { tradingMode: 'live' }, ['account']],
  ['account kind unknown', BUY, { accountMode: null }, ['account']],
  ['both kinds unknown do not match', BUY, { accountMode: null, tradingMode: null }, ['account']],
];

for (const [name, base, change, fails] of CASES) {
  test(`pre-check: ${name}`, () => {
    const r = precheck({ ...base, ...change } as PrecheckInput, SANITY);
    assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.key).sort(), [...fails].sort());
    assert.equal(r.ok, fails.length === 0);
    assert.equal(r.reasons.length, fails.length);
    assert.equal(r.checks.length, 13); // passed checks are stored too
  });
}

test('nothing at all is refused, without throwing', () => {
  assert.equal(precheck({} as PrecheckInput, SANITY).ok, false);
  assert.equal(precheck(SEND, undefined as unknown as bigint).ok, false);
});
