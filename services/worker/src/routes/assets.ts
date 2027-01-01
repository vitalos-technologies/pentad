// Screens 09 and 10: one name, from stored rows. The price is the last close that is final, with the day it is of.
import type { Context } from 'hono';
import { agreement } from '@pentad/core/agreement';
import { ROSE_TOO_FAST } from '@pentad/core/candidates';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import type { Action } from '@pentad/core/grading';
import { averageSeries } from '@pentad/core/indicators';
import { DEFAULT_TECHNICALS_RULES, WEEK_CLOSES, technicals } from '@pentad/core/technicals';
import { demoAsset, demoBars } from '@pentad/shared/demo';
import { ChartRange, type Asset, type Bars } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { WAITING, type ProposalStatus } from '../broker/ledger.ts';
import { fail, noDataYet } from '../respond.ts';
import { barsAsOf, finalAt, type StoredBar } from '../storage/bars.ts';
import { coinCredit } from '../storage/company.ts';
import { anyName, nameRow, type NameRow } from '../storage/names.ts';
import { LATEST, WAITS, accountOf, named, statusNow, stillOpen } from './rows.ts';
import { againstIt, signalsOf, verdictReads, verdictsOf } from './verdicts.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { newestOf, quoteOf, type Close } from './quotes.ts';

type C<P extends string> = Context<{ Bindings: Env }, P>;
const DAY = 86_400_000;
const daysBefore = (day: string, n: number): string => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const notCovered = (c: C<string>): Response => fail(c, 404, 'not_in_universe', 'Pentad does not cover this name.');

/** How far back a range goes from the last close. "1D" is the last day alone: Pentad keeps daily prices only. */
const BACK: Record<Exclude<ChartRange, 'All'>, number> = { '1D': 0, '1W': 7, '1M': 30, '3M': 91, '1Y': 365 };
export const within = (days: readonly StoredBar[], range: ChartRange): number => {
  const last = days.at(-1);
  if (!last || range === 'All') return 0;
  const from = daysBefore(last.sessionDate, BACK[range]);
  return days.findIndex(b => b.sessionDate >= from);
};

interface History { days: StoredBar[]; closes: bigint[]; average: (string | null)[]; close: Close | undefined }
/** Every stored day that is final, oldest first. */
export const finalDays = async (db: D1Database, symbol: string, now: string): Promise<StoredBar[]> => (await barsAsOf(db, [symbol], '2000-01-01', now.slice(0, 10), now)).filter(b => b.fetchedAt >= finalAt(b));
/** The same with the 200-day average at each. */
async function historyOf(db: D1Database, symbol: string, now: string): Promise<History> {
  const days = await finalDays(db, symbol, now);
  const closes = days.map(b => parseDecimal(b.close)), move = changeBps(closes.at(-1), closes.at(-2)), last = days.at(-1);
  return {
    days, closes, average: averageSeries(closes, DEFAULT_TECHNICALS_RULES.window).map(v => (v === null ? null : formatDecimal(v))),
    close: last && { price: last.close, changeBps: move === null ? null : Number(move), day: last.sessionDate },
  };
}

/** Alpaca is asked only for a name Pentad covers: `reads` finds it first. */
const newestIfCovered = async (c: C<string>, reads: Promise<D1Result[]>, symbol: string): ReturnType<typeof newestOf> => newestOf(c, (await reads)[0]?.results.length ? [symbol] : []);

interface Waiting { side: 'buy' | 'sell'; weight: number | null; status: ProposalStatus; since: string; initial: ProposalStatus; madeAt: string }

/** Screen 09. */
export async function asset(c: C<'/api/assets/:symbol'>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, symbol = c.req.param('symbol');
  if (DATA_SOURCE === 'demo') { const found = demoAsset(mode, symbol); return found ? c.json(found) : notCovered(c); }
  const now = new Date().toISOString(), account = await accountOf(db);
  const mine = account === null ? [] : [
    db.prepare('SELECT 1 AS found FROM watchlist_items WHERE account_id = ? AND symbol = ?').bind(account, symbol),
    db.prepare('SELECT action, run_id AS run FROM calls WHERE account_id = ? AND symbol = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').bind(account, symbol),
    db.prepare(`SELECT p.side, p.weight_bps AS weight, p.initial_status AS initial, p.created_at AS madeAt, s.status, s.since FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.account_id = ? AND p.symbol = ? AND p.mode = ? AND p.created_at >= ? AND s.status IN ${WAITS} ORDER BY p.created_at DESC, p.rowid DESC LIMIT 1`).bind(account, symbol, mode, stillOpen(now)),
    db.prepare(`SELECT ineligible_reason AS reason FROM candidates WHERE symbol = ?2 AND (ineligible_reason = ?3 OR ineligible_reason LIKE 'No buy before %') AND run_id = ${LATEST}`).bind(account, symbol, ROSE_TOO_FAST),
    ...verdictReads(db, account, symbol),
  ];
  const reads = db.batch([nameRow(db, symbol), anyName(db), ...mine]);
  const [[row, any, pin, call, waiting, chased, made, asked], history, newest, splits, credit] = await Promise.all([reads, historyOf(db, symbol, now), newestIfCovered(c, reads, symbol), splitsAsOf(db, [symbol], now), coinCredit(c.env, [symbol], now)]);
  const name = row?.results[0] as NameRow | undefined;
  if (!name) return any?.results.length ? notCovered(c) : noDataYet(c);
  const last = call?.results[0] as { action: Action; run: string } | undefined, p = waiting?.results[0] as Waiting | undefined;
  const { run, research } = verdictsOf(made?.results ?? [], asked?.results ?? [], now), from = within(history.days, '3M');
  return c.json({
    as_of: now, mode, sample: false, ...newest.asked, ...named(symbol, name.name), name: name.name, ...quoteOf(symbol, history.close, newest.prices.get(symbol), splits), credit,
    pinned: (pin?.results.length ?? 0) > 0, call: last?.action ?? null,
    series: { prices: history.days.slice(from).map(b => b.close), average: history.average.slice(from) },
    // Only a call of the same evening can agree with these checks.
    research, agree: agreement(last && last.run === run ? last.action : null, signalsOf(made?.results ?? [])),
    against: last && last.run === run && last.action !== 'hold' ? againstIt(last.action, made!.results) : null,
    proposal: p && WAITING.includes(statusNow(p, now)) ? { side: p.side, weight_bps: p.weight } : null,
    waiting: (chased?.results[0] as { reason: string } | undefined)?.reason ?? null,
  } satisfies Asset);
}

/** Screen 10. The trend check is worked out from the closes on the chart, by the rule the evening uses. */
export async function bars(c: C<'/api/assets/:symbol/bars'>): Promise<Response> {
  const range = ChartRange.safeParse(c.req.query('range') ?? '3M');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, symbol = c.req.param('symbol');
  if (DATA_SOURCE === 'demo') { const found = demoBars(mode, symbol, range.data); return found ? c.json(found) : notCovered(c); }
  const now = new Date().toISOString();
  const reads = db.batch([nameRow(db, symbol), anyName(db)]);
  const [[row, any], history, newest, splits] = await Promise.all([reads, historyOf(db, symbol, now), newestIfCovered(c, reads, symbol), splitsAsOf(db, [symbol], now)]);
  const name = row?.results[0] as NameRow | undefined;
  if (!name) return any?.results.length ? notCovered(c) : noDataYet(c);
  const t = technicals(history.closes, WEEK_CLOSES[symbol.includes('/') ? 'crypto' : 'us_equity']), from = within(history.days, range.data);
  return c.json({
    as_of: now, mode, sample: false, ...newest.asked, ...named(symbol, name.name), name: name.name, ...quoteOf(symbol, history.close, newest.prices.get(symbol), splits), range: range.data,
    bars: history.days.slice(from).map(b => ({ at: `${b.sessionDate}T12:00:00.000Z`, open: b.open, high: b.high, low: b.low, close: b.close, volume: Number(b.volume) })), average: history.average.slice(from),
    trend: t.aboveBps === undefined ? null : { result: t.signal === '+' ? 'pass' : t.signal === '-' ? 'fail' : 'mixed', above_bps: Number(t.aboveBps), rising_weeks: t.risingWeeks ?? 0 },
  } satisfies Bars);
}
