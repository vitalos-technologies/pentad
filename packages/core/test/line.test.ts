import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDecimal as d } from '../src/decimal.ts';
import { correctedLine, type LineClose, type LineEvent, type LineFill, type LineInput, type LinePayment, type LineSplit } from '../src/line.ts';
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
  const { points, corrections } = correctedLine({ closes, fills: [], splits: [], events: [], paid: [], payments: [], ...over });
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
  assert.throws(() => line([close(1, '10', '100'), close(1, '10', '100')]), /not in order/);
  for (const [to, from] of [['0', '1'], ['1', '0']] as const) assert.throws(() => line([close(0, '10', '100'), close(1, '10', '50')], { splits: [split(1, to, from)] }), /above zero/);
});

test('a split followed late and a trade on that same day: a flat account stays flat, both ways round', () => {
  // $1,000 in cash and 10 shares at $100. The share splits on day 1, the account shows it on day 2 and sells that day.
  for (const [s, price, after] of [[split(1), '50', 20], [split(1, '1', '2', 'reverse_split'), '200', 5]] as const) for (const part of [1, 0.6, 0.4, 0]) for (const missing of [false, true]) {
    const sold = after * part, left = after - sold, cash = 100_000n + BigInt(Math.round(sold * Number(price) * 100));
    const closes = [close(0, '10', '100'), ...(missing ? [] : [close(1, '10', price)]), close(2, String(left), price, cash), close(3, String(left), price, cash)];
    const out = line(closes, { splits: [s], fills: part ? [fill(2, 'sell', String(sold), price)] : [] });
    assert.deepEqual([out.values, out.rows.filter(r => r[1] === 'not_explained')], [closes.map(() => 200_000n), []], `${s.kind} ${part} ${missing}`);
  }
  const bought = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '24', '50', 80_000n)], { splits: [split(1)], fills: [fill(2, 'buy', '4', '50')] });
  assert.deepEqual(bought.values, FLAT.slice(0, 3));
});

test('sold before the account follows: it gets the new shares for what it has left, or for all it had at the split', () => {
  const before = [close(0, '10', '100'), close(1, '10', '50'), close(2, '5', '50', 125_000n)], over = { splits: [split(1)], fills: [fill(2, 'sell', '5', '50')] };
  assert.deepEqual(line([...before, close(3, '10', '50', 125_000n)], over).values, FLAT);
  const whole = line([...before, close(3, '15', '50', 125_000n)], over);
  assert.deepEqual([whole.values, whole.rows.at(-1)], [FLAT, [DAYS[3], 'split_followed', d('-5'), -25_000n]]);
  // All between two closes: half sold, then the new shares for the other half, and those sold as well.
  const between = line([close(0, '10', '100'), close(3, '0', '0', 175_000n)], { splits: [split(1)], fills: [fill(2, 'sell', '5', '50'), fill(3, 'sell', '10', '50')] });
  assert.deepEqual([between.values, between.rows.filter(r => r[1] === 'not_explained')], [[200_000n, 200_000n], []]);
  // One share at $90, 3 for 2, sold before the account follows with its half share, rounded down by the broker.
  for (const [half, worth] of [['0.5', 109_000n], ['0.499999999', 108_999n]] as const) { // the broker's own value is a cent less
    const rest = line([close(0, '1', '90'), close(1, '1', '60'), close(2, '0', '0', 106_000n), close(3, half, '60', 106_000n)], { splits: [split(1, '3', '2')], fills: [fill(2, 'sell', '1', '60')] });
    assert.deepEqual([rest.values, rest.rows.at(-1)![1]], [[109_000n, 109_000n, 109_000n, worth], 'split_followed'], half);
  }
  const all = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '0', '0', 150_000n), close(3, '10', '50', 150_000n)], { splits: [split(1)], fills: [fill(2, 'sell', '10', '50')] });
  assert.deepEqual([all.values, all.rows.filter(r => r[1] === 'not_explained')], [FLAT, []]);
});

test('5,000 made-up accounts: a split carried out, left out or followed late, with trades before it and from the day it is followed on, are worth what they are worth', () => {
  let seed = 7; // mulberry32: whole-number steps, so it does not fall into a short circle
  const pick = (n: number): number => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * n);
  };
  for (let k = 0; k < 5_000; k++) {
    const [up, down] = [[2, 1], [3, 1], [1, 2], [1, 5]][pick(4)]!, on = 1 + pick(3), follows = on + pick(4); // past the last day: never
    let real = 30 + 30 * pick(5), raw = real, price = 100, cash = 1_000_000;
    const closes: LineClose[] = [], wanted: bigint[] = [], fills: LineFill[] = [];
    for (let day = 0; day < 5; day++) {
      price += pick(9) - 4;
      if (day === on) { real = (real * up!) / down!; price = (price * down!) / up!; }
      if (day === follows) raw = real;
      if (day > 0 && raw === real && pick(2)) {
        const buy = pick(2) === 1, qty = buy ? 5 * pick(7) : pick(3) === 0 ? raw : Math.floor(raw / 2);
        if (qty > 0) { fills.push(fill(day, buy ? 'buy' : 'sell', String(qty), price.toFixed(9))); raw += buy ? qty : -qty; real = raw; cash += (buy ? -1 : 1) * qty * price * 100; }
      }
      if (pick(6) === 0 && day > 0 && day !== 4) continue; // that close is missing
      closes.push({ date: DAYS[day]!, at: `${DAYS[day]!}T21:05:00Z`, valueCents: BigInt(Math.round(cash + raw * price * 100)), positions: raw ? [{ symbol: 'A', qty: d(String(raw)), price: d(price.toFixed(9)) }] : [] });
      wanted.push(BigInt(Math.round(cash + real * price * 100)));
    }
    const { points, corrections } = correctedLine({ closes, fills, splits: [split(on, String(up), String(down))], events: [], paid: [], payments: [] });
    for (const [j, p] of points.entries()) assert.ok(p.valueCents - wanted[j]! <= 3n && wanted[j]! - p.valueCents <= 3n, `account ${k}: ${p.valueCents} for ${wanted[j]!}`);
    assert.ok(!corrections.some(c => c.kind === 'not_explained'), `account ${k}`);
  }
});

const paidIn = (k: number, cents: bigint | null, over: Partial<LinePayment> = {}): LinePayment => ({ id: 'pay', at: DAYS[k]!, cents, shares: null, clear: true, ...over });
test('money paid in or out is no gain and no loss: each day counts without it, and the days are chained', () => {
  // $2,000, then $10,000 comes in on a flat day, then the shares gain 10%, then $5,000 goes out while they fall back.
  const closes = [close(0, '10', '100'), close(1, '10', '100', 1_100_000n), close(2, '10', '110', 1_100_000n), close(3, '10', '100', 600_000n)];
  const out = line(closes, { payments: [paidIn(1, 1_000_000n), paidIn(3, -500_000n, { id: 'out' })] });
  // Day 2 is 1,210,000 / 1,200,000. Day 3 is (700,000 + 500,000) / 1,210,000.
  assert.deepEqual(out.values, [200_000n, 200_000n, 201_667n, 200_000n]);
  assert.deepEqual(out.rows, [[DAYS[1], 'paid_in', 0n, -1_000_000n], [DAYS[3], 'paid_out', 0n, 500_000n]]);
  assert.deepEqual(out.raw, [200_000n, 1_200_000n, 1_210_000n, 700_000n]);
  assert.deepEqual(line(closes, { payments: [paidIn(0, 5n)] }).rows, []); // before the start
  // At the very moment of a close it is in that close, and not in the next one as well.
  assert.deepEqual(line(closes, { payments: [paidIn(1, 1_000_000n, { at: closes[1]!.at })] }).rows, [[DAYS[1], 'paid_in', 0n, -1_000_000n]]);
});

test('all of it paid out and some paid in again; shares that come in; and what may be no payment is never a gain', () => {
  const empty = line([close(0, '0', '0', 100n), close(1, '0', '0', 0n), close(2, '0', '0', 0n), close(3, '0', '0', 500n), close(4, '0', '0', 1_000n)], { payments: [paidIn(1, -100n), paidIn(3, 500n)] });
  assert.deepEqual(empty.values, [100n, 100n, 100n, 100n, 200n]);
  const shares = line([close(0, '10', '100'), close(1, '15', '100')], { payments: [paidIn(1, null, { shares: { symbol: 'A', qty: d('5') }, clear: false })] });
  assert.deepEqual([shares.values, shares.rows.map(r => r[1])], [[200_000n, 200_000n], ['not_explained', 'paid_in']]);
  const other = (cents: bigint) => line([close(0, '0', '0', 10_000n), close(1, '0', '0', 10_000n + cents)], { payments: [paidIn(1, cents, { clear: false })] });
  assert.deepEqual([other(500n).values, other(500n).rows.map(r => r[1])], [[10_000n, 10_000n], ['not_explained', 'paid_in']]);
  assert.deepEqual([other(-500n).values, other(-500n).rows.map(r => r[1])], [[10_000n, 9_500n], ['not_explained']]); // a loss stays one
});

test('the fee of a coin explains up to a quarter of a percent of what was bought, now or at the next close, and no more', () => {
  const coin = (k: number, qty: string, cash: bigint): LineClose => ({ date: DAYS[k]!, at: `${DAYS[k]!}T21:05:00Z`, valueCents: cash, positions: [{ symbol: 'C/USD', qty: d(qty), price: d('100') }] });
  const kinds = (...qty: string[]): unknown[] => line([coin(0, '1', 0n), ...qty.map((q, k) => coin(k + 1, q, 0n))], { fills: [{ ...fill(1, 'buy', '4', '100'), symbol: 'C/USD' }] }).rows.map(r => [r[0], r[1]]);
  assert.deepEqual([kinds('4.99'), kinds('5', '4.99'), kinds('5'), kinds('4.98'), kinds('5.01'), kinds('5', '5', '4.99')],
    [[], [], [], [[DAYS[1], 'not_explained']], [[DAYS[1], 'not_explained']], [[DAYS[3], 'not_explained']]]);
  assert.deepEqual(line([close(0, '6', '100'), close(1, '9.99', '100')], { fills: [fill(1, 'buy', '4', '100')] }).rows.map(r => r[1]), ['not_explained']); // a share has no such fee
});

test('a holding without a price at one close does not stop the line: the last price counts, and with none ever it is marked', () => {
  const none = (c: LineClose): LineClose => ({ ...c, positions: c.positions.map(p => ({ ...p, price: null })) });
  assert.deepEqual(line([close(0, '10', '100'), close(1, '10', '50'), none(close(2, '10', '50'))], { splits: [split(1)] }).values, FLAT.slice(0, 3));
  assert.deepEqual(line([none(close(0, '10', '100')), none(close(1, '10', '50'))], { splits: [split(1)] }).rows.map(r => r[1]), ['split', 'not_explained']);
});

test('an account that shows an odd number after a listed split is marked, and the missing shares are not counted on top of it', () => {
  // 2 for 1 on 10 shares. 19 and 22 are nearest to a split carried out; 9 is nearest to one left out, so 10 are missing beside it.
  for (const [shows, worth] of [['19', 195_000n], ['22', 210_000n], ['9', 195_000n]] as const) {
    const out = line([close(0, '10', '100'), close(1, shows, '50')], { splits: [split(1)] });
    assert.deepEqual([out.values[1], out.rows.filter(r => r[1] === 'not_explained').length], [worth, 1], shows);
  }
});

test('shares that come in under a name without any price are marked, and count for nothing', () => {
  const bare = (k: number, qty: string): LineClose => ({ ...close(k, qty, '1', 100_000n), valueCents: 100_000n, positions: qty === '0' ? [] : [{ symbol: 'A', qty: d(qty), price: null }] });
  const out = line([bare(0, '0'), bare(1, '5')], { payments: [paidIn(1, null, { shares: { symbol: 'A', qty: d('5') }, clear: false })] });
  assert.deepEqual([out.values, out.rows], [[100_000n, 100_000n], [[DAYS[1], 'not_explained', 0n, 0n]]]);
});

test('a sale written down when the account shows nothing any more: the day is marked and the line goes on', () => {
  const out = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '0', '0'), close(3, '0', '0')], { splits: [split(1)], fills: [fill(3, 'sell', '1', '50')] });
  assert.equal(out.values.length, 4);
  assert.ok(out.rows.some(r => r[0] === DAYS[3] && r[1] === 'not_explained'));
});

test('two explanations as near as each other mark the day, and a small change that no split explains is not taken for a rest', () => {
  // 1 share, 2 for 1, half of it sold: 1.5 left if the split came first, 1 if it came after. 1.25 is as far from both.
  const between = line([close(0, '1', '90'), close(2, '1.25', '45')], { splits: [split(1)], fills: [fill(2, 'sell', '0.5', '45')] });
  assert.deepEqual(between.rows.filter(r => r[1] === 'not_explained').length, 1);
  // 3 for 2 is left out, then 2 for 1. 2 shares if only the second is carried out, 3 if both are: 2.5 is as far from each, and no cash moved.
  const both = line([close(0, '1', '90'), close(1, '1', '60'), close(2, '2.5', '30')], { splits: [split(1, '3', '2'), split(2)] });
  assert.deepEqual(both.rows.filter(r => r[1] === 'not_explained').length, 1);
  // All sold after a split that was left out, and some days later a fifth of a share is there.
  const later = line([close(0, '10', '100'), close(1, '10', '50'), close(2, '0', '0'), close(3, '0.2', '50')], { splits: [split(1)], fills: [fill(2, 'sell', '10', '50')] });
  assert.deepEqual(later.rows.filter(r => r[0] === DAYS[3]).map(r => r[1]), ['not_explained']);
});
