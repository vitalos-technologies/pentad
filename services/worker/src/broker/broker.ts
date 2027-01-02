// What Pentad asks of a broker, and nothing more (BRK-001). Alpaca is one implementation and the fake is another.
// Prices and quantities are BigInt units of 1e-9, money is BigInt cents (@pentad/core/decimal), times are UTC text.
// `symbol` is always Pentad's own form of a name, "BTC/USD" for a coin, whatever the broker writes: an adapter matches the
// two in one place, and a name it cannot match is an error.
// What Pentad sends has narrow types. What it reads may hold things it did not make, and those are 'other'.
import type { AssetClass } from '@pentad/core/indicators';
import { costCents, orderTerms, type Side } from '@pentad/core/sizing';

/**
 * The only orders there are (docs/45-broker-spec.md section 2). A short sale, a market buy, an option, an order outside
 * market hours, a plain stop on a coin or a stop-limit on a share cannot be written down here (BRK-014).
 */
export type OrderRequest = {
  /** Fixed by the proposal and the purpose, so the same order sent again is the same order (BRK-010). */
  clientOrderId: string;
  symbol: string;
  qty: bigint;
} & (
  /** `maxCostCents` is what the Owner approved: the broker's side checks the order against it once more. */
  | { purpose: 'entry'; assetClass: AssetClass; limitPrice: bigint; maxCostCents: bigint }
  | { purpose: 'exit'; assetClass: AssetClass }
  | { purpose: 'stop'; assetClass: 'us_equity'; stopPrice: bigint }
  | { purpose: 'stop'; assetClass: 'crypto'; stopPrice: bigint; limitPrice: bigint }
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
    case 'stop': return o.assetClass === 'crypto'
      ? { side, type: 'stop_limit', timeInForce, limitPrice: o.limitPrice, stopPrice: o.stopPrice }
      : { side, type: 'stop', timeInForce, limitPrice: null, stopPrice: o.stopPrice };
  }
}

/** `other` is a state Pentad does not know. It counts as open: the order may still fill. */
export type OrderStatus = 'accepted' | 'partially_filled' | 'filled' | 'cancelled' | 'expired' | 'rejected' | 'other';
const OVER: readonly OrderStatus[] = ['filled', 'cancelled', 'expired', 'rejected'];
export const isOpen = (status: OrderStatus): boolean => !OVER.includes(status);

export interface BrokerOrder {
  brokerOrderId: string;
  side: Side;
  type: OrderType | 'other';
  timeInForce: OrderForm['timeInForce'] | 'other';
  limitPrice: bigint | null;
  stopPrice: bigint | null;
  /** Not one of Pentad's when the order was made in the broker's own app. */
  clientOrderId: string;
  symbol: string;
  qty: bigint;
  /** An order that is being cancelled is still open: it can fill until the broker says it is cancelled. */
  status: OrderStatus;
  filledQty: bigint;
  avgFillPrice: bigint | null;
  submittedAt: string;
  /** Why the broker turned it down, in its own words, or `REPLACED`. Data, never shown as ours. */
  reason: string | null;
  /** The broker's id of the order that this one took the place of, when an order was changed at the broker. */
  replaces?: string | null;
  /** The broker's own id of the share or coin, which a new ticker does not change. */
  assetId?: string | null;
}
/** The reason of an order that ended because it was changed at the broker: another order, under another id, took its place. */
export const REPLACED = 'replaced by another order';

export interface BrokerAccount {
  mode: 'paper' | 'live';
  canTrade: boolean;
  /** The account is set so that a sale of more than is held is refused. */
  noShorting: boolean;
  /** How many times its own money the account may buy for, in units of 1e-9. Exactly one means it cannot borrow. */
  marginMultiplier: bigint;
  cashCents: bigint;
  equityCents: bigint;
  /** Whether a part of a share may be bought. For the eye alone: the gate asks each name. Null when the broker does not say. */
  fractions?: boolean | null;
}
export interface BrokerPosition {
  symbol: string;
  assetClass: AssetClass | 'other';
  /** Below zero for a short position, which Pentad never makes: reconciliation cannot explain it. */
  qty: bigint;
  /** Null when the broker gives no price: a holding of unknown value, never one worth nothing. */
  price: bigint | null;
  valueCents: bigint | null;
  /** As on an order. */
  assetId?: string | null;
}
export interface BrokerClock { at: string; isOpen: boolean; nextOpen: string; nextClose: string }
export interface BrokerAsset {
  symbol: string;
  assetClass: AssetClass | 'other';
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
  /** The broker gives this one a day and no time, as Alpaca does for deposits, dividends and fees: `at` is only that day's midnight, and says nothing of before or after within it. */
  dated?: boolean;
  symbol: string | null;
  brokerOrderId: string | null;
  side: Side | null;
  /** A fill's quantity; for anything else, how much the holding changed, below zero when it shrank (a coin's fee, a split). */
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
  /**
   * A `clientOrderId` the broker already has returns that order and makes no second one. Where the broker refuses a repeat
   * instead, the adapter looks the order up and compares every field.
   */
  placeOrder(order: OrderRequest): Promise<BrokerOrder>;
  /** Null only when the broker answered that it has no such order. No answer is an error, never null (BRK-012). */
  getOrder(clientOrderId: string): Promise<BrokerOrder | null>;
  /** The same by the broker's own id, for an order whose other id is not ours. */
  getOrderById(brokerOrderId: string): Promise<BrokerOrder | null>;
  openOrders(): Promise<BrokerOrder[]>;
  /** Asks. Whether it worked is learned by reading the order again (BRK-022). */
  cancelOrder(brokerOrderId: string): Promise<void>;
  /** Everything at or after a time, oldest first, and what has only a day from that time's day on. The same activity may come more than once: its id tells. */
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

/** The last look at an order before it leaves, whichever broker it goes to. */
export function assertSendable(o: OrderRequest): void {
  const fits = o.purpose !== 'entry' || (o.limitPrice > 0n && costCents(o.qty, o.limitPrice) <= o.maxCostCents);
  if (o.qty <= 0n || !fits) throw new BrokerError('refused', 'invalid quantity, or more than its maximum cost');
}
