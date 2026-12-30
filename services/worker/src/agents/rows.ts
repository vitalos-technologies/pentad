// Everything the two research sheets need, read for a group of names as of a moment (DBS-003). Ask for about 25 at a time.
import trading from '../../../../config/trading.json' with { type: 'json' };
import type { EventsKnown } from '@pentad/core/events';
import { tradingRules } from '@pentad/core/rules';
import { instant } from '../storage/asof.ts';
import { newsAsOf } from '../storage/news.ts';
import { coinFiguresAsOf, eventFilingsAsOf, factsAsOf, filingsAsOf, nextEarningsAsOf, recommendationsAsOf } from '../storage/company.ts';
import type { Member } from '../storage/members.ts';
import type { NameRows } from './build.ts';

/** Facts from filings. Anything else in the same table, such as Finnhub's earnings per share, is not SEC's. */
const SEC_TAXONOMIES = new Set(['us-gaap', 'ifrs-full']);

const DAY = 86_400_000;
const before = (asOf: string, days: number): string => new Date(Date.parse(asOf) - days * DAY).toISOString();

/** The longest an event stands, and a day for the London date. */
const EVENT_DAYS = Math.max(...Object.values(tradingRules(trading).events.days)) + 1;
/** What is stored of each share's 8-Ks that can still stand. A name that is missing was never read whole. */
export const eventsAsOf = (db: D1Database, symbols: readonly string[], asOf: string): Promise<ReadonlyMap<string, EventsKnown>> => eventFilingsAsOf(db, symbols, before(asOf, EVENT_DAYS), asOf);

export async function rowsAsOf(db: D1Database, names: readonly Member[], asOf: string): Promise<NameRows[]> {
  const at = instant(asOf), symbols = names.map(n => n.symbol);
  const [events, news, facts, filings, earnings, recs, coins] = await Promise.all([
    eventsAsOf(db, symbols, at), newsAsOf(db, symbols, before(at, 30), at), factsAsOf(db, names.filter(n => n.assetClass === 'us_equity').map(n => n.symbol), at), filingsAsOf(db, symbols, before(at, 14), at),
    nextEarningsAsOf(db, symbols, at.slice(0, 10), at), recommendationsAsOf(db, symbols, at), coinFiguresAsOf(db, symbols, at),
  ]);
  const of = <T extends { symbol: string }>(rows: readonly T[], symbol: string): T[] => rows.filter(r => r.symbol === symbol);
  return names.map(({ symbol, name, assetClass, nameSource }) => {
    const known = of(facts, symbol), reported = known.filter(f => f.key === 'eps_reported');
    return {
      symbol, name, name_source: nameSource, asset_class: assetClass,
      facts: known.filter(f => SEC_TAXONOMIES.has(f.taxonomy)).map(f => ({ fact_key: f.key, unit: f.unit, value: f.value, period_start: f.periodStart, period_end: f.periodEnd, form: f.form, filed_at: f.filedAt, fetched_at: f.fetchedAt })),
      surprises: reported.map(r => {
        const expected = known.find(f => f.key === 'eps_expected' && f.periodEnd === r.periodEnd && f.unit === r.unit);
        return { period_end: r.periodEnd, eps_actual: r.value, eps_estimate: expected?.value ?? null, fetched_at: r.fetchedAt };
      }),
      filings: of(filings, symbol).map(f => ({ form: f.form, filed_at: f.filedAt, title: null, accession: f.accession, fetched_at: f.fetchedAt })),
      events: events.get(symbol) ?? null,
      earnings: of(earnings, symbol).map(e => ({ event_date: e.date, eps_actual: e.epsActual, fetched_at: e.fetchedAt })),
      recs: of(recs, symbol).map(r => ({ period: r.period, strong_buy: r.strongBuy, buy: r.buy, hold: r.hold, sell: r.sell, strong_sell: r.strongSell, fetched_at: r.fetchedAt })),
      coin: of(coins, symbol).map(c => ({ market_cap_usd: c.marketCapUsd, circulating_supply: c.supply, change_7d_pct: c.change7d, change_30d_pct: c.change30d, fetched_at: c.fetchedAt })),
      news: of(news, symbol).map(n => ({ provider: n.provider, provider_id: n.providerId, kind: n.kind, headline: n.headline, summary: n.summary, source: n.source, published_at: n.publishedAt, fetched_at: n.fetchedAt })),
    };
  });
}
