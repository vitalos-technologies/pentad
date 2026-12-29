import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ONE, parseDecimal as d } from '../src/decimal.ts';
import { COVERAGE_MIN_PCT, REPLAY_NOTES, coinSendCounts, followed, replayReport } from '../src/replay-report.ts';
import { checkBooks, prepareReplay, runReplay, type ReplayBar, type ReplayInput, type ReplayMember, type ReplayRun } from '../src/replay.ts';
import { tradingRules } from '../src/rules.ts';
import { SHARE_PRICE_STEPS, singleStep } from '../src/sizing.ts';

const rules = tradingRules(JSON.parse(readFileSync(new URL('../../../config/trading.json', import.meta.url), 'utf8')));
const START = 10_000_000n; // $100,000
const plus = (date: string, days: number): string => new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const allDays = (from: string, count: number): string[] => Array.from({ length: count }, (_, k) => plus(from, k));
const weekdays = (from: string, count: number): string[] => allDays(from, count * 2).filter(x => new Date(x).getUTCDay() % 6 !== 0).slice(0, count);

const bar = (date: string, open: string, high: string, low: string, close: string): ReplayBar => ({ date, open: d(open), high: d(high), low: d(low), close: d(close) });
const share = (symbol: string, bars: ReplayBar[]): ReplayMember => ({ symbol, assetClass: 'us_equity', qtyStep: d('0.001'), priceSteps: SHARE_PRICE_STEPS, bars });
const coin = (symbol: string, bars: ReplayBar[]): ReplayMember => ({ symbol, assetClass: 'crypto', qtyStep: d('0.0001'), priceSteps: singleStep(d('0.01')), bars });
const input = (members: ReplayMember[], sessions: string[], from: string): ReplayInput => ({ members, sessions, from, startingCashCents: START, minOrderValueCents: 100n, rules });

// ---------- one name, worked by hand ----------
// 230 sessions that creep up to a close of $50.00: Technicals is '+', and the chase guard is quiet.
const DATES = weekdays('2025-01-06', 240);
const creep = (dates: string[]): ReplayBar[] => dates.map((date, k) => {
  const close = d('50') - BigInt(dates.length - 1 - k) * d('0.05');
  return { date, open: close, high: close, low: close, close };
});
const FIRST = DATES[229]!; // the evening the buy is decided
/** The replay of a share after its creep: one bar for each later session. */
const after = (...bars: [string, string, string, string][]): ReplayRun => {
  const later = bars.map((b, k) => bar(DATES[230 + k]!, ...b));
  return runReplay(prepareReplay(input([share('A', [...creep(DATES.slice(0, 230)), ...later])], DATES.slice(0, 230 + bars.length), FIRST)));
};
const trades = (run: ReplayRun) => run.trades.map(t => [t.date, t.side, t.why, t.price]);
const D1 = DATES[230]!;
const D2 = DATES[231]!;

test('a buy fills the next session at the open when that is within the limit ($50.18)', () => {
  const run = after(['50.18', '50.50', '50', '50.40']);
  assert.deepEqual(trades(run), [[D1, 'buy', 'entry', d('50.18')]]);
  // 4% of $100,000 at a $50.18 limit is 79.713 shares: $4,000.00 (3,999.99834, rounded up), and a 0.05% fee of $2.00.
  const t = run.trades[0]!;
  assert.deepEqual([t.qty, t.amountCents, t.feeCents], [d('79.713'), 400_000n, 200n]);
  assert.equal(run.days[1]!.cashCents, START - 400_200n);
  assert.equal(run.days[1]!.valueCents, START - 400_200n + 401_754n); // 79.713 at $50.40 is $4,017.54
});

test('the fill model, case by case', () => {
  const cases: [why: string, day: [string, string, string, string], fills: string | null][] = [
    ['opens lower: the better price', ['49', '50', '48.9', '50'], '49'],
    ['opens above, trades through the limit', ['51', '51', '50.17', '50.5'], '50.18'],
    ['opens above, only touches the limit', ['51', '51', '50.18', '50.5'], null],
    ['opens at the limit and rises', ['50.18', '51', '50.18', '51'], '50.18'],
    ['opens a cent above and rises', ['50.19', '52', '50.19', '52'], null],
  ];
  for (const [why, day, fills] of cases) {
    const run = after(day);
    assert.deepEqual(run.trades.map(t => t.price), fills === null ? [] : [d(fills)], why);
    assert.deepEqual(run.notFilled, fills === null ? [{ date: D1, symbol: 'A' }] : [], why);
  }
});

test('a share\'s order lasts one session, even when the name does not trade in it', () => {
  const bars = [...creep(DATES.slice(0, 230)), bar(D2, '49', '49', '49', '49')]; // no bar on the day after the decision
  const run = runReplay(prepareReplay(input([share('A', bars)], DATES.slice(0, 232), FIRST)));
  assert.deepEqual(run.notFilled, [{ date: D1, symbol: 'A' }]);
  assert.deepEqual(run.trades, []); // and with a stale price on that evening, no new buy (ENG-023)
});

test('stops: at the stop, at the open after a gap, on the day of the buy', () => {
  // Filled at $50.00, so the stop is $46.00.
  const buyDay: [string, string, string, string] = ['50', '50', '49', '50'];
  const cases: [why: string, days: [string, string, string, string][], stop: [string, string] | null][] = [
    ['a cent above the stop', [buyDay, ['49', '49', '46.01', '48']], null],
    ['at the stop', [buyDay, ['49', '49', '46', '48']], [D2, '46']],
    ['through the stop', [buyDay, ['49', '49', '40', '41']], [D2, '46']],
    ['opens below the stop', [buyDay, ['44', '45', '43', '45']], [D2, '44']],
    ['falls to the stop on the day it was bought', [['50', '50', '45', '45']], [D1, '46']],
  ];
  for (const [why, days, stop] of cases) {
    const run = after(...days);
    const sold = run.trades.filter(t => t.side === 'sell');
    assert.deepEqual(sold.map(t => [t.date, t.why, t.price]), stop ? [[stop[0], 'stop', d(stop[1])]] : [], why);
    assert.deepEqual(checkBooks(run, START), [], why);
  }
});

test('a wait after a stop counts sessions from the day it was hit', () => {
  // Bought on the first day, stopped out on the second, and back above $50 from then on: only the wait keeps it out.
  const later = DATES.slice(230, 240).map((date, k) => (k === 1 ? bar(date, '49', '50', '45', '50') : bar(date, '50', '50', '50', '50')));
  const history = prepareReplay(input([share('A', [...creep(DATES.slice(0, 230)), ...later])], DATES, FIRST));
  const secondBuy = (stopWaitSessions?: number) => runReplay(history, stopWaitSessions === undefined ? {} : { stopWaitSessions }).trades.filter(t => t.side === 'buy')[1]?.date;
  // An order placed on an evening fills the next session. Stopped on session 231, so with no wait it is back on 232.
  assert.deepEqual([undefined, 0, 1, 5, 20].map(secondBuy), [DATES[232], DATES[232], DATES[233], DATES[237], undefined]);
});

test('a held name whose trend fails is sold whole at the next open', () => {
  // Long flat history, a rise that turns the trend up, then a slow fall that never reaches a stop in one step.
  const dates = weekdays('2024-01-01', 520);
  let price = 10_000n; // cents
  const bars = dates.map((date, k) => {
    if (k >= 200 && k < 260) price += 20n;
    if (k >= 260) price -= 6n;
    const p = price * (ONE / 100n);
    return { date, open: p, high: p, low: p, close: p };
  });
  const loose = { ...rules, limits: { ...rules.limits, stopLossBps: 5000n } };
  const run = runReplay(prepareReplay({ ...input([share('A', bars)], dates, dates[219]!), rules: loose }));
  const sold = run.trades.filter(t => t.side === 'sell');
  assert.ok(sold.length >= 1);
  assert.equal(sold[0]!.why, 'signal');
  assert.equal(sold[0]!.qty, run.trades[0]!.qty);
  assert.deepEqual(checkBooks(run, START), []);
});

test("three sales on one evening take nothing off the day's three buys", () => {
  const dates = weekdays('2024-01-01', 520), flat = (p: bigint, date: string): ReplayBar => ({ date, open: p, high: p, low: p, close: p });
  let cents = 10_000n;
  const falls = dates.map((date, k) => { if (k >= 200) cents += k < 260 ? 20n : -6n; return flat(cents * (ONE / 100n), date); });
  const run = (...members: ReplayMember[]) => runReplay(prepareReplay({ ...input(members, dates, dates[219]!), rules: { ...rules, limits: { ...rules.limits, stopLossBps: 5000n } } }));
  const sale = dates.indexOf(run(share('A', falls)).trades.find(t => t.side === 'sell')!.date);
  // A name that can first be bought on the very same day: its history begins as much later as that takes.
  const rising = (from: number): ReplayMember => share('E', creep(dates.slice(from)));
  const wait = dates.indexOf(run(rising(100)).trades[0]!.date) - 100;
  const all = run(...['A', 'B', 'C'].map(s => share(s, falls)), rising(sale - wait));
  assert.deepEqual(all.trades.filter(t => t.date === dates[sale]).map(t => [t.symbol, t.side]).sort(), [['A', 'sell'], ['B', 'sell'], ['C', 'sell'], ['E', 'buy']]);
});

test('cash set aside for one order is not there for the next, fee included', () => {
  const dates = DATES.slice(0, 232);
  const names = ['A', 'B', 'C'].map(s => share(s, creep(DATES.slice(0, 230)).concat(DATES.slice(230, 232).map(date => bar(date, '50', '50', '50', '50')))));
  const at = (weightBps: bigint) => runReplay(prepareReplay({
    ...input(names, dates, FIRST), rules: { ...rules, limits: { ...rules.limits, maxPositionBps: 10_000n }, sizing: { ...rules.sizing, defaultWeightBps: weightBps } },
  }));
  const first = (run: ReplayRun) => run.blocked.filter(b => b.date === FIRST);
  assert.deepEqual(first(at(4000n)), [{ date: FIRST, symbol: 'C', side: 'buy', checks: ['cash'] }]); // 40% + 40%, no room for a third
  // Two halves would fit but for the fee of $25 on each.
  assert.deepEqual(first(at(5000n)).map(b => [b.symbol, b.checks]), [['B', ['cash']], ['C', ['cash']]]);
  for (const weight of [4000n, 5000n]) assert.deepEqual(checkBooks(at(weight), START), []);
});

test('a coin too cheap for its own price step is recorded as blocked', () => {
  const days = allDays('2025-01-01', 260);
  const at = (price: string) => {
    const bars = creep(days).map(b => ({ ...b, open: (b.open * d(price)) / d('50'), high: (b.high * d(price)) / d('50'), low: (b.low * d(price)) / d('50'), close: (b.close * d(price)) / d('50') }));
    return runReplay(prepareReplay(input([coin('C', bars)], days, days[258]!)));
  };
  assert.deepEqual(at('0.004').blocked[0], { date: days[258], symbol: 'C', side: 'buy', checks: ['price_step'] });
  assert.deepEqual(at('50').blocked, []);
});

test('a coin whose limit is exactly half a step is still worth one step, and a hair less is worth nothing', () => {
  const days = allDays('2025-01-01', 260);
  const at = (last: bigint) => {
    const bars = creep(days).map((b, k) => { const p = k >= 255 ? last : (b.close * d('0.0049')) / d('50'); return { ...b, open: p, high: p, low: p, close: p }; });
    return runReplay(prepareReplay(input([{ ...coin('C', bars), priceSteps: singleStep(d('0.0101')) }], days, days[258]!))).blocked[0];
  };
  // The limit is 1% above $0.005: $0.00505, half of $0.0101. That order fails for its stop, which does round to nothing.
  assert.deepEqual([at(d('0.005'))?.checks.includes('price_step'), at(d('0.005') - 1n)?.checks], [false, ['price_step']]);
});

test('on a closed day the run covers coins only (ARC-004)', () => {
  const days = allDays('2026-01-01', 10); // Saturday is the 3rd
  const flat = days.map(date => bar(date, '10', '10', '10', '10'));
  const sessions = days.filter(x => new Date(x).getUTCDay() % 6 !== 0);
  const seen = prepareReplay(input([coin('C', flat), share('S', flat.filter(b => sessions.includes(b.date)))], sessions, sessions[0]!)).days;
  const names = (date: string) => [...seen.find(x => x.date === date)!.evening.keys()];
  assert.deepEqual([names('2026-01-02'), names('2026-01-03'), names('2026-01-05')], [['C', 'S'], ['C'], ['C', 'S']]);
});

test('coins trade on days the US market is closed; shares do not', () => {
  const friday = '2026-06-05';
  const days = allDays(plus(friday, -340), 346); // to Wednesday the 10th
  const sessions = days.filter(x => new Date(x).getUTCDay() % 6 !== 0);
  const flat = (dates: string[]) => creep(dates);
  const run = runReplay(prepareReplay(input([coin('C', flat(days)), share('S', flat(sessions))], sessions, friday)));
  const first = new Map(run.trades.map(t => [t.symbol, t.date]));
  assert.equal(first.get('C'), '2026-06-06'); // Saturday
  assert.equal(first.get('S'), '2026-06-08'); // Monday
  assert.deepEqual(run.days.map(x => x.date), ['2026-06-05', '2026-06-08', '2026-06-09', '2026-06-10']);
  assert.deepEqual(checkBooks(run, START), []);
});

test('the evening run knows a share\'s close for the day, and a coin\'s only to the day before', () => {
  const days = allDays('2026-01-01', 5);
  const flat = days.map((date, k) => bar(date, String(10 + k), String(10 + k), String(10 + k), String(10 + k)));
  const { days: seen } = prepareReplay(input([coin('C', flat), share('S', flat)], days, days[2]!));
  assert.deepEqual([seen[0]!.date, seen[0]!.marks.get('C'), seen[0]!.marks.get('S')], [days[2], d('11'), d('12')]);
});

test('the chase guard keeps a name out, and says so', () => {
  const dates = DATES.slice(0, 230);
  const bars = creep(dates);
  const jump = bars.map((b, k) => (k < 229 ? b : bar(b.date, '60', '60', '60', '60'))); // about 20% above five sessions ago
  const guarded = runReplay(prepareReplay(input([share('A', jump)], dates, FIRST)));
  assert.deepEqual(guarded.guarded, [{ date: FIRST, symbol: 'A' }]);
  assert.deepEqual(runReplay(prepareReplay(input([share('A', bars)], dates, FIRST))).guarded, []);
});

// ---------- many names, over more than a year ----------
/** A fixed sequence, so a failure repeats. */
const random = (seed: number) => (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
const SESSIONS = weekdays('2024-01-01', 500);
const CALENDAR = allDays('2024-01-01', 705);
const FROM = SESSIONS[230]!;
/** Days on which everything opens lower, in basis points: without them no day would reach the loss limit. */
const FALLS = new Map([[262, 400], [300, 550], [351, 700], [402, 500], [455, 900]].map(([k, bps]) => [SESSIONS[k!]!, bps!]));

/** Days on which one name in three jumps, for the chase guard. The Saturdays are seen only by coins. */
const JUMPS = ['2024-12-10', '2024-12-14', '2025-02-11', '2025-02-15', '2025-04-08', '2025-04-12', '2025-06-10', '2025-06-14', '2025-08-12', '2025-08-16'];

function walk(symbol: string, dates: string[], seed: number, swing: number): ReplayBar[] {
  const pick = random(seed);
  const third = seed % 3;
  let close = BigInt(20 + pick(300)) * ONE;
  let drift = 0;
  const cent = ONE / 100n;
  const move = (from: bigint, bps: number): bigint => ((from * BigInt(10_000 + bps)) / 10_000n / cent + 1n) * cent;
  return dates.map((date, k) => {
    if (k % 60 === 0) drift = pick(101) - 47;
    const open = move(close, pick(swing) - swing / 2 - (FALLS.get(date) ?? 0) + ((JUMPS.indexOf(date) + 1) % 3 === third && JUMPS.includes(date) ? (swing > 200 ? 3500 : 1800) : 0));
    close = move(open, drift + pick(2 * swing) - swing);
    const [top, bottom] = open > close ? [open, close] : [close, open];
    return { date, open, high: move(top, pick(swing)), low: move(bottom, -pick(swing) - 5) - cent, close };
  });
}
const MEMBERS: ReplayMember[] = [
  ...Array.from({ length: 24 }, (_, k) => share(`S${String(k).padStart(2, '0')}`, walk('S', SESSIONS, 11 + k * 97, 200))),
  ...Array.from({ length: 5 }, (_, k) => coin(`C${k}`, walk('C', CALENDAR, 5000 + k * 131, 500))),
];
const BIG = input(MEMBERS, SESSIONS, FROM);
const HISTORY = prepareReplay(BIG);
const RUN = runReplay(HISTORY);
const REPORT = replayReport(BIG);

test('the long replay is busy enough to prove something', () => {
  assert.equal(RUN.days.length, 270); // the gate asks for 250
  const count = (why: string) => RUN.trades.filter(t => t.why === why).length;
  for (const why of ['entry', 'stop', 'signal']) assert.ok(count(why) > 2, `${why}: ${count(why)}`); // most falls meet the stop first
  assert.ok(RUN.notFilled.length > 0 && RUN.guarded.length > 0 && RUN.days.some(x => x.buysStopped));
});

test('the books balance every day, and cash never goes below zero', () => {
  assert.deepEqual(checkBooks(RUN, START), []);
});

test('a share is marked at the day\'s close; a coin at its last complete close, or at what was paid that day', () => {
  let paidToday = 0;
  RUN.days.forEach((x, k) => {
    const history = HISTORY.days.find(h => h.date === x.date)!;
    for (const p of x.positions) {
      const bought = RUN.trades.find(t => t.side === 'buy' && t.symbol === p.symbol && t.date === x.date);
      if (bought && p.symbol.startsWith('C')) {
        paidToday++;
        assert.equal(p.mark, bought.price);
      } else assert.equal(p.mark, history.marks.get(p.symbol), `${p.symbol} on session ${k}`);
    }
  });
  assert.ok(paidToday > 0);
});

test('the replay reads no future data (ENG-081)', () => {
  // Plant wild prices in every bar after a day. Nothing decided, traded or valued up to that day may change.
  for (const cut of [235, 300, 420, 498].map(k => SESSIONS[k]!)) {
    const planted = MEMBERS.map((m, j) => ({
      ...m,
      bars: m.bars.map(b => {
        if (b.date <= cut) return b;
        const p = BigInt(j % 2 ? 1 : 100_000) * ONE;
        return { date: b.date, open: p, high: p, low: p, close: p };
      }),
    }));
    const other = runReplay(prepareReplay({ ...BIG, members: planted }));
    const upTo = <T extends { date: string }>(rows: T[]): T[] => rows.filter(r => r.date <= cut);
    for (const key of ['days', 'trades', 'blocked', 'notFilled', 'guarded', 'coinSends'] as const) {
      assert.deepEqual(upTo<{ date: string }>(other[key]), upTo<{ date: string }>(RUN[key]), `${key} up to ${cut}`);
    }
    assert.notDeepEqual(other.days.at(-1), RUN.days.at(-1)); // the planted prices were really there
  }
});

/** What was known, decided and done by the evening run of a day: everything before it, without what came later that night. */
const byEvening = (run: ReplayRun, date: string) => ({
  days: run.days.filter(x => x.date <= date), trades: run.trades.filter(t => t.date < date || (t.date === date && !t.afterRun)),
  ...Object.fromEntries((['blocked', 'notFilled', 'guarded', 'coinSends'] as const).map(key => [key, run[key].filter(x => x.date <= date)])),
});

test('of a coin\'s bar for the day, only the open is known that evening: its high, low and close change nothing (ENG-081)', () => {
  let later = 0;
  const few = { ...BIG, members: MEMBERS.filter((m, k) => m.assetClass === 'crypto' || k < 4) };
  const base = runReplay(prepareReplay(few));
  for (const cut of HISTORY.days.filter((_, k) => k % 23 === 5).map(x => x.date)) {
    for (const [up, down] of [[3n, 1n], [1n, 50n], [3n, 50n]] as const) {
      const planted = few.members.map(m => (m.assetClass !== 'crypto' ? m : { ...m, bars: m.bars.map(b => (b.date !== cut ? b : { ...b, high: b.high * up, low: b.low / down, close: down > 1n ? b.low / down : b.high * up })) }));
      const other = runReplay(prepareReplay({ ...few, members: planted }));
      assert.deepEqual(byEvening(other, cut), byEvening(base, cut), `${cut} x${up} /${down}`);
      if (other.trades.some(t => t.date === cut && t.afterRun)) later++;
      assert.deepEqual(checkBooks(other, START), []);
    }
  }
  assert.ok(later > 5, `the planted lows hit a stop after the run only ${later} times`);
});

// A coin bought on Friday the 5th at $50: its stop is $46.00 and its stop's limit $45.54. Then one bar a day.
const coinAfter = (...bars: [string, string, string, string][]): ReplayRun => {
  const friday = '2026-06-05';
  const days = allDays(plus(friday, -340), 341 + bars.length);
  const history = [...creep(days.filter(x => x < friday)), bar(friday, '50', '50', '50', '50'), ...bars.map((b, k) => bar(plus(friday, k + 1), ...b))];
  return runReplay(prepareReplay(input([coin('C', history)], days, plus(friday, -1))));
};
const coinSales = (run: ReplayRun) => run.trades.filter(t => t.side === 'sell').map(t => [t.date, t.price, t.afterRun ?? false]);

test('a coin\'s stop: at its limit after the run, or at the open', () => {
  const quiet: [string, string, string, string] = ['50', '50', '49.99', '50'];
  const cases: [why: string, bars: [string, string, string, string][], sales: unknown[]][] = [
    ['a cent above the stop', [['50', '50', '46.01', '48'], quiet], []],
    ['at the stop: sold at the limit, after that evening\'s run', [['50', '50', '46', '48'], quiet], [['2026-06-06', d('45.54'), true]]],
    ['opens a cent above the stop, then falls to it', [quiet, ['46.01', '47', '46', '47'], quiet], [['2026-06-07', d('45.54'), true]]],
    ['opens at the stop', [quiet, ['46', '47', '45', '46'], quiet], [['2026-06-07', d('46'), false]]],
    ['opens between the stop and its limit', [quiet, ['45.6', '46', '45', '46'], quiet], [['2026-06-07', d('45.6'), false]]],
    ['falls straight through both: sold at market', [quiet, ['40', '45', '39', '41'], quiet], [['2026-06-07', d('40'), false]]],
  ];
  for (const [why, bars, sales] of cases) {
    const run = coinAfter(...bars);
    assert.deepEqual(coinSales(run), sales, why);
    assert.deepEqual(checkBooks(run, START), [], why);
  }
});

test('nothing after the last evening run is counted', () => {
  const run = coinAfter(['50', '50', '40', '41']);
  assert.deepEqual([coinSales(run), run.days.at(-1)!.positions.length], [[], 1]);
});

test('a coin buy fills at the open or not at all; its low may have come after the run that cancels it', () => {
  const friday = '2026-06-05';
  const days = allDays(plus(friday, -340), 342);
  const at = (open: string, low: string) => runReplay(prepareReplay(input([coin('C', [...creep(days.filter(x => x < friday)), bar(friday, open, '53', low, '52')])], days.slice(0, 341), plus(friday, -1))));
  assert.deepEqual(at('50.45', '50').trades.map(t => t.price), [d('50.45')]); // the limit: $49.95 plus 1%
  for (const run of [at('52', '50.40'), at('50.46', '49')]) assert.deepEqual([run.trades, run.notFilled], [[], [{ date: friday, symbol: 'C' }]]);
});

test('a sale ordered on the evening a stop is hit is not made twice', () => {
  // Creep up, buy, then a slow fall until the trend fails; on that evening the coin also falls to its stop.
  const days = allDays('2024-01-01', 700);
  const loose = { ...rules, limits: { ...rules.limits, stopLossBps: 4000n } };
  let price = 10_000n;
  const bars = days.map((date, k) => {
    if (k >= 200 && k < 260) price += 20n;
    if (k >= 260) price -= 6n;
    const p = price * (ONE / 100n);
    return { date, open: p, high: p, low: p, close: p };
  });
  const go = (list: ReplayBar[]) => runReplay(prepareReplay({ ...input([coin('C', list)], days, days[235]!), rules: loose }));
  const plain = go(bars);
  const sale = plain.trades.find(t => t.side === 'sell')!;
  assert.equal(sale.why, 'signal');
  const evening = plus(sale.date, -1);
  const both = go(bars.map(b => (b.date === evening ? { ...b, low: b.low / 10n } : b)));
  assert.deepEqual(both.trades.filter(t => t.side === 'sell').map(t => [t.date, t.why, t.afterRun]), [[evening, 'stop', true]]);
  assert.deepEqual(checkBooks(both, START), []);
});

test('a coin\'s close for the day still running decides nothing that evening', () => {
  const cut = SESSIONS[300]!;
  const C = coin('C', walk('C', CALENDAR, 5000, 500));
  const evening = (members: ReplayMember[]) => prepareReplay(input(members, SESSIONS, FROM)).days.find(x => x.date === cut)!;
  const changed = { ...C, bars: C.bars.map(b => (b.date === cut ? { ...b, high: b.high * 9n, close: b.high * 9n } : b)) };
  assert.deepEqual(evening([changed]).evening, evening([C]).evening);
  assert.deepEqual(evening([changed]).marks, evening([C]).marks);
});

test('the same data gives the same replay, whatever order the names come in', () => {
  assert.deepEqual(runReplay(HISTORY), RUN);
  assert.deepEqual(runReplay(prepareReplay({ ...BIG, members: [...MEMBERS].reverse() })), RUN);
});

test('every buy is inside the rules', () => {
  const perDay = new Map<string, number>();
  const value = new Map(RUN.days.map(x => [x.date, x.valueCents]));
  for (const t of RUN.trades.filter(x => x.side === 'buy')) {
    perDay.set(t.date, (perDay.get(t.date) ?? 0) + 1);
    const v = value.get(t.date);
    if (v) assert.ok(t.amountCents * 100n <= v * 5n, `${t.symbol} on ${t.date}`);
  }
  // Three an evening. A Monday can fill three from Friday (shares) and three from Sunday (coins).
  assert.ok(Math.max(...perDay.values()) <= 6);
  for (const x of RUN.days) assert.equal(new Set(x.positions.map(p => p.symbol)).size, x.positions.length);
});

test('the check on the books finds every kind of damage', () => {
  const damage: [string, (run: ReplayRun) => void, RegExp][] = [
    ['cash', r => { r.days[50]!.cashCents += 1n; }, /cash is/],
    ['value', r => { r.days[50]!.valueCents -= 1n; }, /value is/],
    ['a lost trade', r => { r.trades.splice(3, 1); }, /cash is|holdings differ/],
    ['a quantity', r => { [...r.days].reverse().find(x => x.positions.length > 0)!.positions[0]!.qty += 1n; }, /holdings differ/],
    ['a sale of what was never held', r => { r.trades.unshift({ ...r.trades.find(t => t.side === 'sell')!, date: FROM }); }, /sold more/],
    ['a coin\'s stop moved to before the run', r => { delete r.trades.find(t => t.afterRun && r.days.some(x => x.date === t.date))!.afterRun; }, /cash is|holdings differ/],
    ['a trade after the end', r => { r.trades.push({ ...r.trades[0]!, date: '2099-01-01' }); }, /after the last day/],
  ];
  for (const [why, harm, expected] of damage) {
    const copy = structuredClone(RUN);
    harm(copy);
    assert.match(checkBooks(copy, START).join('\n'), expected, why);
  }
  assert.match(checkBooks(RUN, 0n).join('\n'), /below zero/);
  const empty = { ...RUN, trades: [], days: [{ date: FROM, cashCents: 0n, valueCents: 0n, positions: [], buysStopped: false }] };
  assert.deepEqual(checkBooks(empty, 0n), []); // nothing left is not below zero
});

test('the report', () => {
  const r = REPORT;
  assert.deepEqual([r.from, r.to, r.sessions, r.line.length], [FROM, SESSIONS.at(-1), 270, 270]);
  assert.deepEqual(r.bookProblems, []);
  assert.equal(r.line.at(-1)!.valueCents, RUN.days.at(-1)!.valueCents);
  assert.equal(r.line[0]!.benchmarkCents, START); // buy and hold starts at exactly the same cash
  assert.equal(r.chaseGuard.fired, RUN.guarded.length);
  assert.ok(r.chaseGuard.followed.cases <= r.chaseGuard.fired && r.chaseGuard.followed.rose <= r.chaseGuard.followed.cases);

  assert.deepEqual(r.dailyLossLimits.map(x => [x.setting, x.current]), [[200, true], [300, false], [400, false]]);
  assert.deepEqual(r.stopLosses.map(x => [x.setting, x.current]), [[800, true], [1000, false], [1200, false]]);
  assert.deepEqual(r.stopWaits.map(x => [x.setting, x.current]), [[0, true], [5, false], [20, false]]);
  for (const row of [r.dailyLossLimits[0]!, r.stopLosses[0]!, r.stopWaits[0]!]) {
    assert.equal(row.differenceBps, 0n);
    assert.equal(row.sinceStartBps, r.result.sinceStartBps);
    assert.equal(row.buysStoppedDays, RUN.days.filter(x => x.buysStopped).length);
  }
  const days = r.dailyLossLimits.map(x => x.buysStoppedDays);
  assert.ok(days[0]! > days[2]!, `a looser limit stops buys on fewer days: ${days.join(', ')}`);
  assert.ok(r.stopLosses[0]!.stopsHit > r.stopLosses[2]!.stopsHit, 'a wider stop is hit less often');
});

test('the report\'s sums, worked out again from the run', () => {
  const r = REPORT;
  assert.equal(r.result.trades, RUN.trades.length);
  assert.equal(r.result.stopsHit, RUN.trades.filter(t => t.why === 'stop').length);
  let fees = 0n;
  for (const t of RUN.trades) fees += t.feeCents;
  assert.equal(r.result.feesCents, fees);

  const failures = RUN.blocked.flatMap(b => b.checks);
  assert.ok(failures.length > 0);
  for (const { check, times } of r.blocked) assert.equal(times, failures.filter(c => c === check).length, check);
  assert.equal(r.blocked.reduce((sum, b) => sum + b.times, 0), failures.length);

  // After each day on which buys stopped: buy and hold, five sessions later.
  const after5 = RUN.days.flatMap((x, k) => (x.buysStopped && r.line[k + 5] ? [Number(r.line[k + 5]!.benchmarkCents) / Number(r.line[k]!.benchmarkCents) - 1] : []));
  const row = r.dailyLossLimits[0]!.marketAfterBuysStopped;
  assert.deepEqual([row.cases, row.rose], [after5.length, after5.filter(m => m > 0).length]);
  assert.ok(after5.length > 0 && Math.abs(Number(row.averageBps) - (after5.reduce((a, b) => a + b, 0) / after5.length) * 10_000) < 2);
});

test('blocked checks are listed by how often, then by name', () => {
  const names = ['A', 'B', 'C'].map(s => share(s, creep(DATES.slice(0, 230))));
  const tight = { ...rules, sizing: { ...rules.sizing, defaultWeightBps: 10_000n } }; // the whole portfolio in each name
  const r = replayReport({ ...input(names, DATES.slice(0, 230), FIRST), rules: tight });
  assert.deepEqual(r.blocked, [{ check: 'cash', times: 3 }, { check: 'position_limit', times: 3 }]);
});

test('a check that fails more often is listed first, whichever came up first', () => {
  const days = allDays('2025-01-01', 260);
  const at = (symbol: string, from: string, price: string) => coin(symbol, creep(days).filter(b => b.date >= from).map(b => {
    const p = (b.close * d(price)) / d('50');
    return { date: b.date, open: p, high: p, low: p, close: p };
  }));
  // AA is too cheap for its step and comes first by symbol; the others are strong enough but cost all the cash and more.
  const tight = { ...rules, sizing: { ...rules.sizing, defaultWeightBps: 10_000n } };
  const { blocked } = replayReport({ ...input([at('AA', days[0]!, '0.004'), at('B', days[0]!, '50'), at('C', days[0]!, '50')], days, days[259]!), rules: tight });
  assert.deepEqual(blocked, [{ check: 'cash', times: 2 }, { check: 'position_limit', times: 2 }, { check: 'price_step', times: 1 }]);
  const more = replayReport({ ...input([at('AA', days[0]!, '0.004'), at('AB', days[0]!, '0.004'), at('B', days[0]!, '50')], days, days[259]!), rules: tight });
  assert.deepEqual(more.blocked, [{ check: 'price_step', times: 2 }, { check: 'cash', times: 1 }, { check: 'position_limit', times: 1 }]);
});

test('a loss at the weekend cancels a share order that waits for Monday (RSK-025)', () => {
  const [thursday, friday, monday] = ['2026-06-04', '2026-06-05', '2026-06-08'];
  const days = allDays(plus(friday, -340), 344);
  const sessions = days.filter(x => new Date(x).getUTCDay() % 6 !== 0);
  const share1 = share('S', creep(sessions.filter(x => x <= friday)).filter(b => b.date !== thursday).concat(bar(monday, '50', '50', '50', '50')));
  // The coin is bought on Friday with 40% of the money. From Saturday it trades at `saturday`, above its stop.
  const run = (saturday: string) => runReplay(prepareReplay({
    ...input([coin('C', [...creep(days.filter(x => x <= friday)), ...['2026-06-06', '2026-06-07', monday].map(date => bar(date, saturday, saturday, saturday, saturday))]), share1], sessions, thursday),
    rules: { ...rules, limits: { ...rules.limits, maxPositionBps: 10_000n }, sizing: { ...rules.sizing, defaultWeightBps: 4000n } },
  }));
  const bought = (r: ReplayRun) => r.trades.filter(t => t.side === 'buy').map(t => `${t.date} ${t.symbol}`);
  assert.deepEqual(bought(run('49')), [`${friday} C`, `${monday} S`]); // down 0.8%: the order stands
  const loss = run('47'); // down 2.4%
  assert.deepEqual(bought(loss), [`${friday} C`]);
  assert.deepEqual(loss.notFilled, [{ date: '2026-06-07', symbol: 'S' }]); // Sunday's run is the first to see Saturday's close
});

test('what followed: cases, how many rose, and the average', () => {
  assert.deepEqual(followed([100n, -40n, 0n, null, 30n]), { cases: 4, rose: 2, averageBps: 22n });
  assert.deepEqual(followed([null]), { cases: 0, rose: 0, averageBps: null });
});

test('coin buys refused at send, by today\'s rule and by the other one', () => {
  const counts = (...prices: string[]) => coinSendCounts({ coinSends: prices.map(p => ({ date: FROM, symbol: 'C', limitPrice: d('101'), lastTrade: d(p) })) }, 200n);
  const edge = { date: FROM, symbol: 'C', limitPrice: 102n, lastTrade: 100n };
  assert.equal(coinSendCounts({ coinSends: [edge, { ...edge, limitPrice: 98n }] }, 200n).refused, 0); // exactly 2% either way
  assert.equal(coinSendCounts({ coinSends: [{ ...edge, limitPrice: 97n }] }, 200n).refusedCheaper, 0); // refused, but dearer
  const none = { orders: 1, refused: 0, refusedCheaper: 0, refusedByAlternative: 0 };
  const cases: [string, Partial<typeof none>][] = [
    ['101', {}],
    ['101.01', { refusedByAlternative: 1 }], // above the limit, but within 2%
    ['103.07', { refused: 1, refusedByAlternative: 1 }],
    ['103.06', { refusedByAlternative: 1 }],
    ['99.02', {}], // 1.99957% away
    ['99.01', { refused: 1, refusedCheaper: 1 }], // cheaper, and refused today
    ['95.95', { refused: 1, refusedCheaper: 1 }], // exactly 5% below
    ['95.94', { refused: 1, refusedCheaper: 1, refusedByAlternative: 1 }],
  ];
  for (const [price, change] of cases) assert.deepEqual(counts(price), { ...none, ...change }, price);
  assert.equal(counts('101', '99', '90').orders, 3);
  assert.equal(REPORT.coinSends.orders, RUN.coinSends.length);
  assert.ok(RUN.coinSends.every(s => s.symbol.startsWith('C')));
  const filled = new Set(RUN.trades.filter(t => t.side === 'buy' && t.symbol.startsWith('C')).map(t => `${t.date}${t.symbol}`));
  assert.ok(filled.size > 0 && [...filled].every(key => RUN.coinSends.some(s => `${s.date}${s.symbol}` === key)));
});

test('a guard that fires for a coin on a closed day is followed from the next session', () => {
  const friday = '2026-06-05';
  const days = allDays(plus(friday, -340), 355);
  const sessions = days.filter(x => new Date(x).getUTCDay() % 6 !== 0);
  // Friday's bar jumps from $50 to $70, which the run first sees on Saturday evening; the price then climbs to $77.
  const bars = creep(days.filter(x => x <= friday)).map(b => (b.date === friday ? bar(friday, '70', '70', '70', '70') : b));
  const later = days.filter(x => x > friday).map(date => (date < '2026-06-12' ? bar(date, '70', '70', '70', '70') : bar(date, '77', '77', '77', '77')));
  const r = replayReport(input([coin('C', [...bars, ...later])], sessions, friday));
  // It fires on Saturday the 6th, Sunday, Monday, Tuesday and Wednesday. The first three are followed from Monday the 8th
  // to Monday the 15th; the last two to the 16th and the 17th. All go from $70 to $77.
  assert.deepEqual(r.chaseGuard, { fired: 5, followed: { cases: 5, rose: 5, averageBps: 1000n } });
});

test('over the long replay, a wait keeps every stopped name out for its length', () => {
  const soonest = (run: ReplayRun): number => Math.min(...run.trades.flatMap((t, k) => {
    if (t.why !== 'stop') return [];
    const back = run.trades.slice(k + 1).find(x => x.symbol === t.symbol && x.side === 'buy');
    return back ? [SESSIONS.filter(x => x > t.date && x <= back.date).length] : [];
  }));
  assert.ok(soonest(RUN) <= 5, 'without a wait some name comes back within five sessions');
  const waited = runReplay(HISTORY, { stopWaitSessions: 20 });
  assert.ok(soonest(waited) >= 20, String(soonest(waited)));
  assert.deepEqual(checkBooks(waited, START), []);
});

test('the report says plainly what it is not (ENG-082)', () => {
  assert.deepEqual(REPLAY_NOTES.slice(0, 4).map(n => n.slice(0, 26)), ['This is a replay of the pa', 'With no Fundamentals or Se', 'The count of refused coin ', 'A name sold by its stop ca']);
  assert.ok(REPLAY_NOTES.some(n => n.includes('The AI agents are not replayed')));
  assert.ok(REPLAY_NOTES.some(n => n.includes("Today's universe is applied to the past")));
});

test('a name with no price on the first day is left out of buy and hold, and named', () => {
  const late = share('LATE', walk('L', SESSIONS.slice(240), 3, 200));
  const r = replayReport(input([MEMBERS[0]!, late], SESSIONS, FROM));
  assert.deepEqual(r.benchmark.leftOut, ['LATE']);
});

test('what had no price is counted and named, and a replay of too little of the universe is not usable', () => {
  assert.deepEqual(REPORT.coverage, { names: 29, judgedPct: 100, usable: true, neverJudged: [], heldWithoutPrice: [] });
  assert.deepEqual(REPORT.notes, REPLAY_NOTES);
  const cover = (members: ReplayMember[], leftOut: string[] = []) => replayReport({ ...input(members, DATES, FIRST), leftOut });
  const whole = (symbol: string): ReplayMember => share(symbol, creep(DATES));
  const without = (symbol: string, gone: (date: string) => boolean): ReplayMember => share(symbol, creep(DATES).filter(b => !gone(b.date)));

  // Eleven sessions, from DATES[229] to DATES[239]. All are bought on the second. STOPS has prices on the first three and
  // HOLE on all but one, so 3 + 10 + 11 of 5 x 11 could be judged: 43.6%.
  const r = cover([without('STOPS', x => x > D2), without('HOLE', x => x === DATES[234]), whole('WHOLE'), share('NONE', [])], ['UNREAD']);
  assert.deepEqual(r.coverage, { names: 5, judgedPct: 43, usable: false, neverJudged: ['NONE', 'UNREAD'], heldWithoutPrice: [{ symbol: 'HOLE', sessions: 1 }, { symbol: 'STOPS', sessions: 8 }] });
  assert.deepEqual(r.bookProblems, []); // the books balance all the same: only the coverage tells
  assert.match(r.notes[0]!, /^Not usable: only 43% of the universe could be judged, and at least 95% is needed\./);

  // A price every day, but too short a history for the 200-day average: it was there and could not be judged.
  assert.deepEqual(cover([share('YOUNG', creep(DATES).slice(100)), whole('WHOLE')]).coverage, { names: 2, judgedPct: 50, usable: false, neverJudged: ['YOUNG'], heldWithoutPrice: [] });

  // A coin is judged on the day before, so its last bar, on a Tuesday, still serves on the Wednesday.
  const days = creep(allDays(DATES[0]!, 400).filter(x => x <= D2));
  assert.deepEqual(cover([coin('C/USD', days), whole('WHOLE')]).coverage.heldWithoutPrice, [{ symbol: 'C/USD', sessions: 7 }]);

  const names = (count: number): ReplayMember[] => Array.from({ length: count }, (_, k) => whole(`N${k}`));
  assert.deepEqual([cover(names(19), ['X']).coverage.usable, cover(names(18), ['X']).coverage.usable], [true, false]); // 95% exactly, and 94.7%
  const gate = readFileSync(new URL('../../../gates/phase-1.yaml', import.meta.url), 'utf8');
  assert.equal(COVERAGE_MIN_PCT, Number(/"history_coverage_min_pct": (\d+)/.exec(gate)![1]));
});

test('bad history is refused', () => {
  const good = creep(DATES.slice(0, 5));
  const tryWith = (bars: ReplayBar[], sessions = DATES.slice(0, 5), from = DATES[0]!) => prepareReplay(input([share('A', bars)], sessions, from));
  assert.throws(() => tryWith([good[1]!, good[0]!]), /out of order/);
  assert.throws(() => tryWith([good[0]!, good[0]!]), /out of order/);
  assert.throws(() => tryWith([{ ...good[0]!, date: '2025-02-30' }]), /not a date/);
  // Each figure out of place by itself, by the smallest step; and a bar whose figures all touch is a good one.
  const bad: [string, string, string, string][] = [['1', '2', '0', '1'], ['1', '3', '1.000000001', '2'], ['2', '3', '1.000000001', '1'], ['2', '1.999999999', '1', '1'], ['1', '1.999999999', '1', '2']];
  for (const b of bad) assert.throws(() => tryWith([bar(DATES[0]!, ...b)]), /impossible bar/, b.join());
  assert.doesNotThrow(() => tryWith([bar(DATES[0]!, '0.000000001', '0.000000001', '0.000000001', '0.000000001')]));
  assert.throws(() => tryWith(good, DATES.slice(0, 5), '2025-01-05'), /must be a session/);
  assert.throws(() => prepareReplay(input([share('A', good), share('A', good)], DATES.slice(0, 5), DATES[0]!)), /twice/);
});
