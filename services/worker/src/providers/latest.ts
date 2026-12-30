// The latest prices, for the app, the alerts and the software stop (DAT-014). One call for the shares and one for the coins,
// remembered for a minute. On the free plan a share's price comes from one exchange.
import { parseDecimal } from '@pentad/core/decimal';
import { BadRow, decimal, isObject, object, time } from './check.ts';
import type { ProviderClient } from './client.ts';
import type { Clock } from './budget.ts';

/** In units of 1e-9, and when that price was made. How old is too old is for the reader to say. */
export interface LatestPrice { price: bigint; at: string }

const KEEP_MS = 60_000;
/** How long a price of this name is good enough for whoever asks. */
export type Keep = (symbol: string) => number;
const MINUTE: Keep = () => KEEP_MS;

export class LatestPrices {
  readonly #client: () => ProviderClient;
  readonly #now: Clock['now'];
  readonly #known = new Map<string, { readAt: number; price: LatestPrice | null }>();

  /**
   * `client` makes a new one for each round, so that a provider that was down is asked again the next minute. A round that runs
   * every minute gives it a limit: `() => new ProviderClient(env, { patienceMs: 20_000 })`.
   */
  constructor(client: () => ProviderClient, now: Clock['now'] = () => Date.now()) {
    this.#client = client;
    this.#now = now;
  }

  /** A name without a price is left out: not known at Alpaca, no usable figure, or the call failed. */
  async latest(symbols: readonly string[], /** For this question alone. */ client: () => ProviderClient = this.#client, keep: Keep = MINUTE): Promise<ReadonlyMap<string, LatestPrice>> {
    const now = this.#now();
    const names = [...new Set(symbols)].sort();
    const ask = names.filter(s => !this.#isFresh(s, keep));
    if (!ask.length) return this.#of(names);
    const from = client();
    // Side by side: shares that do not answer must not use up the coins' time.
    await Promise.all([false, true].map(async coins => {
      const group = ask.filter(s => s.includes('/') === coins);
      if (!group.length) return;
      const { got } = await from.getNames(coins ? 'alpaca.coin_snapshots' : 'alpaca.stock_snapshots', group, coins ? {} : { feed: 'iex' });
      for (const s of group) this.#known.delete(s); // an old price is never given again because the new call failed
      if (!got.ok || !isObject(got.json)) return;
      const all = coins ? got.json.snapshots : got.json;
      for (const s of group) this.#known.set(s, { readAt: now, price: isObject(all) ? newest(all[s], Date.parse(got.fetchedAt)) : null });
    }));
    return this.#of(names);
  }

  #isFresh(symbol: string, keep: Keep): boolean { const last = this.#known.get(symbol); return last !== undefined && this.#now() - last.readAt < keep(symbol); }
  /** Whether all of these can be answered without a call. */
  remembers(symbols: readonly string[], keep: Keep = MINUTE): boolean { return symbols.every(s => this.#isFresh(s, keep)); }
  /** What can be: those asked for within the minute. */
  known(symbols: readonly string[], keep: Keep = MINUTE): ReadonlyMap<string, LatestPrice> { return this.#of([...new Set(symbols)].filter(s => this.#isFresh(s, keep))); }

  #of(names: readonly string[]): ReadonlyMap<string, LatestPrice> {
    return new Map(names.flatMap(s => { const price = this.#known.get(s)?.price; return price ? [[s, price] as const] : []; }));
  }
}

/**
 * The later of the last trade and the last minute's close. A quiet coin can go half a day without a trade while its minute
 * bars, made from offers, go on. A bar carries the time its minute began, so it never looks fresher than it is.
 */
function newest(snapshot: unknown, now: number): LatestPrice | null {
  if (!isObject(snapshot)) return null;
  const found = [[snapshot.latestTrade, 'p'], [snapshot.minuteBar, 'c']].flatMap(([item, field]): LatestPrice[] => {
    try {
      const from = object(item), at = time(from.t);
      return Date.parse(at) > now ? [] : [{ price: parseDecimal(decimal(from[field as string], 'above zero')), at }];
    } catch (error) {
      if (error instanceof BadRow) return [];
      throw error;
    }
  });
  return found.sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
}
