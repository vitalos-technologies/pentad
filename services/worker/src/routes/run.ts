import type { Context } from 'hono';
import { demoRun } from '@pentad/shared/demo';
import { ROSE_TOO_FAST } from '@pentad/core/candidates';
import { ukWhen } from '@pentad/core/format';
import type { Run } from '@pentad/shared/schemas';
import type { ProposalStatus } from '../broker/ledger.ts';
import { NEWS_NOT_USED, newsWasNoCheck } from '../agents/outlets.ts';
import { NEARLY_ALL_GONE, NO_NEWS_COUNTED } from '../agents/research.ts';
import type { Env } from '../env.ts';
import { UNREAD } from '../pipeline/publish.ts';
import { NO_PRICE, ONE_EXCHANGE, PRICE_CHECK, allNew, madeGood } from '../run/tries.ts';
import { fail } from '../respond.ts';
import { accountOf, expiredBecause, headOf, named, nextRunAt, runHead, statusNow, type RunHead } from './rows.ts';
import { coinCredit } from '../storage/company.ts';
import { nameOf } from '../storage/members.ts';
import { unheardSince } from '../storage/push.ts';

type Shown = NonNullable<Run['run']>;
type Agent = Shown['timeline'][number]['agent'];
interface Job { step: string; ok: number; at: string | null; note: string | null }
interface Made { id: string; symbol: string; name: string | null; side: 'buy' | 'sell'; weight: number | null; status: ProposalStatus; since: string; initial: 'awaiting_approval' | 'blocked'; madeAt: string; note: string | null }

/** What a step that did not go well means for the Owner. The step's own note is for the log: it names providers and addresses. The first that fits counts. */
const MISSING: readonly (readonly [step: RegExp, says: string])[] = [
  [/^start/, 'The run could not start.'], [/^positions/, 'What you hold at Alpaca could not be read.'], [/^calendar/, 'The market calendar could not be read.'],
  [/^comparison/, 'The SPY fund has no price today. Only the weekly comparison uses it.'], [/^(price|coin|history|gaps)/, 'Some prices could not be collected.'], [/^(news|backup news|older news)/, 'News could not be collected for some names.'],
  [/^(company|filings|facts|events|analysts)/, 'Some company figures could not be collected.'], [/^technicals/, 'Some price trends could not be checked.'],
  [/^(sheets|research)/, 'Some names were not researched.'], [/^manager/, 'The portfolio manager gave no answer.'], [/^loss_check/, 'The loss of the day could not be measured.'],
  [/^publish/, 'The calls could not be turned into proposals.'], [/^run/, 'The run broke off.'],
];
const says = (step: string): string => MISSING.find(([is]) => is.test(step))?.[1] ?? 'A step of the run did not finish.';

/** The steps that are an agent's work, and what it says when they went well. Research is one step for two agents. */
const WORK: readonly (readonly [agent: 'fundamentals' | 'sentiment' | 'technicals', step: RegExp, done: string])[] = [
  ['fundamentals', /^research( result)?$/, 'Earnings and news reviewed'], ['sentiment', /^research( result)?$/, 'Bull and bear cases compared'], ['technicals', /^technicals$/, 'Price trends checked'],
];

/** An evening before a broker is connected (ADR-020). What it proposed is on no screen, and it did propose: that much is said. */
const PRACTICE = 'Practice evening: what it proposed is in the report';

function timeline(head: RunHead, jobs: readonly Job[], made: readonly Made[], practised: boolean): Shown['timeline'] {
  const over = head.finishedAt !== null;
  const row = (agent: Agent, step: RegExp, done: string, well = true): Shown['timeline'][number] => {
    const job = jobs.filter(j => step.test(j.step)).at(-1);
    return job ? { agent, note: job.ok ? done : 'Not finished', at: job.at, well: job.ok !== 0 && well } : { agent, note: over ? 'Not done' : 'Waiting', at: null, well: false };
  };
  const passed = made.filter(p => p.initial === 'awaiting_approval').map(p => p.symbol), blocked = made.length - passed.length;
  // An evening that worked without news says so where that agent's work would stand, and nowhere claims to have read any.
  const withoutNews = jobs.some(j => j.step === 'sheets' && newsWasNoCheck(j.note));
  // And no line claims more than the evening did: no company is looked at while the US market is closed, and an older price is no new one.
  const work: Readonly<Record<'fundamentals' | 'sentiment' | 'technicals', string | null>> = {
    fundamentals: head.coinsOnly ? 'No companies: the US market was closed' : withoutNews ? 'Company figures reviewed' : null,
    sentiment: withoutNews ? NEWS_NOT_USED.slice(0, -1) : null,
    technicals: allNew(jobs) ? null : 'Price trends checked, not all on new prices',
  };
  return [
    ...WORK.map(([agent, step, done]) => row(agent, step, work[agent] ?? done, work[agent] === null)),
    row('manager', /^manager$/, practised ? 'Practice evening: nothing to approve' : passed.length ? `Selected ${passed.join(', ')} for review` : jobs.some(j => j.step === 'publish' && !j.ok) ? 'Nothing put forward' : 'Selected nothing', !practised && !jobs.some(j => j.step === 'publish' && !j.ok)),
    row('risk', /^publish$/, practised ? PRACTICE : blocked ? `${blocked} blocked` : made.length ? 'All five checks passed' : 'Nothing to check', practised || blocked === 0),
  ];
}

/** The names of a run: all, those that could be bought, those that only the chase guard held back, and those that passed two checks. */
interface Picks { all: number; ok: number; chased: number; agreed: number }
function whyNoTrade(jobs: readonly Job[], names: Picks): string | null {
  if (jobs.some(j => j.step === 'publish' && j.note?.includes('trading is stopped'))) return 'Trading was stopped.';
  if (names.all === 0 || names.ok > 0) return null;
  return names.chased > 0 ? 'The names that could be bought rose too fast: waiting.' : names.agreed === 0 ? 'No name passed two checks.' : 'No name could be bought.';
}

/** Screen 14: `latest`, or one run by its id. Three trips to the database. */
export async function run(c: Context<{ Bindings: Env }, '/api/runs/:id'>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, id = c.req.param('id');
  const missing = (): Response => fail(c, 404, 'not_found', 'There is no such run.');
  if (DATA_SOURCE === 'demo') { const found = demoRun(mode, id); return found ? c.json(found) : missing(); }
  const now = Date.now(), account = await accountOf(db);
  const head = account === null ? null : headOf(await runHead(db, account, id === 'latest' ? null : id).first());
  if (!head && id !== 'latest') return missing();
  const answer = async (shown: Run['run']): Promise<Response> => c.json({ as_of: new Date(now).toISOString(), mode, sample: false, credit: await coinCredit(c.env, shown?.proposals.map(p => p.symbol) ?? [], new Date(now).toISOString()), next_run_at: nextRunAt(now), run: shown } satisfies Run);
  if (!head) return answer(null);
  const [steps, proposals, picks, good, practice] = await db.batch([
    db.prepare('SELECT step, ok, finished_at AS at, note FROM job_runs WHERE run_id = ? ORDER BY rowid').bind(head.id),
    db.prepare(`SELECT p.id, p.symbol, ${nameOf('p.symbol')} AS name, p.side, p.weight_bps AS weight, s.status, s.since, p.initial_status AS initial, p.created_at AS madeAt, s.note FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id LEFT JOIN candidates k ON k.run_id = p.run_id AND k.symbol = p.symbol
      WHERE p.run_id = ? AND p.mode = ? ORDER BY p.initial_status = 'blocked', k.score DESC, p.weight_bps DESC, p.symbol`).bind(head.id, mode),
    db.prepare('SELECT COUNT(*) AS "all", COALESCE(SUM(eligible), 0) AS ok, COALESCE(SUM(ineligible_reason = ?2), 0) AS chased, COALESCE(SUM(agree >= 2), 0) AS agreed FROM candidates WHERE run_id = ?1').bind(head.id, ROSE_TOO_FAST),
    db.prepare("SELECT run_id AS id FROM v_run_status WHERE status = 'complete' AND substr(run_id, 1, length(?1)) = ?1 ORDER BY run_id DESC LIMIT 1").bind(`daily-${account!}-`),
    db.prepare("SELECT 1 FROM proposals WHERE run_id = ? AND mode = 'dry' LIMIT 1").bind(head.id),
  ]);
  const jobs = steps!.results as unknown as Job[], cured = madeGood(jobs).rows, made = proposals!.results as unknown as Made[], practised = practice!.results.length > 0;
  const bad = jobs.filter(j => !j.ok && !cured.has(j)).map(j => (j.note?.includes('no key for the model') ? 'No name was researched: the AI has no key yet.' : j.note?.includes(NEARLY_ALL_GONE) ? NO_NEWS_COUNTED : j.step === 'publish' && j.note?.includes(UNREAD) ? 'Your account could not be read in full, so a trade may be missing.' : j.step === PRICE_CHECK && (j.note?.startsWith(NO_PRICE) || j.note?.startsWith(ONE_EXCHANGE)) ? `There is ${j.note}.` : says(j.step)));
  if (head.note === 'there is no universe yet') bad.unshift('There is no list of names yet.');
  const unheard = id === 'latest' ? await unheardSince(db, new Date(now).toISOString()) : null;
  const deaf = unheard ? [`A safety message of ${ukWhen(unheard, new Date(now).toISOString())} UK has reached no phone. Turn "Proposal alerts" on again on the Agents screen.`] : [];
  return answer({
    id: head.id, status: head.status, started_at: head.startedAt, finished_at: head.finishedAt, done: head.done, total: head.total, coins_only: head.coinsOnly,
    missing: [...deaf, ...(head.status === 'complete' ? [] : new Set(bad))], last_good_id: head.status === 'failed' ? (good!.results[0] as { id: string } | undefined)?.id ?? null : null,
    timeline: timeline(head, jobs, made, practised),
    proposals: made.map(p => ({ id: p.id, ...named(p.symbol, p.name), side: p.side, weight_bps: p.weight, status: statusNow(p, new Date(now).toISOString()), expired_because: expiredBecause(p, new Date(now).toISOString()) })),
    no_trade: made.length || head.finishedAt === null ? null : practised ? `${PRACTICE}.` : whyNoTrade(jobs, picks!.results[0] as Picks),
  });
}
