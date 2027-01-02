// `GET /api/activity` (APP-125): what happened, once each, a page at a time, in sentences that never hold the Owner's money.
import { demoActivity, demoNotifications } from '@pentad/shared/demo';
import { Hono } from 'hono';
import { beforeEach, expect, test, vi } from 'vitest';
import { Activity } from '@pentad/shared/schemas';
import { approve, skip } from '../src/broker/decide.ts';
import { BACK, CLOSED_THERE, TAKEN_OFF } from '../src/broker/ledger.ts';
import { notify } from '../src/broker/notify.ts';
import { turnOn } from '../src/broker/switch.ts';
import { cancel, tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { ANOTHER, sentenceOf } from '../src/routes/activity-words.ts';
import { checkAlerts, waiting } from '../src/storage/alerts.ts';
import { activity } from '../src/routes/activity.ts';
import { MORNING, all, bench, confirm, db, pid, type Bench, type Proposed } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(async () => { vi.restoreAllMocks(); serveKeys(); await db.prepare('DELETE FROM accounts').run(); });

const COIN = { symbol: 'COIN/USD', assetClass: 'crypto', qty: '2', limit: '185.34', stop: '168.82', reference: '183.5' } as const;
const app = new Hono<App>().get('/activity', activity);
const get = async (query = ''): Promise<Response> => app.request(`/activity${query}`, {}, makeEnv({ DATA_SOURCE: 'live' }));
const page = async (query = ''): Promise<Activity> => Activity.parse(await (await get(query)).json());
const texts = async (query = ''): Promise<string[]> => (await page(query)).items.map(i => i.text);
const start = async (...args: Parameters<typeof bench>): Promise<Bench> => {
  const b = await bench(...args);
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  return b;
};
const send = async (b: Bench, over: Proposed = {}): Promise<string> => {
  const id = pid(), shown = await b.propose(id, over);
  await approve(b.desk, id);
  b.clock.now = new Date(Date.parse(b.clock.now) + 5_000).toISOString();
  const sent = await confirm(b.desk, id, shown);
  if ('refused' in sent || sent.orderId === null) throw new Error('not sent');
  return sent.orderId;
};
const later = (b: Bench, minutes = 1): void => { b.clock.now = new Date(Date.parse(b.clock.now) + minutes * 60_000).toISOString(); };
const outside = (b: Bench, kind: string, at: string, over: Record<string, string | number | null> = {}): Promise<unknown> => b.insert('external_events', { id: `${b.account}:activity-broker-own-id-${pid()}`, account_id: b.account, kind, symbol: null, amount_cents: null, detail_json: '{}', broker_time: at, created_at: at, ...over });

test('APP-125: nothing has happened: an empty page, before there is an account and after', async () => {
  expect(await page()).toMatchObject({ sample: false, mode: 'paper', items: [], next: null });
  await start();
  expect(await page()).toMatchObject({ items: [], next: null });
});

test('APP-125: an order from the proposal to its fill, each step once, also where a notification told of it as well', async () => {
  const b = await start();
  const order = await send(b);
  later(b); const gone = pid(); await b.propose(gone, COIN); await skip(b.desk, gone);
  b.clock.now = MORNING;
  await tick(b.desk, b.account);
  expect(await all('SELECT title FROM notifications WHERE account_id = ?', b.account)).toEqual([{ title: 'NOVA order filled' }]);
  const { items } = await page();
  expect(items.map(i => [i.kind, i.text, i.amount_cents, i.name?.symbol])).toEqual([
    ['orders', '9.895 NOVA bought at $413.00.', 408_664, 'NOVA'], ['orders', 'You skipped the proposal to buy COIN/USD.', null, 'COIN/USD'],
    ['orders', 'Alpaca took the order to buy NOVA.', null, 'NOVA'], ['orders', 'You approved the proposal to buy NOVA.', null, 'NOVA'],
  ]);
  // The round writes the same state down again and again, with a word of its own beside it. That is no news.
  await b.insert('order_events', { id: pid(), order_id: order, status: 'accepted', note: 'seen', created_at: '2026-12-30T16:00:00Z' });
  expect((await page()).items).toEqual(items);
  expect([items[0]!.link, items[1]!.link]).toEqual([`/orders/${order}`, `/proposals/${gone}/risk`]);
});

test('APP-125: how else an order ends: cancelled by the Owner, filled in part, and a stop-loss that sold; a stop that only rests or runs out is no news', async () => {
  const b = await start('2026-12-29T21:46:00Z', { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-31T15:00:00Z', price: d('370') }] } });
  const cancelled = await send(b);
  later(b);
  await cancel(b.desk, cancelled);
  expect((await texts())[0]).toBe('The order to buy NOVA was cancelled.');
  later(b);
  const id = pid(), shown = await b.propose(id);
  b.broker.fillAtMost(`pentad-${id}-entry`, d('4'));
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  for (const at of ['2026-12-30T14:30:00Z', '2026-12-30T14:31:00Z', '2026-12-30T21:00:00Z', '2026-12-30T21:01:00Z', '2026-12-31T15:00:00Z', '2026-12-31T15:01:00Z']) { b.clock.now = at; b.desk.prices = { latest: async () => new Map([['NOVA', { price: at < '2026-12-31' ? d('412.6') : d('370'), at }]]) }; await tick(b.desk, b.account); }
  expect((await texts()).slice(0, 2)).toEqual(['4 NOVA sold by the stop-loss at $370.00.', '4 of 9.895 NOVA bought at $412.60.']);
});

test('APP-125: a run, a stop, what moved outside Pentad, and what only a notification says', async () => {
  const b = await start(), run = `daily-${b.account}-2026-12-29`, at = (n: number): string => `2026-12-29T22:${String(n).padStart(2, '0')}:00Z`;
  const tell = (kind: string, category: 'trades' | 'research' | 'alerts', title: string, key: string, n: number, link = '/agents'): Promise<void> => notify(db, b.account, { kind, category, title, body: 'b', symbol: category === 'alerts' ? 'NOVA' : null, link, key }, at(n));
  await b.insert('run_events', { id: pid(), run_id: run, status: 'running', note: null, created_at: at(0) });
  expect(await texts()).toEqual(['The daily run began.']);
  await b.insert('run_events', { id: pid(), run_id: run, status: 'degraded', note: 'x', created_at: at(1) });
  await tell('run_problem', 'research', 'Daily run incomplete', `run:${run}`, 1); // the same thing
  await tell('run_problem', 'research', 'Daily run incomplete', `run:daily-${b.account}-2026-12-28:missed`, 2); // no run wrote anything that evening
  await turnOn(db, b.account, 'owner', 'x', at(3)); // tells every device
  await turnOn(db, b.account, 'reconciliation', 'The account does not match: 12 NOVA.', at(4), { about: ['NOVA'] }); // stopped already
  await outside(b, 'trade', at(5), { symbol: 'WHOL', amount_cents: -10_030, detail_json: '{"side":"buy","change":"10000000000"}' });
  await outside(b, 'transfer', at(6), { amount_cents: 500_000 }); await outside(b, 'transfer', at(7), { amount_cents: -70_000 });
  await outside(b, 'dividend', at(8), { symbol: 'NOVA', amount_cents: 321 }); await outside(b, 'fee', at(9), { amount_cents: -5 }); await outside(b, 'split', at(10), { symbol: 'NOVA' }); await outside(b, 'other', at(11));
  await tell('safety', 'trades', 'Was this you?', 'outside:activity-1', 5); // the line of the trade says it
  await tell('price_alert', 'alerts', 'NOVA crossed $420', 'alert:1:', 12, '/asset/NOVA');
  await tell('safety', 'trades', 'Pentad has no fresh price for NOVA', 'no-price:x', 13, '/portfolio');
  await tell('proposal_ready', 'trades', 'Proposal ready', 'proposal:1', 14); await tell('research_complete', 'research', 'Research complete', 'run:x', 14);
  const { items } = await page();
  expect(items.map(i => [i.kind, i.text, i.amount_cents])).toEqual([
    ['system', 'Pentad had no fresh price for something you hold.', null], ['alerts', 'NOVA crossed your price alert.', null], ['orders', 'Something in the account changed outside Pentad.', null], ['orders', 'The shares of NOVA were split.', null],
    ['orders', 'A fee was charged.', 5], ['orders', 'A dividend of NOVA came in.', 321], ['orders', 'Money went out of the account.', 70_000], ['orders', 'Money came into the account.', 500_000],
    ['orders', '10 WHOL bought outside Pentad.', 10_030], ['system', 'Something else was found while trading was stopped.', null], ['system', 'You stopped all trading.', null], ['research', 'The daily run did not start.', null], ['research', 'The daily run finished, and something was missing.', null],
  ]);
  // The four lists are the whole, each line in one of them.
  const parts = await Promise.all(['orders', 'research', 'alerts', 'system'].map(async f => (await page(`?filter=${f}`)).items.map(i => { expect(i.kind).toBe(f); return i.id; })));
  expect(parts.flat().sort()).toEqual(items.map(i => i.id).sort());
  expect(JSON.stringify(items)).not.toContain('broker-own-id');
});

test('APP-125: page after page nothing is missing and nothing comes twice, also when all of it happened in one moment', async () => {
  const b = await start(), at = '2026-12-29T22:00:00Z';
  for (let i = 0; i < 40; i++) await notify(db, b.account, { kind: 'price_alert', category: 'alerts', title: `Alert ${i}`, body: 'b', symbol: null, link: '/agents', key: `a:${i}` }, at);
  for (let i = 0; i < 35; i++) await outside(b, 'dividend', i % 2 ? at : '2026-12-28T22:00:00Z', { symbol: 'NOVA', amount_cents: i + 1 });
  const seen: string[] = [], sizes: number[] = [];
  for (let next: string | null = ''; next !== null;) {
    const got: Activity = await page(next === '' ? '' : `?before=${encodeURIComponent(next)}`);
    seen.push(...got.items.map(i => i.id)); sizes.push(got.items.length); next = got.next;
  }
  expect([sizes, new Set(seen).size]).toEqual([[30, 30, 15], 75]);
});

test('APP-125: another account and a practice evening are not in it, and looking marks nothing as read and writes nothing', async () => {
  const other = await bench(), b = await start();
  await send(other);
  await notify(db, b.account, { kind: 'price_alert', category: 'alerts', title: 'x', body: 'b', symbol: null, link: '/agents', key: 'k' }, b.clock.now);
  const dry = pid();
  await b.insert('proposals', { id: dry, run_id: 'r', account_id: b.account, call_id: 'c', symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'dry', created_at: b.clock.now });
  await b.insert('proposal_events', { id: pid(), proposal_id: dry, status: 'expired', note: null, created_at: b.clock.now });
  const before = await all('SELECT read_at, seen_at FROM notifications WHERE account_id = ?', b.account);
  expect(await texts()).toEqual(['A name crossed your price alert.']);
  expect(await all('SELECT read_at, seen_at FROM notifications WHERE account_id = ?', b.account)).toEqual(before);
});

test('APP-125: a coin\'s proposal has a page of its own too, a list or a page that does not exist is refused, and the sample is labelled', async () => {
  const b = await start(), id = `daily-${b.account}-2026-12-29:COIN/USD:proposal`;
  await b.propose(id, COIN); await skip(b.desk, id);
  expect((await page()).items[0]!.link).toBe(`/proposals/daily-${b.account}-2026-12-29:COIN~USD:proposal/risk`);
  for (const [query, code] of [['?filter=money', 'bad_filter'], ['?before=yesterday', 'bad_page'], ["?before=2026-12-29T22:00:00Z~x'", 'bad_page']] as const) expect([(await get(query)).status, await (await get(query)).json()]).toMatchObject([400, { error: { code } }]);
  const sample = Activity.parse(await (await ask('/api/activity')).json());
  expect([sample.sample, sample.items.map(i => i.kind)]).toEqual([true, ['orders', 'research', 'alerts', 'orders', 'orders', 'orders', 'orders']]);
  expect(sample.items.map(i => i.at)).toEqual(sample.items.map(i => i.at).sort().reverse());
  expect(Activity.parse(await (await ask('/api/activity?filter=alerts')).json()).items.map(i => i.text)).toEqual(['NOVA crossed $410.']);
});

test('APP-255: each kind of outside event has a sentence that is true of it, and one that is not known is another event', async () => {
  const b = await start(), kinds = ['trade', 'order', 'transfer', 'other', 'dividend', 'fee', 'split'];
  for (const [i, kind] of [...kinds, 'accepted', 'brand_new'].entries()) await outside(b, kind, `2026-12-29T22:0${i}:00Z`, { symbol: ['transfer', 'other'].includes(kind) ? null : 'NOVA' });
  expect((await texts()).reverse()).toEqual(['A trade was made outside Pentad.', 'An order in NOVA was made outside Pentad.', 'A transfer was made outside Pentad.', 'Something in the account changed outside Pentad.', 'A dividend of NOVA came in.', 'A fee was charged.', 'The shares of NOVA were split.', 'Another event.']);
  // Every kind that the code writes into that table is one of these, or `accepted`, which the Owner's own record tells (accept.test.ts).
  const written = [files['../src/broker/reconcile.ts']!, files['../src/broker/accept.ts']!].join('\n');
  const found = [...[...written.matchAll(/account_id: accountId, kind: '([a-z]+)'/g)].map(m => m[1]!), ...[...written.matchAll(/a\.kind === '(dividend|fee|split)'/g)].map(m => m[1]!), ...[.../const WHAT = \{([^}]*)\}/.exec(written)![1]!.matchAll(/(\w+):/g)].map(m => m[1]!)];
  expect([...new Set(found)].sort()).toEqual([...kinds, 'accepted'].sort());
});

test('APP-125: how an order ended is one line, from the end that knows the most fills: 4 filled before it was taken off the records, and the rest after all', async () => {
  const b = await start(), order = async (id: string, mode: string, purpose: string, events: [string, string | null, string | null][]): Promise<void> => {
    await b.insert('orders', { id, account_id: b.account, client_order_id: id, broker: 'fake', mode, symbol: 'NOVA', side: 'sell', purpose, order_type: 'stop', time_in_force: 'day', qty: '10', created_at: b.clock.now });
    for (const [status, filled_qty, note] of events) { later(b); await b.insert('order_events', { id: pid(), order_id: id, status, filled_qty, avg_fill_price: filled_qty && '400', note, created_at: b.clock.now }); }
  };
  await order(pid(), 'paper', 'external', [['accepted', null, null], ['partially_filled', '4', null], ['cancelled', '4', TAKEN_OFF], ['cancelled', null, BACK], ['filled', '10', CLOSED_THERE]]);
  expect(await texts()).toEqual(['10 NOVA sold at $400.00.', 'Alpaca took the order to sell NOVA.']);
  await order(pid(), 'paper', 'stop', [['accepted', null, null], ['cancelled', '0', TAKEN_OFF], ['cancelled', '3', CLOSED_THERE]]); // a stop-loss that was taken off and had sold a part
  expect((await texts())[0]).toBe('3 of 10 NOVA sold by the stop-loss at $400.00.');
  await order(pid(), 'live', 'external', [['accepted', null, null], ['filled', '10', null]]); // of the other mode
  expect(await texts()).toHaveLength(3);
});

test('APP-125: Resume is one line although every device is told of it, and a run that is late is told', async () => {
  const b = await start(), at = b.clock.now;
  await notify(db, b.account, { kind: 'device', category: 'trades', title: 'Trading is on again', body: 'x', symbol: null, link: '/notifications', key: 'resumed:x' }, at);
  await notify(db, b.account, { kind: 'run_problem', category: 'research', title: 'x', body: 'x', symbol: null, link: '/runs/latest', key: `run:daily-${b.account}-2026-12-29:late` }, at);
  expect(await texts()).toEqual(['The daily run was late.']);
});

test('APP-125: a price alert reads as in the notice that the check of prices writes, and one of another account gives no price away', async () => {
  const b = await start(), id = pid(), at = b.clock.now;
  await b.insert('price_alerts', { id, account_id: b.account, symbol: 'NOVA', direction: 'above', target: '410', frequency: 'once', created_at: '2026-12-29T15:00:00Z', last_price: '400', last_price_at: '2026-12-29T15:00:00Z' });
  const mine = (await waiting(db, true)).filter(a => a.id === id);
  expect(await checkAlerts(db, mine, new Map([['NOVA', { price: 411_000_000_000n, at: '2026-12-29T15:05:00Z' }]]), t => t.slice(0, 10), at)).toBe(1);
  const [told] = await all<{ title: string }>('SELECT title FROM notifications WHERE account_id = ?', b.account);
  expect([told!.title, await texts()]).toEqual(['NOVA crossed $410.00', [`${told!.title}.`]]);
  await db.prepare("UPDATE price_alerts SET account_id = 'another' WHERE id = ?").bind(id).run();
  expect(await texts()).toEqual(['NOVA crossed your price alert.']);
});

test('APP-125: in the sample Notifications and Activity say the same of a price alert', () => {
  const told = demoNotifications('paper').items.filter(n => n.kind === 'alert').map(n => `${n.title}.`);
  expect(told).not.toEqual([]);
  expect(demoActivity('paper', 'alerts').items.map(i => i.text)).toEqual(told);
});

const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
test('APP-255: every notice that Pentad can write has a sentence of its own, or is told by another record; a stored title is never passed on, and what is not known is another event', async () => {
  const code = Object.values(files).join('\n'), keys = [...code.matchAll(/\b(?:dedupeKey|key):[^\n]*?`([a-z-]+):/g)].map(m => m[1]!), kinds = [...code.matchAll(/\bkind: '([a-z_]+)'(?=[^\n]*(?:dedupeKey|\bkey:|category:))/g)].map(m => m[1]!);
  const elsewhere = ['order', 'outside', 'resumed', 'proposal', 'back-filled'], keyed = ['safety', 'device', 'order_ended', 'order_filled', 'stops_back'], told = ['proposal_ready', 'proposal_blocked', 'research_complete'];
  expect([keys.length > 25, kinds.length > 25]).toEqual([true, true]);
  expect([...new Set(kinds)].filter(k => !keyed.includes(k) && !told.includes(k) && sentenceOf(k, 'x:y', 'NOVA') === ANOTHER)).toEqual([]);
  const ofKinds = ['run', 'alert', 'reminder', 'gone', 'big_move', 'look-late', 'let-in'];
  expect([...new Set(keys)].filter(k => !elsewhere.includes(k) && !ofKinds.includes(k) && sentenceOf('safety', k === 'passkey' ? 'passkey:added:1' : `${k}:1`, 'NOVA') === ANOTHER)).toEqual([]);
  const b = await start();
  await notify(db, b.account, { kind: 'brand_new', category: 'trades', title: 'Secret words', body: 'more', symbol: 'NOVA', link: '//elsewhere.example', key: 'never-seen:1' }, b.clock.now);
  expect((await page()).items).toMatchObject([{ kind: 'system', text: 'Another event.', link: '/notifications' }]);
  later(b); // nor does a link that a known one brings lead out of the app
  await notify(db, b.account, { kind: 'reminder', category: 'alerts', title: 'x', body: 'y', symbol: null, link: '//elsewhere.example', key: 'reminder:1' }, b.clock.now);
  expect((await page()).items[0]).toMatchObject({ kind: 'alerts', text: 'A reminder from your calendar.', link: '/notifications' });
  expect(sentenceOf('constructor', 'toString:1', null)).toBe(ANOTHER);
  expect([sentenceOf('safety', 'ticker:1:stands', 'NOVA'), sentenceOf('safety', 'ticker:1:moved:NEWT', 'NEWT')]).toEqual(['NOVA was gone from the account, and may have a new ticker.', 'A share you hold has a new ticker: NEWT.']);
});
