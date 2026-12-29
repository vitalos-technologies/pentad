// TST-003: every rule, in tables whose cases sit on both sides of each boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { planBuy, roundPrice, stopPrice } from '../src/sizing.ts';
import { reviewRisk, blockText, type CheckKey, type RiskInput } from '../src/risk.ts';
import { grade, type GradeInput } from '../src/grading.ts';
import { technicals } from '../src/technicals.ts';
import { money, signedPct, weightPct, mixPercents, pointsAhead, price, plainPct, ukClock, ukWhen } from '../src/format.ts';

const each = <T extends readonly unknown[]>(name: string, rows: readonly T[], check: (...row: T) => void): void => {
  for (const [n, row] of rows.entries()) test(`${name} [${n + 1}]`, () => check(...row));
};

each('price steps: 10 cents from $100, 1 cent below, half up', [
  [99_994_999n, 99_990_000n],
  [99_995_000n, 100_000_000n],
  [99_999_999n, 100_000_000n],
  [100_000_000n, 100_000_000n],
  [100_049_999n, 100_000_000n],
  [100_050_000n, 100_100_000n],
  [10_004_999n, 10_000_000n],
  [10_005_000n, 10_010_000n],
] as const, (given, expected) => assert.equal(roundPrice(given), expected));

each('a buy never costs more than its target', [
  // portfolio cents, last price, expected quantity in micro-units
  [100_000n, 10_000_000n, 3_984_000n], // $40.00 at $10.04 (10.035 rounds up)
  [25_100n, 10_000_000n, 1_000_000n], // $10.04: exactly one share
  [25_099n, 10_000_000n, 999_000n], // one cent less: one step fewer
  [2n, 10_000_000n, 0n], // nothing to spend
] as const, (portfolioValueCents, lastPriceMicros, qty) => {
  const plan = planBuy({ portfolioValueCents, weightBps: 400n, lastPriceMicros, limitBufferBps: 35n, stopLossBps: 800n, qtyStepMicros: 1000n });
  assert.equal(plan.qtyMicros, qty);
  assert.ok(plan.maxCostCents <= plan.notionalCents);
});

test('a stop sits its full distance below the reference', () => {
  assert.equal(stopPrice(50_000_000n, 800n), 46_000_000n);
  assert.equal(stopPrice(50_000_000n, 0n), 50_000_000n);
});

const LIMITS = { maxPositionBps: 1000n, stopLossBps: 800n, maxNewTradesPerDay: 3, dailyLossLimitBps: 200n };
const BUY: RiskInput = { side: 'buy', heldValueCents: 0n, maxCostCents: 100n, portfolioValueCents: 10_000_000n, previousCloseValueCents: 10_000_000n, stopBps: 800n, brokerCanRestStop: true, approvedBuysToday: 0, killSwitchOn: false };

each('risk gate: each check passes at its limit and fails one step past it', [
  ['position_limit', { maxCostCents: 1_000_000n }, true],
  ['position_limit', { maxCostCents: 1_000_001n }, false],
  ['position_limit', { heldValueCents: 400_000n, maxCostCents: 600_000n }, true],
  ['position_limit', { heldValueCents: 400_000n, maxCostCents: 600_001n }, false],
  ['position_limit', { portfolioValueCents: 0n }, false],
  ['position_limit', { side: 'sell', heldValueCents: 9_000_000n }, true],
  ['stop_loss', { stopBps: 799n }, false],
  ['stop_loss', { stopBps: 801n }, false],
  ['stop_loss', { stopBps: null }, false],
  ['stop_loss', { brokerCanRestStop: false }, false],
  ['stop_loss', { side: 'sell', stopBps: null }, true],
  ['new_trades', { approvedBuysToday: 2 }, true],
  ['new_trades', { approvedBuysToday: 3 }, false],
  ['new_trades', { side: 'sell', approvedBuysToday: 9 }, true],
  ['daily_loss', { portfolioValueCents: 9_800_001n }, true],
  ['daily_loss', { portfolioValueCents: 9_800_000n }, false],
  ['daily_loss', { portfolioValueCents: 10_000_001n }, true],
  ['daily_loss', { previousCloseValueCents: 0n }, false],
  ['daily_loss', { side: 'sell', portfolioValueCents: 5_000_000n }, true],
  ['kill_switch', { killSwitchOn: false }, true],
  ['kill_switch', { killSwitchOn: true }, false],
  ['kill_switch', { side: 'sell', killSwitchOn: true }, false],
] as [CheckKey, Partial<RiskInput>, boolean][], (key, change, ok) => {
  const review = reviewRisk({ ...BUY, ...change }, LIMITS);
  assert.equal(review.checks.find(c => c.key === key)!.ok, ok);
  assert.equal(review.ok, review.passed === 5);
});

test('the block sentence counts one point and several', () => {
  assert.equal(blockText('1'), 'This purchase would exceed the limit by 1 percentage point.');
  assert.equal(blockText('2'), 'This purchase would exceed the limit by 2 percentage points.');
});

const CALL: GradeInput = { action: 'buy', referenceMicros: 100_000_000n, markMicros: 100_000_000n, bandBps: 200n, sessionsElapsed: 1, horizonSessions: 5 };
each('grading: the band decides, on both edges', [
  ['buy', 101_990_000n, 'wrong'],
  ['buy', 102_000_000n, 'right'],
  ['sell', 98_010_000n, 'wrong'],
  ['sell', 98_000_000n, 'right'],
  ['hold', 101_990_000n, 'right'],
  ['hold', 102_000_000n, 'wrong'],
  ['hold', 98_010_000n, 'right'],
  ['hold', 98_000_000n, 'wrong'],
] as const, (action, markMicros, state) => assert.equal(grade({ ...CALL, action, markMicros }).state, state));

each('grading: open before the first session, final from the horizon', [
  [0, 'open', false], [1, 'wrong', false], [4, 'wrong', false], [5, 'wrong', true], [6, 'wrong', true],
] as const, (sessionsElapsed, state, final) => {
  const g = grade({ ...CALL, sessionsElapsed });
  assert.deepEqual([g.state, g.final], [state, final]);
});

const flat = (n: number): bigint[] => Array.from({ length: n }, () => 100_000_000n);
test('technicals: 199 closes give no signal, 200 do', () => {
  assert.equal(technicals(flat(199), 5).signal, 'none');
  assert.equal(technicals(flat(200), 5).signal, '=');
});
test('technicals: a pass needs four rising weeks, not three', () => {
  const rising = (n: number): bigint[] => Array.from({ length: n }, (_, k) => BigInt(100_000_000 + k * 100_000));
  assert.deepEqual([technicals(rising(219), 5).risingWeeks, technicals(rising(219), 5).signal], [3, '=']);
  assert.deepEqual([technicals(rising(220), 5).risingWeeks, technicals(rising(220), 5).signal], [4, '+']);
});
test('technicals: a close exactly on the average is mixed, and one week reads as one week', () => {
  assert.equal(technicals(flat(240), 5).signal, '=');
  const oneWeek = [...flat(205)];
  oneWeek[204] = 101_000_000n;
  assert.match(technicals(oneWeek, 5).text, /has risen for 1 week\.$/);
});

each('money', [
  [0n, false, '$0.00'], [-1n, false, '\u2212$0.01'], [99_999n, false, '$999.99'], [100_000n, false, '$1,000.00'],
  [149n, true, '$1'], [150n, true, '$2'],
] as const, (cents, whole, text) => assert.equal(money(cents, whole), text));

each('signed percentages', [
  [0n, 1, '0.0%'], [4n, 1, '+0.0%'], [5n, 1, '+0.1%'], [-5n, 1, '\u22120.1%'], [1n, 2, '+0.01%'],
] as const, (bps, dp, text) => assert.equal(signedPct(bps, dp), text));

each('prices given as text', [
  ['412.6', '$412.60'], ['1234567', '$1,234,567.00'], ['0.0123', '$0.0123'],
] as const, (given, text) => assert.equal(price(given), text));
test('a price that is not a decimal is refused', () => { for (const bad of ['', '-1', '1e3', '1.', '.5']) assert.throws(() => price(bad)); });

each('plain percentages', [
  [0n, '0%'], [1000n, '10%'], [400n, '4%'], [450n, '4.5%'], [401n, '4.01%'],
] as const, (bps, text) => assert.equal(plainPct(bps), text));

test('sums: weights, mix and points ahead at their edges', () => {
  assert.equal(weightPct(0n, 100n), '0.00%');
  assert.deepEqual(mixPercents([]), []);
  assert.deepEqual(mixPercents([0n, 0n]), [0, 0]);
  assert.deepEqual(mixPercents([1n, 1n, 1n]), [34, 33, 33]);
  assert.equal(pointsAhead(100n, 100n), '+0.00 pts');
  assert.equal(pointsAhead(99n, 100n), '\u22120.01 pts');
});

each('UK clock: winter, summer and both clock changes', [
  ['2026-12-28T21:42:00Z', '21:42'], ['2026-07-01T20:15:00Z', '21:15'], ['2026-07-01T23:00:00Z', '00:00'],
  ['2027-03-28T00:59:00Z', '00:59'], ['2027-03-28T01:00:00Z', '02:00'],
  ['2026-10-25T00:59:00Z', '01:59'], ['2026-10-25T01:00:00Z', '01:00'],
] as const, (iso, text) => assert.equal(ukClock(iso), text));

each('UK day: London decides what today is', [
  ['2026-12-28T21:42:00Z', '2026-12-28T23:59:59Z', 'Today, 21:42'],
  ['2026-12-28T21:42:00Z', '2026-12-29T00:00:00Z', '28 Dec, 21:42'],
  ['2026-07-01T22:59:00Z', '2026-07-01T23:00:00Z', '1 Jul, 23:59'],
  ['2026-07-01T23:00:00Z', '2026-07-02T10:00:00Z', 'Today, 00:00'],
  ['2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z', '31 Dec 2026, 23:59'],
  ['2026-09-05T10:00:00Z', '2026-12-28T10:00:00Z', '5 Sep, 11:00'],
] as const, (iso, asOf, text) => assert.equal(ukWhen(iso, asOf), text));
