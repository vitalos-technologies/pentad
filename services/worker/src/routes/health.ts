import type { Context } from 'hono';
import type { Health } from '@pentad/shared/schemas';
import { checkAccount, type Check } from '../broker/connect.ts';
import { configProblems, secretNamesFor, type App, type Env } from '../env.ts';
import { fail } from '../respond.ts';
import { logError } from '../log.ts';
import { lookedWell, stands, type Stands } from '../ops/watchdog.ts';
import { spendBetween, type WeekSpend } from '../pipeline/spend.ts';
import { SWITCHED_OFF } from '../providers/client.ts';
import { lastEvenings, type Evening } from '../run/end.ts';
import { lastExportCheck } from '../run/record.ts';
import { london } from '../run/schedule.ts';
import { unheardSince } from '../storage/push.ts';

const PROVIDERS = ['alpaca', 'anthropic', 'coingecko', 'finnhub', 'fred', 'sec'];

/** The keys of providers that are switched off by choice (ADR-019): shown as not there, and no problem. */
const NOT_NEEDED = new Set([...SWITCHED_OFF].flatMap(p => ({ finnhub: ['FINNHUB_API_KEY'], coingecko: ['COINGECKO_API_KEY'], fred: ['FRED_API_KEY'] } as Record<string, string[]>)[p] ?? []));

/** FND-005: the build, the migration level, each secret by name and each provider's last success. Never a value. */
export const healthWith = (check: Check) => async (c: Context<{ Bindings: Env }>): Promise<Response> => {
  const { env } = c;
  const problems = await configProblems(env);
  const secrets = Object.fromEntries(secretNamesFor(env).map(n => [n, Boolean(env[n])]));
  for (const [name, set] of Object.entries(secrets)) if (!set && !NOT_NEEDED.has(name)) problems.push(`secret ${name} is missing`);

  const now = new Date().toISOString(), warnings: string[] = [];
  let migrations: string[] = [], lastRound: string | null = null, watched: Stands = { signals: {}, watchedAt: null, journal: null, lock: null }, exported: Health['export_check'] = null;
  let evenings: Evening[] = [], spend: WeekSpend | null = null;
  const providers: Record<string, string | null> = Object.fromEntries(PROVIDERS.map(p => [p, null]));
  try {
    migrations = (await env.DB.prepare('SELECT name FROM d1_migrations ORDER BY name').all<{ name: string }>()).results.map(m => m.name);
    lastRound = await env.DB.prepare('SELECT MAX(good_at) AS at FROM broker_rounds').first<string>('at');
    watched = await stands(env.DB);
    const looked = await lastExportCheck(env.DB);
    exported = looked && { at: looked.at, ok: looked.ok };
    evenings = await lastEvenings(env.DB, 10);
    const unheard = await unheardSince(env.DB, now);
    if (unheard) warnings.push(`a safety notice of ${unheard} has reached no phone`);
    // The look at the balance (ADR-041) has an address of its own at Alpaca: a good one says nothing about whether prices still come.
    const { results } = await env.DB.prepare(
      "SELECT provider, MAX(fetched_at) AS at FROM raw_fetches WHERE status BETWEEN 200 AND 299 AND endpoint <> 'alpaca.account' GROUP BY provider UNION ALL SELECT 'anthropic', MAX(created_at) FROM agent_calls WHERE outcome = 'ok'",
    ).all<{ provider: string; at: string | null }>();
    for (const { provider, at } of results) if (provider in providers) providers[provider] = at;
  } catch {
    problems.push('the database did not answer');
  }
  // Last and by itself: a figure for the Owner's interest hides no warning and turns no deploy red when it cannot be read.
  try {
    const today = london(Date.parse(now)).date;
    spend = await spendBetween(env.DB, new Date(Date.parse(today) - 6 * 86_400_000).toISOString().slice(0, 10), today);
  } catch (error) {
    logError('health spend', error);
  }

  const account = (await check(env))?.stands ?? null;
  // A deploy's log is public and prints what is here, so it says no more than this: Agents has the reason. No deploy waits for it either, a fix least of all.
  if (account !== null && account !== 'ok') warnings.push("the broker's account needs a look: the app, Agents");

  const body: Health = {
    as_of: now, mode: env.TRADING_MODE, sample: env.DATA_SOURCE === 'demo',
    ok: problems.length === 0 && migrations.length > 0,
    build: env.BUILD, app_env: env.APP_ENV, data_source: env.DATA_SOURCE, broker: env.BROKER,
    migration: migrations.at(-1) ?? null, migrations, secrets, providers, last_round_at: lastRound, broker_account: account, signals: watched.signals, watched_at: watched.watchedAt, journal: watched.journal, lock: watched.lock, export_check: exported, evenings, spend, warnings, problems,
  };
  return c.json(body, body.ok ? 200 : 503);
};
export const health = healthWith(checkAccount);

/**
 * POST /api/health: the look at the live version ended well, for preview and production (ADR-014, docs/70-ops-monitoring.md). From the
 * health check's pass alone: a browser that is signed in cannot say it. Whatever the request holds is not read.
 */
export const looked = async (c: Context<App>): Promise<Response> => {
  if ('tokenIssuedAt' in c.var) return fail(c, 403, 'not_for_the_app', 'Only the look at the live version says this. Nothing was changed.');
  await lookedWell(c.env.DB, new Date().toISOString()).run();
  return c.body(null, 204);
};
