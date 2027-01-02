// How an evening ends, and what the Owner is told about it (docs/30-engine-spec.md section 8, points 13 to 15). No evening goes by
// without a word: from the run itself, from the next one, or from the night's cron when there was no run at all.
import trading from '../../../../config/trading.json'
import { plainPct, ukDay } from '@pentad/core/format';
import { isOld, WAITING, type ProposalStatus } from '../broker/ledger.ts';
import { instant } from '../storage/asof.ts';
import { notice, notify } from '../storage/notify.ts';
import { hadUniverse } from '../storage/universe.ts';

export const runIdOf = (accountId: string, londonDate: string): string => `daily-${accountId}-${londonDate}`;

type End = 'complete' | 'degraded' | 'failed';
/** The run's state, one row for each it reaches. A run ends once: what is written down first stands, whoever comes later. */
const eventRow = (db: D1Database, runId: string, status: 'running' | End, note: string | null, at: string): D1PreparedStatement =>
  db.prepare(`INSERT INTO run_events (id, run_id, status, note, created_at) SELECT ?1, ?2, ?3, ?4, ?5
    WHERE NOT EXISTS (SELECT 1 FROM run_events WHERE id = ?1) AND NOT EXISTS (SELECT 1 FROM run_events WHERE run_id = ?2 AND status <> 'running')`).bind(`${runId}:${status}`, runId, status, note, instant(at));
export const event = async (db: D1Database, runId: string, status: 'running' | End, note: string | null, at: string): Promise<void> => { await eventRow(db, runId, status, note, at).run(); };

const WHOLE = 'Nothing is missing any more.';
export interface Word { title: string; body: string }

/**
 * The run's end and the word to the Owner about it, in one batch: told once a run, whatever is tried again. `lasting` is what
 * the run goes without until somebody sets it up; it is told beside it when it differs from what was told last.
 */
export async function end(db: D1Database, accountId: string, runId: string, status: End, note: string | null, word: string | Word, at: string, lasting?: string): Promise<void> {
  const cause = lasting === undefined ? null : lasting || WHOLE, { title, body } = typeof word === 'string' ? { title: 'Daily run incomplete', body: word } : word;
  const told = await db.prepare("SELECT body FROM notifications WHERE account_id = ? AND kind = 'run_goes_without' ORDER BY created_at DESC, id DESC LIMIT 1").bind(accountId).first<string>('body') ?? WHOLE;
  const about = { accountId, category: 'research', link: `/runs/${runId}` } as const;
  await db.batch([
    eventRow(db, runId, status, note, at),
    notice(db, { ...about, kind: status === 'complete' ? 'research_complete' : 'run_problem', title, body, dedupeKey: `run:${runId}` }, at),
    ...(cause === null || cause === told ? [] : [notice(db, { ...about, kind: 'run_goes_without', title: cause === WHOLE ? 'The daily run is whole again' : 'What the daily run goes without', body: cause, dedupeKey: `run:${runId}:without` }, at)]),
  ]);
}

/** The steps that were not whole, without their numbers: "research, filings". */
function missing(problems: readonly string[]): string {
  const names = [...new Set(problems.map(p => p.replace(/ \d+$/, '').replace(/^facts of .*/, 'company facts').replace(/^positions$/, 'what is held at the broker').replace(/^price check \((.+)\)$/, 'the day\'s price of $1').replace(/^event numbers$/, "the SEC's event numbers, so the shares without them are not bought")))];
  return names.length > 4 ? `${names.slice(0, 4).join(', ')} and ${names.length - 4} more` : names.join(', ');
}

/**
 * How many were reviewed, from what is stored. A name counts when all three checks have today's verdict and at least one of the
 * agents had something to go by. "Complete" and "all" are said only when that is every one of them. On a `closed` day shares keep their last check, and it says why.
 */
export async function reviewed(db: D1Database, runId: string, total: number, problems: readonly string[], whole: boolean, closed = false): Promise<Word> {
  const n = await db.prepare(`SELECT COUNT(*) AS n FROM (SELECT v.symbol FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ? AND NOT (v.reused_from IS NOT NULL AND c.reject_reason IS NOT NULL)
    GROUP BY v.symbol HAVING COUNT(*) = 3 AND SUM(v.check_name <> 'technicals' AND v.label <> 'No data') > 0)`).bind(runId).first<number>('n') ?? 0;
  const seal = await newestSeal(db);
  if (whole && n >= total) return { title: 'Research complete', body: `All ${total} assets reviewed${seal}` };
  return { title: problems.length ? 'Daily run incomplete' : 'Daily run finished', body: `${n} of ${total} assets reviewed${closed ? '. The US market was closed today' : ''}${problems.length ? `. Not whole: ${missing(problems)}` : ''}${seal}` };
}

/**
 * The journal's newest seal, so that a copy of it is on the Owner's phone and not only at Cloudflare (JRN-003). It is of the evening
 * before: tonight's is made after this word, and holds the run's end. Each seal covers all that came before it.
 */
async function newestSeal(db: D1Database): Promise<string> {
  const last = await db.prepare('SELECT london_date AS day, manifest_hash AS hash FROM journal_manifests ORDER BY london_date DESC LIMIT 1').first<{ day: string; hash: string }>();
  return last ? `. Journal seal of ${ukDay(`${last.day}T12:00:00Z`)}: ${last.hash.slice(0, 12)}` : '';
}

/** Tells of each proposal the run published: it can be approved, or which limit stopped it. Told once each, and one that no longer waits for the
 *  Owner (skipped, expired, or another evening has been due since) not at all: an evening that broke off may tell hours later. Nobody can approve one of a practice evening (ADR-020). */
export async function tellProposals(db: D1Database, accountId: string, runId: string, at: string): Promise<void> {
  const { results } = await db.prepare(`SELECT p.id, p.symbol, p.side, p.weight_bps AS weight, p.initial_status AS born, s.status, p.created_at AS made,
      (SELECT c.value ->> 'title' FROM risk_reviews r, json_each(r.checks_json) c WHERE r.proposal_id = p.id AND r.stage = 'proposed' AND c.value ->> 'ok' = 0 LIMIT 1) AS why
    FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.run_id = ? AND p.account_id = ? AND p.mode <> 'dry' ORDER BY p.rowid`).bind(runId, accountId).all<{ id: string; symbol: string; side: 'buy' | 'sell'; weight: number | null; born: string; status: ProposalStatus; made: string; why: string | null }>();
  const telling = results.filter(p => p.born === 'blocked' || (WAITING.includes(p.status) && !isOld(p.made, at, trading.run.RUN_TIME_LONDON)));
  if (!telling.length) return;
  await db.batch(telling.map(p => {
    const blocked = p.born === 'blocked', size = p.weight === null || p.side === 'sell' ? '' : ` · ${plainPct(BigInt(p.weight))} of portfolio`;
    return notice(db, { accountId, kind: blocked ? 'proposal_blocked' : 'proposal_ready', category: 'trades', symbol: p.symbol, dedupeKey: `proposal:${p.id}`, link: blocked ? `/proposals/${p.id}/risk` : '/proposals',
      ...(blocked ? { title: `${p.symbol} proposal blocked`, body: p.why ?? 'A check stopped it' } : { title: 'Proposal ready', body: `${p.side === 'buy' ? 'Buy' : 'Sell'} ${p.symbol}${size}` }) }, at);
  }));
}

/** Whether this account ever had a broker: an order, a run that read what is held, or what the account was worth, which a broker's first round writes down. */
export const hadBroker = async (db: D1Database, accountId: string, runs: string): Promise<boolean> =>
  (await db.prepare("SELECT EXISTS (SELECT 1 FROM orders WHERE account_id = ?1) OR EXISTS (SELECT 1 FROM equity_snapshots WHERE account_id = ?1) OR EXISTS (SELECT 1 FROM job_runs WHERE run_id >= ?2 AND run_id < ?2 || '~' AND step = 'positions' AND ok = 1 AND note IS NULL) AS had").bind(accountId, runs).first<number>('had')) === 1;

/** Tells once of a day whose run did not start. Its record stays open: a run that is started by hand after it ends as it ends. */
export async function tellMissed(db: D1Database, londonDate: string, body: string, at: string): Promise<void> {
  const accountId = await db.prepare('SELECT id FROM accounts ORDER BY created_at, id LIMIT 1').first<string>('id');
  if (accountId) await notify(db, { accountId, kind: 'run_problem', category: 'research', title: 'Daily run incomplete', body, link: '/runs/latest', dedupeKey: `run:${runIdOf(accountId, londonDate)}:missed` }, at);
}

export interface Evening { date: string; began: string; ended: string | null; status: 'running' | End }
/** The last evenings that had a run, newest first. One that could not even start stands under no account and counts; of two ends for
 *  one evening the worse is told, which is the later one in the alphabet. */
export const lastEvenings = async (db: D1Database, n: number): Promise<Evening[]> =>
  (await db.prepare(`SELECT substr(run_id, -10) AS date, MIN(started) AS began, MAX(CASE WHEN status <> 'running' THEN since END) AS ended,
      COALESCE(MAX(CASE WHEN status <> 'running' THEN status END), 'running') AS status
    FROM v_run_status WHERE run_id LIKE 'daily-%' GROUP BY 1 ORDER BY 1 DESC LIMIT ?`).bind(n).all<Evening>()).results;

/** For the night's cron and the next run. A day before there was a universe is not missed. */
export async function tellIfNoRun(db: D1Database, londonDate: string, at: string): Promise<void> {
  if (!await hadUniverse(db, londonDate)) return;
  const found = await db.prepare("SELECT EXISTS (SELECT 1 FROM run_events e JOIN accounts a ON e.run_id = 'daily-' || a.id || '-' || ?) AS found").bind(londonDate).first<number>('found');
  if (found === 0) await tellMissed(db, londonDate, `There was no run on ${londonDate.slice(8).replace(/^0/, '')} ${MONTHS[Number(londonDate.slice(5, 7)) - 1]!}.`, at);
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
