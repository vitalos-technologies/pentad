import type { Context } from 'hono';
import { changeBps } from '@pentad/core/discover';
import { mixPercents } from '@pentad/core/format';
import { demoPortfolio } from '@pentad/shared/demo';
import type { Portfolio } from '@pentad/shared/schemas';
import type { Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { nameOf } from '../storage/members.ts';
import { costsOf, holdingsOf, type Holding } from './holdings.ts';
import { latestLine } from '../pipeline/line.ts';
import { accountOf, named } from './rows.ts';
import { lastDayOf, shownAs } from './last-day.ts';
import { returnsOf } from './scorecard.ts';

/** Slices of the mix with a name of their own; the rest are one, "Other". */
const SLICES = 6;
function mixOf(held: readonly Holding[]): Portfolio['mix'] {
  const values = held.map(h => h.valueCents);
  if (!values.every(v => v !== null)) return [];
  const other = values.slice(SLICES), parts = [...values.slice(0, SLICES), ...(other.length ? [other.reduce((a, b) => a + b, 0n)] : [])];
  return mixPercents(parts).map((pct, k) => ({ symbol: k < SLICES ? held[k]!.symbol : null, pct }));
}

/** Screen 03. */
export const portfolio = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoPortfolio(mode));
  const desk = deskFor(c.env), now = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const [all, line] = account === null ? [null, null] : await Promise.all([holdingsOf(db, desk, account), latestLine(db, account)]);
  // The largest first; one without a price has no place in that order and comes last.
  const held = [...(all?.held ?? [])].sort((a, b) => Number((b.valueCents ?? -1n) - (a.valueCents ?? -1n)));
  const [costs, names] = !held.length ? [new Map<string, never>(), []] : await Promise.all([
    costsOf(db, account!, mode, held),
    db.prepare(`SELECT h.value AS symbol, ${nameOf('h.value')} AS name FROM json_each(?) h`).bind(JSON.stringify(held.map(h => h.symbol))).all<{ symbol: string; name: string | null }>().then(r => r.results),
  ]);
  const value = all?.valueCents ?? null;
  return c.json({
    as_of: now, mode, sample: false, valued_at: all?.at ?? null, value_cents: value === null ? null : Number(value),
    since_start_bps: returnsOf(line?.points ?? []).sinceStartBps, // as on Today (SCR-002)
    last_day: all ? await lastDayOf(db, account!, mode, all.at, shownAs(all), now) : null,
    invested_cents: value === null ? null : Number(value - all!.cashCents), cash_cents: all ? Number(all.cashCents) : null, mix: mixOf(held),
    holdings: held.map(h => {
      const change = changeBps(h.valueCents, costs.get(h.symbol)?.cents);
      return { ...named(h.symbol, names.find(n => n.symbol === h.symbol)?.name ?? null), value_cents: h.valueCents === null ? null : Number(h.valueCents), return_bps: change === null ? null : Number(change) };
    }),
  } satisfies Portfolio);
};
