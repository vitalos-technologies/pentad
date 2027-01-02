// Screen 65: the limits the Owner can change (ADR-033, APP-289). A change is kept and doesn't count yet: nothing that proposes, checks or buys reads it.
import { Hono, type Context } from 'hono';
import { LIMIT_NAMES, changeTo, raiseTerms, type LimitChange, type Standings } from '@pentad/core/limits';
import { demoLimits } from '@pentad/shared/demo';
import { LimitsAsked, LimitsSent, type Limits } from '@pentad/shared/schemas';
import { prover, type About } from '../broker/passkeys.ts';
import { areBuysStopped, isSwitchOn } from '../broker/state.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';
import { IN_FORCE, changeLimits, standings, wasChangedBy } from '../storage/limits.ts';
import { askFor, hereOf, refuseProof } from './passkeys.ts';
import { SIGN_IN_MS } from './proposal-changes.ts';

type Ctx = Context<App>;
const NOTHING = 'Nothing was changed.';
/** Buying stays stopped after the loss limit until the next day's evening has finished, and so does raising. */
const noRaise = async (db: D1Database, id: string | null): Promise<Limits['no_raise']> => (id === null ? null : await isSwitchOn(db, id) ? 'stopped' : await areBuysStopped(db, id) ? 'loss_limit' : null);

/** Never the file's values in their place: a record that doesn't fit together is told. */
const unread = (c: Ctx): Response => fail(c, 503, 'limits_unread', `The record of your limits can't be read. ${NOTHING}`);

async function answer(c: Ctx, id: string | null, now: string): Promise<Response> {
  const [stand, no_raise] = await Promise.all([standings(c.env.DB, id, c.env.TRADING_MODE, now), noRaise(c.env.DB, id)]), all = LIMIT_NAMES.flatMap(name => { const s = stand[name]; return s ? [{ name, in_force: IN_FORCE[name], kept: s.value, waits: s.waits && { value: s.waits.value, counts_from: s.waits.countsFrom, made_at: s.waits.at } }] : []; });
  if (all.length < LIMIT_NAMES.length) return unread(c);
  return c.json({
    as_of: now, mode: c.env.TRADING_MODE, sample: false, no_raise, limits: all,
  } satisfies Limits);
}

/** How the limits stand, when that is what the screen showed and the change may be made now. `about` is what the passkey signs, null when nothing is raised. */
async function these(c: Ctx, id: string, changes: readonly LimitChange[], now: string): Promise<{ stand: Standings; about: About | null } | Response> {
  const stand = await standings(c.env.DB, id, c.env.TRADING_MODE, now), changeOf = (x: LimitChange): ReturnType<typeof changeTo> => { const s = stand[x.name]; return s?.value === x.from ? changeTo(s, x.to) : null; };
  if (changes.some(x => !stand[x.name])) return unread(c);
  if (!changes.every(changeOf)) return fail(c, 409, 'limits_moved', `The limits have changed. Look at them again. ${NOTHING}`);
  const raises = changes.filter(x => changeOf(x) === 'raise'), issued = c.get('tokenIssuedAt') as Date | undefined, no = raises.length ? await noRaise(c.env.DB, id) : null;
  if (no) return fail(c, 409, 'no_raise', `${no === 'stopped' ? 'No limit can be raised while trading is stopped.' : 'No limit can be raised while buying is stopped after the daily loss limit.'} ${NOTHING}`);
  // SEC-010, as for an order. Lowering never waits for a sign-in.
  if (raises.length && !(issued && Date.now() - issued.getTime() <= SIGN_IN_MS)) return fail(c, 401, 'sign_in_again', `Your sign-in is more than a day old. Sign in again. ${NOTHING}`);
  return { stand, about: raises.length ? { purpose: 'accept', termsHash: raiseTerms(raises) } : null };
}

const misread = (c: Ctx): Response => fail(c, 400, 'bad_change', `That change was not understood. ${NOTHING}`);
export const limits = new Hono<App>()
  .get('/', async c => (c.env.DATA_SOURCE === 'demo' ? c.json(demoLimits(c.env.TRADING_MODE)) : answer(c, await theAccount(c.env.DB), new Date().toISOString())))
  // The sample has none to change: nothing would keep them.
  .use('*', async (c, next) => (c.env.DATA_SOURCE === 'demo' ? fail(c, 404, 'not_found', `This is sample data. ${NOTHING}`) : next()))
  .post('/challenge', async c => {
    const body = LimitsAsked.safeParse(await c.req.json().catch(() => null)), now = new Date().toISOString();
    if (!body.success) return misread(c);
    const id = await ensureAccount(c.env), got = await these(c, id, body.data.changes, now);
    return got instanceof Response ? got : got.about ? askFor(c, id, got.about, now, NOTHING) : misread(c); // nobody is asked for a passkey to lower a limit
  })
  .post('/', async c => {
    const body = LimitsSent.safeParse(await c.req.json().catch(() => null)), now = new Date().toISOString();
    if (!body.success) return misread(c);
    const { changes, proof } = body.data, db = c.env.DB, id = await ensureAccount(c.env), prove = prover(db, c.env.RAW, hereOf(c), proof);
    /** The answer to the first tap was lost: what this very proof changed is changed, however the limits stand since. */
    const before = async (): Promise<Response | null> => {
      const again = proof ? await prove(id, { purpose: 'accept', termsHash: raiseTerms(changes.filter(x => x.to > x.from)) }, now) : null;
      return again && 'used' in again && again.used && await wasChangedBy(db, id, again.used) ? answer(c, id, now) : null;
    };
    const got = await these(c, id, changes, now);
    if (got instanceof Response) return (await before()) ?? got;
    const proved = got.about && await prove(id, got.about, now);
    if (proved && 'refused' in proved) return (await before()) ?? refuseProof(c, proved.refused, NOTHING);
    const made = await changeLimits(db, id, c.env.TRADING_MODE, changes, got.stand, proved && proved.use(now), now);
    return made ? answer(c, id, now) : (await before()) ?? fail(c, 409, 'limits_moved', `The limits have changed. Look at them again. ${NOTHING}`);
  });
