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
  readonly #asked = new Map<string, { at: number; done: Promise<void> }>();

  /** `client` as for LatestPrices: a new one each round, with a limit to its time, and it can be shared with the prices and the splits. */
  constructor(env: Pick<Env, 'DB'>, client: () => ProviderClient, now: () => number = Date.now) { this.#db = env.DB; this.#client = client; this.#now = now; }

  /**
   * Asks SEC again, at most once a minute for each company, and keeps what is new; whoever asks meanwhile waits for the same answer. Then what
   * is stored, with its time: SEC's answer, "not known" when that had an 8-K that could not be read, or the older one when SEC does not answer,
   * and whoever asks says how old is too old. Null when there is none. It stops at the list's part of SEC's day (config/providers.json), so
   * that it never takes the evening run's calls.
   */
  async of(symbol: string): Promise<CompanyEvents | null> {
    const at = this.#now(), oldest = new Date(at - EVENT_DAYS * DAY).toISOString();
    let last = this.#asked.get(symbol);
    if (!last || at - last.at >= KEEP_MS) {
      last = { at, done: this.#ask(symbol, at, oldest) };
      this.#asked.set(symbol, last);
      last.done.catch(() => this.#asked.delete(symbol));
    }
    await last.done;
    return (await eventFilingsAsOf(this.#db, [symbol], oldest, new Date(this.#now()).toISOString())).get(symbol) ?? null;
  }

  async #ask(symbol: string, at: number, oldest: string): Promise<void> {
    const cik = (await companyIds(this.#db, [symbol])).get(symbol);
    if (cik === undefined) return;
    const client = this.#client(), before = client.drops.length, got = await new SecFacts(client).filings(symbol, cik, { onlyWithin: sec.list_per_day }), hour = new Date(at).toISOString();
    await recordDrops(this.#db, `filings-${hour.slice(0, 13)}`, 'filing look', client.drops.slice(before).filter(d => d.provider === 'sec'), hour); // the client can be shared
    if (got.complete) await keepFilings(this.#db, symbol, got, oldest);
  }
}
