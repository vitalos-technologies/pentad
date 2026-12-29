import type { Context } from 'hono';
import { demoCalendar, demoNews, demoNotifications, demoRun, demoScorecard } from '@pentad/shared/demo';
import { Day, NewsTab, ScoreRange } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';

type C<P extends string = string> = Context<{ Bindings: Env }, P>;

/** Screen 14: `latest`, or one run by its id. */
export function run(c: C<'/api/runs/:id'>): Response {
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  const found = demoRun(c.env.TRADING_MODE, c.req.param('id'));
  return found ? c.json(found) : fail(c, 404, 'not_found', 'There is no such run.');
}
/** Screen 20. */
export function scorecard(c: C): Response {
  const range = ScoreRange.safeParse(c.req.query('range') ?? 'all');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  return c.env.DATA_SOURCE === 'demo' ? c.json(demoScorecard(c.env.TRADING_MODE, range.data)) : noDataYet(c);
}
/** Screen 07. */
export function news(c: C): Response {
  const tab = NewsTab.safeParse(c.req.query('tab') ?? 'watchlist');
  if (!tab.success) return fail(c, 400, 'bad_tab', 'There is no such list.');
  return c.env.DATA_SOURCE === 'demo' ? c.json(demoNews(c.env.TRADING_MODE, tab.data)) : noDataYet(c);
}
/** Screen 08: the week that holds the day asked for. */
export function calendar(c: C): Response {
  const week = c.req.query('week');
  if (week !== undefined && !Day.safeParse(week).success) return fail(c, 400, 'bad_week', 'There is no such week.');
  return c.env.DATA_SOURCE === 'demo' ? c.json(demoCalendar(c.env.TRADING_MODE, week)) : noDataYet(c);
}
/** Screen 12. */
export const notifications = (c: C): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoNotifications(c.env.TRADING_MODE)) : noDataYet(c));
