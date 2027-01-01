// One interface per need (DAT-001). The run and the rules see these and never a provider's own shapes, so a source can be
// changed without touching them. Prices and quantities are decimal text (docs/46-database.md section 1); dates are
// YYYY-MM-DD; times are UTC. Whatever could not be fetched is on the client's list of drops.

/** Where a row came from: its raw file and when that arrived. */
export interface Stored { rawId: string; fetchedAt: string }

/**
 * Rows that passed the checks, and how many did not (DAT-007). The ones that did not stay in their raw file only.
 * `complete` is false when part of the answer could not be had.
 */
export interface Batch<T> { rows: (T & Stored)[]; bad: number; complete: boolean }

export interface Bar { symbol: string; sessionDate: string; open: string; high: string; low: string; close: string; volume: string; source: 'sip' | 'iex' | 'alpaca_us' }
export interface Session { date: string; opensAt: string; closesAt: string }
/** Something that changes a name's past prices. */
export interface PriceChange {
  symbol: string; kind: string; exDate: string;
  /** Shares held after for each one before: 2 for a 2-for-1 split. Null when the kind has no such figure. */
  factor: number | null;
  /** For a split, as Alpaca gives them: shares after, and shares before. */
  rates?: readonly [string, string] | null;
  /** The provider's own name for the event. */
  id?: string | null;
  /** A cash dividend's money for each share. Null when it is no such event or the figure cannot be read. */
  amount?: string | null;
  /** ISO 4217. Null when the provider gave none: US dollars, or not known. */
  currency?: string | null;
  /** For kind `renamed`: what `symbol` is called from that day on. */
  to?: string;
}
/** `missing` are the names asked for that no usable bar came for. */
export type Bars = Batch<Bar> & { missing: string[] };
export interface Prices {
  /** `end` is a time, so the last 15 minutes can be left out. */
  shares(symbols: readonly string[], start: string, end: string, feed: 'sip' | 'iex'): Promise<Bars>;
  /** The bar of the day still running comes too when `end` reaches into it. */
  coins(symbols: readonly string[], start: string, end: string): Promise<Bars>;
  sessions(start: string, end: string): Promise<Batch<Session>>;
  changes(symbols: readonly string[], start: string, end: string): Promise<Batch<PriceChange>>;
}

export interface NewsItem {
  provider: string; providerId: string; kind: string; headline: string; summary: string | null; source: string | null; author: string | null;
  url: string; imageUrl: string | null; publishedAt: string; symbols: string[];
  /** When the provider last changed it, if it says. */
  updatedAt: string | null;
}
/** `known`: every name a story may be kept for, whoever was asked about. */
export interface News { since(symbols: readonly string[], start: string, end: string, known: readonly string[]): Promise<Batch<NewsItem>> }

export interface Filing { symbol: string; cik: string; accession: string; form: string; filedAt: string; period: string | null; title: string | null; url: string; /** An 8-K's item numbers, '4.02,9.01'. Null for another form, and when they could not be read: every 8-K has at least one. */ items?: string | null }
/** The form in which a company tells of an event: a foreign one that files 6-K gives no item numbers. */
export type EventForm = '8-K' | '6-K';
export interface Fact {
  symbol: string; key: string; taxonomy: string; tag: string; unit: string; value: string; periodStart: string | null; periodEnd: string;
  fiscalPeriod: string | null; form: string | null; filedAt: string; accession: string | null;
}
export interface FilingList extends Batch<Filing> {
  /** Null when the list does not say. */ files: EventForm | null;
  /** 8-Ks of the last 400 days that could not be read, so the list says less than it should. */ eventsLost: number;
  /** Which answer it was. Null when there was none. */ read: Stored | null;
}
export interface Facts {
  filings(symbol: string, cik: string): Promise<FilingList>;
  /** The facts of the report for `period`. `complete` is false when a call failed; a fact the company does not report is just not there. */
  facts(symbol: string, cik: string, period: string): Promise<Batch<Fact>>;
}

export interface Earnings { symbol: string; date: string; hour: string | null; epsEstimate: string | null; epsActual: string | null; revenueEstimate: string | null; revenueActual: string | null }
/** One day of an economic release, with the UK clock time it is usually out at that day. */
export interface Release { key: string; title: string; date: string; timeLondon: string }
export interface Recommendations { symbol: string; period: string; strongBuy: number; buy: number; hold: number; sell: number; strongSell: number }
export interface Surprise { symbol: string; period: string; epsActual: string; epsEstimate: string | null }
export interface Events {
  /** The whole market's dates come in one answer; only `symbols` are given back. */
  earnings(symbols: readonly string[], start: string, end: string): Promise<Batch<Earnings>>;
  /** What was reported against what was expected, for the last quarters. */
  surprises(symbol: string): Promise<Batch<Surprise>>;
  recommendations(symbol: string): Promise<Batch<Recommendations>>;
}

/** Something Alpaca lists. The steps are the smallest change in quantity and in price; `priceStep` is null for shares, which follow the rule in config/trading.json. */
export interface Asset { symbol: string; name: string; exchange: string; tradable: boolean; fractionable: boolean; qtyStep: string | null; priceStep: string | null }
export interface Assets {
  /** One exchange at a time: the whole list is too large to read at once. */
  shares(exchange: string, symbols: readonly string[]): Promise<Batch<Asset>>;
  coins(): Promise<Batch<Asset>>;
}

/** `name` is null when what came is not plainly a name. */
export interface Profile { symbol: string; name: string | null; country: string; sector: string; currency: string; /** In `currency`, whole units. */ marketCap: bigint }
export interface CoinFigures { symbol: string; marketCapUsd: number; supply: string; change7d: string | null; change30d: string | null }
/** What the universe is ranked and grouped by (ENG-001, ENG-007). */
export interface Reference {
  profile(symbol: string): Promise<(Profile & Stored) | null>;
  coins(symbols: readonly string[]): Promise<Batch<CoinFigures>>;
  /** How many of each currency one dollar buys, by its code in capitals. */
  perDollar(): Promise<Map<string, number> | null>;
}
