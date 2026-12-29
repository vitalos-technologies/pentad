// Which histories to fetch (again), and which days are missing (DAT-010, DAT-012, DAT-013). Pure.
import type { Bar, PriceChange } from '../providers/types.ts';
import type { StoredBar } from '../storage/bars.ts';

export const SHARE_SESSIONS = 500;
export const COIN_DAYS = 700;

type Held = Pick<StoredBar, 'symbol' | 'sessionDate' | 'close' | 'source' | 'fetchedAt'>;
const bySymbol = <T extends { symbol: string }>(rows: readonly T[]): Map<string, T[]> => {
  const all = new Map<string, T[]>();
  for (const row of rows) { const list = all.get(row.symbol); if (list) list.push(row); else all.set(row.symbol, [row]); }
  return all;
};

/**
 * Names whose whole history must be fetched, sorted. `held` is what is stored for the last weeks, oldest first; `fresh` is what
 * the provider says now for the same days. A name is on the list when
 * - nothing is stored for it, or
 * - a split, dividend or the like has reached its ex-date, and the day before it was last fetched before then, or
 * - a past close has changed. This catches a change the provider's list tells us about late, or never.
 */
export function historiesDue(symbols: readonly string[], held: readonly Held[], fresh: readonly Bar[], changes: readonly PriceChange[], session: string): string[] {
  const stored = bySymbol(held);
  const due = new Set(symbols.filter(s => !stored.has(s)));
  for (const c of changes) {
    if (c.exDate > session) continue;
    const before = stored.get(c.symbol)?.filter(b => b.sessionDate < c.exDate).at(-1);
    if (before && before.fetchedAt < `${c.exDate}T08:00:00.000Z`) due.add(c.symbol); // before New York's day began to trade
  }
  const closes = new Map(held.map(b => [`${b.symbol} ${b.sessionDate} ${b.source}`, b.close]));
  for (const b of fresh) {
    const was = closes.get(`${b.symbol} ${b.sessionDate} ${b.source}`);
    if (was !== undefined && was !== b.close) due.add(b.symbol);
  }
  const ours = new Set(symbols);
  return [...due].filter(s => ours.has(s)).sort();
}

/** A split smaller than this is not told apart from an ordinary day's move. */
const SPLIT_SEEN = 1.2;
/**
 * Names whose history still has a split's jump in it: the provider lists the split and has not yet adjusted the past. From
 * the last close before the ex-date to the first one on or after it, the price fell (or rose) nearer to the split's ratio
 * than to no change at all.
 */
export function notAdjusted(bars: readonly Pick<Held, 'symbol' | 'sessionDate' | 'close'>[], changes: readonly PriceChange[], session: string): string[] {
  const all = bySymbol(bars), found = new Set<string>();
  for (const { symbol, exDate, factor } of changes) {
    if (factor === null || Math.max(factor, 1 / factor) < SPLIT_SEEN || exDate > session) continue;
    const own = [...(all.get(symbol) ?? [])].sort((a, b) => (a.sessionDate < b.sessionDate ? -1 : 1));
    const before = own.filter(b => b.sessionDate < exDate).at(-1), after = own.find(b => b.sessionDate >= exDate);
    if (!before || !after) continue;
    const step = Math.log(Number(before.close) / Number(after.close));
    if (Math.abs(step - Math.log(factor)) < Math.abs(step)) found.add(symbol);
  }
  return [...found].sort();
}

/**
 * A share's price that moved by more than this since the session before is not believed by itself: a quarter, so that a 3-for-2
 * split (a fall of a third) is caught. The smallest splits, 5-for-4 and 4-for-3, look like a bad day and are not told apart.
 */
export const BIG_MOVE_BPS = 2500;
/** `pct` is whole percent, below zero for a fall. */
export interface Move { symbol: string; day: string; pct: number }
/**
 * Shares whose close today is more than BIG_MOVE_BPS away from the close before. It may be a split the provider has not listed or
 * not adjusted for, and a holding that only looks halved could be sold for it. A real crash waits one evening too: the day
 * after, the move lies in the past and is stored like any other.
 */
export function bigMoves(bars: readonly Pick<Held, 'symbol' | 'sessionDate' | 'close'>[], session: string): Move[] {
  const found: Move[] = [];
  for (const [symbol, own] of bySymbol(bars)) {
    const today = own.find(b => b.sessionDate === session);
    const before = own.filter(b => b.sessionDate < session).reduce<(typeof own)[number] | null>((last, b) => (last && last.sessionDate > b.sessionDate ? last : b), null);
    const move = today && before ? Number(today.close) / Number(before.close) - 1 : 0;
    if (Math.abs(move) * 10_000 > BIG_MOVE_BPS) found.push({ symbol, day: session, pct: Math.round(move * 100) });
  }
  return found.sort((a, b) => (a.symbol < b.symbol ? -1 : 1));
}

/** What the Owner reads about it, that evening and beside a sale the evening after. */
export const moveSentence = ({ symbol, pct }: Pick<Move, 'symbol' | 'pct'>): string => `${symbol} moved ${Math.abs(pct)}% in a day and no listed split explains it.`;

/** Every UTC day from `from` to `to`: a coin's calendar. */
export function utcDays(from: string, to: string): string[] {
  const days: string[] = [];
  for (let ms = Date.parse(from); ms <= Date.parse(to); ms += 86_400_000) days.push(new Date(ms).toISOString().slice(0, 10));
  return days;
}

/** The days in `calendar` a name has no bar for, counted from its first bar: a young listing has no gap before it began. */
export function gaps(symbols: readonly string[], held: readonly Pick<Held, 'symbol' | 'sessionDate'>[], calendar: readonly string[]): Map<string, string[]> {
  const stored = bySymbol(held);
  const all = new Map<string, string[]>();
  for (const symbol of symbols) {
    const days = new Set(stored.get(symbol)?.map(b => b.sessionDate));
    const first = [...days].sort()[0];
    const missing = first === undefined ? [...calendar] : calendar.filter(d => d > first && !days.has(d));
    if (missing.length) all.set(symbol, missing);
  }
  return all;
}
