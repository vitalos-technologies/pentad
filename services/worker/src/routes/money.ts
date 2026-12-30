// Where the money is, where it was and where a change came from (ADR-026: screens 25, 26, 27 and 43). They read and change nothing.
import type { Context } from 'hono';
import { z } from 'zod';
import config from '../../../../config/trading.json';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { weightBps } from '@pentad/core/holding';
import { profitOf, type Profit, type AccountAt, type Move, type Trade } from '@pentad/core/profit';
import { tradingRules } from '@pentad/core/rules';
import type { Side } from '@pentad/core/sizing';
import { demoAllocation, demoPerformance, demoPortfolioHistory, demoProfitLoss } from '@pentad/shared/demo';
import { ScoreRange, type Allocation, type Performance, type PortfolioHistory, type ProfitLoss } from '@pentad/shared/schemas';
import type { Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { closesOf, latestLine, type StoredClose } from '../pipeline/line.ts';
import { callsByName, scoreOf } from '../pipeline/score.ts';
import { fail } from '../respond.ts';
import { COMPARED } from '../run/collect.ts';
import { london } from '../run/schedule.ts';
import { barsAsOf } from '../storage/bars.ts';
import { nameOf } from '../storage/members.ts';
import { holdingsOf } from './holdings.ts';
import { accountOf, named } from './rows.ts';

const DAY = 86_400_000, MAX_POSITION_BPS = tradingRules(config).limits.maxPositionBps;

/** The newest name and sector stored for each symbol. */
async function aboutOf(db: D1Database, symbols: readonly string[]): Promise<Map<string, { name: string | null; sector: string | null }>> {
  if (!symbols.length) return new Map();
  const { results } = await db.prepare(`SELECT h.value AS symbol, ${nameOf('h.value')} AS name, (SELECT u.sector FROM universe_members u WHERE u.symbol = h.value AND u.sector IS NOT NULL ORDER BY u.rowid DESC LIMIT 1) AS sector FROM json_each(?) h`)
    .bind(JSON.stringify(symbols)).all<{ symbol: string; name: string | null; sector: string | null }>();
  return new Map(results.map(r => [r.symbol, r]));
}

const sectorLabel = (symbol: string, sector: string | null | undefined): string => (symbol.includes('/') ? 'Coins' : sector ?? 'No sector known');

/** Screen 25: weights of one time (APP-225). */
export const allocation = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoAllocation(mode));
  const desk = deskFor(c.env), as_of = desk?.now() ?? new Date().toISOString(), account = await accountOf(db), all = account === null ? null : await holdingsOf(db, desk, account);
  const envelope = { as_of, mode, sample: false, max_position_bps: Number(MAX_POSITION_BPS) };
  if (!all) return c.json({ ...envelope, valued_at: null, total_cents: null, not_valued: [], cash: null, names: [], classes: [], sectors: [] } satisfies Allocation);
  const about = await aboutOf(db, all.held.map(h => h.symbol)), total = all.held.reduce((sum, h) => sum + (h.valueCents ?? 0n), all.cashCents);
  // An account worth nothing has no weights.
  const weight = (cents: bigint): number => (total > 0n ? Number(weightBps(cents, total)) : 0);
  const names = all.held.map(h => ({ ...h, coin: h.symbol.includes('/'), sector: h.symbol.includes('/') ? null : about.get(h.symbol)?.sector ?? null })).sort((a, b) => Number((b.valueCents ?? -1n) - (a.valueCents ?? -1n)));
  const slices = (label: (h: (typeof names)[number]) => string): Allocation['classes'] => {
    const by = new Map<string, bigint>();
    for (const h of names) if (h.valueCents !== null) by.set(label(h), (by.get(label(h)) ?? 0n) + h.valueCents);
    return [...by].sort((a, b) => Number(b[1] - a[1])).map(([name, cents]) => ({ label: name, value_cents: Number(cents), weight_bps: weight(cents) }));
  };
  return c.json({
    ...envelope, valued_at: all.at, total_cents: Number(total), not_valued: names.filter(h => h.valueCents === null).map(h => h.symbol), cash: { value_cents: Number(all.cashCents), weight_bps: weight(all.cashCents) },
    names: names.map(h => ({
      ...named(h.symbol, about.get(h.symbol)?.name ?? null), class: h.coin ? 'coin' : 'share', sector: h.sector, value_cents: h.valueCents === null ? null : Number(h.valueCents), weight_bps: h.valueCents === null ? null : weight(h.valueCents),
      over_limit: h.valueCents === null ? null : h.valueCents * 10_000n > total * MAX_POSITION_BPS,
    })),
    classes: slices(h => (h.coin ? 'Coins' : 'Shares')), sectors: slices(h => sectorLabel(h.symbol, h.sector)),
  } satisfies Allocation);
};

const accountAt = (c: StoredClose): AccountAt => ({
  at: new Date(c.at).toISOString(), cashCents: BigInt(c.cash), holdings: (JSON.parse(c.positions) as { symbol: string; qty: string; value_cents: number }[]).map(p => ({ symbol: p.symbol, qty: parseDecimal(p.qty), valueCents: BigInt(p.value_cents) })),
});
/** Every trade in the account up to a moment, Pentad's and those made in the broker's own app, and all else that moved it. */
async function movedUntil(db: D1Database, account: string, mode: string, until: string): Promise<{ trades: Trade[]; moves: Move[] }> {
  const [f, e] = await db.batch([
    db.prepare('SELECT o.symbol, o.side, f.qty, f.amount_cents AS cents, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? AND o.mode = ? AND f.filled_at <= ? ORDER BY f.filled_at, f.rowid').bind(account, mode, until),
    // The broker gives a dividend or a payment a day and no time; the day is in the row's details, and quantities there are whole numbers of 1e-9.
    db.prepare("SELECT kind, symbol, amount_cents AS cents, COALESCE(broker_time, detail_json ->> 'day', created_at) AS at, detail_json ->> 'change' AS change FROM external_events WHERE account_id = ? ORDER BY at, rowid").bind(account),
  ]);
  const iso = (at: string): string => new Date(at).toISOString();
  const outside = (e!.results as { kind: string; symbol: string | null; cents: number | null; at: string; change: string | null }[]).map(x => ({ ...x, at: iso(x.at), qty: x.change === null ? null : BigInt(x.change), cents: x.cents === null ? null : BigInt(x.cents) }));
  const isTrade = (x: (typeof outside)[number]): boolean => x.kind === 'trade' && x.symbol !== null && x.cents !== null && x.qty !== null && x.qty !== 0n;
  const trades = [
    ...(f!.results as { symbol: string; side: Side; qty: string; cents: number; at: string }[]).map((x): Trade => ({ symbol: x.symbol, side: x.side, qty: parseDecimal(x.qty), cents: BigInt(x.cents), at: iso(x.at), ours: true })),
    ...outside.filter(isTrade).map((x): Trade => ({ symbol: x.symbol!, side: x.qty! > 0n ? 'buy' : 'sell', qty: x.qty! < 0n ? -x.qty! : x.qty!, cents: x.cents! < 0n ? -x.cents! : x.cents!, at: x.at, ours: false })),
  ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  // A trade whose figures were not given moves nothing here, so what it did is not explained.
  const KINDS: readonly string[] = ['dividend', 'fee', 'transfer', 'split'] satisfies Move['kind'][];
  return { trades, moves: outside.filter(x => x.kind !== 'trade').map(({ kind, symbol, cents, qty, at }) => ({ kind: KINDS.includes(kind) ? kind as Move['kind'] : 'other', symbol, cents, qty, at })) };
}

interface Over { first: StoredClose; last: StoredClose; trades: Trade[]; profit: Profit }
/** From the first close inside the range to the newest one. Null while there are not two. */
async function profitOver(db: D1Database, account: string, mode: string, range: ScoreRange, now: number): Promise<Over | null> {
  const all = await closesOf(db, account, (await latestLine(db, account))?.startedOn ?? '', london(now).date), last = all.at(-1);
  const since = range === 'all' || !last ? '' : new Date(Date.parse(last.date) - Number(range) * DAY).toISOString().slice(0, 10), first = all.find(x => x.date >= since);
  if (!first || !last || first === last) return null;
  const from = accountAt(first), to = accountAt(last), { trades, moves } = await movedUntil(db, account, mode, to.at);
  return { first, last, trades: trades.filter(t => t.at > from.at && t.at <= to.at), profit: profitOf(from, to, trades, moves) };
}

/** Screen 26: from the same close to the same close as the Scorecard's range (APP-226). */
export async function profitLoss(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, range = ScoreRange.safeParse(c.req.query('range') ?? 'all');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  if (DATA_SOURCE === 'demo') return c.json(demoProfitLoss(mode, range.data));
  const now = Date.now(), account = await accountOf(db), envelope = { as_of: new Date(now).toISOString(), mode, sample: false, range: range.data };
  const over = account === null ? null : await profitOver(db, account, mode, range.data, now);
  if (!over) return c.json({ ...envelope, period: null, parts: null, cost_not_known: [], not_explained: { names: [], cash_cents: 0 }, names: [] } satisfies ProfitLoss);
  const { first, last, profit: p } = over, about = await aboutOf(db, p.names.map(n => n.symbol)), cents = (v: bigint | null): number | null => (v === null ? null : Number(v));
  return c.json({
    ...envelope, period: { from: first.date, to: last.date, from_cents: first.value, to_cents: last.value },
    parts: {
      change_cents: Number(p.changeCents), made_cents: cents(p.madeCents), open_cents: cents(p.openCents), gain_cents: Number(p.gainCents), income_cents: Number(p.incomeCents), fees_cents: Number(p.feesCents), paid_cents: Number(p.paidCents), not_explained_cents: Number(p.notExplainedCents),
    },
    cost_not_known: p.costNotKnown, not_explained: { names: p.notExplained.names, cash_cents: Number(p.notExplained.cashCents) },
    names: [...p.names].sort((a, b) => (a.gainCents === null || b.gainCents === null ? Number(a.gainCents === null) - Number(b.gainCents === null) : Number(b.gainCents - a.gainCents)))
      .map(n => ({ ...named(n.symbol, about.get(n.symbol)?.name ?? null), made_cents: cents(n.madeCents), open_cents: cents(n.openCents), gain_cents: cents(n.gainCents) })),
  } satisfies ProfitLoss);
}

/** Screen 27: the account as it was at a past close, from what was stored then (APP-227). */
export async function portfolioHistory(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, asked = c.req.query('day') ?? null;
  if (asked !== null && !z.iso.date().safeParse(asked).success) return fail(c, 400, 'bad_day', 'There is no such day.');
  if (DATA_SOURCE === 'demo') return c.json(demoPortfolioHistory(mode, asked));
  const now = Date.now(), as_of = new Date(now).toISOString(), account = await accountOf(db), closes = account === null ? [] : await closesOf(db, account, '', london(now).date);
  const [first] = closes, envelope = { as_of, mode, sample: false };
  if (!first) return c.json({ ...envelope, days: [], day: null } satisfies PortfolioHistory);
  // The days New York traded: those an evening run worked on, and those the comparison fund has a price for.
  const [{ results: runs }, fund] = await Promise.all([
    db.prepare("SELECT DISTINCT us_session_date AS date FROM runs WHERE account_id = ? AND kind = 'daily' AND us_session_date > ?").bind(account, first.date).all<{ date: string }>(), barsAsOf(db, [COMPARED], first.date, london(now).date, as_of),
  ]);
  const byDate = new Map(closes.map(x => [x.date, x])), before = new Map(closes.map((x, k) => [x.date, closes[k - 1]]));
  const dates = [...new Set([...byDate.keys(), ...runs.map(r => r.date), ...fund.map(b => b.sessionDate)])].filter(d => d >= first.date).sort().reverse();
  const days = dates.map(date => { const x = byDate.get(date), then = before.get(date); return { date, value_cents: x?.value ?? null, change_cents: x && then ? x.value - then.value : null }; });
  const shown = asked === null ? closes.at(-1)! : byDate.get(asked);
  if (!shown) return c.json({ ...envelope, days, day: null } satisfies PortfolioHistory);
  const then = before.get(shown.date), at = accountAt(shown), { trades, moves } = await movedUntil(db, account!, mode, at.at), about = await aboutOf(db, at.holdings.map(h => h.symbol));
  const during = (x: { at: string }): boolean => then !== undefined && x.at > accountAt(then).at && x.at <= at.at, size = (qty: bigint | null): string | null => (qty === null ? null : formatDecimal(qty < 0n ? -qty : qty));
  const events: NonNullable<PortfolioHistory['day']>['events'] = [
    ...trades.filter(during).map(t => ({ at: t.at, day_only: false, kind: t.side, symbol: t.symbol, qty: size(t.qty), cents: Number(t.side === 'buy' ? -t.cents : t.cents), ours: t.ours })),
    ...moves.filter(during).map(m => ({ at: m.at, day_only: m.at.endsWith('T00:00:00.000Z'), kind: m.kind === 'transfer' ? 'money' as const : m.kind, symbol: m.symbol, qty: size(m.qty), cents: m.cents === null ? null : Number(m.cents), ours: m.kind !== 'transfer' && m.kind !== 'other' })),
  ];
  return c.json({
    ...envelope, days, day: {
      date: shown.date, taken_at: at.at, value_cents: shown.value, cash_cents: shown.cash, since: then?.date ?? null, events: events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)),
      holdings: [...at.holdings].sort((a, b) => Number(b.valueCents - a.valueCents)).map(h => ({ ...named(h.symbol, about.get(h.symbol)?.name ?? null), qty: formatDecimal(h.qty), value_cents: Number(h.valueCents), weight_bps: shown.value > 0 ? Number(weightBps(h.valueCents, BigInt(shown.value))) : 0 })),
    },
  } satisfies PortfolioHistory);
}

/** Below this many cases a share of them says little, so there is only the count. */
const ENOUGH = 10;
/** Those with enough cases by `better`, then the others by what they are called. */
const ranked = <T extends { ranked: boolean }>(all: readonly T[], better: (a: T, b: T) => number, called: (x: T) => string): T[] =>
  [...all].sort((a, b) => Number(b.ranked) - Number(a.ranked) || (a.ranked ? better(a, b) : 0) || (called(a) < called(b) ? -1 : 1));

/** Screen 43: how often a call or a check was right, and what the trades earned: two things (APP-243). */
export async function performance(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, range = ScoreRange.safeParse(c.req.query('range') ?? 'all');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  if (DATA_SOURCE === 'demo') return c.json(demoPerformance(mode, range.data));
  const now = Date.now(), account = await accountOf(db), envelope = { as_of: new Date(now).toISOString(), mode, sample: false, range: range.data, enough: ENOUGH };
  const over = account === null ? null : await profitOver(db, account, mode, range.data, now);
  if (!over) return c.json({ ...envelope, period: null, right: { checks: [], names: [], sectors: [] }, earned: { names: [], sectors: [], left_out: [] } } satisfies Performance);
  const { first, last, trades, profit } = over, [score, calls] = await Promise.all([scoreOf(db, account!, first.date, null), callsByName(db, account!, first.date, null)]);
  const about = await aboutOf(db, [...new Set([...calls, ...profit.names].map(x => x.symbol))]), sector = (symbol: string): string => sectorLabel(symbol, about.get(symbol)?.sector);
  const row = (symbol: string): ReturnType<typeof named> => named(symbol, about.get(symbol)?.name ?? null);
  type Hits = { right: number; final: number; ranked: boolean }; type Earned = { gain_cents: number; sales: number; ranked: boolean };
  const hits = (right: number, final: number): Hits => ({ right, final, ranked: final >= ENOUGH }), oftener = (a: Hits, b: Hits): number => b.right * a.final - a.right * b.final || b.final - a.final;
  const got = (gain: number, sales: number): Earned => ({ gain_cents: gain, sales, ranked: sales >= ENOUGH }), more = (a: Earned, b: Earned): number => b.gain_cents - a.gain_cents;
  /** The names of each sector, added up. */
  const together = <T extends { symbol: string }>(all: readonly T[], parts: (x: T) => [number, number]): [string, number, number][] => {
    const by = new Map<string, [number, number]>();
    for (const x of all) { const [a, b] = parts(x), s = by.get(sector(x.symbol)) ?? [0, 0]; by.set(sector(x.symbol), [s[0] + a, s[1] + b]); }
    return [...by].map(([label, [a, b]]) => [label, a, b]);
  };
  const names = profit.names.flatMap(n => (n.gainCents === null ? [] : [{ symbol: n.symbol, gain: Number(n.gainCents), sales: trades.filter(t => t.symbol === n.symbol && t.side === 'sell').length }]));
  return c.json({
    ...envelope, period: { from: first.date, to: last.date },
    right: {
      checks: ranked((['fundamentals', 'sentiment', 'technicals'] as const).map(check => ({ check, ...hits(score.checks[check].right, score.checks[check].final) })), oftener, x => x.check),
      names: ranked(calls.map(x => ({ ...row(x.symbol), ...hits(x.right, x.final) })), oftener, x => x.symbol),
      sectors: ranked(together(calls, x => [x.right, x.final]).map(([label, right, final]) => ({ label, ...hits(right, final) })), oftener, x => x.label),
    },
    earned: {
      names: ranked(names.map(x => ({ ...row(x.symbol), ...got(x.gain, x.sales) })), more, x => x.symbol), left_out: profit.notExplained.names,
      sectors: ranked(together(names, x => [x.gain, x.sales]).map(([label, gain, sales]) => ({ label, ...got(gain, sales) })), more, x => x.label),
    },
  } satisfies Performance);
}
