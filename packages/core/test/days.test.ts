import test from 'node:test';
import assert from 'node:assert/strict';
import { londonDate, previousCloseValue } from '../src/days.ts';
import { ONE, parseDecimal as usd } from '../src/decimal.ts';
import { reviewRisk, type RiskInput } from '../src/risk.ts';
import { SHARE_PRICE_STEPS } from '../src/sizing.ts';

test('the London date, winter and summer, either side of midnight', () => {
  const cases: [string, string][] = [
    ['2026-12-28T23:59:59.999Z', '2026-12-28'],
    ['2026-12-29T00:00:00Z', '2026-12-29'],
    ['2026-07-01T22:59:59Z', '2026-07-01'],
    ['2026-07-01T23:00:00Z', '2026-07-02'], // midnight in London
    ['2026-03-29T00:59:59Z', '2026-03-29'], // the clocks go forward
    ['2026-10-24T23:00:00Z', '2026-10-25'], // the day they go back
    ['2027-01-01T00:00:00Z', '2027-01-01'],
  ];
  for (const [utc, date] of cases) assert.equal(londonDate(utc), date, utc);
  assert.throws(() => londonDate('2026-12-28T21:15:00'), /not a UTC time/);
});

// US closes at 21:00 UK: Wednesday 23, Thursday 24 (early, 18:00) and Monday 28 December.
const CLOSES = [
  { closedAt: '2026-12-23T21:00:00Z', valueCents: 9_900_000n },
  { closedAt: '2026-12-24T18:00:00Z', valueCents: 10_000_000n },
  { closedAt: '2026-12-28T21:00:00Z', valueCents: 9_800_000n },
];

test('the daily loss is measured from the last close before the London day began', () => {
  const cases: [now: string, value: bigint | null][] = [
    ['2026-12-28T21:15:00Z', 10_000_000n], // the evening run: not the close 15 minutes earlier
    ['2026-12-28T23:59:59Z', 10_000_000n],
    ['2026-12-29T00:00:00Z', 9_800_000n], // the next London day
    ['2026-12-26T12:00:00Z', 10_000_000n], // a weekend
    ['2026-12-23T21:15:00Z', null],
  ];
  for (const [now, value] of cases) {
    assert.equal(previousCloseValue(CLOSES, now), value, now);
    assert.equal(previousCloseValue([...CLOSES].reverse(), now), value, now);
  }
  assert.equal(previousCloseValue([], '2026-12-28T21:15:00Z'), null);
});

test('the 21:15 UK run on a day that lost 2%: buys are blocked, sells are not (ADR-015)', () => {
  const now = '2026-12-28T21:15:00Z';
  const buy: RiskInput = {
    side: 'buy', proposalId: 'p1', heldValueCents: 0n, qty: ONE, limitPrice: usd('50'), portfolioValueCents: 9_800_000n,
    previousCloseValueCents: previousCloseValue(CLOSES, now), netFlowsCents: 0n, buysStopped: false, referencePrice: usd('50'), stopPrice: usd('46'),
    priceSteps: SHARE_PRICE_STEPS, brokerCanRestStop: true, approvedBuyIdsToday: [], killSwitchOn: false,
  };
  const limits = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n };
  assert.deepEqual(reviewRisk(buy, limits).checks.filter(c => !c.ok).map(c => [c.key, c.value]), [['daily_loss', '2.0% of 2%']]);
  assert.equal(reviewRisk({ ...buy, portfolioValueCents: 9_800_001n }, limits).ok, true);
  assert.equal(reviewRisk({ ...buy, side: 'sell', heldValueCents: 5_000n }, limits).ok, true);
});
