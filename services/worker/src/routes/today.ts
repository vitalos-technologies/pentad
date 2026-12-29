import type { Context } from 'hono';
import { demoToday } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { noDataYet } from '../respond.ts';

/** Screen 01. */
export function today(c: Context<{ Bindings: Env }>): Response {
  if (c.env.DATA_SOURCE === 'demo') return c.json(demoToday(c.env.TRADING_MODE));
  return noDataYet(c);
}
