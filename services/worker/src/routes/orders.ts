import type { Context } from 'hono';
import { demoOrder, demoOrders } from '@pentad/shared/demo';
import type { Order } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';

/** Screen 19. */
export const orders = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoOrders(c.env.TRADING_MODE)) : noDataYet(c));

/** Screen 18. */
export function order(c: Context<{ Bindings: Env }, '/api/orders/:id'>): Response {
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  const found = demoOrder(c.env.TRADING_MODE, c.req.param('id'));
  return found ? c.json(found) : fail(c, 404, 'not_found', 'There is no such order.');
}

const dollars = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));
/** One line per order. No value here can hold a comma, a quote or a formula: they are ids, tickers, numbers and fixed words. */
export const ordersCsv = (list: readonly Order[]): string =>
  ['date_utc,order_id,symbol,side,type,quantity,unit,status,amount_usd', ...list.map(o => [o.created_at, o.id, o.symbol, o.side, o.order_type, o.qty, o.unit, o.status, dollars(o.amount_cents)].join(','))].join('\r\n') + '\r\n';

/** Screen 19's "Export activity". */
export function exportOrders(c: Context<{ Bindings: Env }>): Response {
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  return c.body(ordersCsv(demoOrders(c.env.TRADING_MODE).orders), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="pentad-activity-sample.csv"' });
}
