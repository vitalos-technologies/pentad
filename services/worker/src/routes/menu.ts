import type { Context } from 'hono';
import { demoMenu } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { noDataYet } from '../respond.ts';

/** Screen 02. */
export const menu = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoMenu(c.env.TRADING_MODE)) : noDataYet(c));
