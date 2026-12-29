// Wording that several trading screens share (design/states.md), so one change changes them all.
import type { Order, Proposal } from '@pentad/shared/schemas';
import type { Mode } from './api.ts';
import { assetPath, positionPath } from './routes.ts';

export const SIDES = { buy: 'Buy', sell: 'Sell' } as const;
export const TYPES = { limit: 'Limit', market: 'Market', stop: 'Stop-loss' } as const;
export const what = (o: Pick<Order, 'side' | 'symbol'>): string => `${SIDES[o.side]} ${o.symbol}`;
export const account = (mode: Mode): string => (mode === 'paper' ? 'Alpaca paper' : 'Alpaca');
/** A buy is of a name that may not be held, a sale of one that is. */
export const nameLink = (p: Pick<Proposal, 'side' | 'symbol'>): string => (p.side === 'sell' ? positionPath(p.symbol) : assetPath(p.symbol));

/** Order states as the Owner reads them, with the class that colours each. */
export const ORDER_STATES: Record<Order['status'], readonly [label: string, look: string]> = {
  checking: ['Checking', 'queued'], queued: ['Queued', 'queued'], partly_filled: ['Partly filled', 'queued'], filled: ['Filled', 'filled'], cancelled: ['Cancelled', 'cancelled'], expired: ['Expired', 'cancelled'], rejected: ['Rejected', 'rejected'],
};
