// `GET /api/names`: what a search field finds a name in, on the phone. It takes no question, so nothing that is typed gets into an address or a log.
import type { Context } from 'hono';
import { demoNames } from '@pentad/shared/demo';
import type { Names } from '@pentad/shared/schemas';
import type { App } from '../env.ts';
import { shownNames } from '../storage/names.ts';

/** One trip to the database. */
export async function names(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoNames(mode));
  return c.json({ as_of: new Date().toISOString(), mode, sample: false, names: [...(await shownNames(db)).values()].map(({ symbol, sub }) => ({ symbol, sub, logo: null })) } satisfies Names);
}
