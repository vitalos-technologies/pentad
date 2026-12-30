// One company's filings, read again before a buy goes on (ADR-024): the evening's reading can be a day old, and an 8-K can have come since.
import words from '../../../../config/filing-items.json';
import { sec } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import { ProviderClient, type ClientOptions } from '../providers/client.ts';
import { EVENT_DAYS, SecFacts } from '../providers/sec.ts';
import { companyIds, eventFilingsAsOf, type CompanyEvents } from '../storage/company.ts';
import { keepFilings } from './collect.ts';
import { recordDrops } from './record.ts';

const KEEP_MS = 60_000, PATIENCE_MS = 8000, DAY = 86_400_000;

/** What an 8-K is about, from its numbers alone: our own fixed words, and never a word of the filing. */
export const eventWords = (items: readonly string[]): string[] => items.map(i => (words.items as Record<string, string>)[i] ?? `item ${i}`);

export class FilingLook {
  readonly #env: Env;
  readonly #options: ClientOptions;
  readonly #now: () => number;
  readonly #asked = new Map<string, number>();

  constructor(env: Env, now: () => number = Date.now, options: ClientOptions = {}) { this.#env = env; this.#now = now; this.#options = options; }

  /**
   * Asks SEC again, at most once a minute for each company, and keeps what is new. Then what is stored, with the time of the newest whole
   * reading: when SEC does not answer that is the older one, and whoever asks says how old is too old. Null when it was never read. It
   * shares the list's part of SEC's day (config/providers.json), so that it never takes the evening run's calls.
   */
  async of(symbol: string): Promise<CompanyEvents | null> {
    const db = this.#env.DB, at = this.#now();
    if (at - (this.#asked.get(symbol) ?? -Infinity) >= KEEP_MS) {
      const cik = (await companyIds(db, [symbol])).get(symbol);
      if (cik !== undefined) {
        this.#asked.set(symbol, at);
        const client = new ProviderClient(this.#env, { patienceMs: PATIENCE_MS, ...this.#options, within: { sec: sec.list_per_day } }), got = await new SecFacts(client).filings(symbol, cik), hour = new Date(at).toISOString();
        await recordDrops(db, `filings-${hour.slice(0, 13)}`, 'filing look', client.drops, hour);
        if (got.complete) await keepFilings(db, symbol, got, new Date(at - EVENT_DAYS * DAY).toISOString());
      }
    }
    return (await eventFilingsAsOf(db, [symbol], new Date(at - EVENT_DAYS * DAY).toISOString(), new Date(this.#now()).toISOString())).get(symbol) ?? null;
  }
}
