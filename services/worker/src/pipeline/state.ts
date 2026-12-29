// What the pre-checks and the risk gate need to know about the account at one moment. The evening run, approve and confirm
// all read it through one reader, so that they can never disagree. What could not be read is null, and the gate blocks.
import { isLeftover } from '@pentad/core/sizing';
import type { BrokerOrder, BrokerPosition } from '../broker/broker.ts';
import { BIG_MOVE_BPS } from '../run/history.ts';
import { latestPrice } from './bars.ts';
import type { Run } from './run.ts';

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

/** Every name with a position, however small. */
export const positionSymbols = (positions: readonly BrokerPosition[]): Set<string> => new Set(positions.filter(p => p.qty !== 0n).map(p => p.symbol));

/**
 * What counts as held, and so blocks a new buy: every position but a coin's leftover (docs/33-risk-gate.md section 2). One
 * wrong price must not make a real holding disappear, so it is a leftover only when the broker's price and our own stored
 * one both say so, and lie no further apart than a big move. The pre-check values it once more, at the buy's own limit.
 */
export async function heldSymbols(db: D1Database, run: Pick<Run, 'asOf' | 'usSession'>, positions: readonly BrokerPosition[], minOrderValueCents: bigint): Promise<Set<string>> {
  const held = positionSymbols(positions);
  for (const p of positions) {
    if (p.assetClass !== 'crypto' || !isLeftover(p.qty, 'crypto', p.price, minOrderValueCents)) continue;
    const ours = await latestPrice(db, run, p.symbol, 'crypto');
    if (isLeftover(p.qty, 'crypto', ours, minOrderValueCents) && agree(p.price!, ours!)) held.delete(p.symbol);
  }
  return held;
}
const agree = (a: bigint, b: bigint): boolean => (a > b ? a - b : b - a) * 10_000n <= BigInt(BIG_MOVE_BPS) * (a < b ? a : b);

/** Names with an open order that could still buy or sell something, by symbol. */
export const orderedSymbols = (orders: readonly BrokerOrder[]): Set<string> => new Set(orders.filter(o => !isProtectiveStop(o)).map(o => o.symbol));

/** A resting stop protects a position. Any other open order, one Pentad did not make included, is in the way of a new one. */
export const isProtectiveStop = (o: BrokerOrder): boolean => o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit');
