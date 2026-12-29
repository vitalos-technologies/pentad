// Migration 0004 on D1: the newest event decides, and a corrected news item is a new row.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { appendOnce } from '../src/storage/journal.ts';

const T = (minute: number): string => `2026-12-29T10:0${minute}:00Z`;

const event = (table: string, id: string, owner: string, status: string, minute: number): Promise<boolean> =>
  appendOnce(env.DB, table, { id, [table === 'order_events' ? 'order_id' : 'proposal_id']: owner, status, created_at: T(minute) });

test('a proposal: its first status, then the event written last; an end stands, and only `closed` follows it', async () => {
  await appendOnce(env.DB, 'proposals', { id: 'p1', run_id: 'r', account_id: 'a', call_id: 'c', symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', created_at: T(0) });
  const status = (): Promise<unknown> => env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'p1'").first('status');
  expect(await status()).toBe('awaiting_approval');
  await event('proposal_events', 'pe1', 'p1', 'approved', 3);
  await event('proposal_events', 'pe2', 'p1', 'failed_recheck', 1); // written later, with an earlier time
  expect(await status()).toBe('failed_recheck');
  await event('proposal_events', 'pe3', 'p1', 'confirmed', 4);
  await event('proposal_events', 'pe4', 'p1', 'approved', 5);
  await event('proposal_events', 'other', 'p2', 'skipped', 6);
  expect(await status()).toBe('confirmed');
  await event('proposal_events', 'pe5', 'p1', 'closed', 7);
  expect(await status()).toBe('closed');
});

test('a proposal ends once: confirmed, skipped and expired shut each other out', async () => {
  await event('proposal_events', 'e1', 'p9', 'skipped', 1);
  for (const status of ['confirmed', 'skipped', 'expired']) await expect(event('proposal_events', `e-${status}`, 'p9', status, 2)).rejects.toThrow('journal is immutable: proposal_events');
  expect(await event('proposal_events', 'e1', 'p9', 'skipped', 3)).toBe(false);
});

const order = (id: string, purpose: string, proposal_id: string | null): Promise<boolean> =>
  appendOnce(env.DB, 'orders', { id, account_id: 'a', proposal_id, client_order_id: `c-${id}`, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'buy', purpose, order_type: 'limit', time_in_force: 'day', qty: '1', created_at: T(0) });

test('a proposal sends one order; stops and orders from elsewhere are not counted', async () => {
  await order('one', 'entry', 'p5');
  for (const purpose of ['entry', 'exit']) await expect(order(`two-${purpose}`, purpose, 'p5')).rejects.toThrow('journal is immutable: orders');
  expect([await order('s1', 'stop', 'p5'), await order('s2', 'stop', 'p5'), await order('x1', 'exit', null), await order('x2', 'exit', null)]).toEqual([true, true, true, true]);
});

test('an order has no status until the broker is heard from; then the event written last, and an end stands', async () => {
  await order('o1', 'entry', 'p6');
  const status = (): Promise<unknown> => env.DB.prepare("SELECT status FROM v_order_status WHERE order_id = 'o1'").first('status');
  expect(await status()).toBeNull();
  await event('order_events', 'z', 'o1', 'accepted', 1);
  await event('order_events', 'b', 'o1', 'queued', 1);
  expect(await status()).toBe('queued');
  await event('order_events', 'c', 'o1', 'filled', 2);
  await event('order_events', 'd', 'o1', 'queued', 3);
  expect(await status()).toBe('filled');
});

test('the switch is read for each account by itself, and an account that never used it has no row', async () => {
  for (const [id, account_id, state, minute] of [['v1', 'x', 'on', 1], ['v2', 'x', 'off', 2], ['v3', 'y', 'on', 1]] as const) await appendOnce(env.DB, 'switch_events', { id, account_id, state, cause: 'owner', created_at: T(minute) });
  const { results } = await env.DB.prepare("SELECT account_id, state FROM v_switch_state WHERE account_id IN ('x', 'y', 'z') ORDER BY account_id").all();
  expect(results).toEqual([{ account_id: 'x', state: 'off' }, { account_id: 'y', state: 'on' }]);
});

test('a loss day is written once for an account and day', async () => {
  const day = { id: 'l1', account_id: 'a', london_date: '2026-12-29', breached_at: T(1), baseline_cents: 100, net_flows_cents: 0, value_cents: 98 };
  expect([await appendOnce(env.DB, 'loss_days', day), await appendOnce(env.DB, 'loss_days', day)]).toEqual([true, false]);
  await expect(appendOnce(env.DB, 'loss_days', { ...day, id: 'l2' })).rejects.toThrow('journal is immutable: loss_days');
});

test('a corrected news item is a second row; the same fetch twice is not', async () => {
  const add = (id: string, at: string): Promise<unknown> => env.DB.prepare("INSERT INTO news_items (id, provider, provider_id, headline, url, published_at, headline_key, fetched_at) VALUES (?, 'alpaca', '7', 'h', 'u', 't', 'k', ?)").bind(id, at).run();
  await add('n1', T(1));
  await add('n2', T(2));
  await expect(add('n3', T(2))).rejects.toThrow('UNIQUE');
});
