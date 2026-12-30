// One company's filings, read again before a buy goes on (ADR-024): the evening's reading can be a day old, and an 8-K can have come since.
import words from '../../../../config/filing-items.json';
import { sec } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import type { ProviderClient } from '../providers/client.ts';
import { EVENT_DAYS, SecFacts } from '../providers/sec.ts';
import { companyIds, eventFilingsAsOf, type CompanyEvents } from '../storage/company.ts';
import { keepFilings } from './collect.ts';
import { recordDrops } from './record.ts';

const KEEP_MS = 60_000, DAY = 86_400_000;

/** What an 8-K is about, from its numbers alone: our own fixed words, and never a word of the filing. */
export const eventWords = (items: readonly string[]): string[] => items.map(i => (words.items as Record<string, string>)[i] ?? `item ${i}`);

export class FilingLook {
  readonly #db: D1Database;
  readonly #client: () => ProviderClient;
  readonly #now: () => number;
  /** When each company was last asked for, and since when a reading must be to count: see `of`. */
  readonly #asked = new Map<string, { at: number; since: Promise<string | null> }>();

  /** `client` as for LatestPrices: a new one each round, with a limit to its time, and it can be shared with the prices and the splits. */
  constructor(env: Pick<Env, 'DB'>, client: () => ProviderClient, now: () => number = Date.now) { this.#db = env.DB; this.#client = client; this.#now = now; }

  /**
   * Asks SEC again, at most once a minute for each company, and keeps what is new. Then what is stored, with the time of the newest whole
   * reading. When SEC does not answer that is the older one, and whoever asks says how old is too old. When SEC does answer, only a reading
   * from then on counts: an answer that could not be read whole may tell of something, and the older reading knows nothing of it. Null when
   * there is none. It stops at the list's part of SEC's day (config/providers.json), so that it never takes the evening run's calls.
   */
  async of(symbol: string): Promise<CompanyEvents | null> {
    const at = this.#now();
    let last = this.#asked.get(symbol);
    if (!last || at - last.at >= KEEP_MS) {
      last = { at, since: this.#ask(symbol, at, last?.since) };
      this.#asked.set(symbol, last);
      last.since.catch(() => this.#asked.delete(symbol));
    }
    const since = await last.since, known = (await eventFilingsAsOf(this.#db, [symbol], new Date(at - EVENT_DAYS * DAY).toISOString(), new Date(this.#now()).toISOString())).get(symbol) ?? null;
    return known && since !== null && known.readAt < since ? null : known;
  }

  /** Gives the time of SEC's answer, or what held before when there was none. */
  async #ask(symbol: string, at: number, before: Promise<string | null> | undefined): Promise<string | null> {
    const held = await before ?? null, cik = (await companyIds(this.#db, [symbol])).get(symbol);
    if (cik === undefined) return held;
    const client = this.#client(), drops = client.drops.length, got = await new SecFacts(client).filings(symbol, cik, { onlyWithin: sec.list_per_day }), hour = new Date(at).toISOString();
    await recordDrops(this.#db, `filings-${hour.slice(0, 13)}`, 'filing look', client.drops.slice(drops).filter(d => d.provider === 'sec'), hour); // the client can be shared
    if (!got.complete || !got.read) return held;
    await keepFilings(this.#db, symbol, got, new Date(at - EVENT_DAYS * DAY).toISOString());
    return got.read.fetchedAt;
  }
}
