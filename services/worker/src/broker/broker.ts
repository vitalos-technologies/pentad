// What Pentad asks of a broker, and nothing more (BRK-001). Alpaca is one implementation and the fake is another.
// Prices and quantities are BigInt units of 1e-9, money is BigInt cents (@pentad/core/decimal), times are UTC text.
import type { AssetClass } from '@pentad/core/indicators';
import { orderTerms, type Side } from '@pentad/core/sizing';

/**
 * The only three orders there are (docs/45-broker-spec.md section 2). A short sale, a market buy, an option or an order
 * outside market hours cannot be written down here (BRK-014).
 */
export type OrderRequest = {
  /** Fixed by the proposal and the kind of attempt, so the same order sent again is the same order (BRK-010). */
  clientOrderId: string;
  symbol: string;
  assetClass: AssetClass;
  qty: bigint;
} & (
  | { purpose: 'entry'; limitPrice: bigint }
  | { purpose: 'exit' }
  /** `limitPrice` is the stop-limit's limit for a coin, and null for shares, whose stop sells at market. */
  | { purpose: 'stop'; stopPrice: bigint; limitPrice: bigint | null }
);

export type OrderType = 'limit' | 'market' | 'stop' | 'stop_limit';
export interface OrderForm { side: Side; type: OrderType; timeInForce: 'day' | 'gtc'; limitPrice: bigint | null; stopPrice: bigint | null }

/** How a request is written on the broker's order form. */
export function orderForm(o: OrderRequest): OrderForm {
  const side: Side = o.purpose === 'entry' ? 'buy' : 'sell';
  const { timeInForce } = orderTerms(side, o.assetClass);
  switch (o.purpose) {
    case 'entry': return { side, type: 'limit', timeInForce, limitPrice: o.limitPrice, stopPrice: null };
    case 'exit': return { side, type: 'market', timeInForce, limitPrice: null, stopPrice: null };
    case 'stop': return { side, type: o.limitPrice === null ? 'stop' : 'stop_limit', timeInForce, limitPrice: o.limitPrice, stopPrice: o.stopPrice };
  }
}

export type OrderStatus = 'accepted' | 'partially_filled' | 'filled' | 'cancelled' | 'expired' | 'rejected';
export const isOpen = (status: OrderStatus): boolean => status === 'accepted' || status === 'partially_filled';

export interface BrokerOrder extends OrderForm {
  brokerOrderId: string;
  /** Not one of Pentad's when the order was made in the broker's own app. */
  clientOrderId: string;
  symbol: string;
  qty: bigint;
  /** An order that is being cancelled is still open: it can fill until the broker says it is cancelled. */
  status: OrderStatus;
  filledQty: bigint;
  avgFillPrice: bigint | null;
  submittedAt: string;
  /** Why the broker turned it down, in its own words. Data, never shown as ours. */
  reason: string | null;
}

export interface BrokerAccount { mode: 'paper' | 'live'; canTrade: boolean; cashCents: bigint; equityCents: bigint }
export interface BrokerPosition { symbol: string; assetClass: AssetClass; qty: bigint; price: bigint; valueCents: bigint }
export interface BrokerClock { at: string; isOpen: boolean; nextOpen: string; nextClose: string }
export interface BrokerAsset {
  symbol: string;
  assetClass: AssetClass;
  tradable: boolean;
  fractionable: boolean;
  /** A coin's own steps and smallest quantity. Null for shares: their steps are in config/trading.json. */
  qtyStep: bigint | null;
  priceStep: bigint | null;
  minQty: bigint | null;
}

export type ActivityKind = 'fill' | 'deposit' | 'withdrawal' | 'dividend' | 'fee' | 'split' | 'other';
export interface BrokerActivity {
  id: string;
  kind: ActivityKind;
  at: string;
  symbol: string | null;
  brokerOrderId: string | null;
  side: Side | null;
  qty: bigint | null;
  price: bigint | null;
  /** What it did to the cash: below zero when money left. */
  amountCents: bigint | null;
}

export interface Broker {
  account(): Promise<BrokerAccount>;
  positions(): Promise<BrokerPosition[]>;
  clock(): Promise<BrokerClock>;
  /** Null when the broker does not know the name. */
  asset(symbol: string): Promise<BrokerAsset | null>;
  /** A `clientOrderId` the broker already has returns that order and makes no second one. */
  placeOrder(order: OrderRequest): Promise<BrokerOrder>;
  /** Null only when the broker answered that it has no such order. No answer is an error, never null (BRK-012). */
  getOrder(clientOrderId: string): Promise<BrokerOrder | null>;
  openOrders(): Promise<BrokerOrder[]>;
  /** Asks. Whether it worked is learned by reading the order again (BRK-022). */
  cancelOrder(brokerOrderId: string): Promise<void>;
  /** Everything at or after a time, oldest first. The same activity may come more than once: its id tells. */
  activities(from: string): Promise<BrokerActivity[]>;
}

/**
 * `refused`: the broker answered no, so nothing was done. `no_answer`: a time-out, a dropped line or a broker fault, so
 * the request may have been carried out. Only `refused` may ever be told to the Owner as "nothing was sent".
 */
export class BrokerError extends Error {
  readonly kind: 'refused' | 'no_answer';
  constructor(kind: 'refused' | 'no_answer', message: string) {
    super(message);
    this.name = 'BrokerError';
    this.kind = kind;
  }
}
