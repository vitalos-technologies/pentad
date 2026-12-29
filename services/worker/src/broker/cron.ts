// The two crons of the broker's side (wrangler.jsonc): the round over the orders, and the look at whether it runs.
import type { Env } from '../env.ts';
import { ensureAccount } from '../storage/account.ts';
import { lookIn, minute } from './round.ts';
import type { Desk } from './state.ts';

export const EVERY_MINUTE = '* * * * *', EVERY_FIVE = '*/5 * * * *';

/** Without a connected broker there is no desk, and nothing is read. */
export async function everyMinute(env: Env, desk: Desk | null): Promise<void> {
  if (desk) await minute(desk, await ensureAccount(env));
}

/** Asks for no desk: a setting that takes the broker away while orders are open is one more way for the round to stop. */
export async function everyFive(env: Env): Promise<void> {
  const accountId = await env.DB.prepare('SELECT id FROM accounts ORDER BY created_at, id LIMIT 1').first<string>('id');
  if (accountId !== null) await lookIn(env.DB, accountId, new Date().toISOString());
}
