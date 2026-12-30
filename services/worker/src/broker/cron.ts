// The broker's side of the every-minute cron (wrangler.jsonc): the round over the orders. Whether it runs is looked at by the
// watchdog, on the other cron (../ops/watchdog.ts).
import type { Env } from '../env.ts';
import { ensureAccount } from '../storage/account.ts';
import { minute } from './round.ts';
import type { Desk } from './state.ts';

export const EVERY_MINUTE = '* * * * *', EVERY_FIVE = '*/5 * * * *';

/** Without a connected broker there is no desk, and nothing is read. */
export async function everyMinute(env: Env, desk: Desk | null): Promise<void> {
  if (desk) await minute(desk, await ensureAccount(env));
}
