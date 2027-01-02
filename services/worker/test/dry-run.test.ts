// The evenings before a broker is connected (docs/50-phases.md, Phase 4): they publish on a pretend account, and nothing of it can
// become an order or be taken for the account's value, on the day the real one is connected or later.
import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import trading from '../../../config/trading.json';
import { EVENTS_NOT_READ } from '@pentad/core/events';
import { newsStop } from '@pentad/core/newsstop';
import { tradingRules } from '@pentad/core/rules';
import { breaches, type StoredProposal } from '../../../scripts/breaches.mjs';
import { fakeModel } from '../src/agents/fake-model.ts';
import { approve } from '../src/broker/decide.ts';
import { readGateStateAgain, type Split, type Splits } from '../src/broker/state.ts';
import { turnOn } from '../src/broker/switch.ts';
import type { App, Env } from '../src/env.ts';
import type { Run } from '../src/pipeline/run.ts';
import { proposals } from '../src/routes/proposals.ts';
import { run as runScreen } from '../src/routes/run.ts';
import { today } from '../src/routes/today.ts';
import { publishStep } from '../src/pipeline/publish.ts';
import { NEWS_NOT_USED, wordsOf, type NewsCounted } from '../src/agents/outlets.ts';
import { inBands, newsLine, practiceReport, reasonWithoutPrices, reportToPassOn, withoutNews, withoutPrices } from '../src/pipeline/practice-report.ts';
import { phase4Report } from '../src/pipeline/phase4-report.ts';
import { gradeStep } from '../src/pipeline/grading.ts';
import { dryRunSteps, isDryRun } from '../src/run/dry-run.ts';
import { hadBroker, tellProposals } from '../src/run/end.ts';
import { saleWarning } from '../src/run/moves.ts';
import { MOVED } from '../src/run/tries.ts';
import { all, bench, confirm, db, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv, newsRead } from './helpers.ts';
import { sayYes } from './passkeys.ts';

const NOW = '2026-12-29T21:42:00Z', DAY = '2026-12-29';
const PRODUCTION = { APP_ENV: 'production', BROKER: 'fake', DATA_SOURCE: 'live', TRADING_MODE: 'paper' } as const;
const env = (over: Partial<Env> = {}): Env => ({ ...makeEnv({ ...PRODUCTION, ...over }), DB: db, RAW: bindings.RAW });
const deps = () => ({ model: fakeModel(), models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, clock: { now: () => 0, sleep: async () => {} } });

/** An account as it is before any broker: the bench's own has a close, which only a broker leaves behind. */
let b: Bench, run: Run, me: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  await db.batch(['bars_daily', 'accounts'].map(t => db.prepare(`DELETE FROM ${t}`)));
  b = await bench(NOW);
  me = `practice-${b.account}`;
  await b.insert('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
  run = await begin(DAY, '2026-12-28');
  for (let k = 0; k < 7; k++) await b.insert('bars_daily', { symbol: 'NOVA', session_date: `2026-12-${29 - k}`, open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-29T21:21:00.000Z' });
  for (const [check, over] of [['fundamentals', { score: 8, text: 'Revenue is growing.' }], ['sentiment', { bullish_pct: 70, text: 'Bulls see demand.' }], ['technicals', { above_200d_pct: '12', text: '12% above the 200-day average.' }]] as const) {
    const id = `${run.runId}:NOVA:${check}`;
    if (check !== 'technicals') await b.insert('agent_calls', { id, run_id: run.runId, symbol: 'NOVA', agent: check, model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'ok', created_at: NOW });
    await b.insert('verdicts', { id, run_id: run.runId, symbol: 'NOVA', check_name: check, signal: '+', label: 'Good', agent_call_id: check === 'technicals' ? null : id, created_at: NOW, ...over });
  }
});
afterEach(() => { vi.useRealTimers(); });
async function begin(day: string, coinDay: string): Promise<Run> {
  const r: Run = { runId: `daily-${me}-${day}`, accountId: me, londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession: day, coinSession: coinDay, universeVersion: 'v1' };
  await b.insert('runs', { id: r.runId, account_id: me, london_date: day, us_session_date: day, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: `${day}T21:15:00Z` });
  await newsRead(bindings.DB, r.runId);
  return r;
}
const snapshot = () => b.insert('equity_snapshots', { id: `start-${me}`, account_id: me, taken_at: '2026-12-29T12:00:00Z', session_date: null, reason: 'start', value_cents: 5_000_000, cash_cents: 5_000_000, invested_cents: 0, positions_json: '[]', created_at: '2026-12-29T12:00:00Z' });
const listed = (splits: Split[] | null): Splits => ({ of: () => Promise.resolve(splits && { readAt: new Date().toISOString(), splits }) });
const evening = async (splits = listed([])): Promise<Record<string, unknown>> => { const out: Record<string, unknown> = {}; for (const { name, work } of dryRunSteps(env(), deps, splits)) out[name] = await work(run, [], 1); return out; };
const made = () => all<StoredProposal & { id: string; mode: string }>(`SELECT p.id, p.mode, p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.reference_price, p.initial_status AS status, (SELECT c.eligible FROM candidates c WHERE c.run_id = p.run_id AND c.symbol = p.symbol) AS eligible,
  v.checks_json AS checks, v.limits_json AS limits, v.portfolio_json AS portfolio FROM proposals p LEFT JOIN risk_reviews v ON v.proposal_id = p.id WHERE p.account_id = ?`, me);

test('only production, on real data, before a broker is there and on paper', () => {
  expect(isDryRun(env())).toBe(true);
  for (const over of [{ APP_ENV: 'preview' }, { APP_ENV: 'local' }, { BROKER: 'alpaca' }, { DATA_SOURCE: 'demo' }, { DATA_SOURCE: 'recorded' }, { TRADING_MODE: 'live' }] as const) expect([over, isDryRun(env(over)), dryRunSteps(env(over), deps)]).toEqual([over, false, []]);
});

test('the evening publishes a proposal that breaks no rule, and says what it is', async () => {
  expect(await evening()).toMatchObject({ manager: { whole: true }, publish: { whole: true, note: '1 waiting for approval; 0 blocked' } });
  const rows = await made();
  expect(rows.map(p => [p.symbol, p.mode, p.status, breaches(p, trading)])).toEqual([['NOVA', 'dry', 'awaiting_approval', []]]);
  await evening();
  expect(await made()).toHaveLength(1);
});

test('no pretend sum is written down as the account\'s: no snapshot, no line, no loss day, and no step that would', async () => {
  await evening();
  expect(await made()).toHaveLength(1);
  await tellProposals(db, me, run.runId, NOW); // as the run does after publish
  for (const t of ['equity_snapshots', 'value_lines', 'loss_days', 'trial_segments', 'orders', 'notifications']) expect([t, await all(`SELECT * FROM ${t} WHERE account_id = ?`, me)]).toEqual([t, []]);
  expect(await all('SELECT f.* FROM fills f LEFT JOIN orders o ON o.id = f.order_id WHERE o.id IS NULL OR o.account_id = ?', me)).toEqual([]);
  expect(await hadBroker(db, me, `daily-${me}-`)).toBe(false);
  expect(dryRunSteps(env(), deps).map(s => s.name)).toEqual(['candidates', 'manager', 'publish', 'report']);
});

test('on the day a real broker is connected a dry proposal is approved by nobody, and the database makes no order of it', async () => {
  await evening();
  const [p] = await made(), shown = { qty: d(p!.qty), limitPrice: d(p!.limit_price!), stopPrice: d(p!.stop_price!), maxCostCents: null };
  // The bench's desk is a connected broker with everything in order; its own proposal goes through (chain.test.ts).
  expect(JSON.stringify(await approve(b.desk, p!.id), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).toContain('"ok":false');
  expect(await confirm(b.desk, p!.id, shown)).toHaveProperty('refused');
  await b.insert('proposal_events', { id: `${p!.id}:a`, proposal_id: p!.id, status: 'approved', note: null, created_at: NOW });
  // Not even with the Owner's passkey: a proof is for paper or live, and has to be of the proposal's own mode.
  await sayYes(db, p!.id, NOW);
  await expect(b.insert('proposal_events', { id: `${p!.id}:c`, proposal_id: p!.id, status: 'confirmed', note: null, created_at: NOW })).rejects.toThrow('no passkey proof');
  for (const mode of ['paper', 'live', 'dry']) await expect(b.insert('orders', {
    id: `o-${mode}`, account_id: me, proposal_id: p!.id, parent_order_id: null, client_order_id: `o-${mode}-${p!.id}`, broker: 'alpaca', mode, symbol: 'NOVA', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day',
    qty: p!.qty, limit_price: p!.limit_price, stop_price: p!.stop_price, max_cost_cents: (await all<{ c: number }>('SELECT max_cost_cents AS c FROM proposals WHERE id = ?', p!.id))[0]!.c, created_at: NOW,
  }), mode).rejects.toThrow();
  expect(await all('SELECT 1 FROM orders WHERE account_id = ?', me)).toEqual([]);
});

test('the Proposals screen has none of them', async () => {
  await evening();
  const app = new Hono<App>().get('/p', proposals(() => null));
  expect(await (await app.request('/p', {}, env())).json()).toMatchObject({ waiting: [], blocked: [] });
});

test('the Daily run screen says that it was practice, and not that nothing was selected or checked', async () => {
  const screen = async () => (await (await new Hono<App>().get('/api/runs/:id', runScreen).request(`/api/runs/${run.runId}`, {}, env())).json<{ run: { timeline: { agent: string; note: string; well: boolean }[]; proposals: unknown[]; no_trade: string | null } }>()).run;
  await b.insert('run_events', { id: `${run.runId}:running`, run_id: run.runId, status: 'running', note: null, created_at: '2026-12-29T21:15:00Z' });
  await evening();
  for (const step of ['manager', 'publish']) await b.insert('job_runs', { id: `${run.runId}:${step}`, run_id: run.runId, step, started_at: NOW, finished_at: NOW, ok: 1, note: null, created_at: NOW });
  await b.insert('run_events', { id: `${run.runId}:complete`, run_id: run.runId, status: 'complete', note: null, created_at: NOW });
  const shown = await screen(), says = 'Practice evening: what it proposed is in the report';
  // Said once without a tap, in the manager's row; the rest stands behind the "i" (ADR-029).
  expect(shown.timeline.filter(t => ['manager', 'risk'].includes(t.agent)).map(t => [t.note, t.well])).toEqual([['Practice evening: nothing to approve', false], [says, true]]);
  expect(shown).toMatchObject({ proposals: [], no_trade: `${says}.` });
});

test('Today says that it was practice, by its proposals, and by its report when it proposed nothing', async () => {
  const practice = async (): Promise<unknown> => (await (await new Hono<App>().get('/t', today).request('/t', {}, env())).json<{ run: { practice: boolean } }>()).run.practice;
  await b.insert('run_events', { id: `${run.runId}:complete`, run_id: run.runId, status: 'complete', note: null, created_at: NOW });
  expect(await practice()).toBe(false);
  await turnOn(db, me, 'owner', 'by hand', NOW);
  const { report } = await evening() as { report: { note: string } };
  expect(await made()).toEqual([]);
  await b.insert('job_runs', { id: `${run.runId}:report`, run_id: run.runId, step: 'report', started_at: NOW, finished_at: NOW, ok: 1, note: report.note, created_at: NOW });
  expect(await practice()).toBe(true);
  run = await begin('2026-12-30', '2026-12-29');
  await b.insert('run_events', { id: `${run.runId}:complete`, run_id: run.runId, status: 'complete', note: null, created_at: '2026-12-30T21:45:00Z' });
  expect(await practice()).toBe(false);
  await b.insert('proposals', { id: `${run.runId}:NOVA:p`, run_id: run.runId, account_id: me, call_id: 'c', symbol: 'NOVA', side: 'buy', weight_bps: 400, notional_cents: 1, qty: '1', order_type: 'limit', limit_price: '1', stop_price: '1', max_cost_cents: 100, reference_price: '1', initial_status: 'awaiting_approval', mode: 'dry', created_at: '2026-12-30T21:44:00Z' });
  expect(await practice()).toBe(true);
});

test('the kill switch counts here too', async () => {
  await turnOn(db, me, 'owner', 'by hand', NOW);
  expect(await evening()).toMatchObject({ publish: { note: expect.stringContaining('trading is stopped') } });
  expect(await made()).toEqual([]);
});

test.each([
  ['its first round took the start', snapshot],
  ['an order was made', () => b.insert('orders', { id: `o-${me}`, account_id: me, proposal_id: null, parent_order_id: null, client_order_id: `o-${me}`, broker: 'alpaca', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'day', qty: '1', limit_price: null, stop_price: '1', max_cost_cents: null, created_at: NOW })],
  ['an evening read what is held', () => b.insert('job_runs', { id: `p-${me}`, run_id: `daily-${me}-2026-12-28`, step: 'positions', started_at: NOW, ok: 1, note: null, created_at: NOW })],
])('once a real account was ever connected there is no practice evening: %s', async (_, connected) => {
  await connected();
  const whole = { note: expect.stringContaining('a real account was connected'), whole: false };
  expect(await evening()).toMatchObject({ candidates: whole, manager: whole, publish: whole, report: whole });
  for (const table of ['candidates', 'calls', 'proposals', 'publications']) expect([table, await all(`SELECT * FROM ${table} WHERE ${table === 'candidates' ? 'run_id' : 'account_id'} = ?`, table === 'candidates' ? run.runId : me)]).toEqual([table, []]);
});

test('a practice Buy and then a real one: the real call is opened and graded, the practice one never', async () => {
  await evening();
  expect(await all('SELECT action, opened FROM calls WHERE account_id = ?', me)).toEqual([{ action: 'buy', opened: 0 }]);
  await snapshot(); // the day of the go
  vi.setSystemTime(new Date('2026-12-30T21:42:00Z'));
  const real = await begin('2026-12-30', '2026-12-29');
  await b.insert('bars_daily', { symbol: 'NOVA', session_date: '2026-12-30', open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-30T21:21:00.000Z' });
  await b.insert('candidates', { id: `${real.runId}:NOVA`, run_id: real.runId, symbol: 'NOVA', agree: 3, eligible: 1, score: 1, shortlisted: 1, created_at: '2026-12-30T21:42:00Z' });
  b.clock.now = '2026-12-30T21:42:00Z';
  await publishStep(b.desk, real, { answer: { decisions: [{ symbol: 'NOVA', action: 'buy', weight_pct: 4, reason: 'Good.', cited: ['NOVA.T'] }], refused: [] }, whyNoBuys: () => Promise.resolve(null) }, () => readGateStateAgain(b.desk, me));
  expect(await all('SELECT run_id AS run, action, opened FROM calls WHERE account_id = ? ORDER BY rowid', me)).toEqual([{ run: run.runId, action: 'buy', opened: 0 }, { run: real.runId, action: 'buy', opened: 1 }]);
  // The practice proposal ended with the first real evening, like any older one.
  expect(await all("SELECT status FROM v_proposal_status WHERE proposal_id = ?", (await made())[0]!.id)).toEqual([{ status: 'expired' }]);
  const later = await begin('2026-12-31', '2026-12-30');
  await b.insert('bars_daily', { symbol: 'NOVA', session_date: '2026-12-31', open: '420', high: '430', low: '420', close: '430', volume: '1', price_source: 'sip', fetched_at: '2026-12-31T21:21:00.000Z' });
  await gradeStep(env(), { ...later, asOf: '2026-12-31T21:40:00.000Z' });
  expect((await all<{ id: string }>("SELECT subject_id AS id FROM grades WHERE subject_kind = 'call' AND subject_id IN (SELECT id FROM calls WHERE account_id = ?)", me)).map(g => g.id)).toEqual([`${real.runId}:NOVA`]);
});

test('the report for the Owner has every proposal with its checks and what the price did after, what was dropped, the cost and what was missing', async () => {
  const report = async (day: string): Promise<string> => (await (await bindings.RAW.get(`reports/practice/${day}.md`))!.text());
  expect(await evening()).toMatchObject({ report: { note: 'report: reports/practice/2026-12-29.md; reports/phase-4/2026-12-29.md; reports/practice/2026-12-29-for-review.md' } });
  expect(await report(DAY)).toContain('What the price did after: no close since');
  await b.insert('agent_calls', { id: `x-${me}`, run_id: run.runId, symbol: 'NOVA', agent: 'sentiment', model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'rejected', reject_reason: 'figure not in the facts: 27', cost_micro_usd: 1500, created_at: NOW });
  for (const [symbol, agent] of [['ODD', 'fundamentals'], ['ODD', 'sentiment'], ['BAD', 'fundamentals']] as const) await b.insert('agent_calls', { id: `ns-${symbol}-${agent}-${me}`, run_id: run.runId, symbol, agent, model: 'm', prompt_version: 'v1', sheet_hash: '', outcome: 'error', reject_reason: 'no sheet could be built', created_at: NOW });
  await b.insert('job_runs', { id: `n-${me}`, run_id: run.runId, step: 'news', started_at: NOW, ok: 0, note: 'a feed\nwas silent', created_at: NOW });
  await b.insert('job_runs', { id: `sh-${me}`, run_id: run.runId, step: 'sheets', started_at: NOW, ok: 1, note: `no data: x; ${wordsOf({ of: 10, left: 3, sources: [{ name: 'feed.example', count: 3 }], short: 1 })}`, created_at: NOW });
  for (const [day, close] of [['2026-12-30', '399'], ['2026-12-31', '441']] as const) await b.insert('bars_daily', { symbol: 'NOVA', session_date: day, open: close, high: close, low: close, close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:21:00.000Z` });
  // A close that came after the evening's own moment is not in its report.
  await b.insert('bars_daily', { symbol: 'NOVA', session_date: '2026-12-31', open: '9', high: '9', low: '9', close: '9', volume: '1', price_source: 'sip', fetched_at: '2026-12-31T21:50:00.000Z' });
  run = await begin('2026-12-31', '2026-12-30');
  vi.setSystemTime(new Date('2026-12-31T21:42:00Z'));
  await evening();
  const text = await report('2026-12-31'), [cost] = await all<{ micro: number }>('SELECT SUM(cost_micro_usd) AS micro FROM agent_calls WHERE run_id IN (SELECT id FROM runs WHERE account_id = ?)', me);
  expect(cost!.micro).toBeGreaterThan(1500);
  for (const part of ['no account behind it', 'Proposals below: 1. Different names among them: 1.', '### 2026-12-29: Buy NOVA, would have waited for approval', '+5.00% by 2026-12-31; lowest close since -5.00%', 'Fundamentals Good, Sentiment Good, Technicals Good',
    'sentiment: figure not in the facts: 1', 'news: a feed was silent', '- Not researched, because their stored data could not be read: BAD, ODD.', '- News: 3 of 10 stories did not count, because the source is not on the list (feed.example 3). Because of it 1 name had too few left.', '- News: not known.', '| 2026-12-31 | was still running when this was written |', `All evenings together cost $${(cost!.micro / 1_000_000).toFixed(4)}.`]) expect(text).toContain(part);
  expect(text.match(/^- (Passed|Failed): /gm)).toHaveLength(5);
  // Written again after the evening is on record as one without news: Sentiment had no opinion, and the report gives it none.
  await b.insert('job_runs', { id: `sn-${me}`, run_id: `daily-${me}-${DAY}`, step: 'sheets', started_at: NOW, ok: 1, note: `no data: x; ${NEWS_NOT_USED}; there were no stories`, created_at: NOW });
  const without = await practiceReport(bindings.DB, run);
  expect(text).toContain('Sentiment Good'); expect(without).toContain('Sentiment not used'); expect(without).toContain(`- ${NEWS_NOT_USED}`);
});

test('the version to be passed on has the same evenings and no price: none of the store, whole or rounded, none in a text it quotes, and none that two of its figures give back', async () => {
  const read = async (key: string): Promise<string> => (await (await bindings.RAW.get(`reports/practice/${key}.md`))!.text());
  // Marked prices: none of these figures is any other thing in the report.
  await db.prepare('DELETE FROM bars_daily').run();
  const bar = (day: string, close: string) => b.insert('bars_daily', { symbol: 'NOVA', session_date: day, open: close, high: close, low: close, close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:21:00.000Z` });
  const CLOSES = [['2026-12-23', '681.29'], ['2026-12-24', '684.71'], ['2026-12-25', '682.57'], ['2026-12-26', '686.39'], ['2026-12-27', '685.13'], ['2026-12-28', '683.17'], [DAY, '687.43'], ['2026-12-30', '671.89'], ['2026-12-31', '709.61']] as const;
  for (const [day, close] of CLOSES.slice(0, 7)) await bar(day, close);
  await evening();
  for (const [day, close] of CLOSES.slice(7)) await bar(day, close);
  // A second proposal, blocked, whose every text has a price in it, in each way one can be written; and faults and refusals with one.
  await b.insert('calls', { id: `m-${me}`, run_id: run.runId, account_id: me, symbol: 'MARK', action: 'buy', weight_bps: 600, reason: 'Two of three checks agree: revenue up 31%, closed at 687.43, 12% above a rising 200-day average.', cited: '[]', held: 0, opened: 0, created_at: NOW });
  await b.insert('proposals', { id: `m-${me}`, run_id: run.runId, account_id: me, call_id: `m-${me}`, symbol: 'MARK', side: 'buy', weight_bps: 600, notional_cents: 600_000, qty: '8.7281614', order_type: 'limit', limit_price: '690.87', stop_price: '632.44', max_cost_cents: 603_002, reference_price: '687.43', initial_status: 'blocked', mode: 'dry', created_at: NOW });
  await b.insert('risk_reviews', { id: `m-${me}:r`, proposal_id: `m-${me}`, stage: 'proposed', passed: 0, checks_json: JSON.stringify([{ key: 'stop_loss', label: 'Stop-loss attached', ok: false, value: 'stop 632.44', title: 'At 632.44', text: 'It is $632.44.' }, { key: 'x', label: 'Limit 690.87', ok: true, value: 'x' }]), limits_json: '{}', portfolio_json: '{"reasons":["The last trade was at 687.4.","The price is too old."]}', created_at: NOW });
  await b.insert('verdicts', { id: `m-${me}:t`, run_id: run.runId, symbol: 'MARK', check_name: 'technicals', signal: '+', label: 'Pass at 687', text: 'x', created_at: NOW });
  // An evening before it, with a price in what it published.
  const early = await begin('2026-12-28', '2026-12-27');
  await b.insert('publications', { id: early.runId, account_id: me, london_date: '2026-12-28', attempt: `m-${me}`, note: '1 waiting for approval; NOVA at 683.17', created_at: NOW });
  await b.insert('rejected_actions', { id: `m-${me}:x`, run_id: run.runId, symbol: 'ODD', action: 'buy', reason: 'Its limit of 690.87 is off.', created_at: NOW });
  await b.insert('agent_calls', { id: `m-${me}:d`, run_id: run.runId, symbol: 'NOVA', agent: 'sentiment', model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'rejected', reject_reason: 'it wrote 687.43', cost_micro_usd: 1500, created_at: NOW });
  const TOPIC = newsStop([{ text: 'Company charged with fraud', publishedAt: '2026-12-28T09:00:00Z' }], tradingRules(trading).newsStop, NOW)!;
  await b.insert('rejected_actions', { id: `m-${me}:y`, run_id: run.runId, symbol: 'HEAD', action: 'buy', reason: TOPIC, created_at: NOW });
  for (const [step, note] of [['prices 5', 'no bar for 2026-12-29: ODD'], ['prices 4', `${MOVED}: ODD (-37%), NOVA (41%)`], ['technicals', 'NOVA: a close of 687.43 is strange'], ['news: dropped', 'alpaca.news failing (503)'], ['odd: dropped', 'closed at (687)'], ['coins', 'six hundred, or €687']] as const) await b.insert('job_runs', { id: `${step}-${me}`, run_id: run.runId, step, started_at: NOW, ok: 0, note, created_at: NOW });
  await b.insert('job_runs', { id: `sh-${me}`, run_id: run.runId, step: 'sheets', started_at: NOW, ok: 1, note: wordsOf({ of: 10, left: 3, sources: [{ name: 'feed.example', count: 3 }], short: 0 }), created_at: NOW });
  run = await begin('2026-12-31', '2026-12-30');
  vi.setSystemTime(new Date('2026-12-31T21:42:00Z'));
  await evening();
  const whole = await read('2026-12-31'), text = await read('2026-12-31-for-review');

  // Both evenings and both proposals are in it, with what may be said of them.
  for (const part of ['### 2026-12-29: Buy NOVA, would have waited for approval', '### 2026-12-29: Buy MARK, blocked', '- Weight: 6% of the account', '- What the price did after: up 2% to 4%, so right so far, by 2026-12-31', 'Fundamentals Good, Sentiment Good, Technicals Good', '- Passed: Kill switch', '- Failed: Stop-loss attached',
    '- The manager: Two of three checks agree: revenue up 31%, above a rising 200-day average, and a figure that is left out here.', '- Failed before that: The price is too old.', '- prices 5: no bar for 2026-12-29: ODD', '- news: dropped: alpaca.news failing (503)', '3 of 10 stories did not count', '| 1 waiting for approval; 0 blocked |', '| 2026-12-31 | was still running']) expect(text).toContain(part);
  expect(text.split('left out here, because a figure in it could be a price')).toHaveLength(10); // two labels, a note, a reason, an answer, a refusal and three faults
  expect(text).not.toMatch(/feed\.example|undefined|null|NaN|\[object/);

  // With the news in use nothing is said of it; without, that a Buy rests on two of two.
  const TWO = 'On such an evening a Buy rests on 2 of 2 checks.';
  await b.insert('job_runs', { id: `sn-${me}`, run_id: `daily-${me}-${DAY}`, step: 'sheets', started_at: NOW, ok: 1, note: `no data: x; ${NEWS_NOT_USED}; there were no stories`, created_at: NOW });
  expect([text.includes(TWO), (await reportToPassOn(bindings.DB, run)).includes(TWO)]).toEqual([false, true]);

  // Why a name waits is for the Owner: neither what it is about nor the day.
  expect(TOPIC).toMatch(/^No buy before .*: a headline of 28 Dec speaks of fraud\.$/);
  expect(whole).toContain(`buy HEAD became no proposal: ${TOPIC}`);
  expect(text).toContain('- buy HEAD became no proposal: Not to be bought for now\n'); expect(text).not.toMatch(/fraud|headline/i);
  expect(text).toContain(`- prices 4: ${MOVED}: ODD, NOVA\n`);
  expect(whole).toContain('+3.23% by 2026-12-31; lowest close since -2.26%'); // exact for the Owner

  // Every price, quantity and amount of the store: whole, cut or rounded to fewer places, and as an amount with commas.
  const stored = (await all<Record<string, string | number | null>>('SELECT qty, limit_price, stop_price, reference_price, notional_cents / 100.0 AS n, max_cost_cents / 100.0 AS c FROM proposals WHERE account_id = ?', me)).flatMap(r => Object.values(r)).filter(v => v !== null).map(Number);
  const closes = CLOSES.map(([, c]) => Number(c)), marks = [...new Set([...stored, ...closes])], ways = (v: number): string[] => [0, 1, 2, 3].flatMap(n => [v.toFixed(n), String(Math.trunc(v * 10 ** n) / 10 ** n), v.toLocaleString('en-US', { maximumFractionDigits: n })]);
  const figures = (t: string): string[] => t.match(/\d[\d,]*(?:\.\d+)?/g)!.map(f => f.replace(/,$/, '')), found = (t: string): string[] => figures(t).filter(f => marks.some(v => v > 10 && ways(v).includes(f)));
  expect(marks.length).toBeGreaterThan(10);
  expect(found(whole).length).toBeGreaterThan(5); // the search does find them, in the report they are in
  expect(found(text)).toEqual([]);
  expect(text.replace(/\$100,000/, '').match(/\$[\d.,]+/g)!.every(m => /^\$0\.\d{4}\.?$/.test(m))).toBe(true); // the AI's cost alone
  // Nor do two of its figures give one back, with the account's $100,000 or without it.
  const own = [...new Set(figures(text.replace(/\d{4}-\d\d-\d\d/g, '')).map(f => Number(f.replaceAll(',', ''))).filter(v => v > 0))], prices = marks.filter(v => v > 100 && v < 1000);
  const back = own.flatMap(x => own.flatMap(y => [x * y, x / y, (100_000 * x) / y, (1000 * x) / y, x * (1 + y / 100), x * (1 - y / 100)])).concat(own.flatMap(y => CLOSES.flatMap(([, c]) => [Number(c) * (1 + y / 100), Number(c) * (1 - y / 100)]).filter(v => !closes.includes(v)))).filter(v => prices.some(q => Math.abs(v - q) < 0.005));
  expect(back).toEqual([]);
  // Beside the close of the proposal's day the file gives a range and no price: other closes in the same band make the same file.
  const before = await reportToPassOn(bindings.DB, run);
  for (const [day, close] of [['2026-12-30', '640.05'], ['2026-12-31', '702.44']] as const) await b.insert('bars_daily', { symbol: 'NOVA', session_date: day, open: close, high: close, low: close, close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:35:00.000Z` });
  expect(await practiceReport(bindings.DB, run)).toContain('+2.18% by 2026-12-31; lowest close since -6.89%');
  expect(await reportToPassOn(bindings.DB, run)).toBe(before);
});

test('the same name on ten evenings: their ten files side by side give each later close one range, no narrower than one evening gives', async () => {
  const LAST = 10, dayOf = (k: number): string => new Date(Date.parse('2027-01-04') + k * 86_400_000).toISOString().slice(0, 10), close = (k: number): number => [400, 404.8, 401.1, 407.3, 411.9, 409.2, 413.7, 418.1, 412.4, 417.6][k]!;
  const files: string[] = [];
  for (let k = 0; k < LAST; k++) {
    const day = dayOf(k), r = await begin(day, day), id = `ten${k}-${me}`;
    await b.insert('bars_daily', { symbol: 'TENS', session_date: day, open: '1', high: '1', low: '1', close: String(close(k)), volume: '1', price_source: 'sip', fetched_at: `${day}T21:21:00.000Z` });
    await b.insert('calls', { id, run_id: r.runId, account_id: me, symbol: 'TENS', action: 'buy', weight_bps: 400, reason: `Two of three checks agree: revenue up 31%, ${12 + k}% above a rising 200-day average.`, cited: '[]', held: 0, opened: 0, created_at: `${day}T21:42:00Z` });
    await b.insert('proposals', { id, run_id: r.runId, account_id: me, call_id: id, symbol: 'TENS', side: 'buy', weight_bps: 400, qty: '9', order_type: 'limit', limit_price: '500', stop_price: '300', max_cost_cents: 1, reference_price: String(close(k)), initial_status: 'blocked', mode: 'dry', created_at: `${day}T21:42:00Z` });
    await b.insert('risk_reviews', { id: `${id}:r`, proposal_id: id, stage: 'proposed', passed: 0, checks_json: '[]', limits_json: '{}', portfolio_json: '{}', created_at: `${day}T21:42:00Z` });
    files.push(await reportToPassOn(bindings.DB, r));
  }
  /** Every range that somebody with all ten files and the public close of each proposal's day has for a later close. */
  const ranges = new Map<string, Set<string>>(), told = /up 4% or more|down 4% or more|up 2% to 4%|down 2% to 4%|within 2%/;
  for (const file of files) for (const part of file.split('### ').slice(1).filter(p => p.includes('Buy TENS'))) {
    const from = part.slice(0, 10), said = /What the price did after: (.*)/.exec(part)![1]!, band = told.exec(said)?.[0], by = /by (\d{4}-\d\d-\d\d)$/.exec(said)?.[1];
    if (from !== dayOf(0)) expect(said).toBe(`see its first proposal, of ${dayOf(0)}`); // and neither right nor wrong
    else if (by !== undefined) ranges.set(by, (ranges.get(by) ?? new Set()).add(`${from} ${band}`));
  }
  expect([...ranges.keys()]).toEqual(Array.from({ length: LAST - 1 }, (_, k) => dayOf(k + 1)));
  expect([...ranges.values()].map(r => [...r])).toEqual(Array(LAST - 1).fill([expect.stringMatching(new RegExp(`^${dayOf(0)} (?:${told.source})$`))]));
  // Nor does the distance to an average stand in any of them, which moves too little from one evening to the next.
  for (const file of files) { expect(file).toContain('revenue up 31%, above a rising 200-day average.'); expect(file).not.toMatch(/% above/); }
});

test('an evening under other settings is in no figure of the three reports, and is named in each; a name it proposed gets no second range', async () => {
  const add = async (day: string, kind: { rules_hash?: string; prompt_version?: string }, symbol: string, cost: number): Promise<Run> => {
    const r: Run = { ...run, runId: `daily-${me}-${day}`, londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession: day, coinSession: day }, id = `${r.runId}:${symbol}`, at = `${day}T21:40:00Z`;
    await b.insert('runs', { id: r.runId, account_id: me, london_date: day, us_session_date: day, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: at, ...kind });
    await b.insert('publications', { id: r.runId, account_id: me, london_date: day, attempt: '1', note: 'x', created_at: at });
    await b.insert('calls', { id, run_id: r.runId, account_id: me, symbol, action: 'buy', weight_bps: 400, reason: 'x', held: 0, opened: 0, created_at: at });
    await b.insert('proposals', { id, run_id: r.runId, account_id: me, call_id: id, symbol, side: 'buy', weight_bps: 400, qty: '1', order_type: 'limit', limit_price: '500', stop_price: '300', max_cost_cents: 1, reference_price: '400', initial_status: 'blocked', mode: 'dry', created_at: at });
    await b.insert('risk_reviews', { id: `${id}:r`, proposal_id: id, stage: 'proposed', passed: 0, checks_json: '[]', limits_json: '{}', portfolio_json: JSON.stringify({ reasons: [`Because of ${day}.`] }), created_at: at });
    await b.insert('agent_calls', { id, run_id: r.runId, symbol, agent: 'sentiment', model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'ok', cost_micro_usd: cost, created_at: at });
    await b.insert('rejected_actions', { id, run_id: r.runId, symbol, action: 'buy', reason: `Refused on ${day}`, created_at: at });
    for (const s of ['OLD', 'NEW']) await b.insert('bars_daily', { symbol: s, session_date: day, open: '400', high: '400', low: '400', close: String(400 + Number(day.slice(-1)) * 5), volume: '1', price_source: 'sip', fetched_at: `${day}T21:21:00.000Z` });
    return r;
  };
  await add('2027-01-04', { rules_hash: 'other' }, 'OLD', 1_000_000); await add('2027-01-05', { prompt_version: 'other' }, 'OLD', 2_000_000);
  await add('2027-01-06', {}, 'OLD', 30_000); await add('2027-01-07', {}, 'NEW', 40_000);
  const last = await add('2027-01-08', {}, 'NEW', 50_000), texts = [await practiceReport(bindings.DB, last), await reportToPassOn(bindings.DB, last), await phase4Report(env(), last)];
  for (const text of texts) {
    expect(text).toContain("Not counted anywhere below: 2 evenings under other rules, limits, models or prompts than tonight's (2027-01-04, 2027-01-05).");
    expect(text).toContain('$0.1200'); // three evenings, and the one that `beforeEach` began, which cost nothing
    expect(text).toContain('| 2027-01-06 |');
    for (const not of ['| 2027-01-04 |', '| 2027-01-05 |', 'Refused on 2027-01-04', 'Because of 2027-01-04', '### 2027-01-05', '**2027-01-05**']) expect(text).not.toContain(not);
  }
  expect(texts[0]).toContain('Proposals below: 3.'); expect(texts[2]).toContain('- Proposals: 3. The limits passed 0 and blocked 3. Another 3 decisions');
  const part = (title: string): string => texts[1]!.split('### ').find(p => p.startsWith(title))!;
  expect(part('2027-01-06: Buy OLD')).toContain("What the price did after: not said here, because it was first proposed on 2027-01-04, an evening that isn't counted");
  expect(part('2027-01-07: Buy NEW')).toContain('What the price did after: within 2%');
  expect(part('2027-01-08: Buy NEW')).toContain('see its first proposal, of 2027-01-07');
  // The older evening's own report is about its own kind.
  const old = await practiceReport(bindings.DB, { ...last, runId: `daily-${me}-2027-01-04` });
  expect(old).toContain('Proposals below: 1.'); expect(old).toContain('Not counted anywhere below: 5 evenings');
});

test('days without a US session are said, and nothing when there were none', async () => {
  const both = async (): Promise<string[]> => [await practiceReport(bindings.DB, run), await reportToPassOn(bindings.DB, run), await phase4Report(env(), run)];
  for (const text of await both()) expect(text).not.toContain('The US market was closed');
  await b.insert('runs', { id: `daily-${me}-2026-12-27`, account_id: me, london_date: '2026-12-27', us_session_date: null, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-27T21:15:00Z' });
  for (const text of await both()) expect(text).toContain('The US market was closed on 1 of these 2 days (2026-12-27): no share could be bought then, only coins.');
});

test('the names that were pinned are said, and from which evening on they were others', async () => {
  const said = async (r: Run): Promise<string> => /Pinned names always.*/.exec(await practiceReport(bindings.DB, r))![0];
  expect(await said(run)).toBe('Pinned names always go before the manager. They were the same on all these evenings: none.');
  // As the watchlist writes it: what stood before the change, and the list as it is now.
  const pin = async (at: string, before: string[], now: string[]): Promise<void> => {
    await b.insert('owner_actions', { id: `${me}-${at}`, account_id: me, action: 'pin', subject_id: 'x', shown_json: JSON.stringify({ before }), created_at: at });
    await db.prepare('DELETE FROM watchlist_items WHERE account_id = ?').bind(me).run();
    for (const [k, symbol] of now.entries()) await b.insert('watchlist_items', { account_id: me, slot: k + 1, symbol, updated_at: at });
  };
  await begin('2026-12-30', '2026-12-30'); await pin('2026-12-31T10:00:00Z', [], ['ZED', 'NOVA']);
  await begin('2026-12-31', '2026-12-31'); await pin('2027-01-01T10:00:00Z', ['ZED', 'NOVA'], ['NOVA', 'ZED']);
  const last = await begin('2027-01-01', '2027-01-01');
  expect(await said(last)).toBe('Pinned names always go before the manager. They changed between these evenings. From 2026-12-29: none. From 2026-12-31: NOVA, ZED.');
  expect(await phase4Report(env(), last)).toContain('From 2026-12-31: NOVA, ZED.');
  expect(await reportToPassOn(bindings.DB, last)).not.toContain('Pinned names'); // what the Owner watches is for the Owner
});

test('how far a price went, in bands: both sides of each edge, on the exact prices, for a share and a coin', () => {
  const said = (now: string, side = 'buy', coin = false): string => inBands(d('100'), d(now), side, coin);
  expect(['104', '103.999999999', '102', '101.999999999', '100', '98.000000001', '98', '96.000000001', '96'].map(p => said(p))).toEqual([
    'up 4% or more, so right so far', 'up 2% to 4%, so right so far', 'up 2% to 4%, so right so far', 'within 2%, so wrong so far', 'within 2%, so wrong so far', 'within 2%, so wrong so far', 'down 2% to 4%, so wrong so far', 'down 2% to 4%, so wrong so far', 'down 4% or more, so wrong so far']);
  expect([said('103.99', 'buy', true), said('104', 'buy', true), said('97', 'sell'), said('103', 'sell')]).toEqual(['up 2% to 4%, so wrong so far', 'up 4% or more, so right so far', 'down 2% to 4%, so right so far', 'up 2% to 4%, so wrong so far']);
});

test('a text is quoted there only when each of its figures is of a known kind', () => {
  for (const fine of ['Strong \u00b7 8.2/10', '70% bullish', 'no bar for 2026-12-29: AAA, BBB and 12 more', '3 bad rows; 2 rows not stored', 'New 10-Q filed', 'free cash flow \u221212.5%', 'operating margin 22.4%', 'AAA splits on 5 Jan.', '294 of 300 researched; the call failed for 6']) expect(withoutPrices(fine)).toBe(fine);
  expect(withoutPrices('3.42% above its 50-day average')).toBe('above its 50-day average');
  // What a company told the SEC, or a headline said, is one sentence, whatever the cause; so is a reading that is missing.
  for (const why of ['No buy before 9 Jan: on 2 Jan the company told the SEC of its bankruptcy or receivership.', EVENTS_NOT_READ, 'A headline of today is grave.']) expect(withoutPrices(why)).toBe('Not to be bought for now');
  // A whole number passes with the words of a count. Only our own code writes them, always behind something it has counted: no text puts a price there.
  for (const count of ['417 blocked', 'no sheet for 417', 'below the 200-day average']) expect(withoutPrices(count)).toBe(count);
  expect(withoutPrices('AAA moved 37% in a day and no listed split explains it.')).toBe('AAA moved far in a day and no listed split explains it.');
  expect(withoutPrices(saleWarning({ symbol: 'AAA', day: '2027-01-05', pct: -37 }))).toMatch(/^AAA fell far on Tuesday, 5 Jan[^%]*$/);
  for (const not of ['at 417.93', '417', '$5', '8.2/100', '417.9/10', '1417.5%', 'item 417.93', '417.93 blocked', '417.30 Dec', 'no sheet for 417.93', 'closed 3.42% higher', 'The price up 12% in 7 days', 'Rose 3.42% on Monday', 'dividend yield 2.31%', 'fell 3.4% and 12% since', '\u0664\u0661\u0667', '\u00a3x']) expect(withoutPrices(not)).toMatch(/^left out here/);
  expect(reasonWithoutPrices('Two of three checks agree: revenue up 31%, 12% above a rising 200-day average.')).toBe('Two of three checks agree: revenue up 31%, above a rising 200-day average.');
  expect(reasonWithoutPrices('Two of three checks agree: $2.3 billion more cash than debt, 12.4% above a rising 200-day average.')).toBe('Two of three checks agree: above a rising 200-day average, and a figure that is left out here.');
  expect(reasonWithoutPrices('Two of three checks agree: $2.3 billion more cash than debt, 70% bullish in the news.')).toBe('Two of three checks agree: 70% bullish in the news, and a figure that is left out here.');
  expect(reasonWithoutPrices('Bought at 417.93: good.')).toMatch(/^left out here/);
});

test('the decision to work without news is one sentence for the whole report, and none when every evening used it', () => {
  expect(withoutNews(0, 4)).toEqual([]);
  expect([withoutNews(1, 1)[0], withoutNews(3, 3)[0], withoutNews(1, 3)[0]].map(t => /it was no check on (.*?)\./.exec(t!)![1])).toEqual(['this evening', 'any of these 3 evenings', '1 of these 3 evenings']);
});

test('the news that did not count, in the report\'s words, from the note as the step writes it (ADR-023)', () => {
  const line = (n: NewsCounted, ok = 1): string[] => newsLine({ ok, note: `no data: a; ${wordsOf(n)}; and more` });
  const some = { of: 10, left: 9, sources: [{ name: 'feed.example', count: 7 }, { name: 'no source', count: 2 }], short: 2 };
  expect(line(some)).toEqual(['- News: 9 of 10 stories did not count, because the source is not on the list (feed.example 7, no source 2). Because of it 2 names had too few left.']);
  expect(line({ ...some, left: 10, short: 0 })).toEqual(['- News: 10 of 10 stories did not count, because the source is not on the list (feed.example 7, no source 2 among others).']);
  expect(line({ of: 10, left: 0, sources: [], short: 0 })).toEqual(['- News: every one of 10 stories came from a source on the list.']);
  expect(line({ of: 0, left: 0, sources: [], short: 0 })).toEqual(['- News: there were no stories.']);
  // The Owner's decision to work without news is said, and no count beside it: a feed's name in it would only raise the question again.
  for (const ok of [0, 1]) expect(newsLine({ ok, note: `no data: a; ${NEWS_NOT_USED}; ${wordsOf(some)}` })).toEqual(["- News isn't used: no source on your list."]);
  expect([newsLine(undefined), newsLine({ ok: 1, note: null }), newsLine({ ok: 1, note: 'something else' })]).toEqual(Array(3).fill(['- News: not known.']));
  expect(line(some, 0)).toEqual([]); // its whole note stands below already
});

test('the Phase 4 report: written whole after each evening, with what the limits said, each agent\'s cost, what would have been held, the replay beside other limits, and a place for the build', async () => {
  const report = async (day: string): Promise<string> => (await (await bindings.RAW.get(`reports/phase-4/${day}.md`))!.text());
  await evening();
  const first = await report(DAY);
  for (const part of ['Evenings before this one: 0.', 'Proposals: 1. The limits passed 1 and blocked 0.', 'cannot be said yet: none has had a session after it', 'without any AI: not run yet', 'No replay has been run yet.', '_To be written by hand before this is sent._', 'Nothing was blocked.']) expect(first).toContain(part);

  // Two sessions later: NOVA opened inside its limit and closed 5% up, and so did the fund. The day between has a close of its own.
  for (const [day, close] of [['2026-12-30', '430'], ['2026-12-31', '441']] as const) for (const symbol of ['NOVA', 'SPY']) await b.insert('bars_daily', { symbol, session_date: day, open: '420', high: '441', low: '420', close, volume: '1', price_source: 'sip', fetched_at: `${day}T21:21:00.000Z` });
  await b.insert('bars_daily', { symbol: 'SPY', session_date: DAY, open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-29T21:21:00.000Z' });
  await b.insert('agent_calls', { id: `y-${me}`, run_id: run.runId, symbol: 'NOVA', agent: 'sentiment', model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'rejected', reject_reason: 'x', cost_micro_usd: 1500, created_at: NOW });
  const call = (await all<{ id: string }>('SELECT id FROM calls WHERE account_id = ?', me))[0]!.id;
  await b.insert('proposals', { id: `no-${me}`, run_id: run.runId, account_id: me, call_id: call, symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', limit_price: '421', stop_price: '386', max_cost_cents: 42100, reference_price: '420', initial_status: 'blocked', mode: 'dry', created_at: NOW });
  const failed = [{ key: 'daily_loss', label: 'Daily loss', ok: false, value: 'x', title: 'Daily loss not known', text: 'y' }];
  await b.insert('risk_reviews', { id: `no-${me}:r`, proposal_id: `no-${me}`, stage: 'proposed', passed: 0, checks_json: JSON.stringify(failed), limits_json: '{}', portfolio_json: '{"reasons":["The price is too old."]}', created_at: NOW });
  const row = (setting: number, current: boolean) => ({ setting, current, sinceStartBps: String(setting), maxDrawdownBps: String(-3 * setting), trades: 40, stopsHit: 7, buysStoppedDays: 3 });
  await bindings.RAW.put('reports/replay/r1.json', JSON.stringify({
    from: '2025-12-01', to: '2026-12-28', sessions: 270, coverage: { judgedPct: 98, usable: true }, result: { sinceStartBps: '1234', maxDrawdownBps: '-800' }, benchmark: { sinceStartBps: '1500', maxDrawdownBps: '-950' },
    dailyLossLimits: [row(200, true), row(300, false), row(400, false)], stopLosses: [row(800, true)], stopWaits: [row(0, true)], notes: ['The AI agents are not replayed.'],
  }));
  // An older replay, and a newer one that failed: neither is told.
  await bindings.RAW.put('reports/replay/r0.json', '{"from":"the older one"}');
  await b.insert('job_runs', { id: `replay-old-${me}`, run_id: 'replay', step: 'replay', started_at: NOW, ok: 1, note: 'report: reports/replay/r0.json; sessions: 270', created_at: NOW });
  await b.insert('job_runs', { id: `replay-${me}`, run_id: 'replay', step: 'replay', started_at: NOW, ok: 1, note: 'report: reports/replay/r1.json; sessions: 270', created_at: NOW });
  await b.insert('job_runs', { id: `replay-failed-${me}`, run_id: 'replay', step: 'replay', started_at: NOW, ok: 0, note: 'report: reports/replay/r0.json', created_at: NOW });
  // A close that came after the evening's own moment is not in its report.
  await b.insert('bars_daily', { symbol: 'NOVA', session_date: '2026-12-31', open: '9', high: '9', low: '9', close: '9', volume: '1', price_source: 'sip', fetched_at: '2026-12-31T21:50:00.000Z' });
  run = await begin('2026-12-31', '2026-12-30');
  for (const [k, outcome, cost] of [[1, 'ok', 700], [2, 'error', null], [3, 'error', null]] as const) await b.insert('agent_calls', { id: `z${k}-${me}`, run_id: run.runId, symbol: 'NOVA', agent: 'sentiment', model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome, cost_micro_usd: cost, created_at: NOW });
  vi.setSystemTime(new Date('2026-12-31T21:42:00Z'));
  expect(await evening()).toMatchObject({ report: { items: 3 } });
  const text = await report('2026-12-31'), [p] = await all<{ qty: string }>("SELECT qty FROM proposals WHERE account_id = ? AND initial_status <> 'blocked'", me);
  // By hand: bought at $420.00 at the opening of the 30th and worth $441.00 on the 31st, less 5 basis points of what it cost, rounded up.
  const qty = Number(p!.qty), cost = Math.ceil(qty * 42_000 - 1e-6), worth = 10_000_000 - cost - Math.ceil((cost * 5) / 10_000) + Math.round(qty * 44_100);
  const shown = `$${(worth / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })}`;
  for (const part of ['The limits passed 1 and blocked 1.', '- Daily loss not known: 1', '- The price is too old: 1', `Starting with $100,000.00 at the close of 2026-12-29: ${shown} at the close of 2026-12-31, +0.20%, after $2.00 for the cost of trading. 4% of the money was in names at the end`, 'In SPY: +5.00%',
    '| 2026-12-29 | NOVA | still held | $420.00 | $441.00 |', '| Agent | Paid calls | Answers dropped | Calls that failed | Cost | Most in one evening |', '| sentiment | 2 | 1 | 2 | $0.0022 | $0.0015 |', '| 2% (the rule today) | +2.00% | -6.00% | 40 | 7 | 3 |', '| 3% | +3.00% | -9.00% |', '| 4% | +4.00% | -12.00% |', 'which pays no cost: +5.00%.',
    'Result +12.34% with a largest fall of -8.00%; buy and hold +15.00% with -9.50%.', '- The AI agents are not replayed.', '### The proposals', '#### 2026-12-29: Buy NOVA', '- Failed before that: The price is too old.']) expect(text).toContain(part);
  expect(text).not.toMatch(/undefined|null|NaN|\[object/);
  expect(text.match(/^\| 2026-12-29 \| NOVA \|/gm)).toHaveLength(1); // the blocked one was never bought
  expect([...text.matchAll(/^## (.*)$/gm)].map(m => m[1])).toEqual(['In short', 'What the Owner should know before a yes', 'What the limits said', 'What each agent cost', 'If every proposal that passed had been bought', 'If stories told together counted for less', 'The replay of the past', 'The practice evenings, up to 2026-12-31']);
});

test('the Phase 4 report: a coin proposed at a weekend is bought the day after, one of the evening before is too new to say, and a replay on too few prices says so', async () => {
  const coin = async (day: string, session: string | null, symbol: string): Promise<void> => {
    const id = `daily-${me}-${day}`;
    if (day !== DAY) await b.insert('runs', { id, account_id: me, london_date: day, us_session_date: session, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: `${day}T21:15:00Z` });
    await b.insert('publications', { id, account_id: me, london_date: day, attempt: '1', note: 'x', created_at: `${day}T21:40:00Z` });
    const own = `${id}:${symbol}`;
    await b.insert('calls', { id: own, run_id: id, account_id: me, symbol, action: 'buy', weight_bps: 400, reason: 'x', held: 0, opened: 1, created_at: `${day}T21:40:00Z` });
    await b.insert('proposals', { id: own, run_id: id, account_id: me, call_id: own, symbol, side: 'buy', qty: '1', order_type: 'limit', limit_price: '101', stop_price: '92', max_cost_cents: 10100, reference_price: '100', initial_status: 'awaiting_approval', mode: 'dry', created_at: `${day}T21:40:00Z` });
    await b.insert('risk_reviews', { id: `${own}:r`, proposal_id: own, stage: 'proposed', passed: 1, checks_json: '[]', limits_json: '{}', portfolio_json: '{}', created_at: `${day}T21:40:00Z` });
  };
  const bar = (symbol: string, day: string, at: string, fetched: string) => b.insert('bars_daily', { symbol, session_date: day, open: at, high: at, low: at, close: at, volume: '1', price_source: symbol.includes('/') ? 'alpaca' : 'sip', fetched_at: fetched });
  const report = async (day: string, session: string): Promise<string> => phase4Report(env(), { runId: `daily-${me}-${day}`, accountId: me, londonDate: day, asOf: `${day}T21:40:00.000Z`, usSession: session, coinSession: session, universeVersion: 'v1' });
  await coin('2026-12-26', null, 'COIN/USD'); // a Saturday, so its day is Sunday
  await coin('2026-12-28', '2026-12-28', 'COIN/USD');
  await b.insert('universe_members', { id: 'ZED/USD', universe_version: 'v1', symbol: 'ZED/USD', name: 'Zed', asset_class: 'crypto', grp: 'crypto', rank: 1, qty_step: '0.001', price_step: '0.01', valid_from: '2026-12-01' });
  await coin(DAY, DAY, 'ZED/USD'); // its order is for the 30th, a day that is not over
  for (const [day, next, at] of [['2026-12-27', '2026-12-28', '100'], ['2026-12-28', DAY, '101'], [DAY, '2026-12-30', '110']] as const) await bar('COIN/USD', day, at, `${next}T00:20:00.000Z`);
  for (const day of ['2026-12-28', DAY, '2026-12-30']) await bar('SPY', day, '500', `${day}T21:21:00.000Z`);
  await bindings.RAW.put('reports/replay/few.json', JSON.stringify({ from: 'x', to: 'y', sessions: 2, coverage: { judgedPct: 60, usable: false }, result: { sinceStartBps: '1', maxDrawdownBps: '1' }, benchmark: { sinceStartBps: '1', maxDrawdownBps: '1' }, dailyLossLimits: [], stopLosses: [], stopWaits: [], notes: [] }));
  await b.insert('job_runs', { id: `few-${me}`, run_id: 'replay', step: 'replay', started_at: NOW, ok: 1, note: 'report: reports/replay/few.json; sessions: 2', created_at: NOW });
  await begin('2026-12-30', '2026-12-30');
  const text = await report('2026-12-30', '2026-12-30');
  // Bought on Sunday at $100.00 and worth $110.00, less 25 basis points of what it cost.
  for (const part of ['| 2026-12-26 | COIN/USD | still held | $100.00 | $110.00 |', '| 2026-12-28 | COIN/USD | held already, so not bought again |', '| 2026-12-29 | ZED/USD | too new to say |', '$100,000.00 at the close of 2026-12-28: $100,009.75 at the close of 2026-12-30',
    'Coins proposed from 2026-12-26 on, before that close, are in it from the opening they were bought at.', 'for buy and hold, on too few prices to be used.', '60% of the universe could be judged. That is too little: no figure of this part may be used.']) expect(text).toContain(part);
});

test('the Phase 4 report: a row that begins on a Saturday is measured from the first US close on, and buy and hold has shares and coins alike', async () => {
  const day = (k: number): string => new Date(Date.parse('2027-01-02') + k * 86_400_000).toISOString().slice(0, 10), SAT = day(0), MON = day(2), WED = day(4);
  for (const [symbol, coin] of [['SHR', false], ['CON/USD', true]] as const) {
    await b.insert('universe_members', { id: `row-${symbol}`, universe_version: 'row', symbol, name: symbol, asset_class: coin ? 'crypto' : 'us_equity', grp: coin ? 'crypto' : 'us', rank: 1, qty_step: '0.001', price_step: coin ? '0.01' : null, valid_from: SAT });
    // The coin doubles before Monday's close and then stands; the share has no price at the weekend and gains a tenth after Monday.
    for (let k = coin ? 0 : 2; k <= 4; k++) { const at = coin ? (k < 2 ? '50' : '100') : k < 3 ? '100' : '110'; await b.insert('bars_daily', { symbol, session_date: day(k), open: at, high: at, low: at, close: at, volume: '1', price_source: coin ? 'alpaca' : 'sip', fetched_at: coin ? `${day(k + 1)}T00:20:00.000Z` : `${day(k)}T21:21:00.000Z` }); }
  }
  for (const k of [2, 3, 4]) await b.insert('bars_daily', { symbol: 'SPY', session_date: day(k), open: '500', high: '500', low: '500', close: '500', volume: '1', price_source: 'sip', fetched_at: `${day(k)}T21:21:00.000Z` });
  for (let k = 0; k <= 4; k++) {
    const id = `daily-${me}-${day(k)}`;
    await b.insert('runs', { id, account_id: me, london_date: day(k), us_session_date: k < 2 ? null : day(k), universe_version: 'row', rules_hash: 'h', prompt_version: 'p', created_at: `${day(k)}T21:15:00Z` });
    await b.insert('publications', { id, account_id: me, london_date: day(k), attempt: '1', note: 'x', created_at: `${day(k)}T21:40:00Z` });
  }
  const text = await phase4Report(env(), { runId: `daily-${me}-${WED}`, accountId: me, londonDate: WED, asOf: `${WED}T21:40:00.000Z`, usSession: WED, coinSession: day(3), universeVersion: 'row' });
  // Half in each at Monday's close: the share's tenth is a twentieth of the whole. Coins alone would be 0%, and from Saturday on +100%.
  expect(text).toContain(`at the close of ${MON}: $100,000.00 at the close of ${WED}`);
  expect(text).toMatch(/buy and hold \+5\.00%/);
});

test.each([['a split is near', [{ exDate: '2026-12-30', factor: 2, kind: 'forward_split' }]], ['the list of splits could not be read', null]] as const)('no buy when %s, as on a real evening', async (_, splits) => {
  expect(await evening(listed(splits && [...splits]))).toMatchObject({ publish: { note: '0 waiting for approval; 0 blocked' } });
  expect(await made()).toEqual([]);
  expect(await all("SELECT symbol, action FROM rejected_actions WHERE run_id = ? AND lower(reason) LIKE '%split%'", run.runId)).toEqual([{ symbol: 'NOVA', action: 'buy' }]);
});

test('INT-071: a practice evening reads none of the official notices: it is the same when their table is not there', async () => {
  await db.exec('DROP TABLE intel_notices');
  expect(await evening()).toMatchObject({ manager: { whole: true }, publish: { whole: true, note: '1 waiting for approval; 0 blocked' } });
  expect(await made()).toHaveLength(1);
});
test('INT-077: a practice evening reads none of the newsroom\'s tables and makes none of its calls: it is the same when they are not there', async () => {
  for (const { name } of await all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'intel\\_news\\_%' ESCAPE '\\'")) await db.exec(`DROP TABLE ${name}`);
  expect(await evening()).toMatchObject({ manager: { whole: true }, publish: { whole: true, note: '1 waiting for approval; 0 blocked' } });
  expect(await made()).toHaveLength(1);
  expect(await all("SELECT id FROM ai_spend WHERE id LIKE 'intel:newsroom:%'")).toEqual([]);
});
