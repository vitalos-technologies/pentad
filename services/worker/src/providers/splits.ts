// Alpaca's own list of one share's splits, those announced included, for the stop rule (RSK-033). Alpaca goes by process date,
// which can lie weeks after the ex-date, so the window is wide.
import allowances from '../../../../config/providers.json';
import { AlpacaPrices } from './alpaca.ts';
import type { Clock } from './budget.ts';
import type { ProviderClient } from './client.ts';

/** `factor` is the shares held after for each one before: 2 for a 2-for-1 split. */
export interface Split { exDate: string; factor: number; kind: string }
export interface SplitList { /** Just before Alpaca was asked, so never later than its answer. A kept copy keeps its own. */ readAt: string; splits: readonly Split[] }

const KEEP_MS = 60_000, DAY = 86_400_000;
/** What changes the number of shares held. A stock dividend does it as a split does, by a few percent. */
export const SPLIT_KINDS = ['forward_split', 'reverse_split', 'unit_split', 'stock_dividend'];

export class ListedSplits {
  readonly #client: () => ProviderClient;
  readonly #now: Clock['now'];
  readonly #known = new Map<string, SplitList>();

  /** `client` as for LatestPrices: a new one each time, with a limit when the caller runs every minute. */
  constructor(client: () => ProviderClient, now: Clock['now'] = () => Date.now()) {
    this.#client = client;
    this.#now = now;
  }

  /**
   * From 30 days back, or from `since` (YYYY-MM-DD) when that is earlier: the day a holding was bought, so that none of its splits
   * is missed. To 120 days ahead. Null when the list could not be read whole, today's share of the calls being used up included.
   * A failed answer is not kept, and an old one never stands in for it.
   */
  async of(symbol: string, since?: string): Promise<SplitList | null> {
    const now = this.#now(), day = (n: number): string => new Date(now + n * DAY).toISOString().slice(0, 10);
    const from = since !== undefined && since < day(-30) ? since : day(-30), key = `${symbol} ${from}`, known = this.#known.get(key);
    if (known && now - Date.parse(known.readAt) < KEEP_MS) return known;
    this.#known.delete(key);
    const got = await new AlpacaPrices(this.#client()).changes([symbol], from, day(120), SPLIT_KINDS, { onlyWithin: allowances.alpaca.splits_per_day });
    if (!got.complete || got.bad > 0) return null;
    const splits = got.rows.flatMap(({ kind, exDate, factor }) => (SPLIT_KINDS.includes(kind) && factor !== null ? [{ exDate, factor, kind }] : []));
    const list = { readAt: new Date(now).toISOString(), splits };
    this.#known.set(key, list);
    return list;
  }
}
