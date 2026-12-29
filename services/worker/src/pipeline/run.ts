// What every pipeline step is given, and what it gives back. A step reads from D1 as of the run, writes with appendOnce
// under ids made from the run and the symbol, and hands no data on through the Workflow: running it twice changes nothing.
import type { AssetClass } from '@pentad/core/indicators';

export interface Run {
  runId: string;
  accountId: string;
  /** The run's London date. */
  londonDate: string;
  /** UTC, taken once when the collect steps have finished. No step reads a row fetched after it. */
  asOf: string;
  /** Today's US session date, or null when the US market is closed today. */
  usSession: string | null;
  /** The last UTC day complete at `asOf`: a coin's session. */
  coinSession: string;
  universeVersion: string;
}

/** What the Workflow writes into the step's job_runs row. */
export interface StepResult {
  items: number;
  /** Names left out, each with its reason in `note`. */
  dropped: number;
  costMicroUsd: number;
  note: string | null;
}

export interface Member { symbol: string; assetClass: AssetClass }

/** The last session a run may read for this kind of name. On a closed day a share's last bar still stands. */
export const sessionOf = (run: Run, assetClass: AssetClass): string =>
  assetClass === 'crypto' ? run.coinSession : run.usSession ?? run.londonDate;

/**
 * The universe as it was on the run's London date, and `held` names that have since left it: those stay researched until
 * the position is closed (ENG-004, ENG-005). By symbol.
 */
export async function membersOf(db: D1Database, run: Run, held: readonly string[]): Promise<Member[]> {
  const rows = await db.prepare(
    `SELECT symbol, asset_class FROM universe_members WHERE valid_from <= ?1 AND (valid_to IS NULL OR valid_to > ?1)
     UNION SELECT symbol, asset_class FROM universe_members WHERE symbol IN (SELECT value FROM json_each(?2)) ORDER BY symbol`,
  ).bind(run.londonDate, JSON.stringify(held)).all<{ symbol: string; asset_class: AssetClass }>();
  const members = rows.results.map(r => ({ symbol: r.symbol, assetClass: r.asset_class }));
  const known = new Set(members.map(m => m.symbol));
  const lost = held.filter(symbol => !known.has(symbol));
  // A position nobody would research is worse than a run that stops and says so.
  if (lost.length) throw new Error(`held but never in the universe: ${lost.join(', ')}`);
  return members;
}
