// `GET /api/incidents/:id` (APP-240, APP-255): two times, what set it off and what Pentad did, in words from closed lists.
import { Hono } from 'hono';
import { beforeEach, expect, test } from 'vitest';
import { Incident } from '@pentad/shared/schemas';
import { recordIncidents } from '../src/broker/incidents.ts';
import { minute } from '../src/broker/round.ts';
import { approve } from '../src/broker/decide.ts';
import { switchState, turnOff, turnOn } from '../src/broker/switch.ts';
import { cancel, tick } from '../src/broker/watch.ts';
import type { App } from '../src/env.ts';
import { incident, openIncidents } from '../src/routes/incident.ts';
import { MORNING, all, bench, confirm, db, pid, quoted, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';
import { willing } from './passkeys.ts';

beforeEach(async () => { await db.prepare('DELETE FROM accounts').run(); });
const ask = (id: string): Promise<Response> => Promise.resolve(new Hono<App>().get('/api/incidents/:id', incident).request(`/api/incidents/${encodeURIComponent(id)}`, {}, makeEnv({ DATA_SOURCE: 'live' })));
const read = async (id: string): Promise<Incident> => Incident.parse(await (await ask(id)).json());
const start = async (): Promise<Bench> => {
  const b = await bench(undefined, { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }] } });
  await b.insert('accounts', { id: b.account, owner_email: `${b.account}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
  await minute(b.desk, b.account);
  return b;
};
const later = (b: Bench, minutes = 1): string => (b.clock.now = new Date(Date.parse(b.clock.now) + minutes * 60_000).toISOString());
const look = (b: Bench): Promise<void> => recordIncidents(db, b.account, 'paper', b.clock.now);
const ids = async (b: Bench): Promise<string[]> => (await all<{ id: string }>('SELECT id FROM incidents WHERE account_id = ? ORDER BY rowid', b.account)).map(r => r.id);
const what = (i: Incident): unknown[] => i.steps.map(s => (s.name ? [s.what, s.name.symbol] : s.what));

test('APP-240: trading stopped with a buy waiting: what set it off, what was cancelled, and Resume as its end', async () => {
  const b = await start(), id = pid(), shown = await b.propose(id), waiting = pid();
  await b.propose(waiting, { symbol: 'WHOL', qty: '1', limit: '10', stop: '9.2', reference: '10' });
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  const at = later(b);
  await turnOn(db, b.account, 'broker', 'A sentence that is stored and must not be shown.', at);
  await tick(b.desk, b.account); await look(b);
  const [one] = await ids(b), open = await read(one!);
  expect(open).toMatchObject({ kind: 'stopped', cause: 'broker', name: null, seen_at: at, state: 'open', over_at: null, more: false });
  expect(what(open).sort()).toEqual([['order_cancelled', 'NOVA'], 'proposals_ended', 'told', 'trading_stopped'].sort());
  expect(JSON.stringify(open)).not.toContain('A sentence');
  expect(await openIncidents(db, b.account, 'paper')).toEqual([{ id: one, kind: 'stopped', symbol: null, seen_at: at }]);
  expect([await openIncidents(db, b.account, 'live'), await openIncidents(db, 'another', 'paper')]).toEqual([[], []]);
  const off = later(b), { event } = await switchState(db, b.account), proof = await willing(db)(b.account, { purpose: 'resume', subject: event! }, off);
  if ('use' in proof) await turnOff(db, b.account, event!, proof.use(off), off);
  await look(b); later(b);
  await turnOn(db, b.account, 'owner', 'x', b.clock.now); // another one, and no part of the first
  const over = await read(one!);
  expect([over.state, over.over_at, what(over).at(-1)]).toEqual(['over', off, 'trading_resumed']);
  expect(await openIncidents(db, b.account, 'paper')).toEqual([]);
});

test('APP-240: an order that the Owner cancelled, or Alpaca, is no step of Pentad\u2019s', async () => {
  const b = await start(), made: string[] = [];
  for (const over of [{}, { symbol: 'WHOL', qty: '1', limit: '10', stop: '9.2', reference: '10' }]) { b.desk.prices = quoted(d('symbol' in over ? '10' : '412.6'), () => b.clock.now); const id = pid(), shown = await b.propose(id, over); await approve(b.desk, id); await confirm(b.desk, id, shown); made.push(id); }
  const [theirs] = await all<{ id: string }>('SELECT id FROM orders WHERE proposal_id = ?', made[1]);
  await turnOn(db, b.account, 'broker', 'x', later(b));
  expect((await cancel(b.desk, theirs!.id))).toMatchObject({ status: 'cancelled' });
  await tick(b.desk, b.account); await look(b);
  expect((await all("SELECT 1 FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ? AND e.status = 'cancelled'", b.account)).length).toBe(2);
  expect(what(await read((await ids(b))[0]!)).filter(w => Array.isArray(w))).toEqual([['order_cancelled', 'NOVA']]);
});

test('APP-240: a missing stop-loss: the name, the new stop-loss, and the notice that told of it leads to it as well', async () => {
  const b = await start(), id = pid(), shown = await b.propose(id);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = MORNING; b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  const place = b.broker.placeOrder.bind(b.broker);
  b.broker.placeOrder = async () => { throw Object.assign(new Error('x'), { name: 'BrokerError' }); };
  b.broker.getOrder = (get => async (x: string) => (x.includes('-stop-') ? null : get(x)))(b.broker.getOrder.bind(b.broker));
  for (let i = 0; i < 3; i++) { later(b); await tick(b.desk, b.account); }
  await look(b);
  const [one] = await ids(b), open = await read(one!);
  expect(open).toMatchObject({ kind: 'no_stop', cause: null, name: { symbol: 'NOVA' }, state: 'open' });
  expect(what(open)).toContainEqual(['told', 'NOVA']);
  const [notice] = await all<{ id: string }>("SELECT id FROM notifications WHERE account_id = ? AND dedupe_key LIKE '%:no-stop:%'", b.account);
  expect((await read(notice!.id)).id).toBe(one);
  b.broker.placeOrder = place;
  delete (b.broker as { getOrder?: unknown }).getOrder;
  for (let i = 0; i < 3; i++) { later(b); await tick(b.desk, b.account); }
  expect(what(await read(one!))).toEqual(expect.arrayContaining([['stop_taken', 'NOVA'], ['stop_confirmed', 'NOVA']]));
});

test('APP-240: a notice from before the record is shown by itself and says that its end isn\u2019t known; an unknown kind is another event', async () => {
  const b = await start(), at = b.clock.now, notice = async (key: string, over: object = {}): Promise<string> => {
    const id = pid();
    await b.insert('notifications', { id, account_id: b.account, kind: 'safety', category: 'trades', title: 'A stored title', body: 'A stored body', symbol: null, link: '/agents', dedupe_key: `${b.account}:${key}`, created_at: at, ...over });
    return id;
  };
  const old = await read(await notice('round-late:never'));
  expect(old).toMatchObject({ kind: 'unwatched', state: 'unknown', over_at: null, seen_at: at, steps: [] });
  expect(JSON.stringify(old)).not.toContain('stored');
  expect(await read(await notice('new-thing:1'))).toMatchObject({ kind: 'other', state: 'unknown' });
  expect((await ask(await notice('order:1', { kind: 'order_filled' }))).status).toBe(404); // no safety notice
  await b.insert('incidents', { id: `i-${b.account}`, account_id: b.account, mode: 'paper', kind: 'later_kind', symbol: null, about: 'x', seen_at: at, created_at: at });
  expect(await read(`i-${b.account}`)).toMatchObject({ kind: 'other', state: 'open' });
  const others = pid(), stranger = pid();
  await b.insert('incidents', { id: others, account_id: stranger, mode: 'paper', kind: 'stopped', symbol: null, about: 'x', seen_at: at, created_at: at });
  await b.insert('incidents', { id: `live-${others}`, account_id: b.account, mode: 'live', kind: 'stopped', symbol: null, about: 'y', seen_at: at, created_at: at });
  expect([(await ask(others)).status, (await ask(`live-${others}`)).status, (await ask('nobody')).status]).toEqual([404, 404, 404]);
});
