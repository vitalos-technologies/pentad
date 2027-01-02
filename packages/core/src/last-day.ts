// How the account did since a US close: the one calculation behind the daily loss limit (risk.ts) and the line under the value on Today,
// Portfolio and Position (APP-263), so that the two can't disagree. Pure, in whole cents.
import { londonDate } from './days.ts';
import { utcMillis } from './indicators.ts';

/**
 * What was gained, or lost when below zero, without what was paid in or out. In per cent it is of the smaller of the money before and
 * after those payments, so that neither makes a loss look smaller. Null when there is nothing to measure against.
 */
export function sinceClose(valueCents: bigint, closeCents: bigint, flowsCents: bigint): { changeCents: bigint; baseCents: bigint } | null {
  const baseCents = flowsCents < 0n ? closeCents + flowsCents : closeCents;
  return baseCents > 0n ? { changeCents: valueCents - closeCents - flowsCents, baseCents } : null;
}

/**
 * Which two moments the line compares. The close is the one the loss limit measures from: the last before the London day began. From New
 * York's opening on it is that close and now. Until then, and as long as no value is newer than that close, it is the day that is over: from
 * the close before to that close. Otherwise it would say about zero every morning. Coins trade all the time and keep to the same clock, so
 * that the line never means two things. `closes` are oldest first. `opensAt` is null on a day without a session. Null before the second close.
 */
export function lastDay<C extends { at: string }>(closes: readonly C[], shownAt: string, opensAt: string | null, now: string): { from: C; to: C | null } | null {
  const today = londonDate(now), before = closes.filter(c => londonDate(c.at) < today), last = before.at(-1), other = before.at(-2);
  if (!last) return null;
  if (opensAt !== null && utcMillis(now) >= utcMillis(opensAt) && utcMillis(shownAt) > utcMillis(last.at)) return { from: last, to: null };
  return other ? { from: other, to: last } : null;
}

/**
 * The name whose gain or loss in money was the largest, for the line below (APP-264). It says which, and never why. Null when one of the
 * names isn't explained, because that one could be larger, and when nothing changed. Of two that are equal, the first by symbol.
 */
export function largestChange(names: readonly { symbol: string; gainCents: bigint | null }[]): { symbol: string; gainCents: bigint } | null {
  const size = (x: bigint): bigint => (x < 0n ? -x : x);
  let largest: { symbol: string; gainCents: bigint } | null = null;
  for (const { symbol, gainCents } of names) {
    if (gainCents === null) return null;
    const most = largest ? size(largest.gainCents) : 0n;
    if (size(gainCents) > most || (largest && size(gainCents) === most && symbol < largest.symbol)) largest = { symbol, gainCents };
  }
  return largest;
}
