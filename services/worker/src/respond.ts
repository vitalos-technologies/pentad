import type { Context } from 'hono';
import type { ErrorBody } from '@pentad/shared/schemas';

/** An error the Owner can read (API-003). */
export const fail = (c: Pick<Context, 'json'>, status: 400 | 401 | 404 | 409 | 422 | 500 | 503, code: string, message: string): Response =>
  c.json({ error: { code, message } } satisfies ErrorBody, status);
