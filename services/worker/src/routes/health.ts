import type { Context } from 'hono';
import type { Health } from '@pentad/shared/schemas';
import { checkAccount, type Check } from '../broker/connect.ts';
import { configProblems, secretNamesFor, type Env } from '../env.ts';
import { stands, type Stands } from '../ops/watchdog.ts';
import { SWITCHED_OFF } from '../providers/client.ts';
import { lastEvenings, type Evening } from '../run/end.ts';
import { unheardSince } from '../storage/push.ts';

const PROVIDERS = ['alpaca', 'anthropic', 'coingecko', 'finnhub', 'fred', 'sec'];

/** The keys of providers that are switched off by choice (ADR-019): shown as not there, and no problem. */
const NOT_NEEDED = new Set([...SWITCHED_OFF].flatMap(p => ({ finnhub: ['FINNHUB_API_KEY'], coingecko: ['COINGECKO_API_KEY'], fred: ['FRED_API_KEY'] } as Record<string, string[]>)[p] ?? []));

/** What is wrong with the account, in words of our own. One that does not answer is Alpaca's trouble, and no deploy waits for that. */
const ACCOUNT = { wrong_kind: "the broker's account is not a paper one", keys_refused: 'Alpaca refused the keys', blocked: "Alpaca has blocked the broker's account", not_safe: "the broker's account may sell short or borrow" } as const;

/** FND-005: the build, the migration level, each secret by name and each provider's last success. Never a value. */
export const healthWith = (check: Check) => async (c: Context<{ Bindings: Env }>): Promise<Response> => {
  const { env } = c;
  const problems = await configProblems(env);
  const secrets = Object.fromEntries(secretNamesFor(env).map(n => [n, Boolean(env[n])]));
  for (const [name, set] of Object.entries(secrets)) if (!set && !NOT_NEEDED.has(name)) problems.push(`secret ${name} is missing`);

  const now = new Date().toISOString(), warnings: string[] = [];
  let evenings: Evening[] = [];
  let migration: string | null = null, lastRound: string | null = null, watched: Stands = { signals: {}, watchedAt: null, journal: null, lock: null };
  const providers: Record<string, string | null> = Object.fromEntries(PROVIDERS.map(p => [p, null]));
  try {
    migration = await env.DB.prepare('SELECT MAX(name) AS name FROM d1_migrations').first<string>('name');
    lastRound = await env.DB.prepare('SELECT MAX(good_at) AS at FROM broker_rounds').first<string>('at');
    watched = await stands(env.DB);
    evenings = await lastEvenings(env.DB, 10);
    const unheard = await unheardSince(env.DB, now);
    if (unheard) warnings.push(`a safety notice of ${unheard} has reached no phone`);
    const { results } = await env.DB.prepare(
      "SELECT provider, MAX(fetched_at) AS at FROM raw_fetches WHERE status BETWEEN 200 AND 299 GROUP BY provider UNION ALL SELECT 'anthropic', MAX(created_at) FROM agent_calls WHERE outcome = 'ok'",
    ).all<{ provider: string; at: string | null }>();
    for (const { provider, at } of results) if (provider in providers) providers[provider] = at;
  } catch {
    problems.push('the database did not answer');
  }

  const account = (await check(env))?.stands ?? null;
  if (account === 'no_answer') warnings.push('Alpaca did not answer for the account');
  else if (account !== null && account !== 'ok') problems.push(ACCOUNT[account]);

  const body: Health = {
    as_of: now, mode: env.TRADING_MODE, sample: env.DATA_SOURCE === 'demo',
    ok: problems.length === 0 && migration !== null,
    build: env.BUILD, app_env: env.APP_ENV, data_source: env.DATA_SOURCE, broker: env.BROKER,
    migration, secrets, providers, last_round_at: lastRound, broker_account: account, signals: watched.signals, watched_at: watched.watchedAt, journal: watched.journal, lock: watched.lock, evenings, warnings, problems,
  };
  return c.json(body, body.ok ? 200 : 503);
};
export const health = healthWith(checkAccount);
