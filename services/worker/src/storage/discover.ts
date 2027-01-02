// Screen 05: every name in the universe, its sectors and the largest moves (APP-106), from the closes that are stored and, where there is one, the
// newest price after them (APP-303). Screen 29 stays with the closes.
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import type { Discover, DiscoverName, Movers, Period } from '@pentad/shared/schemas';
import { COINGECKO } from '@pentad/shared/credits';
import { rankedBy } from './universe.ts';
import { barsAsOf, finalAt } from './bars.ts';

const MOVERS = 5;
/** How far back a period starts. Today starts at the close before. */
const BACK: Record<Period, number> = { today: 1, week: 7, month: 30 };
const DAY = 86_400_000;
const daysBefore = (day: string, n: number): string => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const bpsBetween = (from: bigint, to: bigint): number => Math.round((Number(to - from) / Number(from)) * 10_000);

interface Row { symbol: string; name: string; grp: 'us' | 'global' | 'crypto'; sector: string | null; version: string; call: 'buy' | 'hold' | 'sell' | null; pinned: number; held: number }
/** A day's close, or the newest price on a day that is not over: then `at` is when that was made. */
interface Point { day: string; close: string; at: string | null }
/**
 * What is newer than the stored closes. `closes`: of a coin's last whole day, which nothing stores before the evening. `after`: the newest price, when
 * it is of a later day than that and no split lies between; `next` when no day is missing between the two.
 */
export interface Since { closes: ReadonlyMap<string, { day: string; close: string }>; after: (symbol: string, day: string) => { price: bigint; day: string; at: string; next: boolean } | null }
interface Line { days: string[]; closes: bigint[]; /** The last day is the market's last and the first is where the period starts. */ whole: boolean }

function grouped<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) { const key = keyOf(item), group = groups.get(key); if (group) group.push(item); else groups.set(key, [item]); }
  return groups;
}

/**
 * The prices of now as one more day, for all names of a kind or for none of them: what is ranked has to run over the same stretch. While only a few
 * have been traded today, before New York opens, the closes stand for all.
 */
function withNow(own: ReadonlyMap<string, Point[]>, symbols: readonly string[], since: Since, period: Period): ReadonlyMap<string, Point[]> {
  const known = symbols.flatMap(s => { const points = own.get(s); return points ? [[s, points] as const] : []; });
  const got = known.flatMap(([s, stored]): [string, Point[]][] => {
    const close = since.closes.get(s), points = close && close.day > stored.at(-1)!.day ? [...stored, { ...close, at: null }] : stored, now = since.after(s, points.at(-1)!.day);
    return now && (now.next || period !== 'today') ? [[s, [...points, { day: now.day, close: formatDecimal(now.price), at: now.at }]]] : [];
  });
  const day = got.reduce((last, [, points]) => (points.at(-1)!.day > last ? points.at(-1)!.day : last), ''), live = got.filter(([, points]) => points.at(-1)!.day === day);
  return live.length * 2 > known.length ? new Map([...own, ...live]) : own;
}

interface Look { asOf: string; version: string; /** Of the whole list, with those that have no price. */ size: { shares: number; coins: number }; names: DiscoverName[]; spans: { shares: string[]; coins: string[] }; lines: ReadonlyMap<string, Line> }
/**
 * Null while there is no universe or no price. A name with no close at all is left out: there is no figure to show for it.
 * One without the period's first or last day shows its own last move, with the day it is of, and is never among the movers.
 */
async function look(db: D1Database, accountId: string, period: Period, now: string, newest?: (symbols: string[], version: string) => Promise<Since>): Promise<Look | null> {
  const { results: rows } = await db.prepare(
    `SELECT u.symbol, u.name, u.grp, u.sector, u.universe_version AS version,
       (SELECT c.action FROM calls c WHERE c.account_id = ?1 AND c.symbol = u.symbol ORDER BY c.created_at DESC LIMIT 1) AS call,
       EXISTS (SELECT 1 FROM watchlist_items w WHERE w.account_id = ?1 AND w.symbol = u.symbol) AS pinned,
       EXISTS (SELECT 1 FROM json_each((SELECT s.positions_json FROM equity_snapshots s WHERE s.account_id = ?1 ORDER BY s.taken_at DESC LIMIT 1)) p WHERE p.value ->> 'symbol' = u.symbol) AS held
     FROM universe_members u WHERE u.valid_to IS NULL ORDER BY u.rank, u.symbol`,
  ).bind(accountId).all<Row>();
  const today = now.slice(0, 10);
  // Ten days more than the period, for a start that falls in a long weekend.
  const bars = (await barsAsOf(db, rows.map(r => r.symbol), daysBefore(today, BACK[period] + 10), today, now)).filter(b => b.fetchedAt >= finalAt(b));
  if (!bars.length) return null;

  let own: ReadonlyMap<string, Point[]> = new Map([...grouped(bars, b => b.symbol)].map(([s, all]) => [s, all.map(b => ({ day: b.sessionDate, close: b.close, at: null }))]));
  const since = await newest?.(rows.map(r => r.symbol), rows[0]!.version), kinds = [false, true].map(coins => rows.map(r => r.symbol).filter(s => s.includes('/') === coins)) as [string[], string[]];
  if (since) for (const symbols of kinds) own = withNow(own, symbols, since, period);
  const [shares, coins] = kinds.map(symbols => span(symbols.flatMap(s => own.get(s) ?? []), period)) as [string[], string[]], spans = { shares, coins };
  const lines = new Map<string, Line>();
  const names = rows.flatMap((r): DiscoverName[] => {
    const coin = r.grp === 'crypto';
    const days = coin ? spans.coins : spans.shares;
    const all = own.get(r.symbol);
    if (!all) return [];
    const from = (all.at(-1)!.day === days.at(-1) ? days : span(all, period))[0]!, used = all.filter(p => p.day >= from), last = used.at(-1)!;
    const line = { days: used.map(p => p.day), closes: used.map(p => parseDecimal(p.close)), whole: used[0]!.day === days[0] && last.day === days.at(-1) && days.length > 1 };
    lines.set(r.symbol, line);
    return [{
      symbol: r.symbol, sub: coin ? `${r.name} · Crypto` : r.name, logo: null, name: r.name,
      price: last.close, priced_on: last.day, priced_at: last.at, change_bps: bpsBetween(line.closes[0]!, line.closes.at(-1)!),
      group: r.grp, sector: r.sector, trend: used.map(p => p.close), call: r.call, held: r.held === 1, pinned: r.pinned === 1,
    }];
  });
  const asOf = names.some(n => n.priced_at !== null) ? now : bars.reduce((last, b) => (b.fetchedAt > last ? b.fetchedAt : last), '');
  return { asOf, version: rows[0]!.version, size: { shares: rows.filter(r => r.grp !== 'crypto').length, coins: rows.filter(r => r.grp === 'crypto').length }, names, spans, lines };
}

/** Whenever coins are listed that CoinGecko's market values chose (DAT-043, ADR-019). */
const creditOf = (version: string, names: readonly DiscoverName[]): Discover['credit'] => (rankedBy(version) === 'market_value' && names.some(n => n.group === 'crypto') ? COINGECKO : null);

export async function discoverAsOf(db: D1Database, accountId: string, period: Period, now: string, newest?: (symbols: string[], version: string) => Promise<Since>): Promise<Pick<Discover, 'as_of' | 'sectors' | 'names' | 'movers' | 'credit' | 'ranked_by'> | null> {
  const found = await look(db, accountId, period, now, newest);
  if (!found) return null;
  const { asOf, version, names, spans, lines } = found, ranked = rankedBy(version);
  return {
    as_of: asOf,
    ranked_by: ranked,
    credit: creditOf(version, names),
    sectors: sectorsOf(names, lines, spans.shares), names,
    movers: names.filter(n => lines.get(n.symbol)!.whole && n.change_bps !== 0).sort((a, b) => Math.abs(b.change_bps) - Math.abs(a.change_bps) || (a.symbol < b.symbol ? -1 : 1)).slice(0, MOVERS).map(n => n.symbol),
  };
}

/**
 * Screen 29 (APP-229): shares and coins apart, from the largest rise to the largest fall, between two closes that are named. A name without one of
 * the two closes is counted and not ranked.
 */
export async function moversAsOf(db: D1Database, accountId: string, period: Period, now: string): Promise<Pick<Movers, 'as_of' | 'shares' | 'coins' | 'credit'> | null> {
  const found = await look(db, accountId, period, now);
  if (!found) return null;
  const { asOf, version, names, spans, lines, size } = found;
  const part = (kind: 'shares' | 'coins'): Movers['shares'] => {
    const days = spans[kind], ranked = names.filter(n => (n.group === 'crypto') === (kind === 'coins') && lines.get(n.symbol)!.whole);
    return days.length < 2 ? null : {
      from: days[0]!, to: days.at(-1)!, left_out: size[kind] - ranked.length,
      names: ranked.sort((a, b) => b.change_bps - a.change_bps || (a.symbol < b.symbol ? -1 : 1)).map(({ symbol, sub, logo, name, price, change_bps, held, pinned }) => ({ symbol, sub, logo, name, price, change_bps, held, pinned })),
    };
  };
  return { as_of: asOf, shares: part('shares'), coins: part('coins'), credit: creditOf(version, names) };
}

/** The market's days in the period, from the close it starts at. */
function span(points: readonly Point[], period: Period): string[] {
  const days = [...new Set(points.map(p => p.day))].sort();
  if (period === 'today') return days.slice(-2);
  const start = days.length ? daysBefore(days.at(-1)!, BACK[period]) : '';
  return days.slice(Math.max(0, days.filter(d => d <= start).length - 1));
}

/** Every share of a sector weighs the same. The line starts at 100. Only shares with every day count, so none jumps in or out. */
function sectorsOf(names: readonly DiscoverName[], lines: ReadonlyMap<string, Line>, days: readonly string[]): Discover['sectors'] {
  const whole = names.filter(n => n.group !== 'crypto' && n.sector !== null && lines.get(n.symbol)!.whole && lines.get(n.symbol)!.days.length === days.length);
  return [...grouped(whole, n => n.sector!)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, members]) => {
    const index = days.map((_, k) => members.reduce((sum, n) => { const { closes } = lines.get(n.symbol)!; return sum + (closes[k]! * 100n * ONE) / closes[0]!; }, 0n) / BigInt(members.length));
    return { name, change_bps: bpsBetween(index[0]!, index.at(-1)!), trend: index.map(formatDecimal) };
  });
}
