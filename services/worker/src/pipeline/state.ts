// What counts as held and as ordered. What is known of the account itself comes from broker/state.ts.
import type { BrokerOrder, BrokerPosition } from '../broker/broker.ts';

/** Any position at all, a leftover too small to sell included: it blocks a new buy (docs/33-risk-gate.md section 2). */
export const heldSymbols = (positions: readonly BrokerPosition[]): Set<string> => new Set(positions.filter(p => p.qty !== 0n).map(p => p.symbol));

/** Names with an open order that could still buy or sell something, by symbol. */
export const orderedSymbols = (orders: readonly BrokerOrder[]): Set<string> => new Set(orders.filter(o => !isProtectiveStop(o)).map(o => o.symbol));

/** A resting stop protects a position. Any other open order, one Pentad did not make included, is in the way of a new one. */
export const isProtectiveStop = (o: BrokerOrder): boolean => o.side === 'sell' && (o.type === 'stop' || o.type === 'stop_limit');
