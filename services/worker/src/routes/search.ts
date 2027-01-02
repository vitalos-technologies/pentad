// `GET /api/search` (APP-222): what Search looks through. It takes nothing: the phone searches by itself, so what is typed reaches no address, no log and no database.
import type { Context } from 'hono';
import { demoSearch } from '@pentad/shared/demo';
import type { SearchIndex } from '@pentad/shared/schemas';
import type { App } from '../env.ts';
import { heldNames, shownNames } from '../storage/names.ts';
import { tradedOutside } from './names.ts';
import { list } from './orders.ts';
import { accountOf } from './rows.ts';

/** About a year of them, at three new trades a day at most. */
const ORDERS = 500;

/** Nine trips to the database, none to the broker. */
export async function search(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoSearch(mode));
  const [names, account] = await Promise.all([shownNames(db), accountOf(db)]);
  const [held, orders, outside, decisions] = account === null ? [new Set<string>(), [], [], []] : await Promise.all([
    heldNames(db, account), list(db, account, mode).then(l => l.orders), tradedOutside(db, account, names),
    // One step into the index for each name, however many decisions there are.
    db.prepare(`SELECT k.symbol, k.run_id, k.action AS call, k.created_at AS at FROM json_each(?2) m
      JOIN calls k ON k.rowid = (SELECT x.rowid FROM calls x WHERE x.account_id = ?1 AND x.symbol = m.value ORDER BY x.created_at DESC, x.rowid DESC LIMIT 1) ORDER BY k.symbol`)
      .bind(account, JSON.stringify([...names.keys()])).all<SearchIndex['decisions'][number]>().then(r => r.results),
  ]);
  return c.json({
    as_of: new Date().toISOString(), mode, sample: false,
    names: [
      ...[...names.values()].map(n => ({ symbol: n.symbol, sub: n.sub, logo: null, name: n.name, held: held.has(n.symbol), covered: n.current })),
      ...outside.map(symbol => ({ symbol, sub: symbol, logo: null, name: symbol, held: held.has(symbol), covered: false })),
    ],
    orders: orders.slice(0, ORDERS).map(({ id, symbol, side, status, filled_qty, created_at, outside }) => ({ id, symbol, side, status, filled_qty, created_at, outside })), more_orders: orders.length > ORDERS,
    decisions,
  } satisfies SearchIndex);
}
