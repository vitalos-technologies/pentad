// Whose data may be sent to the model. Sending it to Anthropic is passing it to a third party, and not every provider's
// terms allow that. This is the one place that decides, and both sheets are built through it.
import type { Env } from '../env.ts';
import type { NameRows } from './build.ts';

export type DataSource = 'sec' | 'alpaca' | 'coingecko' | 'finnhub';

/** Each with the reason: the terms allow it, or the Owner has decided it. A live run uses these and no others. */
export const CONFIRMED: Partial<Record<DataSource, string>> = {
  sec: 'Company filings on EDGAR are public.',
  // docs/reports/provider-terms.md, question 4. It holds for one person's own use and for nothing beside it.
  alpaca: "The Owner's decision of 29 and 30 Dec 2026, with Alpaca's clear answer still open: prices and news, for the Owner's own use only.",
};

/**
 * For building and tests, where the fake answers and nothing leaves the Worker: also CoinGecko, whose
 * terms are still being asked about. Finnhub is in neither list: its terms allow personal use only and forbid
 * passing its data, or anything made from it, to a third party without written approval.
 */
export const WHILE_BUILDING: ReadonlySet<DataSource> = new Set(['sec', 'alpaca', 'coingecko']);

export const mayGoToTheModel = (data: Env['DATA_SOURCE']): ReadonlySet<DataSource> =>
  data === 'demo' || data === 'recorded' ? WHILE_BUILDING : new Set(Object.keys(CONFIRMED) as DataSource[]);

/** The rows of one name that may be used. Everything else is gone before a sheet is begun. */
export function permitted(n: NameRows, may: ReadonlySet<DataSource>): NameRows {
  const only = <T>(source: DataSource, rows: readonly T[]): readonly T[] => (may.has(source) ? rows : []);
  return {
    symbol: n.symbol, asset_class: n.asset_class, name_source: n.name_source,
    // A name from a source that is not allowed, or not known, stays home too; the ticker says which company it is.
    name: n.name_source !== null && (n.name_source === 'symbol' || may.has(n.name_source)) ? n.name : n.symbol.split('/')[0]!,
    news: n.news.filter(r => (may as ReadonlySet<string>).has(r.provider)),
    facts: only('sec', n.facts), filings: only('sec', n.filings), events: may.has('sec') ? n.events : null,
    earnings: only('finnhub', n.earnings), surprises: only('finnhub', n.surprises), recs: only('finnhub', n.recs),
    coin: only('coingecko', n.coin),
  };
}
