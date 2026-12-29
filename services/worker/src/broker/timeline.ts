// The Order status timeline, from what the journal says happened (BRK-023). The route that shows it hands in the broker's
// clock, or null for a coin or when the broker did not answer.
import type { OrderStatus } from '@pentad/shared/schemas';
import type { BrokerClock } from './broker.ts';
import { ENDED, loadOrders } from './ledger.ts';

type Step = OrderStatus['timeline'][number];
const done = (step: Step['step'], at: string | null): Step => ({ step, state: 'done', at, opens_at: null });
const ahead = (step: Step['step'], state: 'waiting' | 'todo', opens_at: string | null = null): Step => ({ step, state, at: null, opens_at });

export async function timeline(db: D1Database, orderId: string, clock: BrokerClock | null): Promise<Step[]> {
  const [order] = await loadOrders(db, 'o.id = ?', orderId);
  if (!order) return [];
  const first = (sql: string): Promise<string | null> => db.prepare(sql).bind(order.proposalId).first<string>('at');
  const checked = await first('SELECT created_at AS at FROM risk_reviews WHERE proposal_id = ? AND passed = 5 ORDER BY rowid LIMIT 1');
  const approved = await first("SELECT created_at AS at FROM proposal_events WHERE proposal_id = ? AND status = 'approved' ORDER BY rowid DESC LIMIT 1");
  const steps = [...(checked ? [done('checks_passed', checked)] : []), ...(approved ? [done('approved', approved)] : [])];
  if (order.status !== 'filled' && order.filledQty > 0n) {
    steps.push(done('partly_filled', await db.prepare('SELECT MAX(filled_at) AS at FROM fills WHERE order_id = ?').bind(orderId).first<string>('at')));
  }

  if (ENDED.includes(order.status)) return [...steps, done(order.status as 'filled' | 'cancelled' | 'expired' | 'rejected', order.statusAt)];
  if (order.status === 'created' || order.status === 'unknown' || order.status === 'not_sent') return [...steps, ahead('checking', 'waiting')];
  const closed = order.assetClass === 'us_equity' && clock?.isOpen === false;
  return [...steps, ...(closed ? [ahead('waiting_open', 'waiting', clock.nextOpen)] : []), ahead('awaiting_fill', closed ? 'todo' : 'waiting')];
}
