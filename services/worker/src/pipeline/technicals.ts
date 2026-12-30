// Step 1: the Technicals check for every name, in code (ENG-020 to ENG-024).
import { ONE, formatDecimal } from '@pentad/core/decimal';
import { WEEK_CLOSES, technicals, type Technicals } from '@pentad/core/technicals';
import type { Env } from '../env.ts';
import { appendOnce } from '../storage/journal.ts';
import { closesOf } from './bars.ts';
import { membersOf, sessionOf, type Run, type StepResult } from './run.ts';

const NO_VERDICT: Technicals = { signal: 'none', label: 'No verdict', text: 'A stored price could not be read.' };

/** "12% above a rising 200-day average", the reason on a proposal. Only a Pass has one: it is always above and rising. */
const shortReason = (t: Technicals): string | null => (t.signal === '+' ? t.text.replace(/ the (\d+-day average), .*$/, ' a rising $1') : null);

export async function technicalsStep(env: Pick<Env, 'DB'>, run: Run, held: readonly string[]): Promise<StepResult> {
  const { members, outside } = await membersOf(env.DB, run, held);
  let items = 0, dropped = 0;
  const notes: string[] = [];
  const stale: string[] = [];
  for (const assetClass of ['us_equity', 'crypto'] as const) {
    const session = sessionOf(run, assetClass);
    const closes = await closesOf(env.DB, members.filter(m => m.assetClass === assetClass).map(m => m.symbol), assetClass, session, run.asOf);
    for (const [symbol, found] of closes) {
      const bad = found instanceof Error;
      const t = bad ? NO_VERDICT : technicals(found.closes, WEEK_CLOSES[assetClass]);
      if (bad) { dropped++; notes.push(`${symbol}: ${found.message}`); }
      else if (found.stale && (assetClass === 'crypto' || run.usSession)) stale.push(symbol);
      await appendOnce(env.DB, 'verdicts', {
        id: `${run.runId}:${symbol}:technicals`, run_id: run.runId, symbol, check_name: 'technicals', signal: t.signal, label: t.label,
        above_200d_pct: t.aboveBps === undefined ? null : formatDecimal((t.aboveBps * ONE) / 100n), rising_weeks: t.risingWeeks ?? null,
        avg_200d: t.avg200 === undefined ? null : formatDecimal(t.avg200), text: t.text, short_reason: shortReason(t), created_at: new Date().toISOString(),
      });
      items++;
    }
  }
  if (stale.length) notes.push(`no bar for this session: ${stale.join(', ')}`);
  if (outside.length) notes.push(`held but never in the universe, so not researched: ${outside.join(', ')}`);
  return { items, dropped, costMicroUsd: 0, note: notes.join('; ') || null };
}
