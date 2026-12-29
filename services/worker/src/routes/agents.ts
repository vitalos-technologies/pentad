import type { Context } from 'hono';
import { demoAgents } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { noDataYet } from '../respond.ts';

/** Screen 13. */
export const agents = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoAgents(c.env.TRADING_MODE)) : noDataYet(c));
