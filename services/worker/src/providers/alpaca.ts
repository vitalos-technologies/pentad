// Alpaca: prices, the market calendar, changes to past prices, and news (DAT-010 to 013, DAT-015, DAT-020).
import { ONE, parseDecimal } from '@pentad/core/decimal';
import type { CallOptions, ProviderClient } from './client.ts';
import type { Endpoint, Params } from './endpoints.ts';
import { BadRow, clip, date, decimal, isObject, link, list, object, orNull, plain, properName, rowsOf, text, time } from './check.ts';
import type { Asset, Assets, Bar, Bars, Batch, News, NewsItem, PriceChange, Prices, Session, Stored } from './types.ts';
import { fromNewYork, newYorkClock } from './zones.ts';

const MAX_PAGES = 60;
/** Names in one question for news. Over more than two days fewer, so that the busiest names don't run into MAX_PAGES. */
const NEWS_SYMBOLS = 50, NEWS_SYMBOLS_LONG = 10, LONG_MS = 2 * 86_400_000;

/** What one page gave. `whole` is false when the part that should hold the rows is not there. */
interface Page<T> { rows: T[]; bad: number; whole: boolean }
const NOTHING = { rows: [], bad: 1, whole: false };

/** Every page of an answer. `unknown` are the names the provider refused: the answer is about the others. `complete` is false when a page could not be had: what came before it still counts. */
async function pages<T>(client: ProviderClient, endpoint: Endpoint, params: Params, read: (json: Record<string, unknown>) => Page<T>, options: CallOptions = {}): Promise<Batch<T> & { unknown: string[]; /** It refused the last name too, so there was nobody left to ask about. */ nobody?: boolean }> {
  const all: Batch<T> & { unknown: string[] } = { rows: [], bad: 0, complete: true, unknown: [] }, { symbols = '', ...rest } = params;
  let names = symbols.split(',');
  let token: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const { got, names: left } = await client.getNames(endpoint, names, token ? { ...rest, page_token: token } : rest, options);
    all.unknown.push(...names.filter(s => !left.includes(s)));
    names = left;
    if (!got.ok) return { ...all, complete: false, nobody: names.length === 1 && got.drop.unknown === names[0] };
    if (!isObject(got.json)) return { ...all, bad: all.bad + 1, complete: false };
    const { rows, bad, whole } = read(got.json);
    all.complete &&= whole;
    const stored: Stored = { rawId: got.rawId, fetchedAt: got.fetchedAt };
    for (const row of rows) all.rows.push({ ...row, ...stored });
    all.bad += bad;
    const next = got.json.next_page_token;
    if (next === null || next === undefined || next === '') return all;
    if (typeof next !== 'string' || next === token) break;
    token = next;
  }
  return { ...all, complete: false };
}

interface Asked { symbols: ReadonlySet<string>; first: string; last: string }

function bar(symbol: string, source: Bar['source'], asked: Asked, item: unknown): Bar {
  const b = object(item);
  const at = time(b.t);
  let sessionDate = at.slice(0, 10);
  if (source === 'alpaca_us') {
    if (at.slice(10) !== 'T00:00:00.000Z') throw new BadRow('not a UTC day');
  } else {
    const clock = newYorkClock(Date.parse(at));
    if (clock.slice(10) !== 'T00:00:00') throw new BadRow('not a New York day');
    sessionDate = clock.slice(0, 10);
  }
  if (sessionDate < asked.first || sessionDate > asked.last) throw new BadRow('not one of the days asked for');
  const row: Bar = { symbol, sessionDate, open: decimal(b.o, 'above zero'), high: decimal(b.h, 'above zero'), low: decimal(b.l, 'above zero'), close: decimal(b.c, 'above zero'), volume: decimal(b.v, 'zero or more'), source };
  const [open, high, low, close] = [b.o, b.h, b.l, b.c].map(Number) as [number, number, number, number];
  if (high < Math.max(open, close) || low > Math.min(open, close)) throw new BadRow('high and low do not hold the others');
  return row;
}

/** Bars come grouped by symbol. A symbol nobody asked for is a bad row. */
const bars = (source: Bar['source'], asked: Asked) => (json: Record<string, unknown>): Page<Bar> => {
  const all: Page<Bar> = { rows: [], bad: 0, whole: true };
  if (!isObject(json.bars)) return NOTHING;
  for (const [symbol, items] of Object.entries(json.bars)) {
    if (!Array.isArray(items) || !asked.symbols.has(symbol)) { all.bad++; continue; }
    const { rows, bad } = rowsOf(items, item => bar(symbol, source, asked, item));
    for (const row of rows) all.rows.push(row);
    all.bad += bad;
  }
  return all;
};

/** The kinds that change a past price or whose price it is, and where each keeps its symbol and its day. */
const CHANGES: Record<string, { type: string; symbol: string; day: string; factor?: readonly [string, string] | readonly [string] }> = {
  forward_splits: { type: 'forward_split', symbol: 'symbol', day: 'ex_date', factor: ['new_rate', 'old_rate'] },
  reverse_splits: { type: 'reverse_split', symbol: 'symbol', day: 'ex_date', factor: ['new_rate', 'old_rate'] },
  unit_splits: { type: 'unit_split', symbol: 'old_symbol', day: 'effective_date', factor: ['new_rate', 'old_rate'] },
  cash_dividends: { type: 'cash_dividend', symbol: 'symbol', day: 'ex_date' },
  stock_dividends: { type: 'stock_dividend', symbol: 'symbol', day: 'ex_date', factor: ['rate'] },
  spin_offs: { type: 'spin_off', symbol: 'source_symbol', day: 'ex_date' },
  // The name that goes: its holders get money or other shares for it.
  cash_mergers: { type: 'cash_merger', symbol: 'acquiree_symbol', day: 'effective_date' },
  stock_mergers: { type: 'stock_merger', symbol: 'acquiree_symbol', day: 'effective_date' },
  stock_and_cash_mergers: { type: 'stock_and_cash_merger', symbol: 'acquiree_symbol', day: 'effective_date' },
  name_changes: { type: 'name_change', symbol: 'new_symbol', day: 'process_date' },
};
/** The same event for whoever still knows the share by its old name. One that keeps its symbol (only its CUSIP is new) is no news to anybody. */
const RENAMED = { type: 'renamed', symbol: 'old_symbol', day: 'process_date' };
const ticker = (v: unknown): string => { const t = text(v, 20); if (!/^[A-Z][A-Z.]*$/.test(t)) throw new BadRow('not a ticker'); return t; };

const NO_CASH = { amount: null, currency: null };
/** A dividend's money for each share. One that cannot be read has no amount, and still counts as a change to the past prices. */
function cash(a: Record<string, unknown>): { amount: string; currency: string | null } {
  const given = a.currency ?? '';
  if (given !== '' && (typeof given !== 'string' || !/^[A-Z]{3}$/.test(given))) throw new BadRow('not a currency'); // never taken for dollars
  return { amount: decimal(a.rate, 'above zero'), currency: given || null };
}

export class AlpacaPrices implements Prices {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  shares(symbols: readonly string[], start: string, end: string, feed: 'sip' | 'iex'): Promise<Bars> {
    return this.#bars('alpaca.stock_bars', symbols, { start, end, feed, adjustment: 'all' }, feed, end.length > 10 ? newYorkClock(Date.parse(time(end))).slice(0, 10) : end);
  }

  coins(symbols: readonly string[], start: string, end: string): Promise<Bars> {
    return this.#bars('alpaca.coin_bars', symbols, { start, end }, 'alpaca_us', end.slice(0, 10));
  }

  async #bars(endpoint: Endpoint, symbols: readonly string[], params: Params, source: Bar['source'], last: string): Promise<Bars> {
    if (!symbols.length) return { rows: [], bad: 0, complete: true, missing: [] };
    const asked: Asked = { symbols: new Set(symbols), first: (params.start ?? '').slice(0, 10), last };
    const got = await pages(this.#client, endpoint, { symbols: symbols.join(','), timeframe: '1Day', limit: '10000', ...params }, bars(source, asked));
    const came = new Set(got.rows.map(r => r.symbol));
    return { ...got, missing: symbols.filter(s => !came.has(s)) };
  }

  async sessions(start: string, end: string): Promise<Batch<Session>> {
    const got = await this.#client.get('alpaca.calendar', { start, end });
    if (!got.ok) return { rows: [], bad: 0, complete: false };
    if (!Array.isArray(got.json)) return { rows: [], bad: 1, complete: false };
    const { rows, bad } = rowsOf(got.json, item => {
      const s = object(item);
      const day = date(s.date);
      const clock = (v: unknown): string => {
        if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new BadRow('not a clock time');
        return fromNewYork(day, v);
      };
      const session = { date: day, opensAt: clock(s.open), closesAt: clock(s.close) };
      if (session.opensAt >= session.closesAt) throw new BadRow('closes before it opens');
      return session;
    });
    return { rows: rows.map(r => ({ ...r, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: bad === 0 };
  }

  /**
   * Alpaca's `start` and `end` go by process_date, which for a dividend is its payment day, weeks after the ex-date that
   * moves the price. Ask for a wide window and act on `exDate`.
   */
  async changes(symbols: readonly string[], start: string, end: string, kinds: readonly string[] = Object.values(CHANGES).map(c => c.type), options: CallOptions = {}): Promise<Batch<PriceChange> & { unknown: string[] }> {
    if (!symbols.length) return { rows: [], bad: 0, complete: true, unknown: [] };
    const asked = new Set(symbols);
    return pages(this.#client, 'alpaca.corporate_actions', { symbols: symbols.join(','), types: kinds.join(','), start, end, limit: '1000' }, json => {
      const all: Page<PriceChange> = { rows: [], bad: 0, whole: true };
      if (!isObject(json.corporate_actions)) return NOTHING;
      for (const [group, items] of Object.entries(json.corporate_actions)) {
        const kind = CHANGES[group];
        if (!kind || !Array.isArray(items)) { all.bad++; continue; }
        const { rows, bad } = rowsOf(items, item => {
          const a = object(item);
          const [top, bottom = '1'] = (kind.factor ?? []).map(f => decimal(a[f], 'above zero'));
          if (kind.type === 'stock_dividend') {
            // 1.05 for 5% more shares. `additional_rate` is the 0.05, and the two are easily mixed up.
            const more = parseDecimal(top!) - ONE;
            if (more <= 0n || (a.additional_rate !== undefined && a.additional_rate !== null && parseDecimal(decimal(a.additional_rate, 'above zero')) !== more)) throw new BadRow('not the shares held after');
          }
          return {
            symbol: text(a[kind.symbol], 20), kind: kind.type, exDate: date(a[kind.day]),
            factor: top === undefined ? null : Number(top) / Number(bottom), rates: top === undefined ? null : [top, bottom] as const,
            id: orNull(() => text(a.id, 64)), ...(kind.type === 'cash_dividend' ? orNull(() => cash(a)) ?? NO_CASH : NO_CASH),
          };
        });
        all.rows.push(...rows.filter(r => asked.has(r.symbol))); // the other side of a spin-off is not ours
        if (kind.type === 'name_change') all.rows.push(...rowsOf(items, (item): PriceChange => { const a = object(item); return { symbol: text(a[RENAMED.symbol], 20), kind: RENAMED.type, exDate: date(a[RENAMED.day]), factor: null, to: ticker(a.new_symbol) }; }).rows.filter(r => asked.has(r.symbol) && r.to !== r.symbol));
        all.bad += bad;
      }
      return all;
    }, options);
  }
}

export class AlpacaAssets implements Assets {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  shares(exchange: string, symbols: readonly string[]): Promise<Batch<Asset>> {
    return this.#list({ asset_class: 'us_equity', exchange }, new Set(symbols));
  }

  coins(): Promise<Batch<Asset>> {
    return this.#list({ asset_class: 'crypto' }, null);
  }

  async #list(params: Params, wanted: ReadonlySet<string> | null): Promise<Batch<Asset>> {
    const got = await this.#client.get('alpaca.assets', { status: 'active', ...params });
    if (!got.ok) return { rows: [], bad: 0, complete: false };
    if (!Array.isArray(got.json)) return { rows: [], bad: 1, complete: false };
    const crypto = params.asset_class === 'crypto';
    const { rows, bad } = rowsOf(got.json.filter(a => wanted === null || (isObject(a) && typeof a.symbol === 'string' && wanted.has(a.symbol))), item => {
      const a = object(item);
      if (a.class !== params.asset_class || a.status !== 'active') throw new BadRow('not what was asked for');
      const symbol = text(a.symbol, 20);
      // A coin is listed as "Bitcoin / US Dollar". One whose name is not plainly a name goes by its symbol. A share's name
      // here only says what kind of security it is: the name that is shown comes from its profile.
      const name = crypto ? properName(typeof a.name === 'string' ? a.name.replace(/\s*\/\s*US Dollar\s*$/i, '') : null) ?? symbol.slice(0, symbol.indexOf('/')) : clip(plain(text(a.name, 1000)), 200);
      return {
        symbol, name, exchange: typeof a.exchange === 'string' ? a.exchange : '', tradable: a.tradable === true, fractionable: a.fractionable === true,
        qtyStep: crypto ? decimal(a.min_trade_increment, 'above zero') : null, priceStep: crypto ? decimal(a.price_increment, 'above zero') : null,
      };
    });
    return { rows: rows.map(r => ({ ...r, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: true };
  }
}

/**
 * Alpaca's news writes a coin as BTCUSD where the rest of Alpaca writes BTC/USD: its page for the news gives "AAPL,TSLA,BTCUSD" as the example of what to
 * ask for (https://docs.alpaca.markets/reference/news-3, read on 30 December 2026). It states no rule, and shows no story about a coin.
 */
export const newsSymbol = (symbol: string): string => symbol.replace('/', '');

export class AlpacaNews implements News {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /**
   * `unknown`: the names it refuses. `cut`: those of whom it did not give everything. A group that wasn't whole is asked about again in two halves, which is
   * a second try and half as many pages. The newest come first, so that what a cut costs is the oldest. A story that can't be read is not known either, so
   * it counts as missing for the names it is filed under, or for its whole group when even those can't be read. `asked`: how many pages all that took.
   * `known`: every name that was ever on the list. A story keeps each of them that it is filed under, also one that wasn't asked about just now or that is off
   * the list: it is stored again with every question, and the newest version counts, so a name that was left out would have lost the story.
   */
  async since(symbols: readonly string[], start: string, end: string, known: readonly string[]): Promise<Batch<NewsItem> & { unknown: string[]; cut: string[]; asked: number }> {
    const names = symbols.map(newsSymbol), ours = new Map([...known, ...symbols].map(s => [newsSymbol(s), s])), seen = new Set<string>(), cut = new Set<string>();
    const all: Batch<NewsItem> & { unknown: string[]; asked: number } = { rows: [], bad: 0, complete: true, unknown: [], asked: 0 };
    const ask = async (group: readonly string[], again: boolean): Promise<void> => {
      const got = await pages(this.#client, 'alpaca.news', { symbols: group.join(','), start, end, sort: 'desc', limit: '50', include_content: 'false' }, json => {
        all.asked++;
        if (!Array.isArray(json.news)) return NOTHING;
        return { ...rowsOf(json.news, item => {
          try { return newsItem(item, ours, end); } catch (error) { for (const s of filedUnder(item) ?? group) if (group.includes(s)) cut.add(ours.get(s)!); throw error; }
        }), whole: true };
      });
      // An item about names in two groups comes twice, each time with all its symbols.
      for (const row of got.rows) if (!seen.has(row.providerId)) { seen.add(row.providerId); all.rows.push(row); }
      all.bad += got.bad;
      const refused = got.nobody ? [...got.unknown, ...group.filter(s => !got.unknown.includes(s))] : got.unknown, left = group.filter(s => !refused.includes(s));
      all.unknown.push(...refused.map(s => ours.get(s)!));
      if (got.complete || !left.length) return;
      if (again) { for (const s of left) cut.add(ours.get(s)!); return; }
      const half = Math.ceil(left.length / 2);
      for (const part of [left.slice(0, half), left.slice(half)]) if (part.length) await ask(part, true);
    };
    const some = Date.parse(end) - Date.parse(start) > LONG_MS ? NEWS_SYMBOLS_LONG : NEWS_SYMBOLS;
    for (let k = 0; k < names.length; k += some) await ask(names.slice(k, k + some), false);
    return { ...all, complete: cut.size === 0, cut: [...cut] };
  }
}

/** Null when it doesn't say. Names that are none of ours are no reason to doubt the story. */
function filedUnder(item: unknown): string[] | null {
  const symbols = isObject(item) && Array.isArray(item.symbols) ? item.symbols.filter((s): s is string => typeof s === 'string') : [];
  return symbols.length ? symbols : null;
}

export function newsItem(item: unknown, ours: ReadonlyMap<string, string>, end: string): NewsItem {
  const n = object(item);
  if (typeof n.id !== 'number' || !Number.isSafeInteger(n.id)) throw new BadRow('no id');
  const words = (v: unknown, max: number): string | null => (typeof v === 'string' ? clip(plain(v), max) : '') || null;
  const headline = words(n.headline, 300);
  if (!headline) throw new BadRow('no headline');
  const publishedAt = time(n.created_at), updatedAt = orNull(() => time(n.updated_at));
  if ([publishedAt, updatedAt].some(at => at !== null && Date.parse(at) > Date.parse(end))) throw new BadRow('dated after the time asked for');
  const images = Array.isArray(n.images) ? n.images.filter(isObject) : [];
  const picture = ['small', 'large', 'thumb'].map(size => images.find(i => i.size === size)?.url).find(url => typeof url === 'string' && url.startsWith('https://'));
  const symbols = [...new Set(list(n.symbols).flatMap(s => (typeof s === 'string' ? ours.get(newsSymbol(s)) ?? [] : [])))].sort();
  if (!symbols.length) throw new BadRow('about none of our names');
  return {
    provider: 'alpaca', providerId: String(n.id), kind: 'news', headline, summary: words(n.summary, 300), source: words(n.source, 80), author: words(n.author, 120),
    url: link(n.url), imageUrl: orNull(() => link(picture)), publishedAt, symbols, updatedAt,
  };
}
