// The one door to the broker (SEC-005). An order goes out only as a `ClearedOrder`, and only this file makes one: from
// checks that passed on exactly its terms, or as the protective sale of something held. Sending the same journal order again is safe: its
// client order id is fixed, and the broker makes one order of it (BRK-010).
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { BrokerError, isOpen, type BrokerOrder, type OrderRequest } from './broker.ts';
import type { Checked } from './check.ts';
import { isSwitchOn, type Desk } from './state.ts';
import { ENDED, loadOrders, newId, writeOrderEvent, type JournalOrder, type JournalOrderStatus } from './ledger.ts';

declare const cleared: unique symbol;
export type ClearedOrder = { readonly orderId: string; readonly accountId: string; readonly protective: boolean; readonly request: OrderRequest } & { readonly [cleared]: true };
const made = new WeakSet<ClearedOrder>();

export function clearOrder(o: JournalOrder, { ok, inputs: { prechecks: p } }: Checked): ClearedOrder {
  const same = o.symbol !== '' && o.side === p.side && o.qty === p.qty && o.limitPrice === p.limitPrice && o.maxCostCents === p.maxCostCents && o.assetClass === p.assetClass;
  if (!ok || !same) throw new Error('an order was not cleared on these terms');
  const base = { clientOrderId: o.clientOrderId, symbol: o.symbol, assetClass: o.assetClass, qty: o.qty };
  let request: OrderRequest;
  if (o.purpose === 'entry' && o.side === 'buy' && o.limitPrice !== null && o.maxCostCents !== null) request = { ...base, purpose: 'entry', limitPrice: o.limitPrice, maxCostCents: o.maxCostCents };
  else if (o.purpose === 'exit' && o.side === 'sell') request = { ...base, purpose: 'exit' };
  else throw new Error('this journal order is neither an entry nor an exit');
  return seal(o, request);
}

/**
 * Clears a protective sale: a stop, or the market sale that stands in for one. It needs no approval of its own, because
 * the stop-loss is part of the buy the Owner approved (ADR-012), and it goes out while the switch is on (RSK-021).
 */
export function clearStop(o: JournalOrder): ClearedOrder {
  if (o.purpose !== 'stop' || o.side !== 'sell' || o.parentOrderId === null || o.qty <= 0n || o.stopPrice === null) throw new Error('this is not a protective sale');
  const base = { clientOrderId: o.clientOrderId, symbol: o.symbol, qty: o.qty };
  let request: OrderRequest;
  if (o.type === 'market') request = { ...base, purpose: 'exit', assetClass: o.assetClass };
  else if (o.assetClass === 'us_equity' && o.limitPrice === null) request = { ...base, purpose: 'stop', assetClass: o.assetClass, stopPrice: o.stopPrice };
  else if (o.assetClass === 'crypto' && o.limitPrice !== null) request = { ...base, purpose: 'stop', assetClass: o.assetClass, stopPrice: o.stopPrice, limitPrice: o.limitPrice };
  else throw new Error('this stop has the wrong form');
  return seal(o, request);
}

function seal(o: JournalOrder, request: OrderRequest): ClearedOrder {
  const order = Object.freeze({ orderId: o.id, accountId: o.accountId, protective: o.purpose === 'stop', request: Object.freeze(request) }) as ClearedOrder;
  made.add(order);
  return order;
}

/** How long an order with no word from the broker is left alone before "no such order" is believed. */
export const SETTLE_MS = 60_000;

/** Sends a cleared order and says what is known of it afterwards. */
export async function sendOrder(desk: Desk, order: ClearedOrder): Promise<JournalOrderStatus> {
  if (!made.has(order)) throw new Error('this order was not cleared');
  // Once more, as late as can be. A state that cannot be read counts as on. A protective sale goes out all the same.
  if (!order.protective && await isSwitchOn(desk.db, order.accountId).catch(() => true)) return note(desk, order.orderId, 'not_sent', 'trading was stopped before it was sent');
  let placed: BrokerOrder;
  try {
    placed = await desk.broker.placeOrder(order.request);
  } catch (error) {
    if (error instanceof BrokerError && error.kind === 'refused') {
      return end(desk, (await loadOrders(desk.db, 'o.id = ?', order.orderId))[0]!, { status: 'rejected', filledQty: null, text: error.message });
    }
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

export const note = (desk: Desk, orderId: string, status: JournalOrderStatus, text: string): Promise<JournalOrderStatus> => append(desk, orderId, { status, filledQty: null, text });

/**
 * Writes what the broker says of an order. Its fills go into the journal first, and `watch` does that: until then an
 * order that has filled is written as accepted, so the journal never holds a fill it cannot show.
 */
export async function record(desk: Desk, orderId: string, o: BrokerOrder): Promise<JournalOrderStatus> {
  const have = await filledInJournal(desk.db, orderId);
  const complete = o.filledQty === have;
  if (complete && !isOpen(o.status)) return end(desk, (await loadOrders(desk.db, 'o.id = ?', orderId))[0]!, { status: o.status, filledQty: have, order: o, text: o.reason });
  return append(desk, orderId, { status: complete ? o.status : have > 0n ? 'partially_filled' : 'accepted', filledQty: have, order: o, text: o.reason });
}

/** Ends an order, and its proposal with it. */
export const end = (desk: Desk, order: JournalOrder, news: News): Promise<JournalOrderStatus> => append(desk, order.id, news);

export async function filledInJournal(db: D1Database, orderId: string): Promise<bigint> {
  const { results } = await db.prepare('SELECT qty FROM fills WHERE order_id = ?').bind(orderId).all<{ qty: string }>();
  return results.reduce((sum, f) => sum + parseDecimal(f.qty), 0n);
}

/** `filledQty` is null when only our side has something to say. */
interface News { status: JournalOrderStatus; filledQty: bigint | null; order?: BrokerOrder; text: string | null }
/** What only the broker can say. Once it has, our own notes about its silence add nothing. */
const FROM_BROKER: readonly JournalOrderStatus[] = ['accepted', 'partially_filled', 'other'];

/** How a proposal closed, in the journal. */
const how = (status: JournalOrderStatus, filled: bigint, qty: bigint): string =>
  status === 'rejected' ? 'rejected by the broker' : filled === 0n ? 'not filled' : filled < qty ? 'partly filled' : 'filled';

/** Adds an event when it says something new. News older than what the journal holds is left out. */
async function append(desk: Desk, orderId: string, { status, filledQty, order: o, text }: News): Promise<JournalOrderStatus> {
  for (;;) {
    const known = (await loadOrders(desk.db, 'o.id = ?', orderId))[0]!;
    const same = known.status === status && known.filledQty === (filledQty ?? known.filledQty);
    const older = ENDED.includes(known.status) || (filledQty === null ? FROM_BROKER.includes(known.status) : filledQty < known.filledQty);
    if (same || older) return known.status;
    const now = desk.now();
    const written = await writeOrderEvent(desk.db, known.seen, {
      id: newId(now), order_id: orderId, status, broker_order_id: o?.brokerOrderId ?? null, filled_qty: filledQty === null ? null : formatDecimal(filledQty),
      avg_fill_price: !filledQty || o?.avgFillPrice == null ? null : formatDecimal(o.avgFillPrice), note: text, broker_time: o?.submittedAt ?? null, created_at: now,
    }, ENDED.includes(status) && known.proposalId !== null ? { proposalId: known.proposalId, note: how(status, filledQty ?? known.filledQty, known.qty) } : null);
    if (written) return status;
  }
}
