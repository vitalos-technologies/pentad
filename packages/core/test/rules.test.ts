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
    limitSanityBps: 200n, splitPriceWidthBps: 1500n,
    sizing: { defaultWeightBps: 400n, minWeightBps: 200n, maxWeightBps: 500n, limitBufferBps: { us_equity: 35n, crypto: 100n }, sharePriceSteps: SHARE_PRICE_STEPS, shareQtyStep: ONE / 1000n, minOrderValueCents: { us_equity: 100n, crypto: 1000n } },
    signals: { scorePlusMin: 7, scoreMinusMax: 3, bullishPlusMinPct: 60, bullishMinusMaxPct: 40, minLabelled: 4, burstHours: 3, burstMax: 2, minSided: 4 },
    candidates: { minPluses: 2, maxMinuses: 0, shortlistSize: 12 },
    chaseGuard: { limitBps: { us_equity: 1500n, crypto: 2500n }, sessions: 5 },
    events: { days: { '1.03': 365, '4.02': 90, '3.01': 30 }, readWithinDays: 3 },
    newsStop: { days: { bankruptcy: 10, accounts: 10, fraud: 5, delisting: 5, halt: 3, recall: 3, probe: 3 } },
    grading: { bandBps: { us_equity: 200n, crypto: 400n }, horizonSessions: 5 },
    costBps: { us_equity: 5n, crypto: 25n },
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
    signals: ['FUNDAMENTALS_PLUS_MIN', 'FUNDAMENTALS_MINUS_MAX', 'SENTIMENT_PLUS_MIN_PCT', 'SENTIMENT_MINUS_MAX_PCT', 'SENTIMENT_MIN_LABELLED', 'SENTIMENT_BURST_HOURS', 'SENTIMENT_BURST_MAX', 'SENTIMENT_MIN_SIDED', 'BUY_MIN_PLUSES', 'BUY_MAX_MINUSES', 'CHASE_GUARD_PCT', 'CHASE_GUARD_SESSIONS'],
    splits: ['SPLIT_PRICE_WIDTH_PCT'],
    filings: ['NO_BUY_DAYS_AFTER_8K', 'FILINGS_READ_WITHIN_DAYS'],
    news: ['NO_BUY_DAYS_AFTER_NEWS'],
    run: ['MANAGER_SHORTLIST'],
    grading: ['GRADE_BAND_PCT', 'GRADE_HORIZON_DAYS', 'COST_MODEL_BPS'],
    sizing: ['DEFAULT_POSITION_PCT', 'MIN_POSITION_PCT', 'MAX_PROPOSED_POSITION_PCT', 'LIMIT_BUFFER_BPS', 'COIN_LIMIT_BUFFER_BPS', 'PRICE_STEP', 'QTY_STEP_SHARES', 'MIN_ORDER_VALUE_USD'],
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
  for (const days of [{}, { '4.02': 0 }, { '4.02': 1.5 }, { '4.02': '90' }, { 4: 90 }, { 'Item 4.02': 90 }]) assert.throws(() => tradingRules({ ...config(), filings: { NO_BUY_DAYS_AFTER_8K: days, FILINGS_READ_WITHIN_DAYS: 3 } }), RangeError, JSON.stringify(days));
  const week = { bankruptcy: 7, accounts: 7, fraud: 7, delisting: 7, halt: 7, recall: 7, probe: 7 };
  for (const days of [{}, { ...week, probe: 0 }, { ...week, rumour: 7 }, { ...week, halt: undefined }]) assert.throws(() => tradingRules({ ...config(), news: { NO_BUY_DAYS_AFTER_NEWS: days } }), RangeError, JSON.stringify(days));
});

test('every order needs the Owner\'s tap: no other approval mode is accepted (ADR-012)', () => {
  assert.equal(config().approval.APPROVAL_MODE, 'manual');
  for (const bad of ['automatic', 'auto', 'Manual', 'manual ', '', true, null, undefined]) {
    assert.throws(() => tradingRules({ ...config(), approval: { APPROVAL_MODE: bad } }), /APPROVAL_MODE/, String(bad));
  }
  for (const approval of [null, undefined, 'manual']) assert.throws(() => tradingRules({ ...config(), approval }), /APPROVAL_MODE/);
});
