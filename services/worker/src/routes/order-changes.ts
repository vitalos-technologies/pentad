// Cancelling an order (docs/47-api.md section 3, BRK-022).
import { Hono } from 'hono';
import { formatDecimal } from '@pentad/core/decimal';
import type { CancelResult } from '@pentad/shared/schemas/changes';
import type { Desk } from '../broker/state.ts';
import type { JournalOrder } from '../broker/ledger.ts';
import { cancel } from '../broker/watch.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';

/** What the Owner is told. "Cancelled" only after the broker has said so. */
function told(o: JournalOrder): Pick<CancelResult, 'outcome' | 'message'> {
  switch (o.status) {
    case 'cancelled': return { outcome: 'cancelled', message: o.filledQty > 0n ? `Cancelled. ${formatDecimal(o.filledQty)} of ${formatDecimal(o.qty)} had already filled.` : 'Cancelled.' };
    case 'filled': return { outcome: 'too_late', message: 'Too late: already filled.' };
    case 'expired': return { outcome: 'too_late', message: 'This order had already expired.' };
    case 'rejected': return { outcome: 'too_late', message: 'The broker had already turned this order down.' };
    default: return { outcome: 'checking', message: 'The broker has not confirmed the cancel yet. Pentad keeps asking until it does.' };
  }
}

export function orderChanges(deskFor: (env: Env) => Desk | null): Hono<App> {
  const routes = new Hono<App>();
  routes.post('/:id/cancel', async (c, next) => {
    const desk = deskFor(c.env);
    if (!desk) { await next(); return; } // no broker yet: the next route answers
    const result = await cancel(desk, c.req.param('id'));
    if ('refused' in result) {
      return result.refused === 'not_found' ? fail(c, 404, 'not_found', 'There is no such order.') : fail(c, 409, 'not_cancellable', 'This order protects a position and stays in place.');
    }
    return c.json({ as_of: desk.now(), mode: desk.tradingMode, sample: c.env.DATA_SOURCE === 'demo', order_id: result.order.id, filled_qty: formatDecimal(result.order.filledQty), ...told(result.order) } satisfies CancelResult);
  });
  return routes;
}
