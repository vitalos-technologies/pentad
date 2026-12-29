// The one door to the broker (SEC-005). An order goes out only as a `ClearedOrder`, and only `clearOrder` makes one, from an
// order in the journal and checks that passed on exactly its terms. Sending the same journal order again is safe: its
// client order id is fixed, and the broker makes one order of it (BRK-010).
import { formatDecimal } from '@pentad/core/decimal';
import { BrokerError, type BrokerOrder, type OrderRequest } from './broker.ts';
import type { Checked } from './check.ts';
import { isSwitchOn, type Desk } from './state.ts';
import { ENDED, loadOrders, newId, writeOrderEvent, type JournalOrder, type JournalOrderStatus } from './ledger.ts';

declare const cleared: unique symbol;
export type ClearedOrder = { readonly orderId: string; readonly accountId: string; readonly request: OrderRequest } & { readonly [cleared]: true };
const made = new WeakSet<ClearedOrder>();

export function clearOrder(o: JournalOrder, { ok, inputs: { prechecks: p } }: Checked): ClearedOrder {
  const same = o.symbol !== '' && o.side === p.side && o.qty === p.qty && o.limitPrice === p.limitPrice && o.maxCostCents === p.maxCostCents && o.assetClass === p.assetClass;
  if (!ok || !same) throw new Error('an order was not cleared on these terms');
  const base = { clientOrderId: o.clientOrderId, symbol: o.symbol, assetClass: o.assetClass, qty: o.qty };
  let request: OrderRequest;
  if (o.purpose === 'entry' && o.side === 'buy' && o.limitPrice !== null) request = { ...base, purpose: 'entry', limitPrice: o.limitPrice };
  else if (o.purpose === 'exit' && o.side === 'sell') request = { ...base, purpose: 'exit' };
  else throw new Error('this journal order is neither an entry nor an exit');
  const order = Object.freeze({ orderId: o.id, accountId: o.accountId, request: Object.freeze(request) }) as ClearedOrder;
  made.add(order);
  return order;
}

/** Sends a cleared order and says what is known of it afterwards. */
export async function sendOrder(desk: Desk, order: ClearedOrder): Promise<JournalOrderStatus> {
  if (!made.has(order)) throw new Error('this order was not cleared');
  // Once more, as late as can be. A state that cannot be read counts as on.
  if (await isSwitchOn(desk.db, order.accountId).catch(() => true)) return note(desk, order.orderId, 'not_sent', 'trading was stopped before it was sent');
  let placed: BrokerOrder;
  try {
    placed = await desk.broker.placeOrder(order.request);
  } catch (error) {
    if (error instanceof BrokerError && error.kind === 'refused') return note(desk, order.orderId, 'rejected', error.message);
    return lookUp(desk, order.orderId, order.request.clientOrderId, false);
  }
  return record(desk, order.orderId, placed);
}

/**
 * Asks the broker what became of an order (BRK-012). "No such order" is believed only once it is `settled`: straight after
 * a time-out the order may still be on its way.
 */
export async function lookUp(desk: Desk, orderId: string, clientOrderId: string, settled: boolean): Promise<JournalOrderStatus> {
  let found: BrokerOrder | null;
  try {
    found = await desk.broker.getOrder(clientOrderId);
  } catch {
    return note(desk, orderId, 'unknown', 'the broker did not answer');
  }
  if (found) return record(desk, orderId, found);
  return settled ? note(desk, orderId, 'not_sent', 'the broker has no such order') : note(desk, orderId, 'unknown', 'no answer to the order; not seen at the broker yet');
}

const note = (desk: Desk, orderId: string, status: JournalOrderStatus, text: string): Promise<JournalOrderStatus> => append(desk, orderId, status, null, text);
export const record = (desk: Desk, orderId: string, o: BrokerOrder): Promise<JournalOrderStatus> => append(desk, orderId, o.status, o, o.reason);

/** What only the broker can say. Once it has, our own notes about its silence add nothing. */
const FROM_BROKER: readonly JournalOrderStatus[] = ['accepted', 'partially_filled', 'other'];

/** How a proposal closed, in the journal. */
const how = (status: JournalOrderStatus, filled: bigint, qty: bigint): string =>
  status === 'rejected' ? 'rejected by the broker' : filled === 0n ? 'not filled' : filled < qty ? 'partly filled' : 'filled';

/** Adds an event when it says something new. News older than what the journal holds is left out. */
async function append(desk: Desk, orderId: string, status: JournalOrderStatus, o: BrokerOrder | null, text: string | null): Promise<JournalOrderStatus> {
  for (;;) {
    const known = (await loadOrders(desk.db, 'o.id = ?', orderId))[0]!;
    const same = known.status === status && known.filledQty === (o?.filledQty ?? known.filledQty);
    const older = ENDED.includes(known.status) || (o === null ? FROM_BROKER.includes(known.status) : o.filledQty < known.filledQty);
    if (same || older) return known.status;
    const now = desk.now();
    const written = await writeOrderEvent(desk.db, known.seen, {
      id: newId(now), order_id: orderId, status, broker_order_id: o?.brokerOrderId ?? null, filled_qty: o ? formatDecimal(o.filledQty) : null,
      avg_fill_price: o?.avgFillPrice == null ? null : formatDecimal(o.avgFillPrice), note: text, broker_time: o?.submittedAt ?? null, created_at: now,
    }, ENDED.includes(status) && known.proposalId !== null ? { proposalId: known.proposalId, note: how(status, o?.filledQty ?? known.filledQty, known.qty) } : null);
    if (written) return status;
  }
}
