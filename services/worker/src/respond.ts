import type { Context } from 'hono';
import type { ErrorBody } from '@pentad/shared/schemas';

/** An error the Owner can read (API-003). */
export const fail = (c: Pick<Context, 'json'>, status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503, code: string, message: string): Response =>
  c.json({ error: { code, message } } satisfies ErrorBody, status);

/** Real data has not arrived for this screen. The sample is never shown in its place. */
export const noDataYet = (c: Pick<Context, 'json'>): Response => fail(c, 503, 'no_data_yet', 'There is no real data yet.');
