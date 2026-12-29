// The evening run (docs/20-architecture.md section 2). Every stage has a fixed name, can be repeated, and writes its own
// job_runs row. A stage that fails for good marks the run degraded and the ones after it still run (ARC-001).
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import type { ClientOptions } from '../providers/client.ts';
import { ProviderClient } from '../providers/client.ts';
import { instant } from '../storage/asof.ts';
import { appendOnce } from '../storage/journal.ts';
import { membersOn } from '../storage/members.ts';
import { companyNames, versionOn } from '../storage/universe.ts';
import { lastNewsAt, recordDrops, recordJob } from './record.ts';
import { backupNews, calendar, coinDays, coinPrices, events, facts, filings, findGaps, history, news, priceChanges, pricesReadyAt, secIds, sharePrices, sweep, sweepToday, type Collect, type Market, type Outcome, type Priced } from './collect.ts';
import { utcDays } from './history.ts';

/** What the run needs of a Workflow: a step's result is kept, so a later failure never repeats it. */
export interface Steps {
  do<T>(name: string, work: () => Promise<T>): Promise<T>;
  sleepUntil(name: string, at: string): Promise<void>;
}

/** What every step after `collected` is given. */
export interface Run { runId: string; accountId: string; londonDate: string; asOf: string; usSession: string | null; coinSession: string; universeVersion: string }
export interface StepResult { items: number; dropped: number; costMicroUsd: number; note: string | null }

export interface DailyDeps {
  env: Env;
  steps: Steps;
  londonDate: string;
  options?: ClientOptions;
  /** Names held at the broker. Null when that is not known, which is never the same as none. */
  positions?: () => Promise<string[] | null>;
  /** What comes after the collect steps, in order. */
  thinking?: { name: string; work: (run: Run) => Promise<StepResult> }[];
  promptVersion?: string;
}

const inGroups = <T>(all: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(all.length / size) }, (_, k) => all.slice(k * size, (k + 1) * size));
const PRICE_TRIES = 5, PRICE_WAIT_MS = 5 * 60_000;
const HISTORY_NAMES = 10, NEWS_NAMES = 30, FILING_NAMES = 30, SWEEP_NAMES = 15;

export const runIdOf = (accountId: string, londonDate: string): string => `daily-${accountId}-${londonDate}`;
const hashOfRules = async (): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(trading)))), b => b.toString(16).padStart(2, '0')).join('');

export async function dailyRun({ env, steps, londonDate, options = {}, positions, thinking = [], promptVersion = 'none' }: DailyDeps): Promise<{ runId: string; status: 'complete' | 'degraded' | 'failed' }> {
  const db = env.DB;
  const { clock } = options;
  const now = (): number => (clock ? clock.now() : Date.now());
  const at = (): string => new Date(now()).toISOString();
  const problems: string[] = [];

  const { runId, accountId } = await steps.do('start', async () => {
    const accountId = await db.prepare('SELECT id FROM accounts ORDER BY created_at LIMIT 1').first<string>('id');
    if (!accountId) throw new Error('there is no account');
    const id = runIdOf(accountId, londonDate);
    await event(db, id, 'running', null, at());
    return { runId: id, accountId };
  });

  /** One stage. Its row, and the calls it gave up on, are written inside the same step as its work. */
  const stage = async <T>(name: string, work: (c: Collect) => Promise<Outcome<T> & { costMicroUsd?: number }>, ok: (o: Outcome<T>) => boolean = () => true): Promise<T | null> => {
    try {
      return await steps.do(name, async () => {
        const startedAt = at();
        const client = new ProviderClient(env, options);
        const got = await work({ db, client, now });
        // A 403 on one feed or a tag nobody uses can be part of a good answer; a call given up on never is.
        await recordDrops(db, runId, name, client.drops, at());
        const fine = ok(got) && client.drops.length === 0;
        await recordJob(db, { id: `${runId}:${name}`, runId, step: name, startedAt, finishedAt: at(), ok: fine, items: got.items, dropped: got.dropped + client.drops.length, costMicroUsd: got.costMicroUsd ?? 0, note: got.note });
        return { value: got.value, fine };
      }).then(({ value, fine }) => { if (!fine) problems.push(name); return value; });
    } catch (error) {
      problems.push(name);
      // The kind of error only: a message can hold data (SEC-013).
      const kind = error instanceof Error ? error.name : 'unknown';
      await steps.do(`${name}: failed`, () => recordJob(db, { id: `${runId}:${name}:failed`, runId, step: name, startedAt: at(), finishedAt: at(), ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: `gave up after its retries (${kind})` }));
      return null;
    }
  };

  const held = positions
    ? await stage('positions', async () => { const names = await positions(); return { value: names, items: names?.length ?? 0, dropped: 0, note: names ? null : 'not known' }; }, o => o.value !== null)
    : null;
  const market = await stage('calendar', c => calendar(c, londonDate));

  // The run's own row says which session and which universe it is for, so it is written once both are known. It never changes.
  const universe = await steps.do('open', async () => {
    const version = await versionOn(db, londonDate);
    if (!version) { await event(db, runId, 'failed', 'there is no universe yet', at()); return null; }
    await appendOnce(db, 'runs', { id: runId, account_id: accountId, london_date: londonDate, us_session_date: market?.usSession ?? null, kind: 'daily', universe_version: version, rules_hash: await hashOfRules(), prompt_version: promptVersion, created_at: at() });
    const members = await membersOn(db, londonDate, held ?? []);
    return { version, shares: members.filter(m => m.assetClass === 'us_equity').map(m => m.symbol), coins: members.filter(m => m.assetClass === 'crypto').map(m => m.symbol), names: [...await companyNames(db, members.map(m => m.symbol), londonDate)] };
  });
  if (!universe) return { runId, status: 'failed' };
  const { shares, coins } = universe;

  if (market) await collectPrices(market);
  async function collectPrices(market: Market): Promise<void> {
    const due = new Set<string>(), broken = new Set<string>();
    let missing: string[] = [];
    const note = (p: Priced | null): string[] => { for (const s of p?.due ?? []) due.add(s); return p?.missing ?? []; };
    if (market.usClosesAt && market.usSession) {
      await steps.sleepUntil('wait for the close', pricesReadyAt(market.usClosesAt));
      missing = shares;
      // Only the last try's row says a name is missing: until then it may still come.
      for (let k = 1; k <= PRICE_TRIES && missing.length; k++) {
        const got = await stage(`prices ${k}`, c => sharePrices(c, shares, market, 'sip'), o => k < PRICE_TRIES || o.value.missing.length === 0);
        if (got) missing = note(got);
        if (k < PRICE_TRIES && missing.length) await steps.sleepUntil(`wait for prices ${k}`, new Date(await steps.do(`time ${k}`, () => Promise.resolve(now())) + PRICE_WAIT_MS).toISOString());
      }
    }
    // On a closed day a dividend can still have been missed, and a new name can still need its history.
    for (const s of await stage('price changes', c => priceChanges(c, shares, market)) ?? []) due.add(s);
    note(await stage('coin days', c => coinDays(c, coins, market.coinSession), o => o.value.missing.length === 0));
    for (const kind of ['shares', 'coins'] as const) {
      const names = [...due].filter(s => (kind === 'coins') === s.includes('/')).sort();
      for (const [k, group] of inGroups(names, HISTORY_NAMES).entries()) {
        const done = await stage(`history of ${kind} ${k + 1}`, async c => ({ ...await history(c, group, market, kind), value: true }));
        if (!done) for (const s of group) broken.add(s);
      }
    }
    // After the histories, so that a new name has its past before it gets today's bar. A name whose history failed gets none.
    const without = missing.filter(s => !broken.has(s));
    if (without.length) await stage('prices from one exchange', c => sharePrices(c, without, market, 'iex'), o => o.value.missing.length === 0);
    // A gap is on record and does not make the run degraded: a halted share has one for good.
    await stage('gaps in shares', c => findGaps(c, shares, market.sessions));
    await stage('gaps in coins', c => findGaps(c, coins, utcDays(new Date(Date.parse(market.coinSession) - 249 * 86_400_000).toISOString().slice(0, 10), market.coinSession)));
  }

  const everyone = [...shares, ...coins];
  const since = await steps.do('news since', () => lastNewsAt(db, accountId, runId, now()));
  const quiet = await stage('news', c => news(c, everyone, since)) ?? [];
  for (const [k, group] of inGroups(quiet, NEWS_NAMES).entries()) await stage(`backup news ${k + 1}`, c => backupNews(c, group));

  const names = new Map(universe.names);
  const ids = await stage('company ids', c => secIds(c, shares, londonDate)) ?? [];
  const reports: { symbol: string; cik: string; period: string }[] = [];
  for (const [k, group] of inGroups(ids, FILING_NAMES).entries()) reports.push(...await stage(`filings ${k + 1}`, c => filings(c, group, names)) ?? []);
  for (const report of reports) await stage(`facts of ${report.symbol}`, c => facts(c, report));

  await stage('events', c => events(c, shares, coins, londonDate));
  const weekly = await steps.do('weekly names', () => sweepToday({ db, client: new ProviderClient(env, options), now }, shares, londonDate));
  for (const [k, group] of inGroups(weekly, SWEEP_NAMES).entries()) await stage(`analysts ${k + 1}`, c => sweep(c, group));
  await stage('coin prices', c => coinPrices(c, coins));

  // From here on nothing is fetched. Every later step reads what was there at this moment and nothing after it.
  const run = await steps.do('collected', (): Promise<Run> => Promise.resolve({ runId, accountId, londonDate, asOf: at(), usSession: market?.usSession ?? null, coinSession: market?.coinSession ?? new Date(now() - 86_400_000).toISOString().slice(0, 10), universeVersion: universe.version }));
  for (const { name, work } of thinking) await stage(name, async () => { const { items, dropped, costMicroUsd, note } = await work(run); return { value: null, items, dropped, note, costMicroUsd }; });

  const status = problems.length ? 'degraded' : 'complete';
  await steps.do('finish', () => event(db, runId, status, problems.length ? `not whole: ${[...new Set(problems)].join(', ')}`.slice(0, 1000) : null, at()));
  return { runId, status };
}

/** The run's state, one row for each it reaches. The first row of a state stands. */
async function event(db: D1Database, runId: string, status: 'running' | 'complete' | 'degraded' | 'failed', note: string | null, at: string): Promise<void> {
  const id = `${runId}:${status}`;
  await db.prepare('INSERT INTO run_events (id, run_id, status, note, created_at) SELECT ?1, ?2, ?3, ?4, ?5 WHERE NOT EXISTS (SELECT 1 FROM run_events WHERE id = ?1)').bind(id, runId, status, note, instant(at)).run();
}
