import type { Context } from 'hono';
import { demoAlerts, demoDiscover, demoMovers } from '@pentad/shared/demo';
import { Period, type Discover, type Movers } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';
import { discoverAsOf, moversAsOf } from '../storage/discover.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { coinCloses } from './lines.ts';
import { newerThan, newestOf, type Newest } from './quotes.ts';
import { accountOf } from './rows.ts';
import trading from '../../../../config/trading.json';

type C<P extends string = string> = Context<{ Bindings: Env }, P>;
const orUnknown = (c: C, body: object | null): Response => (body ? c.json(body) : fail(c, 404, 'not_in_universe', 'Pentad does not cover this name.'));

/** Screen 05. The prices of now rank it where there are any (APP-303); what the closes lack is asked for with them. */
export async function discover(c: C): Promise<Response> {
  const period = Period.safeParse(c.req.query('period') ?? 'today');
  if (!period.success) return fail(c, 400, 'bad_period', 'There is no such period.');
  if (c.env.DATA_SOURCE === 'demo') return c.json(demoDiscover(c.env.TRADING_MODE, period.data));
  const db = c.env.DB, now = new Date().toISOString();
  let asked: Newest['asked'] = {};
  const found = await discoverAsOf(db, await accountOf(db) ?? '', period.data, now, async (symbols, version) => {
    const [newest, splits, closes] = await Promise.all([newestOf(c, symbols, { wholeList: true }), splitsAsOf(db, symbols, now), coinCloses(c, symbols, version)]);
    asked = newest.asked;
    return { closes, after: (s, day) => newerThan(s, day, newest.prices.get(s), splits) };
  });
  return found ? c.json({ ...found, ...asked, mode: c.env.TRADING_MODE, sample: false, period: period.data, slots: trading.watchlist.WATCHLIST_SLOTS } satisfies Discover) : noDataYet(c);
}
/** Screen 29. */
export async function movers(c: C): Promise<Response> {
  const period = Period.safeParse(c.req.query('period') ?? 'today');
  if (!period.success) return fail(c, 400, 'bad_period', 'There is no such period.');
  if (c.env.DATA_SOURCE === 'demo') return c.json(demoMovers(c.env.TRADING_MODE, period.data));
  const found = await moversAsOf(c.env.DB, await accountOf(c.env.DB) ?? '', period.data, new Date().toISOString());
  return found ? c.json({ ...found, mode: c.env.TRADING_MODE, sample: false, period: period.data } satisfies Movers) : noDataYet(c);
}
/** Screen 11. */
export const alerts = (c: C): Response => (c.env.DATA_SOURCE === 'demo' ? orUnknown(c, demoAlerts(c.env.TRADING_MODE, c.req.query('symbol') ?? '')) : noDataYet(c));
