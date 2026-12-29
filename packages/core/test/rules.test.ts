import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { percentToBps, tradingRules } from '../src/rules.ts';
import { SHARE_PRICE_STEPS } from '../src/sizing.ts';

const config = () => JSON.parse(readFileSync(new URL('../../../config/trading.json', import.meta.url), 'utf8'));

test('config/trading.json becomes exact integers', () => {
  assert.deepEqual(tradingRules(config()), {
    limits: { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n },
    limitSanityBps: 200n,
    sizing: { defaultWeightBps: 400n, minWeightBps: 200n, maxWeightBps: 500n, limitBufferBps: { us_equity: 35n, crypto: 100n }, sharePriceSteps: SHARE_PRICE_STEPS, shareQtyStep: ONE / 1000n },
  });
  assert.equal(SHARE_PRICE_STEPS.high, d('0.1'));
});

test('percentages to basis points', () => {
  const cases: [number, bigint][] = [[0.01, 1n], [0.07, 7n], [1.15, 115n], [2, 200n], [100, 10_000n]];
  for (const [percent, bps] of cases) assert.equal(percentToBps(percent), bps);
  for (const bad of [0, -1, 0.001, 100.01, NaN, Infinity, '8', null, undefined]) assert.throws(() => percentToBps(bad), RangeError, String(bad));
});

test('a missing or bad setting is an error, never a default', () => {
  for (const [group, keys] of Object.entries({
    risk: ['MAX_POSITION_PCT', 'STOP_LOSS_PCT', 'MAX_NEW_TRADES_PER_DAY', 'DAILY_LOSS_LIMIT_PCT', 'LIMIT_SANITY_PCT'],
    sizing: ['DEFAULT_POSITION_PCT', 'MIN_POSITION_PCT', 'MAX_PROPOSED_POSITION_PCT', 'LIMIT_BUFFER_BPS', 'COIN_LIMIT_BUFFER_BPS', 'PRICE_STEP', 'QTY_STEP_SHARES'],
  })) {
    for (const key of keys) {
      for (const bad of [undefined, null, '3', -1]) {
        const c = config();
        c[group][key] = bad;
        assert.throws(() => tradingRules(c), RangeError, `${key} = ${bad}`);
      }
    }
  }
  for (const c of [undefined, null, {}]) assert.throws(() => tradingRules(c), RangeError);
});
