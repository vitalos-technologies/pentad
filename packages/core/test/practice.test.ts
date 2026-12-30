import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDecimal as d } from '../src/decimal.ts';
import { practiceResult, type PracticeBuy, type PracticeInput } from '../src/practice.ts';
import { SHARE_PRICE_STEPS, singleStep } from '../src/sizing.ts';

/** Monday 4 to Friday 8 January 2027. "open high low close". */
const DAYS = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08'];
const bars = (text: string, days = DAYS): [string, bigint, bigint, bigint, bigint][] => text.split(' | ').map((t, k) => { const [o, h, l, c] = t.split(' ').map(p => d(p)) as [bigint, bigint, bigint, bigint]; return [days[k]!, o, h, l, c]; });
const buy = (symbol: string, over: Partial<PracticeBuy> = {}): PracticeBuy => ({ symbol, assetClass: 'us_equity', priceSteps: SHARE_PRICE_STEPS, day: DAYS[0]!, session: DAYS[0]!, qty: d('40'), limitPrice: d('100.35'), referencePrice: d('100'), ...over });
const run = (buys: PracticeBuy[], prices: Record<string, [string, bigint, bigint, bigint, bigint][]>, over: Partial<PracticeInput> = {}) => practiceResult({
  startingCashCents: 10_000_000n, stopLossBps: 800n, costBps: { us_equity: 5n, crypto: 25n }, buys, sessions: DAYS,
  bars: new Map(Object.entries(prices).map(([s, all]) => [s, all.map(([date, open, high, low, close]) => ({ date, open, high, low, close }))])), ...over,
});
const FLAT = '100 100 100 100';
const fate = (r: ReturnType<typeof run>): unknown[] => r.buys.map(b => b.fate);

test('bought at the next opening and held: the gain less the cost of the one trade', () => {
  const r = run([buy('A')], { A: bars(`${FLAT} | 100 101 99 100 | ${FLAT} | ${FLAT} | 105 110 105 110`) });
  assert.deepEqual([fate(r), r.costCents, r.cashCents, r.valueCents], [['held'], 200n, 10_000_000n - 400_000n - 200n, 10_000_000n + 40_000n - 200n]); // 5 basis points of $4,000; 40 x $10
  assert.deepEqual([r.buys[0]!.paid, r.buys[0]!.last], [d('100'), d('110')]);
});

test('an opening above the limit: bought at the limit only when the price falls through it, and for that one session', () => {
  assert.deepEqual(fate(run([buy('A')], { A: bars(`${FLAT} | 102 103 100.35 102 | 100 100 100 100`) })), ['not filled']); // touched, not through; the day after does not count
  const r = run([buy('A')], { A: bars(`${FLAT} | 102 103 100.34 102`) });
  assert.deepEqual([fate(r), r.buys[0]!.paid], [['held'], d('100.35')]);
  assert.deepEqual(fate(run([buy('A')], { A: [...bars(FLAT), ...bars(FLAT, ['2027-01-06'])] })), ['no price that day']); // and it is not bought the day after
});

test('a stop 8% under what was paid sells at the stop, or at an opening below it; the name can be bought again after', () => {
  const at = (day: string): bigint | null => run([buy('A')], { A: bars(`${FLAT} | ${FLAT} | ${day}`) }).buys[0]!.last;
  assert.equal(at('100 100 92.01 95'), d('95')); // not touched
  assert.equal(at('100 100 92 95'), d('92'));
  assert.equal(at('90 95 89 95'), d('90'));
  const same = run([buy('A')], { A: bars(`${FLAT} | 100 100 80 85`) }); // on the day itself: at the stop, because the opening was the buy
  assert.deepEqual([fate(same), same.buys[0]!.last], [['sold by its stop'], d('92')]);
  const again = run([buy('A'), buy('A', { day: DAYS[1]!, session: DAYS[1]!, referencePrice: d('85'), limitPrice: d('85.3') })], { A: bars(`${FLAT} | 100 100 80 85 | 85 86 84 85`) });
  assert.deepEqual(fate(again), ['sold by its stop', 'held']);
  assert.equal(again.costCents, 554n);
  assert.equal(again.valueCents, 10_000_000n - 32_000n - 200n - 184n - 170n); // 40 x $8 lost; 5 basis points of $4,000, $3,680 and $3,400
});

test('proposed again while it is held, or on the last evening, buys nothing more', () => {
  const r = run([buy('A'), buy('A', { day: DAYS[1]!, session: DAYS[1]! }), buy('B', { day: DAYS[4]!, session: DAYS[4]! })], { A: bars(Array(5).fill(FLAT).join(' | ')), B: bars(Array(5).fill(FLAT).join(' | ')) });
  assert.deepEqual([fate(r), r.valueCents], [['held', 'still held from before', 'waits for its first price'], 9_999_800n]);
});

test('no more is bought than there is cash for, its cost included', () => {
  const big = { qty: d('500') }, one = { A: bars(`${FLAT} | ${FLAT}`), B: bars(`${FLAT} | ${FLAT}`) };
  assert.deepEqual(fate(run([buy('A', big), buy('B', big)], one)), ['held', 'no cash left']);
  assert.deepEqual(fate(run([buy('A', big), buy('B', { qty: d('499.5') })], one)), ['held', 'held']);
  assert.deepEqual(fate(run([buy('A', big), buy('B', { qty: d('499.6') })], one)), ['held', 'no cash left']); // $49,960 of the $49,975 left, and $24.98 of cost
});

test('a coin fills at the next UTC day\'s opening or not at all, weekends too, and its stop sells 1% lower', () => {
  const coin = buy('C/USD', { assetClass: 'crypto', priceSteps: singleStep(d('0.01')), limitPrice: d('101') }), weekend = ['2027-01-08', '2027-01-09', '2027-01-10', '2027-01-11'];
  const sessions = ['2027-01-08', '2027-01-11'], friday = { ...coin, day: '2027-01-08', session: '2027-01-08' };
  const held = run([friday], { 'C/USD': bars(`${FLAT} | 101 120 100 110 | ${FLAT} | ${FLAT}`, weekend) }, { sessions });
  assert.deepEqual([fate(held), held.buys[0]!.paid, held.costCents], [['held'], d('101'), 1_010n]); // 25 basis points of $4,040
  assert.deepEqual(fate(run([friday], { 'C/USD': bars(`${FLAT} | 101.01 120 90 110`, weekend) }, { sessions })), ['not filled']);
  const sold = run([friday], { 'C/USD': bars(`${FLAT} | 100 100 100 100 | 95 95 92 94`, weekend) }, { sessions });
  assert.deepEqual([fate(sold), sold.buys[0]!.last], [['sold by its stop'], d('91.08')]);
  assert.equal(run([friday], { 'C/USD': bars(`${FLAT} | 100 100 100 100 | 80 95 79 94`, weekend) }, { sessions }).buys[0]!.last, d('80'));
});

test('a coin of the evening before is too new to say: its day is not over when the report is written', () => {
  const coin = buy('C/USD', { assetClass: 'crypto', priceSteps: singleStep(d('0.01')), limitPrice: d('101') }), two = DAYS.slice(0, 2), prices = { 'C/USD': bars(FLAT) };
  assert.deepEqual(fate(run([coin], prices, { sessions: two })), ['waits for its first price']);
  assert.deepEqual(fate(run([coin], prices, { sessions: DAYS.slice(0, 3) })), ['no price that day']); // a day later it should have been there
  assert.deepEqual(fate(run([coin], { 'C/USD': bars(`${FLAT} | ${FLAT}`) }, { sessions: DAYS.slice(0, 3) })), ['held']);
});

test('a coin proposed at the weekend before the first session is bought the day after, not at a later opening', () => {
  const coin = (day: string): PracticeBuy => buy('C/USD', { assetClass: 'crypto', priceSteps: singleStep(d('0.01')), limitPrice: d('101'), day, session: day });
  const prices = { 'C/USD': bars(`99 100 99 100 | ${FLAT} | 110 110 110 110`, ['2027-01-03', ...DAYS]) };
  for (const [day, paid] of [['2027-01-02', '99'], ['2027-01-03', '100']] as const) assert.deepEqual([day, run([coin(day)], prices).buys[0]!.paid], [day, d(paid)]);
});

test('a split since the evening changes nothing: the prices are halved, and twice as many are bought', () => {
  const r = run([buy('A')], { A: bars('50 50 50 50 | 50 50.5 49.5 50 | 55 55 55 55') });
  assert.deepEqual([fate(r), r.valueCents], [['held'], 10_000_000n + 40_000n - 200n]);
  assert.deepEqual(fate(run([buy('A')], { A: bars('50 50 50 50 | 51 52 50.18 51') })), ['not filled']); // its limit is 50.175 now
});

test('no session is an error, and nothing proposed is the cash', () => {
  assert.throws(() => run([], {}, { sessions: [] }), /no session/);
  assert.deepEqual(run([], {}), { valueCents: 10_000_000n, cashCents: 10_000_000n, costCents: 0n, buys: [] });
});
