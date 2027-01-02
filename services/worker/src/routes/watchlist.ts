// Screen 06: the watchlist and its order (APP-107). Its first five are the pinned names, which a pin moves up in the evening's research and puts before the
// manager; what is starred beyond them is followed on the screens alone. Neither ever touches a holding.
import type { Context } from 'hono';
import trading from '../../../../config/trading.json';
import { demoSaveWatchlist, demoStar, demoWatchlist } from '@pentad/shared/demo';
import { WATCHLIST_MOST, WatchlistChange, type StarSaved, type Watchlist } from '@pentad/shared/schemas';
import { behindTheFive } from '@pentad/shared/watched';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { nameOf } from '../storage/members.ts';
import { coveredOf, pinnedNames } from '../storage/names.ts';
import { SLOTS, WATCHED, saveWatched, star, unstar, watchedNames } from '../storage/watchlist.ts';
import { HELD, accountOf, named } from './rows.ts';

type C = Context<{ Bindings: Env }>;
interface Pin { symbol: string; name: string | null; held: number }
const asPin = (p: Pin): Watchlist['items'][number] => ({ ...named(p.symbol, p.name), held: p.held === 1 });

async function read(c: C, account: string | null, add: string | undefined): Promise<Watchlist> {
  const db = c.env.DB, all = account === null ? [] : (await db.prepare(`SELECT w.symbol, w.place, ${nameOf('w.symbol')} AS name, w.symbol IN ${HELD} AS held FROM ${WATCHED} w ORDER BY w.place, w.symbol`).bind(account).all<Pin & { place: number }>()).results;
  const wanted = add && !all.some(i => i.symbol === add && i.place < 1000) && (await coveredOf(db, [add])).has(add)
    ? await db.prepare(`SELECT ?2 AS symbol, ${nameOf('?2')} AS name, ?2 IN ${HELD} AS held`).bind(account ?? '', add).first<Pin>() : null;
  return {
    as_of: new Date().toISOString(), mode: c.env.TRADING_MODE, sample: false, slots: SLOTS, most: WATCHLIST_MOST, run_time: trading.run.RUN_TIME_LONDON,
    items: all.filter(i => i.place < 1000).map(asPin), more: all.filter(i => i.place >= 1000).map(asPin), adding: wanted && asPin(wanted),
  };
}

export async function watchlist(c: C): Promise<Response> {
  const add = c.req.query('add');
  return c.json(c.env.DATA_SOURCE === 'demo' ? demoWatchlist(c.env.TRADING_MODE, add) : await read(c, await accountOf(c.env.DB), add));
}

const refused = (c: C): Response => fail(c, 422, 'bad_watchlist', `The watchlist takes up to ${WATCHLIST_MOST} stocks and coins that Pentad covers, each once. Nothing was changed.`);

/** Saves every name in its order: the whole list or nothing. A name that has left the universe may keep its place and cannot be added. */
export async function saveWatchlist(c: C): Promise<Response> {
  const body = WatchlistChange.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return fail(c, 400, 'bad_change', 'That change was not understood. Nothing was changed.');
  const { symbols, more } = body.data;
  if (c.env.DATA_SOURCE === 'demo') { const saved = demoSaveWatchlist(c.env.TRADING_MODE, symbols, more); return saved ? c.json(saved) : refused(c); }
  const db = c.env.DB, account = await ensureAccount(c.env), asked = [...symbols, ...more ?? []];
  const [five, watched, covered] = await Promise.all([pinnedNames(db, account), watchedNames(db, account), coveredOf(db, asked)]), kept = new Set(watched), before = { five, more: watched.filter(s => !five.includes(s)) };
  // Without `more` what is followed stays, and counts all the same.
  const rest = more ?? behindTheFive(before, symbols, WATCHLIST_MOST).more;
  if (symbols.length > SLOTS || symbols.length + rest.length > WATCHLIST_MOST || asked.some(s => !covered.has(s) && !kept.has(s))) return refused(c);
  await saveWatched(db, account, before, symbols, rest, new Date().toISOString());
  return c.json(await read(c, account, undefined));
}

/** The star of one name: `PUT` puts it on the list, `DELETE` takes it off. Twice does no harm. The answer is short, because it is kept with its key. */
export async function setStar(c: C): Promise<Response> {
  const on = c.req.method === 'PUT', symbol = c.req.param('symbol') ?? '';
  if (c.env.DATA_SOURCE === 'demo') return demoStar(symbol, on) ? c.json({ symbol, on } satisfies StarSaved) : refused(c);
  const db = c.env.DB, account = await ensureAccount(c.env), now = new Date().toISOString();
  if (!on) await unstar(db, account, symbol, now);
  else {
    if (!(await coveredOf(db, [symbol])).has(symbol)) return refused(c);
    await star(db, account, symbol, now);
  }
  return on && !(await watchedNames(db, account)).includes(symbol) ? fail(c, 422, 'watchlist_full', `Your watchlist is full at ${WATCHLIST_MOST}. Take one off first. Nothing was changed.`) : c.json({ symbol, on } satisfies StarSaved);
}
