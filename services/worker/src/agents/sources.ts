// Whose data may be sent to the model. Sending it to Anthropic is passing it to a third party, and not every provider's
// terms allow that. This is the one place that decides, and both sheets are built through it.
import type { Env } from '../env.ts';
import type { NameRows } from './build.ts';

type Provider = 'sec' | 'alpaca' | 'coingecko' | 'finnhub';
/** A provider's figures, and by themselves its news and the names it gives companies: a provider can be allowed for the one and not for the other. */
export type DataSource = Provider | `news:${Provider}` | `name:${Provider}`;

/** Each with the reason: the terms allow it, or the Owner has decided it. A live run uses these and no others. */
export const CONFIRMED: Partial<Record<DataSource, string>> = {
  sec: 'Company filings on EDGAR are public.',
  // docs/reports/provider-terms.md, question 4. It holds for one person's own use and for nothing beside it.
  // Its news and its names of companies are not on this list and stay out of the model, whatever `WITHOUT_NEWS` says.
  alpaca: "Figures worked out from its prices, for the Owner's own use.",
};

/**
 * For building and tests, where the fake answers and nothing leaves the Worker: also CoinGecko, whose
 * terms are still being asked about, and invented stories and names that pass for Alpaca's. Finnhub is in neither list: its terms allow personal use only and forbid
 * passing its data, or anything made from it, to a third party without written approval.
 */
export const WHILE_BUILDING: ReadonlySet<DataSource> = new Set(['sec', 'alpaca', 'news:alpaca', 'name:alpaca', 'coingecko']);

export const mayGoToTheModel = (data: Env['DATA_SOURCE']): ReadonlySet<DataSource> =>
  data === 'demo' || data === 'recorded' ? WHILE_BUILDING : new Set(Object.keys(CONFIRMED) as DataSource[]);

/** What a model calls a name: by the ticker, unless whoever gave its name may be read. For every sheet, the engine's too. */
export const nameFor = ({ symbol, name, source }: { symbol: string; name: string; source: string | null }, may: ReadonlySet<DataSource>): string =>
  (source === 'symbol' || (source !== null && (may as ReadonlySet<string>).has(`name:${source}`)) ? name : symbol.split('/')[0]!);

/** The rows of one name that may be used. Everything else is gone before a sheet is begun. */
export function permitted(n: NameRows, may: ReadonlySet<DataSource>): NameRows {
  const only = <T>(source: DataSource, rows: readonly T[]): readonly T[] => (may.has(source) ? rows : []);
  return {
    symbol: n.symbol, asset_class: n.asset_class, name_source: n.name_source,
    // A name from a source that is not allowed, or not known, stays home too; the ticker says which company it is.
    name: nameFor({ symbol: n.symbol, name: n.name, source: n.name_source }, may),
    news: n.news.filter(r => (may as ReadonlySet<string>).has(`news:${r.provider}`)),
    facts: only('sec', n.facts), filings: only('sec', n.filings), events: may.has('sec') ? n.events : null,
    earnings: only('finnhub', n.earnings), surprises: only('finnhub', n.surprises), recs: only('finnhub', n.recs),
    coin: only('coingecko', n.coin),
  };
}
