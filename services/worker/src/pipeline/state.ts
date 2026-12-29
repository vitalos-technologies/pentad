// What the pre-checks and the risk gate need to know about the account at one moment. The evening run, approve and confirm
// all read it through one reader, so that they can never disagree. What could not be read is null, and the gate blocks.
import type { BrokerOrder, BrokerPosition } from '../broker/broker.ts';

export interface GateState {
  /** The kind of account the broker says this is. */
  mode: 'paper' | 'live';
  cashCents: bigint;
  /** Held back by open buys and by approvals from the last ten minutes. */
  reservedCents: bigint;
  positions: BrokerPosition[];
  openOrders: BrokerOrder[];
  /** Cash and positions at the latest prices. */
  portfolioValueCents: bigint;
  /** At the last US close before the current London day began. */
  previousCloseValueCents: bigint | null;
  /** Deposits less withdrawals since that close. */
  netFlowsCents: bigint | null;
  buysStopped: boolean | null;
  killSwitchOn: boolean | null;
  approvedBuyIdsToday: string[] | null;
}

/** Any position at all, a leftover too small to sell included: it blocks a new buy (docs/33-risk-gate.md section 2). */
export const heldSymbols = (positions: readonly BrokerPosition[]): Set<string> => new Set(positions.filter(p => p.qty !== 0n).map(p => p.symbol));

/** Names with an open order that could still buy or sell something, by symbol. */
export const orderedSymbols = (orders: readonly BrokerOrder[]): Set<string> => new Set(orders.filter(o => !isProtectiveStop(o)).map(o => o.symbol));

/** A resting stop protects a position. Any other open order, one Pentad did not make included, is in the way of a new one. */
export const isProtectiveStop = (o: BrokerOrder): boolean => o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit');
