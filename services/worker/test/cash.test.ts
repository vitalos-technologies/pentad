// `GET /api/cash` (APP-224): the cash at the start, and each thing that changed it, once. It comes to what reconciliation comes to.
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Cash } from '@pentad/shared/schemas';
import { approve } from '../src/broker/decide.ts';
import { reconcile } from '../src/broker/reconcile.ts';
import { tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { cash } from '../src/routes/cash.ts';
import { MORNING, bench, confirm, db, pid, quoted, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); await db.prepare('DELETE FROM accounts').run(); });
const ask = (b: Bench | null, query = ''): Promise<Response> => Promise.resolve(new Hono<App>().get('/cash', cash(() => b?.desk ?? null)).request(`/cash${query}`, {}, makeEnv({ DATA_SOURCE: 'live' })));
const read = async (b: Bench | null, query = ''): Promise<Cash> => Cash.parse(await (await ask(b, query)).json());
const start = async (): Promise<Bench> => {
  const b = await bench('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }] } });
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  await reconcile(b.desk, b.account);
  return b;
};
const none = { side: null, price: null, qty: null, symbol: null };
const later = (b: Bench, minutes: number): string => (b.clock.now = new Date(Date.parse(b.clock.now) + minutes * 60_000).toISOString());
const buy = async (b: Bench): Promise<void> => { const id = pid(), shown = await b.propose(id); await approve(b.desk, id); await confirm(b.desk, id, shown); };
const event = (b: Bench, row: object): Promise<void> => b.insert('external_events', { id: pid(), account_id: b.account, kind: 'other', symbol: null, amount_cents: 0, detail_json: '{"change":null}', broker_time: null, created_at: b.clock.now, ...row });

test('APP-224: an order that waits holds cash back and is no line; its fill is one line, and nothing is held back any more', async () => {
  const b = await start();
  expect(await read(b)).toMatchObject({ connected: true, at_alpaca_cents: 10_000_000, by_records_cents: 10_000_000, reserved_cents: 0, buying_power_cents: 10_000_000, start: { cents: 10_000_000 }, items: [], next: null });
  await buy(b);
  expect(await read(b)).toMatchObject({ reserved_cents: 409_653, buying_power_cents: 9_590_347, by_records_cents: 10_000_000, items: [] });
  b.clock.now = MORNING; b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await tick(b.desk, b.account); await tick(b.desk, b.account);
  const got = await read(b);
  expect(got).toMatchObject({ at_alpaca_cents: 9_591_732, by_records_cents: 9_591_732, reserved_cents: 0, buying_power_cents: 9_591_732 });
  expect(got.items).toMatchObject([{ what: 'bought', name: { symbol: 'NOVA' }, qty: '9.895', amount_cents: -408_268, after_cents: 9_591_732, day_only: false }]);
  expect(got.items[0]!.order).not.toBeNull();
  await db.prepare('DELETE FROM accounts').run();
  expect(await read(await start())).toMatchObject({ by_records_cents: 10_000_000, items: [] }); // another account's
});

test('APP-224: an order that is cancelled gives its share back once, and leaves no line', async () => {
  const b = await start();
  await buy(b);
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  await tick(b.desk, b.account); await tick(b.desk, b.account);
  expect(await read(b)).toMatchObject({ reserved_cents: 0, buying_power_cents: 10_000_000, by_records_cents: 10_000_000, items: [] });
});

test('APP-224: whatever Alpaca booked is there once, by its kind, and the records come to its cash, as in reconciliation', async () => {
  const b = await start();
  later(b, 10);
  for (const [kind, cents] of [['deposit', 50_000n], ['withdrawal', -20_000n], ['dividend', 1_250n], ['fee', -9n], ['other', 7n]] as const) { b.broker.outside({ ...none, kind, amountCents: cents }); later(b, 1); }
  b.broker.outside({ kind: 'fill', side: 'buy', symbol: 'NOVA', price: d('412.6'), qty: d('1'), amountCents: -41_260n });
  expect(await reconcile(b.desk, b.account)).toEqual([]);
  expect(await reconcile(b.desk, b.account)).toEqual([]); // looked at twice, and there once
  const got = await read(b);
  expect(got.items.map(i => [i.what, i.amount_cents])).toEqual([['outside', -41_260], ['other', 7], ['fee', -9], ['dividend', 1_250], ['paid_out', -20_000], ['paid_in', 50_000]]);
  expect([got.by_records_cents, got.items[0]!.after_cents, got.items[0]!.qty]).toEqual([got.at_alpaca_cents, got.at_alpaca_cents, '1']);
  // Figures taken over, a split that moves no cash, and an order seen outside, which has moved none yet.
  later(b, 1);
  await event(b, { kind: 'accepted', amount_cents: -1 }); await event(b, { kind: 'split', symbol: 'NOVA', amount_cents: null }); await event(b, { kind: 'order', symbol: 'NOVA', amount_cents: 47_500 });
  const after = await read(b);
  expect([after.items.length, after.items[0]!.what, after.by_records_cents]).toEqual([7, 'accepted', got.by_records_cents! - 1]);
});

test('APP-224: a page after the other gives every line once with the cash after it, also with several in one moment; a filter and a name change neither', async () => {
  const b = await start(), at = later(b, 5);
  for (let i = 1; i <= 65; i++) await event(b, { kind: i % 2 ? 'fee' : 'transfer', symbol: i % 2 ? 'NOVA' : null, amount_cents: i % 2 ? -i : i, broker_time: i < 40 ? at : new Date(Date.parse(at) + i).toISOString().replace('.000Z', 'Z') });
  const pages = async (query: string): Promise<Cash['items']> => { const all: Cash['items'] = []; for (let next: string | null = ''; next !== null;) { const p: Cash = await read(b, `?${query}${next && `&before=${encodeURIComponent(next)}`}`); all.push(...p.items); next = p.next; } return all; };
  const all = await pages('');
  expect([all.length, new Set(all.map(i => i.id)).size]).toEqual([65, 65]);
  let cents = 10_000_000;
  for (const i of [...all].reverse()) expect(i.after_cents).toBe(cents += i.amount_cents);
  expect(await pages('filter=income')).toEqual(all.filter(i => i.what === 'fee'));
  expect(await pages('name=NOVA')).toEqual(all.filter(i => i.name?.symbol === 'NOVA'));
  expect(await pages('filter=trades')).toEqual([]);
  for (const bad of ['?filter=x', '?name=a%20b', '?before=x']) expect((await ask(b, bad)).status).toBe(400);
});

test('APP-224: something with a day and no time says so and never stands before the start', async () => {
  const b = await start();
  await event(b, { kind: 'dividend', amount_cents: 5, detail_json: '{"change":null,"day":"2026-12-29"}' });
  const got = await read(b);
  expect(got.items).toMatchObject([{ at: got.start!.at, day_only: true, after_cents: 10_000_005 }]);
  await event(b, { kind: 'dividend', amount_cents: 6, detail_json: '{"change":null,"day":"2026-12-31"}' });
  expect((await read(b)).items[0]).toMatchObject({ at: '2026-12-31T00:00:00.000Z', day_only: true });
});

test('APP-224: what cannot be read is not known, and buying power is not guessed from half of it', async () => {
  const b = await start(), down = () => Promise.reject(new Error('down'));
  b.broker.openOrders = down;
  expect(await read(b)).toMatchObject({ at_alpaca_cents: 10_000_000, reserved_cents: null, buying_power_cents: null });
  b.broker.account = down;
  expect(await read(b)).toMatchObject({ connected: true, at_alpaca_cents: null, buying_power_cents: null, by_records_cents: 10_000_000 });
  expect(await read(null)).toMatchObject({ connected: false, at_alpaca_cents: null, by_records_cents: 10_000_000 });
  await db.prepare('DELETE FROM accounts').run();
  expect(await read(null)).toMatchObject({ by_records_cents: null, start: null, items: [] });
});
