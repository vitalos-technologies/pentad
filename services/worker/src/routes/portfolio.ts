import type { Context } from 'hono';
import { demoPortfolio } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { noDataYet } from '../respond.ts';

/** Screen 03. */
export const portfolio = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoPortfolio(c.env.TRADING_MODE)) : noDataYet(c));
