import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDecimal as d } from '../src/decimal.ts';
import { correctedLine, type LineClose, type LineEvent, type LineFill, type LineInput, type LineSplit } from '../src/line.ts';
import { maxDrawdownBps } from '../src/scorecard.ts';

const DAYS = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
/** One share, and $1,000 in cash unless said otherwise. The account's own value is always cash and the number at the price. */
const close = (k: number, qty: string, price: string, cash = 100_000n): LineClose => ({
  date: DAYS[k]!, at: `${DAYS[k]!}T21:05:00Z`, valueCents: cash + (d(qty) * d(price)) / (10n ** 16n), positions: qty === '0' ? [] : [{ symbol: 'A', qty: d(qty), price: d(price) }],
});
const split = (k: number, newRate = '2', oldRate = '1', kind = 'forward_split'): LineSplit => ({ symbol: 'A', kind, exDate: DAYS[k]!, newRate: d(newRate), oldRate: d(oldRate) });
const fill = (k: number, side: 'buy' | 'sell', qty: string, price: string): LineFill => ({ symbol: 'A', side, qty: d(qty), price: d(price), at: `${DAYS[k]!}T15:00:00Z` });
const dividend = (k: number, perShare: string | null, id = 'ev1', kind = 'cash_dividend'): LineEvent => ({ id, symbol: 'A', kind, exDate: DAYS[k]!, perShare: perShare === null ? null : d(perShare) });
const line = (closes: LineClose[], over: Partial<LineInput> = {}) => {
  const { points, corrections } = correctedLine({ closes, fills: [], splits: [], events: [], paid: [], ...over });
  return { values: points.map(p => p.valueCents), raw: points.map(p => p.rawCents), rows: corrections.map(c => [c.date, c.kind, c.qty, c.cents]) };
};
const FLAT = [200_000n, 200_000n, 200_000n, 200_000n];

test('a 2-for-1 split that the paper account leaves out changes no figure; one it carries out needs no correction', () => {
  const out = line([close(0, '10', '100'), close(1, '10', '100'), close(2, '10', '50'), close(3, '10', '50')], { splits: [split(2)] });
  assert.deepEqual(out.values, FLAT);
  assert.deepEqual(out.raw, [200_000n, 200_000n, 150_000n, 150_000n]); // the account's own figure stays beside it
  assert.deepEqual(out.rows, [[DAYS[2], 'split', d('10'), 0n]]);
  assert.equal(maxDrawdownBps(out.values), 0n);
  const done = line([close(0, '10', '100'), close(1, '10', '100'), close(2, '20', '50'), close(3, '20', '50')], { splits: [split(2)] });
  assert.deepEqual([done.values, done.rows], [FLAT, []]);
});

test('a fall of half that nothing lists is a fall, and a number that changes by itself is marked, never guessed at', () => {
  assert.deepEqual(line([close(0, '10', '100'), close(1, '10', '50')]), { values: [200_000n, 150_000n], raw: [200_000n, 150_000n], rows: [] });
  const out = line([close(0, '10', '100'), close(1, '20', '50')]);
  assert.deepEqual([out.values, out.rows], [[200_000n, 200_000n], [[DAYS[1], 'not_explained', 0n, 0n]]]);
});

test('reverse splits, 3-for-2 and a stock dividend, with a rest paid in cash', () => {
  for (const [s, price] of [[split(1, '1', '4', 'reverse_split'), '400'], [split(1, '5', '4'), '80'], [split(1, '1.25', '1', 'stock_dividend'), '80']] as const) {
    assert.deepEqual(line([close(0, '10', '100'), close(1, '10', price)], { splits: [s] }).values, [200_000n, 200_000n], s.kind);
  }
  // 5 shares, 3 for 2: 7.5. The account gives 7 and pays the half in cash.
  const out = line([close(0, '5', '90', 0n), close(1, '7', '60', 3_000n)], { splits: [split(1, '3', '2')] });
  assert.deepEqual([out.values, out.rows], [[45_000n, 45_000n], []]);
});

test('less than a share: the account still holds the old number, so it did not carry the split out', () => {
  const out = line([close(0, '0.5', '100'), close(1, '0.5', '50')], { splits: [split(1)] });
  assert.deepEqual([out.values, out.rows], [[105_000n, 105_000n], [[DAYS[1], 'split', d('0.5'), 0n]]]);
});

test('sold after a split that was left out: the missing shares go at the same price, in the same part', () => {
  const out = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '4', '60', 136_000n), close(3, '0', '0', 164_000n)],
    { splits: [split(1)], fills: [fill(2, 'sell', '6', '60'), fill(3, 'sell', '4', '70')] });
  // 20 shares: 12 sold at $60, 8 at $70. $1,000 + $720 + 8 x $60, and then $1,000 + $720 + $560.
  assert.deepEqual(out.values, [200_000n, 200_000n, 220_000n, 228_000n]);
  assert.deepEqual(out.rows.map(r => r.slice(1)), [['split', d('10'), 0n], ['sold', d('-6'), 36_000n], ['sold', d('-4'), 28_000n]]);
});

test('split and sold on one day: what the account sold tells whether it had carried it out', () => {
  const day = (sold: string, cash: bigint) => line([close(0, '10', '100'), close(1, '0', '0', cash)], { splits: [split(1)], fills: [fill(1, 'sell', sold, '50')] });
  assert.deepEqual([day('20', 200_000n).values[1], day('20', 200_000n).rows], [200_000n, []]);
  assert.deepEqual(day('10', 150_000n).values[1], 200_000n);
});

test('bought on the day of the split, before and after it: only what was held has the split', () => {
  const out = line([close(0, '10', '100'), close(1, '14', '50', 80_000n)], { splits: [split(1)], fills: [fill(1, 'buy', '4', '50')] });
  assert.deepEqual([out.values[1], out.rows], [200_000n, [[DAYS[1], 'split', d('10'), 0n]]]); // 24 at $50 and $800
  const early = line([close(0, '10', '100'), close(1, '12', '100', 80_000n), close(2, '12', '50', 80_000n)], { splits: [split(2)], fills: [fill(1, 'buy', '2', '100')] });
  assert.deepEqual(early.values, FLAT.slice(0, 3));
});

test('a split carried out some days late, and a second split', () => {
  const late = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '20', '50')], { splits: [split(1)] });
  assert.deepEqual([late.values, late.rows.map(r => r[1])], [FLAT.slice(0, 3), ['split', 'split_followed']]);
  const twice = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '10', '25')], { splits: [split(1), split(2)] });
  assert.deepEqual(twice.values, FLAT.slice(0, 3));
  const second = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '20', '25')], { splits: [split(1), split(2)] }); // only the second one
  assert.deepEqual(second.values, FLAT.slice(0, 3));
});

test('a cash dividend counts from its ex-date, and not twice when the account pays it later', () => {
  const closes = [close(0, '10', '100'), close(1, '10', '98'), close(2, '10', '98'), close(3, '10', '98', 102_000n)];
  const unpaid = line(closes.slice(0, 3), { events: [dividend(1, '2')] });
  assert.deepEqual([unpaid.values, unpaid.rows], [FLAT.slice(0, 3), [[DAYS[1], 'dividend', 0n, 2_000n]]]);
  const paid = line(closes, { events: [dividend(1, '2')], paid: [{ id: 'p', symbol: 'A', cents: 2_000n, at: `${DAYS[3]}T12:00:00Z` }] });
  assert.deepEqual([paid.values, paid.rows.at(-1)], [FLAT, [DAYS[3], 'dividend_paid', 0n, -2_000n]]);
  // Paid and never listed: it is in the account's figure, and nothing is taken off.
  assert.deepEqual(line([closes[2]!, closes[3]!].map((c, k) => ({ ...c, date: DAYS[k]!, at: `${DAYS[k]!}T21:05:00Z` })), { paid: [{ id: 'p', symbol: 'A', cents: 2_000n, at: `${DAYS[1]}T12:00:00Z` }] }).rows, []);
});

test('a dividend goes to who held the share the evening before, on the missing shares too', () => {
  assert.deepEqual(line([close(0, '10', '100'), close(1, '0', '0', 200_000n)], { events: [dividend(1, '2')], fills: [fill(1, 'sell', '10', '100')] }).rows, [[DAYS[1], 'dividend', 0n, 2_000n]]);
  assert.deepEqual(line([close(0, '0', '0'), close(1, '10', '100', 0n)], { events: [dividend(1, '2')], fills: [fill(1, 'buy', '10', '100')] }).rows, []);
  assert.deepEqual(line([close(0, '10', '100'), close(1, '10', '50'), close(2, '10', '49')], { splits: [split(1)], events: [dividend(2, '1')] }).values, FLAT.slice(0, 3));
});

test('a merger, a spin-off or a dividend in another currency corrects nothing and is marked', () => {
  const out = line([close(0, '10', '100'), close(1, '10', '70')], { events: [dividend(1, null, 'm', 'spin_off')] });
  assert.deepEqual(out, { values: [200_000n, 170_000n], raw: [200_000n, 170_000n], rows: [[DAYS[1], 'not_comparable', 0n, 0n]] });
});

test('nothing before the start counts, and a split listed late corrects the days since', () => {
  const closes = [close(0, '10', '100'), close(1, '10', '50'), close(2, '10', '50')];
  assert.deepEqual(line(closes, { splits: [split(0)], events: [dividend(0, '5')], fills: [fill(0, 'buy', '10', '100')] }).rows, []);
  assert.deepEqual([line(closes).values, line(closes, { splits: [split(1)] }).values], [[200_000n, 150_000n, 150_000n], FLAT.slice(0, 3)]);
});

test('bad input is refused', () => {
  assert.throws(() => line([close(1, '10', '100'), close(0, '10', '100')]), /not in order/);
  assert.throws(() => line([close(0, '10', '100'), close(1, '10', '50')], { splits: [split(1, '0')] }), /above zero/);
});
