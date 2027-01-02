// Research centre, Agent report and Decision journal from the journal (APP-232, APP-233, APP-234). Names are invented.
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AgentReport, DecisionJournal, ResearchCentre } from '@pentad/shared/schemas';
import { NEWS_NOT_USED } from '../src/agents/outlets.ts';
import { labelsKey } from '../src/agents/research.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import { sayYes } from './passkeys.ts';

const { DB, RAW } = bindings;
let n = 0, me = '';
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-30T10:00:00Z') });
  vi.restoreAllMocks(); serveKeys(); me = `rc${++n}`;
  await DB.batch(['accounts', 'universe_members', 'watchlist_items'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  await add('accounts', { id: me, owner_email: `${me}@example.invalid`, created_at: '2026-12-01T00:00:00Z' });
});
afterEach(() => { vi.useRealTimers(); });

type Row = Record<string, string | number | null>;
const add = (table: string, row: Row): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const member = (symbol: string): Promise<unknown> => add('universe_members', { id: `${me}${symbol}`, universe_version: 'v', symbol, name: `${symbol} Inc.`, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', grp: symbol.includes('/') ? 'crypto' : 'us', rank: 1, qty_step: '0.001', valid_from: '2026-12-01', valid_to: null });
const run = async (date: string, status: string | null = 'complete', over: Row = {}): Promise<string> => {
  const id = `daily-${me}-${date}`;
  await add('runs', { id, account_id: me, london_date: date, us_session_date: date, universe_version: 'v', rules_hash: 'h', prompt_version: 'v3', created_at: `${date}T21:16:00Z`, ...over });
  await add('run_events', { id: `${id}:running`, run_id: id, status: 'running', note: null, created_at: `${date}T21:15:00Z` });
  if (status) await add('run_events', { id: `${id}:${status}`, run_id: id, status, note: null, created_at: `${date}T21:42:00Z` });
  return id;
};
const verdict = (id: string, symbol: string, check: string, signal: string, over: Row = {}): Promise<unknown> => add('verdicts', { id: `${id}:${symbol}:${check}`, run_id: id, symbol, check_name: check, signal, label: `${check} ${signal}`, text: 'Reason.', created_at: `${id.slice(-10)}T21:30:00Z`, ...over });
const three = async (id: string, symbol: string, signs: string): Promise<void> => { for (const [k, c] of ['fundamentals', 'sentiment', 'technicals'].entries()) await verdict(id, symbol, c, signs[k]!); };
const asked = (id: string, symbol: string, check: string, outcome: string, reason: string | null, k = '1'): Promise<unknown> => add('agent_calls', { id: `${id}:${symbol}:${check}:${k}`, run_id: id, symbol, agent: check, model: 'm', prompt_version: 'v3', sheet_hash: 'h', outcome, reject_reason: reason, created_at: `${id.slice(-10)}T21:30:00Z` });
const call = (id: string, symbol: string, action: string, over: Row = {}): Promise<unknown> => add('calls', { id: `${id}:${symbol}`, run_id: id, account_id: me, symbol, action, reason: `Because of ${symbol}.`, held: 0, opened: 1, created_at: `${id.slice(-10)}T21:39:00Z`, ...over });
const proposal = (id: string, symbol: string, over: Row = {}): Promise<unknown> => add('proposals', { id: `${id}:${symbol}:p`, run_id: id, account_id: me, call_id: `${id}:${symbol}`, symbol, side: 'buy', weight_bps: 400, qty: '10', order_type: 'limit', reference_price: '100', initial_status: 'awaiting_approval', mode: 'paper', created_at: `${id.slice(-10)}T21:40:00Z`, ...over });
const CHECKS = ['position_limit', 'stop_loss', 'new_trades', 'daily_loss', 'kill_switch'].map(key => ({ key, label: key, ok: true, value: 'x' }));
const review = (id: string, symbol: string, broken = false): Promise<unknown> => add('risk_reviews', { id: `${id}:${symbol}:r`, proposal_id: `${id}:${symbol}:p`, stage: 'proposed', passed: broken ? 0 : 1, checks_json: JSON.stringify(CHECKS.map((c, k) => ({ ...c, ok: !(broken && k === 0) }))), limits_json: '{}', portfolio_json: '{}', created_at: `${id.slice(-10)}T21:40:00Z` });
const event = (id: string, symbol: string, status: string, at: string): Promise<unknown> => add('proposal_events', { id: `${id}:${symbol}:${status}`, proposal_id: `${id}:${symbol}:p`, status, note: null, created_at: at });
const grade = (id: string, symbol: string, over: Row = {}): Promise<unknown> => add('grades', { id: `call:${id}:${symbol}:5`, subject_kind: 'call', subject_id: `${id}:${symbol}`, symbol, action: 'buy', reference_price: '100', mark_price: '103', move_bps: 300, band_bps: 100, horizon_days: 5, days_elapsed: 5, grade: 'right', final: 1, created_at: '2026-12-29T22:00:00Z', ...over });
const sheet = async (id: string, symbol: string, agent: string, items: unknown[]): Promise<void> => {
  const key = `test/${id}/${symbol.replace('/', '-')}/${agent}.json`;
  await RAW.put(key, JSON.stringify({ symbol, name: symbol, asset_class: symbol.includes('/') ? 'crypto' : 'us_equity', as_of: `${id.slice(-10)}T21:20:00Z`, items }));
  await add('fact_sheets', { id: `${id}:${symbol}:${agent}`, run_id: id, symbol, agent, as_of: `${id.slice(-10)}T21:20:00Z`, sheet_hash: 'h', item_count: items.length, r2_key: key, created_at: `${id.slice(-10)}T21:20:00Z` });
};
const get = (path: string): Promise<Response> => ask(path, { env: makeEnv({ DATA_SOURCE: 'live', ALPACA_KEY_ID: '' }) });
const centre = async (query = ''): Promise<ResearchCentre> => ResearchCentre.parse(await (await get(`/api/research${query}`)).json());
const report = async (symbol: string, query = ''): Promise<AgentReport> => AgentReport.parse(await (await get(`/api/research/${encodeURIComponent(symbol)}${query}`)).json());
const journal = async (query = ''): Promise<DecisionJournal> => DecisionJournal.parse(await (await get(`/api/decisions${query}`)).json());

test('before the first evening all three say that there is nothing yet, and nothing is made', async () => {
  expect(await centre()).toMatchObject({ sample: false, run: null, due: 0, done: 0, pinned: 0, names: [] });
  expect(await journal()).toMatchObject({ items: [], next: null });
  expect((await get('/api/research/NOVA')).status).toBe(404);
  await member('NOVA'); await run('2026-12-29', null); // still going
  expect((await centre()).run).toBeNull();
  for (const path of ['/api/research?run=nope', '/api/research/NOVA?run=nope', '/api/decisions?before=nope']) expect((await get(path)).status, path).toBe(404);
});

test('APP-232: every name that was due, what changed, and why a check is missing; due, done and pinned are three figures', async () => {
  for (const s of ['NOVA', 'MERI', 'KITE', 'HELX', 'LUMA', 'ORBT/USD']) await member(s);
  await add('watchlist_items', { account_id: me, slot: 1, symbol: 'KITE', updated_at: 'x' }); await add('watchlist_items', { account_id: me, slot: 2, symbol: 'HELX', updated_at: 'x' });
  const old = await run('2026-12-28'), id = await run('2026-12-29', 'degraded'); await run('2026-12-30', null);
  await three(old, 'NOVA', '+=-'); await three(id, 'NOVA', '+-+');
  await three(old, 'MERI', '+++'); await three(id, 'MERI', '+++'); await call(id, 'MERI', 'hold', { held: 1 });
  await three(id, 'KITE', '==='); // new in the list
  await verdict(id, 'HELX', 'technicals', '-'); await asked(id, 'HELX', 'fundamentals', 'rejected', 'an id that is not on the sheet'); // sentiment was never reached
  await verdict(old, 'LUMA', 'fundamentals', '+');
  await verdict(id, 'LUMA', 'fundamentals', '+', { reused_from: `${old}:LUMA:fundamentals`, agent_call_id: `${id}:LUMA:fundamentals:again` }); await asked(id, 'LUMA', 'fundamentals', 'reused', 'carried forward: AI budget', 'again');
  await verdict(id, 'LUMA', 'sentiment', '=', { label: 'No data', text: null }); await verdict(id, 'LUMA', 'technicals', '=');
  const got = await centre(), of = (s: string) => got.names.find(x => x.symbol === s)!;
  expect(got).toMatchObject({ run: { id, date: '2026-12-29', status: 'degraded', practice: false }, due: 6, done: 3, pinned: 2, coins_only: false, compared_with: { date: '2026-12-28', whole: true } });
  expect(got.names.map(x => x.symbol)).toEqual(['KITE', 'HELX', 'MERI', 'LUMA', 'NOVA', 'ORBT/USD']);
  expect(of('NOVA')).toMatchObject({ pinned: false, held: false, call: null, missing: [], changed: [{ check: 'sentiment', from: '=', on: null }, { check: 'technicals', from: '-', on: null }] });
  expect(of('MERI')).toMatchObject({ held: true, call: 'hold', changed: [] });
  expect(of('KITE').changed).toBeNull();
  expect(of('HELX').checks).toMatchObject({ fundamentals: { sign: 'none', label: 'No verdict' }, technicals: { sign: '-' } });
  expect(of('HELX').missing).toEqual([{ check: 'fundamentals', why: "The AI's answer did not pass its checks, so it was dropped." }, { check: 'sentiment', why: 'That evening did not reach it.' }]);
  expect(of('LUMA').missing).toEqual([{ check: 'fundamentals', why: "From 28 Dec: the day's AI budget was used up." }, { check: 'sentiment', why: 'There was nothing to judge it on.' }]);
  expect(of('ORBT/USD').checks).toEqual(Object.fromEntries(['fundamentals', 'sentiment', 'technicals'].map(k => [k, { sign: 'none', label: 'No verdict' }])));
  expect(JSON.stringify(got)).not.toMatch(/not on the sheet/); // the log's words stay in the log
  expect(await centre(`?run=${old}`)).toMatchObject({ run: { id: old }, compared_with: null });
});

const FACT = { id: 'F1', kind: 'metric', fact: 'revenue_yoy', label: 'Revenue, latest quarter vs a year earlier', value: '+31%', period: 'quarter to 30 September 2026', source: 'SEC 10-Q', date: '2026-11-04' };
const STORY = { id: 'N1', kind: 'news', headline: '<b>NOVA</b> wins https://bad.example', summary: 'A stranger wrote this.', published: '2026-12-28T12:00:00.000Z', source: 'Benzinga via Alpaca' };
test('APP-233: what each agent had, the verdicts, the reason and who disagrees; an earlier day\'s verdict has that day and that day\'s facts', async () => {
  await member('NOVA');
  const old = await run('2026-12-28'), id = await run('2026-12-29');
  await sheet(old, 'NOVA', 'fundamentals', [FACT]); await sheet(id, 'NOVA', 'fundamentals', [{ ...FACT, value: '+99%' }]); await sheet(id, 'NOVA', 'sentiment', [STORY, { ...STORY, id: 'N2', headline: 'Another' }]);
  await verdict(old, 'NOVA', 'fundamentals', '+', { cited: '["F1"]' });
  await verdict(id, 'NOVA', 'fundamentals', '+', { cited: '["F1"]', reused_from: `${old}:NOVA:fundamentals`, agent_call_id: `${id}:NOVA:fundamentals:again` }); await asked(id, 'NOVA', 'fundamentals', 'reused', 'carried forward: AI budget', 'again');
  await asked(id, 'NOVA', 'sentiment', 'ok', null); await verdict(id, 'NOVA', 'sentiment', '-', { cited: '["N1"]', agent_call_id: `${id}:NOVA:sentiment:1`, bullish_pct: 0 });
  await RAW.put(labelsKey({ londonDate: '2026-12-29', runId: id }, 'NOVA', `${id}:NOVA:sentiment:1`), JSON.stringify({ sheet_hash: 'h', rules: {}, labels: [{ id: 'N1', label: 'bearish' }] }));
  await verdict(id, 'NOVA', 'technicals', '+', { above_200d_pct: '12.34', rising_weeks: 9, avg_200d: '368.39' });
  await call(id, 'NOVA', 'hold', { note: 'over the daily limit' });
  const got = await report('NOVA');
  expect(got).toMatchObject({ name: 'NOVA Inc.', run: { id }, manager: { call: 'hold', reason: 'Because of NOVA.', note: 'over the daily limit' }, signs: { plus: ['fundamentals', 'technicals'], equal: [], minus: ['sentiment'], none: [] }, technicals: { above_bps: 1234, rising_weeks: 9, average: '368.39' } });
  expect(got.fundamentals).toMatchObject({ from: '2026-12-28', had: { facts: [{ id: 'F1', value: '+31%', date: '2026-11-04', used: true }], stories: [] } });
  expect(got.fundamentals.had!.missing).toEqual(expect.arrayContaining(['Free cash flow', 'Net income']));
  expect(got.fundamentals.had!.missing).not.toContain(FACT.label);
  expect(got.sentiment).toMatchObject({ from: null, had: { facts: [], missing: [], stories: [{ id: 'N1', headline: STORY.headline, read_as: 'bearish', used: true }, { id: 'N2', read_as: null, used: false }] } });
  expect(JSON.stringify(got)).not.toMatch(/A stranger wrote|"url"/);
  expect(await report('NOVA', `?run=${old}`)).toMatchObject({ run: { id: old }, fundamentals: { from: null }, sentiment: { verdict: { state: 'none', text: 'That evening did not reach it.' }, had: null }, manager: null });
});

test('a check that had nothing to judge in one of the two evenings changed nothing, and an earlier evening that was not whole is said to be', async () => {
  await member('NOVA'); await member('MERI');
  const old = await run('2026-12-28', 'degraded'), id = await run('2026-12-29');
  await verdict(old, 'NOVA', 'fundamentals', '=', { label: 'No data', text: null }); await verdict(old, 'NOVA', 'sentiment', '+'); await verdict(old, 'NOVA', 'technicals', '-'); await three(id, 'NOVA', '+++');
  await three(old, 'MERI', '+++'); await verdict(id, 'MERI', 'fundamentals', '=', { label: 'No data', text: null }); await verdict(id, 'MERI', 'sentiment', '+');
  const got = await centre();
  expect(got.compared_with).toEqual({ date: '2026-12-28', whole: false });
  expect(Object.fromEntries(got.names.map(n => [n.symbol, n.changed]))).toEqual({ NOVA: [{ check: 'technicals', from: '-', on: null }], MERI: [] });
});

test('positive on Monday, nothing to judge on Tuesday, negative on Wednesday is a change, and it names Monday', async () => {
  await member('NOVA'); await member('MERI'); await member('KITE');
  const [monday, tuesday, wednesday] = [await run('2026-12-28'), await run('2026-12-29'), await run('2026-12-30')];
  await verdict(monday, 'NOVA', 'fundamentals', '+'); await verdict(tuesday, 'NOVA', 'fundamentals', '=', { label: 'No data', text: null }); await verdict(wednesday, 'NOVA', 'fundamentals', '-');
  await verdict(monday, 'MERI', 'technicals', '+'); await verdict(wednesday, 'MERI', 'technicals', '+'); // Tuesday never reached it, and nothing changed
  await verdict(monday, 'KITE', 'technicals', '-'); await verdict(tuesday, 'KITE', 'technicals', '+'); await verdict(wednesday, 'KITE', 'technicals', '-'); // the newest one counts
  const of = async (id: string): Promise<unknown> => Object.fromEntries((await centre(`?run=${id}`)).names.map(n => [n.symbol, n.changed]));
  expect(await of(wednesday)).toEqual({ NOVA: [{ check: 'fundamentals', from: '+', on: '2026-12-28' }], MERI: [], KITE: [{ check: 'technicals', from: '+', on: null }] });
  expect(await of(tuesday)).toEqual({ NOVA: [], MERI: [], KITE: [{ check: 'technicals', from: '-', on: null }] });
});

test('it looks 14 days back and no further, not at an evening that failed, and not at another account', async () => {
  await member('NOVA');
  const id = await run('2026-12-30'), at = async (day: string, status = 'complete'): Promise<void> => { await verdict(await run(day, status), 'NOVA', 'technicals', '+'); };
  await verdict(id, 'NOVA', 'technicals', '-');
  await at('2026-12-15'); await at('2026-12-29', 'failed');
  expect(await centre()).toMatchObject({ compared_with: null, names: [{ changed: null }] });
  await at('2026-12-16');
  expect(await centre()).toMatchObject({ compared_with: { date: '2026-12-16' }, names: [{ changed: [{ check: 'technicals', from: '+', on: null }] }] });
});

test('a verdict that only did not change is of its own evening, with that evening\'s facts, and marks only the facts it rests on', async () => {
  await member('NOVA');
  const old = await run('2026-12-28'), id = await run('2026-12-29'), SECOND = { ...FACT, id: 'F2', fact: 'net_income', label: 'Net income', value: '$71 million' };
  await sheet(old, 'NOVA', 'fundamentals', [FACT]); await sheet(id, 'NOVA', 'fundamentals', [FACT, SECOND]);
  await verdict(old, 'NOVA', 'fundamentals', '+', { cited: '["F1"]' });
  await verdict(id, 'NOVA', 'fundamentals', '+', { cited: '["F1"]', reused_from: `${old}:NOVA:fundamentals`, agent_call_id: `${id}:NOVA:fundamentals:again` }); await asked(id, 'NOVA', 'fundamentals', 'reused', null, 'again');
  await verdict(id, 'NOVA', 'technicals', '=', { label: 'No data', text: null });
  const got = await report('NOVA');
  expect(got.fundamentals).toMatchObject({ from: null, had: { facts: [{ id: 'F1', used: true }, { id: 'F2', used: false }] } });
  expect(got.signs).toEqual({ plus: ['fundamentals'], equal: [], minus: [], none: ['sentiment', 'technicals'] }); // nothing to judge is no sign
});

test('a decision shows its final grade, else the newest; a part fill is a trade; and the limits are those of the latest look', async () => {
  for (const s of ['NOVA', 'MERI', 'KITE']) await member(s);
  const id = await run('2026-12-22');
  await call(id, 'NOVA', 'buy'); await grade(id, 'NOVA', { id: `g1${me}`, days_elapsed: 1, final: 0, grade: 'wrong', move_bps: -50 }); await grade(id, 'NOVA', { id: `g5${me}`, days_elapsed: 5, final: 1, grade: 'right', move_bps: 300 }); await grade(id, 'NOVA', { id: `g9${me}`, days_elapsed: 9, final: 0, grade: 'wrong', move_bps: -90 });
  await call(id, 'KITE', 'buy'); await grade(id, 'KITE', { id: `k1${me}`, days_elapsed: 1, final: 0, grade: 'right', move_bps: 10 }); await grade(id, 'KITE', { id: `k2${me}`, days_elapsed: 2, final: 0, grade: 'wrong', move_bps: -20 });
  await call(id, 'MERI', 'buy'); await proposal(id, 'MERI', { limit_price: '101' }); await review(id, 'MERI', true); await add('risk_reviews', { id: `later${me}`, proposal_id: `${id}:MERI:p`, stage: 'approved', passed: 1, checks_json: JSON.stringify(CHECKS), limits_json: '{}', portfolio_json: '{}', created_at: '2026-12-22T22:00:00Z' });
  await event(id, 'MERI', 'approved', '2026-12-22T22:00:00Z'); await sayYes(DB, `${id}:MERI:p`, '2026-12-22T22:01:00Z'); await event(id, 'MERI', 'confirmed', '2026-12-22T22:01:00Z');
  await add('orders', { id: `${id}o`, account_id: me, proposal_id: `${id}:MERI:p`, client_order_id: `${id}o`, broker: 'fake', mode: 'paper', symbol: 'MERI', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day', qty: '10', limit_price: '101', created_at: '2026-12-22T22:01:00Z' });
  await add('order_events', { id: `${id}oe`, order_id: `${id}o`, status: 'cancelled', filled_qty: '4', avg_fill_price: '100.5', created_at: '2026-12-23T14:31:00Z' }); await grade(id, 'MERI');
  const got = (await journal()).items, of = (s: string) => got.find(d => d.symbol === s)!;
  expect(of('NOVA').grade).toMatchObject({ grade: 'right', final: true, move_bps: 300 });
  expect(of('KITE').grade).toMatchObject({ grade: 'wrong', final: false, move_bps: -20 });
  expect(of('MERI')).toMatchObject({ proposal: { failed: [] }, order: { status: 'cancelled', filled_qty: '4' }, grade: { of: 'trade' } });
});

test('an evening without news says "Not used", and does not list it as missing for every name (ADR-023)', async () => {
  await member('NOVA');
  const id = await run('2026-12-29');
  await verdict(id, 'NOVA', 'fundamentals', '+'); await verdict(id, 'NOVA', 'technicals', '+'); await verdict(id, 'NOVA', 'sentiment', '=', { label: 'No data', text: NEWS_NOT_USED });
  expect((await centre()).names).toMatchObject([{ checks: { sentiment: { sign: 'none', label: 'Not used' } }, missing: [] }]);
});

test('an evening from when a model wrote its own sentences is not shown, and its reasons are not either (ADR-021)', async () => {
  await member('NOVA');
  const id = await run('2026-12-27', 'complete', { prompt_version: 'v2' });
  await three(id, 'NOVA', '+++'); await call(id, 'NOVA', 'buy');
  expect((await centre()).run).toBeNull();
  expect((await get(`/api/research/NOVA?run=${id}`)).status).toBe(404);
  expect((await journal()).items).toMatchObject([{ call: 'buy', reason: null, has_report: false }]);
});

test('a decision says whether that evening has a report on the name: the same answer as the report gives', async () => {
  for (const s of ['NOVA', 'MERI']) await member(s);
  for (const [day, status] of [['2026-12-26', 'complete'], ['2026-12-27', 'degraded'], ['2026-12-28', 'failed'], ['2026-12-29', null]] as const) {
    const id = await run(day, status);
    await three(id, 'NOVA', '+++'); await call(id, 'NOVA', 'hold'); await call(id, 'MERI', 'hold'); // no check looked at MERI
  }
  const { items } = await journal();
  expect(items.filter(d => d.symbol === 'NOVA').map(d => d.has_report)).toEqual([false, false, true, true]);
  for (const d of items) expect((await get(`/api/research/${d.symbol}?run=${d.run_id}`)).status, `${d.symbol} ${d.run_id}`).toBe(d.has_report ? 200 : 404);
});

test('APP-234: each decision through the limits, the answer, the order and the grade; a blocked idea has no order and no grade of a trade', async () => {
  for (const s of ['NOVA', 'MERI', 'KITE', 'HELX']) await member(s);
  const old = await run('2026-12-22'), id = await run('2026-12-29');
  await call(old, 'NOVA', 'buy', { weight_bps: 400 }); await proposal(old, 'NOVA', { limit_price: '101' }); await review(old, 'NOVA'); await event(old, 'NOVA', 'approved', '2026-12-22T22:00:00Z'); await sayYes(DB, `${old}:NOVA:p`, '2026-12-22T22:01:00Z'); await event(old, 'NOVA', 'confirmed', '2026-12-22T22:01:00Z');
  await add('orders', { id: `${old}o`, account_id: me, proposal_id: `${old}:NOVA:p`, client_order_id: `${old}o`, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day', qty: '10', limit_price: '101', created_at: '2026-12-22T22:01:00Z' });
  await add('order_events', { id: `${old}oe`, order_id: `${old}o`, status: 'filled', filled_qty: '10', avg_fill_price: '100.5', created_at: '2026-12-23T14:31:00Z' });
  await grade(old, 'NOVA');
  await call(old, 'MERI', 'buy'); await proposal(old, 'MERI', { initial_status: 'blocked' }); await review(old, 'MERI', true); await grade(old, 'MERI', { grade: 'wrong', move_bps: -500 });
  await call(old, 'HELX', 'buy'); await proposal(old, 'HELX'); await review(old, 'HELX'); await event(old, 'HELX', 'skipped', '2026-12-22T22:05:00Z'); await grade(old, 'HELX', { id: `call:${old}:HELX:let-go`, grade: 'wrong', reference_price: '0', move_bps: 0 });
  await call(id, 'KITE', 'hold', { held: 1 });
  const got = await journal(), of = (s: string) => got.items.find(d => d.symbol === s)!;
  expect(got.items.map(d => d.symbol)).toEqual(['KITE', 'HELX', 'MERI', 'NOVA']);
  expect(of('KITE')).toMatchObject({ call: 'hold', reason: 'Because of KITE.', proposal: null, order: null, grade: null });
  expect(of('NOVA')).toMatchObject({ weight_bps: 400, proposal: { status: 'confirmed', failed: [], answer: { what: 'confirmed', at: '2026-12-22T22:01:00Z' } }, order: { status: 'filled', filled_qty: '10', avg_fill_price: '100.5' }, grade: { of: 'trade', grade: 'right', final: true, move_bps: 300, let_go: false } });
  expect(of('MERI')).toMatchObject({ proposal: { status: 'blocked', failed: [{ key: 'position_limit' }], answer: null }, order: null, grade: { of: 'call', grade: 'wrong' } });
  expect(of('HELX')).toMatchObject({ proposal: { status: 'skipped', answer: { what: 'skipped' } }, order: null, grade: { of: 'call', move_bps: null, let_go: true } });
});

test('a practice evening is marked, and what it proposed is not among the decisions (ADR-020)', async () => {
  await member('NOVA');
  const id = await run('2026-12-29');
  await three(id, 'NOVA', '+++'); await call(id, 'NOVA', 'buy', { opened: 0 }); await proposal(id, 'NOVA', { mode: 'dry' }); await review(id, 'NOVA');
  expect((await journal()).items).toMatchObject([{ practice: true, call: 'buy', proposal: null, order: null, grade: null }]);
  expect((await centre()).run).toMatchObject({ practice: true });
});

test('only those to buy or sell can be asked for, and a filter that does not exist is refused', async () => {
  const id = await run('2026-12-29');
  for (const [s, action] of [['NOVA', 'buy'], ['MERI', 'hold'], ['KITE', 'sell'], ['HELX', 'hold']] as const) { await member(s); await call(id, s, action); }
  expect((await journal()).items.map(d => d.symbol)).toEqual(['HELX', 'KITE', 'MERI', 'NOVA']);
  expect((await journal('?only=trades')).items.map(d => d.symbol)).toEqual(['KITE', 'NOVA']);
  expect((await journal(`?only=trades&before=${encodeURIComponent((await journal('?only=trades')).items[0]!.id)}`)).items.map(d => d.symbol)).toEqual(['NOVA']);
  expect((await get('/api/decisions?only=else')).status).toBe(400);
});

test('the decisions come a page at a time, each once, and another account\'s are not among them', async () => {
  await member('NOVA');
  const days = Array.from({ length: 45 }, (_, k) => new Date(Date.parse('2026-11-01T00:00:00Z') + k * 86_400_000).toISOString().slice(0, 10));
  for (const d of days) await call(await run(d), 'NOVA', 'hold');
  await add('calls', { id: `other-${me}`, run_id: 'other', account_id: `other-${me}`, symbol: 'NOVA', action: 'buy', reason: 'r', held: 0, opened: 1, created_at: '2026-12-29T21:39:00Z' });
  const first = await journal(), second = await journal(`?before=${first.next!}`);
  expect([first.items.length, second.items.length, second.next]).toEqual([40, 5, null]);
  expect([...first.items, ...second.items].map(d => d.at.slice(0, 10))).toEqual([...days].reverse());
  expect((await get(`/api/decisions?before=other-${me}`)).status).toBe(404);
});
