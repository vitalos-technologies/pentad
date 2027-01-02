// The two portfolios as they are kept (docs/36-intelligence.md section 6): one row an evening and one a trade, and nothing else is written.
import { londonDate } from '@pentad/core/days';
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { CLAIMS_FROM, judge, type Judged } from '@pentad/core/intel/past';
import { differences, measuresOf, openBook, type Book, type Holding, type Measures, type Order, type Said, type Trade } from '@pentad/core/intel/shadow';
import type { ReadingName } from '@pentad/core/intel/rows';
import { valueCents } from '@pentad/core/scorecard';
import { CENT, type Side } from '@pentad/core/sizing';
import { instant } from '../storage/asof.ts';
import { readBars } from './store-readings.ts';
import { namesOn } from '../storage/universe.ts';

export type Portfolio = 'A' | 'B';
/** intel_shadow_days.state. Decimals as text. `counts`: both had an answer that evening, so that their calls can be compared. */
interface State { holdings: { symbol: string; paid: string; stop: string; since: string; waits?: string }[]; orders: { symbol: string; side: Side; qty: string; limit: string | null; why: string; decidedOn: string }[]; said: Said[]; counts: boolean; note: string | null }
interface DayRow { portfolio: Portfolio; day: string; value: number; cash: number; holdings: string; state: string; benchmark: number | null; runId: string }

export function dayRow(db: D1Database, portfolio: Portfolio, book: Book, more: Pick<State, 'said' | 'counts' | 'note'> & { benchmark: bigint | null; rules: string; runId: string }): D1PreparedStatement {
  const holdings = book.holdings.map(h => ({ symbol: h.symbol, qty: formatDecimal(h.qty), price: formatDecimal(h.mark), value_cents: Number(valueCents([h], new Map([[h.symbol, h.mark]]))) }));
  const state: State = {
    holdings: book.holdings.map(h => ({ symbol: h.symbol, paid: formatDecimal(h.paid), stop: formatDecimal(h.stop), since: h.since, ...(h.waits && { waits: h.waits }) })),
    orders: book.orders.map(o => ({ symbol: o.symbol, side: o.side, qty: formatDecimal(o.qty), limit: o.limit === null ? null : formatDecimal(o.limit), why: o.why, decidedOn: o.decidedOn })), said: more.said, counts: more.counts, note: more.note,
  };
  return db.prepare('INSERT INTO intel_shadow_days (portfolio, day, value_cents, cash_cents, holdings, state, benchmark_cents, rules, run_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(portfolio, book.day, Number(book.valueCents), Number(book.cashCents), JSON.stringify(holdings), JSON.stringify(state), more.benchmark === null ? null : Number(more.benchmark), more.rules, more.runId, new Date().toISOString());
}
export const tradeRow = (db: D1Database, portfolio: Portfolio, t: Trade): D1PreparedStatement => db.prepare('INSERT INTO intel_shadow_trades (id, portfolio, symbol, side, qty, price, cost_cents, why, decided_on, filled_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(`${portfolio}:${t.symbol}:${t.side}:${t.decidedOn}`, portfolio, t.symbol, t.side, formatDecimal(t.qty), formatDecimal(t.price), Number(t.costCents), t.why, t.decidedOn, t.filledOn, new Date().toISOString());

const DAY = 'SELECT portfolio, day, value_cents AS value, cash_cents AS cash, holdings, state, benchmark_cents AS benchmark, run_id AS runId FROM intel_shadow_days';
/** Both as they were after their last evening, or null before the first. They are written together, so one never goes ahead of the other. */
export async function lastBooks(db: D1Database): Promise<Record<Portfolio, Book> | null> {
  const { results } = await db.prepare(`${DAY} WHERE day = (SELECT MAX(day) FROM intel_shadow_days WHERE portfolio = 'A')`).all<DayRow>(), a = results.find(r => r.portfolio === 'A'), b = results.find(r => r.portfolio === 'B');
  return a && b ? { A: bookOf(a), B: bookOf(b) } : null;
}
function bookOf(r: DayRow): Book {
  const state = JSON.parse(r.state) as State, shown = new Map((JSON.parse(r.holdings) as { symbol: string; qty: string; price: string }[]).map(h => [h.symbol, h]));
  return {
    ...openBook(r.day, BigInt(r.cash)), valueCents: BigInt(r.value),
    holdings: state.holdings.map((h): Holding => ({ symbol: h.symbol, qty: parseDecimal(shown.get(h.symbol)!.qty), mark: parseDecimal(shown.get(h.symbol)!.price), paid: parseDecimal(h.paid), stop: parseDecimal(h.stop), since: h.since, ...(h.waits && { waits: h.waits }) })),
    orders: state.orders.map((o): Order => ({ symbol: o.symbol, side: o.side, qty: parseDecimal(o.qty), limit: o.limit === null ? null : parseDecimal(o.limit), why: o.why, decidedOn: o.decidedOn })),
  };
}

export interface Score { days: number; beganOn: string | null; a: Measures | null; b: Measures | null; line: { day: string; a: bigint; b: bigint; benchmark: bigint | null }[]; differ: { symbol: string; day: string; a: string; b: string; why: string }[] }
/** For the scorecard: both side by side from their first day, and the newest evenings on which they said something else. */
export async function shadowScore(db: D1Database): Promise<Score> {
  const rows = (await db.prepare(`${DAY} ORDER BY day, portfolio`).all<DayRow>()).results, trades = (await db.prepare('SELECT portfolio, symbol, side, qty, price, cost_cents AS cost, filled_on AS filledOn FROM intel_shadow_trades').all<{ portfolio: Portfolio; symbol: string; side: Side; qty: string; price: string; cost: number; filledOn: string }>()).results;
  const own = (p: Portfolio): DayRow[] => rows.filter(r => r.portfolio === p), a = own('A'), b = own('B'), at = new Map(b.map(r => [r.day, r]));
  const measures = (p: Portfolio): Measures | null => measuresOf(own(p).map(r => BigInt(r.value)), trades.filter(t => t.portfolio === p).map(t => ({ symbol: t.symbol, side: t.side, amountCents: (parseDecimal(t.qty) * parseDecimal(t.price)) / (ONE * CENT), costCents: BigInt(t.cost), filledOn: t.filledOn })));
  const differ = [...a].reverse().flatMap(r => { const [x, y] = [JSON.parse(r.state) as State, JSON.parse(at.get(r.day)!.state) as State]; return x.counts ? differences(r.day, x.said, y.said) : []; });
  return { days: a.length, beganOn: a[0]?.day ?? null, a: measures('A'), b: measures('B'), line: a.map(r => ({ day: r.day, a: BigInt(r.value), b: BigInt(at.get(r.day)!.value), benchmark: r.benchmark === null ? null : BigInt(r.benchmark) })), differ: differ.slice(0, 30) };
}

const LOOK_BACK_DAYS = 60;
/** Whether the readings of the last 60 days were right, five sessions later. The first of a day that claims anything stands for that day. */
export async function readingsJudged(db: D1Database, asOf: string): Promise<Judged[]> {
  const at = instant(asOf), from = new Date(Date.parse(at) - LOOK_BACK_DAYS * 86_400_000).toISOString(), covered = await namesOn(db, londonDate(at));
  // The order of the tables is fixed (CROSS JOIN): left to choose, SQLite reads every reading since the first.
  const { results } = await db.prepare(`SELECT r.subject, r.reading, r.value, MIN(r.as_of) AS at FROM json_each(?1) s CROSS JOIN json_each(?4) k CROSS JOIN intel_readings r ON r.subject = s.value AND r.reading = k.key AND r.as_of BETWEEN ?2 AND ?3
    WHERE abs(r.value) >= k.value GROUP BY r.subject, r.reading, substr(r.as_of, 1, 10)`).bind(JSON.stringify(covered.map(c => c.symbol)), from, at, JSON.stringify(CLAIMS_FROM)).all<{ subject: string; reading: ReadingName; value: number; at: string }>();
  return judge(results, results.length ? (await readBars(db, covered, from, at)).map(({ of, bars }) => ({ ...of, bars })) : []);
}
