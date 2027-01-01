// The times a name was held, each from its first buy to nothing (APP-231). Pure, in whole cents. What a sale took of the cost is asked of
// holding.ts, so that the outcomes add up to the gains made on Profit and loss (APP-251).
import { ONE } from './decimal.ts';
import { costOf, isOver } from './holding.ts';
import type { Move, Trade } from './profit.ts';
import { CENT, isLeftover } from './sizing.ts';

export interface Period<T extends Trade = Trade> {
  /** The first buy. Null: what was sold was not bought in any record. */ from: string | null;
  /** The sale that left nothing. Null: still held. */ to: string | null;
  trades: T[];
  boughtCents: bigint; soldCents: bigint;
  /** What the sales brought in, less what they took of the cost. Null when that is not known, or while it is held. */ gainCents: bigint | null;
}

const priceOf = (t: Trade | undefined): bigint | null => (t && t.qty > 0n ? (t.cents * CENT * ONE) / t.qty : null);

/**
 * `trades` and `moves` are of one name, oldest first. `leastCents` is the smallest order of a coin: a rest worth less is a crumb, and counts as
 * nothing. `held` is what the account had after all of them, or null when nobody has looked since: it has the last word on whether the newest
 * period is over, because a rest the size of a coin's fee may really be there.
 */
export function periodsOf<T extends Trade>(symbol: string, trades: readonly T[], moves: readonly Move[], leastCents: bigint, held: bigint | null): Period<T>[] {
  const kind = symbol.includes('/') ? 'crypto' : 'us_equity', all: Period<T>[] = [];
  // Shares that came, went or were split without a trade. At the same moment they stand first: the broker gives them a day and no time.
  const events = [...moves.filter(m => m.symbol === symbol && m.qty !== null && m.qty !== 0n).map(m => ({ at: m.at, move: m })), ...trades.filter(t => t.symbol === symbol).map(t => ({ at: t.at, trade: t }))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  /**
   * `left` is what the records leave of `bought`; `known`, whether its cost is; `carried`, what a crumb of the time before had cost; `seen`, the
   * trades since nothing at all was held.
   */
  let left = 0n, bought = 0n, known = true, carried = 0n, seen: T[] = [];
  const begin = (from: string | null): Period<T> => { const p: Period<T> = { from, to: null, trades: [], boughtCents: 0n, soldCents: 0n, gainCents: null }; all.push(p); return p; };
  const afresh = (): void => { left = bought = carried = 0n; known = true; seen = []; };

  for (const e of events) {
    let now = all.at(-1);
    if ('move' in e) {
      const { kind: what, qty } = e.move, moneyless = what === 'split' || what === 'fee';
      if (!now || now.to !== null) { if (qty! < 0n || moneyless) continue; afresh(); now = begin(e.at); }
      // A split, or a fee taken in the coin, changes how many there are and not what they cost. What a transfer cost, or what an accepted difference was, nobody has written down.
      if (!moneyless) known = false;
      left += qty!; if (qty! > 0n) bought += qty!;
      if (left <= 0n) { left = 0n; now.to = e.at; }
      continue;
    }
    const t = e.trade;
    if (t.side === 'buy') {
      if (!now || now.to !== null) {
        // After a coin's fee nobody holds the rest. A crumb is held, and goes into the next time with its cost.
        if (isOver(left, bought, kind)) afresh();
        else { const cost = costOf(seen, left, kind); if (cost) carried = cost.cents; else known = false; }
        now = begin(t.at);
      }
      left += t.qty; bought += t.qty; now.boughtCents += t.cents; now.trades.push(t); seen.push(t);
      continue;
    }
    // More sold than there was: the rest was bought in no record. What is left of a time that is over and is sold after all belongs to it.
    const tooMany = t.qty > left;
    if (!now || (tooMany && now.to !== null)) now = begin(null);
    if (tooMany) known = false;
    left = tooMany ? 0n : left - t.qty;
    now.soldCents += t.cents; now.trades.push(t); seen.push(t);
    const over = isOver(left, bought, kind);
    if (!over && !isLeftover(left, kind, priceOf(t), leastCents)) continue;
    now.to = t.at;
    // The crumb keeps its cost. After a trade made elsewhere no holding has a known one, and Profit and loss says the same.
    const stays = over ? 0n : seen.every(x => x.ours) ? costOf(seen, left, kind)?.cents ?? null : null;
    now.gainCents = known && stays !== null ? now.soldCents - (now.boughtCents + carried - stays) : null;
  }
  const last = all.at(-1);
  if (last?.to && held !== null && held > 0n && !isLeftover(held, kind, priceOf(last.trades.at(-1)), leastCents)) { last.to = null; last.gainCents = null; }
  return all;
}
