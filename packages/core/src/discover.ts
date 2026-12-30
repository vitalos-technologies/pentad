// Discover's data (ENG-013): search, the group filter, movers and each sector's equal-weight trend. Pure.
import { WEEK_CLOSES } from './technicals.ts';
import type { AssetClass } from './indicators.ts';

export type Period = 'day' | 'week' | 'month';

/** Closes to look back. A coin's day is its last complete UTC day against the one before, as a share's is its last session (ENG-024). */
export const PERIOD_CLOSES: Record<AssetClass, Record<Period, number>> = {
  us_equity: { day: 1, week: WEEK_CLOSES.us_equity, month: 21 },
  crypto: { day: 1, week: WEEK_CLOSES.crypto, month: 30 },
};

/** The move from one price to another in basis points, rounded half away from zero; null when either is missing. */
export function changeBps(now: bigint | null | undefined, then: bigint | null | undefined): bigint | null {
  if (now == null || then == null || now <= 0n || then <= 0n) return null;
  const diff = (now - then) * 10_000n;
  return diff >= 0n ? (diff + then / 2n) / then : -((-diff + then / 2n) / then);
}

/** The move over a period from daily closes, oldest first. */
export const periodChangeBps = (closes: readonly bigint[], assetClass: AssetClass, period: Period): bigint | null =>
  changeBps(closes.at(-1), closes[closes.length - 1 - PERIOD_CLOSES[assetClass][period]]);

export interface ListedName { symbol: string; name: string; assetClass: AssetClass; sector: string; /** For the chosen period. */ changeBps: bigint | null }

const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const abs = (v: bigint): bigint => (v < 0n ? -v : v);

/** The largest moves either way first; ties by symbol. Names with no change to show are left out. */
export function movers<T extends ListedName>(names: readonly T[], count: number): T[] {
  return names
    .filter(n => n.changeBps !== null)
    .sort((a, b) => {
      const [x, y] = [abs(a.changeBps!), abs(b.changeBps!)];
      return x === y ? compareText(a.symbol, b.symbol) : y > x ? 1 : -1;
    })
    .slice(0, count);
}

export interface SectorTrend { sector: string; members: number; changeBps: bigint; direction: 'up' | 'down' | 'flat' }

/** Each sector's equal-weight move, over the members that have one. Sectors in alphabetical order. */
export function sectorTrends(names: readonly ListedName[]): SectorTrend[] {
  const sums = new Map<string, { sum: bigint; members: number }>();
  for (const n of names) {
    if (n.changeBps === null) continue;
    const s = sums.get(n.sector) ?? { sum: 0n, members: 0 };
    sums.set(n.sector, { sum: s.sum + n.changeBps, members: s.members + 1 });
  }
  return [...sums].sort(([a], [b]) => compareText(a, b)).map(([sector, { sum, members }]) => ({
    sector, members, changeBps: sum / BigInt(members), direction: sum > 0n ? 'up' : sum < 0n ? 'down' : 'flat',
  }));
}

/** Names whose ticker starts with the text, then names that contain it; each group by symbol. Empty text matches all. */
export function search<T extends ListedName>(names: readonly T[], text: string, group: 'all' | AssetClass = 'all'): T[] {
  const q = text.trim().toLowerCase();
  const order = (n: T): number => (n.symbol.toLowerCase().startsWith(q) ? 0 : n.name.toLowerCase().includes(q) ? 1 : 2);
  return names
    .filter(n => (group === 'all' || n.assetClass === group) && order(n) < 2)
    .sort((a, b) => order(a) - order(b) || compareText(a.symbol, b.symbol));
}
