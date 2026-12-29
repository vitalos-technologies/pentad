// Whether Pentad may talk to Alpaca as its broker, and what the account answers when it is asked (BRK-003, BRK-004).
import type { Health } from '@pentad/shared/schemas';
import { ONE } from '@pentad/core/decimal';
import type { Env } from '../env.ts';
import { AlpacaReads, KEYS_REFUSED, NOT_PAPER, type BrokerReads } from './alpaca.ts';
import { BrokerError } from './broker.ts';

/**
 * Shut, whatever the settings say. Only a change to this line opens it, in a pull request of its own, once the Owner has said go at the
 * end of Phase 4 (docs/50-phases.md).
 */
const CONNECTED: boolean = false;

/** `null` where no broker is connected. Then nothing is asked of Alpaca but prices. */
export function readerFor(env: Env): BrokerReads | null {
  if (!CONNECTED || env.BROKER !== 'alpaca' || env.DATA_SOURCE !== 'live' || env.TRADING_MODE !== 'paper' || !env.ALPACA_KEY_ID || !env.ALPACA_SECRET_KEY) return null;
  return new AlpacaReads({ setting: env.BROKER, mode: env.TRADING_MODE, keyId: env.ALPACA_KEY_ID, secretKey: env.ALPACA_SECRET_KEY, timeoutMs: PATIENCE_MS });
}
/** A screen waits for this answer. */
const PATIENCE_MS = 4_000;

/** How the account stands. Never a figure of it, nor its number. */
export interface AccountCheck { at: string; stands: NonNullable<Health['broker_account']> }
export type Check = (env: Env) => Promise<AccountCheck | null>;

async function standsNow(broker: Pick<BrokerReads, 'account'>): Promise<AccountCheck['stands']> {
  try {
    const a = await broker.account();
    return !a.canTrade ? 'blocked' : !a.noShorting || a.marginMultiplier !== ONE ? 'not_safe' : 'ok';
  } catch (error) {
    const said = error instanceof BrokerError ? error.message : null;
    return said === NOT_PAPER ? 'wrong_kind' : said === KEYS_REFUSED ? 'keys_refused' : 'no_answer';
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
    const asked = now(), stands = await standsNow(broker);
    good = stands === 'ok' ? asked : null;
    return { at: new Date(asked).toISOString(), stands };
  };
}
export const checkAccount = checking(readerFor);
