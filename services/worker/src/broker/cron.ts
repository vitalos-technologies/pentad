// The broker's side of the every-minute cron (wrangler.jsonc): the round over the orders. Whether it runs is looked at by the
// watchdog, on the other cron (../ops/watchdog.ts).
import type { Env } from '../env.ts';
import { logError } from '../log.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';
import { recordIncidents } from './incidents.ts';
import { minute } from './round.ts';
import type { Desk } from './state.ts';

export const EVERY_MINUTE = '* * * * *', EVERY_FIVE = '*/5 * * * *';

/** Without a connected broker there is no desk, and no round. The record of incidents is kept beside the round, and neither waits for the other. */
export async function everyMinute(env: Env, desk: Desk | null): Promise<void> {
  const record = async (): Promise<void> => { const account = await theAccount(env.DB); if (account !== null) await recordIncidents(env.DB, account, env.TRADING_MODE, desk?.now() ?? new Date().toISOString()); };
  const noted = record().catch((error: unknown) => { logError('incidents', error); });
  if (desk) await minute(desk, await ensureAccount(env));
  await noted;
}
