import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal as d } from '../src/decimal.ts';
import { costOf } from '../src/holding.ts';
import { profitOf, type AccountAt, type Move, type Profit, type Trade } from '../src/profit.ts';

const T = (day: number): string => `2027-01-${String(day).padStart(2, '0')}T21:00:00.000Z`;
/** Cash in dollars, and holdings as "symbol quantity value in dollars". */
const at = (day: number, cash: number, ...held: string[]): AccountAt => ({ at: T(day), cashCents: BigInt(cash * 100), holdings: held.map(h => { const [symbol, qty, value] = h.split(' ') as [string, string, string]; return { symbol, qty: d(qty), valueCents: BigInt(Math.round(Number(value) * 100)) }; }) });
const trade = (day: number, side: 'buy' | 'sell', symbol: string, qty: string, dollars: number, ours = true): Trade => ({ at: `2027-01-${String(day).padStart(2, '0')}T15:00:00.000Z`, side, symbol, qty: d(qty), cents: BigInt(dollars * 100), ours });
const move = (day: number, kind: Move['kind'], cents: number | null, symbol: string | null = null, qty: string | null = null): Move => ({ at: `2027-01-${String(day).padStart(2, '0')}T00:00:00.000Z`, kind, symbol, cents: cents === null ? null : BigInt(cents), qty: qty === null ? null : qty.startsWith('-') ? -d(qty.slice(1)) : d(qty) });
const adds = (p: Profit): void => {
  assert.equal(p.gainCents + p.incomeCents + p.feesCents + p.paidCents + p.notExplainedCents, p.changeCents);
  if (p.madeCents !== null && p.openCents !== null) assert.equal(p.madeCents + p.openCents, p.gainCents);
  else assert.deepEqual([p.madeCents, p.openCents, p.costNotKnown.length > 0], [null, null, true]);
};
const run = (from: AccountAt, to: AccountAt, trades: Trade[] = [], moves: Move[] = []): Profit => { const p = profitOf(from, to, trades, moves); adds(p); return p; };

test('bought, half sold, dividend and fee: each part by hand', () => {
  // 10 bought at $100. Five sold at $120: $100 made. The other five cost $500 and are worth $550.
  const p = run(at(4, 10_000), at(8, 9_606, 'A 5 550'), [trade(5, 'buy', 'A', '10', 1000), trade(6, 'sell', 'A', '5', 600)], [move(7, 'dividend', 700, 'A'), move(7, 'fee', -100)]);
  assert.deepEqual(p, { changeCents: 15_600n, madeCents: 10_000n, openCents: 5_000n, gainCents: 15_000n, incomeCents: 700n, feesCents: -100n, paidCents: 0n, notExplainedCents: 0n,
    names: [{ symbol: 'A', madeCents: 10_000n, openCents: 5_000n, gainCents: 15_000n }], costNotKnown: [], notExplained: { names: [], cashCents: 0n } });
});

test('a period that begins with a holding counts only what changed in it; the cost goes back to the first buy', () => {
  const trades = [trade(2, 'buy', 'A', '10', 1000), trade(6, 'sell', 'A', '10', 1300)];
  // Up $200 before the period, and $100 in it. All of the $300 was made in it by selling, and $200 of open gains went.
  const p = run(at(4, 0, 'A 10 1200'), at(8, 1300), trades);
  assert.deepEqual([p.madeCents, p.openCents, p.gainCents, p.changeCents], [30_000n, -20_000n, 10_000n, 10_000n]);
  const still = run(at(4, 0, 'A 10 1200'), at(5, 0, 'A 10 1150'), trades);
  assert.deepEqual([still.madeCents, still.openCents], [0n, -5_000n]);
});

test('a coin sold down to a crumb: the fee that was taken in the coin leaves its cost known', () => {
  // 100 bought for $1,000, of which 0.25 went as the fee; 99.7 sold for $1,100, and 0.05 is left, worth 55 cents.
  const p = run(at(4, 5000), { at: T(8), cashCents: 510_000n, holdings: [{ symbol: 'C/USD', qty: d('0.05'), valueCents: 55n }] }, [trade(5, 'buy', 'C/USD', '100', 1000), trade(6, 'sell', 'C/USD', '99.7', 1100)]);
  // What was sold cost 99.7% of $1,000; the rest of the cost, $3.00, stays with what is left.
  assert.deepEqual([p.madeCents, p.openCents, p.gainCents, p.costNotKnown], [10_300n, -245n, 10_055n, []]);
  // A holding begins anew after one that was sold whole: what was bought before says nothing of its fee.
  const again = run(at(4, 5000), { at: T(8), cashCents: 500_000n, holdings: [{ symbol: 'C/USD', qty: d('0.9'), valueCents: 900n }] }, [trade(5, 'buy', 'C/USD', '100', 1000), trade(6, 'sell', 'C/USD', '100', 1010), trade(7, 'buy', 'C/USD', '1', 10)]);
  assert.equal(again.madeCents, null);
  // Far more gone than a fee is no fee.
  const lost = run(at(4, 5000), { at: T(8), cashCents: 450_000n, holdings: [{ symbol: 'C/USD', qty: d('40'), valueCents: 40_000n }] }, [trade(5, 'buy', 'C/USD', '100', 1000), trade(6, 'sell', 'C/USD', '50', 500)]);
  assert.deepEqual(lost.notExplained.names, ['C/USD']);
});

test('a coin sold off and bought again: the rest of its fee does not go on into the new holding, and a buy moves no gain', () => {
  const trades = [trade(5, 'buy', 'C/USD', '1', 1000), trade(6, 'sell', 'C/USD', '0.9975', 1100), trade(7, 'buy', 'C/USD', '1', 2000)];
  const before = run(at(4, 5000), at(6, 5100), trades), after = run(at(4, 5000), at(8, 3100, 'C/USD 0.9975 2050'), trades);
  assert.deepEqual([before.madeCents, after.madeCents, after.openCents], [10_000n, 10_000n, 5_000n]);
  assert.deepEqual(costOf(trades, d('0.9975'), 'crypto'), { cents: 200_000n, average: d('2005.01'), since: trades[2]!.at });
  // A rest that is really held, because no fee was taken in the coin, keeps its cost and its beginning.
  assert.deepEqual(costOf(trades, d('1.0025'), 'crypto'), { cents: 200_250n, average: d('1997.51'), since: trades[0]!.at });
  // Of a share any rest is held.
  assert.equal(costOf(trades, d('1.0025'), 'us_equity')?.cents, 200_250n);
  assert.equal(costOf(trades, d('0.9975'), 'us_equity'), null);
});

test('sold out and bought again: the second cost is its own', () => {
  const p = run(at(4, 5000), at(8, 4200, 'A 10 990'), [trade(5, 'buy', 'A', '10', 1000), trade(6, 'sell', 'A', '10', 1100), trade(7, 'buy', 'A', '10', 900)]);
  assert.deepEqual([p.madeCents, p.openCents], [10_000n, 9_000n]);
});

test('money paid in is no gain and money taken out no loss, shares too', () => {
  const p = run(at(4, 100), at(8, 550), [], [move(5, 'transfer', 50_000), move(6, 'transfer', -5_000)]);
  assert.deepEqual([p.paidCents, p.gainCents, p.changeCents], [45_000n, 0n, 45_000n]);
  const shares = run(at(4, 100), at(8, 100, 'A 10 1000'), [], [move(5, 'transfer', null, 'A', '10')]);
  assert.deepEqual([shares.paidCents, shares.gainCents, shares.costNotKnown], [100_000n, 0n, ['A']]);
  const gone = run(at(4, 100, 'A 10 1000'), at(8, 100), [trade(2, 'buy', 'A', '10', 800)], [move(5, 'transfer', null, 'A', '-10')]);
  assert.deepEqual([gone.paidCents, gone.gainCents], [-100_000n, 0n]);
});

test('what no record explains stands by itself and never in a gain', () => {
  const cash = run(at(4, 100), at(8, 130));
  assert.deepEqual([cash.notExplainedCents, cash.gainCents, cash.notExplained], [3_000n, 0n, { names: [], cashCents: 3_000n }]);
  const named = run(at(4, 100), at(8, 130), [], [move(5, 'other', 3_000)]); // the broker did not say what it was
  assert.equal(named.notExplainedCents, 3_000n);
  const shares = run(at(4, 1000, 'B 1 50'), at(8, 0, 'A 12 1200', 'B 1 60'), [trade(5, 'buy', 'A', '10', 1000), trade(2, 'buy', 'B', '1', 40)]);
  assert.deepEqual([shares.notExplainedCents, shares.notExplained.names, shares.gainCents, shares.names[0]], [20_000n, ['A'], 1_000n, { symbol: 'A', madeCents: null, openCents: null, gainCents: null }]);
  assert.deepEqual([shares.madeCents, shares.openCents], [0n, 1_000n]); // the other name's
});

test('without a cost the gain is known and not told apart, for that name and for the whole', () => {
  // Bought in the broker's own app.
  const p = run(at(4, 1000, 'B 1 50'), at(8, 0, 'A 10 1100', 'B 1 60'), [trade(2, 'buy', 'B', '1', 40), trade(5, 'buy', 'A', '10', 1000, false)]);
  assert.deepEqual([p.gainCents, p.madeCents, p.openCents, p.costNotKnown], [11_000n, null, null, ['A']]);
  assert.deepEqual(p.names[1], { symbol: 'B', madeCents: 0n, openCents: 1_000n, gainCents: 1_000n });
  // A split doubles what is held: no gain, and the cost is not known after it, as on the holding's own screen.
  const split = run(at(4, 0, 'A 10 1000'), at(8, 0, 'A 20 1020'), [trade(2, 'buy', 'A', '10', 900)], [move(6, 'split', null, 'A', '10')]);
  assert.deepEqual([split.gainCents, split.notExplainedCents, split.costNotKnown], [2_000n, 0n, ['A']]);
});

test('a coin\'s fee taken in the coin is a small loss; more than that is not explained; a share has no such fee', () => {
  const buy = (symbol: string): Trade[] => [trade(5, 'buy', symbol, '10', 1000)];
  const p = run(at(4, 1000), at(8, 0, 'C/USD 9.975 997.5'), buy('C/USD'));
  assert.deepEqual([p.gainCents, p.madeCents, p.openCents, p.notExplainedCents], [-250n, 0n, -250n, 0n]);
  assert.deepEqual(run(at(4, 1000), at(8, 0, 'C/USD 9.9 990'), buy('C/USD')).notExplained.names, []);
  assert.deepEqual(run(at(4, 1000), at(8, 0, 'C/USD 9.89 989'), buy('C/USD')).notExplained.names, ['C/USD']);
  assert.deepEqual(run(at(4, 1000), at(8, 0, 'C/USD 10.01 1001'), buy('C/USD')).notExplained.names, ['C/USD']);
  assert.deepEqual(run(at(4, 1000), at(8, 0, 'A 9.975 997.5'), buy('A')).notExplained.names, ['A']);
});

test('only what happened after the first moment and up to the last counts', () => {
  const inside = [{ ...trade(5, 'buy', 'A', '1', 10), at: T(8) }], outside = [{ ...trade(5, 'buy', 'A', '1', 10), at: T(4) }];
  assert.equal(run(at(4, 10), at(8, 0, 'A 1 10'), inside).notExplainedCents, 0n);
  assert.deepEqual(run(at(4, 10), at(8, 0, 'A 1 10'), outside).notExplained, { names: ['A'], cashCents: -1_000n });
  assert.throws(() => profitOf(at(8, 0), at(4, 0), [], []), RangeError);
});

test('the parts add up over many mixed accounts, whatever is missing', () => {
  let seed = 7; const r = (n: number): number => { seed = (seed * 48_271) % 2_147_483_647; return seed % n; };
  for (let k = 0; k < 3_000; k++) {
    const S = ['A', 'B', 'C/USD'], account = (day: number): AccountAt => at(day, r(5000), ...S.filter(() => r(3)).map(s => `${s} ${r(9) + 1} ${r(900)}.${r(90) + 10}`));
    const trades = Array.from({ length: r(6) }, () => trade(1 + r(9), r(2) ? 'buy' : 'sell', S[r(3)]!, String(1 + r(5)), r(500), r(4) > 0)).sort((a, b) => (a.at < b.at ? -1 : 1));
    const moves = Array.from({ length: r(4) }, () => move(1 + r(9), (['dividend', 'fee', 'transfer', 'split', 'other'] as const)[r(5)]!, r(3) ? r(900) - 450 : null, r(2) ? S[r(3)]! : null, r(2) ? String(1 + r(3)) : null));
    run(account(4), account(8), trades, moves);
  }
});
