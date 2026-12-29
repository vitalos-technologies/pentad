// Accepting the broker's account as it is (docs/47-api.md section 3). It reads the last comparison from the journal and asks the broker nothing.
import { Hono, type Context } from 'hono';
import { AcceptAsked, AcceptSent, type Differences } from '@pentad/shared/schemas';
import { aboutFigures, acceptFigures, areThese, differencesNow, type Shown } from '../broker/accept.ts';
import { prover } from '../broker/passkeys.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { theAccount } from '../storage/account.ts';
import { askFor, hereOf, refuseProof } from './passkeys.ts';

type Ctx = Context<App>;
const NOTHING = 'Nothing was accepted.';
const clock = (): string => new Date().toISOString();
const answer = (c: Ctx, now: string, s: Shown): Response =>
  c.json({ as_of: now, mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo', compared_at: s.comparedAt, differences: s.differences, can_accept: s.canAccept } satisfies Differences);
const none: Shown = { comparedAt: null, differences: [], canAccept: false, events: 0 };
const moved = (c: Ctx): Response => fail(c, 409, 'figures_moved', `The figures have changed. Look at them again. ${NOTHING}`);

/** The figures that may be accepted now, when they are the ones on the screen. */
async function these(c: Ctx, id: string | null, asked: Shown['differences'], now: string): Promise<{ id: string; shown: Shown } | Response> {
  const shown = id === null ? none : await differencesNow(c.env.DB, id, now);
  if (id === null || (shown.differences.length > 0 && areThese(shown.differences, asked) && !shown.canAccept)) return fail(c, 409, 'not_now', `These figures are not fresh, or not settled yet. Try again in a minute. ${NOTHING}`);
  return areThese(shown.differences, asked) ? { id, shown } : moved(c);
}

export const differences = new Hono<App>()
  .get('/', async c => {
    const now = clock(), id = c.env.DATA_SOURCE === 'demo' ? null : await theAccount(c.env.DB);
    return answer(c, now, id === null ? none : await differencesNow(c.env.DB, id, now));
  })
  .post('/challenge', async c => {
    const body = AcceptAsked.safeParse(await c.req.json().catch(() => null)), now = clock();
    if (!body.success) return fail(c, 400, 'bad_request', `Say which figures. ${NOTHING}`);
    const got = await these(c, c.env.DATA_SOURCE === 'demo' ? null : await theAccount(c.env.DB), body.data.differences, now);
    return got instanceof Response ? got : askFor(c, got.id, await aboutFigures(got.shown.differences), now, NOTHING);
  })
  .post('/accept', async c => {
    const body = AcceptSent.safeParse(await c.req.json().catch(() => null)), now = clock();
    if (!body.success) return fail(c, 400, 'bad_request', `Say which figures. ${NOTHING}`);
    const got = await these(c, c.env.DATA_SOURCE === 'demo' ? null : await theAccount(c.env.DB), body.data.differences, now);
    if (got instanceof Response) return got;
    const proved = await prover(c.env.DB, c.env.RAW, hereOf(c), body.data.proof)(got.id, await aboutFigures(got.shown.differences), now);
    if ('refused' in proved) return refuseProof(c, proved.refused, NOTHING);
    return (await acceptFigures(c.env.DB, got.id, got.shown, proved.use(now), now)) ? answer(c, now, { ...none, comparedAt: got.shown.comparedAt }) : moved(c);
  });
