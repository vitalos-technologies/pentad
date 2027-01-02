// When a round runs, that no two run at once, and who tells the Owner when none does (docs/45-broker-spec.md section 3).
import { expect, test, vi } from 'vitest';
import { approve } from '../../src/broker/decide.ts';
import { BrokerError } from '../../src/broker/broker.ts';
import { reconcile } from '../../src/broker/reconcile.ts';
import { lookIn, minute } from '../../src/broker/round.ts';
import { all, bench, confirm, pid, quoted, type Bench } from './bench.ts';
import { d } from './market.ts';

const NIGHT = '2026-12-29T21:46:00Z', OPEN = '2026-12-30T14:30:00Z';
const flat = { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }] } };
const at = (b: Bench, iso: string): void => { b.clock.now = iso; };
const later = (b: Bench, minutes: number): void => at(b, new Date(Date.parse(b.clock.now) + minutes * 60_000).toISOString());
const run = (b: Bench): ReturnType<typeof minute> => minute(b.desk, b.account);
const told = async (b: Bench): Promise<number> => (await all("SELECT 1 FROM notifications WHERE account_id = ? AND title = 'Pentad is not watching your orders'", b.account)).length;
const look = (b: Bench): Promise<boolean> => lookIn(b.desk.db, b.account, b.clock.now);
/** A desk whose first look at the account was good. */
const started = async (over = {}): Promise<Bench> => { const b = await bench(NIGHT, { ...flat, ...over }); expect(await run(b)).toBe('good'); return b; };
const buy = async (b: Bench): Promise<void> => { const id = pid(), shown = await b.propose(id); await approve(b.desk, id); expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' }); };
const asked = (b: Bench): (() => number) => { const spies = (['account', 'positions', 'openOrders', 'activities', 'clock', 'getOrder'] as const).map(name => vi.spyOn(b.broker, name)); return () => spies.reduce((n, s) => n + s.mock.calls.length, 0); };

test('with nothing to watch the minute ends after one read: the broker is not asked and nothing is written', async () => {
  const b = await started(), calls = asked(b), read = vi.spyOn(b.desk.db, 'prepare');
  later(b, 1);
  expect(await run(b)).toBe('nothing to do');
  expect(read).toHaveBeenCalledTimes(1);
  read.mockRestore();
  expect(calls()).toBe(0);
});

test('an open order is looked at every minute, and after it filled its stop is', async () => {
  const b = await started();
  await buy(b);
  for (let i = 0; i < 3; i++) { later(b, 1); expect(await run(b)).toBe('good'); }
  at(b, OPEN);
  expect(await run(b)).toBe('good'); // filled, and its stop rests
  for (let i = 0; i < 3; i++) { later(b, 1); expect(await run(b)).toBe('good'); }
});

test('a change to an order brings a comparison in the same round, outside market hours too (BRK-030)', async () => {
  const b = await started();
  const rounds = async (): Promise<number> => (await all("SELECT 1 FROM job_runs WHERE agent = ? AND step = 'reconcile'", b.account)).length;
  expect(await rounds()).toBe(1);
  later(b, 1);
  await buy(b);
  later(b, 1);
  await run(b);
  expect(await rounds()).toBe(2);
  later(b, 1);
  await run(b);
  expect(await rounds()).toBe(2);
});

test('two rounds never run at once: a slow one makes the next one skip', async () => {
  const b = await started();
  await buy(b);
  later(b, 1);
  let goOn = (): void => undefined;
  const { getOrder } = b.broker;
  vi.spyOn(b.broker, 'getOrder').mockImplementationOnce(async id => { await new Promise<void>(done => { goOn = done; }); return getOrder.call(b.broker, id); });
  const slow = run(b);
  await vi.waitFor(() => { expect(b.broker.getOrder).toHaveBeenCalled(); });
  expect(await run(b)).toBe('another is at work');
  goOn();
  expect(await slow).toBe('good');
  later(b, 1);
  expect(await run(b)).toBe('good');
});

test('of two that start at the same moment one works', async () => {
  const b = await started();
  await buy(b);
  later(b, 1);
  expect((await Promise.all([run(b), run(b)])).sort()).toEqual(['another is at work', 'good']);
});

test('a round that died gives way after three minutes, and one that is only slow asks the broker nothing more by then', async () => {
  const b = await started();
  await buy(b);
  await b.desk.db.prepare('UPDATE broker_rounds SET started_at = ?, ended_at = NULL WHERE account_id = ?').bind(new Date(Date.parse(b.clock.now)).toISOString(), b.account).run();
  later(b, 2);
  expect(await run(b)).toBe('another is at work');
  later(b, 1);
  expect(await run(b)).toBe('good');

  later(b, 1);
  const { getOrder } = b.broker;
  vi.spyOn(b.broker, 'getOrder').mockImplementationOnce(async id => { const found = await getOrder.call(b.broker, id); later(b, 3); return found; });
  const account = vi.spyOn(b.broker, 'account'), positions = vi.spyOn(b.broker, 'positions'), place = vi.spyOn(b.broker, 'placeOrder');
  expect(await run(b)).toBe('failed');
  for (const call of [account, positions, place]) expect(call).not.toHaveBeenCalled();
});

test('a failed round leaves a job row, and its failure does not keep the account from being compared', async () => {
  const b = await started();
  later(b, 1);
  await buy(b);
  later(b, 1);
  vi.spyOn(b.broker, 'getOrder').mockRejectedValue(new Error('down'));
  expect(await run(b)).toBe('failed');
  expect(await all("SELECT ok, note FROM job_runs WHERE agent = ? AND step = 'round'", b.account)).toEqual([{ ok: 0, note: 'not finished: orders' }]);
  expect(await all("SELECT ok FROM job_runs WHERE agent = ? AND step = 'reconcile' ORDER BY rowid", b.account)).toEqual([{ ok: 1 }, { ok: 1 }]);
});

test('ten minutes without a good round while an order is open: the Owner is told once, and again only after a good one', async () => {
  const b = await started();
  await buy(b);
  later(b, 9);
  expect([await look(b), await told(b)]).toEqual([false, 0]);
  later(b, 2); // no round has run since the order was sent
  expect(await look(b)).toBe(true);
  later(b, 5);
  await look(b);
  expect(await told(b)).toBe(1);
  expect(await run(b)).toBe('good');
  expect(await look(b)).toBe(false);
  // Rounds that run and fail are no better than none.
  vi.spyOn(b.broker, 'getOrder').mockRejectedValue(new Error('down'));
  for (let i = 0; i < 11; i++) { later(b, 1); expect(await run(b)).toBe('failed'); }
  expect(await look(b)).toBe(true);
  expect(await told(b)).toBe(2);
});

test('a quiet night is not a missed round, nor is an order that was sent a minute ago after one', async () => {
  const b = await started();
  later(b, 600);
  expect(await look(b)).toBe(false);
  await b.desk.db.prepare("INSERT INTO orders (id, account_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1, ?2, ?1, 'fake', 'paper', 'NOVA', 'sell', 'stop', 'market', 'day', '1', ?3)").bind(pid(), b.account, b.clock.now).run();
  await b.desk.db.prepare("INSERT INTO order_events (id, order_id, status, created_at) SELECT 'e-' || id, id, 'created', created_at FROM orders WHERE account_id = ?").bind(b.account).run();
  later(b, 1);
  expect(await look(b)).toBe(false);
  later(b, 10);
  expect(await look(b)).toBe(true);
});

test('a holding alone is something to watch', async () => {
  const b = await started();
  b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('5'), price: null, amountCents: null });
  await reconcile(b.desk, b.account);
  later(b, 1);
  expect(await run(b)).toBe('good');
  later(b, 11);
  expect(await look(b)).toBe(true);
});

test('a round that ends after another took over does not end that one\'s turn', async () => {
  const b = await started();
  await buy(b);
  later(b, 1);
  let goOn = (): void => undefined, stuck = (): void => undefined;
  const { getOrder } = b.broker, wait = (say: (go: () => void) => void) => async (id: string) => { await new Promise<void>(done => { say(done); }); return getOrder.call(b.broker, id); };
  const spy = vi.spyOn(b.broker, 'getOrder').mockImplementationOnce(wait(go => { goOn = go; })).mockImplementationOnce(wait(go => { stuck = go; }));
  const slow = run(b);
  await vi.waitFor(() => { expect(spy).toHaveBeenCalledTimes(1); });
  later(b, 3);
  const next = run(b);
  await vi.waitFor(() => { expect(spy).toHaveBeenCalledTimes(2); });
  goOn();
  await slow;
  expect(await run(b)).toBe('another is at work');
  stuck();
  expect(await next).toBe('good');
});

test('something held with no order open, and a broker that refuses everything: the Owner is told after ten minutes', async () => {
  const b = await started();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  at(b, '2026-12-30T14:20:00Z');
  b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('5'), price: null, amountCents: null });
  await reconcile(b.desk, b.account);
  for (const name of ['account', 'positions', 'openOrders', 'activities', 'clock', 'getOrder'] as const) vi.spyOn(b.broker, name).mockRejectedValue(new Error('down'));
  at(b, OPEN);
  for (let i = 0; i < 11; i++) { later(b, 1); expect(await run(b)).toBe('failed'); }
  expect([await look(b), await told(b)]).toEqual([true, 1]);
});

test('a fill that is never listed: after ten minutes the round is no longer good and the Owner is told by name; when it comes, all is well', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const mine = async (b: Bench): Promise<string[]> => (await all<{ title: string }>("SELECT title FROM notifications WHERE account_id = ? AND title LIKE 'NOVA%' ORDER BY rowid", b.account)).map(n => n.title);
  // `odd`: one fill is listed whole and one with a quantity that cannot be true.
  for (const odd of [false, true]) {
    const b = await started(), list = b.broker.activities.bind(b.broker);
    await buy(b);
    b.broker.activities = async from => (await list(from)).flatMap(a => (a.kind !== 'fill' ? [a] : odd ? [{ ...a, id: `${a.id}-odd`, qty: 0n }, { ...a, qty: a.qty! - d('1') }] : []));
    b.desk.prices = quoted(d('412.6'), () => b.clock.now);
    at(b, OPEN);
    for (let i = 0; i < 10; i++) { expect(await run(b), `minute ${i}`).toBe('good'); later(b, 1); }
    expect([await run(b), await mine(b)]).toEqual(['failed', ['NOVA filled, but not listed']]);
    expect((await all('SELECT f.qty FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?', b.account))).toEqual(odd ? [{ qty: '8.895' }] : []);
    expect((await b.broker.openOrders()).map(o => o.type)).toEqual(['stop']); // its stop did not wait
    for (let i = 0; i < 11; i++) { later(b, 1); await run(b); }
    expect([await look(b), await told(b), await mine(b)]).toEqual([true, 1, ['NOVA filled, but not listed']]);
    if (odd) continue;
    b.broker.activities = list;
    later(b, 1);
    expect(await run(b)).toBe('good');
    expect(await mine(b)).toEqual(['NOVA filled, but not listed', 'NOVA order filled']);
  }
});

test('what has been held for ten minutes counts from its first round, not from the last comparison', async () => {
  const b = await started();
  later(b, 60);
  b.broker.outside({ kind: 'other', symbol: 'NOVA', side: null, qty: d('5'), price: null, amountCents: null });
  await reconcile(b.desk, b.account);
  later(b, 8);
  await reconcile(b.desk, b.account);
  expect(await look(b)).toBe(false);
  later(b, 3);
  expect(await look(b)).toBe(true); // no good round since it is held, eleven minutes ago
});

test('cash alone, and a comparison that fails for an hour: the Owner is told then', async () => {
  const b = await started();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(b.broker, 'account').mockRejectedValue(new Error('down'));
  at(b, OPEN);
  await b.desk.db.prepare('UPDATE broker_rounds SET good_at = ? WHERE account_id = ?').bind('2026-12-30T14:29:00.000Z', b.account).run();
  for (let i = 0; i < 59; i++) { expect(await run(b)).toBe('failed'); later(b, 1); }
  expect(await look(b)).toBe(true);
  expect(await told(b)).toBe(1);
}, 30_000);

test('a coin\'s crumb is no holding: the round looks at it once an hour, and every minute while our own price is missing', async () => {
  const b = await started({ prices: { 'COIN/USD': [{ at: '2026-12-29T21:40:00Z', price: d('183.5') }] } }), id = pid();
  b.desk.prices = quoted(d('183.5'), () => b.clock.now);
  const shown = await b.propose(id, { symbol: 'COIN/USD', qty: '0.1', limit: '185.34', stop: '168.82', reference: '183.5' });
  await approve(b.desk, id);
  expect(await confirm(b.desk, id, shown)).toMatchObject({ outcome: 'accepted' });
  later(b, 1);
  expect(await run(b)).toBe('good');
  b.broker.outside({ kind: 'fee', symbol: 'COIN/USD', side: null, qty: d('-0.09'), price: null, amountCents: null }); // $1.84 is left
  for (let i = 0; i < 3; i++) { later(b, 1); await run(b); }
  await reconcile(b.desk, b.account);
  expect(await b.broker.openOrders()).toEqual([]);
  later(b, 1);
  expect(await run(b)).toBe('nothing to do');
  later(b, 58);
  expect([await run(b), await look(b)]).toEqual(['nothing to do', false]);
  later(b, 1);
  expect(await run(b)).toBe('good');
  later(b, 1);
  expect(await run(b)).toBe('nothing to do');
  // On a weekend as well: it is worth more than the smallest order by the next look, and gets its stop a minute after.
  const positions = b.broker.positions.bind(b.broker);
  b.broker.positions = async () => (await positions()).map(p => ({ ...p, price: d('1100') }));
  b.desk.prices = quoted(d('1100'), () => b.clock.now);
  later(b, 60);
  for (let i = 0; i < 2; i++) { await run(b); later(b, 1); }
  expect(await run(b)).not.toBe('nothing to do');
  b.broker.positions = positions;
  b.desk.prices = quoted(d('183.5'), () => b.clock.now);
  for (let i = 0; i < 3; i++) { later(b, 1); await reconcile(b.desk, b.account); }

  b.desk.prices = { latest: () => Promise.reject(new Error('down')) };
  await reconcile(b.desk, b.account);
  later(b, 1);
  expect(await run(b)).not.toBe('nothing to do');
});

test('BRK-024: what is said of the stop-losses is true: a share\'s ends at the next close, and then that is told as well, once; without a share, and before that close, they stay in place', async () => {
  const bodies = async (b: Bench): Promise<string[]> => (await all<{ body: string }>("SELECT body FROM notifications WHERE account_id = ? AND title = 'Pentad is not watching your orders' ORDER BY rowid", b.account)).map(r => r.body);
  const STAY = "The check has not worked for 10 minutes. Stop-losses at Alpaca stay in place. Look at your orders in Alpaca's own app.", ENDED = "The check has not worked for 10 minutes. A stop-loss on shares ends when New York closes. Look at your orders in Alpaca's own app.";
  for (const [symbol, second] of [['NOVA', [STAY, ENDED]], ['COIN/USD', [STAY]]] as const) {
    const b = await started();
    at(b, '2026-12-30T20:30:00Z');
    await run(b);
    await b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: b.clock.now, session_date: null, reason: 'fill', value_cents: 2, cash_cents: 1, invested_cents: 1, positions_json: JSON.stringify([{ symbol, qty: '1', price: '1', value_cents: 1 }]), created_at: b.clock.now });
    const open = pid();
    await b.insert('orders', { id: open, account_id: b.account, client_order_id: open, broker: 'fake', mode: 'paper', symbol, side: 'sell', purpose: 'external', order_type: 'stop', time_in_force: 'day', qty: '1', created_at: b.clock.now });
    await b.insert('order_events', { id: pid(), order_id: open, status: 'accepted', created_at: b.clock.now });
    later(b, 15); expect(await look(b)).toBe(true);
    later(b, 10); await look(b);
    expect(await bodies(b), symbol).toEqual([STAY]); // 20:55, before the close
    at(b, '2026-12-30T21:05:00Z'); await look(b); later(b, 5); await look(b);
    expect(await bodies(b), symbol).toEqual(second);
  }
});

test('BRK-024: a comparison that goes well by itself after the close does not hide that the close came after the last good round', async () => {
  const b = await started();
  at(b, '2026-12-30T20:50:00Z'); await run(b);
  const id = pid();
  await b.insert('orders', { id, account_id: b.account, client_order_id: id, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'external', order_type: 'stop', time_in_force: 'day', qty: '1', created_at: b.clock.now });
  await b.insert('order_events', { id: pid(), order_id: id, status: 'accepted', created_at: b.clock.now });
  vi.spyOn(b.broker, 'getOrder').mockRejectedValue(new BrokerError('no_answer', 'no answer')); // only an order can't be read
  for (let i = 0; i < 15; i++) { later(b, 1); expect(await run(b)).toBe('failed'); }
  await b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: b.clock.now, session_date: null, reason: 'x', value_cents: 2, cash_cents: 1, invested_cents: 1, positions_json: '[{"symbol":"NOVA","qty":"1","price":"1","value_cents":1}]', created_at: b.clock.now });
  // 21:05. The comparison, which is a part of its own, has gone well since the close, and so speaks of the next day's.
  await b.desk.db.prepare("INSERT INTO job_runs (id, run_id, step, agent, started_at, finished_at, ok, dropped, note, created_at) SELECT ?1, NULL, 'reconcile', agent, ?2, ?2, 1, 0, json_set(note, '$.next_close', '2026-12-31T21:00:00Z'), ?2 FROM job_runs WHERE step = 'reconcile' AND agent = ?3 AND note IS NOT NULL ORDER BY rowid DESC LIMIT 1").bind(pid(), b.clock.now, b.account).run();
  await look(b);
  expect((await all<{ body: string }>("SELECT body FROM notifications WHERE account_id = ? AND title = 'Pentad is not watching your orders'", b.account)).map(r => r.body)).toEqual(["The check has not worked for 10 minutes. A stop-loss on shares ends when New York closes. Look at your orders in Alpaca's own app."]);
});
