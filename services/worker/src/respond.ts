import type { Context } from 'hono';
import type { ErrorBody } from '@pentad/shared/schemas';
import type { Env } from './env.ts';

/** An error the Owner can read (API-003). */
export const fail = (c: Pick<Context, 'json'>, status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503, code: string, message: string): Response =>
  c.json({ error: { code, message } } satisfies ErrorBody, status);

/** Real data has not arrived for this screen. The sample is never shown in its place. The mode is known all the same (APP-002). */
export const noDataYet = (c: Pick<Context<{ Bindings: Env }>, 'json' | 'env'>): Response =>
  c.json({ error: { code: 'no_data_yet', message: 'There is no real data yet.' }, mode: c.env.TRADING_MODE } satisfies ErrorBody, 503);
