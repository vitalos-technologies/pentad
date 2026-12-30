// The desk: the broker, the prices, the splits, the companies' filings and the rules that all trading code is handed (state.ts).
import { tradingRules } from '@pentad/core/rules';
import config from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import { ProviderClient } from '../providers/client.ts';
import { LatestPrices } from '../providers/latest.ts';
import { ListedSplits } from '../providers/splits.ts';
import { FilingLook } from '../run/filing-look.ts';
import { AlpacaBroker } from './alpaca-orders.ts';
import type { Broker } from './broker.ts';
import { optionsFor } from './connect.ts';
import { sessionOn } from './hours.ts';
import type { Desk } from './state.ts';

/** Null where no broker is connected. Then no trading route acts, no round runs and the evening's run proposes nothing. */
export function deskFor(env: Env): Desk | null {
  const options = optionsFor(env);
  return options && deskOf(env, new AlpacaBroker(options), () => new ProviderClient(env, { patienceMs: PATIENCE_MS }));
}

/** The time that everything asked of the provider in one round shares: with it silent, each name's own wait would add up to minutes. */
const PATIENCE_MS = 20_000, ROUND_MS = 30_000;

export function deskOf(env: Pick<Env, 'DB' | 'TRADING_MODE'>, broker: Broker, newClient: () => ProviderClient, now: () => number = Date.now): Desk {
  let made: { client: ProviderClient; at: number } | null = null;
  // The prices, the splits and the look at a company's filings share one client, and with it the time. The evening's run keeps its desk for long, so a later round gets a new one.
  const client = (): ProviderClient => {
    if (!made || now() - made.at >= ROUND_MS) made = { client: newClient(), at: now() };
    return made.client;
  };
  return {
    db: env.DB, broker, brokerName: 'alpaca', prices: new LatestPrices(client, now), splits: new ListedSplits(client, now), sessions: { on: day => sessionOn(client(), day) }, filings: new FilingLook(env, client, now), rules: tradingRules(config),
    runTimeLondon: config.run.RUN_TIME_LONDON, tradingMode: env.TRADING_MODE, now: () => new Date(now()).toISOString(),
  };
}
