// Everything the two research sheets need, read for a group of names as of a moment (DBS-003). Ask for about 25 at a time.
import type { AssetClass } from '@pentad/core/indicators';
import { instant } from '../storage/asof.ts';
import { newsAsOf } from '../storage/news.ts';
import { coinFiguresAsOf, factsAsOf, filingsAsOf, nextEarningsAsOf, recommendationsAsOf } from '../storage/company.ts';
import type { NameRows } from './build.ts';

export interface ResearchName { symbol: string; name: string; assetClass: AssetClass; marketCapUsd: number | null }

/** Today's members, and the held names that have left, as the run's London date sees them. */
export async function namesOn(db: D1Database, londonDate: string, held: readonly string[]): Promise<ResearchName[]> {
  const { results } = await db.prepare(
    `SELECT symbol, name, asset_class AS assetClass, market_cap_usd AS marketCapUsd, MAX(valid_from) FROM universe_members
     WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1 OR symbol IN (SELECT value FROM json_each(?2))) GROUP BY symbol ORDER BY symbol`,
  ).bind(londonDate, JSON.stringify(held)).all<ResearchName>();
  return results.map(({ symbol, name, assetClass, marketCapUsd }) => ({ symbol, name, assetClass, marketCapUsd }));
}

/** Facts from filings. Anything else in the same table, such as Finnhub's earnings per share, is not SEC's. */
const SEC_TAXONOMIES = new Set(['us-gaap', 'ifrs-full']);

const DAY = 86_400_000;
const before = (asOf: string, days: number): string => new Date(Date.parse(asOf) - days * DAY).toISOString();

export async function rowsAsOf(db: D1Database, names: readonly ResearchName[], asOf: string): Promise<NameRows[]> {
  const at = instant(asOf), symbols = names.map(n => n.symbol);
  const [news, facts, filings, earnings, recs, coins] = await Promise.all([
    newsAsOf(db, symbols, before(at, 30), at), factsAsOf(db, names.filter(n => n.assetClass === 'us_equity').map(n => n.symbol), at), filingsAsOf(db, symbols, before(at, 14), at),
    nextEarningsAsOf(db, symbols, at.slice(0, 10), at), recommendationsAsOf(db, symbols, at), coinFiguresAsOf(db, symbols, at),
  ]);
  const of = <T extends { symbol: string }>(rows: readonly T[], symbol: string): T[] => rows.filter(r => r.symbol === symbol);
  return names.map(({ symbol, name, assetClass }) => {
    const known = of(facts, symbol), reported = known.filter(f => f.key === 'eps_reported');
    return {
      symbol, name, asset_class: assetClass,
      // The universe takes a share's name from Finnhub's profile and a coin's from CoinGecko.
      name_source: assetClass === 'crypto' ? 'coingecko' : 'finnhub',
      facts: known.filter(f => SEC_TAXONOMIES.has(f.taxonomy)).map(f => ({ fact_key: f.key, unit: f.unit, value: f.value, period_start: f.periodStart, period_end: f.periodEnd, form: f.form, filed_at: f.filedAt, fetched_at: f.fetchedAt })),
      surprises: reported.map(r => {
        const expected = known.find(f => f.key === 'eps_expected' && f.periodEnd === r.periodEnd && f.unit === r.unit);
        return { period_end: r.periodEnd, eps_actual: r.value, eps_estimate: expected?.value ?? null, fetched_at: r.fetchedAt };
      }),
      filings: of(filings, symbol).map(f => ({ form: f.form, filed_at: f.filedAt, title: null, accession: f.accession, fetched_at: f.fetchedAt })),
      earnings: of(earnings, symbol).map(e => ({ event_date: e.date, eps_actual: e.epsActual, fetched_at: e.fetchedAt })),
      recs: of(recs, symbol).map(r => ({ period: r.period, strong_buy: r.strongBuy, buy: r.buy, hold: r.hold, sell: r.sell, strong_sell: r.strongSell, fetched_at: r.fetchedAt })),
      coin: of(coins, symbol).map(c => ({ market_cap_usd: c.marketCapUsd, circulating_supply: c.supply, change_7d_pct: c.change7d, change_30d_pct: c.change30d, fetched_at: c.fetchedAt })),
      news: of(news, symbol).map(n => ({ provider: n.provider, provider_id: n.providerId, kind: n.kind, headline: n.headline, summary: n.summary, source: n.source, published_at: n.publishedAt, headline_key: n.headlineKey, fetched_at: n.fetchedAt })),
    };
  });
}
