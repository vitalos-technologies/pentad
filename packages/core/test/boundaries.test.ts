// TST-003: grading and formatting, in tables whose cases sit on both sides of each boundary.
import test from 'node:test';
import assert from 'node:assert/strict';
import { grade, type GradeInput } from '../src/grading.ts';
import { money, signedMoney, signedPct, weightPct, mixPercents, pointsAhead, price, plainPct, ukClock, ukDay, ukDaysAhead, ukLongDay, ukSession, ukWhen } from '../src/format.ts';

const each = <T extends readonly unknown[]>(name: string, rows: readonly T[], check: (...row: T) => void): void => {
  for (const [n, row] of rows.entries()) test(`${name} [${n + 1}]`, () => check(...row));
};

const CALL: GradeInput = { action: 'buy', referencePrice: 100_000_000n, markPrice: 100_000_000n, bandBps: 200n, sessionsElapsed: 1, horizonSessions: 5 };
each('grading: the band decides, on both edges', [
  ['buy', 101_990_000n, 'wrong'],
  ['buy', 102_000_000n, 'right'],
  ['sell', 98_010_000n, 'wrong'],
  ['sell', 98_000_000n, 'right'],
  ['hold', 101_990_000n, 'right'],
  ['hold', 102_000_000n, 'wrong'],
  ['hold', 98_010_000n, 'right'],
  ['hold', 98_000_000n, 'wrong'],
] as const, (action, markPrice, state) => assert.equal(grade({ ...CALL, action, markPrice }).state, state));

each('grading: open before the first session, final from the horizon', [
  [0, 'open', false], [1, 'wrong', false], [4, 'wrong', false], [5, 'wrong', true], [6, 'wrong', true],
] as const, (sessionsElapsed, state, final) => {
  const g = grade({ ...CALL, sessionsElapsed });
  assert.deepEqual([g.state, g.final], [state, final]);
});

each('money', [
  [0n, false, '$0.00'], [-1n, false, '\u2212$0.01'], [99_999n, false, '$999.99'], [100_000n, false, '$1,000.00'],
  [149n, true, '$1'], [150n, true, '$2'],
] as const, (cents, whole, text) => assert.equal(money(cents, whole), text));

each('signed money', [
  [44_080n, '+$440.80'], [-9_300n, '\u2212$93.00'], [0n, '$0.00'], [1n, '+$0.01'], [-1n, '\u2212$0.01'], [-100_000_000n, '\u2212$1,000,000.00'],
] as const, (cents, text) => assert.equal(signedMoney(cents), text));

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

each('UK days, short and long, either side of London midnight', [
  ['2026-12-28T23:59:59Z', '28 Dec', 'Monday, 28 Dec'], ['2026-12-29T00:00:00Z', '29 Dec', 'Tuesday, 29 Dec'],
  ['2027-01-12T13:30:00Z', '12 Jan', 'Tuesday, 12 Jan'], // screen 08
  ['2026-07-01T22:59:59Z', '1 Jul', 'Wednesday, 1 Jul'], ['2026-07-01T23:00:00Z', '2 Jul', 'Thursday, 2 Jul'],
  ['2026-09-05T10:00:00Z', '5 Sep', 'Saturday, 5 Sep'],
] as const, (iso, short, long) => assert.deepEqual([ukDay(iso), ukLongDay(iso)], [short, long]));

each('when the next US session opens: no day for today and tomorrow in London, else its weekday', [
  ['2026-12-29T14:30:00Z', '2026-12-28T21:46:00Z', 1, '14:30 UK'], // screen 18
  ['2026-12-29T14:30:00Z', '2026-12-29T00:00:00Z', 0, '14:30 UK'],
  ['2027-01-04T14:30:00Z', '2027-01-01T21:46:00Z', 3, 'Mon 14:30 UK'], ['2027-01-04T14:30:00Z', '2027-01-02T23:59:59Z', 2, 'Mon 14:30 UK'], ['2027-01-04T14:30:00Z', '2027-01-03T00:00:00Z', 1, '14:30 UK'],
  ['2027-07-06T13:30:00Z', '2027-07-02T22:59:59Z', 4, 'Tue 14:30 UK'], // over a Monday without trading
  ['2027-03-29T13:30:00Z', '2027-03-27T23:30:00Z', 2, 'Mon 14:30 UK'], // the Sunday between has 23 hours
  ['2026-10-26T13:30:00Z', '2026-10-24T22:59:00Z', 2, 'Mon 13:30 UK'], ['2026-10-26T13:30:00Z', '2026-10-24T23:00:00Z', 1, '13:30 UK'], // and here 25
] as const, (iso, asOf, days, text) => assert.deepEqual([ukDaysAhead(iso, asOf), ukSession(iso, asOf)], [days, text]));

each('UK day with the year, only when it is another year in London', [
  ['2026-12-28T21:42:00Z', '2026-12-28T21:42:00Z', '28 Dec'],
  ['2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z', '31 Dec 2026'],
  ['2026-12-31T23:59:00Z', '2026-12-31T23:59:59Z', '31 Dec'],
] as const, (iso, asOf, text) => assert.equal(ukDay(iso, asOf), text));

each('UK day: London decides what today is', [
  ['2026-12-28T21:42:00Z', '2026-12-28T23:59:59Z', 'Today, 21:42'],
  ['2026-12-28T21:42:00Z', '2026-12-29T00:00:00Z', '28 Dec, 21:42'],
  ['2026-07-01T22:59:00Z', '2026-07-01T23:00:00Z', '1 Jul, 23:59'],
  ['2026-07-01T23:00:00Z', '2026-07-02T10:00:00Z', 'Today, 00:00'],
  ['2026-12-31T23:59:00Z', '2027-01-01T00:00:00Z', '31 Dec 2026, 23:59'],
  ['2026-09-05T10:00:00Z', '2026-12-28T10:00:00Z', '5 Sep, 11:00'],
] as const, (iso, asOf, text) => assert.equal(ukWhen(iso, asOf), text));
