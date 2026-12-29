// The universe as it was on a day (ENG-004, DBS-003). The one reader of universe_members.
import type { AssetClass } from '@pentad/core/indicators';

export interface Member {
  symbol: string;
  assetClass: AssetClass;
  /** Decimal text. A null price step means the share rule in config/trading.json. */
  qtyStep: string;
  priceStep: string | null;
}

/**
 * The members on a London date, and any of `alsoNamed` that were members before it. By symbol, each once: a rebuild opens
 * a new row for every name, so a name has its row for that day, or else the last one it had.
 */
export async function membersOn(db: D1Database, londonDate: string, alsoNamed: readonly string[]): Promise<Member[]> {
  const { results } = await db.prepare(
    `SELECT symbol, assetClass, qtyStep, priceStep FROM (
       SELECT symbol, asset_class AS assetClass, qty_step AS qtyStep, price_step AS priceStep, (valid_to IS NULL OR valid_to > ?1) AS member,
         ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY valid_from DESC, id DESC) AS newest
       FROM universe_members WHERE valid_from <= ?1)
     WHERE newest = 1 AND (member OR symbol IN (SELECT value FROM json_each(?2))) ORDER BY symbol`,
  ).bind(londonDate, JSON.stringify(alsoNamed)).all<Member>();
  return results;
}
