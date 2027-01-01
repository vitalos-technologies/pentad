// Screen 28: saved watchlists (APP-228, APP-254). They change no pin, no holding, no alert, and nothing about what is researched or may be bought.
import { Hono, type Context } from 'hono';
import trading from '../../../../config/trading.json';
import { demoSavedLists } from '@pentad/shared/demo';
import { ListChange, ListRemoval, NewList, type SavedLists } from '@pentad/shared/schemas';
import type { Env } from '../env.ts';
import { fail } from '../respond.ts';
import { ensureAccount } from '../storage/account.ts';
import { MOST_LISTS, changeList, makeList, readLists, removeList, type StoredList } from '../storage/lists.ts';
import { coveredOf, heldNames, named, pinnedNames, shownNames } from '../storage/names.ts';
import { accountOf } from './rows.ts';

type C = Context<{ Bindings: Env }>;
const SLOTS = trading.watchlist.WATCHLIST_SLOTS;

async function answer(c: C, account: string | null): Promise<Response> {
  const { DB: db, TRADING_MODE: mode } = c.env, envelope = { as_of: new Date().toISOString(), mode, sample: false, most: MOST_LISTS, slots: SLOTS };
  if (account === null) return c.json({ ...envelope, lists: [], pinned: [] } satisfies SavedLists);
  const [lists, names, held, pinned] = await Promise.all([readLists(db, account), shownNames(db), heldNames(db, account), pinnedNames(db, account)]);
  return c.json({ ...envelope, pinned, lists: lists.map(({ symbols, ...l }) => ({ ...l, names: symbols.map(s => ({ ...named(names, s), held: held.has(s) })) })) } satisfies SavedLists);
}

const misread = (c: C): Response => fail(c, 400, 'bad_change', `That change was not understood. A list has a name of at most 40 characters, in plain text, and at most 50 stocks and coins. Nothing was changed.`);
/** A name that left the universe may stay in a list and cannot be added; two lists are never called the same. Null when it may be saved. */
async function refusal(c: C, lists: readonly StoredList[], id: string | null, name: string, symbols: readonly string[]): Promise<Response | null> {
  if (lists.some(l => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) return fail(c, 422, 'same_name', 'There is a list with that name already. Nothing was changed.');
  const covered = await coveredOf(c.env.DB, symbols), kept = new Set(lists.find(l => l.id === id)?.symbols);
  return symbols.every(s => covered.has(s) || kept.has(s)) ? null : fail(c, 422, 'not_in_universe', 'A list takes stocks and coins that Pentad covers. Nothing was changed.');
}

export const savedLists = new Hono<{ Bindings: Env }>()
  .get('/', async c => (c.env.DATA_SOURCE === 'demo' ? c.json(demoSavedLists(c.env.TRADING_MODE)) : answer(c, await accountOf(c.env.DB))))
  .post('/', async c => {
    const body = NewList.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return misread(c);
    if (c.env.DATA_SOURCE === 'demo') return c.json(demoSavedLists(c.env.TRADING_MODE), 201);
    const db = c.env.DB, account = await ensureAccount(c.env), { name, symbols } = body.data, no = await refusal(c, await readLists(db, account), null, name, symbols);
    if (no) return no;
    return await makeList(db, account, name, symbols, new Date().toISOString()) ? answer(c, account) : await refusal(c, await readLists(db, account), null, name, symbols) ?? fail(c, 422, 'too_many', `There are ${MOST_LISTS} lists already. Remove one first. Nothing was changed.`);
  })
  .put('/:id', async c => {
    const body = ListChange.safeParse(await c.req.json().catch(() => null)), id = c.req.param('id');
    if (!body.success) return misread(c);
    if (c.env.DATA_SOURCE === 'demo') return c.json(demoSavedLists(c.env.TRADING_MODE));
    const db = c.env.DB, account = await ensureAccount(c.env), { version, name, symbols } = body.data, no = await refusal(c, await readLists(db, account), id, name, symbols);
    return no ?? (await changeList(db, account, id, version, name, symbols, new Date().toISOString()) ? answer(c, account) : await refusal(c, await readLists(db, account), id, name, symbols) ?? elsewhere(c));
  })
  .delete('/:id', async c => {
    const body = ListRemoval.safeParse(await c.req.json().catch(() => null));
    if (!body.success) return misread(c);
    if (c.env.DATA_SOURCE === 'demo') return c.json(demoSavedLists(c.env.TRADING_MODE));
    const account = await ensureAccount(c.env);
    return await removeList(c.env.DB, account, c.req.param('id'), body.data.version, new Date().toISOString()) ? answer(c, account) : elsewhere(c);
  });
const elsewhere = (c: C): Response => fail(c, 409, 'changed_elsewhere', 'This list was changed or removed since you opened it. Nothing was changed. Go back to see it as it is now.');
