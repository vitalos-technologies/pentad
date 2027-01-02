// INT-050 and INT-051: portfolios A and B on paper, their measures, and what past evenings would have said. Every name and price here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import config from '../../../config/intelligence.json' with { type: 'json' };
import sectors from '../../../config/intel-sectors.json' with { type: 'json' };
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import type { ManagerDecision } from '../src/manager.ts';
import { tradingRules } from '../src/rules.ts';
import { valueCents } from '../src/scorecard.ts';
import { SHARE_PRICE_STEPS, singleStep } from '../src/sizing.ts';
import { checkCash, decide, differences, engineSignal, measuresOf, openBook, settle, type Book, type Calls, type Change, type Days, type PlayBar, type Signals, type Terms } from '../src/intel/shadow.ts';
import { judge, replayIntel, type Point } from '../src/intel/past.ts';
import type { DayBar, EventRow, NameFacts, StoryRow } from '../src/intel/rows.ts';

const rules = tradingRules(JSON.parse(readFileSync(new URL('../../../config/trading.json', import.meta.url), 'utf8')));
const START = 10_000_000n, SHARE: Terms = { assetClass: 'us_equity', qtyStep: d('0.001'), priceSteps: SHARE_PRICE_STEPS, fractionable: true }, COIN: Terms = { assetClass: 'crypto', qtyStep: d('0.0001'), priceSteps: singleStep(d('0.01')), fractionable: true };
const terms = new Map([['A', SHARE], ['B', SHARE], ['C/USD', COIN], ...Array.from({ length: 8 }, (_, k): [string, Terms] => [`N${k}`, SHARE])]);
const MON = '2027-03-01', TUE = '2027-03-02', WED = '2027-03-03', THU = '2027-03-04', sessions = new Set([MON, TUE, WED, THU, '2027-03-05']);
const bar = (open: string, high: string, low: string, close: string): PlayBar => ({ open: d(open), high: d(high), low: d(low), close: d(close), fetchedAt: '2027-01-01T00:00:00.000Z' });
const buy = (symbol: string, weight = 4): ManagerDecision => ({ symbol, action: 'buy', weight_pct: weight, reason: `Buys ${symbol}.` }), sell = (symbol: string): ManagerDecision => ({ symbol, action: 'sell', weight_pct: null, reason: `Sells ${symbol}.` });
const calls = (decisions: ManagerDecision[], over: Partial<Calls> = {}): Calls => ({ list: decisions.map(x => ({ symbol: x.symbol, eligible: true })), decisions, signals: new Map(), ...over });
const marks = (of: Record<string, string>): Map<string, bigint> => new Map(Object.entries(of).map(([s, p]) => [s, d(p)]));
const days = (to: string, bars: Record<string, Record<string, PlayBar>>, over: Partial<Days> = {}): Days => ({ to, sessions, bar: (s, day) => bars[s]?.[day], changes: [], terms, marks: new Map(), ...over });
/** Monday evening: $4,000 of A at $50, to be bought at $50.25 at most. */
const monday = (): Book => decide(openBook(MON, START), calls([buy('A')]), { terms, marks: marks({ A: '50' }) }, START, rules).book;
const start = (): bigint => monday().orders[0]!.limit!;

test('both portfolios start alike, and the same calls make the same book', () => {
  const day = (): Book => settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50.5') } }, { marks: marks({ A: '50.5' }) }), rules).book;
  assert.deepEqual(openBook(MON, START), { day: MON, cashCents: START, valueCents: START, holdings: [], orders: [] });
  assert.deepEqual(day(), day());
});

test('a buy fills at the next open within its limit, at the limit when the price trades through it, or not at all', () => {
  const limit = start(), fills = (b: PlayBar | undefined): bigint | null => settle(monday(), days(TUE, b ? { A: { [TUE]: b } } : {}), rules).trades[0]?.price ?? null;
  assert.ok(limit > d('50') && limit < d('51'));
  assert.equal(fills(bar('49.9', '51', '49.8', '50')), d('49.9'));
  assert.equal(fills(bar('52', '52', '50', '50')), limit);
  assert.equal(fills(bar('52', '53', '51.5', '52')), null);
  assert.equal(fills(undefined), null);
  const { book, trades, notFilled } = settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50.5') } }, { marks: marks({ A: '50.5' }) }), rules);
  assert.deepEqual([trades[0]!.decidedOn, trades[0]!.filledOn, notFilled.length], [MON, TUE, 0]);
  assert.deepEqual(checkCash(START, trades, 0n, book.cashCents), []);
  assert.equal(book.valueCents, book.cashCents + valueCents(book.holdings, marks({ A: '50.5' })));
  // A closed exchange fills nothing, and the order waits for the day that is a session.
  assert.equal(settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50.5') } }, { sessions: new Set() }), rules).book.orders.length, 1);
});

test('the stop-loss sells at the stop or at a lower open, and costs are paid both ways', () => {
  const held = settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50.5') } }, { marks: marks({ A: '50.5' }) }), rules).book, stop = held.holdings[0]!.stop;
  assert.ok(stop < d('50') && stop > d('40'));
  const on = (b: PlayBar) => settle(held, days(WED, { A: { [WED]: b } }), rules);
  assert.equal(on(bar('49', '49', '30', '31')).trades[0]!.price, stop);
  assert.equal(on(bar('35', '36', '30', '31')).trades[0]!.price, d('35'));
  assert.equal(on(bar('50', '51', '49.9', '50')).trades.length, 0);
  const { book, trades } = on(bar('35', '36', '30', '31'));
  assert.deepEqual([trades[0]!.why, book.holdings.length, trades[0]!.costCents > 0n], ['Stop-loss', 0, true]);
  assert.deepEqual(checkCash(held.cashCents, trades, 0n, book.cashCents), []);
});

test('what is held of a name that left the list ends at its last known price', () => {
  const held = settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50.5') } }, { marks: marks({ A: '50.5' }) }), rules).book, { book, trades } = settle(held, days(WED, {}, { left: new Set(['A']) }), rules);
  assert.deepEqual([book.holdings.length, trades[0]!.price, trades[0]!.why], [0, d('50.5'), 'It left the list of names']);
});

test('a split changes no value and a cash dividend is paid to whoever holds it on its first day without', () => {
  const held = settle(monday(), days(TUE, { A: { [TUE]: bar('50', '51', '49.8', '50') } }, { marks: marks({ A: '50' }) }), rules).book, own = held.holdings[0]!;
  const changes: Change[] = [{ kind: 'split', symbol: 'A', exDate: WED, newRate: 2n, oldRate: 1n }, { kind: 'dividend', symbol: 'A', exDate: THU, perShare: d('0.5') }, { kind: 'dividend', symbol: 'B', exDate: THU, perShare: d('9') }];
  const { book, trades } = settle(held, days(THU, { A: { [WED]: bar('25', '25.2', '24.9', '25'), [THU]: bar('25', '25.2', '24.9', '25') } }, { changes, marks: marks({ A: '25' }) }), rules);
  assert.equal(trades.length, 0);
  assert.equal(book.holdings[0]!.qty, own.qty * 2n);
  assert.equal(book.holdings[0]!.stop, own.stop / 2n);
  const paid = (own.qty * 2n * d('0.5')) / (ONE * (ONE / 100n));
  assert.equal(book.cashCents, held.cashCents + paid);
  assert.deepEqual(checkCash(held.cashCents, [], paid, book.cashCents), []);
});

test('an evening that is played late holds stops, limits and quantities against prices of their own day, whatever split has come since', () => {
  const splitWed: Change[] = [{ kind: 'split', symbol: 'A', exDate: WED, newRate: 10n * ONE, oldRate: ONE }], fetched = (b: PlayBar, at: string): PlayBar => ({ ...b, fetchedAt: at });
  // Tuesday was not published. On Wednesday evening its bar stands in the past at a tenth of the price it had.
  const tue = fetched(bar('5', '5.1', '4.98', '5'), `${WED}T21:20:00.000Z`), wed = fetched(bar('5', '5.1', '4.98', '5'), `${WED}T21:20:00.000Z`), at = { changes: splitWed, marks: marks({ A: '5' }) };
  const late = settle(monday(), days(WED, { A: { [TUE]: tue, [WED]: wed } }, at), rules);
  // The same two evenings, each played on its day with the prices of that day.
  const first = settle(monday(), days(TUE, { A: { [TUE]: fetched(bar('50', '51', '49.8', '50'), `${TUE}T21:20:00.000Z`) } }, { ...at, marks: marks({ A: '50' }) }), rules), second = settle(first.book, days(WED, { A: { [TUE]: tue, [WED]: wed } }, at), rules);
  assert.deepEqual(late.trades, [...first.trades, ...second.trades]);
  assert.deepEqual(late.book, second.book);
  assert.deepEqual([late.trades.length, late.trades[0]!.price, late.book.holdings[0]!.qty], [1, d('50'), late.trades[0]!.qty * 10n]);
  // Held since Monday: no stop-loss at a tenth. And a reverse split hides no fall.
  const held: Book = { ...openBook(MON, START), holdings: [{ symbol: 'A', qty: d('10'), paid: d('50'), stop: d('46'), since: MON, mark: d('50') }] };
  assert.equal(settle(held, days(WED, { A: { [TUE]: tue, [WED]: wed } }, at), rules).trades.length, 0);
  const fell = settle(held, days(WED, { A: { [TUE]: fetched(bar('400', '400', '300', '300'), `${WED}T21:20:00.000Z`) } }, { changes: [{ kind: 'split', symbol: 'A', exDate: WED, newRate: ONE, oldRate: 10n * ONE }], marks: marks({ A: '300' }) }), rules);
  assert.deepEqual([fell.trades[0]!.why, fell.trades[0]!.price, fell.trades[0]!.filledOn], ['Stop-loss', d('40'), TUE]);
});

test('a split that is listed a day late sells nothing, buys nothing and changes no value, whichever way it goes', () => {
  const held: Book = { ...openBook(MON, START), holdings: [{ symbol: 'A', qty: d('12'), paid: d('50'), stop: d('46'), since: MON, mark: d('50') }], orders: [] }, value = held.cashCents + 60_000n;
  for (const [at, newRate, oldRate, qty] of [['5', 10n, 1n, '120'], ['500', 1n, 10n, '1.2']] as const) {
    const after = bar(at, at, at, at), bars = { A: { [TUE]: after, [WED]: after } }, now = { marks: marks({ A: at }) };
    // On its own day nobody knows of it: a tenth of the price, or ten times as much.
    const tue = settle(held, days(TUE, bars, now), rules);
    assert.deepEqual([tue.trades.length, tue.book.valueCents, tue.book.holdings[0]], [0, value, { ...held.holdings[0]!, waits: TUE }]);
    const change: Change = { kind: 'split', symbol: 'A', exDate: TUE, newRate, oldRate }, wed = settle(tue.book, days(WED, bars, { ...now, changes: [{ ...change, late: true }] }), rules);
    assert.deepEqual([wed.trades.length, wed.book.valueCents, wed.book.holdings[0]!.qty, wed.book.holdings[0]!.mark, wed.book.holdings[0]!.waits], [0, value, d(qty), d(at), undefined]);
    // A sale decided that evening is of what is held after it.
    const sale = decide(tue.book, calls([sell('A')]), { terms, marks: now.marks }, value, rules).book, sold = settle(sale, days(WED, bars, { ...now, changes: [{ ...change, late: true }] }), rules);
    assert.deepEqual(sold.trades.map(t => [t.why, t.qty, t.price]), [['Sells A.', d(qty), d(at)]]);
    // One that was known, and one from before it was bought, are not counted again.
    for (const c of [change, { ...change, exDate: MON, late: true }]) assert.equal(settle({ ...held, holdings: [{ ...held.holdings[0]!, since: c.exDate, mark: d(at), stop: d('1'), paid: d(at) }], day: TUE }, days(WED, bars, { ...now, changes: [c] }), rules).book.holdings[0]!.qty, d('12'));
  }
  // An order from the evening before: it was made at ten times this price.
  assert.deepEqual([settle(monday(), days(TUE, { A: { [TUE]: bar('5', '5', '5', '5') } }), rules)].map(s => [s.trades.length, s.notFilled]), [[0, [{ symbol: 'A', day: TUE }]]]);
});

test('a fall that no split explains, and a session whose bar came a day late, are played the next evening at the prices of their own day', () => {
  const held: Book = { ...openBook(MON, START), holdings: [{ symbol: 'A', qty: d('12'), paid: d('50'), stop: d('46'), since: MON, mark: d('50') }], orders: [] }, sold = (b: Book, bars: Record<string, PlayBar>) => settle(b, days(WED, { A: bars }), rules).trades.map(t => [t.why, t.price, t.filledOn]);
  const crash = bar('20', '21', '18', '19'), none = settle(held, days(TUE, {}), rules).book, fell = settle(held, days(TUE, { A: { [TUE]: crash } }, { marks: marks({ A: '19' }) }), rules).book;
  assert.deepEqual([none, fell].map(b => [b.holdings[0]!.waits, b.holdings[0]!.mark]), [[TUE, d('50')], [TUE, d('50')]]);
  assert.deepEqual(sold(fell, { [TUE]: crash, [WED]: bar('19', '19', '19', '19') }), [['Stop-loss', d('20'), TUE]]);
  assert.deepEqual(sold(none, { [TUE]: bar('48', '48', '45', '47'), [WED]: bar('47', '48', '47', '48') }), [['Stop-loss', d('46'), TUE]]);
  assert.deepEqual(sold(none, { [WED]: bar('47', '48', '47', '48') }), []); // it wasn't traded that day at all
  // A real jump waits once and no longer.
  const jump = bar('90', '92', '88', '91'), rose = settle(held, days(TUE, { A: { [TUE]: jump } }, { marks: marks({ A: '91' }) }), rules).book, next = settle(rose, days(WED, { A: { [TUE]: jump, [WED]: bar('91', '95', '90', '94') } }, { marks: marks({ A: '94' }) }), rules);
  assert.deepEqual([rose.holdings[0]!.mark, rose.holdings[0]!.waits, next.book.holdings[0]!.mark, next.book.holdings[0]!.waits, next.trades], [d('50'), TUE, d('94'), undefined, []] as unknown[]);
});

test('a session that waits is still waiting after a weekend, and after another one without a bar', () => {
  const FRI = '2027-03-05', SAT = '2027-03-06', SUN = '2027-03-07', NEXT = '2027-03-08', open = new Set([...sessions, NEXT]), on = (to: string, bars: Record<string, PlayBar>, over: Partial<Days> = {}): Days => days(to, { A: bars }, { sessions: open, ...over });
  const held: Book = { ...openBook(THU, START), holdings: [{ symbol: 'A', qty: d('12'), paid: d('50'), stop: d('46'), since: MON, mark: d('50') }], orders: [] }, friday = bar('48', '48', '40', '47'), monday = bar('48', '49', '48', '48');
  const over = (book: Book, evenings: [string, Record<string, PlayBar>, Partial<Days>?][]): { book: Book; trades: unknown[][] } => evenings.reduce((was, [to, bars, more]) => { const s = settle(was.book, on(to, bars, more), rules); return { book: s.book, trades: [...was.trades, ...s.trades.map(t => [t.why, t.qty, t.price, t.filledOn])] }; }, { book, trades: [] as unknown[][] });
  // Friday's bar comes on Monday: the stop that was hit on Friday sells at Friday's price, whether or not the bar was there on Sunday already.
  for (const early of [{}, { [FRI]: friday }]) {
    const weekend = over(held, [[FRI, {}], [SAT, {}], [SUN, early, { marks: marks({ A: '47' }) }]]);
    assert.deepEqual([weekend.trades, weekend.book.holdings[0]!.waits, weekend.book.holdings[0]!.mark], [[], FRI, d('50')]);
    assert.deepEqual(over(weekend.book, [[NEXT, { [FRI]: friday, [NEXT]: monday }]]).trades, [['Stop-loss', d('12'), d('46'), FRI]]);
  }
  // Two sessions without a bar wait both.
  const two = over({ ...held, day: WED }, [[THU, {}], [FRI, {}]]);
  assert.equal(two.book.holdings[0]!.waits, THU);
  assert.deepEqual(over(two.book, [[NEXT, { [THU]: friday, [FRI]: bar('47', '48', '47', '47'), [NEXT]: monday }]]).trades, [['Stop-loss', d('12'), d('46'), THU]]);
  // The first of them comes: only the second waits on. A later bar ends the waiting of one that never comes.
  const one = over(two.book, [[NEXT, { [THU]: bar('50', '51', '49', '50') }]]);
  assert.deepEqual([one.trades, one.book.holdings[0]!.waits], [[], FRI]);
  const gone = over(two.book, [[NEXT, { [NEXT]: monday }]]);
  assert.deepEqual([gone.trades, gone.book.holdings[0]!.waits], [[], undefined]);
  // A split of Friday that is listed on Saturday or on Monday: nothing is sold on the weekend by a tenth of the price.
  const after = bar('5', '5', '5', '5'), change: Change = { kind: 'split', symbol: 'A', exDate: FRI, newRate: 10n, oldRate: 1n }, at = { marks: marks({ A: '5' }) };
  for (const listed of [SAT, NEXT]) {
    const known = (day: string): Partial<Days> => ({ ...at, changes: day < listed ? [] : [{ ...change, late: day === listed }] }), all = over(held, [FRI, SAT, SUN, NEXT].map(day => [day, { [FRI]: after, [NEXT]: after }, known(day)]));
    assert.deepEqual([all.trades, all.book.holdings[0]!.qty, all.book.holdings[0]!.waits, all.book.valueCents], [[], d('120'), undefined, held.cashCents + 60_000n], listed);
  }
});

test('an order says on which evening it was decided, however long it waited', () => {
  const FRI = '2027-02-26', SAT = '2027-02-27', SUN = '2027-02-28', at = { marks: marks({ A: '50' }) };
  let book = decide(openBook(FRI, START), calls([buy('A')]), { terms, ...at }, START, rules).book;
  for (const day of [SAT, SUN]) book = decide(settle(book, days(day, {}, at), rules).book, calls([]), { terms, ...at }, START, rules).book;
  const { trades } = settle(book, days(MON, { A: { [MON]: bar('50', '51', '49.8', '50') } }, at), rules);
  assert.deepEqual(trades.map(t => [t.side, t.decidedOn, t.filledOn]), [['buy', FRI, MON]]);
});

test('a coin fills at the open of the next UTC day, and that evening knows only this open', () => {
  const from = decide(openBook(MON, START), calls([buy('C/USD')]), { terms, marks: marks({ 'C/USD': '100' }) }, START, rules).book;
  const crash = { 'C/USD': { [TUE]: bar('100', '101', '20', '21'), [WED]: bar('21', '22', '20', '21') } }, tue = settle(from, days(TUE, crash, { marks: marks({ 'C/USD': '99' }) }), rules);
  assert.deepEqual([tue.trades.length, tue.book.holdings.length], [1, 1], 'the fall later that day is not known yet');
  const wed = settle(tue.book, days(WED, crash), rules), stop = tue.book.holdings[0]!.stop;
  assert.deepEqual([wed.trades[0]!.why, wed.trades[0]!.filledOn, wed.book.holdings.length], ['Stop-loss', TUE, 0]);
  assert.ok(wed.trades[0]!.price < stop && wed.trades[0]!.price > stop * 98n / 100n);
});

test('the calls pass the limits and the gate of the live run, and cash never goes below zero', () => {
  const names = Array.from({ length: 8 }, (_, k) => `N${k}`), at = marks(Object.fromEntries(names.map(s => [s, '20'])));
  const many = decide(openBook(MON, START), calls(names.map(s => buy(s, 5))), { terms, marks: at }, START, rules);
  assert.equal(many.book.orders.length, rules.limits.maxNewTradesPerDay);
  assert.ok(many.said.filter(s => s.note !== null).length === 8 - rules.limits.maxNewTradesPerDay);
  const poor = decide({ ...openBook(MON, START), cashCents: 300_000n }, calls([buy('A', 5)]), { terms, marks: marks({ A: '50' }) }, START, rules);
  assert.equal(poor.book.orders.length, 0);
  assert.ok(poor.said[0]!.note);
  // After a day's loss beyond the limit nothing new is bought.
  assert.equal(decide(openBook(MON, START), calls([buy('A')]), { terms, marks: marks({ A: '50' }) }, START * 2n, rules).book.orders.length, 0);
  assert.equal(decide(openBook(MON, START), calls([buy('A')]), { terms, marks: new Map() }, START, rules).book.orders.length, 0, 'no price, no order');
  const held: Book = { ...openBook(TUE, START), holdings: [{ symbol: 'A', qty: d('10'), paid: d('50'), stop: d('46'), since: TUE, mark: d('50') }] };
  assert.deepEqual(decide(held, calls([sell('A')]), { terms, marks: marks({ A: '50' }) }, START, rules).book.orders, [{ symbol: 'A', side: 'sell', qty: d('10'), limit: null, why: 'Sells A.', decidedOn: TUE }]);
});

test('a holding its manager was not shown follows one rule in both portfolios', () => {
  const held: Book = { ...openBook(TUE, START), holdings: [{ symbol: 'A', qty: d('10'), paid: d('50'), stop: d('46'), since: TUE, mark: d('50') }] };
  const with_ = (s: Signals | undefined): string => decide(held, calls([], { signals: new Map(s ? [['A', s]] : []) }), { terms, marks: marks({ A: '50' }) }, START, rules).said[0]!.action;
  assert.deepEqual([with_({ fundamentals: '=', sentiment: '=', technicals: '-' }), with_({ fundamentals: '-', sentiment: '-', technicals: '+' }), with_({ fundamentals: '-', sentiment: '=', technicals: '+' }), with_(undefined)], ['sell', 'sell', 'hold', 'hold']);
});

test('the engine\'s reading becomes a check for B by the written rule', () => {
  const s = (overall: number | null, confidence: number | null) => engineSignal(overall, confidence, config.shadow);
  assert.deepEqual([s(25, 50), s(25, 49), s(24, 90), s(-24, 90), s(-25, 10), s(null, null)], ['+', '=', '=', '=', '-', null]);
});

test('the measures: return and deepest fall from the values, winners from closed trades after their costs', () => {
  assert.equal(measuresOf([], []), null);
  const t = (symbol: string, side: 'buy' | 'sell', amountCents: bigint, filledOn: string) => ({ symbol, side, amountCents, costCents: 10n, filledOn });
  const m = measuresOf([1000n, 1100n, 990n, 1050n], [t('A', 'buy', 1000n, MON), t('A', 'sell', 1015n, TUE), t('B', 'buy', 1000n, MON), t('B', 'sell', 1050n, WED), t('C', 'buy', 1n, WED)])!;
  assert.deepEqual([m.returnBps, m.deepestFallBps, m.swingBps, m.trades, m.winnersPct], [500n, -1000n, null, 5, 50]);
  assert.equal(measuresOf(Array.from({ length: 11 }, (_, k) => (k % 2 ? 10_100n : 10_000n)), [])!.swingBps! > 90n, true);
  assert.equal(measuresOf([1000n], [])!.winnersPct, null);
  assert.deepEqual(differences(MON, [{ symbol: 'A', action: 'buy', why: 'a', note: null }, { symbol: 'B', action: 'hold', why: 'b', note: null }], [{ symbol: 'A', action: 'hold', why: 'c', note: null }]), [{ symbol: 'A', day: MON, a: 'buy', b: 'hold', why: 'c' }]);
});

// ---------- past evenings ----------

const plus = (day: string, k: number): string => new Date(Date.parse(day) + k * 86_400_000).toISOString().slice(0, 10), FIRST = '2026-01-05';
const weekdays = Array.from({ length: 480 }, (_, k) => plus(FIRST, k)).filter(x => new Date(x).getUTCDay() % 6 !== 0);
const price = (cents: number): bigint => BigInt(cents) * (ONE / 100n);
/** So many cents a day more, from $100 on. */
const rising = (cents: number, count = weekdays.length): DayBar[] => weekdays.slice(0, count).map((day, k) => { const p = price(10_000 + cents * k); return { day, open: p, high: p, low: p, close: p, volume: 1000, closedAt: `${day}T21:00:00.000Z`, fetchedAt: '2027-12-31T00:00:00.000Z' }; });
const name = (symbol: string, bars: DayBar[], over: Partial<NameFacts> = {}): NameFacts => ({ symbol, assetClass: 'us_equity', sector: 'Energy', stories: [], counts: [], insiders: [], events: [], bars, ...over });

test('a risk claims something from 40 and an opportunity from 30, and what claims nothing hides no later claim', () => {
  const names = [name('A', rising(-10)), name('B', rising(10)), name('C', rising(10)), name('D', rising(10))], day = weekdays[20]!, of = (reading: 'risk' | 'opportunity', values: number[]) => judge(values.map((value, k) => ({ subject: 'A', reading, value, at: `${day}T1${k}:00:00.000Z` })), names).find(j => j.reading === reading)!;
  assert.deepEqual([of('risk', [39]).judged, of('risk', [30, 60]).judged, of('risk', [30, 60]).right, of('opportunity', [29]).judged, of('opportunity', [29, 30]).judged, of('opportunity', [30]).right], [0, 1, 1, 0, 1, 0]);
});

test('a reading is judged five sessions later against its sector, once for as long as it says the same', () => {
  const names = [name('A', rising(30)), name('B', rising(10)), name('C', rising(10)), name('D', rising(10)), name('E', rising(-5))], on = weekdays.slice(20, 80).map(x => `${x}T21:30:00.000Z`);
  const said = (subject: string, value: number | null): Point[] => on.map(at => ({ subject, reading: 'overall', value, at })), of = (p: Point[]) => judge(p, names).find(j => j.reading === 'overall')!;
  assert.deepEqual(of(said('A', 40)), { reading: 'overall', judged: 12, right: 12, rightPct: 100 });
  assert.equal(of(said('A', -40)).rightPct, 0);
  assert.equal(of(said('E', -40)).rightPct, 100);
  assert.deepEqual([of(said('A', 24)).judged, of(said('A', null)).judged], [0, 0], 'a reading that claims nothing is not judged');
  assert.deepEqual([of(said('A', 40).slice(0, 5)).judged, of(said('A', 40).slice(0, 5)).rightPct], [1, null], 'one is too few to say');
  assert.equal(judge([{ subject: 'A', reading: 'overall', value: 40, at: `${weekdays.at(-3)}T21:30:00.000Z` }], names).find(j => j.reading === 'overall')!.judged, 0, 'five sessions are not over');
});

test('past evenings: the same function as the hourly job, each with what was known by then, and both books balance', () => {
  const evenings = weekdays.slice(300, 330).map(day => ({ day, asOf: `${day}T21:30:00.000Z` })), event: EventRow = { id: 'e', symbol: 'A', type: 'contract', direction: 1, weight: 3, lastsDays: 30, confidence: 100, standing: 'confirmed', announcedAt: `${weekdays[305]}T12:00:00.000Z`, fetchedAt: '2027-12-31T00:00:00.000Z' };
  const names = [name('A', rising(10), { events: [event] }), name('B', rising(10)), name('N0', rising(10)), name('N1', rising(-10))], none: StoryRow[] = [];
  const play = (more: EventRow[] = [], upTo = weekdays.length, changes: Change[] = []) => replayIntel({ evenings, world: { names: names.map(n => ({ ...n, bars: n.bars.slice(0, upTo), events: [...n.events, ...more.filter(e => e.symbol === n.symbol)] })), macro: [], moods: [], nextResults: new Map() }, storiesAt: () => new Map([['A', none]]), terms, sessions: new Set(weekdays), changes, startingCashCents: START }, sectors, config, rules, config.shadow);
  const run = play();
  for (const p of [run.a, run.b]) { assert.equal(p.values.length, 30); assert.deepEqual(checkCash(START, p.trades, 0n, p.book.cashCents), []); assert.equal(p.values[0], START); }
  assert.ok(run.points.some(p => p.subject === 'A' && p.reading === 'overall' && p.value !== null && p.at > event.announcedAt));
  assert.ok(run.points.filter(p => p.subject === 'A' && p.reading === 'overall' && p.at < event.announcedAt).every(p => p.value === null), 'nothing is known of it before it was announced');
  // A split since: the stored past is at a tenth, the trades are at the prices of their day, and the portfolio is worth the same.
  const exDate = weekdays[310]!, split = play([], weekdays.length, [{ kind: 'split', symbol: 'A', exDate, newRate: 10n * ONE, oldRate: ONE }]), bought = (p: typeof run) => p.a.trades.find(t => t.symbol === 'A')!;
  assert.ok(bought(run).filledOn < exDate && bought(split).filledOn === bought(run).filledOn);
  assert.equal(bought(split).price, bought(run).price * 10n);
  for (const [k, value] of run.a.values.entries()) assert.ok(Math.abs(Number(value - split.a.values[k]!)) < 500, `${k}: ${value} and ${split.a.values[k]}`);
  // What comes after the last evening changes nothing, whether it is there or not.
  const later = play([{ ...event, id: 'late', type: 'bankruptcy', direction: -1, announcedAt: `${weekdays[331]}T12:00:00.000Z` }], 330);
  assert.deepEqual([later.points, later.a, later.b], [run.points, run.a, run.b]);
});
