import type { Context } from 'hono';
import { demoPasskeys } from '@pentad/shared/demo';
import type { Env } from '../env.ts';
import { noDataYet } from '../respond.ts';

/** Every screen reads this (ADR-018). */
export const passkeys = (c: Context<{ Bindings: Env }>): Response => (c.env.DATA_SOURCE === 'demo' ? c.json(demoPasskeys(c.env.TRADING_MODE)) : noDataYet(c));
