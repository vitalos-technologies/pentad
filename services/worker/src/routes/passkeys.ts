// The Owner's passkeys (ADR-018, docs/47-api.md section 3). The proof is checked in ../broker/passkeys.ts; here is what the Owner is told.
import { Hono, type Context } from 'hono';
import { termsHash } from '@pentad/core/passkey';
import { demoPasskeys } from '@pentad/shared/demo';
import { AddWith, NewPasskey, Proved, TypedCode, type NewCode, type OrderChallenge, type PasskeyChallenge, type Passkeys } from '@pentad/shared/schemas';
import { addPasskey, askNew, askOwner, cancelReset, newCode, passkeyState, removePasskey, startReset, typeBack, type About, type AddRefusal, type Here } from '../broker/passkeys.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';

type Ctx = Context<App>;
const head = (c: Ctx, now: string): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: now, mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo' });

export function hereOf(c: Ctx): Here {
  const { origin, hostname } = new URL(c.req.url);
  return { mode: c.env.TRADING_MODE, origin, host: hostname };
}

const REFUSALS: Record<AddRefusal, [status: 401 | 409 | 422 | 500 | 503, message: string]> = {
  proof_needed: [409, 'Confirm again with your passkey.'],
  proof_wrong: [401, 'The passkey did not match.'],
  no_passkey: [409, 'Set up a passkey first.'],
  passkeys_unavailable: [503, 'Your passkey cannot be checked now.'],
  passkey_exists: [409, 'This device already has a passkey for Pentad.'],
  busy: [409, 'Something else changed at the same moment, so this was not done. Try again.'],
  half_done: [500, 'The first passkey could not be stored, and Pentad now takes it that there has been one. The way on is in the runbook, under "No passkey left, and no recovery code".'],
  wrong_code: [422, 'That is not your recovery code.'],
  no_reset: [409, 'No reset is open.'],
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

/** Every screen reads this. */
routes.get('/', async c => c.json(c.env.DATA_SOURCE === 'demo' ? demoPasskeys(c.env.TRADING_MODE) : await state(c, new Date().toISOString())));

// The sample has none to change: nothing would keep them.
routes.use('*', async (c, next) => (c.env.DATA_SOURCE === 'demo' && c.req.method !== 'GET' ? fail(c, 404, 'not_found', 'There is nothing here.') : next()));

routes.post('/challenge', async c => {
  const sent = AddWith.safeParse(await body(c)), now = new Date().toISOString();
  if (!sent.success) return misunderstood(c);
  const id = await ensureAccount(c.env), q = await askNew(c.env.DB, c.env.RAW, hereOf(c), id, sent.data.with === 'code', now);
  return 'refused' in q ? refuseProof(c, q.refused, 'Nothing was added.') : c.json({ ...head(c, now), ...q, user_id: await termsHash([id]) } satisfies PasskeyChallenge);
});

routes.post('/', async c => {
  const sent = NewPasskey.safeParse(await body(c)), now = new Date().toISOString();
  if (!sent.success) return misunderstood(c);
  const added = await addPasskey(c.env.DB, c.env.RAW, hereOf(c), await ensureAccount(c.env), sent.data, now);
  return 'refused' in added ? refuseProof(c, added.refused, 'Nothing was added.') : c.json({ ...(await state(c, now)), new_code: added.code } satisfies NewCode);
});

routes.post('/code/confirm', async c => {
  const sent = TypedCode.safeParse(await body(c)), now = new Date().toISOString(), id = await theAccount(c.env.DB);
  if (!sent.success) return misunderstood(c);
  const refused = id === null ? { refused: 'wrong_code' as const } : await typeBack(c.env.DB, c.env.RAW, id, sent.data.code, now);
  if (refused?.refused === 'wrong_code') return fail(c, 422, 'wrong_code', `That is not your new recovery code. ${NOTHING}`);
  return refused ? refuseProof(c, refused.refused, NOTHING) : c.json(await state(c, now));
});

routes.post('/code/challenge', async c => {
  const id = await theAccount(c.env.DB);
  return id === null ? refuseProof(c, 'no_passkey', 'No new code was made.') : askFor(c, id, { purpose: 'code' }, new Date().toISOString(), 'No new code was made.');
});

routes.post('/code', async c => {
  const sent = Proved.safeParse(await body(c)), now = new Date().toISOString(), id = await theAccount(c.env.DB);
  if (!sent.success) return misunderstood(c);
  const made = id === null ? { refused: 'no_passkey' as const } : await newCode(c.env.DB, c.env.RAW, hereOf(c), id, sent.data.proof, now);
  return 'refused' in made ? refuseProof(c, made.refused, 'No new code was made.') : c.json({ ...(await state(c, now)), new_code: made.code } satisfies NewCode);
});

routes.post('/reset', async c => {
  const sent = TypedCode.safeParse(await body(c)), now = new Date().toISOString(), id = await theAccount(c.env.DB);
  if (!sent.success) return misunderstood(c);
  const refused = id === null ? { refused: 'wrong_code' as const } : await startReset(c.env.DB, c.env.RAW, id, sent.data.code, now);
  return refused ? refuseProof(c, refused.refused, NOTHING) : c.json(await state(c, now));
});

routes.delete('/reset', async c => {
  const id = await theAccount(c.env.DB), now = new Date().toISOString();
  if (id !== null) await cancelReset(c.env.DB, id, now);
  return c.json(await state(c, now));
});

routes.delete('/:id', async c => {
  const id = await theAccount(c.env.DB), now = new Date().toISOString();
  return id !== null && (await removePasskey(c.env.DB, id, c.req.param('id'), now)) ? c.json(await state(c, now)) : fail(c, 404, 'not_found', `There is no such passkey. ${NOTHING}`);
});

export const passkeys = routes;
