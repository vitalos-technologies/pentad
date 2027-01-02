// Screen 44: how the connection to the broker stands and what the account allows (APP-244). It asks and changes nothing, and what it answers
// has no field for a number of the account or for a key.
import type { Context } from 'hono';
import { ONE } from '@pentad/core/decimal';
import { demoBrokerPage } from '@pentad/shared/demo';
import type { BrokerPage } from '@pentad/shared/schemas';
import { NOTHING_SHOWN, differencesNow } from '../broker/accept.ts';
import { askAccount } from '../broker/connect.ts';
import { readGateState, type Desk } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { brokerState, lastWatch, type Round } from './agents.ts';
import { buyingPower } from './cash.ts';
import { outcomeOf } from './reconciliation.ts';
import { accountOf } from './rows.ts';

export const brokerPage = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoBrokerPage(mode));
  const desk = deskFor(c.env), as_of = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const [said, round, shown, state] = await Promise.all([
    desk && askAccount(desk.broker), account === null ? null : lastWatch(db, account, Date.parse(as_of)).first<Round>(), account === null ? NOTHING_SHOWN : differencesNow(db, account, as_of), desk && account !== null ? readGateState(desk, account) : null,
  ]);
  const { state: stands, answered_at } = brokerState(said && { at: as_of, stands: said.stands }, round ?? undefined, Date.parse(as_of)), a = said?.account ?? null;
  return c.json({
    as_of, mode, sample: false, state: stands, answered_at, live_locked: mode !== 'live',
    allows: a && { trading: a.canTrade, fractions: a.fractions ?? null, shorting: !a.noShorting, borrowing: a.marginMultiplier !== ONE }, buying_power_cents: buyingPower(state), compared: outcomeOf(shown),
  } satisfies BrokerPage);
};
