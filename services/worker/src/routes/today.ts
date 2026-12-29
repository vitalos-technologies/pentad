import type { Context } from 'hono';
import { demoToday } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';

/** Screen 01. */
export function today(c: Context<{ Bindings: Env }>): Response {
  if (c.env.DATA_SOURCE === 'demo') return c.json(demoToday(c.env.TRADING_MODE));
  return fail(c, 503, 'no_data_yet', 'There is no real data yet.');
}
