// Everything the two research sheets need, read for a group of names as of a moment (DBS-003). Ask for about 25 at a time.
import type { AssetClass } from '@pentad/core/indicators';
import { instant } from '../storage/asof.ts';
import { newsAsOf } from '../storage/news.ts';
import type { CoinRow, EarningsRow, FilingRow, NameRows, RecsRow } from './build.ts';
import type { FactRow } from './facts.ts';

export interface ResearchName { symbol: string; name: string; assetClass: AssetClass; marketCapUsd: number | null }

/** Today's members, and the held names that have left, as the run's London date sees them. */
export async function namesOn(db: D1Database, londonDate: string, held: readonly string[]): Promise<ResearchName[]> {
  const { results } = await db.prepare(
    `SELECT symbol, name, asset_class AS assetClass, market_cap_usd AS marketCapUsd, MAX(valid_from) FROM universe_members
     WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1 OR symbol IN (SELECT value FROM json_each(?2))) GROUP BY symbol ORDER BY symbol`,
  ).bind(londonDate, JSON.stringify(held)).all<ResearchName>();
  return results.map(({ symbol, name, assetClass, marketCapUsd }) => ({ symbol, name, assetClass, marketCapUsd }));
}

const DAY = 86_400_000;
const before = (asOf: string, days: number): string => new Date(Date.parse(asOf) - days * DAY).toISOString();

export async function rowsAsOf(db: D1Database, names: readonly ResearchName[], asOf: string): Promise<NameRows[]> {
  const at = instant(asOf), symbols = JSON.stringify(names.map(n => n.symbol));
  const read = async <T>(sql: string, ...more: string[]): Promise<(T & { symbol: string })[]> =>
    (await db.prepare(sql).bind(symbols, at, ...more).all<T & { symbol: string }>()).results;
  const known = 'symbol IN (SELECT value FROM json_each(?1)) AND fetched_at <= ?2';
  const [news, facts, filings, earnings, recs, coin] = await Promise.all([
    newsAsOf(db, names.map(n => n.symbol), before(at, 30), at),
    read<FactRow>(`SELECT symbol, fact_key, unit, value, period_start, period_end, form, filed_at, fetched_at FROM company_facts WHERE ${known} AND period_end >= ?3`, before(at, 1100).slice(0, 10)),
    read<FilingRow>(`SELECT symbol, form, filed_at, title, accession, fetched_at FROM sec_filings WHERE ${known} AND fetched_at >= ?3`, before(at, 8)),
    read<EarningsRow>(`SELECT symbol, event_date, eps_estimate, eps_actual, fetched_at FROM earnings_events WHERE ${known} AND event_date >= ?3`, before(at, 460).slice(0, 10)),
    read<RecsRow>(`SELECT symbol, period, strong_buy, buy, hold, sell, strong_sell, fetched_at FROM analyst_recs WHERE ${known} AND period >= ?3`, before(at, 100).slice(0, 10)),
    read<CoinRow>(`SELECT symbol, market_cap_usd, circulating_supply, change_7d_pct, change_30d_pct, fetched_at FROM coin_stats WHERE ${known} AND fetched_at >= ?3`, before(at, 3)),
  ]);
  const of = <T extends { symbol: string }>(rows: readonly T[], symbol: string): T[] => rows.filter(r => r.symbol === symbol);
  return names.map(n => ({
    symbol: n.symbol, name: n.name, asset_class: n.assetClass, facts: of(facts, n.symbol), filings: of(filings, n.symbol), earnings: of(earnings, n.symbol), recs: of(recs, n.symbol), coin: of(coin, n.symbol),
    news: of(news, n.symbol).map(r => ({ provider: r.provider, kind: r.kind, headline: r.headline, summary: r.summary, source: r.source, published_at: r.publishedAt, headline_key: r.headlineKey, fetched_at: r.fetchedAt })),
  }));
}
