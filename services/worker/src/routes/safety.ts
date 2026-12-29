// The kill switch and "Was this you?" (docs/47-api.md section 3). Both need the database only: a broker that does not answer
// must never stand between the Owner and the stop button.
import { Hono, type Context } from 'hono';
import { OutsideAnswer, SwitchChange, type OutsideAnswered, type Switched } from '@pentad/shared/schemas';
import { tick } from '../broker/watch.ts';
import { answerOutside } from '../broker/reconcile.ts';
import type { Desk } from '../broker/state.ts';
import { switchState, turnOn } from '../broker/switch.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { logFault } from '../log.ts';

type Ctx = Context<App>;
const envelope = (c: Ctx): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo' });
const account = (c: Ctx): Promise<string | null> => c.env.DB.prepare('SELECT id FROM accounts ORDER BY created_at LIMIT 1').first<string>('id');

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
    const now = await switchState(c.env.DB, id);
    // Resuming takes the Owner's passkey (ADR-018, section 1, point 8). Its routes come next, and until then the database refuses it as well.
    if (body.data.state === 'off' && now.event === body.data.ends) return fail(c, 409, 'proof_needed', 'Resuming needs your passkey. Nothing was changed.');
    return c.json({ ...envelope(c), done: body.data.state === 'on', switch: now } satisfies Switched);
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
