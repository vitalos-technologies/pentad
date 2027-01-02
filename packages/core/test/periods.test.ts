import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal as d } from '../src/decimal.ts';
import { periodsOf } from '../src/periods.ts';
import { profitOf, type Move, type Trade } from '../src/profit.ts';

const LEAST = 1_000n, T = (n: number): string => new Date(Date.UTC(2027, 0, 4, 15) + n * 3_600_000).toISOString();
const trade = (n: number, side: 'buy' | 'sell', qty: string, dollars: number, over: Partial<Trade> = {}): Trade => ({ at: T(n), side, symbol: 'A', qty: d(qty), cents: BigInt(Math.round(dollars * 100)), ours: true, ...over });
const coin = (n: number, side: 'buy' | 'sell', qty: string, dollars: number): Trade => trade(n, side, qty, dollars, { symbol: 'C/USD' });
const move = (n: number, kind: Move['kind'], qty: string, symbol = 'A'): Move => ({ at: T(n), kind, symbol, cents: null, qty: qty.startsWith('-') ? -d(qty.slice(1)) : d(qty) });
const told = (trades: Trade[], moves: Move[] = [], held: bigint | null = null): unknown[] => periodsOf(trades[0]?.symbol ?? 'A', trades, moves, LEAST, held).map(p => [p.from, p.to, p.trades.length, p.gainCents]);

test('a part sale closes nothing, the sale of the rest does, and a later buy begins a new time', () => {
  const trades = [trade(1, 'buy', '6', 600), trade(2, 'buy', '4', 440), trade(3, 'sell', '5', 600), trade(4, 'sell', '5', 500), trade(9, 'buy', '1', 100)];
  assert.deepEqual(told(trades.slice(0, 3)), [[T(1), null, 3, null]]);
  // $1,100 for what cost $1,040.
  assert.deepEqual(told(trades), [[T(1), T(4), 4, 6_000n], [T(9), null, 1, null]]);
  assert.deepEqual(told([]), []);
});

test('a split changes how many there are and no money', () => {
  assert.deepEqual(told([trade(1, 'buy', '10', 1000), trade(5, 'sell', '40', 1100)], [move(3, 'split', '30')]), [[T(1), T(5), 2, 10_000n]]);
});

test('the outcome is not told when shares came or went without a trade, or were bought in no record', () => {
  assert.deepEqual(told([trade(1, 'buy', '10', 1000), trade(5, 'sell', '15', 1500)], [move(3, 'transfer', '5')]), [[T(1), T(5), 2, null]]);
  assert.deepEqual(told([trade(1, 'buy', '10', 1000), trade(5, 'sell', '9', 1500)], [move(3, 'other', '-1')]), [[T(1), T(5), 2, null]]);
  assert.deepEqual(told([trade(1, 'buy', '10', 1000), trade(5, 'sell', '12', 1500), trade(6, 'buy', '1', 10), trade(7, 'sell', '1', 12)]), [[T(1), T(5), 2, null], [T(6), T(7), 2, 200n]]);
  assert.deepEqual(told([trade(5, 'sell', '12', 1500)]), [[null, T(5), 1, null]]);
  assert.deepEqual(told([trade(1, 'buy', '10', 1000)], [move(3, 'transfer', '-10')]), [[T(1), T(3), 1, null]]);
});

test('a trade made in the broker\'s own app counts like any other once nothing is held', () => {
  assert.deepEqual(told([trade(1, 'buy', '10', 1000), trade(5, 'sell', '10', 1500, { ours: false })]), [[T(1), T(5), 2, 50_000n]]);
});

test('a coin: its fee is held by nobody, and the next buy begins at nothing', () => {
  const trades = [coin(1, 'buy', '1', 1000), coin(2, 'sell', '0.9975', 1100), coin(3, 'buy', '1', 2000), coin(4, 'sell', '0.9975', 1900)];
  assert.deepEqual(told(trades), [[T(1), T(2), 2, 10_000n], [T(3), T(4), 2, -10_000n]]);
  // The broker may book it as a fee in the coin too.
  assert.deepEqual(told(trades, [move(1.5, 'fee', '-0.0025', 'C/USD')]), [[T(1), T(2), 2, 10_000n], [T(3), T(4), 2, -10_000n]]);
  // Sold a little less than all, and that little is really there and worth more than the smallest order: not over.
  assert.deepEqual(told([coin(1, 'buy', '1', 100_000), coin(2, 'sell', '0.992', 110_000)], [], d('0.008')), [[T(1), null, 2, null]]);
});

test('a coin: a crumb counts as nothing, keeps its cost and takes it into the next time', () => {
  // 2% of $100 is left, worth $2: too little to sell, and more than a fee.
  const trades = [coin(1, 'buy', '100', 100), coin(2, 'sell', '98', 118), coin(3, 'buy', '100', 100), coin(4, 'sell', '102', 122)];
  assert.deepEqual(told(trades.slice(0, 2), [], d('2')), [[T(1), T(2), 2, 2_000n]]); // $118 for what cost $98
  assert.deepEqual(told(trades), [[T(1), T(2), 2, 2_000n], [T(3), T(4), 2, 2_000n]]); // $122 for what cost $102
  // The same share of a large holding is no crumb.
  assert.deepEqual(told([coin(1, 'buy', '100', 100_000), coin(2, 'sell', '98', 118_000)]), [[T(1), null, 2, null]]);
  // The crumb is sold after all: it belongs to the time it is left of.
  assert.deepEqual(told([...trades.slice(0, 2), coin(3, 'sell', '2', 3)]), [[T(1), T(3), 3, 2_100n]]);
});

test('whatever was traded, each trade stands in one time, and once nothing is held the outcomes are the gains made of Profit and loss', () => {
  let seed = 7;
  const random = (n: number): number => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return Math.floor((seed / 2_147_483_648) * n); };
  let closed = 0, crumbs = 0;
  for (let round = 0; round < 400; round++) {
    const isCoin = round % 2 === 1, symbol = isCoin ? 'C/USD' : 'A', trades: Trade[] = [];
    let really = 0n, n = 0;
    for (let k = 0; k < 14; k++) {
      if (really === 0n || random(3) === 0) {
        const qty = BigInt(1 + random(500)) * 10_000_000n, cents = BigInt(500 + random(500_000));
        trades.push({ at: T(++n), side: 'buy', symbol, qty, cents, ours: random(5) > 0 });
        really += isCoin ? qty - (qty * 25n) / 10_000n : qty; // the fee, in the coin
      } else {
        const qty = random(2) ? really : (really * BigInt(1 + random(99))) / 100n;
        if (qty === 0n) continue;
        trades.push({ at: T(++n), side: 'sell', symbol, qty, cents: BigInt(random(500_000)), ours: random(5) > 0 });
        really -= qty;
      }
    }
    if (really > 0n) trades.push({ at: T(++n), side: 'sell', symbol, qty: really, cents: BigInt(random(500_000)), ours: true });
    const all = periodsOf(symbol, trades, [], LEAST, 0n);
    assert.deepEqual(all.flatMap(p => p.trades), trades);
    for (const p of all) { assert.ok(p.from !== null && p.to !== null && p.from <= p.to); assert.equal(p.soldCents - p.boughtCents, p.trades.reduce((s, t) => s + (t.side === 'sell' ? t.cents : -t.cents), 0n)); }
    for (const [k, p] of all.entries()) if (k) assert.ok(all[k - 1]!.to! < p.from!);
    const cash = trades.reduce((s, t) => s + (t.side === 'sell' ? t.cents : -t.cents), 0n);
    const made = profitOf({ at: T(0), cashCents: 0n, holdings: [] }, { at: T(n + 1), cashCents: cash, holdings: [] }, trades, []).madeCents;
    if (all.every(p => p.gainCents !== null)) { closed++; assert.equal(all.reduce((s, p) => s + p.gainCents!, 0n), made, `round ${round}`); } else crumbs++;
  }
  assert.ok(closed > 300, `${closed} of 400 told, ${crumbs} not`);
});
