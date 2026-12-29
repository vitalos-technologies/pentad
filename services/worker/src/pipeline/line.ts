// What Pentad is worth at each close beside buy and hold (SCR-001 to SCR-004). The evening works the whole line out again from
// the journal and the provider's lists, and stores it: the screens read the newest one and work nothing out.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { correctedLine, type LineInput } from '@pentad/core/line';
import { basketValueCents, equalBasket } from '@pentad/core/scorecard';
import type { Env } from '../env.ts';
import { barsAsOf } from '../storage/bars.ts';
import { listedEventsAsOf } from '../storage/events.ts';
import { appendOnce } from '../storage/journal.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { isWholeDay } from './bars.ts';
import type { Run, StepResult } from './run.ts';

export interface StoredLine {
  /** From this close on both lines can be compared: the trial's first day, or the first close there is. */
  startedOn: string;
  /** Oldest first. `benchmark_cents` is null before a trial has fixed its basket, and `raw_cents` is the account's own figure. */
  points: { date: string; value_cents: number; raw_cents: number; benchmark_cents: number | null }[];
  /** Days on which a figure could not be explained, and names that cannot be compared since a day. Nothing is corrected for them. */
  marks: { date: string; symbol: string; kind: 'not_explained' | 'not_comparable' }[];
}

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
  const input = await inputOf(db, run, trial?.started_on ?? '');
  const startedOn = input.closes[0]?.date;
  if (startedOn === undefined) return done(0, 'no close has been recorded yet');

  const line = correctedLine(input);
  const held = trial ? await buyAndHold(db, run, (JSON.parse(trial.benchmark_basket_json) as Basket).members, BigInt(trial.starting_cash_cents), line.points.map(p => p.date)) : null;
  const benchmark = Array.isArray(held) ? held : null, without = held && !Array.isArray(held) ? held.without : [];
  const stored: StoredLine = {
    startedOn,
    points: line.points.map((p, k) => ({ date: p.date, value_cents: Number(p.valueCents), raw_cents: Number(p.rawCents), benchmark_cents: benchmark ? Number(benchmark[k]) : null })),
    marks: line.corrections.flatMap(({ date, symbol, kind }) => (kind === 'not_explained' || kind === 'not_comparable' ? [{ date, symbol, kind }] : [])),
  };
  const now = new Date().toISOString();
  // A correction's id is its content: one that comes out the same again is the row that is there, and another figure is a new row.
  const rows = line.corrections.map(c => ({ ...c, qty: formatDecimal(c.qty), cents: Number(c.cents), id: [run.accountId, c.symbol, c.date, c.kind, c.source, formatDecimal(c.qty), c.cents].join(':') }));
  await db.batch([
    db.prepare(`INSERT INTO value_corrections (id, run_id, account_id, symbol, session_date, kind, ex_date, source, qty, cents, created_at)
      SELECT value ->> 'id', ?2, ?3, value ->> 'symbol', value ->> 'date', value ->> 'kind', value ->> 'exDate', value ->> 'source', value ->> 'qty', value ->> 'cents', ?4 FROM json_each(?1)
      WHERE NOT EXISTS (SELECT 1 FROM value_corrections WHERE id = value ->> 'id')`).bind(JSON.stringify(rows), run.runId, run.accountId, now),
    db.prepare('INSERT INTO value_lines (id, account_id, london_date, started_on, line_json, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE NOT EXISTS (SELECT 1 FROM value_lines WHERE id = ?1)')
      .bind(run.runId, run.accountId, run.londonDate, startedOn, JSON.stringify(stored), now),
  ]);
  const names = (kind: string): string => [...new Set(stored.marks.filter(m => m.kind === kind).map(m => m.symbol))].join(', ');
  return done(stored.points.length, [without.length && `no buy and hold yet, no first price: ${without.join(', ')}`, names('not_explained') && `not explained: ${names('not_explained')}`, names('not_comparable') && `not comparable: ${names('not_comparable')}`].filter(Boolean).join('; ') || null);
}

async function inputOf(db: D1Database, run: Run, from: string): Promise<LineInput> {
  const { results: closes } = await db.prepare(`SELECT session_date AS date, taken_at AS at, value_cents AS value, positions_json AS positions FROM equity_snapshots s
    WHERE account_id = ?1 AND reason = 'close' AND session_date BETWEEN ?2 AND ?3 AND rowid = (SELECT MAX(rowid) FROM equity_snapshots WHERE account_id = ?1 AND reason = 'close' AND session_date = s.session_date) ORDER BY session_date`)
    .bind(run.accountId, from, run.londonDate).all<{ date: string; at: string; value: number; positions: string }>();
  const { results: fills } = await db.prepare('SELECT o.symbol, o.side, f.qty, f.price, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? ORDER BY f.filled_at').bind(run.accountId).all<{ symbol: string; side: 'buy' | 'sell'; qty: string; price: string; at: string }>();
  // The broker gives a dividend a day and no time, and the day is in the row's details.
  const { results: paid } = await db.prepare("SELECT id, symbol, amount_cents AS cents, COALESCE(broker_time, detail_json ->> 'day', created_at) AS at FROM external_events WHERE account_id = ? AND kind = 'dividend' AND symbol IS NOT NULL AND amount_cents IS NOT NULL ORDER BY at").bind(run.accountId).all<{ id: string; symbol: string; cents: number; at: string }>();
  const parsed = closes.map(c => ({ date: c.date, at: iso(c.at), valueCents: BigInt(c.value), positions: (JSON.parse(c.positions) as { symbol: string; qty: string; price: string }[]).map(p => ({ symbol: p.symbol, qty: parseDecimal(p.qty), price: parseDecimal(p.price) })) }));
  const names = [...new Set([...parsed.flatMap(c => c.positions.map(p => p.symbol)), ...fills.map(f => f.symbol)])];
  return {
    closes: parsed,
    fills: fills.map(f => ({ ...f, at: iso(f.at), qty: parseDecimal(f.qty), price: parseDecimal(f.price) })),
    paid: paid.map(p => ({ ...p, at: iso(p.at), cents: BigInt(p.cents) })),
    splits: (await splitsAsOf(db, names, run.asOf)).map(s => ({ symbol: s.symbol, kind: s.kind, exDate: s.exDate, newRate: parseDecimal(s.newRate), oldRate: parseDecimal(s.oldRate) })),
    // No currency means that the provider gave none, which it does for US dollars. An amount in another one is never added as dollars.
    events: (await listedEventsAsOf(db, names, run.asOf)).map(e => ({ id: e.id, symbol: e.symbol, kind: e.kind, exDate: e.exDate, perShare: e.kind === 'cash_dividend' && e.amount !== null && (e.currency ?? 'USD') === 'USD' ? parseDecimal(e.amount) : null })),
  };
}
const iso = (at: string): string => new Date(at).toISOString();

const NAMES_A_QUERY = 50;
/**
 * The starting cash in equal parts in every member at the first close, and never touched. Read at prices the provider has
 * adjusted for splits and dividends, on both ends alike, so neither changes it. A name without a price that day keeps its last one.
 * `without`: names with no price on the first day. A coin's comes with the day after, and until then there is no line.
 */
async function buyAndHold(db: D1Database, run: Run, members: readonly string[], cashCents: bigint, dates: readonly string[]): Promise<bigint[] | { without: string[] }> {
  const closes = new Map<string, Map<string, bigint>>(dates.map(d => [d, new Map()]));
  for (let k = 0; k < members.length; k += NAMES_A_QUERY) {
    const names = members.slice(k, k + NAMES_A_QUERY), last = new Map<string, bigint>();
    const bars = (await barsAsOf(db, names, dates[0]!, dates.at(-1)!, run.asOf)).filter(b => isWholeDay(b));
    for (const date of dates) {
      for (const b of bars.filter(x => x.sessionDate === date)) last.set(b.symbol, parseDecimal(b.close));
      for (const [symbol, price] of last) closes.get(date)!.set(symbol, price);
    }
  }
  const first = closes.get(dates[0]!)!, without = members.filter(m => !first.has(m));
  if (without.length) return { without };
  const basket = equalBasket(cashCents, members.map(symbol => ({ symbol, price: first.get(symbol)! })));
  return dates.map(d => basketValueCents(basket, closes.get(d)!));
}

