import type { Context } from 'hono';
import { demoToday } from '@pentad/shared/demo';
import type { Today } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { WAITING, type ProposalStatus } from '../broker/ledger.ts';
import { WATCHED } from '../storage/watchlist.ts';
import { HELD, WAITS, accountOf, headOf, lastCloses, lastValue, named, runHead, statusNow, stillOpen, type Mark } from './rows.ts';
import { latestLine, type StoredClose } from '../pipeline/line.ts';
import { nameOf } from '../storage/members.ts';
import { lastDayOf } from './last-day.ts';
import { accountAt } from './money.ts';
import { returnsOf } from './scorecard.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { newestOf, quoteOf } from './quotes.ts';

/** Yesterday's proposals end when a run is published, so what is left here is the latest run's. */
interface Waiting { side: 'buy' | 'sell'; symbol: string; weight: number | null; status: ProposalStatus; since: string; initial: ProposalStatus; madeAt: string }
interface Pin { symbol: string; name: string | null; held: number; call: 'buy' | 'hold' | 'sell' | null; f: Mark | null; s: Mark | null; t: Mark | null }

/** The newest signal of one check for a pinned name. One that had nothing to judge is no signal, as on Asset detail: "=" would say that it came out even. */
const signal = (check: string): string => `(SELECT CASE v.label WHEN 'No data' THEN 'none' ELSE v.signal END FROM verdicts v JOIN runs r ON r.id = v.run_id AND r.account_id = ?1 WHERE v.symbol = w.symbol AND v.check_name = '${check}' ORDER BY v.created_at DESC, v.rowid DESC LIMIT 1)`;

/** Screen 01. Four trips to the database: the account, everything about it, the closes of the pinned names, and the value line. */
export async function today(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoToday(mode));
  const now = new Date().toISOString(), account = await accountOf(db);
  const [value, run, first, pinned] = account === null ? [] : await db.batch([
    lastValue(db, account), runHead(db, account, null),
    db.prepare(`SELECT p.side, p.symbol, p.weight_bps AS weight, p.initial_status AS initial, p.created_at AS madeAt, s.status, s.since FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id LEFT JOIN candidates k ON k.run_id = p.run_id AND k.symbol = p.symbol
      WHERE p.origin IS NULL AND p.account_id = ?1 AND p.mode = ?2 AND p.created_at >= ?3 AND s.status IN ${WAITS} ORDER BY k.score DESC, p.weight_bps DESC, p.symbol`).bind(account, mode, stillOpen(now)),
    db.prepare(`SELECT w.symbol, ${nameOf('w.symbol')} AS name, w.symbol IN ${HELD} AS held, (SELECT c.action FROM calls c WHERE c.account_id = ?1 AND c.symbol = w.symbol ORDER BY c.created_at DESC, c.rowid DESC LIMIT 1) AS call,
      ${signal('fundamentals')} AS f, ${signal('sentiment')} AS s, ${signal('technicals')} AS t FROM ${WATCHED} w ORDER BY w.place, w.symbol`).bind(account),
  ]);
  const pins = (pinned?.results ?? []) as unknown as Pin[], head = headOf(run?.results[0]);
  const waiting = ((first?.results ?? []) as unknown as Waiting[]).filter(p => WAITING.includes(statusNow(p, now))), [top] = waiting;
  const worth = value?.results[0] as (StoredClose & { written: string }) | undefined, shown = worth && accountAt(worth);
  const symbols = pins.map(p => p.symbol), [closes, newest, splits, stored, last_day] = await Promise.all([lastCloses(db, symbols, now), newestOf(c, symbols), splitsAsOf(db, symbols, now), account === null ? null : latestLine(db, account), account === null || !shown ? null : lastDayOf(db, account, mode, worth, shown, now)]), line = returnsOf(stored?.points ?? []);
  return c.json({
    as_of: now, mode, sample: false, ...newest.asked,
    // The value is the newest snapshot; the return and both lines are what the evening worked out (SCR-002).
    portfolio: { value_cents: worth?.value ?? null, since_start_bps: line.sinceStartBps, benchmark_bps: line.benchmarkBps, last_day }, equity: { days: line.days, pentad_cents: line.pentad, benchmark_cents: line.benchmark },
    run: head && { status: head.status, done: head.done, total: head.total, finished_at: head.finishedAt, practice: head.practice },
    proposals: { waiting: waiting.length, first: top ? { side: top.side, symbol: top.symbol, weight_bps: top.weight } : null },
    watchlist: pins.map(p => ({ ...named(p.symbol, p.name), held: p.held === 1, signals: { F: p.f ?? 'none', S: p.s ?? 'none', T: p.t ?? 'none' }, ...quoteOf(p.symbol, closes.get(p.symbol), newest.prices.get(p.symbol), splits), call: p.call })),
  } satisfies Today);
}
