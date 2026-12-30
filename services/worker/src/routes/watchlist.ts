// Screen 06: the pinned names and their order (APP-107). A pin moves a name up in the evening's research and on Today; it
// never touches a holding.
import type { Context } from 'hono';
import trading from '../../../../config/trading.json';
import { demoSaveWatchlist, demoWatchlist } from '@pentad/shared/demo';
import { WatchlistChange, type Watchlist } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { nameOf } from '../storage/members.ts';
import { coveredOf, pinnedNames } from '../storage/names.ts';
import { ownerDid } from '../storage/owner.ts';
import { HELD, accountOf, named } from './rows.ts';

type C = Context<{ Bindings: Env }>;
const SLOTS = trading.watchlist.WATCHLIST_SLOTS;
interface Pin { symbol: string; name: string | null; held: number }
const asPin = (p: Pin): Watchlist['items'][number] => ({ ...named(p.symbol, p.name), held: p.held === 1 });

async function read(c: C, account: string | null, add: string | undefined): Promise<Watchlist> {
  const db = c.env.DB, items = account === null ? [] : (await db.prepare(`SELECT w.symbol, ${nameOf('w.symbol')} AS name, w.symbol IN ${HELD} AS held FROM watchlist_items w WHERE w.account_id = ?1 ORDER BY w.slot`).bind(account).all<Pin>()).results;
  const wanted = add && !items.some(i => i.symbol === add) && (await coveredOf(db, [add])).has(add)
    ? await db.prepare(`SELECT ?2 AS symbol, ${nameOf('?2')} AS name, ?2 IN ${HELD} AS held`).bind(account ?? '', add).first<Pin>() : null;
  return { as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: false, slots: SLOTS, run_time: trading.run.RUN_TIME_LONDON, items: items.map(asPin), adding: wanted && asPin(wanted) };
}

export async function watchlist(c: C): Promise<Response> {
  const add = c.req.query('add');
  return c.json(c.env.DATA_SOURCE === 'demo' ? demoWatchlist(c.env.TRADING_MODE, add) : await read(c, await accountOf(c.env.DB), add));
}

/** Saves every pinned name in its order: the whole list or nothing. A name that has left the universe may keep its slot and cannot be added. */
export async function saveWatchlist(c: C): Promise<Response> {
  const body = WatchlistChange.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
  const { symbols } = body.data, refused = (): Response => fail(c, 422, 'bad_watchlist', 'The watchlist takes names Pentad covers, one to a slot. Nothing was changed.');
  if (c.env.DATA_SOURCE === 'demo') { const saved = demoSaveWatchlist(c.env.TRADING_MODE, symbols); return saved ? c.json(saved) : refused(); }
  const db = c.env.DB, account = await ensureAccount(c.env);
  const before = await pinnedNames(db, account), kept = new Set(before), covered = await coveredOf(db, symbols);
  if (symbols.length > SLOTS || symbols.some(s => !covered.has(s) && !kept.has(s))) return refused();
  const now = new Date().toISOString();
  await db.batch([
    ownerDid(db, account, 'pin', { kind: 'watchlist' }, { before, after: symbols }, now),
    db.prepare('DELETE FROM watchlist_items WHERE account_id = ?').bind(account),
    db.prepare("INSERT INTO watchlist_items (account_id, slot, symbol, updated_at) SELECT ?1, key + 1, value, ?3 FROM json_each(?2)").bind(account, JSON.stringify(symbols), now),
  ]);
  return c.json(await read(c, account, undefined));
}
