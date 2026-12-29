// The one place the pipeline reads stored prices (DBS-003): only rows fetched by the run's `asOf`, up to its session.
import { parseDecimal } from '@pentad/core/decimal';
import { closesAsOf, type ClosesAsOf } from '@pentad/core/indicators';

/** Names a query. D1 takes 100 values at most, and one answer has to stay small in memory. */
export const NAMES_A_QUERY = 25;

/** Each name's closes, or the reason they cannot be used: one bad row never stops the others. */
export async function closesOf(db: D1Database, symbols: readonly string[], session: string, asOf: string): Promise<Map<string, ClosesAsOf | Error>> {
  const out = new Map<string, ClosesAsOf | Error>();
  // The same form as every stored time, so that the database can compare them as text.
  const limit = new Date(asOf).toISOString();
  for (let k = 0; k < symbols.length; k += NAMES_A_QUERY) {
    const names = symbols.slice(k, k + NAMES_A_QUERY);
    const { results } = await db.prepare(
      `SELECT symbol, session_date, close, fetched_at FROM bars_daily AS b
       WHERE symbol IN (${names.map(() => '?').join(', ')}) AND session_date <= ? AND fetched_at =
         (SELECT MAX(fetched_at) FROM bars_daily WHERE symbol = b.symbol AND session_date = b.session_date AND fetched_at <= ?)`,
    ).bind(...names, session, limit).all<{ symbol: string; session_date: string; close: string; fetched_at: string }>();
    const rows = new Map<string, typeof results>(names.map(n => [n, []]));
    for (const r of results) rows.get(r.symbol)!.push(r);
    for (const [symbol, own] of rows) {
      try {
        out.set(symbol, closesAsOf(own.map(r => ({ sessionDate: r.session_date, close: parseDecimal(r.close), fetchedAt: r.fetched_at })), session, asOf));
      } catch (error) {
        out.set(symbol, error instanceof Error ? error : new Error('unreadable'));
      }
    }
  }
  return out;
}
