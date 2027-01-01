// The broker's side of the every-minute cron (wrangler.jsonc): the round over the orders. Whether it runs is looked at by the
// watchdog, on the other cron (../ops/watchdog.ts).
import type { Env } from '../env.ts';
import { ensureAccount } from '../storage/account.ts';
import { logError } from '../log.ts';
import { remind } from './ending.ts';
import { minute } from './round.ts';
import type { Desk } from './state.ts';

export const EVERY_MINUTE = '* * * * *', EVERY_FIVE = '*/5 * * * *';

/** Without a connected broker there is no desk, and nothing is read. */
export async function everyMinute(env: Env, desk: Desk | null): Promise<void> {
  if (!desk) return;
  const account = await ensureAccount(env);
  // A reminder that fails must not keep the round from its orders.
  await remind(desk, account).catch((error: unknown) => { logError('remind', error); });
  await minute(desk, account);
}
