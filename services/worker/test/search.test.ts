// `GET /api/search` (APP-222): what the phone looks through. It takes no question, so there is none to log or to answer late.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Names, SearchIndex } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import type { App } from '../src/env.ts';
import { names } from '../src/routes/names.ts';
import { search } from '../src/routes/search.ts';
import { bench, confirm, db, pid, type Bench } from './broker/bench.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.batch(['accounts', 'universe_members'].map(t => db.prepare(`DELETE FROM ${t}`))); });

const app = new Hono<App>().get('/search', search);
const get = async (query = ''): Promise<SearchIndex> => SearchIndex.parse(await (await app.request(`/search${query}`, {}, makeEnv({ DATA_SOURCE: 'live' }))).json());
/** The desk's own names go, so that each test names all there are. */
const start = async (): Promise<Bench> => { const b = await bench(); await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' }); await db.prepare('DELETE FROM universe_members').run(); return b; };
const member = (b: Bench, symbol: string, name: string, over: Record<string, string | null> = {}): Promise<unknown> => b.insert('universe_members', { id: pid(), universe_version: 'v', symbol, name, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', rank: 1, qty_step: '0.001', valid_from: '2026-12-01', valid_to: null, ...over });
const call = (b: Bench, symbol: string, action: string, at: string, account = b.account): Promise<unknown> => b.insert('calls', { id: pid(), run_id: `${account}-${at}-${symbol}`, account_id: account, symbol, action, reason: 'r', held: 0, opened: 0, created_at: at });

test('APP-222: nothing there yet: empty lists, before there is an account and after', async () => {
  expect(await get()).toMatchObject({ sample: false, names: [], orders: [], decisions: [], more_orders: false });
  await start();
  expect(await get()).toMatchObject({ names: [], orders: [], decisions: [] });
});

test('APP-222: every name once, as it is now, one that has left the list too; the newest decision on each, and only this account\'s', async () => {
  const b = await start();
  await member(b, 'NOVA', 'Old name', { valid_from: '2026-11-01', valid_to: '2026-12-01' }); await member(b, 'NOVA', 'Novaline');
  await member(b, 'GONE', 'Gone Inc.', { valid_to: '2026-12-20' }); await member(b, 'COIN/USD', 'Coin');
  await call(b, 'NOVA', 'buy', '2026-12-27T21:40:00Z'); await call(b, 'NOVA', 'hold', '2026-12-28T21:40:00Z'); await call(b, 'GONE', 'sell', '2026-12-19T21:40:00Z');
  await call(b, 'COIN/USD', 'buy', '2026-12-29T21:40:00Z', 'someone-else');
  const got = await get();
  expect(got.names.map(n => [n.symbol, n.sub, n.covered, n.held]).sort()).toEqual([['COIN/USD', 'Coin · Crypto', true, false], ['GONE', 'Gone Inc.', false, false], ['NOVA', 'Novaline', true, false]]);
  expect(got.decisions.map(x => [x.symbol, x.call, x.at])).toEqual([['GONE', 'sell', '2026-12-19T21:40:00Z'], ['NOVA', 'hold', '2026-12-28T21:40:00Z']]);
});

test('APP-222: an order stands there as in Order history, without its amount', async () => {
  const b = await bench(), id = pid();
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  const shown = await b.propose(id);
  await approve(b.desk, id);
  b.clock.now = new Date(Date.parse(b.clock.now) + 5_000).toISOString();
  const sent = await confirm(b.desk, id, shown);
  if ('refused' in sent) throw new Error('not sent');
  const { orders } = await get();
  expect(orders).toHaveLength(1);
  expect(orders[0]).toMatchObject({ id: sent.orderId, symbol: 'NOVA', side: 'buy', outside: false });
  expect(JSON.stringify(orders)).not.toMatch(/amount|cents/);
});

test('APP-222: a share traded only in the broker\'s own app, never covered, is found by its ticker, here and in the lists\' field', async () => {
  const b = await start();
  await member(b, 'NOVA', 'Novaline');
  for (const symbol of ['ODD', 'ODD', 'NOVA', null]) await b.insert('external_events', { id: pid(), account_id: b.account, kind: 'trade', symbol, amount_cents: 1, detail_json: '{}', created_at: '2026-12-28T10:00:00Z' });
  await b.insert('external_events', { id: pid(), account_id: 'someone-else', kind: 'trade', symbol: 'THEIRS', amount_cents: 1, detail_json: '{}', created_at: '2026-12-28T10:00:00Z' });
  expect((await get()).names.map(n => [n.symbol, n.sub, n.covered])).toEqual([['NOVA', 'Novaline', true], ['ODD', 'ODD', false]]);
  const lists = new Hono<App>().get('/names', names);
  expect(Names.parse(await (await lists.request('/names', {}, makeEnv({ DATA_SOURCE: 'live' }))).json()).names.map(n => n.symbol)).toEqual(['NOVA', 'ODD']);
});

test('APP-222: a question in the address changes nothing, and the sample is one', async () => {
  const b = await start();
  await member(b, 'NOVA', 'Novaline');
  expect((await get('?q=zebra')).names).toHaveLength(1);
  expect(SearchIndex.parse(await (await ask('/api/search')).json())).toMatchObject({ sample: true });
});
