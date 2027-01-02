// Today, Menu, Agents and Daily run from the database: first with nothing in it, then with a day's rows. Names are invented.
import { NEWS_NOT_USED } from '../src/agents/outlets.ts';
import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { afterAll, beforeEach, expect, test, vi } from 'vitest';
import { Agents, Menu, Run, Today } from '@pentad/shared/schemas';
import trading from '../../../config/trading.json';
import type { App, Env } from '../src/env.ts';
import { agentsWith } from '../src/routes/agents.ts';
import { nextRunAt } from '../src/routes/rows.ts';
import { addBars } from '../src/storage/bars.ts';
import { ask, cameFrom, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB;
let n = 0, me = '';
/** The journal cannot be emptied, so each test has an account of its own, and only that one is there. */
beforeEach(async () => {
  vi.useFakeTimers({ now: new Date('2026-12-29T09:00:00Z'), toFake: ['Date'] }); // the morning after: a proposal of the evening before still stands
  vi.restoreAllMocks(); serveKeys(); me = `s${++n}`;
  await DB.batch(['accounts', 'bars_daily', 'universe_members', 'watchlist_items', 'notifications', 'push_subscriptions', 'broker_rounds'].map(t => DB.prepare(`DELETE FROM ${t}`)));
});
afterAll(() => { vi.useRealTimers(); });
const account = (id = me): Promise<unknown> => add('accounts', { id, owner_email: `${id}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
const add = (table: string, row: Record<string, string | number | null>): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const get = async (path: string, over: Partial<Env> = {}): Promise<Response> => ask(path, { env: makeEnv({ ALPACA_KEY_ID: '', DATA_SOURCE: 'live', ...over }) });
const today = async (): Promise<Today> => Today.parse(await (await get('/api/today')).json());
const menu = async (): Promise<Menu> => Menu.parse(await (await get('/api/menu')).json());
const agents = async (over: Partial<Env> = {}): Promise<Agents> => Agents.parse(await (await get('/api/agents', over)).json());
const run = async (id = 'latest'): Promise<Run> => Run.parse(await (await get(`/api/runs/${id}`)).json());

const day = (back: number): string => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
const runId = (date = day(1), who = me): string => `daily-${who}-${date}`;
const began = (id: string, status: string, at: string, note: string | null = null): Promise<unknown> => add('run_events', { id: `${id}:${status}`, run_id: id, status, note, created_at: at });
const opened = (id: string, session: string | null = '2026-12-28', who = me): Promise<unknown> => add('runs', { id, account_id: who, london_date: id.slice(-10), us_session_date: session, universe_version: 'v', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-28T21:16:00Z' });
const job = (id: string, step: string, ok = 1, note: string | null = null, at = '2026-12-28T21:30:00Z'): Promise<unknown> => add('job_runs', { id: `${id}:${step}`, run_id: id, step, started_at: at, finished_at: at, ok, items: 1, dropped: 0, cost_micro_usd: 0, note, created_at: at });
const member = (symbol: string, name = `${symbol} Inc.`): Promise<unknown> => add('universe_members', { id: `${me}${symbol}`, universe_version: 'v', symbol, name, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', rank: 1, qty_step: '1', valid_from: '2026-01-01' });
const verdict = (id: string, symbol: string, check: string, signal: string, over: Record<string, string> = {}): Promise<unknown> => add('verdicts', { id: `${id}:${symbol}:${check}`, run_id: id, symbol, check_name: check, signal, label: 'x', created_at: '2026-12-28T21:30:00Z', ...over });
const proposal = (id: string, symbol: string, over: Record<string, string | number | null> = {}, who = me): Promise<unknown> => cameFrom(DB, id, who).then(() => add('proposals', { id: `${id}:${symbol}:p`, run_id: id, account_id: who, call_id: 'c', symbol, side: 'buy', weight_bps: 400, qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: '2026-12-28T21:40:00Z', ...over }));
const event = (id: string, status: string, note: string | null = null): Promise<unknown> => add('proposal_events', { id: `${id}:${status}`, proposal_id: id, status, note, created_at: '2026-12-28T21:50:00Z' });
const pin = (symbol: string, slot: number, who = me): Promise<unknown> => add('watchlist_items', { account_id: who, slot, symbol, updated_at: 'x' });
const snapshot = (id: string, value: number, at: string, held: string[] = [], who = me): Promise<unknown> => add('equity_snapshots', { id: `${who}${id}`, account_id: who, taken_at: at, reason: 'close', value_cents: value, cash_cents: value, invested_cents: 0, positions_json: JSON.stringify(held.map(symbol => ({ symbol, qty: '1', price: '11', value_cents: 1_100 }))), created_at: at });
const closes = (symbol: string, prices: string[]): Promise<unknown> => addBars(DB, prices.map((close, k) => {
  const sessionDate = day(prices.length + 1 - k);
  return { symbol, sessionDate, open: close, high: close, low: close, close, volume: '1', source: symbol.includes('/') ? 'alpaca_us' as const : 'sip' as const, rawId: 'r', fetchedAt: new Date(Date.parse(sessionDate) + 86_400_000 + 1000).toISOString() };
}));

test.each([['no account yet', false], ['an account and nothing else', true]])('the first day, %s: every screen answers, and what is not known is null and not zero', async (_, made) => {
  if (made) await account();
  const before = await DB.prepare('SELECT COUNT(*) AS n FROM accounts').first('n');
  expect(await today()).toMatchObject({ sample: false, mode: 'paper', portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] }, run: null, proposals: { waiting: 0, first: null }, watchlist: [] });
  expect(await menu()).toMatchObject({ sample: false, value_cents: null, unread: 0, run_status: null, live_locked: true });
  expect(await agents()).toMatchObject({
    sample: false, run_time: '21:15', x_on: false, filings_only: true, broker: { state: 'not_set_up', set_up: false, connected: false, reason: 'Not set up yet', answered_at: null }, live_locked: true, limits: { max_position_bps: 1000, daily_loss_bps: 200, daily_budget_cents: 600 },
    device: { installed: null, proposal_alerts: false }, switch: { on: false, event: null }, buys_stopped: null, chart_symbol: null, blocked_id: null,
  });
  expect(await run()).toMatchObject({ sample: false, run: null });
  expect((await get('/api/runs/anything')).status).toBe(404);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM accounts').first('n')).toBe(before); // a read makes nothing
});

test('an evening with everything: Today, Menu and Daily run say the same', async () => {
  await account();
  const id = runId();
  for (const s of ['NOVA', 'MERI', 'BTC/USD']) await member(s);
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id); await began(id, 'complete', '2026-12-28T21:42:00Z');
  for (const s of ['price check', 'technicals', 'research 1', 'research result', 'manager', 'publish']) await job(id, s);
  for (const c of ['fundamentals', 'sentiment', 'technicals']) { await verdict(id, 'NOVA', c, '+'); await verdict(id, 'MERI', c, c === 'technicals' ? '=' : '-'); }
  await verdict(id, 'BTC/USD', 'technicals', 'none'); // one check only: not researched
  await verdict(id, 'BTC/USD', 'sentiment', '=', { label: 'No data' }); // nothing to judge: no "=", which would say that it came out even
  await add('calls', { id: `${id}:NOVA`, run_id: id, account_id: me, symbol: 'NOVA', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: '2026-12-28T21:39:00Z' });
  await proposal(id, 'NOVA'); await proposal(id, 'BTC/USD', { weight_bps: 200 });
  await snapshot('1', 10_000_000, '2026-12-28T20:00:00Z', ['NOVA']); await snapshot('2', 10_242_000, '2026-12-28T21:00:00Z', ['MERI']);
  await pin('BTC/USD', 3); await pin('NOVA', 1); await pin('MERI', 2);
  await closes('NOVA', ['100', '102']); await closes('MERI', ['50']);
  await add('notifications', { id: `${me}n`, account_id: me, kind: 'k', category: 'trades', title: 't', body: 'b', link: '/', dedupe_key: `${me}n`, created_at: 'x' });

  expect(await today()).toMatchObject({
    portfolio: { value_cents: 10_242_000, since_start_bps: null }, run: { status: 'complete', done: 2, total: 3, finished_at: '2026-12-28T21:42:00Z' }, proposals: { waiting: 2, first: { side: 'buy', symbol: 'NOVA', weight_bps: 400 } },
    watchlist: [
      { symbol: 'NOVA', sub: 'NOVA Inc.', logo: null, held: false, signals: { F: '+', S: '+', T: '+' }, price: '102', change_bps: 200, call: 'buy' },
      { symbol: 'MERI', held: true, signals: { F: '-', S: '-', T: '=' }, price: '50', change_bps: null, call: null }, // one close says nothing about a change
      { symbol: 'BTC/USD', sub: 'BTC/USD Inc. · Crypto', held: false, signals: { F: 'none', S: 'none', T: 'none' }, price: null, change_bps: null, call: null },
    ],
  });
  expect(await menu()).toMatchObject({ value_cents: 10_242_000, unread: 1, run_status: 'complete' });
  const got = await run();
  expect(got.run).toMatchObject({
    id, status: 'complete', started_at: '2026-12-28T21:15:00Z', finished_at: '2026-12-28T21:42:00Z', done: 2, total: 3, coins_only: false, missing: [], last_good_id: null, no_trade: null,
    proposals: [{ symbol: 'NOVA', sub: 'NOVA Inc.', side: 'buy', weight_bps: 400, status: 'awaiting_approval' }, { symbol: 'BTC/USD', weight_bps: 200 }],
  });
  expect(got.run!.timeline.map(t => [t.agent, t.note])).toEqual([['fundamentals', 'Earnings and news reviewed'], ['sentiment', 'Bull and bear cases compared'], ['technicals', 'Price trends checked'], ['manager', 'Selected NOVA, BTC/USD for review'], ['risk', 'All five checks passed']]);
  expect(got.run!.timeline.map(t => t.well)).toEqual([true, true, true, true, true]);
  expect((await run(id)).run!.id).toBe(id);
});

test('another account, another mode and an ended proposal count for nothing', async () => {
  await account();
  const id = runId();
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id);
  await proposal(id, 'LIVE', { mode: 'live' }); await proposal(id, 'DONE'); await event(`${id}:DONE:p`, 'skipped');
  const theirs = runId(day(0), 'other');
  await began(theirs, 'failed', '2026-12-29T21:15:00Z'); await proposal(theirs, 'THEIRS', {}, 'other'); await pin('THEIRS', 1, 'other'); await snapshot('1', 5, '2027-01-01T00:00:00Z', [], 'other');
  expect(await today()).toMatchObject({ portfolio: { value_cents: null }, run: { status: 'running', finished_at: null }, proposals: { waiting: 0, first: null }, watchlist: [] });
  expect((await run()).run!.proposals.map(p => [p.symbol, p.status])).toEqual([['DONE', 'skipped']]);
  expect((await get(`/api/runs/${theirs}`)).status).toBe(404);
});

test('a name carried over from an earlier day was not researched tonight', async () => {
  await account();
  const id = runId();
  await member('NOVA'); await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id);
  await add('agent_calls', { id: `${id}c`, run_id: id, symbol: 'NOVA', agent: 'sentiment', model: 'm', prompt_version: 'p', sheet_hash: 'h', outcome: 'reused', reject_reason: 'carried: AI budget', created_at: 'x' });
  await verdict(id, 'NOVA', 'technicals', '+'); await verdict(id, 'NOVA', 'fundamentals', '+'); await verdict(id, 'NOVA', 'sentiment', '+', { reused_from: 'old', agent_call_id: `${id}c` });
  expect((await today()).run).toMatchObject({ done: 0, total: 1 });
});

test('Daily run in progress, and one that was not whole: in words for the Owner, not the log\'s', async () => {
  await account();
  const id = runId();
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id, null);
  expect((await run()).run!.timeline.map(t => t.note)).toEqual(['Waiting', 'Waiting', 'Waiting', 'Waiting', 'Waiting']);
  for (const [step, note] of [['positions', 'not known'], ['prices 5', 'x'], ['prices 5: dropped', 'alpaca.bars http (500)'], ['news', null], ['sheets', 'no data: x; ALMOST ALL NEWS IS LEFT OUT: 9 of 9 stories are from a source that is not on the list (feed.example 9)'], ['research', 'nobody was asked: there is no key for the model'], ['made up', null]] as const) await job(id, step, 0, note);
  await job(id, 'technicals');
  await began(id, 'degraded', '2026-12-28T21:42:00Z', 'not whole: positions');
  const got = (await run()).run!;
  expect(got).toMatchObject({ status: 'degraded', coins_only: true, no_trade: null, missing: ['What you hold at Alpaca could not be read.', 'Some prices could not be collected.', 'News could not be collected for some names.', 'Almost no news counted this evening: the stories came from sources that are not on your list.', 'No name was researched: the AI has no key yet.', 'A step of the run did not finish.'] });
  expect(got.timeline.map(t => t.note)).toEqual(['Not finished', 'Not finished', 'Price trends checked, not all on new prices', 'Not done', 'Not done']);
  expect(got.timeline.map(t => t.well)).toEqual([false, false, false, false, false]);
  expect(JSON.stringify(got)).not.toMatch(/alpaca\.|http|500|feed\.example/);
});

test('Today gives no sign for a check that had nothing to judge or is not used, as Asset detail does (ADR-023)', async () => {
  await account(); await member('NOVA'); await pin('NOVA', 1);
  const id = runId();
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id); await began(id, 'complete', '2026-12-28T21:42:00Z');
  await verdict(id, 'NOVA', 'fundamentals', '='); await verdict(id, 'NOVA', 'technicals', '+');
  await add('verdicts', { id: `${id}:NOVA:s`, run_id: id, symbol: 'NOVA', check_name: 'sentiment', signal: '=', label: 'No data', text: NEWS_NOT_USED, created_at: '2026-12-28T21:30:00Z' });
  expect((await today()).watchlist).toMatchObject([{ signals: { F: '=', S: 'none', T: '+' } }]);
});

test('an evening that worked without news says so once, in Sentiment\'s row, and nowhere that news was read; a feed that could not be read is still told (ADR-023)', async () => {
  await account();
  const id = runId();
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id);
  await job(id, 'sheets', 1, `no data: x; ${NEWS_NOT_USED}; 9 of 9 stories are from a source that is not on the list (feed.example 9); 0 names have too few left because of it`);
  for (const s of ['price check', 'technicals', 'research result', 'manager', 'publish']) await job(id, s);
  await began(id, 'complete', '2026-12-28T21:42:00Z');
  const got = (await run()).run!;
  expect(got).toMatchObject({ status: 'complete', missing: [] });
  expect(got.timeline.slice(0, 3).map(t => t.note)).toEqual(['Company figures reviewed', "News isn't used: no source on your list", 'Price trends checked']);
  expect(got.timeline.map(t => t.well)).toEqual([false, false, true, true, true]);
  expect(JSON.stringify(got).match(/news/gi)).toHaveLength(1);
  await job(id, 'news', 0, 'x'); await began(id, 'degraded', '2026-12-28T21:43:00Z');
  expect((await run()).run!.missing).toEqual(['News could not be collected for some names.']);
});

test('Daily run on an evening that is not whole: a try that was made good is no part of it, and a missing price is told by name', async () => {
  await account();
  const missing = async (back: number, ...rows: readonly [step: string, ok: number, note?: string][]): Promise<string[]> => {
    const id = runId(day(back));
    await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id);
    for (const [step, ok, note] of rows) await job(id, step, ok, note);
    await began(id, 'degraded', '2026-12-28T21:42:00Z');
    return (await run(id)).run!.missing;
  };
  expect(await missing(1, ['prices 1: dropped', 0, 'x'], ['prices 1', 0], ['prices 2', 1], ['price check', 1], ['news', 0])).toEqual(['News could not be collected for some names.']);
  expect(await missing(2, ['prices 1', 0], ['prices 2', 1], ['price check', 0, 'no price of the day: BBB'])).toEqual(['Some prices could not be collected.', 'There is no price of the day: BBB.']);
  expect(await missing(4, ['price check', 0, 'a price from one exchange only: BBB'])).toEqual(['There is a price from one exchange only: BBB.']);
  expect(await missing(3, ['price check', 0, 'gave up after its retries (Error)'])).toEqual(['Some prices could not be collected.']);
});

test('Daily run claims no more than the evening did: a closed market, and prices that never came', async () => {
  await account();
  const lines = async (back: number, session: string | null, prices: readonly [step: string, ok: number][]): Promise<string[]> => {
    const id = runId(day(back)), date = id.slice(-10);
    await began(id, 'running', `${date}T21:15:00Z`); await opened(id, session);
    for (const [step, ok] of prices) await job(id, step, ok);
    for (const s of ['technicals', 'research result', 'manager', 'publish']) await job(id, s);
    await began(id, 'complete', `${date}T21:42:00Z`);
    return (await run(id)).run!.timeline.slice(0, 3).map(t => t.note);
  };
  expect(await lines(1, '2026-12-28', [['prices 1', 0], ['prices 2', 1], ['price check', 1]])).toEqual(['Earnings and news reviewed', 'Bull and bear cases compared', 'Price trends checked']);
  expect(await lines(2, null, [['price check', 1]])).toEqual(['No companies: the US market was closed', 'Bull and bear cases compared', 'Price trends checked']);
  // What the look by name at the end found, whatever failed on the way. A run from before there was one goes by its own price steps.
  expect((await lines(20, '2026-12-28', [['prices 1', 1], ['coin days', 1], ['coin prices', 1]]))[2]).toBe('Price trends checked');
  const CASES: [step: string, ok: number][][] = [[['prices 5', 0], ['price check', 0]], [['coin days', 0], ['price check', 0]], [['prices 1', 1], ['price check', 0]], [['calendar', 0]], [['prices 5: dropped', 0]], [['coin days', 0]], [['prices 1', 0]]];
  for (const [k, prices] of CASES.entries()) expect((await lines(3 + k, '2026-12-28', prices))[2], prices[0]![0]).toBe('Price trends checked, not all on new prices');
});

test('a row of the Daily run is well only when its step did all of its work: a blocked trade, and proposals that could not be made, are not (ADR-029)', async () => {
  await account();
  const well = async (back: number, published: number, blocked: boolean): Promise<(string | boolean)[][]> => {
    const id = runId(day(back));
    await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id);
    if (blocked) await proposal(id, 'NOVA', { initial_status: 'blocked' });
    await job(id, 'manager'); await job(id, 'publish', published);
    return (await run(id)).run!.timeline.slice(3).map(t => [t.note, t.well]);
  };
  expect(await well(1, 1, true)).toEqual([['Selected nothing', true], ['1 blocked', false]]);
  expect(await well(2, 0, false)).toEqual([['Nothing put forward', false], ['Not finished', false]]);
  expect(await well(3, 1, false)).toEqual([['Selected nothing', true], ['Nothing to check', true]]);
});

test('publish on the Daily run: a wait that worked is no fault, an account that stayed away is said, and so is a step that failed', async () => {
  await account();
  const shown = async (k: number, ok: number, note: string): Promise<unknown[]> => {
    const id = runId(day(k));
    await began(id, 'running', `${day(k)}T21:15:00Z`); await opened(id);
    await job(id, 'news', 0); await job(id, 'manager'); await job(id, 'publish_waits', 1, 'the account could not be read whole'); await job(id, 'publish', ok, note);
    await began(id, 'degraded', `${day(k)}T21:42:00Z`);
    const got = (await run(id)).run!;
    return [got.missing.slice(1), got.timeline[3]!.note];
  };
  expect(await shown(3, 1, '0 waiting for approval; 0 blocked')).toEqual([[], 'Selected nothing']);
  expect(await shown(2, 0, '0 waiting for approval; 0 blocked; the account could not be read whole')).toEqual([['Your account could not be read in full, so a trade may be missing.'], 'Nothing put forward']);
  expect(await shown(1, 0, 'gave up after its retries (Error)')).toEqual([['The calls could not be turned into proposals.'], 'Nothing put forward']);
});

test('a run that failed before it opened names the last good one; no trade says why', async () => {
  await account();
  const good = runId(day(2)), bad = runId(day(1));
  await began(good, 'running', '2026-12-27T21:15:00Z'); await opened(good); await began(good, 'complete', '2026-12-27T21:40:00Z'); await job(good, 'publish');
  await add('candidates', { id: `${good}:A`, run_id: good, symbol: 'A', agree: 1, eligible: 0, score: 1, shortlisted: 1, created_at: 'x' });
  await began(bad, 'running', '2026-12-28T21:15:00Z'); await began(bad, 'failed', '2026-12-28T21:16:00Z', 'there is no universe yet');
  expect((await run()).run).toMatchObject({ id: bad, status: 'failed', total: 0, coins_only: false, missing: ['There is no list of names yet.'], last_good_id: good });
  expect((await run(good)).run).toMatchObject({ no_trade: 'No name passed two checks.', timeline: [{}, {}, {}, { note: 'Not done' }, { note: 'Nothing to check' }] });
});

test('Agents: the switch, a loss day, the blocked proposal, alerts and the broker\'s last round', async () => {
  await account();
  const id = runId();
  await add('switch_events', { id: `${me}1`, account_id: me, state: 'on', cause: 'owner', created_at: '2026-12-28T21:50:00Z' });
  await add('loss_days', { id: `${me}l`, account_id: me, london_date: '2026-12-28', breached_at: 'x', baseline_cents: 1, net_flows_cents: 0, value_cents: 1 });
  await proposal(id, 'ORBT', { initial_status: 'blocked' }); await pin('NOVA', 1);
  await add('push_subscriptions', { id: me, account_id: me, endpoint: me, p256dh: 'x', auth: 'x', created_at: 'x' });
  const round = (started_at: string, ended_at: string | null, good_at: string | null): Promise<unknown> => DB.prepare('INSERT OR REPLACE INTO broker_rounds VALUES (?, ?, ?, ?)').bind(me, started_at, ended_at, good_at).run();
  let stands: 'ok' | 'no_answer' = 'ok';
  const at = (clock: string): string => `2026-12-29T${clock}:00.000Z`, app = new Hono<App>().get('/a', agentsWith(async () => ({ at: at('09:00'), stands }))); // now is 09:00
  const broker = async (): Promise<unknown> => Agents.parse(await (await app.request('/a', {}, makeEnv({ DATA_SOURCE: 'live', BROKER: 'alpaca' }))).json()).broker;
  expect(await agents()).toMatchObject({ switch: { on: true, event: `${me}1`, cause: 'owner', at: '2026-12-28T21:50:00Z' }, buys_stopped: '2026-12-28', blocked_id: `${id}:ORBT:p`, chart_symbol: 'NOVA', device: { proposal_alerts: true } });
  // The account has just answered. With nothing to watch, a round that is old, went wrong or never ran is no fault.
  const good = { state: 'ok', set_up: true, connected: true, reason: null, answered_at: at('09:00') };
  expect(await broker()).toEqual(good);
  await round(at('08:59'), at('08:59'), at('08:41')); expect(await broker()).toEqual(good);
  // With something held somebody has to be watching, whatever the account answers.
  await snapshot('held', 1, '2026-12-28T21:05:00Z', ['NOVA']);
  expect(await broker()).toEqual({ state: 'late', set_up: true, connected: false, reason: 'Pentad is not watching your orders', answered_at: at('08:41') });
  await round(at('08:59'), null, null); expect(await broker()).toEqual({ state: 'late', set_up: true, connected: false, reason: 'Pentad is not watching your orders', answered_at: null });
  await round(at('08:50'), at('08:50'), at('08:50')); expect(await broker()).toEqual(good);
  stands = 'no_answer'; expect(await broker()).toEqual({ state: 'no_answer', set_up: true, connected: false, reason: 'Alpaca did not answer', answered_at: at('08:50') });
  await add('switch_events', { id: `${me}2`, account_id: me, state: 'on', cause: 'something new', created_at: '2026-12-28T21:55:00Z' });
  expect((await agents()).switch).toEqual({ on: true, event: `${me}2`, cause: null, at: '2026-12-28T21:55:00Z' }); // the newest stop is the one that Resume ends
});

test('the next run is at 21:15 in London, in winter, in summer and when the clocks change', () => {
  const next = (at: string): string => nextRunAt(Date.parse(at));
  expect(next('2026-12-28T21:14:59Z')).toBe('2026-12-28T21:15:00.000Z');
  expect(next('2026-12-28T21:15:00Z')).toBe('2026-12-29T21:15:00.000Z');
  expect(next('2026-07-01T12:00:00Z')).toBe('2026-07-01T20:15:00.000Z');
  expect(next('2026-07-01T23:30:00Z')).toBe('2026-07-02T20:15:00.000Z'); // past midnight in London already
  expect(next('2027-03-27T22:00:00Z')).toBe('2027-03-28T20:15:00.000Z');
  expect(next('2026-10-24T21:00:00Z')).toBe('2026-10-25T21:15:00.000Z');
});

test('Discover on the first day says that there is no data, and makes no account by being read', async () => {
  const res = await get('/api/discover');
  expect([res.status, (await res.json<{ error: { code: string } }>()).error.code]).toEqual([503, 'no_data_yet']);
  expect(await DB.prepare('SELECT COUNT(*) AS n FROM accounts').first('n')).toBe(0);
});

test('Agents says which sources are in use from the settings, with the budget that goes with them', async () => {
  const { X_ENABLED: on, X_DAILY_BUDGET_USD: x, AI_DAILY_BUDGET_USD: ai } = trading.budgets;
  expect(await agents()).toMatchObject({ x_on: on, news_on: !trading.news.WITHOUT_NEWS, limits: { daily_budget_cents: (on ? x : ai) * 100 } });
});

test.each([
  ['The names that could be bought rose too fast: waiting.', 2, 'Rose too fast: waiting'], ['No name passed two checks.', 1, 'Too few checks agree'], ['No name could be bought.', 2, 'Already held'],
])('a run without a trade says why, and only what is true: %s', async (says, agree, reason) => {
  await account();
  const id = runId();
  await began(id, 'running', '2026-12-28T21:15:00Z'); await opened(id); await began(id, 'complete', '2026-12-28T21:40:00Z'); await job(id, 'publish');
  await add('candidates', { id: `${id}:A`, run_id: id, symbol: 'A', agree, eligible: 0, ineligible_reason: reason, score: 1, shortlisted: 1, created_at: 'x' });
  await add('candidates', { id: `${id}:B`, run_id: id, symbol: 'B', agree: 1, eligible: 0, ineligible_reason: 'Too few checks agree', score: 1, shortlisted: 1, created_at: 'x' });
  expect((await run(id)).run).toMatchObject({ no_trade: says });
});

test('Today says that the newest evening was a practice one, whether it proposed something or not, and stops when a real one comes', async () => {
  await account();
  const evening = async (back: number, after?: (id: string) => Promise<unknown>): Promise<boolean | undefined> => { const id = runId(day(back)); await opened(id); await began(id, 'complete', `${day(back)}T21:45:00Z`); await after?.(id); return (await today()).run?.practice; };
  expect(await evening(5, id => job(id, 'report', 1, 'report: reports/weekly/x.md'))).toBe(false); // another report
  expect(await evening(4, id => proposal(id, 'NOVA', { mode: 'dry' }))).toBe(true);
  expect((await today()).proposals).toEqual({ waiting: 0, first: null });
  expect(await evening(3, id => job(id, 'report', 1, 'report: reports/practice/2026-12-26.md'))).toBe(true); // it proposed nothing
  expect(await evening(2, id => proposal(id, 'KITE'))).toBe(false);
});

test('DAT-043: CoinGecko is credited where an agent may have had its figures of a coin, and nowhere else', async () => {
  await account(); await DB.prepare('DELETE FROM coin_stats').run();
  const id = runId();
  await opened(id); await began(id, 'complete', '2026-12-28T21:45:00Z');
  for (const symbol of ['BTC/USD', 'NOVA']) {
    await member(symbol); await closes(symbol, ['10', '11']);
    await proposal(id, symbol);
    await add('risk_reviews', { id: `${id}:${symbol}:r`, proposal_id: `${id}:${symbol}:p`, stage: 'proposed', passed: 5, checks_json: '[]', limits_json: '{"maxPositionBps":"1000","stopLossBps":"800"}', portfolio_json: '{}', created_at: '2026-12-28T21:44:00Z' });
  }
  await snapshot('a', 100_000, '2026-12-28T21:00:00Z', ['BTC/USD', 'NOVA']);
  const of = (symbol: string): string[] => { const s = encodeURIComponent(symbol); return [`/api/assets/${s}`, `/api/positions/${s}`, `/api/proposals/${encodeURIComponent(`${id}:${symbol}:p`)}`]; };
  const credits = async (paths: string[], over: Partial<Env> = {}): Promise<unknown[]> => Promise.all(paths.map(async p => { const res = await get(p, over); return [res.status, (await res.json<{ credit: { text: string } | null }>()).credit?.text ?? null]; }));
  const named = [...of('BTC/USD'), '/api/runs/latest', '/api/proposals'], building = { DATA_SOURCE: 'recorded' as const };
  const none = named.map(() => [200, null]);
  expect(await credits(named, building)).toEqual(none); // switched off: nothing of it is stored
  await add('coin_stats', { id: me, symbol: 'BTC/USD', market_cap_usd: 1, fetched_at: '2026-12-28T21:20:00Z' });
  expect(await credits(named, building)).toEqual(named.map(() => [200, 'Powered by CoinGecko API']));
  expect(await credits(of('NOVA'), building)).toEqual(of('NOVA').map(() => [200, null]));
  expect(await credits(named)).toEqual(none); // stored, and not cleared for the model: no agent has seen it
});
