// The universe as it was on a day (ENG-004, DBS-003).
import type { AssetClass } from '@pentad/core/indicators';

export interface Member { symbol: string; assetClass: AssetClass }

/** The members on a London date, and any of `alsoNamed` that were ever members. By symbol, each once. */
export async function membersOn(db: D1Database, londonDate: string, alsoNamed: readonly string[]): Promise<Member[]> {
  const { results } = await db.prepare(
    `SELECT symbol, asset_class AS assetClass FROM universe_members WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1)
     UNION SELECT symbol, asset_class FROM universe_members WHERE valid_from <= ?1 AND symbol IN (SELECT value FROM json_each(?2)) ORDER BY symbol`,
  ).bind(londonDate, JSON.stringify(alsoNamed)).all<Member>();
  return results;
}
