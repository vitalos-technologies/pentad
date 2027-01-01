// The universe as a run saw it (ENG-004, DBS-003).
import type { AssetClass } from '@pentad/core/indicators';

export interface Member {
  symbol: string;
  /** The company's or coin's name, for the fact sheet and the screens. */
  name: string;
  /** Who gave the name. Null on rows from before this was kept. */
  nameSource: 'alpaca' | 'finnhub' | 'symbol' | null;
  assetClass: AssetClass;
  /** At the last rebuild, in whole dollars. Null when no source gave one. */
  marketCapUsd: number | null;
  /** In its own group, from 1. */
  rank: number;
  /** Decimal text. A null price step means the share rule in config/trading.json. */
  qtyStep: string;
  priceStep: string | null;
}

/**
 * The members of one version, and any of `alsoNamed` that were members before it, with the last row they had. By symbol,
 * each once. A run keeps its version, so a second build on the same day changes nothing that the run reads again.
 */
export async function membersOfVersion(db: D1Database, version: string, alsoNamed: readonly string[]): Promise<Member[]> {
  const { results } = await db.prepare(
    `WITH opened AS (SELECT MIN(rowid) AS first FROM universe_members WHERE universe_version = ?1)
     SELECT symbol, name, nameSource, assetClass, marketCapUsd, rank, qtyStep, priceStep FROM (
       SELECT symbol, name, name_source AS nameSource, asset_class AS assetClass, market_cap_usd AS marketCapUsd, rank, qty_step AS qtyStep, price_step AS priceStep,
         ROW_NUMBER() OVER (PARTITION BY symbol ORDER BY universe_version = ?1 DESC, IIF(universe_version = ?1, -m.rowid, m.rowid) DESC) AS pick
       FROM universe_members m, opened WHERE universe_version = ?1 OR (m.rowid < opened.first AND symbol IN (SELECT value FROM json_each(?2))))
     WHERE pick = 1 ORDER BY symbol`,
  ).bind(version, JSON.stringify(alsoNamed)).all<Member>();
  return results;
}

/** For a screen, inside its own query: the newest name stored for the symbol in that column. */
export const nameOf = (column: string): string => `(SELECT u.name FROM universe_members u WHERE u.symbol = ${column} ORDER BY u.rowid DESC LIMIT 1)`;
/** The same way: how many names the version in that column has. */
export const countOf = (column: string): string => `(SELECT COUNT(DISTINCT u.symbol) FROM universe_members u WHERE u.universe_version = ${column})`;

/** How a name of the list in force on that London day trades, as Alpaca said when the list was built. Null for one that is not in it. */
export const tradingTerms = (db: D1Database, symbol: string, londonDate: string): Promise<{ assetClass: AssetClass; fractionable: number; qtyStep: string; priceStep: string | null } | null> =>
  db.prepare('SELECT asset_class AS assetClass, fractionable, qty_step AS qtyStep, price_step AS priceStep FROM universe_members WHERE symbol = ?1 AND valid_from <= ?2 AND (valid_to IS NULL OR valid_to > ?2) ORDER BY valid_from DESC, rowid DESC LIMIT 1').bind(symbol, londonDate).first();

/** The newest name and sector stored for each symbol. */
export async function aboutOf(db: D1Database, symbols: readonly string[]): Promise<Map<string, { name: string | null; sector: string | null }>> {
  if (!symbols.length) return new Map();
  const { results } = await db.prepare(`SELECT h.value AS symbol, ${nameOf('h.value')} AS name, (SELECT u.sector FROM universe_members u WHERE u.symbol = h.value AND u.sector IS NOT NULL ORDER BY u.rowid DESC LIMIT 1) AS sector FROM json_each(?) h`)
    .bind(JSON.stringify(symbols)).all<{ symbol: string; name: string | null; sector: string | null }>();
  return new Map(results.map(r => [r.symbol, r]));
}
