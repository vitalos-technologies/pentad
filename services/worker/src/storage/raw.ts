// raw_fetches: one row for every call made, answered or not (DAT-002). The budgeter counts these rows, so an allowance
// holds across Workflow steps, retries and crons, which share no memory.
export interface RawFetch {
  id: string;
  provider: string;
  endpoint: string;
  paramsHash: string;
  /** 0 when no answer came. */
  status: number;
  bytes: number;
  r2Key: string | null;
  fetchedAt: string;
}

export async function addRawFetch(db: D1Database, r: RawFetch): Promise<void> {
  await db.prepare('INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, r2_key, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(r.id, r.provider, r.endpoint, r.paramsHash, r.status, r.bytes, r.r2Key, r.fetchedAt).run();
}

export interface Usage {
  /** Times of the calls in the last minute, in milliseconds, oldest first. */
  lastMinute: number[];
  /** Calls so far this UTC day. */
  today: number;
}

/** Calls to one endpoint so far this UTC day. */
export const callsTo = async (db: D1Database, provider: string, endpoint: string, now: number): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) AS n FROM raw_fetches WHERE provider = ? AND fetched_at >= ? AND endpoint = ?').bind(provider, `${new Date(now).toISOString().slice(0, 10)}T00:00:00.000Z`, endpoint).first<number>('n')) ?? 0;

/** The same for several endpoints together. */
export const callsToAny = async (db: D1Database, provider: string, endpoints: readonly string[], now: number): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) AS n FROM raw_fetches WHERE provider = ? AND fetched_at >= ? AND endpoint IN (SELECT value FROM json_each(?))').bind(provider, `${new Date(now).toISOString().slice(0, 10)}T00:00:00.000Z`, JSON.stringify(endpoints)).first<number>('n')) ?? 0;
/** How many different questions to one endpoint have been answered well since then. One that was asked again counts once. */
export const goodAnswers = async (db: D1Database, provider: string, endpoint: string, since: string): Promise<number> =>
  (await db.prepare('SELECT COUNT(DISTINCT params_hash) AS n FROM raw_fetches WHERE provider = ? AND fetched_at >= ? AND endpoint = ? AND status BETWEEN 200 AND 299').bind(provider, since, endpoint).first<number>('n'))!;

/**
 * Whether a new list of names is being built. The first thing a build asks the SEC for is its list of companies, and its last step writes down how it ended
 * (run/workflow.ts). One that died in between counts for an hour. The evening run asks for that list too, in its own time.
 */
export const isListBeingBuilt = async (db: D1Database, now: number): Promise<boolean> =>
  (await db.prepare(`SELECT EXISTS (SELECT 1 FROM raw_fetches f WHERE f.provider = 'sec' AND f.fetched_at > ? AND f.endpoint = 'sec.tickers'
    AND NOT EXISTS (SELECT 1 FROM job_runs j WHERE j.step = 'universe' AND j.finished_at >= f.fetched_at)) AS going`).bind(new Date(now - 3_600_000).toISOString()).first<number>('going')) === 1;

export async function usageOf(db: D1Database, provider: string, now: number): Promise<Usage> {
  const day = new Date(now).toISOString().slice(0, 10);
  const [count, recent] = await db.batch<{ n: number; at: string }>([
    db.prepare('SELECT COUNT(*) AS n FROM raw_fetches WHERE provider = ? AND fetched_at >= ?').bind(provider, `${day}T00:00:00.000Z`),
    db.prepare('SELECT fetched_at AS at FROM raw_fetches WHERE provider = ? AND fetched_at > ? ORDER BY fetched_at').bind(provider, new Date(now - 60_000).toISOString()),
  ]);
  return { today: count?.results[0]?.n ?? 0, lastMinute: (recent?.results ?? []).map(r => Date.parse(r.at)) };
}

/** Whether this very call was made on `days` days of the last ten, the newest ones, and got this status every time. */
export async function sameAnswerFor(db: D1Database, call: { provider: string; endpoint: string; paramsHash: string; status: number }, days: number, now: number): Promise<boolean> {
  const { results } = await db.prepare('SELECT MIN(status) AS low, MAX(status) AS high FROM raw_fetches WHERE provider = ? AND fetched_at >= ? AND endpoint = ? AND params_hash = ? GROUP BY substr(fetched_at, 1, 10) ORDER BY substr(fetched_at, 1, 10) DESC LIMIT ?')
    .bind(call.provider, new Date(now - 10 * 86_400_000).toISOString(), call.endpoint, call.paramsHash, days).all<{ low: number; high: number }>();
  return results.length === days && results.every(r => r.low === call.status && r.high === call.status);
}

/** The providers that were asked in this time and never once answered well. */
export const silentProviders = async (db: D1Database, from: string, to: string): Promise<string[]> =>
  (await db.prepare('SELECT provider FROM raw_fetches WHERE fetched_at BETWEEN ? AND ? GROUP BY provider HAVING SUM(status BETWEEN 200 AND 299) = 0').bind(from, to).all<{ provider: string }>()).results.map(r => r.provider);

/** Each provider's busiest UTC day from one day to another, both included. */
export async function busiestDays(db: D1Database, from: string, to: string): Promise<{ provider: string; calls: number }[]> {
  return (await db.prepare('SELECT provider, MAX(n) AS calls FROM (SELECT provider, substr(fetched_at, 1, 10) AS day, COUNT(*) AS n FROM raw_fetches WHERE fetched_at >= ?1 AND fetched_at < ?2 GROUP BY 1, 2) GROUP BY provider ORDER BY provider')
    .bind(from, `${to}~`).all<{ provider: string; calls: number }>()).results;
}

/** How many calls went out to all providers together, on these UTC days. */
export async function callsBetween(db: D1Database, from: string, to: string): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM raw_fetches WHERE fetched_at >= ?1 AND fetched_at < ?2').bind(from, `${to}~`).first<number>('n'))!;
}
