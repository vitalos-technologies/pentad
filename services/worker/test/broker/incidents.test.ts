// The record of incidents (APP-240): two times for each, written by looking at the journal, and in nobody's way.
import { afterEach, expect, test, vi } from 'vitest';
import { recordIncidents } from '../../src/broker/incidents.ts';
import { approve } from '../../src/broker/decide.ts';
import { everyMinute } from '../../src/broker/cron.ts';
import { lookIn, minute } from '../../src/broker/round.ts';
import { isSwitchOn, readGateState } from '../../src/broker/state.ts';
import { switchState, turnOff, turnOn } from '../../src/broker/switch.ts';
import { tick } from '../../src/broker/watch.ts';
import { makeEnv } from '../helpers.ts';
import { sayYes, willing } from '../passkeys.ts';
import { MORNING, all, bench, confirm, db, pid, quoted, type Bench } from './bench.ts';
import { d } from './market.ts';

afterEach(() => { vi.restoreAllMocks(); });
const look = (b: Bench): Promise<void> => recordIncidents(db, b.account, 'paper', b.clock.now);
const seen = (b: Bench): Promise<{ kind: string; symbol: string | null; seen: string; over: string | null }[]> => all('SELECT i.kind, i.symbol, i.seen_at AS seen, e.over_at AS over FROM incidents i LEFT JOIN incident_ends e ON e.incident_id = i.id WHERE i.account_id = ? ORDER BY i.rowid', b.account);
const later = (b: Bench, minutes: number): string => (b.clock.now = new Date(Date.parse(b.clock.now) + minutes * 60_000).toISOString());
/** Minutes of rounds, with the look beside each, as the cron runs them. */
const wait = async (b: Bench, minutes: number): Promise<void> => { for (let i = 0; i < minutes; i++) { later(b, 1); await tick(b.desk, b.account); await look(b); } };
const resume = async (b: Bench): Promise<boolean> => {
  const { event } = await switchState(db, b.account), proof = await willing(db)(b.account, { purpose: 'resume', subject: event! }, b.clock.now);
  return 'use' in proof && turnOff(db, b.account, event!, proof.use(b.clock.now), b.clock.now);
};
const holding = async (): Promise<Bench> => {
  const b = await bench(undefined, { prices: { NOVA: [{ at: '2026-12-29T14:30:00Z', price: d('412.6') }, { at: '2026-12-30T14:59:00Z', price: d('412.6') }] } });
  await minute(b.desk, b.account); // the account as it stood before Pentad traded in it
  const id = pid(), shown = await b.propose(id);
  await approve(b.desk, id); await confirm(b.desk, id, shown);
  b.clock.now = MORNING; b.desk.prices = quoted(d('412.6'), () => b.clock.now);
  await wait(b, 1);
  return b;
};
/** Alpaca drops the stop-loss and takes no other. */
const drop = async (b: Bench): Promise<() => void> => {
  const place = vi.spyOn(b.broker, 'placeOrder').mockRejectedValue(Object.assign(new Error('x'), { name: 'BrokerError' })), get = b.broker.getOrder.bind(b.broker), known = new Set((await b.broker.openOrders()).map(o => o.clientOrderId));
  const asked = vi.spyOn(b.broker, 'getOrder').mockImplementation(async id => (known.has(id) || !id.includes('-stop-') ? get(id) : null));
  for (const o of await b.broker.openOrders()) await b.broker.cancelOrder(o.brokerOrderId);
  return () => { place.mockRestore(); asked.mockRestore(); };
};

test('APP-240: trading stopped, and on again: one incident with two times, whatever stops came between, and a later stop is a new one', async () => {
  const b = await bench(), start = b.clock.now;
  await look(b);
  expect(await seen(b)).toEqual([]);
  await turnOn(db, b.account, 'broker', 'x', start);
  later(b, 1); await look(b); await turnOn(db, b.account, 'owner', 'x', b.clock.now); await look(b);
  expect(await seen(b)).toEqual([{ kind: 'stopped', symbol: null, seen: start, over: null }]);
  const off = later(b, 5);
  expect(await resume(b)).toBe(true);
  later(b, 1); await Promise.all([look(b), look(b)]);
  expect(await seen(b)).toEqual([{ kind: 'stopped', symbol: null, seen: start, over: off }]);
  const again = later(b, 1);
  await turnOn(db, b.account, 'reconciliation', 'x', again); await look(b);
  expect(await seen(b)).toHaveLength(2);
});

test('APP-240: a missing stop-loss is over when one came to rest that then worked for ten minutes, and that is its time', async () => {
  const b = await holding();
  await wait(b, 12);
  expect(await seen(b)).toEqual([]);
  const back = await drop(b);
  await wait(b, 3);
  expect(await seen(b)).toMatchObject([{ kind: 'no_stop', symbol: 'NOVA', over: null }]);
  back();
  await wait(b, 9);
  expect(await seen(b)).toMatchObject([{ over: null }]); // it may be gone again
  await wait(b, 6);
  const [one] = await seen(b), minutes = (Date.parse(b.clock.now) - Date.parse(one!.over!)) / 60_000;
  expect([Date.parse(one!.over!) > Date.parse(one!.seen), minutes >= 10 && minutes <= 15]).toEqual([true, true]);
});

/** The account as it is written down after a fill and at each close. */
const written = (b: Bench, names: string[]): Promise<void> => b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: b.clock.now, session_date: null, reason: 'x', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: JSON.stringify(names.map(symbol => ({ symbol }))), created_at: b.clock.now });

test('APP-240: it is over as well when the holding was sold, by Pentad or in Alpaca\u2019s own app', async () => {
  const b = await holding();
  await drop(b);
  await wait(b, 2);
  expect(await seen(b)).toMatchObject([{ kind: 'no_stop', over: null }]);
  // The company's ticker changed: the same shares stand there under a name that was never bought here.
  later(b, 1); await written(b, ['NEWT']); await look(b);
  expect((await seen(b))[0]!.over).toBeNull();
  const at = later(b, 1);
  await written(b, []); await look(b);
  expect((await seen(b))[0]!.over).toBe(at);
});

/** Straight into the journal, with the account as it stands after the fill, which Pentad writes down with it: the gate lets no buy pass while a stop-loss is missing. */
const filling = (b: Bench) => async (side: 'buy' | 'sell', qty: string, filled: string, left: string | null): Promise<void> => {
  const id = pid(), buy = side === 'buy', shown = await b.propose(id, { side, qty });
  await sayYes(db, id, b.clock.now);
  await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'approved', note: null, created_at: b.clock.now });
  await b.insert('proposal_events', { id: pid(), proposal_id: id, status: 'confirmed', note: null, created_at: b.clock.now });
  await b.insert('orders', { id: `o-${id}`, account_id: b.account, proposal_id: id, parent_order_id: null, client_order_id: id, broker: 'fake', mode: 'paper', symbol: 'NOVA', side, purpose: buy ? 'entry' : 'exit', order_type: buy ? 'limit' : 'market', time_in_force: 'day', qty, limit_price: buy ? '414' : null, stop_price: buy ? '379.6' : null, max_cost_cents: shown.maxCostCents === null ? null : Number(shown.maxCostCents), created_at: b.clock.now });
  await b.insert('order_events', { id: pid(), order_id: `o-${id}`, status: 'filled', filled_qty: filled, avg_fill_price: '412.6', created_at: b.clock.now });
  await b.insert('equity_snapshots', { id: pid(), account_id: b.account, taken_at: b.clock.now, session_date: null, reason: 'fill', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: JSON.stringify(left === null ? [] : [{ symbol: 'NOVA', qty: left }]), created_at: b.clock.now });
};

test('APP-240: after a split the number that was sold says nothing: it is over only when the account was seen without the name', async () => {
  const b = await holding(), order = filling(b); // 9.895 bought, two for one since: 19.79
  await drop(b);
  await wait(b, 2);
  later(b, 1); await order('sell', '19.79', '12', '7.79'); await look(b);
  expect((await seen(b))[0]!.over).toBeNull(); // more than was bought, and a part is still held without a stop-loss
  const at = later(b, 1);
  await order('sell', '7.79', '7.79', null); later(b, 1); await look(b);
  expect((await seen(b))[0]!.over).toBe(at);
});

test('APP-240: sold by Pentad, it is over when the sale filled; what is bought or sold of the name later says nothing of it', async () => {
  const b = await holding(), order = filling(b);
  await drop(b);
  await wait(b, 2);
  later(b, 1); await order('sell', '5', '5', '4.895'); await look(b);
  expect((await seen(b))[0]!.over).toBeNull(); // a part is still held
  const at = later(b, 1);
  await order('sell', '4.895', '4.895', null); later(b, 1); await look(b);
  expect((await seen(b))[0]!.over).toBe(at);
  const other = await holding();
  await drop(other); await wait(other, 2);
  const id = pid(), { account } = other;
  await other.insert('proposals', { ...(await db.prepare('SELECT * FROM proposals WHERE account_id = ?').bind(account).first<Record<string, string | number | null>>())!, id });
  await sayYes(db, id, other.clock.now);
  for (const status of ['approved', 'confirmed']) await other.insert('proposal_events', { id: pid(), proposal_id: id, status, note: null, created_at: other.clock.now });
  await other.insert('orders', { ...(await db.prepare("SELECT * FROM orders WHERE account_id = ? AND purpose = 'entry'").bind(account).first<Record<string, string | number | null>>())!, id: `o-${id}`, proposal_id: id, client_order_id: id, created_at: other.clock.now });
  await other.insert('order_events', { id: pid(), order_id: `o-${id}`, status: 'filled', filled_qty: '9.895', avg_fill_price: '412.6', created_at: other.clock.now });
  await look(other);
  expect((await seen(other))[0]!.over).toBeNull();
});

test('APP-240: once Pentad has sold all of it, a share from elsewhere in the account keeps nothing open; after a part of it, a change of ticker still does', async () => {
  const b = await holding();
  await drop(b); await wait(b, 2); later(b, 1);
  await filling(b)('sell', '9.895', '9.895', '9.895'); // the account was written down before the broker took the shares off it
  await look(b);
  expect((await seen(b))[0]!.over).toBeNull();
  const at = later(b, 1);
  await written(b, ['OUTS']); later(b, 1); await look(b);
  expect((await seen(b))[0]!.over).toBe(at);

  const c = await holding();
  await drop(c); await wait(c, 2); later(c, 1);
  await filling(c)('sell', '9.895', '5', '4.895');
  later(c, 1); await written(c, ['NEWT']); await look(c);
  expect((await seen(c))[0]!.over).toBeNull();
});

test('APP-240: gone in Alpaca\u2019s own app: the round that ends its stop-loss gives the time', async () => {
  const b = await holding(), open = vi.spyOn(b.broker, 'openOrders').mockResolvedValue([]);
  await wait(b, 3);
  expect(await seen(b)).toMatchObject([{ kind: 'no_stop', over: null }]);
  open.mockRestore();
  vi.spyOn(b.broker, 'positions').mockResolvedValue([]);
  const at = later(b, 1);
  await tick(b.desk, b.account); await look(b);
  expect((await seen(b))[0]!.over).toBeNull(); // the account under its new ticker would look the same to that round
  later(b, 1); await written(b, ['NEWT']); await look(b);
  expect((await seen(b))[0]!.over).toBeNull();
  later(b, 1); await written(b, []); await look(b);
  expect((await seen(b))[0]!.over).toBe(at);
});

test('APP-240: a watch that is late is over at the first good round after it', async () => {
  const b = await holding();
  await minute(b.desk, b.account); await look(b);
  const at = later(b, 11);
  expect(await lookIn(db, b.account, at)).toBe(true);
  await look(b);
  expect(await seen(b)).toEqual([{ kind: 'unwatched', symbol: null, seen: at, over: null }]);
  // Told once more at the close: still the same one.
  await db.prepare("INSERT INTO notifications (id, account_id, kind, category, title, body, link, dedupe_key, created_at) SELECT id || '-2', account_id, kind, category, title, body, link, dedupe_key || ':ended', ?2 FROM notifications WHERE account_id = ?1 AND dedupe_key LIKE '%:round-late:%'").bind(b.account, later(b, 1)).run();
  await look(b);
  expect(await seen(b)).toHaveLength(1);
  later(b, 1);
  expect(await minute(b.desk, b.account)).toBe('good');
  const good = b.clock.now;
  await look(b);
  expect((await seen(b)).map(i => i.over && Date.parse(i.over))).toEqual([Date.parse(good)]);
});

test('APP-240: a day over the loss limit is over once a later evening has looked at the loss', async () => {
  const b = await bench(), at = b.clock.now;
  await b.lossDay('2026-12-29'); await look(b);
  expect(await seen(b)).toEqual([{ kind: 'loss_day', symbol: null, seen: at, over: null }]);
  const run = pid(), next = later(b, 24 * 60);
  await b.insert('runs', { id: run, account_id: b.account, london_date: '2026-12-30', us_session_date: '2026-12-30', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: next });
  await b.insert('job_runs', { id: pid(), run_id: run, step: 'loss_check', started_at: next, ok: 1, created_at: next });
  await look(b);
  await b.insert('run_events', { id: pid(), run_id: run, status: 'failed', created_at: next }); await look(b);
  expect((await seen(b))[0]!.over).toBeNull(); // the evening did not get through
  await b.insert('run_events', { id: pid(), run_id: run, status: 'complete', created_at: next }); await look(b);
  expect((await seen(b))[0]!.over).toBe(next);
});

test('APP-240: one that could not be written is written by a later look with the time it was seen; one long over from before the record keeps none', async () => {
  const b = await bench(), at = b.clock.now;
  await turnOn(db, b.account, 'broker', 'x', at);
  const batch = vi.spyOn(db, 'batch').mockRejectedValue(new Error('down')), log = vi.spyOn(console, 'error').mockReturnValue();
  await look(b); // it fails without a word to anyone but the log
  expect([await seen(b), log.mock.calls.length > 0]).toEqual([[], true]);
  batch.mockRestore();
  const off = later(b, 5); await resume(b); later(b, 5); await look(b);
  expect(await seen(b)).toEqual([{ kind: 'stopped', symbol: null, seen: at, over: off }]);
  const old = await bench(); await turnOn(db, old.account, 'broker', 'x', old.clock.now); await resume(old);
  later(old, 24 * 60 + 1); await look(old);
  expect(await seen(old)).toEqual([]);
});

test('APP-240: when the record cannot be read or written, the minute\u2019s round does not notice; a quiet minute reads a handful of rows', async () => {
  const b = await holding(), env = makeEnv({ DATA_SOURCE: 'live' }), prepare = db.prepare.bind(db);
  await db.prepare('DELETE FROM accounts').run();
  await b.insert('accounts', { id: b.account, owner_email: env.OWNER_EMAIL!, created_at: '2026-12-01T00:00:00Z' });
  vi.spyOn(console, 'error').mockReturnValue();
  const goodAt = (): Promise<string | null> => db.prepare('SELECT good_at FROM broker_rounds WHERE account_id = ?').bind(b.account).first<string>('good_at');
  const broken = vi.spyOn(db, 'prepare').mockImplementation(sql => { if (/incident|switch_events s/.test(sql)) throw new Error('down'); return prepare(sql); });
  const at = later(b, 1);
  await everyMinute(env, b.desk);
  expect(Date.parse((await goodAt())!)).toBe(Date.parse(at));
  let read = 0;
  broken.mockImplementation(sql => {
    const count = (s: D1PreparedStatement): D1PreparedStatement => new Proxy(s, { get: (t, k) => k === 'bind' ? (...v: unknown[]) => count(t.bind(...v)) : k === 'all' || k === 'first' ? async (column?: string) => { const all = await t.all(); read += all.meta.rows_read; const row = all.results[0] ?? null; return k === 'all' ? all : column && row ? row[column] : row; } : Reflect.get(t, k) as unknown });
    return count(prepare(sql));
  });
  await look(b);
  expect(read).toBeLessThan(30);
});

test('APP-240: neither the switch nor the gate asks the record: with a false one in it both say what they said before', async () => {
  const b = await holding(), before = await readGateState(b.desk, b.account);
  await b.insert('incidents', { id: pid(), account_id: b.account, mode: 'paper', kind: 'stopped', symbol: null, about: 'x', seen_at: b.clock.now, created_at: b.clock.now });
  expect([await readGateState(b.desk, b.account), await isSwitchOn(db, b.account)]).toEqual([before, false]);
});
