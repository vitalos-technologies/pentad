// What a later try made good, read back from a run's rows, and what the practice report says of it.
import { expect, test } from 'vitest';
import { missed } from '../src/pipeline/practice-report.ts';
import { MOVED, NO_PRICE, ONE_EXCHANGE, allNew, madeGood } from '../src/run/tries.ts';

type Row = { step: string; ok: number; note: string | null };
const rows = (...all: [step: string, ok: number, note?: string][]): Row[] => all.map(([step, ok, note = null]) => ({ step, ok, note }));
const DROPPED = 'alpaca.stock_bars failing (503)';

test('a failed try is made good by a later one that got everything, and is said once', () => {
  const run = rows(['prices 1: dropped', 0, DROPPED], ['prices 1', 0, 'no bar for 2026-12-29: AAA'], ['prices 2', 1], ['news', 0, 'x']), got = madeGood(run);
  expect([[...got.rows].map(r => r.step), got.says]).toEqual([['prices 1: dropped', 'prices 1'], 'The first try for prices failed, the second got them all.']);
  expect(missed(run)).toEqual(['- news: x', '', '- The first try for prices failed, the second got them all.']);
  expect(madeGood(rows(['prices 1', 0], ['prices 2: dropped', 0], ['prices 2', 0], ['prices 3', 1])).says).toBe('The first and second tries for prices failed, the third got them all.');
  expect(madeGood(rows(['prices 1', 1, 'no bar for 2026-12-29: AAA'], ['prices 2', 0], ['prices 3', 1])).says).toBe('The second try for prices failed, the third got them all.');
});
test.each<[string, Row[]]>([
  ['nothing failed', rows(['prices 1', 1])],
  ['no row at all', []],
  ['the last try failed', rows(['prices 1', 1, 'no bar for 2026-12-29: AAA'], ['prices 2', 0])],
  ['the only try failed, though every name has a price', rows(['prices 1: dropped', 0, DROPPED], ['prices 1', 0])],
  ['a name still has none after the last', rows(['prices 1', 0], ['prices 5', 0, 'no bar for 2026-12-29: AAA'], ['prices from one exchange', 1])],
  ['the look at the end found a name without one', rows(['prices 1', 0], ['prices 2', 1], ['price check', 0, 'no price of the day: AAA'])],
  ['the run broke off while it waited', rows(['prices 1', 0], ['prices 2', 1, 'no bar for 2026-12-29: AAA'])],
  ['a price was not believed', rows(['prices 1', 0, `${MOVED}: AAA (-50%)`], ['prices 2', 1])],
])('nothing is made good when %s', (_, run) => {
  expect(madeGood(run)).toEqual({ rows: new Set(), says: null });
});
test('nothing missing and nothing failed reads "Nothing."', () => { expect(missed(rows(['prices 1', 1]))).toEqual(['Nothing.']); });

test('a price from one exchange only is of that day all the same; one that is missing, or a look that broke off, is not', () => {
  const look = (ok: number, note: string | null = null): boolean => allNew([...rows(['prices 5', 0]), { step: 'price check', ok, note }]);
  expect([look(1), look(0, `${ONE_EXCHANGE}: BBB`), look(0, `${NO_PRICE}: AAA`), look(0, `${NO_PRICE}: AAA; ${ONE_EXCHANGE}: BBB`), look(0, 'gave up after its retries'), look(0)]).toEqual([true, true, false, false, false, false]);
});
