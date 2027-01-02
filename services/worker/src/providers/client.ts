// The one way out to a data provider (DAT-001, DAT-002, DAT-004). Each call waits for its place in the budget, is tried
// again when the provider is busy or broken, and is stored as it came. A call given up on is a drop, never a throw and
// never silent. Keys go into the request and nowhere else.
import { switched_off } from '../../../../config/providers.json';
import type { Env } from '../env.ts';
import { ulid } from '../storage/ids.ts';
import { storePayload } from '../storage/payload.ts';
import { addRawFetch, callsTo, usageOf } from '../storage/raw.ts';
import { allowances } from './allowances.ts';
import { Budget, MAX_HOLD_MS, realClock, type Clock } from './budget.ts';
import { BadRow } from './check.ts';
import { addressOf, credentialsFor, providerOf, type Credentials, type Endpoint, type Params, type Provider } from './endpoints.ts';

export type DropReason =
  | 'off' // switched off by choice in config/providers.json (ADR-019)
  | 'no_key' // a setting this provider needs is missing
  | 'allowance' // today's calls are used up
  | 'down' // earlier calls in this step already failed, or the provider asked for a long wait: not tried
  | 'failing' // busy, broken or silent on every try
  | 'refused' // an answer that trying again will not change
  | 'too_large' // stored, but over the size that is ever parsed (ARC-006)
  | 'unreadable'; // not JSON, or not what its reader takes

/** A call given up on. The step that made it writes this to job_runs. */
export interface Drop { provider: Provider; endpoint: Endpoint; reason: DropReason; status: number; tries: number; /** The one name of those asked for that the provider said it does not know. */ unknown?: string }

export type Got<T> = (T & { ok: true; rawId: string; fetchedAt: string }) | { ok: false; drop: Drop };
export type Answer = Got<{ json: unknown }>;

/** What was made of a good answer, and under which key it is stored. `lost`: it can't be read, and asking again would not change that. */
type Taken<T> = { key: string | null } & ({ value: T } | { lost: 'too_large' | 'unreadable' });

export type Transport = (request: Request) => Promise<Response>;

/** The only way out to a data provider, and it only reads. Alpaca's paper key gives prices and could place orders as well: whoever asks, nothing but a GET leaves here. */
export const read: Transport = async request => {
  if (request.method !== 'GET') throw new Error('a data provider is only ever read');
  return fetch(request);
};

const TRIES = 4;
const TIMEOUT_MS = 20_000;
/** After this many calls in a row have failed, the provider is taken as down for the rest of the step. */
const DOWN_AFTER = 3;
/** So many names of one question are left out one by one. More than that is not a name's fault. */
const MAX_UNKNOWN = 5;
/** Of a refusal's text, and how long it may take. */
const MOST_WORDS = 1000, WORDS_MS = 2000;

export interface CallOptions {
  /** A 404 is an answer ("there is none") and not a drop: SEC gives one for a tag a company never used. */
  mayBeMissing?: boolean;
  /** A 403 can be about this one thing: only three in a row are taken as the provider refusing us. */
  mayBeRefused?: boolean;
  /** Not made once the endpoint has had this many calls today, whoever made them. For a caller that must leave room for others. */
  onlyWithin?: number;
}
export interface ClientOptions {
  transport?: Transport; clock?: Clock; random?: () => number;
  /**
   * How long this client may take over all its calls together, from when it is made: waits, tries and answers. For a round that
   * runs every minute. A silent provider is given up on after half of it, so that there is time for a second try.
   */
  patienceMs?: number;
  /** Fewer calls than a provider's whole day: none once it has had this many today, whoever made them. For work that must leave room for the evening run. */
  within?: Partial<Record<Provider, number>>;
  /** Providers that are not asked at all. The setting's, unless a test says otherwise. */
  off?: ReadonlySet<Provider>;
}

/** These send files of other kinds. */
const ACCEPT: Partial<Record<Provider, string>> = { gdelt: '*/*', treasury: '*/*', fed: '*/*', bea: '*/*', feeds: '*/*', notices: '*/*' };

/** Switched off by choice, whether there is a key or not. */
export const SWITCHED_OFF: ReadonlySet<Provider> = new Set(switched_off as Provider[]);

/** One per Workflow step or cron. */
export class ProviderClient {
  readonly drops: Drop[] = [];
  readonly #env: Env;
  readonly #transport: Transport;
  readonly #clock: Clock;
  readonly #random: () => number;
  readonly #until: number;
  readonly #timeoutMs: number;
  readonly #off: ReadonlySet<Provider>;
  readonly within: Partial<Record<Provider, number>>;
  readonly #budgets = new Map<Provider, Promise<Budget>>();
  readonly #failed = new Map<Provider, number>();

  constructor(env: Env, { transport, clock = realClock, random = Math.random, patienceMs = Infinity, off = SWITCHED_OFF, within = {} }: ClientOptions = {}) {
    this.#env = env;
    // Only a live Pentad reaches a real provider. Anywhere else an answer has to be handed in, or this is a mistake.
    if (!transport && env.DATA_SOURCE !== 'live') throw new Error('no real provider is called unless DATA_SOURCE is live');
    this.#transport = transport ?? read;
    this.#clock = clock;
    this.#off = off;
    this.within = within;
    this.#random = random;
    this.#until = clock.now() + patienceMs;
    this.#timeoutMs = Math.min(TIMEOUT_MS, patienceMs / 2);
  }

  async get(endpoint: Endpoint, params: Params = {}, options: CallOptions = {}): Promise<Answer> {
    const got = await this.#ask(endpoint, params, options, (body, key) => this.#store(body, `${key}.json.gz`, text => JSON.parse(text) as unknown));
    return got.ok ? { ok: true, json: got.value, rawId: got.rawId, fetchedAt: got.fetchedAt } : got;
  }

  /** The same for an answer that is not JSON. */
  async text(endpoint: Endpoint, params: Params = {}, options: CallOptions = {}): Promise<Got<{ text: string }>> {
    const got = await this.#ask(endpoint, params, options, (body, key) => this.#store(body, `${key}.txt.gz`, text => text));
    return got.ok ? { ok: true, text: got.value, rawId: got.rawId, fetchedAt: got.fetchedAt } : got;
  }

  /**
   * For an answer that is too large to hold or to keep: `reader` takes what it wants while it goes by, and nothing of it is stored (ARC-006). It
   * may stop early. When the answer breaks off it is asked for again, so `reader` begins anew each time. A BadRow from it says that this is not
   * the file it should be; any other error is our own and is thrown.
   */
  stream<T>(endpoint: Endpoint, params: Params, reader: (body: ReadableStream<Uint8Array>) => Promise<T>, options: CallOptions = {}): Promise<Got<{ value: T }>> {
    return this.#ask(endpoint, params, options, async body => {
      try { return { key: null, value: await reader(body) }; } catch (error) { if (error instanceof BadRow) return { key: null, lost: 'unreadable' }; throw error; }
    });
  }

  async #store<T>(body: ReadableStream<Uint8Array>, key: string, read: (text: string) => T): Promise<Taken<T>> {
    const payload = await storePayload(this.#env.RAW, key, body);
    if (!payload.parsed) return { key, lost: 'too_large' };
    try { return { key, value: read(payload.text) }; } catch { return { key, lost: 'unreadable' }; }
  }

  async #ask<T>(endpoint: Endpoint, params: Params, { mayBeMissing = false, mayBeRefused = false, onlyWithin }: CallOptions, take: (body: ReadableStream<Uint8Array>, key: string) => Promise<Taken<T>>): Promise<Got<{ value: T }>> {
    const provider = providerOf(endpoint);
    const url = addressOf(endpoint, params);
    const giveUp = (reason: DropReason, status = 0, tries = 0, unknown?: string): { ok: false; drop: Drop } => {
      const drop: Drop = { provider, endpoint, reason, status, tries, ...(unknown !== undefined && { unknown }) };
      if (!(mayBeMissing && status === 404)) this.drops.push(drop);
      return { ok: false, drop };
    };

    if (this.#off.has(provider)) return giveUp('off');
    const credentials = credentialsFor(provider, this.#env);
    if (!credentials) return giveUp('no_key');
    if (onlyWithin !== undefined && await callsTo(this.#env.DB, provider, endpoint, this.#clock.now()) >= onlyWithin) return giveUp('allowance');
    const paramsHash = await hashOf(params);
    const budget = await this.#budgetOf(provider);

    let status = 0, used = 0;
    for (let tries = 1; tries <= TRIES; tries++) {
      if ((this.#failed.get(provider) ?? 0) >= DOWN_AFTER) return giveUp('down', status, tries - 1);
      if (this.#left() <= 0) return giveUp('failing', status, tries - 1);
      const turn = await budget.take(this.#until);
      if (turn !== 'go') return giveUp(turn === 'held' ? 'down' : 'allowance', status, tries - 1);

      const got = await this.#once(provider, endpoint, url, credentials, paramsHash, budget, take);
      status = got.status;
      if (got.status >= 200 && got.status < 300) {
        this.#failed.set(provider, 0);
        if (!got.taken) return giveUp('unreadable', status, tries);
        return 'lost' in got.taken ? giveUp(got.taken.lost, status, tries) : { ok: true, value: got.taken.value, rawId: got.rawId, fetchedAt: got.fetchedAt };
      }
      if (status !== 0 && status !== 429 && status < 500) {
        // A refused key will be refused again: this step makes no more calls to the provider.
        if (status === 403 && mayBeRefused) this.#fail(provider); else this.#failed.set(provider, status === 401 || status === 403 ? DOWN_AFTER : 0);
        return giveUp('refused', status, tries, params.symbols?.split(',').find(s => s === got.named));
      }
      used = tries;
      if (tries === TRIES) break;
      // 1, 2, 4 seconds, each cut by up to half at random, or what the provider asked for when that is longer.
      const backoff = 1000 * 2 ** (tries - 1) * (1 - this.#random() / 2);
      if (got.retryAfterMs > MAX_HOLD_MS || Math.max(backoff, got.retryAfterMs) >= this.#left()) break;
      if (got.retryAfterMs < backoff) await this.#clock.sleep(backoff); // otherwise the budget does the waiting
    }
    this.#fail(provider);
    return giveUp('failing', status, used);
  }

  /**
   * One question about several names. Alpaca refuses all of it for one name it does not know (a share that was renamed or is gone) and says
   * which: that one is left out and the others are asked for again, so that one name never costs the others their prices. The refusal
   * stays on record, and the name comes back as one without an answer.
   */
  async getNames(endpoint: Endpoint, names: readonly string[], params: Params = {}, options: CallOptions = {}): Promise<{ got: Answer; names: string[] }> {
    let left = [...names];
    for (;;) {
      const got = await this.get(endpoint, { ...params, symbols: left.join(',') }, options);
      const unknown = got.ok ? undefined : got.drop.unknown;
      if (unknown === undefined || left.length === 1 || names.length - left.length >= MAX_UNKNOWN) return { got, names: left };
      left = left.filter(s => s !== unknown);
    }
  }

  #left(): number { return this.#until - this.#clock.now(); }

  #fail(provider: Provider): void {
    this.#failed.set(provider, (this.#failed.get(provider) ?? 0) + 1);
  }

  #budgetOf(provider: Provider): Promise<Budget> {
    let budget = this.#budgets.get(provider);
    if (!budget) {
      budget = usageOf(this.#env.DB, provider, this.#clock.now()).then(used => new Budget({ ...allowances[provider], per_day: Math.min(allowances[provider].per_day, this.within[provider] ?? Infinity) }, used, this.#clock));
      this.#budgets.set(provider, budget);
    }
    return budget;
  }

  /** One request, with its row in raw_fetches whatever happened. Only our own storage failing throws. */
  async #once<T>(provider: Provider, endpoint: Endpoint, url: URL, credentials: Credentials, paramsHash: string, budget: Budget, take: (body: ReadableStream<Uint8Array>, key: string) => Promise<Taken<T>>): Promise<{ status: number; taken: Taken<T> | null; rawId: string; fetchedAt: string; retryAfterMs: number; named: string | null }> {
    const address = new URL(url);
    if (credentials.path) address.pathname = address.pathname.replace(...credentials.path);
    for (const [name, value] of Object.entries(credentials.query ?? {})) address.searchParams.set(name, value);
    // Redirects are not followed: the headers hold a key, and it goes only to the address in our list.
    const request = new Request(address, { headers: { accept: ACCEPT[provider] ?? 'application/json', ...credentials.headers }, redirect: 'manual', signal: AbortSignal.timeout(Math.ceil(Math.max(1, Math.min(this.#timeoutMs, this.#left())))) });

    const rawId = ulid(this.#clock.now());
    const key = `raw/${provider}/${new Date(this.#clock.now()).toISOString().slice(0, 10).replaceAll('-', '/')}/${rawId}`;
    let response: Response | null = null;
    try {
      response = await this.#transport(request);
    } catch {
      // The error is not logged: its message can hold the address, and FRED's address holds its key.
    }

    // At once, before the answer is stored: other calls to this provider may be waiting for their turn already.
    const retryAfterMs = retryAfter(response, this.#clock.now());
    if (retryAfterMs) budget.hold(retryAfterMs);

    let taken: Taken<T> | null = null, bytes = 0;
    let status = response?.status ?? 0;
    // Only a good answer is kept: an error page can repeat the address it was asked at, and FRED's holds the key.
    let named: string | null = null;
    if (response?.status === 400 && provider === 'alpaca') named = namedIn(await beginning(response));
    else if (response?.ok === false) await response.body?.cancel().catch(() => undefined);
    else if (response?.body) {
      const watched = watch(response.body as ReadableStream<Uint8Array>);
      try {
        taken = await take(credentials.repeats ? without(watched.body, credentials.repeats) : watched.body, key);
        bytes = watched.bytes();
      } catch (error) {
        if (!watched.broke()) {
          // Our own storage failed. The provider was still called, so the call still counts; then the step runs again.
          await addRawFetch(this.#env.DB, { id: rawId, provider, endpoint, paramsHash, status, bytes: 0, r2Key: null, fetchedAt: new Date(this.#clock.now()).toISOString() });
          throw error;
        }
        status = 0; // the answer was cut off half way: as good as none
      }
    }
    const fetchedAt = new Date(this.#clock.now()).toISOString();
    await addRawFetch(this.#env.DB, { id: rawId, provider, endpoint, paramsHash, status, bytes, r2Key: taken?.key ?? null, fetchedAt });
    return { status, taken, rawId, fetchedAt, retryAfterMs, named };
  }
}

/** "invalid symbol: XYZ", as Alpaca puts it. Only ever compared with the names that were asked for, and never kept. */
const namedIn = (words: string): string | null => /invalid symbol:?\s*"?([A-Za-z0-9./]{1,20})/i.exec(words.slice(0, MOST_WORDS))?.[1] ?.replace(/\.$/, '') ?? null;
/**
 * The beginning of an error's text, however long the rest is. A piece can end anywhere, in the middle of a name too, so it is read on to
 * the end or to MOST_WORDS. Text that stops coming is no text: half a name could be another one's.
 */
async function beginning(response: Response): Promise<string> {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader(), decoder = new TextDecoder();
  if (!reader) return '';
  let words = '', timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>(done => { timer = setTimeout(() => done(null), WORDS_MS); });
  try {
    while (words.length < MOST_WORDS) {
      const piece = await Promise.race([reader.read(), late]);
      if (!piece) return '';
      if (piece.done) break;
      words += decoder.decode(piece.value, { stream: true });
    }
    return words;
  } catch { return ''; } finally { clearTimeout(timer); void reader.cancel().catch(() => undefined); }
}

/** The same text without our key in it, also where the key comes in two pieces. */
function without(body: ReadableStream<Uint8Array>, key: string): ReadableStream<Uint8Array> {
  const decoder = new TextDecoder(), encoder = new TextEncoder();
  let held = '';
  return body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(piece, c) {
      held = (held + decoder.decode(piece, { stream: true })).replaceAll(key, '');
      const end = Math.max(0, held.length - key.length);
      c.enqueue(encoder.encode(held.slice(0, end)));
      held = held.slice(end);
    },
    flush(c) { c.enqueue(encoder.encode((held + decoder.decode()).replaceAll(key, ''))); },
  }));
}

/** The same stream, whether it was the stream itself that broke, and how much of it came. */
function watch(body: ReadableStream<Uint8Array>): { body: ReadableStream<Uint8Array>; broke: () => boolean; bytes: () => number } {
  const reader = body.getReader();
  let broke = false, bytes = 0;
  return {
    broke: () => broke, bytes: () => bytes,
    body: new ReadableStream<Uint8Array>({
      async pull(c) {
        try {
          const { done, value } = await reader.read();
          if (done) c.close(); else { bytes += value.length; c.enqueue(value); }
        } catch (error) {
          broke = true;
          c.error(error);
        }
      },
      cancel: reason => reader.cancel(reason),
    }),
  };
}

/** How long the provider asked us to wait: Retry-After in seconds or as a date, or Alpaca's reset time. 0 when it did not say. */
function retryAfter(response: Response | null, now: number): number {
  if (response?.status !== 429 && response?.status !== 503) return 0;
  const after = response.headers.get('retry-after');
  if (after) return Math.max(0, /^\d+$/.test(after) ? Number(after) * 1000 : (Date.parse(after) || now) - now);
  const reset = Number(response.headers.get('x-ratelimit-reset') ?? 0);
  return reset > 0 ? Math.max(0, reset * 1000 - now) : 0;
}

/** The same parameters in any order give the same hash. A key is never among them. */
export async function hashOf(params: Params): Promise<string> {
  const text = JSON.stringify(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : 1)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
