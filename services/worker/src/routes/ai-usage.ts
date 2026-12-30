// Screen 48: what the model calls cost, from the ledger that also holds the daily limit (APP-248, AGT-006). One source, so that the
// parts of a day add up to it. A call's id begins with its run and ends with its agent and number.
import trading from '../../../../config/trading.json';
import { demoAiUsage } from '@pentad/shared/demo';
import type { AiUsage } from '@pentad/shared/schemas';
import type { Context } from 'hono';
import type { App } from '../env.ts';
import { london } from '../run/schedule.ts';

const DAY = 86_400_000, DAYS = 30;
const micro = (usd: number): number => Math.round(usd * 1_000_000);
type Count = NonNullable<AiUsage['days'][number]['count']>;
interface Row { date: string; run: string | null; agent: keyof Count['agents']; micro: number; calls: number; atMost: number }

export async function aiUsage(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, limits = { limit_micro: micro(trading.budgets.AI_DAILY_BUDGET_USD), tell_micro: micro(trading.budgets.AI_DAILY_TELL_USD) };
  if (DATA_SOURCE === 'demo') return c.json(demoAiUsage(mode, limits));
  const now = Date.now(), today = london(now).date, dates = Array.from({ length: DAYS }, (_, k) => new Date(Date.parse(today) - k * DAY).toISOString().slice(0, 10)), month = `${today.slice(0, 7)}-01`;
  const cost = 'COALESCE(settled_micro, reserved_micro)';
  const [parts, sum] = await db.batch([
    db.prepare(`SELECT london_date AS date, CASE WHEN id LIKE 'daily-%:%' THEN substr(id, 1, instr(id, ':') - 1) END AS run,
        CASE WHEN id LIKE '%:fundamentals:%' THEN 'fundamentals' WHEN id LIKE '%:sentiment:%' THEN 'sentiment' WHEN id LIKE '%:manager:%' THEN 'manager' ELSE 'other' END AS agent,
        SUM(${cost}) AS micro, COUNT(*) AS calls, SUM(settled_micro IS NULL) AS atMost
      FROM ai_spend WHERE london_date BETWEEN ? AND ? GROUP BY 1, 2, 3 ORDER BY 1, 2`).bind(dates.at(-1)!, today),
    db.prepare(`SELECT COALESCE(SUM(${cost}), 0) AS micro, COUNT(DISTINCT london_date) AS days FROM ai_spend WHERE london_date BETWEEN ? AND ?`).bind(month, today),
  ]);
  const rows = parts!.results as unknown as Row[], all = sum!.results[0] as { micro: number; days: number };
  const add = (list: readonly Row[], what: 'micro' | 'calls' | 'atMost'): number => list.reduce((n, r) => n + r[what], 0);
  const countOf = (mine: readonly Row[]): Count | null => {
    if (!mine.length) return null;
    const of = (agent: Row['agent']): number => add(mine.filter(r => r.agent === agent), 'micro');
    return {
      micro: add(mine, 'micro'), calls: add(mine, 'calls'), at_most: add(mine, 'atMost'), agents: { fundamentals: of('fundamentals'), sentiment: of('sentiment'), manager: of('manager'), other: of('other') },
      runs: [...new Set(mine.map(r => r.run))].map(id => { const its = mine.filter(r => r.run === id); return { id, micro: add(its, 'micro'), calls: add(its, 'calls') }; }),
    };
  };
  return c.json({ as_of: new Date(now).toISOString(), mode, sample: false, ...limits, month: { from: month, micro: all.micro, days_counted: all.days }, days: dates.map(date => ({ date, count: countOf(rows.filter(r => r.date === date)) })) } satisfies AiUsage);
}
