// What the practice evenings' proposals would have come to, had each one that passed been approved (docs/50-phases.md, Phase 4). Pure,
// and by the replay's own rules for a fill, a stop and the cost of a trade (replay.ts), on prices adjusted as they are now.
import type { AssetClass } from './indicators.ts';
import type { ReplayBar } from './replay.ts';
import { valueCents } from './scorecard.ts';
import { CENT, costCents, roundPrice, stopPrice, type PriceSteps } from './sizing.ts';
import { ONE } from './decimal.ts';

export interface PracticeBuy {
  symbol: string; assetClass: AssetClass; priceSteps: PriceSteps;
  /** The London day of the evening, and the US session it worked on. */ day: string; session: string;
  qty: bigint; limitPrice: bigint;
  /** The price the evening worked from. A share's own close of that session, as adjusted now, may differ from it by a split since. */ referencePrice: bigint;
}
export interface PracticeInput {
  startingCashCents: bigint; stopLossBps: bigint; costBps: Record<AssetClass, bigint>;
  /** In the order in which they were proposed. */ buys: readonly PracticeBuy[];
  /** Whole days only, oldest first. */ bars: ReadonlyMap<string, readonly ReplayBar[]>;
  /** The US sessions from the first evening's on, oldest first; the last one ends it. */ sessions: readonly string[];
}
export type PracticeFate = 'held' | 'sold by its stop' | 'not filled' | 'no price that day' | 'still held from before' | 'no cash left' | 'waits for its first price';
export interface PracticeResult {
  valueCents: bigint; cashCents: bigint; costCents: bigint;
  buys: { symbol: string; day: string; fate: PracticeFate; /** What it was bought at, and its last price or what it was sold at. */ paid: bigint | null; last: bigint | null }[];
}

interface Held { index: number; qty: bigint; stop: bigint; symbol: string }

/** Buys only: nothing is held in a practice evening, so the manager is never asked whether to sell. A stop is the only way out. */
export function practiceResult({ startingCashCents, stopLossBps, costBps, buys, bars, sessions }: PracticeInput): PracticeResult {
  const end = sessions.at(-1);
  if (end === undefined) throw new RangeError('there is no session');
  const out: PracticeResult['buys'] = buys.map(b => ({ symbol: b.symbol, day: b.day, fate: 'waits for its first price', paid: null, last: null }));
  const fee = (cents: bigint, assetClass: AssetClass): bigint => (cents * costBps[assetClass] + 9_999n) / 10_000n;
  const held = new Map<string, Held>(), marks = new Map<string, bigint>();
  let cash = startingCashCents, cost = 0n;

  // A share's order lives for the one session after its evening; a coin's until the evening after, so for the UTC day that comes next.
  const fills = buys.map(b => (b.assetClass === 'crypto' ? new Date(Date.parse(b.day) + 86_400_000).toISOString().slice(0, 10) : sessions.find(d => d > b.session)));
  const days = [...new Set([...sessions, ...fills.flatMap(d => d ?? []), ...[...bars.values()].flat().map(b => b.date)])].filter(d => d <= end).sort();
  for (const day of days) {
    const barOf = (symbol: string): ReplayBar | undefined => bars.get(symbol)?.find(x => x.date === day);
    for (const [index, b] of buys.entries()) {
      if (fills[index] !== day) continue;
      const bar = barOf(b.symbol), isCoin = b.assetClass === 'crypto';
      if (held.has(b.symbol)) { out[index]!.fate = 'still held from before'; continue; }
      // On the last day the price may still come: a coin's day is not over when the evening is.
      if (!bar) { if (day !== end) out[index]!.fate = 'no price that day'; continue; }
      // The same money at the prices as they are adjusted now.
      const then = isCoin ? b.referencePrice : bars.get(b.symbol)?.find(x => x.date === b.session)?.close ?? b.referencePrice;
      const limit = (b.limitPrice * then) / b.referencePrice, qty = (b.qty * b.referencePrice) / then;
      const price = bar.open <= limit ? bar.open : !isCoin && bar.low < limit ? limit : null;
      if (price === null) { out[index]!.fate = 'not filled'; continue; }
      const paid = costCents(qty, price), charged = fee(paid, b.assetClass);
      if (paid + charged > cash) { out[index]!.fate = 'no cash left'; continue; }
      cash -= paid + charged; cost += charged;
      held.set(b.symbol, { index, qty, symbol: b.symbol, stop: stopPrice(price, stopLossBps, b.priceSteps) });
      out[index] = { ...out[index]!, fate: 'held', paid: price, last: price };
    }
    for (const h of [...held.values()]) {
      const b = buys[h.index]!, bar = barOf(h.symbol);
      if (!bar) continue;
      const isNew = fills[h.index] === day;
      if (bar.low <= h.stop) {
        // A coin's stop is taken to sell at its limit, 1% below; a share's at the stop, or at an opening below it.
        const at = b.assetClass === 'crypto' ? (!isNew && bar.open <= h.stop ? bar.open : roundPrice(h.stop * 99n, b.priceSteps, 100n)) : !isNew && bar.open < h.stop ? bar.open : h.stop;
        const got = (h.qty * at) / (ONE * CENT), charged = fee(got, b.assetClass);
        cash += got - charged; cost += charged;
        held.delete(h.symbol);
        out[h.index] = { ...out[h.index]!, fate: 'sold by its stop', last: at };
        continue;
      }
      marks.set(h.symbol, bar.close);
      out[h.index]!.last = bar.close;
    }
  }
  return { valueCents: cash + valueCents([...held.values()], marks), cashCents: cash, costCents: cost, buys: out };
}
