// `GET /api/now` (APP-018, APP-019): right, cheap on a full database, silent towards providers, and never a visit.
import { env as bindings } from 'cloudflare:workers';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { Now, Today } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import { keepBare } from '../src/broker/bare.ts';
import { MARKED, NOT_MARKED, WRITTEN_OVER } from '../src/routes/now.ts';
import { ulid } from '../src/storage/ids.ts';
import { ask, cameFrom, makeEnv, serveKeys } from './helpers.ts';
import { willing } from './passkeys.ts';

const DB = bindings.DB, AT = '2026-12-29T09:00:00Z';
let n = 0, me = '';
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(AT), toFake: ['Date'] });
  vi.restoreAllMocks(); serveKeys(); me = `now${++n}`;
  await DB.batch(['accounts', 'watchlist_items', 'notifications', 'push_subscriptions', 'signals', 'universe_members'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await add('accounts', { id: me, owner_email: `${me}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
});
afterAll(() => { vi.useRealTimers(); });

const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const live = (over: Partial<Env> = {}): Env => makeEnv({ DATA_SOURCE: 'live', ...over });
const now = async (env = live(), headers: Record<string, string> = {}): Promise<Now> => Now.parse(await (await ask('/api/now', { env, headers })).json());
let k = 0;
const id = (ms = Date.parse(AT)): string => ulid(ms + k++);
const proposal = async (at: string, ...events: string[]): Promise<void> => proposalIn('paper', at, ...events);
const proposalIn = async (mode: string, at: string, ...events: string[]): Promise<void> => {
  const p = id();
  await cameFrom(DB, `r-${me}`, me);
  await add('proposals', { id: p, run_id: `r-${me}`, account_id: me, call_id: 'c', symbol: 'NOVA', side: 'buy', weight_bps: 400, qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode, created_at: at });
  for (const status of events) await add('proposal_events', { id: id(), proposal_id: p, status, created_at: at });
};
const order = async (purpose: string, statuses: string[], over: Record<string, string> = {}): Promise<void> => {
  const o = id();
  await add('orders', { id: o, account_id: me, client_order_id: o, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose, order_type: 'stop', time_in_force: 'day', qty: '1', created_at: AT, ...over });
  for (const status of statuses) await add('order_events', { id: id(), order_id: o, status, created_at: AT });
};
const notice = (over: Record<string, string | null> = {}): Promise<unknown> => { const i = id(); return add('notifications', { id: i, account_id: me, kind: 'safety', category: 'trades', title: 't', body: 'b', link: '/agents', dedupe_key: i, created_at: AT, ...over }); };
const event = (run: string, status: string): Promise<unknown> => add('run_events', { id: id(), run_id: run, status, created_at: AT });

test('APP-018: before anything has happened it says so, and with SCREEN_REFRESH off a page that is open is told to stop asking', async () => {
  expect(await now()).toMatchObject({ sample: false, mode: 'paper', refresh: true, unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false });
  await DB.prepare('DELETE FROM accounts').run();
  expect(await now()).toMatchObject({ sample: false, unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false });
  for (const DATA_SOURCE of ['live', 'demo'] as const) {
    expect([(await now(makeEnv({ DATA_SOURCE, SCREEN_REFRESH: 'off' }))).refresh, (await now(makeEnv({ DATA_SOURCE, SCREEN_REFRESH: 'on' }))).refresh]).toEqual([false, true]);
  }
});

test('APP-018: what waits, what is open, what is unread and whether trading is stopped', async () => {
  await proposal('2026-12-28T21:40:00Z'); await proposal('2026-12-28T21:40:00Z', 'approved'); await proposal('2026-12-28T21:40:00Z', 'skipped'); await proposal('2026-12-27T21:40:00Z');
  await proposalIn('dry', '2026-12-28T21:40:00Z'); // of a practice evening: nobody can approve it
  await order('stop', ['created', 'accepted']); // rests, and waits for nothing
  await order('external', ['accepted'], { mode: 'live' });
  await order('external', []); await order('external', ['created', 'accepted']); await order('external', ['accepted', 'filled']); await order('external', ['accepted', 'cancelled', 'accepted']);
  await notice(); await notice(); await notice({ read_at: AT });
  for (let i = 0; i < 99; i++) await notice({ read_at: AT, created_at: '2026-12-01T00:00:00Z' }); // the newest hundred count, and not the oldest
  expect(await now()).toMatchObject({ waiting: 2, open_orders: 2, unread: 2, stopped: false });
  await add('switch_events', { id: id(), account_id: me, state: 'on', cause: 'owner', created_at: AT });
  expect((await now()).stopped).toBe(true);
  vi.setSystemTime(new Date('2026-12-29T21:20:00Z')); // the next evening run was due: by the clock alone nothing waits any more
  expect((await now()).waiting).toBe(0);
});

test('APP-262: why trading is stopped, whether buys alone are, and nothing that is not so', async () => {
  const quiet = { why: null, buys_stopped: false, no_stop: [] };
  expect((await now()).safety).toEqual(quiet);
  let stop = '';
  for (const cause of ['owner', 'reconciliation', 'broker', 'overspend', 'no_stop', 'journal']) {
    await add('switch_events', { id: stop = id(), account_id: me, state: 'on', cause, created_at: AT });
    expect(await now()).toMatchObject({ stopped: true, safety: { ...quiet, why: cause } });
  }
  const proof = await willing(DB)(me, { purpose: 'resume', subject: stop }, AT);
  if ('use' in proof) await add('passkey_uses', proof.use(AT));
  await add('switch_events', { id: id(), account_id: me, state: 'off', cause: 'owner', created_at: AT });
  expect(await now()).toMatchObject({ stopped: false, safety: quiet });

  const lost = (london_date: string): Promise<unknown> => add('loss_days', { id: id(), account_id: me, london_date, breached_at: AT, baseline_cents: 100, net_flows_cents: 0, value_cents: 97 });
  const evening = async (day: string): Promise<void> => {
    const run = `daily-${me}-${day}`;
    await add('runs', { id: run, account_id: me, london_date: day, universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: AT });
    await event(run, 'complete'); await add('job_runs', { id: id(), run_id: run, step: 'loss_check', started_at: AT, ok: 1, created_at: AT });
  };
  await lost('2026-12-21');
  expect((await now()).safety.buys_stopped).toBe(true);
  await evening('2026-12-21');
  expect((await now()).safety.buys_stopped).toBe(true); // the same day's run ends nothing
  await evening('2026-12-22');
  expect((await now()).safety.buys_stopped).toBe(false);
  await lost('2026-12-28');
  expect((await now()).safety).toEqual({ ...quiet, buys_stopped: true });
});

test('APP-262: holdings without a stop-loss, as the last look found them; once it is old it is not known, never fine', async () => {
  const at = async (minutes: number): Promise<unknown> => { vi.setSystemTime(new Date(Date.parse(AT) + minutes * 60_000)); return (await now()).safety.no_stop; };
  const bare = [{ symbol: 'NOVA', placing: false }, { symbol: 'COIN/USD', placing: true }];
  await keepBare(DB, me, { held: 3, bare }, AT);
  expect([await at(0), await at(10), await at(11)]).toEqual([bare, bare, null]);
  await keepBare(DB, me, { held: 3, bare: [] }, AT);
  expect([await at(10), await at(11)]).toEqual([[], null]);
  await keepBare(DB, me, { held: 0, bare: [] }, AT);
  expect(await at(600)).toEqual([]); // nothing is held, so no look is due
  await order('external', ['accepted']);
  expect([await at(10), await at(11)]).toEqual([[], null]); // it may have filled, and nobody has looked
});

test('APP-262: a buy that has filled since the last look, or before any, is not known until somebody has looked', async () => {
  const at = async (minutes: number): Promise<unknown> => { vi.setSystemTime(new Date(Date.parse(AT) + minutes * 60_000)); return (await now()).safety.no_stop; };
  const later = (minutes: number): string => new Date(Date.parse(AT) + minutes * 60_000).toISOString();
  const filled = async (minutes: number): Promise<void> => {
    const o = id(), created_at = later(minutes);
    await add('orders', { id: o, account_id: me, client_order_id: o, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'buy', purpose: 'external', order_type: 'limit', time_in_force: 'day', qty: '1', created_at });
    await add('order_events', { id: id(), order_id: o, status: 'filled', filled_qty: '1', avg_fill_price: '1', created_at });
    await add('fills', { id: id(), order_id: o, broker_fill_id: o, qty: '1', price: '1', amount_cents: 100, filled_at: created_at, created_at });
  };
  await filled(0); // no look has ever come to an end
  expect([await at(0), await at(60)]).toEqual([null, null]);
  await keepBare(DB, me, { held: 0, bare: [] }, later(61)); // all of it was sold again
  expect([await at(62), await at(600)]).toEqual([[], []]);
  await filled(600);
  expect([await at(600), await at(601), await at(660)]).toEqual([null, null, null]); // the last look was before it
  await keepBare(DB, me, { held: 1, bare: [{ symbol: 'NOVA', placing: true }] }, later(602));
  expect([await at(603), await at(620)]).toEqual([[{ symbol: 'NOVA', placing: true }], null]);
  await filled(621); await keepBare(DB, me, { held: 1, bare: [] }, later(620));
  expect(await at(621)).toBeNull(); // also when that look is only a minute old
});

test('APP-018: how far a run has got is said while it runs, as Today says it, and is null once it has ended', async () => {
  const run = `daily-${me}-2026-12-28`, other = `daily-${me}x-2026-12-29`;
  for (const symbol of ['NOVA', 'MERI', 'ORBT']) await add('universe_members', { id: `${me}${symbol}`, universe_version: 'v', symbol, name: symbol, asset_class: 'us_equity', grp: 'us', rank: 1, qty_step: '1', valid_from: '2026-01-01' });
  await add('runs', { id: run, account_id: me, london_date: '2026-12-28', us_session_date: '2026-12-28', universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: AT });
  await event(`daily-${me}-2026-12-27`, 'failed'); await event(run, 'running'); await event(other, 'failed');
  for (const check_name of ['fundamentals', 'sentiment', 'technicals']) await add('verdicts', { id: id(), run_id: run, symbol: 'NOVA', check_name, signal: '+', label: 'x', created_at: AT });
  const said = await now(), today = Today.parse(await (await ask('/api/today', { env: live({ ALPACA_KEY_ID: '' }) })).json());
  expect(said.run).toEqual({ status: 'running', done: 1, total: 3 });
  expect(today.run).toMatchObject(said.run!);
  await event(run, 'complete');
  expect((await now()).run).toEqual({ status: 'complete', done: null, total: null });
});

test('APP-018: the mark stays while nothing changes, and is another one after any change behind a screen', async () => {
  const seen: string[] = [(await now()).mark];
  vi.setSystemTime(new Date(Date.parse(AT) + 3_600_000));
  expect((await now()).mark).toBe(seen[0]); // time alone changes nothing
  const differs = async (what: string, change: () => Promise<unknown>): Promise<void> => { await change(); const { mark } = await now(); expect(seen, what).not.toContain(mark); seen.push(mark); };
  const signal = (state: string, checked: string, since = AT): Promise<unknown> => DB.prepare("INSERT INTO signals (name, state, since, checked_at) VALUES ('news', ?1, ?3, ?2) ON CONFLICT (name) DO UPDATE SET state = ?1, since = ?3, checked_at = ?2").bind(state, checked, since).run();
  const env = live(), post = (path: string, method: string, body: object): Promise<Response> => ask(path, { env, method, body: JSON.stringify(body), headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': `key-${id()}`, 'content-type': 'application/json' } });
  await differs('a notice', () => notice());
  await differs('an order moves', () => order('stop', ['accepted']));
  await differs('a proposal', () => proposal(AT));
  await differs('a run', () => event(`daily-${me}-2026-12-28`, 'running'));
  await differs('the switch', () => add('switch_events', { id: id(), account_id: me, state: 'on', cause: 'owner', created_at: AT }));
  await differs('a passkey', () => add('passkey_removals', { id: id(), passkey_id: id(), created_at: AT }));
  await differs('a comparison of the account', () => add('job_runs', { id: id(), step: 'reconcile', agent: me, started_at: AT, ok: 1, created_at: AT }));
  await differs('a watched thing goes bad', () => signal('bad', AT));
  await signal('bad', '2026-12-29T09:05:00Z');
  expect((await now()).mark).toBe(seen.at(-1)); // it was looked at again, and stands as before
  await differs('it was well for a moment, and is bad again', () => signal('bad', '2026-12-29T09:20:00Z', '2026-12-29T09:20:00Z'));
  await differs('a device', () => add('push_subscriptions', { id: 'd', account_id: me, endpoint: 'https://push.example.invalid/x', p256dh: 'p', auth: 'a', created_at: AT }));
  await differs('a push arrives', () => DB.prepare('UPDATE push_subscriptions SET last_ok_at = ?').bind(AT).run());
  await add('universe_members', { id: `${me}NOVA`, universe_version: 'v', symbol: 'NOVA', name: 'Nova', asset_class: 'us_equity', grp: 'us', rank: 1, qty_step: '1', valid_from: '2026-01-01' });
  seen.push((await now()).mark);
  await differs('the watchlist', async () => { expect((await post('/api/watchlist', 'PUT', { symbols: ['NOVA'] })).status).toBe(200); });
  await differs('all read', async () => { expect((await post('/api/notifications/read', 'POST', {})).status).toBe(200); });
});

test('APP-018: a warning that goes by the age of a look moves the mark when it begins and when it is over: the watch over Pentad itself, and the one over the orders', async () => {
  const minutes = (n: number): string => new Date(Date.parse(AT) + n * 60_000).toISOString(), at = async (n: number): Promise<string> => { vi.setSystemTime(new Date(minutes(n))); return (await now()).mark; };
  const watched = (n: number): Promise<unknown> => DB.prepare("INSERT INTO signals (name, state, since, checked_at) VALUES ('watchdog', 'ok', 'x', ?1) ON CONFLICT (name) DO UPDATE SET checked_at = ?1").bind(minutes(n)).run();
  const good = (n: number): Promise<unknown> => DB.prepare('INSERT INTO broker_rounds (account_id, started_at, good_at) VALUES (?1, ?2, ?2) ON CONFLICT (account_id) DO UPDATE SET good_at = ?2').bind(me, minutes(n)).run();
  await watched(0); await good(0);
  const fine = await at(5);
  await good(30);
  const [unwatched, still] = [await at(30), await at(35)];
  expect([unwatched === fine, still]).toEqual([false, unwatched]);
  await watched(35);
  expect(await at(36)).toBe(fine);
  await watched(50);
  expect(await at(50)).not.toBe(fine); // no good round for twenty minutes
  await good(50);
  expect(await at(51)).toBe(fine);
});

test('APP-018: no table is forgotten: each is in the mark, or is named here with the reason why no screen misses it', async () => {
  const { results } = await DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' AND name <> 'd1_migrations'").all<{ name: string }>();
  expect([...MARKED, ...Object.keys(WRITTEN_OVER), ...Object.keys(NOT_MARKED)].sort()).toEqual(results.map(r => r.name).sort());
});

/** The database, counting the rows that are read. */
const counted = (): { db: D1Database; rows: () => number } => {
  let rows = 0;
  const count = <T extends D1Result>(r: T): T => { rows += r.meta.rows_read; return r; };
  const db = new Proxy(DB, { get: (target, name) => {
    if (name === 'batch') return async (all: D1PreparedStatement[]) => (await target.batch(all)).map(count);
    if (name === 'prepare') return (sql: string) => {
      const wrap = (s: D1PreparedStatement): D1PreparedStatement => new Proxy(s, { get: (one, does) => {
        if (does === 'bind') return (...v: unknown[]) => wrap(one.bind(...v));
        if (does === 'all') return async () => count(await one.all());
        if (does === 'first') return async (column?: string) => { const [row] = count(await one.all()).results; return row ? (column ? row[column] : row) : null; };
        const value: unknown = Reflect.get(one, does, one);
        return typeof value === 'function' ? value.bind(one) as unknown : value;
      } });
      return wrap(target.prepare(sql));
    };
    return Reflect.get(target, name, target) as unknown;
  } });
  return { db, rows: () => rows };
};
const many = (count: number, table: string, columns: string, values: string): D1PreparedStatement => DB.prepare(`WITH RECURSIVE t(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM t WHERE i < ${count}) INSERT INTO ${table} (${columns}) SELECT ${values} FROM t`);

test('APP-018: on a database of some years it reads under 300 rows, and asks no provider', async () => {
  const run = `daily-${me}-2026-12-28`, old = `'01H' || '${me}' || i`; // an id begins with its time, and this one is of 2023
  await cameFrom(DB, `r-${me}`, me);
  await DB.batch([
    many(6000, 'notifications', 'id, account_id, kind, category, title, body, link, dedupe_key, created_at', `${old}, '${me}', 'x', 'trades', 't', 'b', '/', ${old}, strftime('%Y-%m-%dT%H:%M:%SZ', '2020-01-01', '+' || i || ' hours')`),
    many(6000, 'orders', 'id, account_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at', `${old}, '${me}', ${old}, 'fake', 'paper', 'NOVA', 'sell', 'stop', 'stop', 'day', '1', '2024-01-01T00:00:00Z'`),
    many(18000, 'order_events', 'id, order_id, status, created_at', `'e' || ${old}, '01H${me}' || (i % 6000 + 1), 'expired', '2024-01-01T00:00:00Z'`),
    many(3000, 'proposals', 'id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at', `${old}, 'r-${me}', '${me}', 'c', 'NOVA', 'buy', '1', 'limit', '1', 'awaiting_approval', 'paper', '2024-01-01T00:00:00Z'`),
    many(3000, 'run_events', 'id, run_id, status, created_at', `${old}, 'daily-${me}-' || date('2016-01-01', '+' || i || ' days'), 'complete', '2024-01-01T00:00:00Z'`),
    many(20000, 'job_runs', 'id, step, started_at, ok, created_at', `${old}, 'round', '2024-01-01T00:00:00Z', 1, '2024-01-01T00:00:00Z'`),
    many(60, 'loss_days', 'id, account_id, london_date, breached_at, baseline_cents, net_flows_cents, value_cents', `${old}, '${me}', date('2024-01-01', '+' || i || ' days'), '2024-01-01T00:00:00Z', 1, 0, 1`),
    many(1000, 'runs', 'id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at', `'daily-${me}-' || date('2022-01-01', '+' || i || ' days'), '${me}', date('2022-01-01', '+' || i || ' days'), 'v', 'h', 'p', '2024-01-01T00:00:00Z'`),
    many(1000, 'job_runs', 'id, run_id, step, started_at, ok, created_at', `'loss' || ${old}, 'daily-${me}-' || date('2022-01-01', '+' || i || ' days'), 'loss_check', '2024-01-01T00:00:00Z', 1, '2024-01-01T00:00:00Z'`),
    many(500, 'switch_events', 'id, account_id, state, cause, created_at', `${old}, '${me}', 'on', 'owner', '2024-01-01T00:00:00Z'`),
  ]);
  // A busy day: ten names, each with a stop for the day, and three proposals.
  for (let i = 0; i < 50; i++) await order('stop', ['created', 'accepted', 'expired']);
  await order('external', ['created', 'accepted']);
  for (let i = 0; i < 3; i++) await proposal('2026-12-28T21:40:00Z', 'approved');
  await event(run, 'complete');
  await keepBare(DB, me, { held: 20, bare: [{ symbol: 'NOVA', placing: false }] }, AT);
  const before = await DB.prepare('SELECT COUNT(*) AS n FROM raw_fetches').first('n'), { db, rows } = counted();
  expect(await now(live({ DB: db }))).toMatchObject({ unread: 100, waiting: 3, open_orders: 1, stopped: true, safety: { why: 'owner', buys_stopped: false, no_stop: [{ symbol: 'NOVA', placing: false }] }, run: { status: 'complete' } });
  expect(rows()).toBeGreaterThan(40); // it is counted
  expect(rows()).toBeLessThan(300);

  // While a run goes on, the names are counted as well: 600 in this list, after a year of lists.
  await DB.batch([
    many(7200, 'universe_members', 'id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from', `${old}, 'v' || (i % 12), 'S' || (i / 12), 'n', 'us_equity', 'us', 1, '1', '2026-01-01'`),
    DB.prepare(`INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) VALUES ('daily-${me}-2026-12-29', '${me}', '2026-12-29', 'v1', 'h', 'p', '${AT}')`),
    many(1800, 'verdicts', 'id, run_id, symbol, check_name, signal, label, created_at', `${old}, 'daily-${me}-2026-12-29', 'S' || (i / 3), CASE i % 3 WHEN 0 THEN 'fundamentals' WHEN 1 THEN 'sentiment' ELSE 'technicals' END, '+', 'x', '${AT}'`),
  ]);
  await event(`daily-${me}-2026-12-29`, 'running');
  const going = counted();
  expect((await now(live({ DB: going.db }))).run).toMatchObject({ status: 'running', total: 600 });
  expect(going.rows()).toBeLessThan(10_000);
  expect(vi.mocked(globalThis.fetch).mock.calls.every(([to]) => String(to instanceof Request ? to.url : to).includes('/cdn-cgi/access/certs'))).toBe(true);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM raw_fetches').first('n')).toBe(before);
});

test('APP-019: it is never a visit, whatever it says of itself; another read by a person is one', async () => {
  await notice();
  const seenAt = (): Promise<unknown> => DB.prepare('SELECT seen_at FROM notifications').first('seen_at');
  await now(live(), { 'pentad-visible': '1' });
  expect(await seenAt()).toBeNull();
  await ask('/api/menu', { env: live(), headers: { 'pentad-visible': '1' } });
  expect(await seenAt()).toBe('2026-12-29T09:00:00.000Z');
});
