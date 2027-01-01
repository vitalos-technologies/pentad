// An order's whole way as one chain: the evening's publish step, the real approve and confirm routes, the fake broker, the
// watcher and the stop. Each part has its own tests; these hold the joints between them (RSK-002, RSK-003, BRK-010, RSK-030).
import { Hono } from 'hono';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { ManagerDecision } from '@pentad/core/manager';
import { ApproveResult, ConfirmResult } from '@pentad/shared/schemas/changes';
import type { App } from '../../src/env.ts';
import { idempotent } from '../../src/idempotency.ts';
import { publishStep } from '../../src/pipeline/publish.ts';
import { proposalChanges } from '../../src/routes/proposal-changes.ts';
import { readGateState } from '../../src/broker/state.ts';
import { tick } from '../../src/broker/watch.ts';
import { ask, makeEnv, newsRead, serveKeys } from '../helpers.ts';
import { withoutCause } from '../causes.ts';
import { ownPhone, tapping } from '../passkeys.ts';
import { all, bench, db, type Bench } from './bench.ts';

const ORIGIN = 'https://pentad-preview.example.workers.dev';
beforeEach(async () => { serveKeys(); await db.batch([db.prepare('DELETE FROM idempotency_keys'), db.prepare('DELETE FROM bars_daily')]); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

interface Row { id: string; symbol: string; weight_bps: number; qty: string; limit_price: string; stop_price: string; max_cost_cents: number }
interface Figures { qty: string; limit_price: string; stop_price: string; max_cost_cents: number }
const figures = ({ qty, limit_price, stop_price, max_cost_cents }: Row): Figures => ({ qty, limit_price, stop_price, max_cost_cents });
const buy = (symbol: string, weight_pct = 4): ManagerDecision => ({ symbol, action: 'buy', weight_pct, reason: `Reason for ${symbol}.`, cited: [`${symbol}.T`] });
let keys = 0;

/** Tuesday 29 December: NOVA closed at $420, COIN/USD stands at $183.50, and the manager's answer is published at 21:42 UK. */
async function evening(decisions: ManagerDecision[]): Promise<{ b: Bench; proposals: Record<string, Row>; refused: string[]; at: (t: string) => void; post: (id: string, what: string, body?: unknown) => Promise<Response> }> {
  const now = '2026-12-29T21:42:00Z';
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) });
  const b = await bench(now), run = `run-${b.account}`, day = '2026-12-29';
  // A coin trades all night; the recorded one has a price only now and then.
  const { latest } = b.desk.prices;
  b.desk.prices = { latest: async names => new Map([...await latest(names)].map(([s, q]) => [s, s.includes('/') ? { ...q, at: b.clock.now } : q])) };
  for (const [symbol, close] of [['NOVA', '420'], ['COIN/USD', '183.5']] as const) {
    await b.insert('bars_daily', { symbol, session_date: day, open: close, high: close, low: close, close, volume: '1', price_source: 'sip', fetched_at: '2026-12-29T21:21:00.000Z' });
    await b.insert('candidates', { id: `${run}:${symbol}`, run_id: run, symbol, agree: 3, eligible: 1, score: 1, shortlisted: 1, created_at: now });
  }
  // Everything about the account is known here, and the test would fail on the first null.
  const state = await readGateState(b.desk, b.account);
  for (const [what, value] of Object.entries(state)) expect(value, what).not.toBeNull();
  await newsRead(b.desk.db, run);
  await publishStep(b.desk, { runId: run, accountId: b.account, londonDate: day, asOf: '2026-12-29T21:40:00.000Z', usSession: day, coinSession: '2026-12-28', universeVersion: 'v1' }, { answer: { decisions, refused: [] }, whyNoBuys: () => Promise.resolve(null) }, () => readGateState(b.desk, b.account));
  const rows = await all<Row>('SELECT * FROM proposals WHERE run_id = ?', run), refused = await all<{ symbol: string }>('SELECT symbol FROM rejected_actions WHERE run_id = ?', run);
  const app = new Hono<App>().use('*', async (c, next) => { c.set('tokenIssuedAt', new Date()); await next(); }).use('*', idempotent).route('/api/proposals', proposalChanges(() => b.desk));
  const post = tapping((path, body) => ask(`/api/proposals/${path}`, { app, method: 'POST', headers: { 'idempotency-key': `chain-${++keys}`.padEnd(16, 'x'), origin: ORIGIN }, body: JSON.stringify(body), env: makeEnv() }), () => ownPhone(db, makeEnv().RAW, b.account, ORIGIN));
  return {
    b, proposals: Object.fromEntries(rows.map(r => [r.symbol, r])), refused: refused.map(r => r.symbol),
    at: t => { b.clock.now = t; vi.setSystemTime(new Date(t)); },
    post: (id, what, body = {}) => post(`${encodeURIComponent(id)}/${what}`, body),
  };
}
const orders = (b: Bench): Promise<Record<string, unknown>[]> => all(`SELECT o.symbol, o.purpose, o.qty, o.limit_price, o.stop_price, s.status FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ? ORDER BY o.rowid`, b.account);
const code = async (r: Response): Promise<[number, string]> => [r.status, (await r.json<{ error: { code: string } }>()).error.code];

test.each([
  ['NOVA', '2026-12-29T21:46:00Z', ['2026-12-29T21:47:00Z', '2026-12-30T14:31:00Z', '2026-12-30T14:32:00Z'], 'stop'],
  ['COIN/USD', '2026-12-29T23:01:00Z', ['2026-12-29T23:02:00Z', '2026-12-29T23:03:00Z'], 'stop_limit'],
] as const)('%s: from the evening\'s proposal to a resting stop, with the stored figures all the way', async (symbol, tapped, rounds, type) => {
  const { b, proposals, at, post } = await evening([buy('NOVA'), buy('COIN/USD')]);
  const p = proposals[symbol]!;
  at(tapped);
  expect(ApproveResult.parse(await (await post(p.id, 'approve')).json())).toMatchObject({ approved: true, order: figures(p) });
  expect(ConfirmResult.parse(await (await post(p.id, 'confirm', figures(p))).json())).toMatchObject({ outcome: 'sent' });
  for (const t of rounds) { at(t); await tick(b.desk, b.account); }
  expect(await orders(b)).toMatchObject([{ symbol, purpose: 'entry', qty: p.qty, limit_price: p.limit_price, status: 'filled' }, { symbol, purpose: 'stop', qty: p.qty, status: 'accepted' }]);
  expect(await b.broker.openOrders()).toMatchObject([{ symbol, side: 'sell', type }]);
  // JRN-002: from the call to the stop, every row says what made it.
  const { lost, seen } = await withoutCause(db);
  expect([lost, ['calls', 'candidates', 'fills', 'order_events', 'orders', 'owner_actions', 'passkey_uses', 'proposal_events', 'proposals', 'publications', 'risk_reviews', 'runs'].filter(t => !seen.includes(t))]).toEqual([{}, []]);
});

test('only the approved proposal, on its own figures and in its own time, becomes an order', async () => {
  const { b, proposals, at, post } = await evening([buy('NOVA'), buy('COIN/USD')]);
  const p = proposals.NOVA!, own = figures(p);
  at('2026-12-29T21:46:00Z');
  expect(await code(await post(p.id, 'confirm', own))).toEqual([409, 'not_approved']);
  expect((await post(p.id, 'approve')).status).toBe(200);
  for (const change of [{ qty: '20' }, { limit_price: '1000' }, { stop_price: '1' }, { max_cost_cents: 9_999_999 }]) expect(await code(await post(p.id, 'confirm', { ...own, ...change })), Object.keys(change)[0]).toEqual([409, 'screen_differs']);
  expect(await code(await post(proposals['COIN/USD']!.id, 'confirm', own))).toEqual([409, 'not_approved']);
  at('2026-12-29T21:57:00Z'); // eleven minutes after the approval
  expect(await code(await post(p.id, 'confirm', own))).toEqual([409, 'approval_lapsed']);
  at('2026-12-30T21:16:00Z'); // the next evening
  expect(await code(await post(p.id, 'approve'))).toEqual([409, 'expired']);
  expect([await orders(b), await b.broker.openOrders()]).toEqual([[], []]);
});

test('taps at the same moment make one order', async () => {
  const { b, proposals, at, post } = await evening([buy('NOVA')]);
  const p = proposals.NOVA!;
  at('2026-12-29T21:46:00Z');
  await Promise.all([1, 2, 3].map(() => post(p.id, 'approve')));
  await Promise.all([1, 2, 3, 4, 5, 6].map(() => post(p.id, 'confirm', figures(p))));
  expect([(await orders(b)).length, (await b.broker.openOrders()).length]).toEqual([1, 1]);
});

test('whatever the manager asks for, its size and its names stay inside the rules', async () => {
  const { proposals, refused } = await evening([buy('NOVA', 90), buy('GONE')]);
  expect(Object.values(proposals).map(p => [p.symbol, p.weight_bps])).toEqual([['NOVA', 500]]);
  expect(refused).toEqual(['GONE']);
});
