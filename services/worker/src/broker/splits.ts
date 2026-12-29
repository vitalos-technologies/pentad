// No share is bought shortly before a split (the Planner's rule, docs/33-risk-gate.md section 2): the paper account may never follow
// it, and a stop at the price from before it would sell everything.
import { ukDay } from '@pentad/core/format';
import { addDays } from '../run/collect.ts';
import { orNull, type Splits } from './state.ts';

/** Nine days always hold the next five sessions, also around Christmas. */
const SOON_DAYS = 9;

/** Why this share may not be bought now, or null. For the evening run's proposals as well as for approve and confirm. A list that cannot be read blocks. */
export async function splitSoon(splits: Splits, symbol: string, from: string, now: string): Promise<string | null> {
  const list = await orNull(splits.of(symbol, from));
  if (!list) return 'Whether a split is coming could not be read.';
  const last = addDays(now.slice(0, 10), SOON_DAYS), next = list.splits.filter(s => s.exDate >= from && s.exDate <= last).map(s => s.exDate).sort()[0];
  return next === undefined ? null : `${symbol} splits on ${ukDay(`${next}T12:00:00Z`, now)}.`;
}
