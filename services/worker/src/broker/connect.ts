// Whether Pentad may talk to Alpaca as its broker, and what the account answers when it is asked (BRK-003, BRK-004).
import type { Health } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { AlpacaReads, KEYS_REFUSED, NOT_PAPER, type AlpacaOptions, type BrokerReads } from './alpaca.ts';
import { BrokerError, type BrokerAccount } from './broker.ts';
import { isSafe } from './state.ts';

/**
 * Shut, whatever the settings say. Only a change to this line opens it, in a pull request of its own, once the Owner has said go at the
 * end of Phase 4 (docs/50-phases.md). The look at the balance on Today (routes/paper-balance.ts, ADR-041) has nothing to do with it, and the same
 * pull request takes that file away.
 */
const CONNECTED: boolean = false;

/** What a request to the broker needs, or `null` where none is connected. The only place that hands it out, for reading and for orders (desk.ts). */
export function optionsFor(env: Env): AlpacaOptions | null {
  if (!CONNECTED || env.BROKER !== 'alpaca' || env.DATA_SOURCE !== 'live' || env.TRADING_MODE !== 'paper' || !env.ALPACA_KEY_ID || !env.ALPACA_SECRET_KEY) return null;
  return { setting: env.BROKER, mode: env.TRADING_MODE, keyId: env.ALPACA_KEY_ID, secretKey: env.ALPACA_SECRET_KEY };
}
/** `null` where no broker is connected. Then nothing is asked of Alpaca but prices. */
export function readerFor(env: Env): BrokerReads | null {
  const options = optionsFor(env);
  return options && new AlpacaReads({ ...options, timeoutMs: PATIENCE_MS });
}
/** A screen waits for this answer. */
const PATIENCE_MS = 4_000;

/** How the account stands. Never a figure of it, nor its number. */
export interface AccountCheck { at: string; stands: NonNullable<Health['broker_account']> }
export type Check = (env: Env) => Promise<AccountCheck | null>;

/** What the account says of itself, and how it stands. `account` is null when it did not answer. */
export async function askAccount(broker: Pick<BrokerReads, 'account'>): Promise<{ stands: AccountCheck['stands']; account: BrokerAccount | null }> {
  try {
    const account = await broker.account();
    return { account, stands: !account.canTrade ? 'blocked' : !isSafe(account) ? 'not_safe' : 'ok' };
  } catch (error) {
    const said = error instanceof BrokerError ? error.message : null;
    return { account: null, stands: said === NOT_PAPER ? 'wrong_kind' : said === KEYS_REFUSED ? 'keys_refused' : 'no_answer' };
  }
}

/** A good answer is kept this long, so that a few screens in a row ask once. Well under the five minutes of BRK-004. */
const KEEP_MS = 60_000;
/** Asks the account itself. Only a good answer is kept: after any other one the next look asks again. */
export function checking(readerOf: (env: Env) => Pick<BrokerReads, 'account'> | null, now: () => number = Date.now): Check {
  let good: number | null = null;
  return async env => {
    const broker = readerOf(env);
    if (!broker) return null;
    if (good !== null && now() - good < KEEP_MS) return { at: new Date(good).toISOString(), stands: 'ok' };
    const asked = now(), { stands } = await askAccount(broker);
    good = stands === 'ok' ? asked : null;
    return { at: new Date(asked).toISOString(), stands };
  };
}
export const checkAccount = checking(readerFor);
