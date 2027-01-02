// `GET /api/names`: what a search field finds a name in, on the phone. It takes no question, so nothing that is typed gets into an address or a log.
import type { Context } from 'hono';
import { demoNames } from '@pentad/shared/demo';
import type { Names } from '@pentad/shared/schemas';
import type { App } from '../env.ts';
import { shownNames, type ShownName } from '../storage/names.ts';
import { accountOf } from './rows.ts';

/** Traded in the account but never covered: made in the broker's own app, so Pentad knows no more than the ticker. */
export const tradedOutside = async (db: D1Database, accountId: string, covered: ReadonlyMap<string, ShownName>): Promise<string[]> =>
  (await db.prepare('SELECT DISTINCT symbol FROM external_events WHERE account_id = ? AND symbol IS NOT NULL ORDER BY symbol').bind(accountId).all<{ symbol: string }>()).results.map(r => r.symbol).filter(s => !covered.has(s));

/** Three trips to the database. */
export async function names(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoNames(mode));
  const [covered, account] = await Promise.all([shownNames(db), accountOf(db)]), outside = account === null ? [] : await tradedOutside(db, account, covered);
  return c.json({ as_of: new Date().toISOString(), mode, sample: false, names: [...[...covered.values()].map(({ symbol, sub }) => ({ symbol, sub, logo: null })), ...outside.map(symbol => ({ symbol, sub: symbol, logo: null }))] } satisfies Names);
}
