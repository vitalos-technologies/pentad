// The kill switch and "Was this you?" (docs/47-api.md section 3). Both need the database only: a broker that does not answer
// must never stand between the Owner and the stop button.
import { Hono, type Context } from 'hono';
import { OutsideAnswer, SwitchChange, SwitchQuestion, type OutsideAnswered, type Switched } from '@pentad/shared/schemas';
import { tick } from '../broker/watch.ts';
import { answerOutside } from '../broker/reconcile.ts';
import type { Desk } from '../broker/state.ts';
import { prover } from '../broker/passkeys.ts';
import { switchState, turnOff, turnOn } from '../broker/switch.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';
import { logFault } from '../log.ts';
import { askFor, hereOf, refuseProof } from './passkeys.ts';

type Ctx = Context<App>;
const envelope = (c: Ctx): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo' });
const account = (c: Ctx): Promise<string | null> => theAccount(c.env.DB);
const STILL = 'Trading is still stopped.';

/** With only the sign-in and the database: a wrong setting or a broker that is not set up cannot stand in the way (index.ts). */
export function safety(deskFor: (env: Env) => Desk | null): Hono<App> {
  const routes = new Hono<App>();
  /** The cancels start at once. If they do not get through, the minute's round goes on with them. */
  const cancelNow = (c: Ctx, id: string): void => {
    const desk = deskFor(c.env);
    if (desk) c.executionCtx.waitUntil(tick(desk, id).catch(() => { logFault('switch', 'the first cancels did not get through'); }));
  };

  routes.post('/switch', async (c, next) => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return; }
    const body = SwitchChange.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_request', 'Say whether trading should stop or resume. Nothing was changed.');
    // A stop makes the account's row when there is none yet: it always has something to act on.
    const id = body.data.state === 'on' ? await ensureAccount(c.env) : await account(c);
    if (id === null) return fail(c, 503, 'no_account', 'There is no account yet. Nothing was changed.');
    if (body.data.state === 'on') { await turnOn(c.env.DB, id, 'owner', 'You stopped trading.', new Date().toISOString()); cancelNow(c, id); }
    let done = body.data.state === 'on';
    // Resuming takes the Owner's passkey, for ending this very stop (ADR-018, section 1, point 8). With a newer stop he sees that one.
    if (body.data.state === 'off' && (await switchState(c.env.DB, id)).event === body.data.ends) {
      const { ends, proof } = body.data, proved = await prover(c.env.DB, c.env.RAW, hereOf(c), proof)(id, { purpose: 'resume', subject: ends }, new Date().toISOString());
      if ('refused' in proved) return refuseProof(c, proved.refused, STILL);
      const now = new Date().toISOString();
      if (now > proved.until) return refuseProof(c, 'proof_needed', STILL);
      done = await turnOff(c.env.DB, id, ends, proved.use(now), now);
    }
    return c.json({ ...envelope(c), done, switch: await switchState(c.env.DB, id) } satisfies Switched);
  });

  routes.post('/switch/challenge', async (c, next) => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return; }
    const body = SwitchQuestion.safeParse(await c.req.json().catch(() => null)), id = await account(c);
    if (!body.success) return fail(c, 400, 'bad_request', `Say which stop should end. ${STILL}`);
    if (id === null || (await switchState(c.env.DB, id)).event !== body.data.ends) return fail(c, 409, 'not_this_stop', 'That is not the stop in force any more. Nothing was changed. Look at the switch again.');
    return askFor(c, id, { purpose: 'resume', subject: body.data.ends }, new Date().toISOString(), STILL);
  });

  routes.post('/outside/:id/answer', async (c, next) => {
    if (c.env.DATA_SOURCE === 'demo') { await next(); return; }
    const body = OutsideAnswer.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_request', 'Say whether it was you. Nothing was changed.');
    const id = await account(c);
    const stands = id === null ? null : await answerOutside(c.env.DB, id, c.req.param('id'), body.data.mine, new Date().toISOString());
    if (id === null || !stands) return fail(c, 404, 'not_found', 'There is nothing to answer here.');
    if (!body.data.mine) cancelNow(c, id);
    return c.json({ ...envelope(c), id: c.req.param('id'), mine: stands.mine, switch: await switchState(c.env.DB, id) } satisfies OutsideAnswered);
  });
  return routes;
}
