import test from 'node:test';
import assert from 'node:assert/strict';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { precheck, type PrecheckInput, type PrecheckKey } from '../src/prechecks.ts';
import { SHARE_PRICE_STEPS, costCents, singleStep } from '../src/sizing.ts';

const SANITY = 200n;
// 79.721 shares at a $50.18 limit cost $4,000.40 at most (4,000.39978, rounded up).
const BUY: PrecheckInput = {
  stage: 'propose', side: 'buy', assetClass: 'us_equity', inUniverse: true, tradable: true, fractionable: true, priceFresh: true,
  limitPrice: d('50.18'), lastTradePrice: null, priceSteps: SHARE_PRICE_STEPS, qty: d('79.721'), qtyStep: d('0.001'), heldQty: 0n,
  maxCostCents: 400_040n, sellValueCents: null, paidPrice: null, minOrderValueCents: 100n, availableCashCents: 1_000_000n, hasOpenOrder: false, accountMode: 'paper', tradingMode: 'paper',
};
/** 10 shares about to be sent at this limit, with the last trade at $100. */
const at = (price: string) => ({ limitPrice: d(price), qty: 10n * ONE, maxCostCents: costCents(10n * ONE, d(price)) });
const SEND: PrecheckInput = { ...BUY, stage: 'send', ...at('102'), lastTradePrice: d('100') };
const SELL: PrecheckInput = { ...BUY, side: 'sell', limitPrice: null, heldQty: BUY.qty, maxCostCents: null, sellValueCents: 400_040n, availableCashCents: null, qtyStep: null };
// 0.0423 of a coin at a $94,560.10 limit: $3,999.90 at most (3,999.89223, rounded up).
const COIN: PrecheckInput = {
  ...BUY, assetClass: 'crypto', limitPrice: d('94560.1'), priceSteps: singleStep(d('0.1')), fractionable: null, qty: d('0.0423'),
  qtyStep: d('0.0001'), maxCostCents: 399_990n, paidPrice: d('94560.1'),
};
const COIN_SEND: PrecheckInput = { ...COIN, stage: 'send', lastTradePrice: d('94560.1') };

const COIN_SELL: PrecheckInput = { ...COIN, side: 'sell', limitPrice: null, qty: d('0.0423'), heldQty: d('0.042391'), maxCostCents: null, sellValueCents: 399_990n, availableCashCents: null };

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
  ['limit one step more than 2% above', SEND, at('102.1'), ['limit_near_last']],
  ['limit 2% below the last trade', SEND, at('98'), []],
  ['limit one step more than 2% below', SEND, at('97.99'), ['limit_near_last']],
  ['last trade unknown when sending', SEND, { lastTradePrice: null }, ['limit_near_last']],
  ['last trade far away, but only proposing', BUY, { lastTradePrice: d('10') }, []],
  ['an unknown stage is treated as sending', BUY, { stage: undefined }, ['limit_near_last']],
  ['a market sell when sending needs no last trade', SELL, { stage: 'send' }, []],
  ['a coin about to be sent at its limit', COIN_SEND, {}, []],
  ['a coin whose last trade is just over 2% above its limit', COIN_SEND, { lastTradePrice: d('96500') }, ['limit_near_last']],
  ['a coin whose last trade is double its limit', COIN_SEND, { lastTradePrice: d('189120.2') }, ['limit_near_last']],
  ['a coin buy with no limit', COIN_SEND, { limitPrice: null }, ['limit_near_last', 'price_step', 'maximum_cost', 'cash', 'minimum_value']],
  ['a coin buy with no limit, only proposing', COIN, { limitPrice: null }, ['price_step', 'maximum_cost', 'cash', 'minimum_value']],
  ['a coin limit off the coin\'s own step', COIN, { limitPrice: d('94560.11'), maxCostCents: 399_990n }, ['price_step']],
  ['a sell that carries a limit price', SELL, { limitPrice: d('50.18') }, ['price_step']],
  ['ten times the quantity with the cost left as it was', SEND, { qty: d('98.95'), limitPrice: d('414'), lastTradePrice: d('412.6'), maxCostCents: 409_653n, availableCashCents: 9_999_999n }, ['maximum_cost']],
  ['a stated cost one cent low', BUY, { maxCostCents: 400_039n }, ['maximum_cost']],
  ['a stated cost one cent high', BUY, { maxCostCents: 400_041n }, ['maximum_cost']],
  ['no stated cost', BUY, { maxCostCents: null }, ['maximum_cost']],
  ['cash exactly covers the cost', BUY, { availableCashCents: 400_040n }, []],
  ['cash one cent short', BUY, { availableCashCents: 400_039n }, ['cash']],
  ['cash unknown', BUY, { availableCashCents: null }, ['cash']],
  ['an open order', BUY, { hasOpenOrder: true }, ['open_order']],
  ['open orders unknown', SELL, { hasOpenOrder: null }, ['open_order']],
  ['a buy of a name already held', BUY, { heldQty: ONE }, ['holding']],
  ['a buy with the holding unknown', BUY, { heldQty: null }, ['holding']],
  ['a sell of part of a position', SELL, { heldQty: BUY.qty! + 1n }, ['holding']],
  ['a sell of more than is held', SELL, { heldQty: BUY.qty! - 1n }, ['holding']],
  ['a sell of nothing', SELL, { heldQty: 0n, qty: 0n }, ['holding', 'quantity_step']],
  ['a whole position that is off the step can still be sold', SELL, { heldQty: d('1.000000001'), qty: d('1.000000001') }, []],
  ['a coin sold down to its step', COIN_SELL, {}, []],
  ['a coin sold one step short', COIN_SELL, { qty: d('0.0422') }, ['holding']],
  ['a coin sold off its step, though it is all that is held', COIN_SELL, { qty: d('0.042391') }, ['holding']],
  ['a coin sold one step over', COIN_SELL, { qty: d('0.0424') }, ['holding']],
  ['a coin holding exactly on its step', COIN_SELL, { heldQty: d('0.0423') }, []],
  ['a coin holding smaller than one step', COIN_SELL, { heldQty: d('0.00009'), qty: 0n }, ['quantity_step']],
  ['a coin sale with its step unknown', COIN_SELL, { qtyStep: null }, ['holding']],
  // The limit is $94,560.10 and the smallest order $1: 0.000010469 is worth 98.996 cents, so 99, and 0.00001047 more than 99.
  ['a buy beside a leftover of a coin', COIN, { heldQty: d('0.000010469') }, []],
  ['a buy beside a coin holding worth the smallest order', COIN, { heldQty: d('0.00001047') }, ['holding']],
  ['a buy beside a leftover, when it is sent', COIN_SEND, { heldQty: 1n }, []],
  ['a buy beside the same bit of a share', BUY, { heldQty: 1n }, ['holding']],
  ['a leftover, but no limit price to value it at', COIN, { heldQty: 1n, limitPrice: null, maxCostCents: null }, ['price_step', 'maximum_cost', 'cash', 'holding', 'minimum_value']],
  ['a leftover at today\'s price, and not at what was paid', COIN, { heldQty: d('0.000010469'), paidPrice: d('94570') }, ['holding']],
  ['a leftover, and what was paid is not known', COIN, { heldQty: 1n, paidPrice: null }, ['holding']],
  ['a leftover, but a smallest order above $10', COIN, { heldQty: 1n, minOrderValueCents: 1_001n }, ['holding']],
  ['a leftover, but no smallest order to compare with', COIN, { heldQty: 1n, minOrderValueCents: null }, ['holding', 'minimum_value']],
  ['a buy beside a short position', COIN, { heldQty: -1n }, ['holding']],
  ['a quantity off its step', BUY, { qty: d('79.7215'), maxCostCents: 400_043n }, ['quantity_step']],
  ['a quantity of zero', BUY, { qty: 0n }, ['quantity_step', 'maximum_cost', 'cash', 'minimum_value']],
  ['a quantity of one step', BUY, { qty: d('0.001'), maxCostCents: 6n, minOrderValueCents: 6n }, []],
  ['no quantity step', BUY, { qtyStep: 0n }, ['quantity_step']],
  ['a limit off its step', BUY, { limitPrice: d('50.185'), maxCostCents: 400_080n }, ['price_step']],
  ['a share buy with no limit', BUY, { limitPrice: null }, ['price_step', 'maximum_cost', 'cash', 'minimum_value']],
  ['a limit of zero', BUY, { limitPrice: 0n }, ['price_step', 'maximum_cost', 'cash', 'minimum_value']],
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
