// Big moves that still stand in the stored prices (docs/40-data-spec.md, DAT-013). When a split is put right the past is adjusted
// and the move is gone; what is left is a real crash, or a split nobody has listed.
import { ukLongDay } from '@pentad/core/format';
import { barsAsOf, finalAt } from '../storage/bars.ts';
import { bigMoves, type Move } from './history.ts';

/** How many of a share's sessions back a move is still worth a word. */
const SESSIONS = 5;

/** Each share's newest big move in its last five sessions up to `session`, as of the run. Coins are left out. */
export async function unexplainedMoves(db: D1Database, symbols: readonly string[], session: string, asOf: string): Promise<Map<string, Move>> {
  const from = new Date(Date.parse(session) - 14 * 86_400_000).toISOString().slice(0, 10);
  const bars = (await barsAsOf(db, symbols.filter(s => !s.includes('/')), from, session, asOf)).filter(b => b.fetchedAt >= finalAt(b));
  const days = [...new Set(bars.map(b => b.sessionDate))].sort().slice(-SESSIONS);
  const found = new Map<string, Move>();
  for (const day of days) for (const move of bigMoves(bars, day)) found.set(move.symbol, move);
  return found;
}

/** Beside a sale proposed for such a share (DAT-013). */
export const saleWarning = ({ symbol, day, pct }: Move): string => `${symbol} ${pct < 0 ? 'fell' : 'rose'} ${Math.abs(pct)}% on ${ukLongDay(day)}, and no listed split explains it. Check whether it was a split before you approve.`;
