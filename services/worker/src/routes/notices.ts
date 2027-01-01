// Screens 07, 08, 11 and 12 on real data: what they read, and what their buttons change. On the sample each hands on to the
// sample's own answer. Nothing here places an order or goes near one.
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { price } from '@pentad/core/format';
import { demoAlertCentre } from '@pentad/shared/demo';
import { AlertChange, Day, NewsTab, type AlertCentre, type AlertSaved, type Alerts, type Calendar, type Marked, type News, type Notifications, type ReadAll } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { frontPage } from '../news/front-page.ts';
import { fetchPicture } from '../providers/picture.ts';
import { fail, noDataYet } from '../respond.ts';
import { alerts } from './markets.ts';
import { newestOf, type Newest } from './quotes.ts';
import { calendar, news, notifications } from './reports.ts';
import { london } from '../run/schedule.ts';
import { ensureAccount } from '../storage/account.ts';
import { addAlert, allAlerts, readAlerts, removeAlert, type Latest } from '../storage/alerts.ts';
import { ulid } from '../storage/ids.ts';
import { hasAny } from '../storage/names.ts';
import { readCalendar, setReminder } from '../storage/read-calendar.ts';
import { watchedNames } from '../storage/watchlist.ts';
import { pictureOf, saveNews } from '../storage/read-news.ts';
import { markAllRead, readNotices } from '../storage/read-notices.ts';

type C = Context<{ Bindings: Env }>;
/** On the sample its own answer is given: `sample` for a read, the next handler for a change. Before there is a universe or a notice there is nothing real to show. */
const onLive = (answer: (c: C, accountId: string, now: string) => Promise<Response>, sample?: (c: C) => Response): MiddlewareHandler<{ Bindings: Env }> => async (c, next) => {
  if (c.env.DATA_SOURCE === 'demo') { if (sample) return sample(c); await next(); return undefined; }
  if (!await hasAny(c.env.DB)) return sample ? noDataYet(c) : fail(c, 503, 'no_data_yet', 'There is no real data yet. Nothing was changed.');
  return answer(c, await ensureAccount(c.env), new Date().toISOString());
};
const envelope = (c: C, now: string): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: now, mode: c.env.TRADING_MODE, sample: false });

/** A few seconds at most: the last close stands in when the newest price does not come. */
const latestOf = (c: C, asked: Newest['asked'] = {}): Latest => async symbol => { const got = await newestOf(c, [symbol]); Object.assign(asked, got.asked); return got.prices.get(symbol) ?? null; };

const mark = (change: (c: C, accountId: string, id: string, now: string) => Promise<Response | null>, on: boolean): MiddlewareHandler<{ Bindings: Env }> => onLive(async (c, accountId, now) => {
  const id = c.req.param('id')!; // both routes that use this have an :id
  return await change(c, accountId, id, now) ?? c.json({ ...envelope(c, now), id, on } satisfies Marked);
});
const save = (on: boolean): MiddlewareHandler<{ Bindings: Env }> => mark(async (c, accountId, id, now) => (await saveNews(c.env.DB, accountId, id, on, now) ? null : fail(c, 404, 'not_found', 'There is no such story. Nothing was changed.')), on);
const remind = (on: boolean): MiddlewareHandler<{ Bindings: Env }> => mark(async (c, accountId, id, now) => {
  const did = await setReminder(c.env.DB, accountId, id, on, now, ulid(Date.parse(now)));
  return did === 'done' ? null : did === 'late' ? fail(c, 422, 'too_late', 'It is too late for a reminder. Nothing was changed.') : fail(c, 404, 'not_found', 'There is no such event any more. Nothing was changed.');
}, on);

export const notices = new Hono<{ Bindings: Env }>()
  .get('/news', onLive(async (c, accountId, now) => {
    const tab = NewsTab.safeParse(c.req.query('tab') ?? 'all');
    return tab.success ? c.json({ ...envelope(c, now), ...await frontPage(c.env, accountId, tab.data, now) } satisfies News) : fail(c, 400, 'bad_tab', 'There is no such section.');
  }, news))
  .post('/news/:id/save', save(true)).delete('/news/:id/save', save(false))
  // By the story's id and never by an address, so nobody can have Pentad fetch something else.
  .get('/pictures/:id', async c => {
    const address = c.env.DATA_SOURCE !== 'live' ? null : await pictureOf(c.env.DB, c.req.param('id')), picture = address && await fetchPicture(address);
    return picture ? c.body(picture.bytes, 200, { 'content-type': picture.type, 'cache-control': 'private, max-age=86400' }) : fail(c, 404, 'not_found', 'There is no such picture.');
  })
  .get('/calendar', onLive(async (c, accountId, now) => {
    const week = c.req.query('week');
    if (week !== undefined && !Day.safeParse(week).success) return fail(c, 400, 'bad_week', 'There is no such week.');
    return c.json({ ...envelope(c, now), ...await readCalendar(c.env.DB, accountId, await watchedNames(c.env.DB, accountId), week, london(Date.parse(now)).date, now) } satisfies Calendar);
  }, calendar))
  .post('/reminders/:id', remind(true)).delete('/reminders/:id', remind(false))
  .get('/notifications', onLive(async (c, accountId, now) => c.json({ ...envelope(c, now), ...await readNotices(c.env.DB, accountId) } satisfies Notifications), notifications))
  .post('/notifications/read', onLive(async (c, accountId, now) => { await markAllRead(c.env.DB, accountId, now); return c.json({ ...envelope(c, now), unread: 0 } satisfies ReadAll); }))
  .get('/alerts', onLive(async (c, accountId, now) => {
    const asked: Newest['asked'] = {}, found = await readAlerts(c.env.DB, accountId, c.req.query('symbol') ?? '', latestOf(c, asked), now);
    return found ? c.json({ ...envelope(c, now), ...asked, ...found } satisfies Alerts) : fail(c, 404, 'not_in_universe', 'Pentad does not cover this stock or coin, or has no price for it.');
  }, alerts))
  .get('/alerts/all', onLive(async (c, accountId, now) => c.json({ ...envelope(c, now), ...await allAlerts(c.env.DB, accountId) } satisfies AlertCentre), c => c.json(demoAlertCentre(c.env.TRADING_MODE))))
  .post('/alerts', onLive(async (c, accountId, now) => {
    const body = AlertChange.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
    const got = await addAlert(c.env.DB, accountId, body.data, ulid(Date.parse(now)), latestOf(c), now);
    if ('alert' in got) return c.json({ ...envelope(c, now), alert: got.alert } satisfies AlertSaved, 201);
    if (got.refused === 'passed') return fail(c, 422, 'already_passed', `${body.data.symbol} is already ${got.direction} ${price(body.data.target)}. Nothing was changed.`);
    return got.refused === 'full' ? fail(c, 422, 'too_many', 'There are 50 alerts already. Remove one first. Nothing was changed.') : fail(c, 422, 'not_in_universe', 'Pentad does not cover this stock or coin, or has no price for it. Nothing was changed.');
  }))
  .delete('/alerts/:id', onLive(async (c, accountId, now) => {
    const alert = await removeAlert(c.env.DB, accountId, c.req.param('id')!, now);
    return alert ? c.json({ ...envelope(c, now), alert } satisfies AlertSaved) : fail(c, 404, 'not_found', 'There is no such alert. Nothing was changed.');
  }));
