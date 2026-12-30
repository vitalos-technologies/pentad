// Screen 05 from what is stored: every name in the universe, its sectors and the largest moves (APP-106). Prices are the
// closes of days that are over, so opening the screen costs no provider call.
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import type { Discover, DiscoverName, Period } from '@pentad/shared/schemas';
import { COINGECKO } from '@pentad/shared/credits';
import { rankedBy } from './universe.ts';
import { barsAsOf, finalAt, type StoredBar } from './bars.ts';

const MOVERS = 5;
/** How far back a period starts. Today starts at the close before. */
const BACK: Record<Period, number> = { today: 1, week: 7, month: 30 };
const DAY = 86_400_000;
const daysBefore = (day: string, n: number): string => new Date(Date.parse(day) - n * DAY).toISOString().slice(0, 10);
const bpsBetween = (from: bigint, to: bigint): number => Math.round((Number(to - from) / Number(from)) * 10_000);

interface Row { symbol: string; name: string; grp: 'us' | 'global' | 'crypto'; sector: string | null; version: string; call: 'buy' | 'hold' | 'sell' | null; pinned: number; held: number }
interface Line { days: string[]; closes: bigint[]; /** The last day is the market's last and the first is where the period starts. */ whole: boolean }

function grouped<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) { const key = keyOf(item), group = groups.get(key); if (group) group.push(item); else groups.set(key, [item]); }
  return groups;
}

/**
 * Null while there is no universe or no price. A name with no close at all is left out: there is no figure to show for it.
 * One without the period's first or last day shows what it has and is never among the movers.
 */
export async function discoverAsOf(db: D1Database, accountId: string, period: Period, now: string): Promise<Pick<Discover, 'as_of' | 'sectors' | 'names' | 'movers' | 'credit' | 'ranked_by'> | null> {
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

  const own = grouped(bars, b => b.symbol);
  const spans = { shares: span(bars.filter(b => !b.symbol.includes('/')), period), coins: span(bars.filter(b => b.symbol.includes('/')), period) };
  const lines = new Map<string, Line>();
  const names = rows.flatMap((r): DiscoverName[] => {
    const coin = r.grp === 'crypto';
    const days = coin ? spans.coins : spans.shares;
    const all = own.get(r.symbol);
    if (!all) return [];
    const within = all.filter(b => b.sessionDate >= days[0]!);
    // A name whose last close is older than the period still shows it.
    const used = within.length ? within : all.slice(-1);
    const line = { days: used.map(b => b.sessionDate), closes: used.map(b => parseDecimal(b.close)), whole: used[0]!.sessionDate === days[0] && used.at(-1)!.sessionDate === days.at(-1) && days.length > 1 };
    lines.set(r.symbol, line);
    return [{
      symbol: r.symbol, sub: coin ? `${r.name} · Crypto` : r.name, logo: null, name: r.name,
      price: used.at(-1)!.close, priced_on: used.at(-1)!.sessionDate, change_bps: bpsBetween(line.closes[0]!, line.closes.at(-1)!),
      group: coin ? 'crypto' : 'us', sector: r.sector, trend: used.map(b => b.close), call: r.call, held: r.held === 1, pinned: r.pinned === 1,
    }];
  });
  const ranked = rankedBy(rows[0]!.version);
  return {
    as_of: bars.reduce((last, b) => (b.fetchedAt > last ? b.fetchedAt : last), ''),
    ranked_by: ranked,
    // Whenever coins are listed that CoinGecko's market values chose and put in order (DAT-043, ADR-019).
    credit: ranked === 'market_value' && names.some(n => n.group === 'crypto') ? COINGECKO : null,
    sectors: sectorsOf(names, lines, spans.shares), names,
    movers: names.filter(n => lines.get(n.symbol)!.whole && n.change_bps !== 0).sort((a, b) => Math.abs(b.change_bps) - Math.abs(a.change_bps) || (a.symbol < b.symbol ? -1 : 1)).slice(0, MOVERS).map(n => n.symbol),
  };
}

/** The market's days in the period, from the close it starts at. */
function span(bars: readonly StoredBar[], period: Period): string[] {
  const days = [...new Set(bars.map(b => b.sessionDate))].sort();
  if (period === 'today') return days.slice(-2);
  const start = days.length ? daysBefore(days.at(-1)!, BACK[period]) : '';
  return days.slice(Math.max(0, days.filter(d => d <= start).length - 1));
}

/** Every share of a sector weighs the same. The line starts at 100. Only shares with every day count, so none jumps in or out. */
function sectorsOf(names: readonly DiscoverName[], lines: ReadonlyMap<string, Line>, days: readonly string[]): Discover['sectors'] {
  const whole = names.filter(n => n.group === 'us' && n.sector !== null && lines.get(n.symbol)!.whole && lines.get(n.symbol)!.days.length === days.length);
  return [...grouped(whole, n => n.sector!)].sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, members]) => {
    const index = days.map((_, k) => members.reduce((sum, n) => { const { closes } = lines.get(n.symbol)!; return sum + (closes[k]! * 100n * ONE) / closes[0]!; }, 0n) / BigInt(members.length));
    return { name, change_bps: bpsBetween(index[0]!, index.at(-1)!), trend: index.map(formatDecimal) };
  });
}
