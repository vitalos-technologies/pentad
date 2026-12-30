// AI usage and costs from the ledger of the model calls (APP-248).
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import trading from '../../../config/trading.json';
import { AiUsage } from '@pentad/shared/schemas';
import { d1Ledger } from '../src/agents/ledger.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2198-07-02T23:30:00Z') }); vi.restoreAllMocks(); serveKeys(); }); // the 3rd in London already
afterEach(() => { vi.useRealTimers(); });
const usage = async (): Promise<AiUsage> => AiUsage.parse(await (await ask('/api/ai-usage', { env: makeEnv({ DATA_SOURCE: 'live' }) })).json());

test('APP-248: by day, agent and run beside the limit; a day without a count is null and never zero', async () => {
  const cap = trading.budgets.AI_DAILY_BUDGET_USD * 1_000_000, spend = async (day: string, id: string, aside: number, cost: number | null): Promise<void> => {
    const l = d1Ledger(bindings.DB, day);
    expect(await l.setAside(id, 'm', aside, cap)).toBe('added');
    if (cost !== null) await l.settle(id, cost);
  };
  await spend('2198-07-03', 'daily-a-2198-07-03:NOVA:fundamentals:1', 900, 400); await spend('2198-07-03', 'daily-a-2198-07-03:BTC/USD:sentiment:1', 900, 300);
  await spend('2198-07-03', 'daily-a-2198-07-03:manager:1', 5_000, null); await spend('2198-07-03', 'by-hand', 50, 20);
  await spend('2198-07-01', 'daily-a-2198-07-01:NOVA:sentiment:1', 900, 0); await spend('2198-06-30', 'daily-a-2198-06-30:manager:2', 900, 700); await spend('2198-05-01', 'daily-a-2198-05-01:manager:1', 900, 800);
  const got = await usage(), of = (date: string) => got.days.find(d => d.date === date);
  expect(got).toMatchObject({ sample: false, limit_micro: cap, tell_micro: trading.budgets.AI_DAILY_TELL_USD * 1_000_000, month: { from: '2198-07-01', micro: 5_720, days_counted: 2 } });
  expect([got.days.length, got.days[0]!.date, got.days.at(-1)!.date]).toEqual([30, '2198-07-03', '2198-06-04']);
  expect(of('2198-07-03')!.count).toEqual({
    micro: 5_720, calls: 4, at_most: 1, agents: { fundamentals: 400, sentiment: 300, manager: 5_000, other: 20 },
    runs: expect.arrayContaining([{ id: null, micro: 20, calls: 1 }, { id: 'daily-a-2198-07-03', micro: 5_700, calls: 3 }]),
  });
  expect(of('2198-07-02')!.count).toBeNull(); // nothing counted
  expect(of('2198-07-01')!.count).toMatchObject({ micro: 0, calls: 1 }); // counted, and it cost nothing
  for (const { count } of got.days) if (count) { expect(Object.values(count.agents).reduce((a, b) => a + b, 0)).toBe(count.micro); expect(count.runs.reduce((a, r) => a + r.micro, 0)).toBe(count.micro); }
});
