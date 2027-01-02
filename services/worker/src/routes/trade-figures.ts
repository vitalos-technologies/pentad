// The figures of one trade that the Owner decides by (APP-265), from stored rows and the rules of packages/core. What does not fit is null.
import { ONE, parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import { costOf, weightBps, type Fill } from '@pentad/core/holding';
import { CENT, type Side } from '@pentad/core/sizing';

const assetClass = (symbol: string): 'crypto' | 'us_equity' => (symbol.includes('/') ? 'crypto' : 'us_equity');
const whole = (x: bigint | null): number | null => (x === null ? null : Number(x));

/** What a buy loses when it fills at its limit and is sold at its stop-loss, and how much of the portfolio that is. */
export function lossAtStop(qty: string, stop: string | null, maxCost: number | null, portfolio: string | null): { cents: number | null; bps: number | null } {
  if (stop === null || maxCost === null) return { cents: null, bps: null };
  // What a sale brings is rounded down, as a cost is rounded up: the loss is never said too small.
  const loss = BigInt(maxCost) - (parseDecimal(qty) * parseDecimal(stop)) / (ONE * CENT), value = portfolio === null ? 0n : BigInt(portfolio);
  return { cents: Number(loss), bps: value > 0n ? Number(weightBps(loss, value)) : null };
}

/** Every fill of a name so far, oldest first. */
export async function fillsOf(db: D1Database, account: string, mode: string, symbol: string): Promise<(Fill & { order: string })[]> {
  const { results } = await db.prepare(`SELECT f.order_id AS "order", o.side, f.qty, f.amount_cents AS cents, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id
    WHERE o.account_id = ? AND o.mode = ? AND o.symbol = ? ORDER BY f.filled_at, f.rowid`).bind(account, mode, symbol).all<{ order: string; side: Side; qty: string; cents: number; at: string }>();
  return results.map(r => ({ ...r, qty: parseDecimal(r.qty), cents: BigInt(r.cents) }));
}

/**
 * What a sale brings against what it cost, on average. Pentad sells all it holds of a name, so `held` is the size of its order, and `sold` what of it has
 * gone so far. Null when the buys before it do not add up to that, as after a split or a trade made elsewhere.
 */
export function gainOf(symbol: string, before: readonly Fill[], held: bigint, sold: bigint, cents: bigint): { cents: number | null; bps: number | null } {
  const all = costOf(before, held, assetClass(symbol))?.cents ?? null, cost = all === null ? null : (all * sold + held / 2n) / held;
  return { cents: whole(cost === null ? null : cents - cost), bps: whole(changeBps(cents, cost)) };
}

/** For one share or unit, as a holding's average cost is rounded. */
export const averageOf = (symbol: string, qty: bigint, cents: bigint): bigint | null => costOf([{ side: 'buy', qty, cents, at: '' }], qty, assetClass(symbol))?.average ?? null;
