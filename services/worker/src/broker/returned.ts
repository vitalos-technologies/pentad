// An order that ended in the journal without the broker's own word, and is there after all (docs/45-broker-spec.md, BRK-034). It could buy
// or sell while Pentad thinks that nothing is open, so it is never out of sight while it may still fill.
import { formatDecimal } from '@pentad/core/decimal';
import { logError } from '../log.ts';
import { isOpen, type BrokerOrder } from './broker.ts';
import { BACK, CLOSED_THERE, MAY_FILL, NEVER_CAME, TAKEN_OFF, insertIf, loadOrders, newId, writeOrderEvent, type JournalOrder } from './ledger.ts';
import { notify } from './notify.ts';
import type { Desk } from './state.ts';
import { takeFills, unlisted } from './watch.ts';

/** Asks for each by its own id, in every round, trading stopped or not. False when one could not be read. */
export async function followTakenOff(desk: Desk, accountId: string): Promise<boolean> {
  let allRead = true;
  for (const order of await loadOrders(desk.db, `o.account_id = ? AND ${MAY_FILL.replace('?NOW', '?')}`, accountId, desk.now())) {
    try {
      const found = await desk.broker.getOrder(order.clientOrderId);
      if (found) await cameBack(desk, order, found);
    } catch (error) {
      allRead = false;
      logError('taken off', error, { order: order.id });
    }
  }
  return allRead;
}

/** Its last word came from the Owner or from us, and Alpaca has not closed it. */
const NO_WORD = `EXISTS (SELECT 1 FROM order_events t WHERE t.order_id = o.id AND (t.note = '${TAKEN_OFF}' OR t.note LIKE '%${NEVER_CAME}')) AND NOT EXISTS (SELECT 1 FROM order_events t WHERE t.order_id = o.id AND t.note = '${CLOSED_THERE}')`;
/** The same for those that a comparison finds on the broker's list, however long ago they ended. */
export async function cancelReturned(desk: Desk, accountId: string, open: ReadonlyMap<string, BrokerOrder>): Promise<void> {
  if (!open.size) return;
  for (const order of await loadOrders(desk.db, `o.account_id = ? AND o.id IN (SELECT value FROM json_each(?)) AND ${NO_WORD}`, accountId, JSON.stringify([...open.keys()]))) await cameBack(desk, order, open.get(order.id)!);
}

/**
 * Told once, and cancelled in each round until the broker has it closed. Then what it filled is written down as its own, so that the
 * holding is known and gets its stop like any other. A protective stop is not cancelled: it may be the one that protects the holding.
 */
async function cameBack(desk: Desk, order: JournalOrder, first: BrokerOrder): Promise<void> {
  const { db, broker } = desk, stop = order.purpose === 'stop', { symbol } = order, id = `${order.id}:back`;
  const tell = (title: string, body: string, key: string): Promise<void> => notify(db, order.accountId, { kind: 'safety', category: 'trades', title, body, symbol, link: '/agents', key: `${key}:${order.id}` }, desk.now());
  let found = first;
  if (isOpen(found.status)) {
    // One more event brings the next comparison forward: while it is open, the two do not agree.
    await insertIf(db, 'order_events', { id, order_id: order.id, status: order.status, broker_order_id: found.brokerOrderId, note: BACK, created_at: desk.now() }, 'NOT EXISTS (SELECT 1 FROM order_events WHERE id = ?)', id).run();
    if (stop) return tell(`${symbol}'s old stop-loss is back`, "Alpaca has it open after all, so it protects you. Cancel it in Alpaca's own app, and Pentad places its own.", 'back');
    await tell(`An order for ${symbol} came back`, "Alpaca has it open after all. Pentad cancels it there. If it stays open, cancel it in Alpaca's own app.", 'back');
    // Whatever this call answers, only the order itself says whether it is cancelled (BRK-022).
    await broker.cancelOrder(found.brokerOrderId).catch(() => undefined);
    found = await broker.getOrder(order.clientOrderId) ?? found;
    if (isOpen(found.status)) return; // the next round tries again
  }
  if (!(await takeFills(desk, order, found))) return unlisted(desk, order);
  const [now] = await loadOrders(db, 'o.id = ?', order.id);
  if (found.filledQty > order.filledQty) await tell(`An order for ${symbol} had filled`, stop ? 'Its old stop-loss sold at Alpaca after all. The sale is in your records.' : 'Alpaca had it after all, and it filled. It is in your records, and what you hold gets its stop-loss.', 'back-filled');
  await writeOrderEvent(db, now!.seen, {
    id: newId(desk.now()), order_id: order.id, status: found.status === 'filled' ? 'filled' : order.status, broker_order_id: found.brokerOrderId, filled_qty: formatDecimal(found.filledQty),
    avg_fill_price: found.avgFillPrice === null ? null : formatDecimal(found.avgFillPrice), note: CLOSED_THERE, created_at: desk.now(),
  });
}
