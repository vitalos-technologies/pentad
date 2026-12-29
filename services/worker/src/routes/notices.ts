// Screens 07, 08, 11 and 12 on real data: what they read, and what their buttons change. On the sample each hands on to the
// sample's own answer. Nothing here places an order or goes near one.
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { price } from '@pentad/core/format';
import { AlertChange, Day, NewsTab, type AlertSaved, type Alerts, type Calendar, type Marked, type News, type Notifications, type ReadAll } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { ProviderClient } from '../providers/client.ts';
import { LatestPrices } from '../providers/latest.ts';
import { fail, noDataYet } from '../respond.ts';
import { alerts } from './markets.ts';
import { calendar, news, notifications } from './reports.ts';
import { london } from '../run/schedule.ts';
import { ensureAccount } from '../storage/account.ts';
import { addAlert, readAlerts, removeAlert, type Latest } from '../storage/alerts.ts';
import { ulid } from '../storage/ids.ts';
import { hasAny } from '../storage/names.ts';
import { ownerDid } from '../storage/owner.ts';
import { readCalendar, setReminder } from '../storage/read-calendar.ts';
import { readNews, saveNews } from '../storage/read-news.ts';
import { markAllRead, readNotices } from '../storage/read-notices.ts';

type C = Context<{ Bindings: Env }>;
/** On the sample its own answer is given: `sample` for a read, the next handler for a change. Before there is a universe or a notice there is nothing real to show. */
const onLive = (answer: (c: C, accountId: string, now: string) => Promise<Response>, sample?: (c: C) => Response): MiddlewareHandler<{ Bindings: Env }> => async (c, next) => {
  if (c.env.DATA_SOURCE === 'demo') { if (sample) return sample(c); await next(); return undefined; }
  if (!await hasAny(c.env.DB)) return sample ? noDataYet(c) : fail(c, 503, 'no_data_yet', 'There is no real data yet. Nothing was changed.');
  return answer(c, await ensureAccount(c.env), new Date().toISOString());
};
/** A change that went well is in the journal with what was asked (JRN-005). `subject` is what kind of thing it was about. */
const onChange = (action: string, subject: string, answer: (c: C, accountId: string, now: string) => Promise<Response>): MiddlewareHandler<{ Bindings: Env }> => onLive(async (c, accountId, now) => {
  const asked = await c.req.raw.clone().json().catch(() => ({})) as object, res = await answer(c, accountId, now), id = c.req.param('id');
  if (res.ok) await ownerDid(c.env.DB, accountId, action, { kind: subject, ...(id !== undefined && { id }) }, asked, now).run();
  return res;
});
const envelope = (c: C, now: string): { as_of: string; mode: 'paper' | 'live'; sample: boolean } => ({ as_of: now, mode: c.env.TRADING_MODE, sample: false });

/** A few seconds at most: the last close stands in when the newest price does not come. */
const latestOf = (c: C): Latest => async symbol => c.env.DATA_SOURCE !== 'live' ? null : (await new LatestPrices(() => new ProviderClient(c.env, { patienceMs: 5000 })).latest([symbol])).get(symbol) ?? null;

const mark = (what: [subject: string, set: string, unset: string], change: (c: C, accountId: string, id: string, now: string) => Promise<Response | null>, on: boolean): MiddlewareHandler<{ Bindings: Env }> => onChange(on ? what[1] : what[2], what[0], async (c, accountId, now) => {
  const id = c.req.param('id')!; // both routes that use this have an :id
  return await change(c, accountId, id, now) ?? c.json({ ...envelope(c, now), id, on } satisfies Marked);
});
const save = (on: boolean): MiddlewareHandler<{ Bindings: Env }> => mark(['news', 'news_saved', 'news_unsaved'], async (c, accountId, id, now) => (await saveNews(c.env.DB, accountId, id, on, now) ? null : fail(c, 404, 'not_found', 'There is no such story. Nothing was changed.')), on);
const remind = (on: boolean): MiddlewareHandler<{ Bindings: Env }> => mark(['event', 'reminder_set', 'reminder_removed'], async (c, accountId, id, now) => {
  const did = await setReminder(c.env.DB, accountId, id, on, now, ulid(Date.parse(now)));
  return did === 'done' ? null : did === 'late' ? fail(c, 422, 'too_late', 'It is too late for a reminder. Nothing was changed.') : fail(c, 404, 'not_found', 'There is no such event any more. Nothing was changed.');
}, on);

export const notices = new Hono<{ Bindings: Env }>()
  .get('/news', onLive(async (c, accountId, now) => {
    const tab = NewsTab.safeParse(c.req.query('tab') ?? 'watchlist');
    if (!tab.success) return fail(c, 400, 'bad_tab', 'There is no such list.');
    return c.json({ ...envelope(c, now), tab: tab.data, ...await readNews(c.env, accountId, tab.data, now) } satisfies News);
  }, news))
  .post('/news/:id/save', save(true)).delete('/news/:id/save', save(false))
  .get('/calendar', onLive(async (c, accountId, now) => {
    const week = c.req.query('week');
    if (week !== undefined && !Day.safeParse(week).success) return fail(c, 400, 'bad_week', 'There is no such week.');
    return c.json({ ...envelope(c, now), ...await readCalendar(c.env.DB, accountId, week, london(Date.parse(now)).date, now) } satisfies Calendar);
  }, calendar))
  .post('/reminders/:id', remind(true)).delete('/reminders/:id', remind(false))
  .get('/notifications', onLive(async (c, accountId, now) => c.json({ ...envelope(c, now), ...await readNotices(c.env.DB, accountId) } satisfies Notifications), notifications))
  .post('/notifications/read', onChange('all_read', 'notifications', async (c, accountId, now) => { await markAllRead(c.env.DB, accountId, now); return c.json({ ...envelope(c, now), unread: 0 } satisfies ReadAll); }))
  .get('/alerts', onLive(async (c, accountId, now) => {
    const found = await readAlerts(c.env.DB, accountId, c.req.query('symbol') ?? '', latestOf(c), now);
    return found ? c.json({ ...envelope(c, now), ...found } satisfies Alerts) : fail(c, 404, 'not_in_universe', 'Pentad does not cover this name, or has no price for it.');
  }, alerts))
  .post('/alerts', onChange('alert_added', 'alert', async (c, accountId, now) => {
    const body = AlertChange.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
    const got = await addAlert(c.env.DB, accountId, body.data, ulid(Date.parse(now)), latestOf(c), now);
    if ('alert' in got) return c.json({ ...envelope(c, now), alert: got.alert } satisfies AlertSaved, 201);
    if (got.refused === 'passed') return fail(c, 422, 'already_passed', `${body.data.symbol} is already ${got.direction} ${price(body.data.target)}. Nothing was changed.`);
    return got.refused === 'full' ? fail(c, 422, 'too_many', 'There are 50 alerts already. Remove one first. Nothing was changed.') : fail(c, 422, 'not_in_universe', 'Pentad does not cover this name, or has no price for it. Nothing was changed.');
  }))
  .delete('/alerts/:id', onChange('alert_removed', 'alert', async (c, accountId, now) => {
    const alert = await removeAlert(c.env.DB, accountId, c.req.param('id')!);
    return alert ? c.json({ ...envelope(c, now), alert } satisfies AlertSaved) : fail(c, 404, 'not_found', 'There is no such alert. Nothing was changed.');
  }));
