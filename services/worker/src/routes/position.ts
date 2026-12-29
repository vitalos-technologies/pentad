import type { Context } from 'hono';
import { demoPosition } from '@pentad/shared/demo';
import { ChartRange } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail, noDataYet } from '../respond.ts';

/** Screen 04: one holding, with its price line for the range asked for. */
export function position(c: Context<{ Bindings: Env }, '/api/positions/:symbol'>): Response {
  const range = ChartRange.safeParse(c.req.query('range') ?? 'All');
  if (!range.success) return fail(c, 400, 'bad_range', 'There is no such range.');
  if (c.env.DATA_SOURCE !== 'demo') return noDataYet(c);
  const found = demoPosition(c.env.TRADING_MODE, c.req.param('symbol'), range.data);
  return found ? c.json(found) : fail(c, 404, 'not_held', 'You do not hold this name.');
}
