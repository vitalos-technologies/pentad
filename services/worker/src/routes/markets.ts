import type { Context } from 'hono';
import { demoAlerts, demoAsset, demoBars, demoDiscover, demoWatchlist } from '@pentad/shared/demo';
import { ChartRange, Period, type Discover } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { discoverAsOf } from '../storage/discover.ts';
import trading from '../../../../config/trading.json';

type C<P extends string = string> = Context<{ Bindings: Env }, P>;
const orUnknown = (c: C, body: object | null): Response => (body ? c.json(body) : fail(c, 404, 'not_in_universe', 'Pentad does not cover this name.'));

/** Screen 05. */
export async function discover(c: C): Promise<Response> {
  const period = Period.safeParse(c.req.query('period') ?? 'today');
  if (!period.success) return fail(c, 400, 'bad_period', 'There is no such period.');
  if (c.env.DATA_SOURCE === 'demo') return c.json(demoDiscover(c.env.TRADING_MODE, period.data));
  const found = await discoverAsOf(c.env.DB, await ensureAccount(c.env), period.data, new Date().toISOString());
  return found ? c.json({ ...found, mode: c.env.TRADING_MODE, sample: false, period: period.data, slots: trading.watchlist.WATCHLIST_SLOTS } satisfies Discover) : noDataYet(c);
}
/** Screen 06. */
export const watchlist = (c: C): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoWatchlist(c.env.TRADING_MODE, c.req.query('add'))) : noDataYet(c));
/** Screen 09. */
export const asset = (c: C<'/api/assets/:symbol'>): Response => (c.env.DATA_SOURCE === 'demo' ? orUnknown(c, demoAsset(c.env.TRADING_MODE, c.req.param('symbol'))) : noDataYet(c));
/** Screen 10. */
export function bars(c: C<'/api/assets/:symbol/bars'>): Response {
  const range = ChartRange.safeParse(c.req.query('range') ?? '3M');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  return c.env.DATA_SOURCE === 'demo' ? orUnknown(c, demoBars(c.env.TRADING_MODE, c.req.param('symbol'), range.data)) : noDataYet(c);
}
/** Screen 11. */
export const alerts = (c: C): Response => (c.env.DATA_SOURCE === 'demo' ? orUnknown(c, demoAlerts(c.env.TRADING_MODE, c.req.query('symbol') ?? '')) : noDataYet(c));
