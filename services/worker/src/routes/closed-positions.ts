// Screen 31: each time a name was held, from the first buy to nothing, newest first, a page at a time (APP-231). It reads the journal and changes nothing.
import type { Context } from 'hono';
import { parseDecimal } from '@pentad/core/decimal';
import { periodsOf, type Period } from '@pentad/core/periods';
import { demoClosedPositions } from '@pentad/shared/demo';
import type { ClosedPositions } from '@pentad/shared/schemas';
import { MIN_ORDER_CENTS } from '../broker/state.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { aboutOf } from '../storage/members.ts';
import { movedUntil } from './money.ts';
import { accountOf, named } from './rows.ts';

const PAGE = 40;
interface Over { id: string; symbol: string; period: Period & { to: string } }

/** The times that are over, newest first, and the names of which nothing is held although no record says how the last of them went. */
async function closedOf(db: D1Database, account: string, mode: string, now: string): Promise<{ over: Over[]; notTold: string[] }> {
  const [{ trades, moves }, stored] = await Promise.all([
    movedUntil(db, account, mode, now), db.prepare('SELECT taken_at AS at, positions_json AS positions FROM equity_snapshots WHERE account_id = ? ORDER BY taken_at DESC LIMIT 1').bind(account).first<{ at: string; positions: string }>(),
  ]);
  const held = stored && (JSON.parse(stored.positions) as { symbol: string; qty: string }[]), over: Over[] = [], notTold: string[] = [];
  for (const symbol of [...new Set(trades.map(t => t.symbol))].sort()) {
    const own = trades.filter(t => t.symbol === symbol);
    // What was stored before the last trade says nothing of what is held after it.
    const now = stored && held && Date.parse(stored.at) > Date.parse(own.at(-1)!.at) ? parseDecimal(held.find(h => h.symbol === symbol)?.qty ?? '0') : null;
    const periods = periodsOf(symbol, own, moves, MIN_ORDER_CENTS.crypto, now);
    if (now === 0n && periods.at(-1)?.to === null) notTold.push(symbol);
    periods.forEach((period, k) => { if (period.to !== null) over.push({ id: `${symbol}:${k + 1}`, symbol, period: { ...period, to: period.to } }); });
  }
  return { over: over.sort((a, b) => (a.period.to === b.period.to ? (a.id < b.id ? 1 : -1) : a.period.to < b.period.to ? 1 : -1)), notTold };
}

export async function closedPositions(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, before = c.req.query('before');
  if (DATA_SOURCE === 'demo') return c.json(demoClosedPositions(mode));
  const as_of = new Date().toISOString(), account = await accountOf(db), { over, notTold } = account === null ? { over: [], notTold: [] } : await closedOf(db, account, mode, as_of);
  const last = before === undefined ? -1 : over.findIndex(o => o.id === before);
  if (before !== undefined && last < 0) return fail(c, 400, 'bad_request', 'There is no such page.');
  const page = over.slice(last + 1, last + 1 + PAGE), about = await aboutOf(db, [...new Set(page.map(o => o.symbol))]);
  return c.json({
    as_of, mode, sample: false, not_told: notTold, next: over.length > last + 1 + PAGE ? page.at(-1)!.id : null,
    items: page.map(({ id, symbol, period: p }) => ({
      id, at: p.to, from: p.from, name: named(symbol, about.get(symbol)?.name ?? null), fills: p.trades.length, bought_cents: Number(p.boughtCents), sold_cents: Number(p.soldCents), gain_cents: p.gainCents === null ? null : Number(p.gainCents),
      // Of what the sales took of the cost. Nothing is a part of nothing.
      gain_bps: p.gainCents === null || p.soldCents === p.gainCents ? null : Number((p.gainCents * 10_000n) / (p.soldCents - p.gainCents)),
    })),
  } satisfies ClosedPositions);
}
