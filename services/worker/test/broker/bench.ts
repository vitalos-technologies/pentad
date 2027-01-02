// A desk with a fake broker, a journal with one evening run, and a clock. Tuesday 29 December, 21:46 UK: the US market
// closed at 21:00, NOVA last traded at $420 and its proposal is the mockup's.
import { env } from 'cloudflare:workers';
import type { AssetClass } from '@pentad/core/indicators';
import { tradingRules } from '@pentad/core/rules';
import { costCents } from '@pentad/core/sizing';
import config from '../../../../config/trading.json';
import type { FakeBroker, FakeMarket } from '../../src/broker/fake.ts';
import type { Desk } from '../../src/broker/state.ts';
import { confirm as confirmWith, type Shown } from '../../src/broker/decide.ts';
import { filingsRead } from '../helpers.ts';
import { willing } from '../passkeys.ts';
import { at, d, market } from './market.ts';

export const EVENING = '2026-12-29T21:46:00Z', MORNING = '2026-12-30T15:00:00Z';
export const db = env.DB;
let accounts = 0;

const insert = async (table: string, row: Record<string, string | number | null>): Promise<void> => {
  await db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
};
export const all = async <T = Record<string, unknown>>(sql: string, ...values: unknown[]): Promise<T[]> => (await db.prepare(sql).bind(...values).all<T>()).results;

export interface Bench {
  desk: Desk; broker: FakeBroker; clock: { now: string }; account: string;
  propose(id: string, over?: Proposed): Promise<Shown>;
  insert: typeof insert;
  lossDay(date: string): Promise<void>;
}
export interface Proposed { symbol?: string; side?: 'buy' | 'sell'; assetClass?: AssetClass; qty?: string; limit?: string; stop?: string; reference?: string; status?: 'awaiting_approval' | 'blocked'; maxCostCents?: number; madeAt?: string }

/** Every bench is another account, so tests in one database do not see each other. */
export async function bench(start = EVENING, over: Partial<FakeMarket> = {}, member: { from: string; to: string | null } = { from: '2026-12-01', to: null }): Promise<Bench> {
  const account = `acc${++accounts}-${crypto.randomUUID()}`, run = `run-${account}`;
  const { broker, clock } = at(start, { name: account, ...over });
  const prices = market(over).prices;
  await insert('runs', { id: run, account_id: account, london_date: '2026-12-29', us_session_date: '2026-12-29', universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-29T21:15:00Z' });
  await insert('equity_snapshots', { id: `close-${account}`, account_id: account, taken_at: '2026-12-28T21:00:00Z', session_date: '2026-12-28', reason: 'close', value_cents: 10_000_000, cash_cents: 10_000_000, invested_cents: 0, positions_json: '[]', created_at: '2026-12-28T21:05:00Z' });
  for (const a of market(over).assets) {
    await db.prepare(`INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) SELECT ?1, 'v1', ?1, ?1, ?2, ?3, 1, '0.001', ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = ?1)`)
      .bind(a.symbol, a.assetClass, a.assetClass === 'crypto' ? 'crypto' : 'us', member.from, member.to).run();
    if (a.assetClass === 'us_equity') await filingsRead(db, a.symbol, new Date(Date.parse(start) - 3_600_000).toISOString());
  }
  const desk: Desk = {
    db, broker, brokerName: 'fake', rules: tradingRules(config), tradingMode: 'paper', runTimeLondon: config.run.RUN_TIME_LONDON, now: () => clock.now,
    splits: { of: async () => ({ readAt: clock.now, splits: [] }) }, filings: { of: async () => ({ files: '8-K', readAt: clock.now, filings: [] }) },
    sessions: { on: async day => { const its = market(over).sessions.find(s => s.open.startsWith(day)); return its ? { opensAt: its.open, closesAt: its.close } : null; } },
    prices: { latest: async symbols => new Map(symbols.flatMap(s => { const last = (prices[s] ?? []).filter(p => p.at <= clock.now).at(-1); return last ? [[s, last]] : []; })) },
  };
  const propose: Bench['propose'] = async (id, p = {}) => {
    const buy = (p.side ?? 'buy') === 'buy';
    const qty = p.qty ?? '9.895', limit = p.limit ?? '414', stop = p.stop ?? '379.6';
    const maxCostCents = buy ? (p.maxCostCents ?? Number(costCents(d(qty), d(limit)))) : null;
    // With its call, as an evening writes them. A name has one call in a run, so the same name again comes from a run of its own.
    const symbol = p.symbol ?? 'NOVA', again = await db.prepare('SELECT 1 AS found FROM calls WHERE run_id = ? AND symbol = ?').bind(run, symbol).first(), from = again ? `run-${id}` : run;
    if (again) await insert('runs', { id: from, account_id: account, london_date: '2026-12-29', us_session_date: '2026-12-29', kind: `of ${id}`, universe_version: 'v1', rules_hash: 'h', prompt_version: 'p', created_at: '2026-12-29T21:15:00Z' });
    await insert('calls', { id: `call-${id}`, run_id: from, account_id: account, symbol, action: p.side ?? 'buy', reason: 'r', held: buy ? 0 : 1, opened: 0, created_at: '2026-12-29T21:39:00Z' });
    await insert('proposals', {
      id, run_id: from, account_id: account, call_id: `call-${id}`, symbol, side: p.side ?? 'buy', weight_bps: 400, qty, order_type: buy ? 'limit' : 'market',
      limit_price: buy ? limit : null, stop_price: buy ? stop : null, max_cost_cents: maxCostCents, reference_price: p.reference ?? '412.6', initial_status: p.status ?? 'awaiting_approval', mode: 'paper', created_at: p.madeAt ?? '2026-12-29T21:42:00Z',
    });
    return { qty: d(qty), limitPrice: buy ? d(limit) : null, stopPrice: buy ? d(stop) : null, maxCostCents: maxCostCents === null ? null : BigInt(maxCostCents) };
  };
  const lossDay = (date: string): Promise<void> => insert('loss_days', { id: `loss-${date}-${account}`, account_id: account, london_date: date, breached_at: clock.now, baseline_cents: 10_000_000, net_flows_cents: 0, value_cents: 9_790_000 });
  return { desk, broker, clock, account, propose, insert, lossDay };
}
/** Confirm with the Owner's passkey at hand. What happens without one has its own tests (passkeys.test.ts). */
export const confirm = (desk: Desk, id: string, shown: Shown): ReturnType<typeof confirmWith> => confirmWith(desk, id, shown, willing(db));
/** Every name at one price. */
export const quoted = (price: bigint, at: string | (() => string)): Desk['prices'] => ({ latest: async symbols => new Map(symbols.map(s => [s, { price, at: typeof at === 'string' ? at : at() }])) });
let ids = 0;
/** Ids are shared by every test in the database. */
export const pid = (): string => `p${++ids}-${crypto.randomUUID().slice(0, 8)}`;
