// Two steps of the daily run, after Technicals and before the candidates: build every sheet, then ask about the names, a
// few at a time. Both can run twice: what is stored already is left alone.
import concepts from '../../../../config/sec-concepts.json' with { type: 'json' };
import prices from '../../../../config/ai-prices.json' with { type: 'json' };
import trading from '../../../../config/trading.json' with { type: 'json' };
import { tradingRules } from '@pentad/core/rules';
import type { Env } from '../env.ts';
import type { Run, StepResult } from '../pipeline/run.ts';
import { appendOnce, appendTogether } from '../storage/journal.ts';
import { pinsOfRun } from '../storage/names.ts';
import { ask, type Asked, type CallRecord, type Clock } from './ask.ts';
import { SENTIMENT_NEWS, fundamentalsSheet, leftOut, outletsOf, sentimentSheet, sheetHash, toldSec } from './build.ts';
import { d1Ledger } from './ledger.ts';
import { Meter } from './meter.ts';
import { ModelFailure, type Model } from './model.ts';
import { membersOfVersion, type Member } from '../storage/members.ts';
import { eventsAsOf, rowsAsOf } from './rows.ts';
import { agentSetups, byCode, type Models } from './setups.ts';
import { forModel, type FactSheet } from './sheet.ts';
import { NEWS_IS_USED, NEWS_NOT_USED, wordsOf } from './outlets.ts';
import { mayGoToTheModel } from './sources.ts';
import { validateFundamentals, validateSentiment, type FundamentalsVerdict, type SentimentVerdict } from './validate.ts';
import { carriedOf, companyOf, moodOf, toldWords } from './write.ts';

const CHECKS = ['fundamentals', 'sentiment'] as const;
type Check = (typeof CHECKS)[number];
const SIGNALS = tradingRules(trading).signals;

/** Names in one research step, model calls in flight, and the most calls one step may make, repeats included (ARC-005). */
export const BATCH = 10;
const IN_FLIGHT = trading.run.RESEARCH_CONCURRENCY, MOST_CALLS = 39;
/** A verdict older than this is not carried forward. */
const CARRY_DAYS = 7;
const SHEET_GROUP = 25;
/**
 * How a verdict that was carried forward is told from one that was reused because nothing changed: its call has the outcome
 * `reused` and a `reject_reason` that starts with this. It may support a hold or a sell, never a new buy.
 */
export const CARRIED = 'carried forward';

const now = (): string => new Date().toISOString();
const sheetKey = (run: Run, symbol: string, check: Check): string => `sheets/${run.londonDate}/${run.runId}/${symbol.replace('/', '-')}/${check}.json`;
/** How each story was labelled, beside the sheet, under the call its verdict points at. Ids, labels and the rule's figures, and no word of the model: with the times on the sheet the count of ENG-032 can be done again. */
export const labelsKey = (run: Pick<Run, 'londonDate' | 'runId'>, symbol: string, callId: string): string => `sheets/${run.londonDate}/${run.runId}/${symbol.replace('/', '-')}/labels-${callId.split(':').at(-1)!}.json`;

/** On a day the US market is closed only coins are researched (ARC-004). */
const researched = (run: Run, n: Member): boolean => n.assetClass === 'crypto' || run.usSession !== null;

/** What the Owner reads when the list of sources took nearly all news away (ADR-023). An evening without any story is another matter and says "No data". */
/** How the step's note begins to say it, for the log and for whoever looks for it there. */
export const NEARLY_ALL_GONE = 'ALMOST ALL NEWS IS LEFT OUT';
export const NO_NEWS_COUNTED = 'Almost no news counted this evening: the stories came from sources that are not on your list.';

/** Builds, stores and hashes both sheets of every name (ENG-030). */
export async function sheetsStep(env: Pick<Env, 'DB' | 'RAW' | 'DATA_SOURCE'>, run: Run, held: readonly string[], newsIsUsed = NEWS_IS_USED): Promise<StepResult & { whole: boolean; lasting?: string }> {
  const may = mayGoToTheModel(env.DATA_SOURCE);
  const names = (await membersOfVersion(env.DB, run.universeVersion, held)).filter(n => researched(run, n));
  const last = new Map((await env.DB.prepare(
    `SELECT f.symbol, MAX(f.as_of) AS at FROM fact_sheets f JOIN runs r ON r.id = f.run_id WHERE r.account_id = ? AND f.agent = 'fundamentals' AND f.as_of < ? GROUP BY f.symbol`,
  ).bind(run.accountId, run.asOf).all<{ symbol: string; at: string }>()).results.map(r => [r.symbol, r.at]));
  const weekAgo = new Date(Date.parse(run.asOf) - 7 * 86_400_000).toISOString();
  let items = 0, planted = 0, full = 0;
  const bad: string[] = [], thin: string[] = [], uncounted: string[] = [], seen = new Map<string, string | null>();
  let short = 0;
  const empty: Record<Check, number> = { fundamentals: 0, sentiment: 0 };
  for (let k = 0; k < names.length; k += SHEET_GROUP) {
    for (const rows of await rowsAsOf(env.DB, names.slice(k, k + SHEET_GROUP), run.asOf)) {
      const since = last.get(rows.symbol) ?? weekAgo;
      let sheets: Record<Check, FactSheet>, told = 0, own: ReadonlyMap<string, string | null> = new Map(), headlines = 0;
      const count = (): void => { told = leftOut(rows, run.asOf, may); ({ stories: own, headlines } = outletsOf(rows, run.asOf, may)); };
      try {
        if (newsIsUsed) count();
        sheets = { fundamentals: fundamentalsSheet(rows, run.asOf, since > weekAgo ? since : weekAgo, concepts, may), sentiment: sentimentSheet(newsIsUsed ? rows : { ...rows, news: [] }, run.asOf, may) };
      } catch (error) {
        // An unreadable row or an unsafe name costs this name and not the run. Its message is ours and holds no provider text.
        bad.push(`${rows.symbol}: ${error instanceof RangeError ? 'a stored row could not be read' : error instanceof Error ? error.message : 'unknown'}`);
        continue;
      }
      // News that nobody uses costs nobody a sheet: a story that can't be read only goes uncounted.
      if (!newsIsUsed) try { count(); } catch { uncounted.push(rows.symbol); }
      planted += told;
      for (const [id, source] of own) seen.set(id, source);
      if ([...own.values()].some(s => s !== null) && headlines >= SIGNALS.minLabelled && sheets.sentiment.items.length < SIGNALS.minLabelled) short++;
      if (sheets.sentiment.items.length === SENTIMENT_NEWS) full++;
      if (!sheets.fundamentals.items.some(i => i.kind === 'metric')) thin.push(rows.symbol);
      for (const check of CHECKS) {
        if (!sheets[check].items.length) empty[check]++;
        const key = sheetKey(run, rows.symbol, check);
        await env.RAW.put(key, JSON.stringify(sheets[check]), { httpMetadata: { contentType: 'application/json' } });
        await appendOnce(env.DB, 'fact_sheets', {
          id: `${run.runId}:${rows.symbol}:${check}`, run_id: run.runId, symbol: rows.symbol, agent: check, as_of: run.asOf,
          sheet_hash: await sheetHash(sheets[check]), item_count: sheets[check].items.length, r2_key: key, created_at: now(),
        });
        items++;
      }
    }
  }
  const stories = seen.size, outlets = new Map<string, number>();
  for (const source of seen.values()) if (source !== null) outlets.set(source, (outlets.get(source) ?? 0) + 1);
  const strange = [...outlets.values()].reduce((sum, n) => sum + n, 0), gone = newsIsUsed && strange > 0 && strange * 10 >= stories * 9;
  const sources = [...outlets].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 8).map(([name, count]) => ({ name, count }));
  // Said on every run, so that a check that sees nothing cannot go unnoticed.
  const notes = [`no data: Fundamentals ${empty.fundamentals}, Sentiment ${empty.sentiment} of ${names.length} names; ${full} have as many stories as fit on a sheet`,
    `${gone ? `${NEARLY_ALL_GONE}: ` : newsIsUsed ? '' : `${NEWS_NOT_USED}; `}${wordsOf({ of: stories, left: strange, sources, short })}`,
    ...(planted ? [`left out, because they tell a writer what to say: ${planted} stories`] : []), ...(uncounted.length ? [`stories that could not be read, and were not needed: ${uncounted.join(', ')}`] : []), ...bad, ...(thin.length ? [`${thin.length} of ${names.length} names have no company figures: ${thin.join(', ')}`] : [])];
  return { items, dropped: bad.length, costMicroUsd: 0, note: notes.join('; '), whole: !gone, ...(gone && { lasting: NO_NEWS_COUNTED }) };
}

export interface ResearchDeps { model: Model; models: Models; clock?: Clock; /** As in the config, unless a test says otherwise. */ newsIsUsed?: boolean }

interface Verdict { signal: string; label: string; score: number | null; bullish_pct: number | null; text: string | null; short_reason: string | null; cited: string | null }
interface Earlier extends Verdict { id: string; reused_from: string | null; sheet_hash: string; model: string; prompt_version: string; /** 1 when its run had the rules of this one: the signal is worked out by them. */ same_rules: number; since: string; /** The signal of the answer itself, before anything was taken away on a day it was carried to. */ answered: string }

/** What the second count of ENG-032 did in one step, for its note. */
interface Counted { stories: number; neutral: number; cap: number; 'too few': number; /** Answers whose labels could not be stored. */ lost: number }
const fromFundamentals = (a: FundamentalsVerdict, sheet: FactSheet): Verdict => ({ ...companyOf(a, sheet, SIGNALS), score: a.score, bullish_pct: null, cited: JSON.stringify(a.cited) });
/** `score` holds the bullish share without the busiest hours of good news: the engine reads it before a buy (ENG-040). */
function fromSentiment(a: SentimentVerdict, sheet: FactSheet, count: Counted): Verdict {
  const { signal, label, bullishPct, text, short_reason, lessened, withoutBurstPct } = moodOf(a, sheet, SIGNALS);
  count.stories += a.labels.length;
  count.neutral += a.labels.filter(l => l.label === 'neutral').length;
  if (signal !== '+' && lessened) count[lessened]++;
  return { signal, label, score: withoutBurstPct, bullish_pct: bullishPct, text, short_reason, cited: JSON.stringify(a.cited) };
}
const NO_DATA: Verdict = { signal: '=', label: 'No data', score: null, bullish_pct: null, text: null, short_reason: null, cited: null };

/** The names still to do, in the order of ENG-034: held, then pinned, then by market value, or by rank in the group when there is none (ADR-019). */
async function waiting(db: D1Database, run: Run, held: readonly string[]): Promise<{ name: Member; checks: Check[] }[]> {
  const [names, pins, verdicts, failed] = await Promise.all([
    membersOfVersion(db, run.universeVersion, held),
    pinsOfRun(db, run), // a swap during the run counts from the next one (ENG-011)
    db.prepare("SELECT symbol || ' ' || check_name AS k FROM verdicts WHERE run_id = ?").bind(run.runId).all<{ k: string }>(),
    // Asked, and nothing usable came: not asked again in this run. An 'ok' with no verdict beside it was cut off, and is.
    db.prepare("SELECT symbol || ' ' || agent AS k FROM agent_calls WHERE run_id = ? GROUP BY symbol, agent HAVING SUM(outcome IN ('ok', 'reused')) = 0").bind(run.runId).all<{ k: string }>(),
  ]);
  const done = new Set([...verdicts.results, ...failed.results].map(r => r.k));
  const pin = new Map(pins.map((symbol, k) => [symbol, k]));
  const place = (n: Member): number => (held.includes(n.symbol) ? -1 : pin.get(n.symbol) ?? 1_000);
  return names.map(name => ({ name, checks: CHECKS.filter(c => !done.has(`${name.symbol} ${c}`)) })).filter(w => w.checks.length)
    .sort((a, b) => place(a.name) - place(b.name) || (b.name.marketCapUsd ?? 0) - (a.name.marketCapUsd ?? 0) || a.name.rank - b.name.rank || (a.name.symbol < b.name.symbol ? -1 : 1));
}

/** How many names are still to do. */
export const namesLeft = async (db: D1Database, run: Run, held: readonly string[]): Promise<number> => (await waiting(db, run, held)).length;

/** Does the next names that are not done, so no step depends on another's list. */
export async function researchStep(env: Pick<Env, 'DB' | 'RAW'>, run: Run, held: readonly string[], deps: ResearchDeps): Promise<StepResult> {
  const db = env.DB;
  const batch = (await waiting(db, run, held)).slice(0, BATCH);
  const setups = agentSetups(deps.models);
  const clock = deps.clock ?? { now: () => Date.now(), sleep: (ms: number) => new Promise<void>(done => { setTimeout(done, ms); }) };
  const meter = new Meter(trading.budgets.AI_DAILY_BUDGET_USD, d1Ledger(db, run.londonDate), prices);
  let made = 0;
  const model: Model = r => (++made > MOST_CALLS ? Promise.reject(new ModelFailure('too many calls in one step')) : deps.model(r));

  const counted: Counted = { stories: 0, neutral: 0, cap: 0, 'too few': 0, lost: 0 };
  let items = 0, cost = 0;
  const left: string[] = [];
  const one = async (name: Member, check: Check): Promise<void> => {
    const { symbol } = name, base = `${run.runId}:${symbol}:${check}`, setup = setups[check];
    const earlier = await db.prepare(
      `SELECT v.id, v.reused_from, v.signal, v.label, v.score, v.bullish_pct, v.text, v.short_reason, v.cited, c.sheet_hash, c.model, c.prompt_version, r.rules_hash IS (SELECT n.rules_hash FROM runs n WHERE n.id = ?4) AS same_rules,
         COALESCE((SELECT a.signal FROM verdicts a WHERE a.id = v.reused_from), v.signal) AS answered,
         (SELECT o.london_date FROM verdicts w JOIN runs o ON o.id = w.run_id WHERE w.id = COALESCE(v.reused_from, v.id)) AS since
       FROM verdicts v JOIN runs r ON r.id = v.run_id JOIN agent_calls c ON c.id = v.agent_call_id
       WHERE r.account_id = ?1 AND v.symbol = ?2 AND v.check_name = ?3 AND v.run_id <> ?4 AND r.london_date <= ?5 AND ${byCode('c.prompt_version')} ORDER BY r.london_date DESC, v.rowid DESC LIMIT 1`,
    ).bind(run.accountId, symbol, check, run.runId, run.londonDate).first<Earlier>();

    type Call = Omit<CallRecord, 'outcome'> & { outcome: string };
    /** A name's calls and the verdict they led to, all or none: a refused answer alone on record would read as "asked, and nothing usable came". */
    const store = async (calls: readonly Call[], v: Verdict | null, reusedFrom: string | null = null): Promise<void> => {
      const rows = calls.map(c => ['agent_calls', { run_id: run.runId, symbol, ...c, created_at: now() }] as const);
      await appendTogether(db, v === null ? rows : [...rows, ['verdicts', {
        id: base, run_id: run.runId, symbol, check_name: check, signal: v.signal, label: v.label, score: v.score, bullish_pct: v.bullish_pct,
        text: v.text, short_reason: v.short_reason, cited: v.cited, reused_from: reusedFrom, agent_call_id: calls.at(-1)?.id ?? null, created_at: now(),
      }]]);
      cost += calls.reduce((sum, c) => sum + (c.cost_micro_usd ?? 0), 0);
      if (v) items++;
    };
    /** The last verdict again, under this run. It points at the run whose answer it was. `why` is null when the sheet has not changed. */
    const again = (from: Earlier, why: 'AI budget' | 'market closed' | null, calls: readonly Call[] = []): Promise<void> =>
      store([...calls, { id: `${base}:again`, agent: check, model: from.model, prompt_version: from.prompt_version, sheet_hash: from.sheet_hash, tokens_in: 0, tokens_out: 0, cost_micro_usd: 0, latency_ms: 0, outcome: 'reused', reject_reason: why && `${CARRIED}: ${why}` }], from, from.reused_from ?? from.id);
    /** An earlier day's verdict stands in. A grave event that stands today takes its "+" away, as it would from a new one (ADR-024). */
    const carry = async (from: Earlier, why: 'AI budget' | 'market closed', calls: readonly Call[] = []): Promise<void> =>
      again(check === 'fundamentals' && from.signal === '+' && name.assetClass === 'us_equity' ? carriedOf(from, toldSec((await eventsAsOf(db, [symbol], run.asOf)).get(symbol) ?? null, run.asOf)) : from, why, calls);
    /** No question was put, and why. On record, so that the name is done for this run and does not take a later step's place. */
    const notAsked = async (id: string, why: string): Promise<void> => {
      await store([{ id: `${base}:${id}`, agent: check, model: setup.model, prompt_version: setup.promptVersion, sheet_hash: '', tokens_in: null, tokens_out: null, cost_micro_usd: null, latency_ms: null, outcome: 'error', reject_reason: why }], null);
      left.push(`${symbol} ${check}: ${why}`);
    };
    // Counted from the run whose answer it was: a verdict cannot stay young by being carried.
    const recent = earlier && Date.parse(run.londonDate) - Date.parse(earlier.since) <= CARRY_DAYS * 86_400_000 ? earlier : null;

    // Nothing is asked, and nothing of a day with news is carried on.
    if (check === 'sentiment' && !(deps.newsIsUsed ?? NEWS_IS_USED)) { await store([], { ...NO_DATA, text: NEWS_NOT_USED, short_reason: NEWS_NOT_USED.split(':')[0]! }); return; }
    if (!researched(run, name)) {
      if (recent) await carry(recent, 'market closed'); else await notAsked('closed', 'market closed, nothing recent to carry forward');
      return;
    }
    const stored = await db.prepare('SELECT sheet_hash, item_count, r2_key FROM fact_sheets WHERE id = ?').bind(base).first<{ sheet_hash: string; item_count: number; r2_key: string }>();
    if (!stored) { await notAsked('not-made', 'no sheet could be built'); return; }
    if (earlier?.sheet_hash === stored.sheet_hash && earlier.model === setup.model && earlier.prompt_version === setup.promptVersion && earlier.same_rules && earlier.signal === earlier.answered) { await again(earlier, null); return; }

    const body = await env.RAW.get(stored.r2_key);
    if (!body) throw new Error(`the sheet of ${symbol} ${check} is missing from storage`);
    const sheet = await body.json<FactSheet>();
    if (stored.item_count === 0) { await store([], { ...NO_DATA, text: toldWords(sheet.told_sec) || null }); return; }
    const askDeps = { model, meter, clock };
    const got: { asked: Asked<unknown>; verdict: Verdict | null } = check === 'fundamentals'
      ? await ask(setups.fundamentals, base, forModel(sheet), stored.sheet_hash, raw => validateFundamentals(raw, sheet, SIGNALS), askDeps).then(a => ({ asked: a, verdict: a.answer && fromFundamentals(a.answer, sheet) }))
      : await ask(setups.sentiment, base, sheet, stored.sheet_hash, raw => validateSentiment(raw, sheet), askDeps).then(async a => {
        // Written once. Losing them costs a later count and no verdict, so a store that fails is only counted.
        if (a.answer) {
          const kept = JSON.stringify({ sheet_hash: stored.sheet_hash, rules: SIGNALS, labels: a.answer.labels });
          await env.RAW.put(labelsKey(run, symbol, a.calls.at(-1)!.id), kept, { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/json' } }).catch(() => { counted.lost++; });
        }
        return { asked: a, verdict: a.answer && fromSentiment(a.answer, sheet, counted) };
      });
    const { calls } = got.asked;
    if (got.verdict) { await store(calls, got.verdict); return; }
    const why = 'why' in got.asked ? got.asked.why : 'error';
    // Not reached for want of budget: the last verdict stands in. A call that failed or was refused leaves no verdict.
    if (why === 'budget' && recent) { await carry(recent, 'AI budget', calls); return; }
    await store(calls, null);
    left.push(`${symbol} ${check}: ${{ budget: 'the AI budget is used up', rejected: 'the answer was refused', error: 'the call failed' }[why]}`);
  };

  const jobs = batch.flatMap(({ name, checks }) => checks.map(c => [name, c] as const));
  // Every job is let finish before an error stops the step, so no paid answer is thrown away with it.
  const errors: unknown[] = [];
  await Promise.all(Array.from({ length: IN_FLIGHT }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await one(...job).catch((e: unknown) => { errors.push(e); });
  }));
  if (errors.length) throw errors[0];
  return { items, dropped: left.length, costMicroUsd: cost, note: [...(counted.stories ? [`news asked about: ${counted.stories} stories, ${counted.neutral} neutral; "+" taken away: ${counted.cap} by the cap, ${counted['too few']} for too few stories`] : []), ...(counted.lost ? [`labels not stored: ${counted.lost} answers`] : []), ...left].join('; ') || null };
}

export interface ResearchSummary {
  /** Checks with a verdict on today's sheet, asked or reused, out of all the checks there were to do: "N of M researched" (ENG-034). */
  researched: number;
  total: number;
  reused: number;
  /** Carried forward because the budget ran out or the market is closed. Not in `reused`. */
  carried: number;
  noData: number;
  costMicroUsd: number;
  /** One line an agent, for the dry run's report (AGT-050). */
  agents: { agent: string; calls: number; tokensIn: number; tokensOut: number; costMicroUsd: number }[];
  /** Refused answers by reason, repeats included: what the validators cost. */
  refused: Record<string, number>;
}

export async function researchSummary(db: D1Database, run: Run, held: readonly string[]): Promise<ResearchSummary> {
  const [names, verdicts, agents, refused] = await Promise.all([
    membersOfVersion(db, run.universeVersion, held),
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(v.reused_from IS NOT NULL AND c.reject_reason IS NULL), 0) AS reused, COALESCE(SUM(v.reused_from IS NOT NULL AND c.reject_reason IS NOT NULL), 0) AS carried, COALESCE(SUM(v.label = 'No data'), 0) AS noData FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ? AND v.check_name <> 'technicals'").bind(run.runId).first<{ n: number; reused: number; carried: number; noData: number }>(),
    db.prepare("SELECT agent, COUNT(*) AS calls, COALESCE(SUM(tokens_in), 0) AS tokensIn, COALESCE(SUM(tokens_out), 0) AS tokensOut, COALESCE(SUM(cost_micro_usd), 0) AS costMicroUsd FROM agent_calls WHERE run_id = ? AND outcome NOT IN ('reused', 'skipped_budget') AND sheet_hash <> '' GROUP BY agent ORDER BY agent").bind(run.runId).all<ResearchSummary['agents'][number]>(),
    db.prepare("SELECT CASE WHEN instr(reject_reason, ': ') > 0 THEN substr(reject_reason, 1, instr(reject_reason, ': ') - 1) ELSE reject_reason END AS reason, COUNT(*) AS n FROM agent_calls WHERE run_id = ? AND outcome = 'rejected' GROUP BY 1 ORDER BY 1").bind(run.runId).all<{ reason: string; n: number }>(),
  ]);
  const { n, reused, carried, noData } = verdicts!;
  return {
    researched: n - carried, total: names.length * CHECKS.length, reused, carried, noData, agents: agents.results,
    costMicroUsd: agents.results.reduce((sum, a) => sum + a.costMicroUsd, 0), refused: Object.fromEntries(refused.results.map(r => [r.reason, r.n])),
  };
}

/**
 * What the run says about its research, read from the journal, so that a step that was cut off and tried again changes
 * nothing. The run is not whole when a call failed, the budget ran out, a name had no sheet or was not reached, or more than
 * half of the answers were refused. A closed market and a refused answer here and there are as they should be.
 */
export async function researchReport(db: D1Database, run: Run, held: readonly string[]): Promise<StepResult & { whole: boolean }> {
  const [{ researched, total, carried }, ended, left] = await Promise.all([
    researchSummary(db, run, held),
    db.prepare(
      `SELECT COALESCE(SUM(outcome = 'error' AND sheet_hash <> ''), 0) AS failed, COALESCE(SUM(reject_reason = 'no sheet could be built'), 0) AS noSheet, COALESCE(SUM(outcome = 'rejected'), 0) AS refused, COALESCE(SUM(budget), 0) AS budget
       FROM (SELECT outcome, sheet_hash, reject_reason, MAX(outcome = 'skipped_budget') OVER (PARTITION BY symbol, agent) AS budget, ROW_NUMBER() OVER (PARTITION BY symbol, agent ORDER BY rowid DESC) AS last
         FROM agent_calls WHERE run_id = ? AND agent IN ('fundamentals', 'sentiment')) WHERE last = 1`,
    ).bind(run.runId).first<{ failed: number; noSheet: number; refused: number; budget: number }>(),
    namesLeft(db, run, held),
  ]);
  const { failed, noSheet, refused, budget } = ended!;
  const notes = [`${researched} of ${total} researched`, carried && `${carried} carried forward`, failed && `the call failed for ${failed}`, budget && `the AI budget was used up for ${budget}`, refused && `the answer was refused for ${refused}`, noSheet && `no sheet for ${noSheet}`, left && `${left} names were not reached`];
  return { items: researched, dropped: total - researched - carried, costMicroUsd: 0, note: notes.filter(Boolean).join('; '), whole: failed + budget + noSheet + left === 0 && 2 * refused <= total };
}
