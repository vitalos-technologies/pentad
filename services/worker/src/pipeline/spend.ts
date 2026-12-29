// What a week took (OPS-041), for the weekly report and for /api/health. GitHub's minutes are not in it: they are free for a public repository.
import { callsBetween } from '../storage/raw.ts';

export const STEPS = 'workflow steps';
export interface WeekSpend { from: string; to: string; ai_micro_usd: number; model_calls: number; provider_calls: number; workflow_steps: number; database_bytes: number }

/** From one day to another, both included: London's days, and UTC's for calls to providers and steps. A model call that is not settled yet counts at its worst cost. */
export async function spendBetween(db: D1Database, from: string, to: string): Promise<WeekSpend> {
  const [ai, calls, steps] = await db.batch([
    db.prepare('SELECT COALESCE(SUM(COALESCE(settled_micro, reserved_micro)), 0) AS n FROM ai_spend WHERE london_date BETWEEN ? AND ?').bind(from, to),
    db.prepare("SELECT COUNT(*) AS n FROM agent_calls c JOIN runs r ON r.id = c.run_id WHERE r.london_date BETWEEN ? AND ? AND c.outcome IN ('ok', 'rejected', 'error')").bind(from, to),
    db.prepare(`SELECT COALESCE(SUM(items), 0) AS n FROM job_runs WHERE step = '${STEPS}' AND created_at >= ?1 AND created_at < ?2 || '~'`).bind(from, to),
  ]);
  const n = (r: D1Result | undefined): number => (r!.results[0] as { n: number }).n;
  return { from, to, ai_micro_usd: n(ai), model_calls: n(calls), provider_calls: await callsBetween(db, from, to), workflow_steps: n(steps), database_bytes: calls!.meta.size_after };
}
