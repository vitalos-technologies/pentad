import { byCode } from '../agents/setups.ts';
import type { Context } from 'hono';
import { formatDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import type { Action } from '@pentad/core/grading';
import { weightBps } from '@pentad/core/holding';
import { londonDate } from '@pentad/core/days';
import { demoPosition } from '@pentad/shared/demo';
import { ChartRange, type Position } from '@pentad/shared/schemas';
import { LOST, loadOrders } from '../broker/ledger.ts';
import type { Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';
import { coinCredit } from '../storage/company.ts';
import { nameRow, type NameRow } from '../storage/names.ts';
import { finalDays, within } from './assets.ts';
import { costsOf, holdingsOf } from './holdings.ts';
import { lastDayOf, shownAs } from './last-day.ts';
import { HAS_REPORTS } from './research.ts';
import { accountOf, named } from './rows.ts';

/** Screen 04: one holding, with its closes since it was bought for the range asked for. */
export const position = (deskFor: (env: Env) => Desk | null) => async (c: Context<App, '/api/positions/:symbol'>): Promise<Response> => {
  const range = ChartRange.safeParse(c.req.query('range') ?? 'All');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, symbol = c.req.param('symbol'), notHeld = (): Response => fail(c, 404, 'not_held', 'You do not hold this name.');
  if (DATA_SOURCE === 'demo') { const found = demoPosition(mode, symbol, range.data); return found ? c.json(found) : notHeld(); }
  const desk = deskFor(c.env), now = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const all = account === null ? null : await holdingsOf(db, desk, account);
  if (!all) return noDataYet(c);
  const h = all.held.find(p => p.symbol === symbol);
  if (!h) return notHeld();
  const [costs, stops, days, [name, call], credit] = await Promise.all([
    costsOf(db, account!, mode, [h]), loadOrders(db, "o.account_id = ? AND o.mode = ? AND o.symbol = ? AND o.purpose = 'stop'", account!, mode, symbol), finalDays(db, symbol, now),
    db.batch([nameRow(db, symbol), db.prepare(`SELECT action AS call, CASE WHEN ${byCode('(SELECT r.prompt_version FROM runs r WHERE r.id = calls.run_id)')} THEN reason ELSE 'No reason is kept from then.' END AS view,
      (SELECT r.id FROM runs r WHERE r.id = calls.run_id AND ${HAS_REPORTS} AND EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = r.id AND v.symbol = calls.symbol)) AS run_id FROM calls WHERE account_id = ? AND symbol = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(account, symbol)]),
    coinCredit(c.env, [symbol], now),
  ]);
  const cost = costs.get(symbol), change = changeBps(h.valueCents, cost?.cents), weight = h.valueCents === null || !all.valueCents ? null : weightBps(h.valueCents, all.valueCents);
  // As the journal last heard of it, and not when the broker has just shown otherwise.
  const stop = all.withoutStop?.includes(symbol) ? undefined : stops.filter(s => (s.status === 'accepted' || s.status === 'partially_filled') && s.note !== LOST).at(-1);
  const since = cost ? days.filter(b => b.sessionDate >= londonDate(cost.since)) : [];
  const known = name!.results[0] as NameRow | undefined;
  // A day alone is a point: "1D" is the last close and the one before it.
  const shown = range.data === '1D' ? since.slice(-2) : since.slice(within(since, range.data));
  return c.json({
    as_of: now, mode, sample: false, credit, ...named(symbol, known?.name ?? null), valued_at: all.at, name: known?.name ?? symbol, unit: symbol.includes('/') ? 'units' : 'shares', qty: formatDecimal(h.qty),
    value_cents: h.valueCents === null ? null : Number(h.valueCents), last_day: await lastDayOf(db, account!, mode, all, shownAs(all), now, symbol), return_cents: h.valueCents === null || !cost ? null : Number(h.valueCents - cost.cents), return_bps: change === null ? null : Number(change),
    avg_cost: cost ? formatDecimal(cost.average) : null, last_price: h.price === null ? null : formatDecimal(h.price), weight_bps: weight === null ? null : Number(weight), stop_loss: stop ? formatDecimal(stop.stopPrice!) : null,
    manager: (call!.results[0] as { call: Action; view: string; run_id: string | null } | undefined) ?? null,
    bought_by_you: false, // nothing can be bought by hand yet (broker/own.ts)
    series: { range: range.data, days: shown.map(b => b.sessionDate), prices: shown.map(b => b.close) },
  } satisfies Position);
};
