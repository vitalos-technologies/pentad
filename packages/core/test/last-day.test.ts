import assert from 'node:assert/strict';
import { test } from 'node:test';
import { largestChange, lastDay, sinceClose } from '../src/last-day.ts';
import { reviewRisk, type RiskLimits } from '../src/risk.ts';

test('the change since a close is without what was paid in or out, and its base is the smaller of the money before and after', () => {
  assert.deepEqual(sinceClose(10_310n, 10_000n, 0n), { changeCents: 310n, baseCents: 10_000n });
  assert.deepEqual(sinceClose(15_310n, 10_000n, 5_000n), { changeCents: 310n, baseCents: 10_000n });
  assert.deepEqual(sinceClose(5_900n, 10_000n, -4_000n), { changeCents: -100n, baseCents: 6_000n });
  for (const [close, flows] of [[0n, 0n], [-5n, 0n], [100n, -100n], [100n, -101n]] as const) assert.equal(sinceClose(50n, close, flows), null);
});

test('the daily loss limit is that change: on both sides of 2%, and never reached by a gain', () => {
  const limits: RiskLimits = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n }, blank = { side: 'buy', proposalId: 'p', heldQty: null, qty: null, limitPrice: null, referencePrice: null, stopPrice: null, priceSteps: null, brokerCanRestStop: null, approvedBuyIdsToday: null, killSwitchOn: null, buysStopped: false } as const;
  let seed = 7;
  const next = (most: number): bigint => { seed = (seed * 48_271) % 2_147_483_647; return BigInt(seed % most); };
  let reached = 0;
  for (let k = 0; k < 4_000; k++) {
    const close = 1n + next(20_000_000), flows = next(3_000_000) - 1_500_000n, value = (close + flows) * (9_600n + next(600)) / 10_000n + next(3) - 1n;
    if (value <= 0n) continue;
    const check = reviewRisk({ ...blank, portfolioValueCents: value, previousCloseValueCents: close, netFlowsCents: flows }, limits).checks.find(c => c.key === 'daily_loss')!, day = sinceClose(value, close, flows);
    if (!day) { assert.equal(check.value, 'Unknown'); continue; }
    assert.equal(check.ok, -day.changeCents * 10_000n < 200n * day.baseCents, `${value} ${close} ${flows}`);
    if (!check.ok) reached++;
  }
  assert.ok(reached > 500);
});

const closes = ['2026-12-28', '2026-12-29', '2026-12-30'].map(day => ({ day, at: `${day}T21:05:00Z` })), OPENS = '2026-12-30T14:30:00Z';
const said = (now: string, shownAt = now, opensAt: string | null = OPENS, all = closes): string | null => { const two = lastDay(all, shownAt, opensAt, now); return two && `${two.from.day} to ${two.to?.day ?? 'now'}`; };
test('until New York opens it is the day that is over, and from then on the time since its close', () => {
  assert.equal(said('2026-12-30T08:00:00Z'), '2026-12-28 to 2026-12-29');
  assert.equal(said('2026-12-30T14:29:59Z'), '2026-12-28 to 2026-12-29');
  assert.equal(said('2026-12-30T14:30:00Z'), '2026-12-29 to now');
  // In the evening that is the whole day: the close of today is not what it is measured from.
  assert.equal(said('2026-12-30T22:00:00Z'), '2026-12-29 to now');
  // After midnight in London the day is over.
  assert.equal(said('2026-12-31T00:00:00Z', undefined, '2026-12-31T14:30:00Z'), '2026-12-29 to 2026-12-30');
});
test('a day without a session, a value that is no newer than the close, and too few closes', () => {
  assert.equal(said('2026-12-30T18:00:00Z', undefined, null), '2026-12-28 to 2026-12-29');
  assert.equal(said('2026-12-30T18:00:00Z', '2026-12-29T21:05:00Z'), '2026-12-28 to 2026-12-29');
  assert.equal(said('2026-12-30T18:00:00Z', undefined, OPENS, closes.slice(1)), '2026-12-29 to now');
  assert.equal(said('2026-12-30T08:00:00Z', undefined, OPENS, closes.slice(1)), null);
  assert.equal(said('2026-12-30T18:00:00Z', undefined, OPENS, []), null);
});

test('the largest change is the largest in money, up or down; never named while one name is not explained, or when nothing changed', () => {
  const of = (...all: [string, bigint | null][]): unknown => largestChange(all.map(([symbol, gainCents]) => ({ symbol, gainCents })));
  assert.deepEqual(of(['A', 500n], ['B', -501n], ['C', 3n]), { symbol: 'B', gainCents: -501n });
  assert.deepEqual(of(['A', 502n], ['B', -501n]), { symbol: 'A', gainCents: 502n });
  assert.deepEqual([of(['B', -5n], ['A', 5n]), of(['A', 5n], ['B', -5n])], [{ symbol: 'A', gainCents: 5n }, { symbol: 'A', gainCents: 5n }]);
  assert.equal(of(['A', 500n], ['B', null]), null);
  assert.equal(of(['A', 0n]), null);
  assert.equal(of(), null);
});
