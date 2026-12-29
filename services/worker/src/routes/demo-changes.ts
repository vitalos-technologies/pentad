// What the app's buttons answer while the sample data is served. Nothing is stored and nothing reaches a broker. With any
// other DATA_SOURCE each one refuses, until the Broker seat's own route takes its place (docs/47-api.md section 3).
import { Hono, type Context } from 'hono';
import { demoApprove, demoCancel, demoConfirm, demoProposal, demoMark, demoPush, demoReadAll, demoSaveAlert, demoSaveWatchlist, demoSkip, demoSwitch, type Mode } from '@pentad/shared/demo';
import { AlertChange, ConfirmBody, SwitchChange, WatchlistChange } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';

type C = Context<{ Bindings: Env }>;
const notBuilt = (c: C): Response | null => (c.env.DATA_SOURCE === 'demo' ? null : fail(c, 503, 'not_built', 'This is not built yet. Nothing was changed.'));
const about = (answer: (mode: Mode, id: string) => object | null) => (c: C): Response => {
  const refused = notBuilt(c);
  if (refused) return refused;
  const body = answer(c.env.TRADING_MODE, c.req.param('id')!); // every route below that uses this has an :id
  return body ? c.json(body) : fail(c, 404, 'not_found', 'There is nothing here. Nothing was changed.');
};

const sentBody = (c: C): Promise<unknown> => c.req.json().catch(() => null);
const misunderstood = (c: C): Response => fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');

export const demoChanges = new Hono<{ Bindings: Env }>()
  .post('/proposals/:id/approve', about(demoApprove))
  .post('/proposals/:id/confirm', async c => {
    const body = ConfirmBody.safeParse(await sentBody(c));
    if (!body.success) return misunderstood(c);
    const p = demoProposal(c.env.TRADING_MODE, c.req.param('id'))?.proposal;
    const b = body.data;
    if (c.env.DATA_SOURCE === 'demo' && p && (b.qty !== p.qty || b.limit_price !== p.limit_price || b.stop_price !== p.stop_loss || b.max_cost_cents !== p.max_cost_cents)) {
      return fail(c, 409, 'screen_differs', 'The order on your screen is not the one proposed. Nothing was sent.');
    }
    return about(demoConfirm)(c);
  })
  .post('/proposals/:id/skip', about(demoSkip))
  .post('/outside/:id/answer', about(() => null)) // nothing was done outside Pentad in the sample
  .post('/orders/:id/cancel', about(demoCancel))
  .post('/switch', async c => {
    const body = SwitchChange.safeParse(await sentBody(c));
    if (!body.success) return misunderstood(c);
    return notBuilt(c) ?? c.json(demoSwitch(c.env.TRADING_MODE, body.data.state === 'on'));
  })
  .put('/watchlist', async c => {
    const body = WatchlistChange.safeParse(await sentBody(c));
    if (!body.success) return misunderstood(c);
    const refused = notBuilt(c);
    if (refused) return refused;
    const saved = demoSaveWatchlist(c.env.TRADING_MODE, body.data.symbols);
    return saved ? c.json(saved) : fail(c, 422, 'bad_watchlist', 'The watchlist takes names Pentad covers, one to a slot. Nothing was changed.');
  })
  .post('/alerts', async c => {
    const body = AlertChange.safeParse(await sentBody(c));
    if (!body.success) return misunderstood(c);
    const refused = notBuilt(c);
    if (refused) return refused;
    const saved = demoSaveAlert(c.env.TRADING_MODE, body.data);
    return saved ? c.json(saved, 201) : fail(c, 422, 'not_in_universe', 'Pentad does not cover this name. Nothing was changed.');
  })
  .delete('/alerts/:id', about(() => null)) // the sample has no alerts to remove
  .post('/news/:id/save', about(demoMark(true)))
  .delete('/news/:id/save', about(demoMark(false)))
  .post('/reminders/:id', about(demoMark(true)))
  .delete('/reminders/:id', about(demoMark(false)))
  .post('/notifications/read', c => notBuilt(c) ?? c.json(demoReadAll(c.env.TRADING_MODE)))
  .post('/push/subscribe', c => notBuilt(c) ?? c.json(demoPush(c.env.TRADING_MODE, true)))
  .delete('/push/subscribe', c => notBuilt(c) ?? c.json(demoPush(c.env.TRADING_MODE, false)));
