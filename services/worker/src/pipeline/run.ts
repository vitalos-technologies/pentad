// What every pipeline step is given, and what it gives back. A step reads from D1 as of the run, writes with appendOnce
// under ids made from the run and the symbol, and hands no data on through the Workflow: running it twice changes nothing.
import type { AssetClass } from '@pentad/core/indicators';
import { membersOfVersion, type Member } from '../storage/members.ts';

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
  /** From `versionOn`, once when the run starts. */
  universeVersion: string;
}

/** What the Workflow writes into the step's job_runs row. */
export interface StepResult {
  items: number;
  /** Names left out, each with its reason in `note`. */
  dropped: number;
  costMicroUsd: number;
  note: string | null;
  /** What the step goes without until somebody sets it up, in a sentence for the Owner, who is told once and not every evening. */
  lasting?: string;
}

/** The last session a run may read for this kind of name. On a closed day a share's last bar still stands. */
export const sessionOf = (run: Run, assetClass: AssetClass): string =>
  assetClass === 'crypto' ? run.coinSession : run.usSession ?? run.londonDate;

/**
 * The universe in the run's own version, and `held` names that have since left it: those stay researched until
 * the position is closed (ENG-004, ENG-005). By symbol. `outside` are held names that were never in it, bought in the
 * broker's own app: they are not researched, they count by their value in the limits, and nothing is bought while they are there (BRK-032).
 */
export async function membersOf(db: D1Database, run: Run, held: readonly string[]): Promise<{ members: Member[]; outside: string[] }> {
  const members = await membersOfVersion(db, run.universeVersion, held);
  if (!members.length) throw new Error(`there is no universe ${run.universeVersion}`); // never a run on nobody
  const known = new Set(members.map(m => m.symbol));
  return { members, outside: held.filter(symbol => !known.has(symbol)).sort() };
}
