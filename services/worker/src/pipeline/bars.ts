// Stored prices as the rules want them: each name's closes up to its session, as of the run.
import { parseDecimal } from '@pentad/core/decimal';
import { closesAsOf, type ClosesAsOf } from '@pentad/core/indicators';
import { barsAsOf, type StoredBar } from '../storage/bars.ts';

/** Names a query: 700 days of 25 names is about 3 MB, and a Worker has 128. */
const NAMES_A_QUERY = 25;
/** All the history there is: how many weeks an average has risen is counted from it. */
const START = '1970-01-01';

/** Each name's closes, or the reason they cannot be used: one bad row never stops the others. */
export async function closesOf(db: D1Database, symbols: readonly string[], session: string, asOf: string): Promise<Map<string, ClosesAsOf | Error>> {
  const out = new Map<string, ClosesAsOf | Error>();
  for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
    const names = symbols.slice(k, k + NAMES_A_QUERY);
    const rows = new Map<string, StoredBar[]>(names.map(n => [n, []]));
    for (const b of await barsAsOf(db, names, START, session, asOf)) {
      rows.get(b.symbol)!.push(b);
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
