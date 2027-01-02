import { env as bindings } from 'cloudflare:workers';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { vi } from 'vitest';
import worker from '../src/index.ts';
import { sayYes } from './passkeys.ts';
import { SECRET_NAMES, secretNamesFor, type Env } from '../src/env.ts';
import { markNews, newsLeft } from '../src/run/record.ts';

export const TEAM = 'team.cloudflareaccess.com';
export const OWNER = 'owner@example.invalid';
export const MAIN = 'aud-main', HEALTH = 'aud-health', CLIENT = 'ci.access';

/** Every secret set to a value no answer may ever contain, then the ones the sign-in check reads. */
export const makeEnv = (over: Partial<Env> = {}): Env => ({
  ...(Object.fromEntries(SECRET_NAMES.map(n => [n, `sentinel-${n}`])) as Partial<Env>),
  APP_ENV: 'production', DATA_SOURCE: 'demo', BROKER: 'fake', TRADING_MODE: 'paper', AI_MODEL_RESEARCH: 'model-small', AI_MODEL_MANAGER: 'model-large', BUILD: 'abc123',
  DB: bindings.DB, RAW: bindings.RAW,
  ASSETS: { fetch: async (r: Request) => new Response(`file ${new URL(r.url).pathname}`, { headers: { 'content-type': 'text/javascript' } }) } as unknown as Fetcher,
  OWNER_EMAIL: OWNER, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: MAIN, ACCESS_HEALTH_AUD: HEALTH, ACCESS_HEALTH_CLIENT_ID: CLIENT,
  ...over,
});
/** The same in preview, which holds no key that can trade or spend. */
export const previewEnv = (over: Partial<Env> = {}): Env => {
  const env = makeEnv({ APP_ENV: 'preview' }), here = secretNamesFor(env);
  const held = Object.fromEntries(Object.entries(env).filter(([k]) => here.includes(k as (typeof here)[number]) || !SECRET_NAMES.includes(k as (typeof SECRET_NAMES)[number])));
  return { ...(held as unknown as Env), ...over };
};

const good = await generateKeyPair('RS256', { extractable: true });
const other = await generateKeyPair('RS256', { extractable: true });
const jwk = { ...(await exportJWK(good.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };

/** Stands in for Access's public keys. Any other address fails the test's request. */
export const serveKeys = (): void => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === `https://${TEAM}/cdn-cgi/access/certs`) return Response.json({ keys: [jwk] });
    throw new Error(`a test called ${url}`);
  });
};

/** After serveKeys: Alpaca answers this, for a test of a screen on live data. As it stands it gives no price, and is not asked twice. */
export const alpacaSays = (answer: (url: string) => Response = () => new Response('', { status: 403 })): string[] => {
  const asked: string[] = [], mock = vi.mocked(globalThis.fetch), others = mock.getMockImplementation()!;
  mock.mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith('https://data.alpaca.markets/')) return others(input, init);
    asked.push(url);
    return answer(url);
  });
  return asked;
};

export interface TokenOptions { claims?: Record<string, unknown>; aud?: string; iss?: string; exp?: number | null; wrongKey?: boolean }
export const token = async ({ claims = { type: 'app', email: OWNER }, aud = MAIN, iss = `https://${TEAM}`, exp = 3600, wrongKey }: TokenOptions = {}): Promise<string> => {
  const now = Math.floor(Date.now() / 1000);
  const jwt = new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(iss).setAudience(aud).setIssuedAt(now - 7200);
  if (exp !== null) jwt.setExpirationTime(now + exp);
  return jwt.sign((wrongKey ? other : good).privateKey);
};

/** One request to the Worker, signed in as the Owner unless told otherwise. */
export const ask = async (path: string, init: RequestInit & { env?: Env; jwt?: string | null; origin?: string; app?: { fetch: typeof worker.fetch } } = {}): Promise<Response> => {
  const { env = makeEnv(), jwt, origin = 'https://pentad-preview.example.workers.dev', app = worker, ...rest } = init;
  const headers = new Headers(rest.headers);
  const signed = jwt === undefined ? await token() : jwt;
  if (signed) headers.set('cf-access-jwt-assertion', signed);
  const ctx = createExecutionContext();
  const res = await app.fetch(new Request(origin + path, { ...rest, headers }), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
};

/** No seals: those of another test file would be named in this one's messages. Nothing outside a test can do this. */
export const noSeals = (db: D1Database): Promise<void> => without(db, 'journal_manifests', '1');
/** No export and no look at one: the last of each counts, whichever test file wrote it. */
export const noExports = (db: D1Database): Promise<void> => without(db, 'job_runs', "step IN ('export', 'export check')");
/** The stories `story` stored: they would stop a buy of the same name in another test file. */
export const noStories = async (db: D1Database): Promise<void> => { await db.batch([db.prepare("DELETE FROM news_symbols WHERE news_id LIKE 'brake-%'"), db.prepare("DELETE FROM news_items WHERE id LIKE 'brake-%'")]); };
/** Takes rows away that nothing in the app can. */
export async function without(db: D1Database, table: string, which: string): Promise<void> {
  const guard = await db.prepare('SELECT sql FROM sqlite_master WHERE name = ?').bind(`${table}_no_delete`).first<string>('sql');
  await db.batch([db.prepare(`DROP TRIGGER ${table}_no_delete`), db.prepare(`DELETE FROM ${table} WHERE ${which}`), db.prepare(guard!)]);
}

/** Changes a row of provider data to set a case up. Nothing outside a test can: the guard is off for this one statement (migration 0011). */
export async function rewrite(db: D1Database, table: string, sql: string): Promise<void> {
  const guard = await db.prepare("SELECT sql FROM sqlite_master WHERE type = 'trigger' AND name = ?").bind(`${table}_no_update`).first<string>('sql');
  await db.batch([db.prepare(`DROP TRIGGER ${table}_no_update`), db.prepare(sql), db.prepare(guard!)]);
}

/** The run and the call that a proposal has to come from (migration 0024), each made only when it is missing. */
export const cameFrom = (db: D1Database, run: string, account: string, call?: { id: string; symbol: string; action?: string }): Promise<unknown> => db.batch([
  db.prepare("INSERT INTO runs (id, account_id, london_date, kind, universe_version, rules_hash, prompt_version, created_at) SELECT ?1, ?2, '2026-01-01', ?1, 'v', 'h', 'p', '2026-01-01T00:00:00Z' WHERE NOT EXISTS (SELECT 1 FROM runs WHERE id = ?1)").bind(run, account),
  ...(call ? [db.prepare("INSERT INTO calls (id, run_id, account_id, symbol, action, reason, held, opened, created_at) SELECT ?1, ?2, ?3, ?4, ?5, 'r', 0, 0, '2026-01-01T00:00:00Z' WHERE NOT EXISTS (SELECT 1 FROM calls WHERE id = ?1)").bind(call.id, run, account, call.symbol, call.action ?? 'buy')] : []),
]);

/** A buy of a coin in the journal, from the proposal to the fill, at this price. */
export async function bought(db: D1Database, account: string, symbol: string, price: string): Promise<void> {
  const id = `${account}:${symbol}:bought`, step = (status: string): D1PreparedStatement => db.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ?2, ?1, ?2, '2026-12-01T00:00:00Z')").bind(id, status);
  await cameFrom(db, `r-${id}`, account, { id, symbol });
  await db.batch([
    db.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1, 'r-' || ?1, ?2, ?1, ?3, 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', '2026-12-01T00:00:00Z')").bind(id, account, symbol),
    step('approved'),
  ]);
  await sayYes(db, id, '2026-12-01T00:00:00Z');
  await db.batch([
    step('confirmed'),
    db.prepare("INSERT INTO orders (id, account_id, proposal_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1, ?2, ?1, ?1, 'fake', 'paper', ?3, 'buy', 'entry', 'limit', 'gtc', '1', '2026-12-01T00:00:00Z')").bind(id, account, symbol),
    db.prepare("INSERT INTO order_events (id, order_id, status, filled_qty, avg_fill_price, created_at) VALUES (?1, ?1, 'filled', '1', ?2, '2026-12-01T00:00:00Z')").bind(id, price),
  ]);
}

let looks = 0;
/** A share's list of filings, read whole at this time (ADR-024), with the 8-Ks that were in it. Without such a reading it is not bought. */
export const filingsRead = async (db: D1Database, symbol: string, at: string, { files = '8-K', told = [] }: { files?: '8-K' | '6-K' | null; told?: { filedAt: string; items: string | null }[] } = {}): Promise<void> => {
  await db.prepare("INSERT INTO list_reads (id, list, symbol, files, fetched_at) VALUES (?, 'filings', ?, ?, ?)").bind(`look-${++looks}-${crypto.randomUUID()}`, symbol, files, at).run();
  const cik = String(++looks).padStart(10, '0'); // the reader finds a company's filings by its id
  for (const { filedAt, items } of told) {
    const accession = `${cik}-26-${String(++looks).padStart(6, '0')}`;
    await db.prepare("INSERT INTO sec_filings (id, symbol, cik, accession, form, filed_at, url, items, fetched_at) VALUES (?1, ?2, ?7, ?3, '8-K', ?4, 'https://www.sec.gov/x', ?5, ?6)").bind(`${symbol}:${accession}`, symbol, accession, filedAt, items, at, cik).run();
  }
};

let stories = 0;
/** One story of Alpaca's, filed under these names. */
export async function story(db: D1Database, symbols: readonly string[], headline: string, publishedAt: string, { source = 'benzinga', provider = 'alpaca', fetchedAt = publishedAt, of = `s${++stories}` }: { source?: string; provider?: string; fetchedAt?: string; of?: string } = {}): Promise<void> {
  const id = `brake-${of}-${++stories}`;
  await db.batch([
    db.prepare('INSERT INTO news_items (id, provider, provider_id, headline, source, url, published_at, headline_key, raw_id, fetched_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?1, ?1, ?8)').bind(id, provider, of, headline, source, `https://news.example/${id}`, new Date(publishedAt).toISOString(), new Date(fetchedAt).toISOString()),
    ...symbols.map(symbol => db.prepare('INSERT INTO news_symbols (news_id, symbol) VALUES (?, ?)').bind(id, symbol)),
  ]);
}

/** The news of this run's evening came, but for `left`: without it nothing new is bought (ADR-023). */
export const newsRead = async (db: D1Database, runId: string, left: readonly string[] = []): Promise<void> => {
  if (await newsLeft(db, runId) === null) await markNews(db, runId, { of: 1000, left, refused: [], begun: '2026-12-28T21:16:00.000Z', at: '2026-12-28T21:18:00.000Z' });
};
