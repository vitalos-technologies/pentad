import type { Context } from 'hono';
import { demoCalendar, demoNews, demoNotifications } from '@pentad/shared/demo';
import { Day, NewsTab } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';

type C = Context<{ Bindings: Env }>;

/** Screen 07. */
export function news(c: C): Response {
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  const tab = NewsTab.safeParse(c.req.query('tab') ?? 'all');
  return tab.success ? c.json(demoNews(c.env.TRADING_MODE, tab.data)) : fail(c, 400, 'bad_tab', 'There is no such section.');
}
/** Screen 08: the week that holds the day asked for. */
export function calendar(c: C): Response {
  const week = c.req.query('week');
  if (week !== undefined && !Day.safeParse(week).success) return fail(c, 400, 'bad_week', 'There is no such week.');
  return c.env.DATA_SOURCE === 'demo' ? c.json(demoCalendar(c.env.TRADING_MODE, week)) : noDataYet(c);
}
/** Screen 12. */
export const notifications = (c: C): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoNotifications(c.env.TRADING_MODE)) : noDataYet(c));
