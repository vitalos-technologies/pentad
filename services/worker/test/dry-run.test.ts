// The evenings before a broker is connected (docs/50-phases.md, Phase 4): they publish on a pretend account, and nothing of it can
// become an order or be taken for the account's value, on the day the real one is connected or later.
import { env as bindings } from 'cloudflare:workers';
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import trading from '../../../config/trading.json';
import { breaches, type StoredProposal } from '../../../scripts/breaches.mjs';
import { fakeModel } from '../src/agents/fake-model.ts';
import { approve, confirm } from '../src/broker/decide.ts';
import { turnOn } from '../src/broker/switch.ts';
import type { App, Env } from '../src/env.ts';
import type { Run } from '../src/pipeline/run.ts';
import { proposals } from '../src/routes/proposals.ts';
import { dryRunSteps, isDryRun } from '../src/run/dry-run.ts';
import { rules } from './agents/sheets.ts';
import { all, bench, db, type Bench } from './broker/bench.ts';
import { d } from './broker/market.ts';
import { makeEnv } from './helpers.ts';

const NOW = '2026-12-29T21:42:00Z', DAY = '2026-12-29';
const PRODUCTION = { APP_ENV: 'production', BROKER: 'fake', DATA_SOURCE: 'live', TRADING_MODE: 'paper' } as const;
const env = (over: Partial<Env> = {}): Env => ({ ...makeEnv({ ...PRODUCTION, ...over }), DB: db, RAW: bindings.RAW });
const deps = () => ({ model: fakeModel(), models: { research: 'claude-haiku-5-5', manager: 'claude-sonnet-5-6' }, rules, clock: { now: () => 0, sleep: async () => {} } });

let b: Bench, run: Run;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(NOW) });
  await db.batch(['bars_daily', 'accounts'].map(t => db.prepare(`DELETE FROM ${t}`)));
  b = await bench(NOW);
  await b.insert('accounts', { id: b.account, owner_email: 'owner@example.invalid', created_at: '2026-12-01T00:00:00Z' });
  run = { runId: `run-${b.account}`, accountId: b.account, londonDate: DAY, asOf: '2026-12-29T21:40:00.000Z', usSession: DAY, coinSession: '2026-12-28', universeVersion: 'v1' };
  for (let k = 0; k < 7; k++) await b.insert('bars_daily', { symbol: 'NOVA', session_date: `2026-12-${29 - k}`, open: '420', high: '420', low: '420', close: '420', volume: '1', price_source: 'sip', fetched_at: '2026-12-29T21:21:00.000Z' });
  for (const [check, over] of [['fundamentals', { score: 8, text: 'Revenue is growing.' }], ['sentiment', { bullish_pct: 70, text: 'Bulls see demand.' }], ['technicals', { above_200d_pct: '12', text: '12% above the 200-day average.' }]] as const) {
    const id = `${run.runId}:NOVA:${check}`;
    if (check !== 'technicals') await b.insert('agent_calls', { id, run_id: run.runId, symbol: 'NOVA', agent: check, model: 'm', prompt_version: 'v1', sheet_hash: 'h', outcome: 'ok', created_at: NOW });
    await b.insert('verdicts', { id, run_id: run.runId, symbol: 'NOVA', check_name: check, signal: '+', label: 'Good', agent_call_id: check === 'technicals' ? null : id, created_at: NOW, ...over });
  }
});
afterEach(() => { vi.useRealTimers(); });
const evening = async (): Promise<Record<string, unknown>> => { const out: Record<string, unknown> = {}; for (const { name, work } of dryRunSteps(env(), deps)) out[name] = await work(run, [], 1); return out; };
const made = () => all<StoredProposal & { id: string; mode: string }>(`SELECT p.id, p.mode, p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.reference_price, p.initial_status AS status, (SELECT c.eligible FROM candidates c WHERE c.run_id = p.run_id AND c.symbol = p.symbol) AS eligible,
  v.checks_json AS checks, v.limits_json AS limits, v.portfolio_json AS portfolio FROM proposals p LEFT JOIN risk_reviews v ON v.proposal_id = p.id WHERE p.account_id = ?`, b.account);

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
  const count = async () => (await Promise.all(['equity_snapshots', 'value_lines', 'loss_days', 'orders', 'fills'].map(t => all(`SELECT COUNT(*) AS n FROM ${t} WHERE ${t === 'fills' ? '1 = ?' : 'account_id = ?'}`, t === 'fills' ? 1 : b.account)))).flat();
  const before = await count();
  await evening();
  expect(await count()).toEqual(before);
  expect(dryRunSteps(env(), deps).map(s => s.name)).toEqual(['candidates', 'manager', 'publish']);
});

test('on the day a real broker is connected a dry proposal is approved by nobody, and the database makes no order of it', async () => {
  await evening();
  const [p] = await made(), shown = { qty: d(p!.qty), limitPrice: d(p!.limit_price!), stopPrice: d(p!.stop_price!), maxCostCents: null };
  // The bench's desk is a connected broker with everything in order; its own proposal goes through (chain.test.ts).
  expect(JSON.stringify(await approve(b.desk, p!.id), (_, v: unknown) => (typeof v === 'bigint' ? String(v) : v))).toContain('"ok":false');
  expect(await confirm(b.desk, p!.id, shown)).toHaveProperty('refused');
  await b.insert('proposal_events', { id: `${p!.id}:a`, proposal_id: p!.id, status: 'approved', note: null, created_at: NOW });
  await b.insert('proposal_events', { id: `${p!.id}:c`, proposal_id: p!.id, status: 'confirmed', note: null, created_at: NOW });
  for (const mode of ['paper', 'live', 'dry']) await expect(b.insert('orders', {
    id: `o-${mode}`, account_id: b.account, proposal_id: p!.id, parent_order_id: null, client_order_id: `o-${mode}-${p!.id}`, broker: 'alpaca', mode, symbol: 'NOVA', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day',
    qty: p!.qty, limit_price: p!.limit_price, stop_price: p!.stop_price, max_cost_cents: (await all<{ c: number }>('SELECT max_cost_cents AS c FROM proposals WHERE id = ?', p!.id))[0]!.c, created_at: NOW,
  }), mode).rejects.toThrow();
  expect(await all('SELECT 1 FROM orders WHERE account_id = ?', b.account)).toEqual([]);
});

test('the Proposals screen has none of them', async () => {
  await evening();
  const app = new Hono<App>().get('/p', proposals(() => null));
  expect(await (await app.request('/p', {}, env())).json()).toMatchObject({ waiting: [], blocked: [] });
});

test('the kill switch counts here too', async () => {
  await turnOn(db, b.account, 'owner', 'by hand', NOW);
  expect(await evening()).toMatchObject({ publish: { note: expect.stringContaining('trading is stopped') } });
  expect(await made()).toEqual([]);
});
