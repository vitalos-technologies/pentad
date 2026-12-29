// Accepting the broker's account as it is (docs/47-api.md section 3). It reads the last comparison from the journal and asks the broker nothing.
import { Hono, type Context } from 'hono';
import { AcceptAsked, AcceptSent, type Apart, type Differences } from '@pentad/shared/schemas';
import { NOTHING_SHOWN, aboutFigures, acceptFigures, acceptedBy, areThese, differencesNow, type Shown } from '../broker/accept.ts';
import { prover } from '../broker/passkeys.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { theAccount } from '../storage/account.ts';
import { askFor, hereOf, refuseProof } from './passkeys.ts';

type Ctx = Context<App>;
const NOTHING = 'Nothing was accepted.';
const clock = (): string => new Date().toISOString();
const answer = (c: Ctx, now: string, s: Shown): Response =>
  c.json({ as_of: now, mode: c.env.TRADING_MODE, sample: c.env.DATA_SOURCE === 'demo', compared_at: s.comparedAt, differences: s.differences, orders: s.orders.map(({ id, symbol }) => ({ id, symbol })), settled: s.settled, can_accept: s.canAccept } satisfies Differences);
const moved = (c: Ctx): Response => fail(c, 409, 'figures_moved', `The figures have changed. Look at them again. ${NOTHING}`);
const accountHere = (c: Ctx): Promise<string | null> => (c.env.DATA_SOURCE === 'demo' ? Promise.resolve(null) : theAccount(c.env.DB));

/** What may be accepted now, when it is what the screen shows. */
async function these(c: Ctx, id: string | null, asked: Apart, now: string): Promise<{ id: string; shown: Shown } | Response> {
  const shown = id === null ? NOTHING_SHOWN : await differencesNow(c.env.DB, id, now), same = areThese(shown, asked);
  if (id === null || (same && !shown.canAccept)) return fail(c, 409, 'not_now', `These figures are not fresh, or not settled yet. Try again in a minute. ${NOTHING}`);
  return same ? { id, shown } : moved(c);
}

export const differences = new Hono<App>()
  .get('/', async c => {
    const now = clock(), id = await accountHere(c);
    return answer(c, now, id === null ? NOTHING_SHOWN : await differencesNow(c.env.DB, id, now));
  })
  .post('/challenge', async c => {
    const body = AcceptAsked.safeParse(await c.req.json().catch(() => null)), now = clock();
    if (!body.success) return fail(c, 400, 'bad_request', `Say which figures. ${NOTHING}`);
    const got = await these(c, await accountHere(c), body.data, now);
    return got instanceof Response ? got : askFor(c, got.id, await aboutFigures(got.shown), now, NOTHING);
  })
  .post('/accept', async c => {
    const body = AcceptSent.safeParse(await c.req.json().catch(() => null)), now = clock(), id = await accountHere(c);
    if (!body.success) return fail(c, 400, 'bad_request', `Say which figures. ${NOTHING}`);
    const prove = prover(c.env.DB, c.env.RAW, hereOf(c), body.data.proof), about = await aboutFigures(body.data);
    /** The answer to the first tap was lost: what this very proof accepted is accepted, whatever a comparison has found since. */
    const before = async (): Promise<Response | null> => {
      const again = id === null || !body.data.proof ? null : await prove(id, about, now);
      const at = again && 'used' in again && again.used ? await acceptedBy(c.env.DB, id!, again.used) : null;
      return at === null ? null : answer(c, now, { ...NOTHING_SHOWN, comparedAt: at });
    };
    const got = await these(c, id, body.data, now);
    if (got instanceof Response) return (await before()) ?? got;
    const proved = await prove(got.id, about, now);
    if ('refused' in proved) return refuseProof(c, proved.refused, NOTHING);
    return (await acceptFigures(c.env.DB, got.id, got.shown, proved.use(now), now)) ? answer(c, now, { ...NOTHING_SHOWN, comparedAt: got.shown.comparedAt }) : (await before()) ?? moved(c);
  });
