// The Owner's passkeys (ADR-018, docs/47-api.md section 3). The proof is checked in ../broker/passkeys.ts; here is what the Owner is told.
import { Hono, type Context } from 'hono';
import { termsHash } from '@pentad/core/passkey';
import { demoPasskeys } from '@pentad/shared/demo';
import { AddWith, NewPasskey, TypedCode, type NewCode, type OrderChallenge, type PasskeyChallenge, type Passkeys } from '@pentad/shared/schemas';
import { addPasskey, askNew, askOwner, passkeyState, removePasskey, typeBack, type About, type AddRefusal, type Here } from '../broker/passkeys.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';

type Ctx = Context<App>;
const head = (c: Ctx, now: string): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: now, mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo' });

export function hereOf(c: Ctx): Here {
  const { origin, hostname } = new URL(c.req.url);
  return { mode: c.env.TRADING_MODE, origin, host: hostname };
}

const REFUSALS: Record<AddRefusal | 'wrong_code', [status: 401 | 409 | 422 | 500 | 503, message: string]> = {
  proof_needed: [409, 'Confirm again with your passkey.'],
  proof_wrong: [401, 'The passkey did not match.'],
  no_passkey: [409, 'Set up a passkey first.'],
  passkeys_unavailable: [503, 'Your passkey cannot be checked now.'],
  passkey_exists: [409, 'This device already has a passkey for Pentad.'],
  busy: [409, 'Something else changed at the same moment, so this was not done. Try again.'],
  half_done: [500, 'The first passkey could not be stored, and Pentad now takes it that there has been one. The way on is in the runbook, under "No passkey left, and no recovery code".'],
  wrong_code: [422, 'That is not your new recovery code.'],
};
/** `nothing` says what did not happen, which is known in each of these. */
export const refuseProof = (c: Ctx, why: keyof typeof REFUSALS, nothing: string): Response => fail(c, REFUSALS[why][0], why, `${REFUSALS[why][1]} ${nothing}`);

/** The question for the Owner's passkey about one thing, or why there is none. */
export async function askFor(c: Ctx, accountId: string, about: About, now: string, nothing: string): Promise<Response> {
  const q = await askOwner(c.env.DB, c.env.RAW, hereOf(c), accountId, about, now);
  return 'refused' in q ? refuseProof(c, q.refused, nothing) : c.json({ ...head(c, now), ...q } satisfies OrderChallenge);
}

const routes = new Hono<App>();
const NOTHING = 'Nothing was changed.';
const state = async (c: Ctx, now: string): Promise<Passkeys> => {
  const id = await theAccount(c.env.DB);
  return { ...head(c, now), ...(await passkeyState(c.env.DB, c.env.RAW, hereOf(c), id, now)) };
};
const body = (c: Ctx): Promise<unknown> => c.req.json().catch(() => null);
const misunderstood = (c: Ctx): Response => fail(c, 400, 'bad_request', `That was not understood. ${NOTHING}`);
/** The reset is the next piece. Until then no code opens the door. */
const noReset = (c: Ctx): Response => fail(c, 409, 'no_reset', `No reset is open. ${NOTHING}`);

/** Every screen reads this. */
routes.get('/', async c => c.json(c.env.DATA_SOURCE === 'demo' ? demoPasskeys(c.env.TRADING_MODE) : await state(c, new Date().toISOString())));

// The sample has none to change: nothing would keep them.
routes.use('*', async (c, next) => (c.env.DATA_SOURCE === 'demo' && c.req.method !== 'GET' ? fail(c, 404, 'not_found', 'There is nothing here.') : next()));

routes.post('/challenge', async c => {
  const sent = AddWith.safeParse(await body(c)), now = new Date().toISOString();
  if (!sent.success) return misunderstood(c);
  if (sent.data.with === 'code') return noReset(c);
  const id = await ensureAccount(c.env), q = await askNew(c.env.DB, c.env.RAW, hereOf(c), id, now);
  return 'refused' in q ? refuseProof(c, q.refused, 'Nothing was added.') : c.json({ ...head(c, now), ...q, user_id: await termsHash([id]) } satisfies PasskeyChallenge);
});

routes.post('/', async c => {
  const sent = NewPasskey.safeParse(await body(c)), now = new Date().toISOString();
  if (!sent.success) return misunderstood(c);
  if (sent.data.code !== null) return noReset(c);
  const added = await addPasskey(c.env.DB, c.env.RAW, hereOf(c), await ensureAccount(c.env), sent.data, now);
  return 'refused' in added ? refuseProof(c, added.refused, 'Nothing was added.') : c.json({ ...(await state(c, now)), new_code: added.code } satisfies NewCode);
});

routes.post('/code/confirm', async c => {
  const sent = TypedCode.safeParse(await body(c)), now = new Date().toISOString(), id = await theAccount(c.env.DB);
  if (!sent.success) return misunderstood(c);
  const refused = id === null ? { refused: 'wrong_code' as const } : await typeBack(c.env.DB, c.env.RAW, id, sent.data.code, now);
  return refused ? refuseProof(c, refused.refused, NOTHING) : c.json(await state(c, now));
});

// A code without a new passkey, and the reset, come with the next piece.
routes.on(['POST', 'DELETE'], ['/code', '/code/challenge', '/reset'], c => fail(c, 503, 'not_built', `This is not built yet. ${NOTHING}`));

routes.delete('/:id', async c => {
  const id = await theAccount(c.env.DB), now = new Date().toISOString();
  return id !== null && (await removePasskey(c.env.DB, id, c.req.param('id'), now)) ? c.json(await state(c, now)) : fail(c, 404, 'not_found', `There is no such passkey. ${NOTHING}`);
});

export const passkeys = routes;
