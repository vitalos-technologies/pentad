// Whose data may be sent to the model. Sending it to Anthropic is passing it to a third party, and not every provider's
// terms allow that. This is the one place that decides, and both sheets are built through it.
import type { NameRows } from './build.ts';

export type DataSource = 'sec' | 'alpaca' | 'coingecko' | 'finnhub';

/**
 * Finnhub is not here: its terms allow personal use only and forbid passing its data, or anything made from it, to a third
 * party without written approval. It goes on this list only when the Owner has that approval in writing.
 * NOT CONFIRMED YET: 'alpaca' (its news is Benzinga's) and 'coingecko' are here for building and tests only. Before live
 * data goes to the model, each needs its terms read and found to allow it, or comes off.
 */
export const MAY_GO_TO_THE_MODEL: ReadonlySet<DataSource> = new Set(['sec', 'alpaca', 'coingecko']);

/** The rows of one name that may be used. Everything else is gone before a sheet is begun. */
export function permitted(n: NameRows, may: ReadonlySet<DataSource>): NameRows {
  const only = <T>(source: DataSource, rows: readonly T[]): readonly T[] => (may.has(source) ? rows : []);
  return {
    symbol: n.symbol, asset_class: n.asset_class, name_source: n.name_source,
    // A name from a source that is not allowed stays home too; the ticker says which company it is.
    name: may.has(n.name_source) ? n.name : n.symbol,
    news: n.news.filter(r => (may as ReadonlySet<string>).has(r.provider)),
    facts: only('sec', n.facts), filings: only('sec', n.filings),
    earnings: only('finnhub', n.earnings), surprises: only('finnhub', n.surprises), recs: only('finnhub', n.recs),
    coin: only('coingecko', n.coin),
  };
}
