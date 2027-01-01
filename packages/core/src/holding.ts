// What a holding cost (APP-104, APP-105): the average-cost method over its fills, in cents.
import { ONE } from './decimal.ts';
import type { AssetClass } from './indicators.ts';
import { CENT, type Side } from './sizing.ts';

export interface Fill { side: Side; qty: bigint; /** What moved, without a sign. */ cents: bigint; at: string }
export interface Cost { cents: bigint; /** For one share or unit, in units of 1e-9. */ average: bigint; /** The buy that opened the holding. */ since: string }

/** A coin's fee may be taken in the coin, so a little less is held than was bought. It is a part of what was bought. */
export const COIN_FEE_BPS = 100n;

const round = (value: bigint, step: bigint): bigint => ((value + step / 2n) / step) * step;

/** Whether what the fills leave of a coin is no more than its fee, so that nothing need be held any more. A share is over at nothing. */
export const isOver = (left: bigint, bought: bigint, assetClass: AssetClass): boolean => left === 0n || (assetClass === 'crypto' && left * 10_000n <= bought * COIN_FEE_BPS);

/**
 * Null when the fills do not add up to what is held, as after a split or a trade made elsewhere: the cost is then not known.
 * `fills` are oldest first. A sale takes its share of the cost with it, and one that sells everything ends the holding. After a coin's fee
 * the fills leave a rest that nobody holds: the next buy then begins a new holding, unless more is held than that one brought.
 */
export function costOf(fills: readonly Fill[], held: bigint, assetClass: AssetClass): Cost | null {
  return walk(fills, held, assetClass, isOver) ?? walk(fills, held, assetClass, left => left === 0n);
}

function walk(fills: readonly Fill[], held: bigint, assetClass: AssetClass, over: typeof isOver): Cost | null {
  // The holding there is now: from the first buy after the one before it had ended.
  let begin = 0, bought = 0n, sold = 0n;
  for (const [k, f] of fills.entries()) {
    if (f.side === 'buy') {
      if (over(bought - sold, bought, assetClass)) { begin = k; bought = sold = 0n; }
      bought += f.qty;
    } else {
      sold += f.qty;
      if (sold > bought) return null;
    }
  }
  const missing = bought - sold - held;
  if (held <= 0n || missing < 0n || !(missing === 0n || isOver(missing, bought, assetClass))) return null;
  // What the fee took belongs to all that was bought and not to what is left: each buy brought its part of what came to be held or sold.
  // Quantities are times `bought` here, so that nothing is rounded, and the cost is in 1e-9 of a cent.
  let qty = 0n, cost = 0n;
  for (const f of fills.slice(begin)) {
    if (f.side === 'buy') { qty += f.qty * (held + sold); cost += f.cents * ONE; continue; }
    const left = qty - f.qty * bought;
    // Fees that were not all alike can make a sale a little larger than what had come by then: it sold all of it.
    cost = left <= 0n ? 0n : (cost * left + qty / 2n) / qty;
    qty = left <= 0n ? 0n : left;
  }
  const average = (2n * cost * CENT + held) / (2n * held);
  return { cents: (cost + ONE / 2n) / ONE, average: average >= ONE ? round(average, CENT) : average, since: fills[begin]!.at };
}

/** What part of the whole this is, in basis points to the nearest: one rule for every screen that shows a weight. */
export const weightBps = (partCents: bigint, wholeCents: bigint): bigint => (partCents * 10_000n + wholeCents / 2n) / wholeCents;
