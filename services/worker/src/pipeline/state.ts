// What the pre-checks and the risk gate need to know about the account at one moment. The evening run, approve and confirm
// all read it through one reader, so that they can never disagree. What could not be read is null, and the gate blocks.
import type { AssetClass } from '@pentad/core/indicators';
import { isLeftover } from '@pentad/core/sizing';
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

/** What a position is worth, or null when its price is unknown: never zero, or a real holding would look like a leftover. */
export const heldValue = (p: BrokerPosition): bigint | null => (p.price > 0n ? p.valueCents : null);

/** Too small to sell, so not a holding (docs/33-risk-gate.md section 2). Whatever cannot be judged is a holding. */
export const isLeftoverPosition = (p: BrokerPosition, minOrderValueCents: Record<AssetClass, bigint>): boolean => {
  const value = heldValue(p);
  return p.assetClass !== 'other' && value !== null && isLeftover(p.qty, value, minOrderValueCents[p.assetClass]);
};

/** A resting stop protects a position. Any other open order, one Pentad did not make included, is in the way of a new one. */
export const isProtectiveStop = (o: BrokerOrder): boolean => o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit');
