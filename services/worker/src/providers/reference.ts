// What the universe is ranked and grouped by: Finnhub's company profile, and CoinGecko's coins and currencies (DAT-041,
// DAT-043, ENG-007).
import { formatDecimal, ONE, parseDecimal } from '@pentad/core/decimal';
import { BadRow, decimal, isObject, object, properName, rowsOf, text } from './check.ts';
import type { ProviderClient } from './client.ts';
import type { Batch, CoinFigures, Profile, Reference, Stored } from './types.ts';

export class ProviderReference implements Reference {
  readonly #client: ProviderClient;
  constructor(client: ProviderClient) { this.#client = client; }

  /** Null when it could not be had, or when Finnhub does not know the name: it answers those with an empty object. */
  async profile(symbol: string): Promise<(Profile & Stored) | null> {
    const got = await this.#client.get('finnhub.profile', { symbol });
    if (!got.ok) return null;
    const { rows } = rowsOf([got.json], item => {
      const p = object(item);
      const millions = parseDecimal(decimal(p.marketCapitalization, 'above zero'));
      const country = text(p.country, 2), currency = text(p.currency, 3);
      if (!/^[A-Z]{2}$/.test(country) || !/^[A-Z]{3}$/.test(currency)) throw new BadRow('not a country or a currency');
      return { symbol, name: properName(p.name), country, currency, sector: properName(p.finnhubIndustry) ?? 'Other', marketCap: (millions * 1_000_000n) / ONE };
    });
    return rows[0] ? { ...rows[0], rawId: got.rawId, fetchedAt: got.fetchedAt } : null;
  }

  async coins(symbols: readonly string[]): Promise<Batch<CoinFigures>> {
    const ours = new Map(symbols.map(s => [s.slice(0, s.indexOf('/')).toLowerCase(), s]));
    // `top` gives the largest coin where several share a symbol.
    const got = await this.#client.get('coingecko.markets', { vs_currency: 'usd', symbols: [...ours.keys()].join(','), include_tokens: 'top', per_page: '250', price_change_percentage: '7d,30d' });
    if (!got.ok) return { rows: [], bad: 0, complete: false };
    if (!Array.isArray(got.json)) return { rows: [], bad: 1, complete: false };
    const seen = new Set<string>();
    const { rows, bad } = rowsOf(got.json, item => {
      const c = object(item);
      const symbol = ours.get(text(c.symbol, 20).toLowerCase());
      if (!symbol || seen.has(symbol)) throw new BadRow('not one of ours, or twice');
      const cap = Number(decimal(c.market_cap, 'above zero'));
      const change = (v: unknown): string | null => (v === null || v === undefined ? null : decimal(v));
      const row = { symbol, marketCapUsd: Math.round(cap), supply: decimal(c.circulating_supply, 'above zero'), change7d: change(c.price_change_percentage_7d_in_currency), change30d: change(c.price_change_percentage_30d_in_currency) };
      seen.add(symbol);
      return row;
    });
    return { rows: rows.map(r => ({ ...r, rawId: got.rawId, fetchedAt: got.fetchedAt })), bad, complete: true };
  }

  async perDollar(): Promise<Map<string, number> | null> {
    const got = await this.#client.get('coingecko.rates');
    if (!got.ok || !isObject(got.json) || !isObject(got.json.rates)) return null;
    const inBitcoin = new Map(Object.entries(got.json.rates).flatMap(([code, r]) => (isObject(r) && r.type === 'fiat' && typeof r.value === 'number' && r.value > 0 ? [[code.toUpperCase(), r.value] as const] : [])));
    const dollar = inBitcoin.get('USD');
    return dollar ? new Map([...inBitcoin].map(([code, value]) => [code, value / dollar])) : null;
  }
}

/** Whole dollars, for ranking only. Null when the currency is not on the list: a figure is never guessed. */
export function inDollars(amount: bigint, currency: string, perDollar: ReadonlyMap<string, number>): number | null {
  const rate = currency === 'USD' ? 1 : perDollar.get(currency);
  return rate ? Math.round(Number(formatDecimal(amount * ONE)) / rate) : null;
}
