// The Cloudflare side of the long work: Workflows with the London date in their id, so that a day has one run however often it
// is started; and the crons that start three of them. The replay is started by hand only.
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig, type WorkflowStepContext } from 'cloudflare:workers';
import trading from '../../../../config/trading.json';
import { agentDeps } from '../agents/deps.ts';
import { PROMPT_VERSION } from '../agents/setups.ts';
import { researchSteps } from '../agents/steps.ts';
import { deskFor } from '../broker/desk.ts';
import type { Desk } from '../broker/state.ts';
import type { Env } from '../env.ts';
import { gradeStep } from '../pipeline/grading.ts';
import { STEPS } from '../pipeline/spend.ts';
import { weekEndBefore, writeWeekly } from '../pipeline/weekly.ts';
import { technicalsStep } from '../pipeline/technicals.ts';
import { AlpacaAssets, AlpacaPrices } from '../providers/alpaca.ts';
import { ProviderClient } from '../providers/client.ts';
import { ProviderReference } from '../providers/reference.ts';
import { SecFacts } from '../providers/sec.ts';
import { ensureAccount, theAccount } from '../storage/account.ts';
import { notify } from '../storage/notify.ts';
import { heldNames } from '../storage/names.ts';
import { lastChange, openMembers } from '../storage/universe.ts';
import { NOT_LISTED, buildUniverse, leftOut, listClient, type Built } from './build-universe.ts';
import { few } from './collect.ts';
import { dailyRun, ranAs, type Steps, type ThinkingStep } from './daily.ts';
import { TRIES, decidingSteps, heldAt } from './deciding.ts';
import { ASKED, keepWaiting, letIn, newListNotice } from './let-in.ts';
import { checkMoney } from '../ops/money-agrees.ts';
import { checkJournal, checkLock } from '../ops/watchdog.ts';
import { together } from '../together.ts';
import { onD1, onR2, sealJournal } from '../storage/manifest.ts';
import { tellIfNoRun, tellMissed } from './end.ts';
import { checkExport } from './check-export.ts';
import { writeExport } from './export.ts';
import { WAITS_AS, EXPORT_CHECK, lastExportCheck, recordDrops, recordJob } from './record.ts';
import { dryRunSteps } from './dry-run.ts';
import { replayRun } from './replay.ts';
import { london, mayRunFor, runDate } from './schedule.ts';
import { logError, nameOf } from '../log.ts';

type Day = { londonDate: string; /** `ranAs` when the timer started it. */ settings?: string };
const CONFIG: WorkflowStepConfig = { retries: { limit: TRIES - 1, delay: '20 seconds', backoff: 'exponential' }, timeout: '10 minutes' };
/** Every result of a step here is plain data; Cloudflare's type cannot see that through a generic. */
export const doIn = (step: WorkflowStep) => <T>(name: string, work: (attempt: number) => Promise<T>): Promise<T> =>
  (step as unknown as { do(n: string, c: WorkflowStepConfig, w: (ctx: WorkflowStepContext) => Promise<T>): Promise<T> }).do(name, CONFIG, ctx => work(ctx.attempt));

/**
 * Does the work of one Workflow and then writes down how many steps it had (OPS-041), sleeps too and tries not. A Workflow that is taken up
 * again asks for the same steps in the same order, so the count comes out the same. Writing it is the last step; if that fails, only the count is lost.
 */
export async function counted<T>(env: Pick<Env, 'DB'>, step: WorkflowStep, id: string, work: (steps: Steps) => Promise<T>): Promise<T> {
  let n = 0;
  const inStep = doIn(step), at = (): string => new Date().toISOString();
  try {
    return await work({ do: (name, w) => { n++; return inStep(name, w); }, sleep: (name, ms) => { n++; return step.sleep(name, ms); } });
  } finally {
    const items = n + 1;
    await inStep('count of steps', () => recordJob(env.DB, { id: `${id}:steps`, runId: id, step: STEPS, startedAt: at(), finishedAt: at(), ok: true, items, dropped: 0, costMicroUsd: 0, note: null })).catch((error: unknown) => { logError('steps', error); });
  }
}

/**
 * The steps that think, in the agreed order:
 *   technicals · sheets · research, 10 names a step · candidates · manager · loss_check · publish (these four once deskFor gives a desk; before that production makes dry runs, run/dry-run.ts) · grading
 * Before `positions` comes part_filled_buys.
 */
const thinkingSteps = (env: Env, desk: Desk | null): ThinkingStep[] => [
  { name: 'technicals', work: (run, held) => technicalsStep(env, run, held) },
  ...researchSteps(env),
  ...(desk ? decidingSteps(env, desk, () => agentDeps(env)) : dryRunSteps(env, () => agentDeps(env))),
  { name: 'grading', work: run => gradeStep(env, run) },
];

const sealIn = ({ DB, RAW }: Env, date: string, now: string): ReturnType<typeof sealJournal> => sealJournal({
  query: onD1(DB), files: onR2(RAW), put: async (key, text) => { await RAW.put(key, text, { httpMetadata: { contentType: 'application/json' } }); },
  add: async row => { await DB.prepare(`INSERT INTO journal_manifests (${Object.keys(row).join(', ')}) SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM journal_manifests WHERE london_date = ?)`).bind(...Object.values(row), row.london_date!).run(); },
}, date, now);

export class DailyRun extends WorkflowEntrypoint<Env, Day> {
  override run(event: Readonly<WorkflowEvent<Day>>, step: WorkflowStep): Promise<unknown> {
    return counted(this.env, step, event.instanceId, steps => this.evening(event, steps));
  }

  private async evening(event: Readonly<WorkflowEvent<Day>>, steps: Steps): Promise<unknown> {
    const desk = deskFor(this.env);
    const { londonDate } = event.payload, done = await dailyRun({ env: this.env, steps, londonDate, startedWith: event.payload.settings, ...(desk && { positions: () => heldAt(desk) }), thinking: thinkingSteps(this.env, desk), promptVersion: PROMPT_VERSION, seal: (date, now) => sealIn(this.env, date, now) });
    // A weekly report that could not be written on Saturday is written now (SCR-020). It is no part of the run and changes nothing of how that ended.
    if (done.status !== 'refused') await steps.do('missing weekly report', () => writeWeekly({ DB: this.env.DB, RAW: this.env.RAW }, weekEndBefore(londonDate), () => new Date().toISOString())).catch((error: unknown) => { logError('weekly', error); });
    return done;
  }
}

/** `letIn` is the name of a list that waits, given by hand and never by the cron: docs/80-runbook.md (ADR-019). Then nothing is built. */
export class BuildUniverse extends WorkflowEntrypoint<Env, Day & { letIn?: string }> {
  override run(event: Readonly<WorkflowEvent<Day & { letIn?: string }>>, step: WorkflowStep): Promise<unknown> {
    return counted(this.env, step, event.instanceId, steps => this.build(event, steps));
  }

  private async build(event: Readonly<WorkflowEvent<Day & { letIn?: string }>>, steps: Steps): Promise<unknown> {
    const { londonDate, letIn: name } = event.payload;
    // Each build has a row and a notice of its own, also the second one of a day.
    const id = event.instanceId;
    const made: ProviderClient[] = [];
    /** Every call a step gave up on is on record, also when the step then failed (DAT-004). */
    const inStep = <T>(name: string, work: () => Promise<T>): Promise<T> => steps.do(name, async () => {
      const before = made.length;
      try { return await work(); } finally { await recordDrops(this.env.DB, id, name, made.slice(before).flatMap(c => c.drops), at()); }
    });
    const at = (): string => new Date().toISOString();
    if (!(await inStep('day', () => Promise.resolve(mayRunFor(londonDate, Date.now()))))) return { outcome: 'refused day' };
    const startedAt = await inStep('start', () => Promise.resolve(at()));
    const write = (ok: boolean, items: number, dropped: number, note: string): Promise<void> =>
      recordJob(this.env.DB, { id, runId: id, step: 'universe', startedAt, finishedAt: at(), ok, items, dropped, costMicroUsd: 0, note });
    const sources = (): ReturnType<Parameters<typeof buildUniverse>[0]['sources']> => {
      const client = listClient(this.env);
      made.push(client);
      return { assets: new AlpacaAssets(client), reference: new ProviderReference(client), companies: new SecFacts(client), prices: new AlpacaPrices(client), drops: client.drops };
    };
    /** The Owner hears of it in the app: a public issue is not the place (ADR-013). */
    const tell = async (why: string): Promise<void> => notify(this.env.DB, {
      accountId: await ensureAccount(this.env), kind: 'universe_refused', category: 'research', title: 'The list of names was not renewed',
      body: `Building a new list ${why}. Pentad goes on with the list it has.`, link: '/agents', dedupeKey: id,
    }, at());
    if (name !== undefined) {
      const done = await inStep('let in', async () => letIn({ db: this.env.DB, bucket: this.env.RAW, name, londonDate, now: startedAt, accountId: await ensureAccount(this.env) }));
      await inStep('record', () => (done.outcome === 'saved' ? write(true, done.members, 0, `let in by hand: the list ${name}`) : write(false, 0, 0, `not let in: ${done.reason}`)));
      if (done.outcome === 'refused') await inStep('tell', async () => notify(this.env.DB, {
        accountId: await ensureAccount(this.env), kind: 'universe_refused', category: 'research', title: 'The list of names was not let in', body: `${done.reason[0]!.toUpperCase()}${done.reason.slice(1)}. Nothing was changed.`, link: '/agents', dedupeKey: id,
      }, at()));
      return { outcome: done.outcome };
    }
    let built: Built;
    try {
      built = await buildUniverse({ db: this.env.DB, londonDate, now: at, sources, step: inStep, keep: w => keepWaiting(this.env.RAW, w) });
    } catch (error) {
      logError('universe', error, { run: id });
      await inStep('record', () => write(false, 0, 0, `could not be built (${nameOf(error)}); the one in force stays`));
      await inStep('tell', () => tell('could not be finished'));
      return { outcome: 'failed' };
    }
    const names = (all: { symbol: string }[]): string => all.map(n => n.symbol).join(', ');
    const unread = built.unread.length > 0 && `${built.unread.length} without a whole record at SEC: ${few(built.unread)}`;
    const unpriced = built.unpriced.length > 0 && `${built.unpriced.length} without a price on most of the last 30 days: ${few(built.unpriced)}`;
    const coinDays = built.coinDays && `${built.coinDays.usual} of ${built.coinDays.of} coins had a usual day`;
    const unlisted = built.dropped.filter(d => d.reason === NOT_LISTED), notListed = unlisted.length > 0 && `${unlisted.length} not in Alpaca's list: ${few(unlisted.map(d => d.symbol))}`;
    await inStep('record', () => (built.outcome === 'refused'
      ? write(false, 0, built.dropped.length, [built.waits?.first ? `${built.waits.members} names, not in force: ${built.reason}` : `refused: ${built.reason}; the one in force stays`, built.waits && `${WAITS_AS}${built.waits.name}`, unread, unpriced, coinDays, notListed].filter(Boolean).join('; '))
      : write(true, built.members, built.dropped.length, [`${Math.round(built.changedPct)}% changed`, built.rankBy === 'dollars_traded' && 'ranked by dollars traded', unread, unpriced, coinDays, notListed, built.moved.length && `changed country: ${names(built.moved)}`, built.renamed.length && `shown by another name: ${names(built.renamed)}`].filter(Boolean).join('; '))));
    if (built.outcome === 'refused' && built.waits?.first) {
      const { count, words } = leftOut(built.dropped), { members } = built.waits;
      await inStep('tell', async () => notify(this.env.DB, {
        accountId: await ensureAccount(this.env), kind: 'universe_first', category: 'research', title: 'The first list of names is ready to read', link: '/agents', dedupeKey: id,
        body: `${members} names. ${count ? `${count} ${count === 1 ? 'was' : 'were'} left out. ${words[0]!.toUpperCase()}${words.slice(1)}.` : 'None was left out for want of an answer.'} No daily run starts before you use this list, on Agents.`,
      }, at()));
    } else if (built.outcome === 'refused') { const { reason, waits } = built; await inStep('tell', () => tell(`was stopped: ${reason}${waits ? '. The new list waits for you on Agents' : ''}`)); }
    // It came into force by itself. When it was asked for in the app the Owner hears of it in any case; the month's own is told when it changed something.
    if (built.outcome === 'saved') await inStep('tell', async () => {
      const accountId = await ensureAccount(this.env), [change, held] = await Promise.all([lastChange(this.env.DB), heldNames(this.env.DB, accountId)]), byTap = id.startsWith(ASKED);
      if (change?.version === built.version && (byTap || change.came.length + change.went.length)) await notify(this.env.DB, newListNotice({ accountId, version: built.version, builtOn: londonDate, came: change.came.length, went: change.went.length, held: change.went.filter(s => held.has(s)).length, byTap }), at());
    });
    return { outcome: built.outcome };
  }
}

/** By hand: `wrangler workflows trigger pentad-preview-replay --id replay-<today's date in London>`. */
export class Replay extends WorkflowEntrypoint<Env> {
  override run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep): Promise<unknown> {
    return counted(this.env, step, event.instanceId, steps => replayRun({ env: this.env, steps, id: event.instanceId, now: () => Date.now(), client: () => new ProviderClient(this.env) }));
  }
}

/** On Sundays, the first time, and every night after one that found a fault or was missed: whether the newest export is one that can be trusted. The Owner is told when it is not. Never throws for what it finds. */
async function checkWeekly(env: Env, londonDate: string, key: string): Promise<void> {
  const last = await lastExportCheck(env.DB);
  if (last?.ok && new Date(londonDate).getUTCDay() !== 0 && Date.parse(londonDate) - Date.parse(last.night) < 7 * 86_400_000) return;
  const startedAt = new Date().toISOString(), id = `${EXPORT_CHECK}${londonDate}`;
  const got = await checkExport(env.RAW, key).catch((error: unknown) => ({ tables: 0, rows: 0, evenings: 0, faults: [`it could not be read (${error instanceof Error ? error.name : 'unknown'})`] }));
  await recordJob(env.DB, { id, runId: id, step: 'export check', startedAt, finishedAt: new Date().toISOString(), ok: !got.faults.length, items: got.rows, dropped: got.faults.length, costMicroUsd: 0,
    note: got.faults.length ? `${key}: ${got.faults.join('; ')}` : `${key}: ${got.tables} tables; the last ${got.evenings} evenings fit their manifests` });
  const accountId = await theAccount(env.DB);
  if (got.faults.length && accountId) await notify(env.DB, { accountId, kind: 'export_broken', category: 'research', title: 'The backup has a fault', body: 'The check of it found that the newest backup may not be complete. Pentad itself goes on as before.', link: '/agents', dedupeKey: id }, startedAt);
}

/** Every day, on sample data too: the Owner's pins, passkeys and settings are real either way. */
export class ExportDatabase extends WorkflowEntrypoint<Env, Day> {
  override run(event: Readonly<WorkflowEvent<Day>>, step: WorkflowStep): Promise<unknown> {
    return counted(this.env, step, event.instanceId, steps => this.export(event, steps));
  }

  private async export(event: Readonly<WorkflowEvent<Day>>, steps: Steps): Promise<unknown> {
    // By the timer `export-<day>`. One started by hand after it failed has an id of its own, so that its result counts too.
    const { londonDate } = event.payload, inStep = <T>(name: string, work: () => Promise<T>): Promise<T> => steps.do(name, work), id = event.instanceId;
    const startedAt = await inStep('start', () => Promise.resolve(new Date().toISOString()));
    const write = (ok: boolean, items: number, note: string): Promise<void> =>
      recordJob(this.env.DB, { id, runId: id, step: 'export', startedAt, finishedAt: new Date().toISOString(), ok, items, dropped: 0, costMicroUsd: 0, note });
    try {
      const done = await inStep('export', () => writeExport({ db: this.env.DB, bucket: this.env.RAW }, londonDate, startedAt));
      await inStep('record', () => write(!done.unfit.length, done.rows, `${done.key}; file ${done.bytes} bytes; database ${done.databaseBytes} bytes${done.unfit.length ? `; cannot be restored: a row that is too long or has a zero byte in ${done.unfit.join(', ')}` : ''}`));
      await inStep('check', () => checkWeekly(this.env, londonDate, done.key));
      return { outcome: 'done' };
    } catch (error) {
      await inStep('record failure', () => write(false, 0, `no export today (${error instanceof Error ? error.name : 'unknown'}); the ones before it stay`));
      return { outcome: 'failed' };
    }
  }
}

export type Started = 'started' | 'exists' | 'not now' | 'off';
export async function startOnce(workflow: Workflow<Day>, id: string, londonDate: string, settings?: string): Promise<Started> {
  try {
    await workflow.create({ id, params: { londonDate, ...(settings !== undefined && { settings }) } });
    return 'started';
  } catch (error) {
    // Asked, not guessed from the message: an id that is taken is fine, anything else is not.
    if (await workflow.get(id).then(() => true, () => false)) return 'exists';
    throw error;
  }
}

/** Starts the run when this cron is the one that reads 21:15 in London (ARC-003). A run that exists is left to go on (ARC-002). */
export async function startDaily(env: Env, scheduledMs: number): Promise<Started> {
  const londonDate = runDate(scheduledMs, trading.run.RUN_TIME_LONDON);
  if (!londonDate) return 'not now';
  // On sample data there is nothing to collect.
  if (env.DATA_SOURCE !== 'live' || !env.DAILY_RUN) return 'off';
  try {
    return await startOnce(env.DAILY_RUN, `daily-${londonDate}`, londonDate, ranAs(env));
  } catch (error) {
    await tellMissed(env.DB, londonDate, 'It could not start.', new Date(scheduledMs).toISOString());
    throw error;
  }
}

/** On the first Saturday of the month (ENG-005), and on any Saturday while there is no universe at all. */
export async function startUniverse(env: Env, scheduledMs: number): Promise<Started> {
  if (env.DATA_SOURCE !== 'live' || !env.BUILD_UNIVERSE) return 'off';
  const londonDate = london(scheduledMs).date;
  if (Number(londonDate.slice(8)) > 7 && (await openMembers(env.DB)).length) return 'not now';
  return startOnce(env.BUILD_UNIVERSE, `universe-${londonDate}`, londonDate);
}

export async function startExport(env: Env, scheduledMs: number): Promise<Started> {
  if (!env.EXPORT_DATABASE) return 'off';
  const londonDate = london(scheduledMs).date;
  return startOnce(env.EXPORT_DATABASE, `export-${londonDate}`, londonDate);
}

/** In the night: was there a run last evening at all, does the journal still add up from its first day, and does its lock hold (OPS-001)? And is the same money the same on every screen (APP-251)? */
export async function checkNight(env: Env, scheduledMs: number): Promise<Started> {
  const now = new Date(scheduledMs).toISOString(), live = env.DATA_SOURCE === 'live';
  // The lock is tried after the look, so that nothing here can change what the look sees.
  const journal = async (): Promise<void> => { try { if (live) await checkJournal(env, now); } finally { await checkLock(env, now); } };
  // It is looked at again tomorrow, and the watchdog shows a look that did not come.
  await together(live ? tellIfNoRun(env.DB, london(scheduledMs - 86_400_000).date, now) : Promise.resolve(), journal(), live ? checkMoney(env, now) : Promise.resolve());
  return live ? 'not now' : 'off';
}

/** Both of the night's jobs: one that fails never keeps the other from starting. */
export async function startNight(env: Env, scheduledMs: number): Promise<Started> {
  const exported = startExport(env, scheduledMs);
  await together(exported, checkNight(env, scheduledMs));
  return exported;
}

/** Saturday's jobs: one that fails never keeps the other from being done. The report is of the week that ended last night (SCR-020). */
export async function startSaturday(env: Env, scheduledMs: number): Promise<Started> {
  // Loud, and in the log by its name: on another day the month's list and the week's report would be of the wrong days, and nobody would see it.
  if (new Date(scheduledMs).getUTCDay() !== 6) throw Object.assign(new Error("Saturday's jobs were called on another day"), { name: 'NotSaturday' });
  const [universe, report] = await Promise.allSettled([
    startUniverse(env, scheduledMs),
    env.DATA_SOURCE === 'live' ? writeWeekly({ DB: env.DB, RAW: env.RAW }, london(scheduledMs - 86_400_000).date, () => new Date().toISOString()) : null,
  ]);
  if (universe.status === 'rejected') throw universe.reason;
  if (report.status === 'rejected') throw report.reason;
  return universe.value;
}

/** As they stand in wrangler.jsonc. 7 is Saturday: Cloudflare counts a week's days from 1, Sunday. */
const SATURDAY = '30 6 * * 7', NIGHT = '20 3 * * *', EVENING = ['15 20 * * *', '15 21 * * *'];
/** One that isn't known starts nothing and is in the log: the two places where a cron is written have come apart. */
export async function onSchedule(cron: string, scheduledMs: number, env: Env): Promise<Started> {
  if (cron === SATURDAY) return startSaturday(env, scheduledMs);
  if (cron === NIGHT) return startNight(env, scheduledMs);
  if (EVENING.includes(cron)) return startDaily(env, scheduledMs);
  throw Object.assign(new Error('no work belongs to this cron'), { name: 'UnknownCron' });
}
