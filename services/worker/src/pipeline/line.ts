// What Pentad is worth at each close beside buy and hold (SCR-001 to SCR-004). The evening works the whole line out again from
// the journal and the provider's lists, and stores it: the screens read the newest one and work nothing out.
import config from '../../../../config/trading.json';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { londonDate } from '@pentad/core/days';
import { correctedLine, type CorrectionKind, type LineInput } from '@pentad/core/line';
import { tradingRules } from '@pentad/core/rules';
import { basketValueCents, equalBasket } from '@pentad/core/scorecard';
import type { Env } from '../env.ts';
import { barsAsOf } from '../storage/bars.ts';
import { listedEventsAsOf } from '../storage/events.ts';
import { appendOnce } from '../storage/journal.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { isWholeDay } from './bars.ts';
import type { Run, StepResult } from './run.ts';

const COSTS = tradingRules(config).costBps;

export interface StoredLine {
  /** From this close on both lines can be compared: the trial's first day, or the first close there is. */
  startedOn: string;
  /**
   * Oldest first. `value_cents` goes from the first close by each day's return without what was paid in or out, so for "since start"
   * and the drawdown; `raw_cents` is what the account is worth. `benchmark_cents` is null before a trial has fixed its basket.
   */
  points: { date: string; value_cents: number; raw_cents: number; benchmark_cents: number | null; /** What the cost model charges every fill in the account since the close before (EVL-004). It is in no other figure. */ cost_cents: number }[];
  /** Days on which a figure could not be explained, names that cannot be compared since a day, and days with a payment (`symbol` is USD, or the shares that came). */
  marks: { date: string; symbol: string; kind: Mark }[];
  /** Members of the basket that buy and hold goes without, because they had no price on the first day. */
  left_out: string[];
  /** Listed dividends that the account has not paid and Pentad added to the line, at its last point. A paper account pays none. */
  dividends_added_cents: number;
}

type Mark = 'not_explained' | 'not_comparable' | 'paid_in' | 'paid_out';
const isMark = (kind: CorrectionKind): kind is Mark => ['not_explained', 'not_comparable', 'paid_in', 'paid_out'].includes(kind);

interface Basket { members: string[] }
/**
 * Writes the first day of a trial segment (SCR-001, EVL-001): what buy and hold holds from that day's close on, in equal
 * parts. Nobody calls it yet: the paper trial starts on the Owner's word (docs/50-phases.md, Phase 9). A second call for the same day adds nothing.
 */
export async function startSegment(db: D1Database, s: { accountId: string; startedOn: string; startingCashCents: bigint; members: readonly string[]; baseline: object; reason: string }): Promise<boolean> {
  if (s.startingCashCents <= 0n || s.members.length === 0 || new Set(s.members).size !== s.members.length) throw new RangeError('a segment needs cash, and members named once');
  const basket: Basket = { members: [...s.members].sort() };
  return appendOnce(db, 'trial_segments', {
    id: `${s.accountId}:${s.startedOn}`, account_id: s.accountId, started_on: s.startedOn, starting_cash_cents: Number(s.startingCashCents), baseline_json: JSON.stringify(s.baseline),
    benchmark_basket_json: JSON.stringify(basket), reason: s.reason, created_at: new Date().toISOString(),
  });
}

/** For the Today and Scorecard screens: the newest line, or null while there is none ("not known yet"). */
export async function latestLine(db: D1Database, accountId: string): Promise<StoredLine | null> {
  const json = await db.prepare('SELECT line_json FROM value_lines WHERE account_id = ? ORDER BY london_date DESC, rowid DESC LIMIT 1').bind(accountId).first<string>('line_json');
  return json === null ? null : JSON.parse(json) as StoredLine;
}

export async function lineStep(env: Pick<Env, 'DB'>, run: Run): Promise<StepResult> {
  const db = env.DB, done = (n: number, note: string | null): StepResult => ({ items: n, dropped: 0, costMicroUsd: 0, note });
  if (await db.prepare('SELECT 1 FROM value_lines WHERE id = ?').bind(run.runId).first()) return done(0, null);
  const trial = await db.prepare('SELECT started_on, starting_cash_cents, benchmark_basket_json FROM trial_segments WHERE account_id = ? AND started_on <= ? ORDER BY started_on DESC, rowid DESC LIMIT 1')
    .bind(run.accountId, run.londonDate).first<{ started_on: string; starting_cash_cents: number; benchmark_basket_json: string }>();
  const { input, closeIds } = await inputOf(db, run, trial?.started_on ?? '');
  const startedOn = input.closes[0]?.date;
  if (startedOn === undefined) return done(0, 'no close has been recorded yet');

  const line = correctedLine(input);
  const held = trial ? await buyAndHold(db, run, (JSON.parse(trial.benchmark_basket_json) as Basket).members, BigInt(trial.starting_cash_cents), line.points.map(p => p.date)) : null;
  const stored: StoredLine = {
    startedOn,
    points: line.points.map((p, k) => ({ date: p.date, value_cents: Number(p.valueCents), raw_cents: Number(p.rawCents), benchmark_cents: held?.values ? Number(held.values[k]) : null, cost_cents: costBetween(input, k) })),
    marks: line.corrections.flatMap(({ date, symbol, kind }) => (isMark(kind) ? [{ date, symbol, kind }] : [])),
    left_out: held?.leftOut ?? [],
    dividends_added_cents: Number(line.corrections.reduce((sum, c) => (c.kind === 'dividend' || c.kind === 'dividend_paid' ? sum + c.cents : sum), 0n)),
  };
  const now = new Date().toISOString();
  // A correction's id is its content: one that comes out the same again is the row that is there, and another figure is a new row.
  const rows = line.corrections.map(c => ({ ...c, qty: formatDecimal(c.qty), cents: Number(c.cents), corrects: closeIds.get(c.date) ?? null, id: [run.accountId, c.symbol, c.date, c.kind, c.source, formatDecimal(c.qty), c.cents].join(':') }));
  await db.batch([
    db.prepare(`INSERT INTO value_corrections (id, run_id, account_id, symbol, session_date, kind, ex_date, source, qty, cents, corrects, created_at)
      SELECT value ->> 'id', ?2, ?3, value ->> 'symbol', value ->> 'date', value ->> 'kind', value ->> 'exDate', value ->> 'source', value ->> 'qty', value ->> 'cents', value ->> 'corrects', ?4 FROM json_each(?1)
      WHERE NOT EXISTS (SELECT 1 FROM value_corrections WHERE id = value ->> 'id')`).bind(JSON.stringify(rows), run.runId, run.accountId, now),
    db.prepare('INSERT INTO value_lines (id, account_id, london_date, started_on, line_json, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE NOT EXISTS (SELECT 1 FROM value_lines WHERE id = ?1)')
      .bind(run.runId, run.accountId, run.londonDate, startedOn, JSON.stringify(stored), now),
  ]);
  const names = (kind: string): string => [...new Set(stored.marks.filter(m => m.kind === kind).map(m => m.symbol))].join(', ');
  return done(stored.points.length, [stored.left_out.length && `buy and hold goes without, no first price: ${stored.left_out.join(', ')}`, names('not_explained') && `not explained: ${names('not_explained')}`, names('not_comparable') && `not comparable: ${names('not_comparable')}`].filter(Boolean).join('; ') || null);
}

/** Trades made in Alpaca's own app are charged too, because what came of them is in the line as well. */
function costBetween({ closes, fills }: LineInput, k: number): number {
  const before = closes[k - 1], close = closes[k]!;
  if (!before) return 0;
  // Units of 1e-9 for the quantity and the price, 100 cents to a dollar, basis points: rounded once for the day.
  const sum = fills.filter(f => f.at > before.at && f.at <= close.at).reduce((n, f) => n + f.qty * f.price * COSTS[f.symbol.includes('/') ? 'crypto' : 'us_equity'], 0n), whole = 10n ** 20n;
  return Number((sum + whole / 2n) / whole);
}

export interface StoredClose { id: string; date: string; at: string; /** The close it is for. */ closed_at: string; value: number; cash: number; positions: string }
/**
 * The account at each US close, one for a session, oldest first. The round and the evening can each have taken one. The first after the
 * close counts, by when it was read and not by the time it is for; one read on another day is no close, because coins have moved on.
 */
export async function closesOf(db: D1Database, accountId: string, from: string, to: string): Promise<StoredClose[]> {
  const { results: all } = await db.prepare(`SELECT id, session_date AS date, created_at AS at, taken_at AS closed_at, value_cents AS value, cash_cents AS cash, positions_json AS positions FROM equity_snapshots
    WHERE account_id = ? AND reason = 'close' AND session_date BETWEEN ? AND ? ORDER BY session_date, created_at, rowid`).bind(accountId, from, to).all<StoredClose>();
  return all.filter(c => londonDate(c.at) === c.date).filter((c, k, own) => c.date !== own[k - 1]?.date);
}

async function inputOf(db: D1Database, run: Run, from: string): Promise<{ input: LineInput; closeIds: Map<string, string> }> {
  const closes = await closesOf(db, run.accountId, from, run.londonDate);
  const { results: fills } = await db.prepare('SELECT o.symbol, o.side, f.qty, f.price, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? ORDER BY f.filled_at').bind(run.accountId).all<{ symbol: string; side: 'buy' | 'sell'; qty: string; price: string; at: string }>();
  // The broker gives a dividend or a payment a day and no time, and the day is in the row's details. Quantities and prices there are
  // whole numbers of 1e-9, as broker/reconcile.ts writes them.
  const { results: outside } = await db.prepare("SELECT id, kind, symbol, amount_cents AS cents, COALESCE(broker_time, detail_json ->> 'day', created_at) AS at, detail_json ->> 'change' AS change, detail_json ->> 'price' AS price FROM external_events WHERE account_id = ? AND kind IN ('dividend', 'trade', 'transfer', 'other') ORDER BY at")
    .bind(run.accountId).all<{ id: string; kind: string; symbol: string | null; cents: number | null; at: string; change: string | null; price: string | null }>();
  const paid = outside.flatMap(e => (e.kind === 'dividend' && e.symbol !== null && e.cents !== null ? [{ id: e.id, symbol: e.symbol, cents: e.cents, at: e.at }] : []));
  // A trade made in Alpaca's own app is a trade of the account.
  const trades = outside.flatMap(e => {
    const qty = BigInt(e.change ?? 0);
    return e.kind === 'trade' && e.symbol !== null && e.price !== null && qty !== 0n ? [{ symbol: e.symbol, side: qty > 0n ? 'buy' as const : 'sell' as const, qty: qty > 0n ? qty : -qty, price: BigInt(e.price), at: iso(e.at) }] : [];
  });
  const payments = outside.flatMap(e => {
    if (e.kind !== 'transfer' && e.kind !== 'other') return [];
    const change = BigInt(e.change ?? 0), shares = e.symbol !== null && change !== 0n ? { symbol: e.symbol, qty: change } : null;
    if (shares === null && e.cents === null) return [];
    return [{ id: e.id, at: iso(e.at), cents: e.cents === null ? null : BigInt(e.cents), shares, clear: e.kind === 'transfer' && shares === null }];
  });
  const parsed = closes.map(c => ({ date: c.date, at: iso(c.at), valueCents: BigInt(c.value), positions: (JSON.parse(c.positions) as { symbol: string; qty: string; price: string | null }[]).map(p => ({ symbol: p.symbol, qty: parseDecimal(p.qty), price: p.price === null ? null : parseDecimal(p.price) })) }));
  const names = [...new Set([...parsed.flatMap(c => c.positions.map(p => p.symbol)), ...fills.map(f => f.symbol), ...trades.map(f => f.symbol)])];
  const input: LineInput = {
    closes: parsed,
    fills: [...fills.map(f => ({ ...f, at: iso(f.at), qty: parseDecimal(f.qty), price: parseDecimal(f.price) })), ...trades],
    payments,
    paid: paid.map(p => ({ ...p, at: iso(p.at), cents: BigInt(p.cents) })),
    splits: (await splitsAsOf(db, names, run.asOf)).map(s => ({ symbol: s.symbol, kind: s.kind, exDate: s.exDate, newRate: parseDecimal(s.newRate), oldRate: parseDecimal(s.oldRate) })),
    // No currency means that the provider gave none, which it does for US dollars. An amount in another one is never added as dollars.
    events: (await listedEventsAsOf(db, names, run.asOf)).map(e => ({ id: e.id, symbol: e.symbol, kind: e.kind, exDate: e.exDate, perShare: e.kind === 'cash_dividend' && e.amount !== null && (e.currency ?? 'USD') === 'USD' ? parseDecimal(e.amount) : null })),
  };
  return { input, closeIds: new Map(closes.map(c => [c.date, c.id])) };
}
const iso = (at: string): string => new Date(at).toISOString();

const NAMES_A_QUERY = 50;
/**
 * The starting cash in equal parts in every member at the first close, and never touched. Read at prices the provider has
 * adjusted for splits and dividends, on both ends alike, so neither changes it. A name without a price that day keeps its last one.
 * A name that had no price on the first day is left out, and the others share its part. A coin's price comes with the evening after,
 * so on the first evening nobody is left out yet: what was bought at that close is worth what it cost.
 */
export async function buyAndHold(db: D1Database, run: Run, members: readonly string[], cashCents: bigint, dates: readonly string[]): Promise<{ values: bigint[] | null; leftOut: string[] }> {
  const closes = new Map<string, Map<string, bigint>>(dates.map(d => [d, new Map()]));
  for (let k = 0; k < members.length; k += NAMES_A_QUERY) {
    const names = members.slice(k, k + NAMES_A_QUERY), last = new Map<string, bigint>();
    const bars = (await barsAsOf(db, names, dates[0]!, dates.at(-1)!, run.asOf)).filter(b => isWholeDay(b));
    for (const date of dates) {
      for (const b of bars.filter(x => x.sessionDate === date)) { const price = parseDecimal(b.close); if (price > 0n) last.set(b.symbol, price); }
      for (const [symbol, price] of last) closes.get(date)!.set(symbol, price);
    }
  }
  const first = closes.get(dates[0]!)!, bought = members.filter(m => first.has(m)), leftOut = members.filter(m => !first.has(m));
  if (dates.length === 1) return { values: [cashCents], leftOut: [] };
  if (bought.length === 0) return { values: null, leftOut };
  const basket = equalBasket(cashCents, bought.map(symbol => ({ symbol, price: first.get(symbol)! })));
  return { values: dates.map(d => basketValueCents(basket, closes.get(d)!)), leftOut };
}

