// What counts as held and as ordered. What is known of the account itself comes from broker/state.ts.
import { isLeftover } from '@pentad/core/sizing';
import type { BrokerOrder, BrokerPosition } from '../broker/broker.ts';
import { paidFor } from '../broker/ledger.ts';
import { isCrumb } from '../broker/state.ts';
import { latestPrice } from './bars.ts';
import type { Run } from './run.ts';

/** Every name with a position, however small. */
export const positionSymbols = (positions: readonly BrokerPosition[]): Set<string> => new Set(positions.filter(p => p.qty !== 0n).map(p => p.symbol));

/**
 * What counts as held, and so blocks a new buy: every position but a coin's leftover (docs/33-risk-gate.md section 2). One
 * wrong price must not make a real holding disappear, so it is a leftover only when the broker's price and our own stored
 * one both say so, lie no further apart than a big move, and agree with what was paid for it. The pre-check values it once more, at the buy's own limit.
 */
export async function heldSymbols(db: D1Database, run: Pick<Run, 'accountId' | 'asOf' | 'usSession'>, positions: readonly BrokerPosition[], minOrderValueCents: bigint): Promise<Set<string>> {
  const held = positionSymbols(positions);
  for (const p of positions) {
    if (p.assetClass !== 'crypto' || !isLeftover(p.qty, 'crypto', p.price, minOrderValueCents)) continue;
    const ours = await latestPrice(db, run, p.symbol, 'crypto');
    if (isCrumb(p.qty, p.price, ours, await paidFor(db, run.accountId, p.symbol), minOrderValueCents)) held.delete(p.symbol);
  }
  return held;
}

/** Names with an open order that could still buy or sell something, by symbol. */
export const orderedSymbols = (orders: readonly BrokerOrder[]): Set<string> => new Set(orders.filter(o => !isProtectiveStop(o)).map(o => o.symbol));

/** A resting stop protects a position. Any other open order, one Pentad did not make included, is in the way of a new one. */
export const isProtectiveStop = (o: BrokerOrder): boolean => o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit');
