// Finnhub: earnings dates and results, recommendation counts, and news for names Alpaca has none for (DAT-021, DAT-040).
import { BadRow, clip, date, decimal, isObject, link, object, orNull, plain, rowsOf, text } from './check.ts';
import type { ProviderClient } from './client.ts';
import type { Endpoint, Params } from './endpoints.ts';
import type { Batch, Earnings, Events, News, NewsItem, Recommendations, Surprise } from './types.ts';

const maybe = (v: unknown): string | null => (v === null || v === undefined ? null : decimal(v));
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1000 ? v : (() => { throw new BadRow('not a count'); })());

const past = (v: unknown, today: string): string => { const day = date(v); if (day > today) throw new BadRow('a period still to come'); return day; };

async function one<T>(client: ProviderClient, endpoint: Endpoint, params: Params, list: (json: unknown) => unknown, read: (item: unknown, today: string) => T): Promise<Batch<T>> {
  const got = await client.get(endpoint, params);
  if (!got.ok) return { rows: [], bad: 0, complete: false };
  const items = list(got.json);
  if (!Array.isArray(items)) return { rows: [], bad: 1, complete: false };
  const { rows, bad } = rowsOf(items, item => read(item, got.fetchedAt.slice(0, 10)));
  return { rows: rows.map(r => ({ ...r, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: true };
}

export class FinnhubEvents implements Events {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  async earnings(symbols: readonly string[], start: string, end: string): Promise<Batch<Earnings>> {
    const ours = new Set(symbols);
    return one(this.#client, 'finnhub.earnings_calendar', { from: start, to: end },
      json => (isObject(json) && Array.isArray(json.earningsCalendar) ? json.earningsCalendar.filter(e => isObject(e) && typeof e.symbol === 'string' && ours.has(e.symbol)) : null),
      item => {
        const e = object(item);
        const day = date(e.date);
        if (day < start || day > end) throw new BadRow('not one of the days asked for');
        return {
          symbol: text(e.symbol, 20), date: day, hour: ['bmo', 'amc', 'dmh'].includes(String(e.hour)) ? String(e.hour) : null,
          epsEstimate: maybe(e.epsEstimate), epsActual: maybe(e.epsActual), revenueEstimate: maybe(e.revenueEstimate), revenueActual: maybe(e.revenueActual),
        };
      });
  }

  surprises(symbol: string): Promise<Batch<Surprise>> {
    return one(this.#client, 'finnhub.earnings', { symbol }, json => json, (item, today) => {
      const s = object(item);
      return { symbol, period: past(s.period, today), epsActual: decimal(s.actual), epsEstimate: maybe(s.estimate) };
    });
  }

  recommendations(symbol: string): Promise<Batch<Recommendations>> {
    return one(this.#client, 'finnhub.recommendations', { symbol }, json => json, (item, today) => {
      const r = object(item);
      return { symbol, period: past(r.period, today), strongBuy: count(r.strongBuy), buy: count(r.buy), hold: count(r.hold), sell: count(r.sell), strongSell: count(r.strongSell) };
    });
  }
}

/** One call a name, so it is asked only about names Alpaca had nothing for. It covers North American companies only. */
export class FinnhubNews implements News {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  async since(symbols: readonly string[], start: string, end: string): Promise<Batch<NewsItem>> {
    const all: Batch<NewsItem> = { rows: [], bad: 0, complete: true };
    const [from, to] = [Date.parse(start), Date.parse(end)];
    for (const symbol of symbols) {
      const got = await one(this.#client, 'finnhub.company_news', { symbol, from: start.slice(0, 10), to: end.slice(0, 10) }, json => json, item => newsItem(item, symbol, to));
      for (const row of got.rows) if (Date.parse(row.publishedAt) >= from) all.rows.push(row); // it is asked by day, we want from a time
      all.bad += got.bad;
      all.complete &&= got.complete;
    }
    return all;
  }
}

function newsItem(item: unknown, symbol: string, to: number): NewsItem {
  const n = object(item);
  if (typeof n.id !== 'number' || !Number.isSafeInteger(n.id) || typeof n.datetime !== 'number' || !(n.datetime > 0)) throw new BadRow('no id or no time');
  const ms = n.datetime * 1000;
  if (ms > to) throw new BadRow('dated after the time asked for');
  const words = (v: unknown, max: number): string | null => (typeof v === 'string' ? clip(plain(v), max) : '') || null;
  const headline = words(n.headline, 300);
  if (!headline) throw new BadRow('no headline');
  return {
    // The id is Finnhub's own; the same story about two names is one item for each, told apart by the name.
    provider: 'finnhub', providerId: `${n.id}:${symbol}`, kind: 'news', headline, summary: words(n.summary, 300), source: words(n.source, 80), author: null, url: link(n.url),
    imageUrl: orNull(() => link(n.image)), publishedAt: new Date(ms).toISOString(), symbols: [symbol], updatedAt: null,
  };
}
