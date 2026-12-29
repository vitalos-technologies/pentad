// Stored prices as the rules want them: each name's closes up to its session, as of the run.
import { parseDecimal } from '@pentad/core/decimal';
import { closesAsOf, type AssetClass, type ClosesAsOf } from '@pentad/core/indicators';
import { barsAsOf, finalAt, type StoredBar } from '../storage/bars.ts';

/** Names a query: 700 days of 25 names is about 3 MB, and a Worker has 128. */
const NAMES_A_QUERY = 25;
/** All the history there is: how many weeks an average has risen is counted from it. */
const START = '1970-01-01';

/** The end of each day asked about: working it out costs microseconds, and a replay asks for 100,000 bars. */
const ends = new Map<string, string>();

/**
 * Whether a bar holds the whole of its day. A bar can also be stored while its day is still running, and stays that way
 * when the next fetch fails: such a bar is no close, and without it the name is stale (DAT-005). On a short day a share's
 * bar is taken only from the usual closing time, which refuses a good bar at worst.
 */
export function isWholeDay(b: Pick<StoredBar, 'sessionDate' | 'fetchedAt' | 'source'>): boolean {
  const day = `${b.source} ${b.sessionDate}`;
  let end = ends.get(day);
  if (end === undefined) ends.set(day, end = finalAt(b));
  return b.fetchedAt >= end;
}

/** Each name's closes, or the reason they cannot be used: one bad row never stops the others. */
export async function closesOf(db: D1Database, symbols: readonly string[], assetClass: AssetClass, session: string, asOf: string): Promise<Map<string, ClosesAsOf | Error>> {
  const out = new Map<string, ClosesAsOf | Error>();
  for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
    const names = symbols.slice(k, k + NAMES_A_QUERY);
    const rows = new Map<string, StoredBar[]>(names.map(n => [n, []]));
    for (const b of await barsAsOf(db, names, START, session, asOf)) {
      if (isWholeDay(b)) rows.get(b.symbol)!.push(b);
    }
    for (const [symbol, own] of rows) {
      try {
        out.set(symbol, closesAsOf(own.map(b => ({ sessionDate: b.sessionDate, close: parseDecimal(b.close), fetchedAt: b.fetchedAt })), session, asOf));
      } catch (error) {
        out.set(symbol, error instanceof Error ? error : new Error('unreadable'));
      }
    }
  }
  return out;
}
