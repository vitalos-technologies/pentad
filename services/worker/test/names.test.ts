// Asset detail, Advanced chart and Watchlist from the database (APP-107, APP-110, APP-111, ENG-035). Names are invented.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Asset, Bars, Watchlist } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import { addBars } from '../src/storage/bars.ts';
import { NEWS_NOT_USED } from '../src/agents/outlets.ts';
import { candidatesStep } from '../src/pipeline/candidates.ts';
import { pinnedNames, pinsOfRun } from '../src/storage/names.ts';
import { ask, makeEnv, rewrite, serveKeys } from './helpers.ts';

const DB = bindings.DB;
let n = 0, me = '';
/** The journal cannot be emptied, so each test has an account and a name of its own. */
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-30T10:00:00Z') }); // a Wednesday morning, before the evening's run
  vi.restoreAllMocks(); serveKeys(); me = `n${++n}`;
  await DB.batch(['accounts', 'bars_daily', 'universe_members', 'watchlist_items', 'followed_names', 'idempotency_keys'].map(t => DB.prepare(`DELETE FROM ${t}`)));
});
afterEach(() => { vi.useRealTimers(); });
type Row = Record<string, string | number | null>;
const add = (table: string, row: Row): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const account = (id = me): Promise<unknown> => add('accounts', { id, owner_email: `${id}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
const member = (symbol: string, left: string | null = null): Promise<unknown> => add('universe_members', { id: `${me}${symbol}`, universe_version: 'v', symbol, name: `${symbol} Inc.`, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', rank: 1, qty_step: '1', valid_from: '2026-01-01', valid_to: left });
const day = (back: number): string => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
/** One close a day, the last one yesterday's. */
const closes = (symbol: string, prices: readonly number[]): Promise<unknown> => addBars(DB, prices.map((p, k) => {
  const sessionDate = day(prices.length - k);
  return { symbol, sessionDate, open: String(p), high: String(p + 1), low: String(p - 1), close: String(p), volume: '1500', source: symbol.includes('/') ? 'alpaca_us' as const : 'sip' as const, rawId: 'r', fetchedAt: new Date(Date.parse(sessionDate) + 86_400_000 + 1000).toISOString() };
}));
const run = async (date: string, status: string | null = 'complete', who = me): Promise<string> => {
  const id = `daily-${who}-${date}`;
  await add('runs', { id, account_id: who, london_date: date, us_session_date: date, universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: `${date}T21:16:00Z` });
  await add('run_events', { id: `${id}:running`, run_id: id, status: 'running', note: null, created_at: `${date}T21:15:00Z` });
  if (status) await add('run_events', { id: `${id}:${status}`, run_id: id, status, note: null, created_at: `${date}T21:42:00Z` });
  return id;
};
const verdict = (id: string, symbol: string, check: string, signal: string, over: Row = {}): Promise<unknown> => add('verdicts', { id: `${id}:${symbol}:${check}`, run_id: id, symbol, check_name: check, signal, label: 'Label', text: 'Reason.', created_at: `${id.slice(-10)}T21:30:00Z`, ...over });
const asked = (id: string, symbol: string, check: string, outcome: string, reason: string | null, n = '1'): Promise<unknown> => add('agent_calls', { id: `${id}:${symbol}:${check}:${n}`, run_id: id, symbol, agent: check, model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome, reject_reason: reason, created_at: 'x' });
const call = (id: string, symbol: string, action: string, who = me): Promise<unknown> => add('calls', { id: `${id}:${symbol}`, run_id: id, account_id: who, symbol, action, reason: 'r', held: 0, opened: 1, created_at: `${id.slice(-10)}T21:39:00Z` });
const proposal = (id: string, symbol: string, over: Row = {}): Promise<unknown> => add('proposals', { id: `${id}:${symbol}:p`, run_id: id, account_id: me, call_id: 'c', symbol, side: 'buy', weight_bps: 400, qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: `${id.slice(-10)}T21:40:00Z`, ...over });
const live = (over: Partial<Env> = {}): Env => makeEnv({ DATA_SOURCE: 'live', /* The newest price has its own tests (quotes.test.ts): the clock stands still here, and a call would wait on it for ever. */ ALPACA_KEY_ID: '', ...over });
const get = (path: string): Promise<Response> => ask(path, { env: live() });
const asset = async (symbol: string): Promise<Asset> => Asset.parse(await (await get(`/api/assets/${encodeURIComponent(symbol)}`)).json());
const bars = async (symbol: string, range: string): Promise<Bars> => Bars.parse(await (await get(`/api/assets/${encodeURIComponent(symbol)}/bars?range=${range}`)).json());
const watchlist = async (query = ''): Promise<Watchlist> => Watchlist.parse(await (await get(`/api/watchlist${query}`)).json());
let keys = 0;
/** The limit of ten a minute has its own tests; here each change starts a fresh minute. */
const save = async (symbols: unknown, more?: unknown): Promise<Response> => {
  await DB.prepare('DELETE FROM idempotency_keys').run();
  return ask('/api/watchlist', { method: 'PUT', env: live(), body: JSON.stringify({ symbols, more }), headers: { origin: 'https://pentad-preview.example.workers.dev', 'Idempotency-Key': `names-${++keys}`.padEnd(20, 'x') } });
};
/** The star of one name. */
const star = async (symbol: string, on = true): Promise<Response> => {
  await DB.prepare('DELETE FROM idempotency_keys').run();
  return ask(`/api/watchlist/${encodeURIComponent(symbol)}`, { method: on ? 'PUT' : 'DELETE', env: live(), body: '{}', headers: { origin: 'https://pentad-preview.example.workers.dev', 'Idempotency-Key': `names-${++keys}`.padEnd(20, 'x') } });
};
const lists = async (): Promise<[string[], string[]]> => { const w = await watchlist(); return [w.items.map(i => i.symbol), w.more.map(i => i.symbol)]; };

test('the first day: no list of names is "no data yet", a name without a price or a run says so, and nothing is made', async () => {
  for (const path of ['/api/assets/NOVA', '/api/assets/NOVA/bars']) expect((await get(path)).status, path).toBe(503);
  expect(await watchlist('?add=NOVA')).toMatchObject({ sample: false, slots: 5, run_time: '21:15', items: [], adding: null });
  await member('NOVA');
  const nothing = { state: 'none', label: 'No verdict', text: 'No run has looked at it yet.', bullish_bps: null, unchanged_since: null };
  expect(await asset('NOVA')).toMatchObject({
    sample: false, symbol: 'NOVA', name: 'NOVA Inc.', logo: null, price: null, change_bps: null, priced_on: null, pinned: false, call: null, series: { days: [], prices: [], average: [] },
    research: { fundamentals: nothing, sentiment: nothing, technicals: nothing }, agree: { count: 0, of: 0 }, proposal: null, waiting: null,
  });
  expect(await bars('NOVA', '3M')).toMatchObject({ price: null, bars: [], average: [], trend: null });
  for (const path of ['/api/assets/ZZZ', '/api/assets/ZZZ/bars']) expect((await get(path)).status, path).toBe(404);
  expect((await get('/api/assets/NOVA/bars?range=9Y')).status).toBe(400);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM accounts').first('n')).toBe(0);
});

test('a name with everything: the last close with its day, the checks of the last finished run, and the waiting proposal', async () => {
  await account(); await member('NOVA');
  await closes('NOVA', Array.from({ length: 230 }, (_, k) => 100 + k));
  const old = await run(day(2)), id = await run(day(1)), going = await run(day(0), null);
  await verdict(old, 'NOVA', 'fundamentals', '-', { label: 'Old' }); await call(old, 'NOVA', 'sell');
  await verdict(id, 'NOVA', 'fundamentals', '+', { label: 'Positive \u00b7 7/10', text: 'Revenue <b>rose</b> 31%.' }); await verdict(id, 'NOVA', 'sentiment', '=', { label: '50% bullish', bullish_pct: 50 }); await verdict(id, 'NOVA', 'technicals', '+', { label: 'Pass' });
  await verdict(going, 'NOVA', 'technicals', '-', { label: 'Tonight' }); // this evening is not over: half of it is not shown
  await call(id, 'NOVA', 'buy'); await proposal(id, 'NOVA'); await add('watchlist_items', { account_id: me, slot: 1, symbol: 'NOVA', updated_at: 'x' });
  const got = await asset('NOVA');
  expect(got).toMatchObject({
    price: '329', change_bps: 30, priced_on: day(1), pinned: true, call: 'buy', agree: { count: 2, of: 3 }, proposal: { side: 'buy', weight_bps: 400 },
    research: { fundamentals: { state: 'positive', label: 'Positive \u00b7 7/10', text: 'Revenue <b>rose</b> 31%.', unchanged_since: null }, sentiment: { state: 'neutral', bullish_bps: 5000 }, technicals: { state: 'positive', label: 'Pass' } },
  });
  expect(got.series.prices).toHaveLength(92); // three months, and the last day
  expect([got.series.prices.at(-1), got.series.average.at(-1), got.series.average[0]]).toEqual(['329', '229.5', null]); // 130 to 329
  expect([got.series.days.length, got.series.days.at(-1), got.series.days[0]]).toEqual([92, day(1), day(92)]); // the finger on the line says the day (APP-303)
});

test('JRN-005: a saved watchlist is a row in the journal with what stood there before and after; a refused one is none', async () => {
  for (const s of ['NOVA', 'KITE']) await member(s);
  const from = (await DB.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM owner_actions').first<number>('n'))!;
  const rows = async (): Promise<unknown[]> => (await DB.prepare('SELECT action, subject_kind, shown_json FROM owner_actions WHERE rowid > ? ORDER BY rowid').bind(from).all<{ action: string; subject_kind: string; shown_json: string }>()).results.map(r => [r.action, r.subject_kind, JSON.parse(r.shown_json)]);
  expect((await save(['NOVA'])).status).toBe(200); expect((await save(['KITE', 'NOVA'])).status).toBe(200); expect((await save([])).status).toBe(200);
  expect((await save(['ZZZ'])).status).toBe(422);
  expect(await rows()).toEqual([['pin', 'watchlist', { before: [], after: ['NOVA'] }], ['pin', 'watchlist', { before: ['NOVA'], after: ['KITE', 'NOVA'] }], ['pin', 'watchlist', { before: ['KITE', 'NOVA'], after: [] }], ['follow', 'watchlist', { before: [], after: ['KITE', 'NOVA'] }]]); // who leaves the five stays on the list
});

test("ENG-024: a coin's day change is its last complete UTC day against the one before; the day still running counts for nothing", async () => {
  await member('BTC/USD'); await account();
  await closes('BTC/USD', [80, 100, 104]);
  await add('watchlist_items', { account_id: me, slot: 1, symbol: 'BTC/USD', updated_at: 'x' });
  const shown = async (): Promise<unknown[]> => {
    const today = await (await get('/api/today')).json<{ watchlist: { price: string | null; change_bps: number | null }[] }>(), chart = await bars('BTC/USD', '1W');
    return [today.watchlist.map(w => [w.price, w.change_bps]), chart.price, chart.change_bps];
  };
  const whole = [[['104', 400]], '104', 400];
  expect(await shown()).toEqual(whole);
  // Today's bar so far, fetched a moment ago.
  await addBars(DB, [{ symbol: 'BTC/USD', sessionDate: day(0), open: '104', high: '200', low: '104', close: '200', volume: '1', source: 'alpaca_us', rawId: 'r', fetchedAt: new Date().toISOString() }]);
  expect(await shown()).toEqual(whole);
});

test('the chart: each range from the last close back, the average only where there are 200 closes, and the rule\'s own answer', async () => {
  await member('NOVA'); await member('DOWN'); await member('FLAT'); await member('BTC/USD');
  await closes('FLAT', Array.from({ length: 230 }, () => 50));
  await closes('NOVA', Array.from({ length: 230 }, (_, k) => 100 + k)); await closes('DOWN', Array.from({ length: 230 }, (_, k) => 400 - k)); await closes('BTC/USD', [10, 20]);
  const count: Record<string, number> = {};
  for (const r of ['1D', '1W', '1M', '3M', '1Y', 'All']) count[r] = (await bars('NOVA', r)).bars.length;
  expect(count).toEqual({ '1D': 1, '1W': 8, '1M': 31, '3M': 92, '1Y': 230, All: 230 });
  const all = await bars('NOVA', 'All');
  expect(all.bars.at(-1)).toEqual({ at: `${day(1)}T12:00:00.000Z`, open: '329', high: '330', low: '328', close: '329', volume: 1500 });
  expect(all.average.filter(a => a !== null)).toHaveLength(31);
  expect(all.trend).toEqual({ result: 'pass', above_bps: 4335, rising_weeks: 6 }); // 329 against 229.5
  expect((await bars('DOWN', '1M')).trend).toMatchObject({ result: 'fail', rising_weeks: 0 });
  expect(await bars('BTC/USD', '3M')).toMatchObject({ sub: 'BTC/USD Inc. \u00b7 Crypto', price: '20', change_bps: 10_000, trend: null, average: [null, null] });
  expect((await bars('FLAT', '1M')).trend).toMatchObject({ result: 'mixed', above_bps: 0 });
});

test.each<[string, [outcome: string, reason: string | null][], string]>([
  ['refused twice', [['rejected', 'figure not on the sheet: 77'], ['rejected', 'figure not on the sheet: 77']], "The AI's answer did not pass its checks, so it was dropped."],
  ['the budget', [['skipped_budget', null]], "The day's AI budget was used up before this check."],
  ['a closed market', [['error', 'market closed, nothing recent to carry forward']], 'The US market was closed, and there was nothing recent to carry over.'],
  ['no sheet', [['error', 'no sheet could be built']], 'Its stored data could not be read.'],
  ['a call that failed', [['error', 'HTTP 529'], ['error', 'HTTP 529']], 'The AI gave no answer.'],
  ['not reached', [], 'The last run did not reach it.'],
])('ENG-035: no verdict after %s says so in words, and yesterday\'s is not shown in its place', async (_, calls, text) => {
  await account(); await member('NOVA'); await member('NOVA2');
  const old = await run(day(3)), id = await run(day(2), 'degraded');
  await verdict(old, 'NOVA', 'fundamentals', '+'); await verdict(id, 'NOVA', 'technicals', '+'); await call(id, 'NOVA', 'hold');
  for (const [k, [outcome, reason]] of calls.entries()) await asked(id, 'NOVA', 'fundamentals', outcome, reason, String(k));
  await asked(id, 'NOVA2', 'fundamentals', 'error', 'of another name');
  const got = await asset('NOVA');
  expect(got.research.fundamentals).toEqual({ state: 'none', label: 'No verdict', text, bullish_bps: null, unchanged_since: null });
  expect(got.agree).toEqual({ count: 0, of: 1 }); // the other check says "+", and the call is to hold
  expect(JSON.stringify(got)).not.toMatch(/HTTP|figure not|another name/); // the log's words stay in the log
});

test('a verdict from an earlier day: unchanged is one thing, carried over is another, and no data is no opinion', async () => {
  await account(); await member('NOVA');
  const old = await run('2026-12-27'), id = await run('2026-12-28');
  for (const c of ['fundamentals', 'sentiment']) { await verdict(old, 'NOVA', c, '+'); await verdict(id, 'NOVA', c, '+', { reused_from: `${old}:NOVA:${c}`, agent_call_id: `${id}:NOVA:${c}:again` }); }
  await asked(id, 'NOVA', 'fundamentals', 'reused', null, 'again'); await asked(id, 'NOVA', 'sentiment', 'reused', 'carried forward: AI budget', 'again');
  await verdict(id, 'NOVA', 'technicals', '=', { label: 'No data', text: null });
  await call(old, 'NOVA', 'buy');
  const { research, agree, call: last } = await asset('NOVA');
  expect(research.fundamentals).toMatchObject({ text: 'Reason.', unchanged_since: '2026-12-27T21:30:00Z' });
  expect(research.sentiment).toMatchObject({ text: "Reason. From 27 Dec: the day's AI budget was used up.", unchanged_since: null });
  expect(research.technicals).toMatchObject({ state: 'none', label: 'No data', text: 'There was nothing to judge it on.' });
  expect([last, agree]).toEqual(['buy', { count: 0, of: 0 }]); // the call is of an earlier evening than these checks
});

test('a proposal stands until the next evening run is due, and no longer', async () => {
  await account(); await member('NOVA'); await proposal(await run(day(1)), 'NOVA');
  expect((await asset('NOVA')).proposal).toEqual({ side: 'buy', weight_bps: 400 });
  vi.setSystemTime(new Date('2026-12-30T21:16:00Z'));
  expect((await asset('NOVA')).proposal).toBeNull();
});

test('another account, the other mode and an ended proposal count for nothing', async () => {
  await account(); await member('NOVA');
  const theirs = await run(day(1), 'complete', `other${me}`), id = await run(day(2));
  await verdict(theirs, 'NOVA', 'technicals', '+'); await call(theirs, 'NOVA', 'buy', `other${me}`); await add('watchlist_items', { account_id: `other${me}`, slot: 1, symbol: 'NOVA', updated_at: 'x' });
  await proposal(id, 'NOVA', { mode: 'live' }); await proposal(await run(day(3)), 'NOVA', { initial_status: 'blocked' });
  expect(await asset('NOVA')).toMatchObject({ pinned: false, call: null, proposal: null, research: { technicals: { text: 'No run has looked at it yet.' } } });
  expect((await watchlist()).items).toEqual([]);
});

test('ENG-011: a swap or a new order counts from the next run; the one that has begun keeps its list, and no position or order is touched', async () => {
  for (const s of ['A', 'B', 'C']) await member(s);
  await account(); await add('equity_snapshots', { id: me, account_id: me, taken_at: 'x', reason: 'close', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: '[{"symbol":"A"}]', created_at: 'x' });
  const at = (time: string): void => { vi.setSystemTime(Date.parse(time)); }, of = (id: string): Promise<string[]> => pinsOfRun(DB, { runId: id, accountId: me });
  const kept = async (): Promise<unknown[]> => Promise.all(['proposals', 'proposal_events', 'orders', 'order_events', 'external_events', 'equity_snapshots'].map(t => DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first('n')));
  await save(['A', 'B']);
  at('2026-12-30T21:16:30Z'); const first = await run('2026-12-30', null), before = await kept();
  expect(await of(first)).toEqual(['A', 'B']);
  at('2026-12-30T21:20:00Z'); await save(['C', 'B']);
  at('2026-12-30T21:21:00Z'); await save(['B', 'C']);
  expect([(await watchlist()).items.map(i => i.symbol), await of(first), await kept()]).toEqual([['B', 'C'], ['A', 'B'], before]); // saved at once, and A is held as before
  expect(await of(await run('2026-12-31', null))).toEqual(['B', 'C']);
  // The candidates of the run that has begun are chosen with its own list.
  const step = { runId: first, accountId: me, londonDate: '2026-12-30', asOf: '2026-12-30T21:20:00.000Z', usSession: '2026-12-30', coinSession: '2026-12-29', universeVersion: 'v' };
  for (const s of ['A', 'B', 'C']) await verdict(first, s, 'technicals', '=');
  await candidatesStep({ DB }, step, { positions: () => Promise.resolve([]), openOrders: () => Promise.resolve([]), asset: () => Promise.resolve(null) });
  expect((await DB.prepare('SELECT symbol FROM candidates WHERE run_id = ? AND shortlisted = 1 ORDER BY symbol').bind(first).all()).results).toEqual([{ symbol: 'A' }, { symbol: 'B' }]);
});

test('the watchlist: saved whole and in order, read back, and a name about to take a slot', async () => {
  for (const s of ['A', 'B', 'C', 'BTC/USD', 'E', 'F']) await member(s);
  const first = Watchlist.parse(await (await save(['C', 'A', 'BTC/USD'])).json()); // before there was an account
  expect(first.items).toEqual([{ symbol: 'C', sub: 'C Inc.', logo: null, held: false }, { symbol: 'A', sub: 'A Inc.', logo: null, held: false }, { symbol: 'BTC/USD', sub: 'BTC/USD Inc. \u00b7 Crypto', logo: null, held: false }]);
  const id = await DB.prepare('SELECT id FROM accounts').first<string>('id');
  await add('equity_snapshots', { id: me, account_id: id, taken_at: 'x', reason: 'close', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: '[{"symbol":"A"},{"symbol":"E"}]', created_at: 'x' });
  expect(await watchlist('?add=E')).toMatchObject({ items: [{ symbol: 'C' }, { symbol: 'A', held: true }, { symbol: 'BTC/USD' }], adding: { symbol: 'E', held: true } });
  for (const q of ['?add=A', '?add=ZZZ', '']) expect((await watchlist(q)).adding, q).toBeNull();
  await save(['A', 'C']);
  expect((await watchlist()).items.map(i => i.symbol)).toEqual(['A', 'C']);
  expect(await DB.prepare('SELECT group_concat(slot || symbol) AS s FROM watchlist_items').first('s')).toBe('1A,2C');
  expect((await save([])).status).toBe(200);
  expect((await watchlist()).items).toEqual([]);
});

test('ENG-011: unpinning a name that is held sells nothing: no proposal, order or switch event comes of it, and it is still held', async () => {
  await member('A');
  await save(['A']);
  const id = (await DB.prepare('SELECT id FROM accounts').first<string>('id'))!, tables = ['proposals', 'proposal_events', 'orders', 'order_events', 'switch_events', 'equity_snapshots'];
  await add('equity_snapshots', { id: `${me}-held`, account_id: id, taken_at: 'x', reason: 'close', value_cents: 1, cash_cents: 1, invested_cents: 0, positions_json: '[{"symbol":"A"}]', created_at: 'x' });
  const counts = async (): Promise<unknown> => DB.prepare(`SELECT ${tables.map(t => `(SELECT COUNT(*) FROM ${t}) AS ${t}`).join(', ')}`).first();
  const before = await counts();
  expect((await save([])).status).toBe(200);
  expect(await counts()).toEqual(before);
  expect((await watchlist('?add=A')).adding).toMatchObject({ symbol: 'A', held: true });
});

test('what the watchlist refuses changes nothing; a name that left the list may stay and not come back', async () => {
  for (const s of ['A', 'B', 'C', 'D', 'E', 'F']) await member(s);
  await member('GONE', '2026-12-20');
  await save(['A']);
  await add('watchlist_items', { account_id: (await DB.prepare('SELECT id FROM accounts').first<string>('id'))!, slot: 2, symbol: 'GONE', updated_at: 'x' });
  for (const [symbols, status] of [[['A', 'A'], 400], ['A', 400], [['a'], 400], [['ZZZ'], 422], [['A', 'B', 'C', 'D', 'E', 'F'], 422]] as const) expect((await save(symbols)).status, JSON.stringify(symbols)).toBe(status);
  expect((await watchlist()).items.map(i => i.symbol)).toEqual(['A', 'GONE']);
  expect((await save(['GONE', 'B'])).status).toBe(200);
  expect((await save(['B'], [])).status).toBe(200);
  expect((await save(['B', 'GONE'])).status).toBe(422);
});

test('a name that only the chase guard held back says so, for the newest finished run and for no other reason (ENG-042)', async () => {
  await account(); await member('NOVA'); await member('OTHER');
  const picked = (id: string, symbol: string, reason: string | null): Promise<unknown> => add('candidates', { id: `${id}:${symbol}`, run_id: id, symbol, agree: 2, eligible: reason ? 0 : 1, ineligible_reason: reason, score: 1, shortlisted: 0, created_at: 'x' });
  const first = await run(day(3)); await picked(first, 'NOVA', 'Rose too fast: waiting'); await picked(first, 'OTHER', 'Already held');
  expect([(await asset('NOVA')).waiting, (await asset('OTHER')).waiting]).toEqual(['Rose too fast: waiting', null]);
  await picked(await run(day(2), null), 'NOVA', null); // not finished yet: the one before still counts
  expect((await asset('NOVA')).waiting).toBe('Rose too fast: waiting');
  await picked(await run(day(1)), 'NOVA', null);
  expect((await asset('NOVA')).waiting).toBeNull();
});

test('no sentence a model wrote before version 3 is on a screen (ADR-021)', async () => {
  await account(); await member('NOVA');
  const id = await run(day(1)); // its prompt is 'p'
  await rewrite(DB, 'runs', `UPDATE runs SET prompt_version = 'v2' WHERE id = '${id}'`);
  await verdict(id, 'NOVA', 'sentiment', '+', { text: 'CANARYTEXT', short_reason: 'CANARYSHORT' }); await call(id, 'NOVA', 'hold');
  expect(JSON.stringify(await asset('NOVA'))).not.toContain('CANARY');
  expect((await asset('NOVA')).research.sentiment).toMatchObject({ state: 'none' });
  // Nor on the proposal's screens, which name the short reasons, or beside a holding, which shows the manager's.
  await proposal(id, 'NOVA');
  await add('risk_reviews', { id: `${id}:r`, proposal_id: `${id}:NOVA:p`, stage: 'proposed', passed: 5, checks_json: '[]', limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: '{}', created_at: 'x' });
  await add('equity_snapshots', { id: `${me}s`, account_id: me, taken_at: '2026-12-28T12:00:00Z', session_date: null, reason: 'start', value_cents: 200, cash_cents: 100, invested_cents: 100, positions_json: '[{"symbol":"NOVA","qty":"1","price":"1","value_cents":100}]', created_at: '2026-12-28T12:00:00Z' });
  await rewrite(DB, 'calls', `UPDATE calls SET reason = 'CANARYREASON' WHERE run_id = '${id}'`);
  for (const path of ['/api/proposals', `/api/proposals/${encodeURIComponent(`${id}:NOVA:p`)}`, '/api/positions/NOVA', '/api/today']) { const res = await get(path); expect([path, res.status, (await res.text()).includes('CANARY')]).toEqual([path, 200, false]); }
});

test('a share without figures still says what is known of its filings with the SEC (ADR-024)', async () => {
  await account(); await member('NOVA');
  const id = await run(day(2)), text = 'On 3 December 2026 the company told the SEC of its bankruptcy or receivership.';
  await verdict(id, 'NOVA', 'fundamentals', '=', { label: 'No data', text });
  expect((await asset('NOVA')).research.fundamentals).toMatchObject({ state: 'none', label: 'No data', text: `There was nothing to judge it on. ${text}` });
});

test('without news Sentiment says that it is not used, and counts as no opinion (ADR-023)', async () => {
  await account(); await member('NOVA');
  const id = await run(day(2));
  await verdict(id, 'NOVA', 'fundamentals', '+'); await verdict(id, 'NOVA', 'technicals', '+'); await verdict(id, 'NOVA', 'sentiment', '=', { label: 'No data', text: NEWS_NOT_USED }); await call(id, 'NOVA', 'buy');
  const got = await asset('NOVA');
  expect(got.research.sentiment).toEqual({ state: 'none', label: 'Not used', text: "News isn't used: no source on your list.", bullish_bps: null, unchanged_since: null });
  expect(got.agree).toEqual({ count: 2, of: 2 });
});

const SEVEN = ['A', 'B', 'C', 'D', 'E', 'BTC/USD', 'G'];
test('APP-107: a star fills the five first and goes behind them after that; the five of the evening change only when one of them does', async () => {
  for (const s of SEVEN) await member(s);
  const from = (await DB.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM owner_actions').first<number>('n'))!;
  for (const s of SEVEN) expect((await star(s)).status, s).toBe(200);
  expect(await lists()).toEqual([['A', 'B', 'C', 'D', 'E'], ['BTC/USD', 'G']]);
  expect((await star('G')).status).toBe(200); // a second time does no harm
  expect([(await asset('G')).pinned, (await asset('A')).pinned]).toEqual([true, true]);
  // Off among the five: its place stays free, and nothing of what is only followed moves into the evening by itself.
  await star('B', false);
  expect(await lists()).toEqual([['A', 'C', 'D', 'E'], ['BTC/USD', 'G']]);
  await star('BTC/USD', false); await star('B');
  expect(await lists()).toEqual([['A', 'B', 'C', 'D', 'E'], ['G']]);
  const rows = (await DB.prepare('SELECT action, subject_id, shown_json FROM owner_actions WHERE rowid > ? ORDER BY rowid').bind(from).all<{ action: string; subject_id: string | null; shown_json: string }>()).results.map(r => [r.action, r.subject_id, JSON.parse(r.shown_json)]);
  expect(rows.slice(0, 2)).toEqual([['pin', null, { before: [], after: ['A'] }], ['pin', null, { before: ['A'], after: ['A', 'B'] }]]);
  expect(rows.slice(5)).toEqual([
    ['follow', 'BTC/USD', { on: true }], ['follow', 'G', { on: true }], ['pin', null, { before: ['A', 'B', 'C', 'D', 'E'], after: ['A', 'C', 'D', 'E'] }],
    ['follow', 'BTC/USD', { on: false }], ['pin', null, { before: ['A', 'C', 'D', 'E'], after: ['A', 'B', 'C', 'D', 'E'] }],
  ]);
});

test('API-002, APP-107: a star sent again with its key is answered as the first time and not done again; its answer is short', async () => {
  for (const s of SEVEN) await member(s);
  await account(); await save(['A', 'B', 'C', 'D', 'E']);
  const again = (key: string, method: string): Promise<Response> => ask('/api/watchlist/G', { method, env: live(), body: '{}', headers: { origin: 'https://pentad-preview.example.workers.dev', 'Idempotency-Key': key } });
  const on = await again('first-star-of-this-name', 'PUT'); expect([on.status, await on.json()]).toEqual([200, { symbol: 'G', on: true }]);
  expect(await (await again('second-star-of-this-name', 'DELETE')).json()).toEqual({ symbol: 'G', on: false });
  const late = await again('first-star-of-this-name', 'PUT'); expect([late.status, await late.json(), await lists()]).toEqual([200, { symbol: 'G', on: true }, [['A', 'B', 'C', 'D', 'E'], []]]);
});

test('ENG-010, ENG-011: what is followed beyond the five never reaches the evening, and a star set while it runs changes nothing of it', async () => {
  for (const s of SEVEN) await member(s);
  await account(); await save(['A', 'B', 'C', 'D', 'E']);
  vi.setSystemTime(Date.parse('2026-12-30T21:16:30Z')); const id = await run('2026-12-30', null), of = (): Promise<string[]> => pinsOfRun(DB, { runId: id, accountId: me });
  const five = ['A', 'B', 'C', 'D', 'E'];
  vi.setSystemTime(Date.parse('2026-12-30T21:20:00Z')); await star('G'); expect(await of()).toEqual(five);
  await star('C', false); await star('BTC/USD');
  expect([await of(), await pinnedNames(DB, me), await lists()]).toEqual([five, ['A', 'B', 'BTC/USD', 'D', 'E'], [['A', 'B', 'BTC/USD', 'D', 'E'], ['G']]]);
});

test('APP-107: fifty at most, only what Pentad covers, and saving the five keeps the rest; one that moves up is not there twice', async () => {
  const all = Array.from({ length: 52 }, (_, k) => `S${k}`);
  for (const s of all) await member(s);
  await member('GONE', '2026-12-20');
  expect((await save(all.slice(0, 5), all.slice(5, 50))).status).toBe(200);
  const full = await star('S50'); expect([full.status, await full.json()]).toMatchObject([422, { error: { code: 'watchlist_full' } }]);
  for (const [five, more] of [[all.slice(0, 5), all.slice(5, 51)], [all.slice(0, 6), []], [['S0'], ['S0']], [['S0'], ['ZZZ']]] as const) expect((await save(five, more)).status).toBeGreaterThanOrEqual(400);
  for (const s of ['ZZZ', 'GONE']) expect((await star(s)).status).toBe(422);
  expect((await lists())[1]).toHaveLength(45);
  expect((await save(['S7', 'S1', 'S2', 'S3', 'S4'])).status).toBe(200);
  const [five, more] = await lists(); expect([five, more.length, more.slice(0, 4)]).toEqual([['S7', 'S1', 'S2', 'S3', 'S4'], 45, ['S5', 'S6', 'S0', 'S8']]); // who leaves the five takes the other's place
  expect((await save(['S51', 'S1', 'S2', 'S3', 'S4'])).status).toBe(200); // a new one while the list is full: S7 goes off it
  expect([await lists(), (await save(['S1', 'S2', 'S3', 'S4'], [])).status, (await save(['S8', 'S2', 'S3', 'S4', 'S9'])).status, await lists()]).toEqual([[['S51', 'S1', 'S2', 'S3', 'S4'], more], 200, 200, [['S8', 'S2', 'S3', 'S4', 'S9'], ['S1']]]);
  expect((await watchlist('?add=S5')).adding).toMatchObject({ symbol: 'S5' }); // from behind the five into one of their places
});

test('APP-107: a list with fifty behind the five takes no new name among them, and says so; one that is on it already may go there', async () => {
  const all = Array.from({ length: 52 }, (_, k) => `S${k}`);
  for (const s of all) await member(s);
  expect((await save([], all.slice(0, 50))).status).toBe(200);
  const no = await save(['S50', 'S51']); expect([no.status, await no.json(), (await lists()).map(l => l.length)]).toMatchObject([422, { error: { code: 'bad_watchlist' } }, [0, 50]]);
  expect([(await save(['S3', 'S4'])).status, (await lists()).map(l => l.length)]).toEqual([200, [2, 48]]);
});
