// Which closes a run may use, and averages over them (docs/30-engine-spec.md section 3). Pure: `asOf` is passed in.
// Prices are in units of 1e-9 (src/decimal.ts), oldest first.

export type AssetClass = 'us_equity' | 'crypto';

/** One stored daily bar. The same session can appear more than once: provider rows are append-only. */
export interface DailyClose {
  /** US session date for shares, UTC day for coins: YYYY-MM-DD. */
  sessionDate: string;
  close: bigint;
  /** UTC, ISO 8601 with a Z. */
  fetchedAt: string;
}

export interface ClosesAsOf {
  /** One close per session, oldest first. */
  closes: bigint[];
  /** The newest session in `closes`, or null when there is none. */
  lastSession: string | null;
  /** True when the newest bar is not the run's session: no new Buy that day (ENG-023). */
  stale: boolean;
}

/** UTC text to milliseconds. Text with no Z is refused: it would be read in the machine's own time zone. */
export function utcMillis(text: string): number {
  const ms = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(ms)) throw new RangeError(`not a UTC time: ${JSON.stringify(text)}`);
  return ms;
}

function checkDate(text: string): string {
  // The round trip refuses 30 February, which Date.parse would read as 2 March.
  const ms = /^\d{4}-\d{2}-\d{2}$/.test(text) ? Date.parse(text) : NaN;
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text) throw new RangeError(`not a date: ${JSON.stringify(text)}`);
  return text;
}

/**
 * The closes a run may read: sessions up to `session`, from rows fetched at or before `asOf`, and the newest such row
 * where a session was fetched more than once. Rows may come in any order. Anything later is ignored, never an error.
 */
export function closesAsOf(rows: readonly DailyClose[], session: string, asOf: string): ClosesAsOf {
  checkDate(session);
  const limit = utcMillis(asOf);
  const newest = new Map<string, { close: bigint; at: number }>();
  for (const row of rows) {
    const at = utcMillis(row.fetchedAt);
    if (at > limit || checkDate(row.sessionDate) > session) continue;
    const seen = newest.get(row.sessionDate);
    if (!seen || at >= seen.at) newest.set(row.sessionDate, { close: row.close, at });
  }
  const sessions = [...newest.keys()].sort();
  const closes = sessions.map(s => {
    const { close } = newest.get(s)!; // checked only now: a bad row that has since been corrected does no harm
    if (close <= 0n) throw new RangeError(`close is not above zero on ${s}`);
    return close;
  });
  const lastSession = sessions.at(-1) ?? null;
  return { closes, lastSession, stale: lastSession !== session };
}

/** The last UTC day that has ended at `asOf`: a coin's session (ENG-024). */
export function lastCompletedUtcDay(asOf: string): string {
  return new Date(utcMillis(asOf) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * Sum of the `window` closes ending at each position; null where there are not enough yet. Rules compare these sums, so
 * no comparison is ever made on a rounded average.
 */
export function rollingSums(closes: readonly bigint[], window: number): (bigint | null)[] {
  if (!Number.isInteger(window) || window < 1) throw new RangeError('window must be a whole number above zero');
  let sum = 0n;
  return closes.map((close, k) => {
    sum += close;
    if (k >= window) sum -= closes[k - window]!;
    return k >= window - 1 ? sum : null;
  });
}

/** The average line for a chart, rounded half up to 1e-9; null where there are not enough closes yet. */
export function averageSeries(closes: readonly bigint[], window: number): (bigint | null)[] {
  const w = BigInt(window);
  return rollingSums(closes, window).map(sum => (sum === null ? null : (sum + w / 2n) / w));
}
