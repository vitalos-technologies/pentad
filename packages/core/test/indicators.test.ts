import test from 'node:test';
import assert from 'node:assert/strict';
import { averageSeries, closesAsOf, lastCompletedUtcDay, rollingSums, type DailyClose } from '../src/indicators.ts';

const row = (sessionDate: string, close: bigint, fetchedAt: string): DailyClose => ({ sessionDate, close, fetchedAt });
const AS_OF = '2026-12-28T21:20:00Z';
const HISTORY = [
  row('2026-12-23', 10n, '2026-12-23T21:20:00Z'),
  row('2026-12-24', 11n, '2026-12-24T21:20:00Z'),
  row('2026-12-28', 12n, '2026-12-28T21:20:00Z'), // fetched exactly at as_of
];

test('closes are the ones known at as_of, oldest first, whatever order the rows come in', () => {
  const expected = { closes: [10n, 11n, 12n], lastSession: '2026-12-28', stale: false };
  assert.deepEqual(closesAsOf(HISTORY, '2026-12-28', AS_OF), expected);
  assert.deepEqual(closesAsOf([...HISTORY].reverse(), '2026-12-28', AS_OF), expected);
});

test('point in time: planted future rows change nothing (ENG-081)', () => {
  const clean = closesAsOf(HISTORY, '2026-12-28', AS_OF);
  const planted = [
    row('2026-12-29', 999n, '2026-12-28T21:00:00Z'), // a later session, already fetched
    row('2026-12-28', 999n, '2026-12-28T21:20:00.001Z'), // the right session, fetched a millisecond too late
    row('2026-12-23', 999n, '2026-12-29T21:20:00Z'), // a correction that arrived the next day
  ];
  for (const p of planted) {
    assert.deepEqual(closesAsOf([p, ...HISTORY], '2026-12-28', AS_OF), clean);
    assert.deepEqual(closesAsOf([...HISTORY, p], '2026-12-28', AS_OF), clean);
  }
});

test('a correction known at as_of replaces the row it corrects', () => {
  const fix = row('2026-12-24', 7n, '2026-12-28T21:20:00Z');
  assert.deepEqual(closesAsOf([fix, ...HISTORY], '2026-12-28', AS_OF).closes, [10n, 7n, 12n]);
  // Fetched at the same moment, the one written down last counts.
  assert.deepEqual(closesAsOf([...HISTORY, fix, { ...fix, close: 8n }], '2026-12-28', AS_OF).closes, [10n, 8n, 12n]);
});

test('a zero close is refused until a correction arrives', () => {
  const bad = row('2026-12-28', 0n, '2026-12-28T21:00:00Z');
  const fix = row('2026-12-28', 12n, '2026-12-28T21:20:00Z');
  assert.deepEqual(closesAsOf([bad, fix], '2026-12-28', AS_OF).closes, [12n]);
  assert.deepEqual(closesAsOf([fix, bad], '2026-12-28', AS_OF).closes, [12n]);
  assert.throws(() => closesAsOf([bad, fix], '2026-12-28', '2026-12-28T21:19:59Z'), /above zero/); // not yet known
});

test('fetched times compare as times, not as text', () => {
  const late = row('2026-12-28', 5n, '2026-12-28T21:19:59.900Z');
  const later = row('2026-12-28', 6n, '2026-12-28T21:19:59.950Z');
  const whole = row('2026-12-28', 4n, '2026-12-28T21:19:59Z');
  assert.deepEqual(closesAsOf([later, late, whole], '2026-12-28', AS_OF).closes, [6n]);
});

test('stale: only a bar for the run\'s own session is fresh (ENG-023)', () => {
  assert.deepEqual(closesAsOf(HISTORY.slice(0, 2), '2026-12-28', AS_OF), { closes: [10n, 11n], lastSession: '2026-12-24', stale: true });
  assert.deepEqual(closesAsOf([], '2026-12-28', AS_OF), { closes: [], lastSession: null, stale: true });
});

test('bad rows are refused, not guessed at', () => {
  const ok = HISTORY[0]!;
  assert.throws(() => closesAsOf([{ ...ok, close: 0n }], '2026-12-28', AS_OF), /above zero/);
  assert.throws(() => closesAsOf([{ ...ok, fetchedAt: '2026-12-23T21:20:00' }], '2026-12-28', AS_OF), /not a UTC time/);
  assert.throws(() => closesAsOf([{ ...ok, sessionDate: '23/12/2026' }], '2026-12-28', AS_OF), /not a date/);
  assert.throws(() => closesAsOf([ok], '2026-13-01', AS_OF), /not a date/);
  assert.throws(() => closesAsOf([ok], '2026-02-30', AS_OF), /not a date/);
  assert.throws(() => closesAsOf([ok], '2026-12-28', '2026-12-28'), /not a UTC time/);
});

test('a coin\'s session is the last UTC day that has ended (ENG-024)', () => {
  const cases: [string, string][] = [
    ['2026-12-28T21:15:00Z', '2026-12-27'],
    ['2026-12-28T23:59:59.999Z', '2026-12-27'],
    ['2026-12-29T00:00:00Z', '2026-12-28'],
    ['2026-06-30T23:30:00Z', '2026-06-29'], // already 1 July in London
    ['2028-03-01T12:00:00Z', '2028-02-29'],
    ['2027-01-01T00:00:00Z', '2026-12-31'],
  ];
  for (const [asOf, day] of cases) assert.equal(lastCompletedUtcDay(asOf), day, asOf);
});

test('a coin\'s bar for the day still running is not read', () => {
  const rows = [row('2026-12-27', 1n, AS_OF), row('2026-12-28', 2n, AS_OF)];
  assert.deepEqual(closesAsOf(rows, lastCompletedUtcDay(AS_OF), AS_OF), { closes: [1n], lastSession: '2026-12-27', stale: false });
});

test('rolling sums and averages, worked by hand', () => {
  assert.deepEqual(rollingSums([1n, 2n, 3n, 10n], 3), [null, null, 6n, 15n]);
  assert.deepEqual(averageSeries([1n, 2n, 3n, 10n], 3), [null, null, 2n, 5n]);
  assert.deepEqual(averageSeries([1n, 2n, 4n], 2), [null, 2n, 3n]); // 1.5 rounds up to 2
  assert.deepEqual(averageSeries([1n, 1n, 2n], 3), [null, null, 1n]); // 1.33 rounds down to 1
  assert.deepEqual(rollingSums([4n, 5n], 1), [4n, 5n]);
  assert.deepEqual(rollingSums([1n, 2n], 3), [null, null]);
  for (const window of [0, -1, 1.5, NaN]) assert.throws(() => rollingSums([1n], window), RangeError);
});
