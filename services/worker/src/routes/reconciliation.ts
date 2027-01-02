// Screen 39: the last comparison with the broker and every open difference (APP-239). It reads the journal and asks the broker nothing. Taking
// figures over and resuming stay on Agents, and answering stays on Order history.
import type { Context } from 'hono';
import { demoReconciliation } from '@pentad/shared/demo';
import type { Reconciliation } from '@pentad/shared/schemas';
import { NOTHING_SHOWN, differencesNow, plain, type Shown } from '../broker/accept.ts';
import { openQuestions } from '../broker/reconcile.ts';
import type { Desk } from '../broker/state.ts';
import { switchState } from '../broker/switch.ts';
import type { App, Env } from '../env.ts';
import { accountOf } from './rows.ts';

/** What the last comparison that finished found, and the last try when it did not. */
export const outcomeOf = ({ last, comparedAt, differences, orders }: Shown): Pick<Reconciliation, 'state' | 'compared_at' | 'failed_at'> => ({
  state: comparedAt === null ? 'never' : last?.taken ? 'accepted' : differences.length + orders.length > 0 ? 'apart' : 'match', compared_at: comparedAt, failed_at: last && !last.finished ? last.at : null,
});

export const reconciliation = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoReconciliation(mode));
  const now = new Date().toISOString(), account = await accountOf(db);
  const [shown, questions, stopped] = account === null ? [NOTHING_SHOWN, [], { on: false }] : await Promise.all([differencesNow(db, account, now), openQuestions(db, account), switchState(db, account)]);
  const { last, differences, orders } = shown;
  return c.json({
    as_of: now, mode, sample: false, connected: deskFor(c.env) !== null,
    ...outcomeOf(shown), differences, orders: orders.map(plain), rounds: last?.rounds ?? 0,
    questions: questions.map(({ id, text, at }) => ({ id, text, at })), switch_on: stopped.on,
  } satisfies Reconciliation);
};
