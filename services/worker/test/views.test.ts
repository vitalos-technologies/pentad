// Migration 0004 on D1: the newest event decides, and a corrected news item is a new row.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { appendOnce } from '../src/storage/journal.ts';

const T = (minute: number): string => `2026-12-29T10:0${minute}:00Z`;

const event = (table: string, id: string, owner: string, status: string, minute: number): Promise<boolean> =>
  appendOnce(env.DB, table, { id, [table === 'order_events' ? 'order_id' : 'proposal_id']: owner, status, created_at: T(minute) });

const propose = (id: string, over: Partial<{ account_id: string; symbol: string; initial_status: string }> = {}): Promise<boolean> =>
  appendOnce(env.DB, 'proposals', { id, run_id: 'r', account_id: 'a', call_id: 'c', symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', created_at: T(0), ...over });

test('a proposal: its first status, then the event written last; an end stands, and only `closed` follows it', async () => {
  await propose('p1');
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
  await propose('p9');
  await event('proposal_events', 'e1', 'p9', 'skipped', 1);
  for (const status of ['confirmed', 'skipped', 'expired']) await expect(event('proposal_events', `e-${status}`, 'p9', status, 2)).rejects.toThrow('journal is immutable: proposal_events');
  expect(await event('proposal_events', 'e1', 'p9', 'skipped', 3)).toBe(false);
});

const approved = async (id: string): Promise<void> => { await propose(id); await event('proposal_events', `yes-${id}`, id, 'confirmed', 1); };
const order = (id: string, purpose: string, proposal_id: string | null, over: { account_id?: string; symbol?: string } = {}): Promise<boolean> =>
  appendOnce(env.DB, 'orders', { id, account_id: 'a', proposal_id, client_order_id: `c-${id}`, broker: 'fake', mode: 'paper', symbol: 'NOVA', ...over, side: 'buy', purpose, order_type: 'limit', time_in_force: 'day', qty: '1', created_at: T(0) });

test('a proposal sends one order; stops and orders from elsewhere are not counted', async () => {
  await approved('p5');
  await order('one', 'entry', 'p5');
  for (const purpose of ['entry', 'exit']) await expect(order(`two-${purpose}`, purpose, 'p5')).rejects.toThrow('journal is immutable: orders');
  expect([await order('s1', 'stop', 'p5'), await order('s2', 'stop', 'p5'), await order('x1', 'external', null), await order('x2', 'stop', null)]).toEqual([true, true, true, true]);
});

const REFUSED = 'order refused: no confirmed proposal', NO_YES = 'confirmation refused';

test('RSK-002: the database refuses an order nobody approved', async () => {
  await approved('ok');
  await propose('unconfirmed');
  await propose('blocked', { initial_status: 'blocked' });
  await approved('ended');
  await event('proposal_events', 'ended-closed', 'ended', 'closed', 2);
  for (const purpose of ['entry', 'exit']) {
    for (const [n, proposal, over] of [[1, null], [2, null], [3, 'unconfirmed'], [4, 'blocked'], [5, 'missing'], [6, 'ended'], [7, 'ok', { account_id: 'b' }], [8, 'ok', { symbol: 'MERI' }]] as [number, string | null, { account_id?: string; symbol?: string }?][]) {
      await expect(order(`bad-${purpose}-${n}`, purpose, proposal, over), `${purpose} ${n}`).rejects.toThrow(REFUSED);
    }
  }
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE id LIKE 'bad-%'").first('n')).toBe(0);
  expect(await order('good', 'entry', 'ok')).toBe(true);
});

test('RSK-002: a proposal that is blocked, closed or missing cannot be confirmed', async () => {
  await propose('b1', { initial_status: 'blocked' });
  await propose('c1');
  await event('proposal_events', 'c1-closed', 'c1', 'closed', 1);
  for (const id of ['b1', 'c1', 'nowhere']) await expect(event('proposal_events', `yes-${id}`, id, 'confirmed', 2), id).rejects.toThrow(NO_YES);
});

test('a yes and its order go in together, in one batch; without the yes the whole batch is refused', async () => {
  const yes = (id: string): D1PreparedStatement => env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?, ?, 'confirmed', ?)").bind(`yes-${id}`, id, T(1));
  const buy = (id: string): D1PreparedStatement => env.DB.prepare("INSERT INTO orders (id, account_id, proposal_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1, 'a', ?1, ?1, 'fake', 'paper', 'NOVA', 'buy', 'entry', 'limit', 'day', '1', ?2)").bind(id, T(1));
  await propose('both');
  await propose('backwards');
  await env.DB.batch([yes('both'), buy('both')]);
  expect(await env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'both'").first('status')).toBe('confirmed');
  await expect(env.DB.batch([buy('backwards'), yes('backwards')])).rejects.toThrow(REFUSED);
  expect(await env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'backwards'").first('status')).toBe('awaiting_approval');
});

test('an order has no status until the broker is heard from; then the event written last, and an end stands', async () => {
  await approved('p6');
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
