// The evening run (docs/20-architecture.md section 2). Every stage has a fixed name, can be repeated, and writes its own
// job_runs row. A stage that fails for good marks the run degraded and the ones after it still run (ARC-001).
import type { AssetClass } from '@pentad/core/indicators';
import trading from '../../../../config/trading.json';
import type { Env } from '../env.ts';
import type { Run, StepResult } from '../pipeline/run.ts';
import type { ClientOptions } from '../providers/client.ts';
import { credentialsFor } from '../providers/endpoints.ts';
import { ProviderClient, SWITCHED_OFF } from '../providers/client.ts';
import { ensureAccount } from '../storage/account.ts';
import { appendOnce } from '../storage/journal.ts';
import { membersOfVersion } from '../storage/members.ts';
import type { Sealed } from '../storage/manifest.ts';
import { notify } from '../storage/notify.ts';
import { pinnedNames, shownNames } from '../storage/names.ts';
import { sharesWithAlerts } from '../storage/alerts.ts';
import { companyNames, versionOn } from '../storage/universe.ts';
import { NEWS_READ, OLDER_READ, markNews, markOlder, newsSince, recordDrops, recordJob, unreadBack } from './record.ts';
import { alertSplits, backupNews, calendar, coinDays, coinPrices, comparedPrices, eventNumbers, events, facts, few, filings, findGaps, goneTitle, history, news, newsBefore, priceChanges, pricesReadyAt, pricesThere, releases, secIds, sharePrices, sweep, sweepToday, type Collect, type Market, type Outcome, type Priced } from './collect.ts';
import { MOVED, PRICE_CHECK } from './tries.ts';
import { moveSentence, utcDays, type Move } from './history.ts';
import { end, event, hadBroker, reviewed, runIdOf, tellIfNoRun, tellMissed, tellProposals } from './end.ts';
import { mayRunFor, nextRunIsDue } from './schedule.ts';
import { logError, nameOf } from '../log.ts';
import { rulesHash, settingsOf } from './trial-settings.ts';

/** What the run needs of a Workflow: a step's result is kept, so a later failure never repeats it. */
export interface Steps {
  do<T>(name: string, work: (/** Which try this is, from 1. */ attempt?: number) => Promise<T>): Promise<T>;
  /** For a length of time above zero. */
  sleep(name: string, ms: number): Promise<void>;
}

/** What an evening runs as: where its data, its orders and its mode come from, which models it asks, and which version of the code. A run keeps to what it was started as. */
export const ranAs = (env: Pick<Env, 'DATA_SOURCE' | 'BROKER' | 'TRADING_MODE' | 'AI_MODEL_RESEARCH' | 'AI_MODEL_MANAGER' | 'BUILD'>): string =>
  `${env.DATA_SOURCE} ${env.BROKER} ${env.TRADING_MODE} ${env.AI_MODEL_RESEARCH} ${env.AI_MODEL_MANAGER} ${env.BUILD}`;
class SettingsChanged extends Error { override name = 'SettingsChanged'; }

export interface DailyDeps {
  env: Env;
  steps: Steps;
  londonDate: string;
  /** `ranAs` when it was started. Without it the first step's own counts. */
  startedWith?: string | undefined;
  options?: ClientOptions;
  /** What is held at the broker. Null, or no source at all, means not known, which is never the same as none. */
  positions?: () => Promise<Held[] | null>;
  /** What comes after the collect steps, in order. They get what is researched beside the list: what is held, and pinned names that left it. Without the holdings when the positions are not known: the run is degraded then. */
  thinking?: ThinkingStep[];
  /** After the run's end, however it ended: the day's manifest of the journal (JRN-003). */
  seal?: (londonDate: string, now: string) => Promise<Sealed>;
  promptVersion?: string;
}

export interface ThinkingStep { name: string; /** It chooses or publishes, so it is not done any more once the next evening's run is due. */ decides?: boolean; work: (run: Run, /** And pinned names that left the list. */ held: string[], /** Which try this is, from 1. */ attempt?: number) => Promise<StepResult & { /** False when the run is degraded because of this step. */ whole?: boolean }> }

export interface Held { symbol: string; assetClass: AssetClass }

const inGroups = <T>(all: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(all.length / size) }, (_, k) => all.slice(k * size, (k + 1) * size));
const NO_BROKER = 'the broker is not connected';
const dayBefore = (day: string): string => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
/** The providers every evening asks. */
const EVENING = ['alpaca', 'finnhub', 'sec', 'coingecko'] as const, NAMES = { alpaca: 'Alpaca', finnhub: 'Finnhub', coingecko: 'CoinGecko' };
const PRICE_TRIES = 5, /** For names that had no price the session before either: a halted share would hold up every evening. */ QUIET_TRIES = 2, PRICE_WAIT_MS = 5 * 60_000;
const HISTORY_NAMES = 10, NEWS_NAMES = 30, OLDER_NAMES = 10, OLDER_MS = 5 * 60_000, FILING_NAMES = 30, SWEEP_NAMES = 15;

export async function dailyRun({ env, steps: given, londonDate, startedWith, options = {}, positions, thinking = [], seal, promptVersion = 'none' }: DailyDeps): Promise<{ runId: string; status: 'complete' | 'degraded' | 'failed' | 'refused' }> {
  const db = env.DB;
  const { clock, off = SWITCHED_OFF } = options;
  const now = (): number => (clock ? clock.now() : Date.now());
  const at = (): string => new Date(now()).toISOString();
  /** What went wrong. `told`: by name in the word at the end. `moved`: a price that is not believed, which asking again does not cure. */
  interface Trouble { step: string; told: boolean; moved: boolean }
  let troubles: Trouble[] = [];
  /** What the run goes without until somebody sets it up: a state and no fault. */
  const lasting: string[] = EVENING.flatMap(p => (p !== 'sec' && off.has(p) ? [`${NAMES[p]} is switched off by choice.`] : credentialsFor(p, env) ? [] : [p === 'sec' ? 'SEC is not asked: it has no contact address from us.' : `${NAMES[p]} is not asked: there is no key for it.`]));

  // A Workflow can be taken up again by a newer version. Written down first, and looked at before every step: an evening comes from one version
  // and one set of settings, or it ends and says so.
  let own: string | null = null;
  const same = (): void => { if (own !== null && own !== ranAs(env)) throw new SettingsChanged(); };
  const steps: Steps = { do: async (name, work) => { same(); return given.do(name, work); }, sleep: async (name, ms) => { same(); return given.sleep(name, ms); } };
  const begunWith = await steps.do('settings', () => Promise.resolve(startedWith ?? ranAs(env)));

  // A step, so that a run that goes past midnight keeps the answer it began with. Nothing is written for a day that is refused.
  if (!(await steps.do('day', () => Promise.resolve(mayRunFor(londonDate, now()))))) return { runId: '', status: 'refused' };
  const started = await steps.do('start', async () => {
    const accountId = await ensureAccount(env, now());
    const id = runIdOf(accountId, londonDate);
    await event(db, id, 'running', null, at());
    return { runId: id, accountId, startedAt: now() };
  }).catch(() => null);
  if (!started) {
    // Without an account there is no run to write under, so it is written under none.
    const runId = runIdOf('none', londonDate);
    await steps.do('not started', async () => {
      await recordJob(db, { id: `${runId}:start`, runId, step: 'start', startedAt: at(), finishedAt: at(), ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: 'could not start: is OWNER_EMAIL set?' });
      await event(db, runId, 'failed', 'could not start', at());
      await tellMissed(db, londonDate, 'It could not start.', at());
    });
    return { runId, status: 'failed' };
  }
  const { runId, accountId, startedAt: begun } = started;
  own = begunWith; // from here on there is a run that can say why it ended

  /** One stage. Its row, and the calls it gave up on, are written inside the same step as its work. */
  const stage = async <T>(name: string, work: (c: Collect, attempt?: number) => Promise<Outcome<T> & { costMicroUsd?: number; lasting?: string | undefined }>, ok: (o: Outcome<T>) => boolean = () => true, /** On record when it goes wrong, and the evening is whole without it. */ aside = false): Promise<T | null> => {
    try {
      return await steps.do(name, async attempt => {
        const startedAt = at();
        const client = new ProviderClient(env, options);
        let got: Outcome<T> & { costMicroUsd?: number; lasting?: string | undefined };
        try {
          got = await work({ db, client, now }, attempt);
        } finally {
          await recordDrops(db, runId, name, client.drops, at()); // also when the step fails: that is when it matters most
        }
        const fine = ok(got) && client.drops.length === 0;
        await recordJob(db, { id: `${runId}:${name}`, runId, step: name, startedAt, finishedAt: at(), ok: fine, items: got.items, dropped: got.dropped + client.drops.length, costMicroUsd: got.costMicroUsd ?? 0, note: got.note });
        const keyless = client.drops.length > 0 && client.drops.every(d => d.reason === 'no_key');
        return { value: got.value, fine, lasting: got.lasting ?? null, state: keyless || got.lasting !== undefined, moved: got.note?.startsWith(MOVED) === true };
      }).then(({ value, fine, lasting: cause, state, moved }) => {
        if (cause) lasting.push(cause);
        if (!fine && !aside) troubles.push({ step: name, told: !state, moved });
        return value;
      });
    } catch (error) {
      // The kind of error only: a message can hold data (SEC-013).
      const kind = nameOf(error);
      logError('run', error, { run: runId, step: name });
      const keyless = await steps.do(`${name}: failed`, async () => {
        await recordJob(db, { id: `${runId}:${name}:failed`, runId, step: name, startedAt: at(), finishedAt: at(), ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: `gave up after its retries (${kind})` });
        const drops = (await db.prepare('SELECT note FROM job_runs WHERE run_id = ? AND step = ?').bind(runId, `${name}: dropped`).all<{ note: string }>()).results;
        return drops.length > 0 && drops.every(d => d.note.endsWith(' no_key'));
      });
      if (!aside) troubles.push({ step: name, told: !keyless, moved: false });
      return null;
    }
  };

  try {
    const status = await body();
    await sealed();
    return { runId, status };
  } catch (error) {
    // Whatever got past the stages: the run must not look as if it were still going on.
    const kind = nameOf(error), changed = error instanceof SettingsChanged, why = changed ? 'Pentad was changed while it ran' : `broke off (${kind})`;
    own = null; // the end is written down whatever the settings are now
    logError('run', error, { run: runId, step: 'broke off' });
    const status = await steps.do('broke off', async () => {
      // Changed only after its end: that end stands, and nothing was lost.
      const ended = changed ? await db.prepare('SELECT status FROM v_run_status WHERE run_id = ?').bind(runId).first<'running' | 'complete' | 'degraded' | 'failed'>('status') : null;
      if (ended !== null && ended !== 'running') return ended;
      await recordJob(db, { id: `${runId}:broke-off`, runId, step: 'run', startedAt: new Date(begun).toISOString(), finishedAt: at(), ok: false, items: 0, dropped: 0, costMicroUsd: 0, note: why });
      await end(db, accountId, runId, 'failed', why, changed ? 'It stopped: Pentad was changed while it ran.' : 'It stopped before its end.', at());
      return 'failed' as const;
    });
    // Those already stored can still be approved. A step of its own: a second try of the one above finds the run ended and does nothing more. That it can't be told keeps the journal from nothing.
    try { await steps.do('tell of what was proposed', () => tellProposals(db, accountId, runId, at())); } catch (untold) { logError('run', untold, { run: runId, step: 'tell of what was proposed' }); }
    await sealed();
    return { runId, status };
  }

  /** Its own row, and the run's end, are the newest in the journal: the end is in this manifest, the row in the next. */
  async function sealed(): Promise<void> {
    if (!seal) return;
    const broken = await stage('journal', async () => {
      const got = await seal(londonDate, at());
      return { value: got.state === 'broken', items: got.state === 'sealed' ? got.rows : 0, dropped: got.state === 'broken' ? got.faults.length : 0, note: got.state === 'broken' ? `does not fit: ${got.faults.slice(0, 5).map(f => `${f.date} ${f.table ?? 'manifest'}: ${f.what}`).join('; ')}`
        : [got.state === 'already today' && 'there is a manifest of today: these rows are in the next one', got.putBack && `put back on record: the manifest of ${got.putBack.join(', ')}`].filter(Boolean).join('; ') || null };
    }, o => !o.value);
    // Null when the step failed for good.
    if (broken !== false) await steps.do('tell of the journal', () => notify(db, { accountId, kind: 'journal_broken', category: 'trades', ...(broken ? { title: 'The journal does not add up', body: 'Something that was written down is not what it was. It has to be looked at before anything is traded.' } : { title: 'The journal was not sealed', body: 'What was written down this evening has no seal yet. The next evening makes one for both.' }), link: `/runs/${runId}`, dedupeKey: `journal:${londonDate}` }, at()));
  }

  async function body(): Promise<'complete' | 'degraded' | 'failed'> {
    // A run that died so badly that it could not say so: the next one says it, so that no evening ends in silence.
    await steps.do('earlier runs', async () => {
      const { results } = await db.prepare(`SELECT run_id AS id FROM v_run_status WHERE run_id >= ?1 AND run_id < ?2 AND status = 'running'`).bind(runIdOf(accountId, ''), runId).all<{ id: string }>();
      for (const { id } of results) await end(db, accountId, id, 'failed', 'never came to its end', 'It never came to its end.', at());
      await tellIfNoRun(db, dayBefore(londonDate), at());
    });
    // No broker is a state only while there never was one. After that nobody looks after what is held: a fault, told every evening.
    const held = await stage('positions', async () => {
      const all = await positions?.() ?? null, never = !positions && !await hadBroker(db, accountId, runIdOf(accountId, ''));
      return { value: all, items: all?.length ?? 0, dropped: 0, note: all ? null : never ? NO_BROKER : positions ? 'not known' : 'the broker was connected before and is not now', ...(never && { lasting: 'The broker is not connected.' }) };
    }, o => o.value !== null || o.note === NO_BROKER);
    const heldNames = [...new Set((held ?? []).map(h => h.symbol))];
    const market = await stage('calendar', c => calendar(c, londonDate));

    // The run's own row says which session and which universe it is for, so it is written once both are known. It never changes.
    const universe = await steps.do('open', async () => {
      const version = await versionOn(db, londonDate);
      if (!version) { await end(db, accountId, runId, 'failed', 'there is no universe yet', 'There is no list of names yet.', at()); return null; }
      await appendOnce(db, 'runs', { id: runId, account_id: accountId, london_date: londonDate, us_session_date: market?.usSession ?? null, kind: 'daily', universe_version: version, rules_hash: await rulesHash(await settingsOf(env)), prompt_version: promptVersion, created_at: at() });
      // Kept by this step: a pin that changes while the run is on counts from the next one.
      const own = new Set((await membersOfVersion(db, version, [])).map(m => m.symbol)), pinned = (await pinnedNames(db, accountId)).filter(s => !own.has(s)), members = await membersOfVersion(db, version, [...heldNames, ...pinned]);
      // A holding that was never in the universe, bought outside Pentad perhaps, still counts by its value: it needs a price (BRK-032).
      const of = (assetClass: AssetClass): string[] => [...new Set([...members, ...(held ?? [])].filter(m => m.assetClass === assetClass).map(m => m.symbol))].sort();
      const shares = of('us_equity'), alerted = (await sharesWithAlerts(db)).filter(s => !shares.includes(s));
      return { version, alerted, pinned: pinned.filter(s => members.some(m => m.symbol === s)), shares, coins: of('crypto'), names: [...await companyNames(db, members.map(m => m.symbol), londonDate)] };
    });
    if (!universe) return 'failed';
    const { shares, coins, alerted } = universe;
    /** Researched whether or not they are in the list: what is held, and a pinned name that has left it (ENG-005, ENG-011). Only a member is ever bought. */
    const also = [...new Set([...heldNames, ...universe.pinned])];

    let waitedMs = 0;
    const moves = new Map<string, Move>(), gone: string[] = [];
    /**
     * Sleeps for a length and never until a time: Cloudflare refuses a time that is past, and it can pass between two steps.
     * How long is worked out from a time a step has kept, so a run that starts again decides the same.
     */
    const wait = async (name: string, ms: number): Promise<void> => { waitedMs += ms; await steps.sleep(name, ms); };
    const waitUntil = async (name: string, until: number): Promise<void> => {
      const ms = until - await steps.do(`${name}: time`, () => Promise.resolve(now()));
      if (ms > 0) await wait(name, ms);
    };
    if (market) await collectPrices(market);
    async function collectPrices(market: Market): Promise<void> {
      const due = new Set<string>(), broken = new Set<string>(), begin = troubles.length, madeUp = new Set<Trouble>();
      let missing: string[] = [];
      const note = (p: Priced | null): string[] => { for (const s of p?.due ?? []) due.add(s); for (const m of p?.moved ?? []) moves.set(m.symbol, m); return p?.missing ?? []; };
      // First of all: a name with a split today must not have its new price stored beside its old ones. On a closed day too,
      // because a change can have been missed.
      const known = await stage('price changes', c => priceChanges(c, shares, market));
      for (const s of known?.due ?? []) due.add(s);
      const changes = known?.changes ?? [];
      if (alerted.length) await stage('splits for alerts', c => alertSplits(c, alerted, market), o => o.dropped === 0 && o.note === null, true);
      if (market.usClosesAt && market.usSession) {
        const hold = [...due];
        await waitUntil('wait for the close', Date.parse(pricesReadyAt(market.usClosesAt)));
        missing = shares;
        const before = troubles.length;
        // Only the last try's row says a name is missing: until then it may still come.
        const isLast = (k: number, p: Priced): boolean => k >= PRICE_TRIES || (k >= QUIET_TRIES && p.missing.length === p.quiet.length);
        let last = 0;
        for (let k = 1, over = false; !over && missing.length; k++) {
          last = k;
          const got = await stage(`prices ${k}`, c => sharePrices(c, shares, market, 'sip', hold), o => o.value.moved.length === 0 && (!isLast(k, o.value) || o.value.missing.length === 0));
          if (got) missing = note(got);
          over = got ? isLast(k, got) : k >= PRICE_TRIES;
          if (!over && missing.length) await wait(`wait for prices ${k}`, PRICE_WAIT_MS);
        }
        // Every try asks for all of them again: when the last one was whole, an earlier one that failed is made good (`madeGood` in ./tries.ts).
        const tried = troubles.slice(before);
        if (!missing.length && !tried.some(t => t.moved || t.step === `prices ${last}`)) for (const t of tried) madeUp.add(t);
      }
      note(await stage('coin days', c => coinDays(c, coins, market.coinSession), o => o.value.missing.length === 0));
      for (const kind of ['shares', 'coins'] as const) {
        const names = [...due].filter(s => (kind === 'coins') === s.includes('/')).sort();
        for (const [k, group] of inGroups(names, HISTORY_NAMES).entries()) {
          const done = await stage(`history of ${kind} ${k + 1}`, c => history(c, group, market, kind, changes), o => o.value.left.length === 0);
          for (const m of done?.moved ?? []) moves.set(m.symbol, m);
          for (const s of done?.left ?? group) broken.add(s);
        }
      }
      // After the histories, so that a new name has its past before it gets today's bar. A name whose history failed gets none.
      const without = missing.filter(s => !broken.has(s));
      const never = without.length ? note(await stage('prices from one exchange', c => sharePrices(c, without, market, 'iex'), o => o.value.missing.length + o.value.moved.length === 0)) : [];
      // Alpaca's own list can say why a share has no price: it is called something else, or was taken over. Told once.
      const ended = (known?.gone ?? []).filter(g => never.includes(g.symbol) || broken.has(g.symbol));
      if (ended.length) await steps.do('tell of names that ended', async () => { for (const g of ended) await notify(db, { accountId, kind: 'name_gone', category: 'research', title: goneTitle(g), body: 'Pentad has no price for it any more. A new list of names, built on Agents, puts another in its place.', link: '/agents', dedupeKey: `gone:${g.symbol}:${g.exDate}` }, at()); });
      gone.push(...ended.map(goneTitle));
      // A person looks before the evening after, when the day is stored as it was.
      if (moves.size) await steps.do('tell of big moves', async () => { for (const m of moves.values()) await notify(db, { accountId, kind: 'big_move', category: 'research', title: `${m.symbol} has no price tonight`, body: `${moveSentence(m)} It has no price tonight.`, link: `/asset/${encodeURIComponent(m.symbol)}`, dedupeKey: `big_move:${m.symbol}:${m.day}` }, at()); });
      const there = await stage(PRICE_CHECK, c => pricesThere(c, shares, market.usSession, coins, market.coinSession), o => o.value.missing.length + o.value.one.length === 0, true);
      // It has the last word. Only with every price there is a failed try no fault; and one that is missing is told once, by the step that asked for it or here.
      const open = there ? [...there.missing, ...there.one] : ['some names'];
      if (!open.length) troubles = troubles.filter(t => !madeUp.has(t));
      else if (troubles.length === begin) troubles.push({ step: `${PRICE_CHECK} (${few(open)})`, told: true, moved: false });
      if (market.usSession) await stage('comparison prices', c => comparedPrices(c, market), o => o.items === 1, true);
      // A gap is on record and does not make the run degraded: a halted share has one for good.
      await stage('gaps in shares', c => findGaps(c, shares, market.sessions));
      await stage('gaps in coins', c => findGaps(c, coins, utcDays(new Date(Date.parse(market.coinSession) - 249 * 86_400_000).toISOString().slice(0, 10), market.coinSession)));
    }

    const everyone = [...shares, ...coins];
    const { asks, askedAt, ever } = await steps.do('news since', async () => ({ asks: await newsSince(db, accountId, runId, everyone, now()), askedAt: at(), ever: [...(await shownNames(db)).keys()] }));
    // What does not come now is asked for once more at the end: only then is it a fault.
    const told = await stage('news', c => news(c, asks, ever), o => !o.value.left.length, true), quiet = told?.quiet ?? [];
    // A share that is new waits without it, and no other name (`newsNotRead`), so the evening itself is whole. It is asked for again the next evening.
    // The shares that wait for it come first and each alone, so that none waits behind a busy one. It has its own short time: what is left goes on the next
    // evening, which begins at another name, so that the same ones are not left every time.
    const { groups, until } = await steps.do('names without older news', async () => {
      const { unread, later } = await unreadBack(db, everyone, londonDate, at()), waits = (s: string): boolean => later.has(s) && !s.includes('/');
      const rest = unread.filter(s => !waits(s)), from = rest.length ? (Date.parse(londonDate) / 86_400_000 * 37) % rest.length : 0;
      return { groups: [...unread.filter(waits).map(s => [s]), ...inGroups([...rest.slice(from), ...rest.slice(0, from)], OLDER_NAMES)], until: now() + OLDER_MS };
    });
    for (const [k, group] of groups.entries()) {
      const read = await stage(`older news ${k + 1}`, c => newsBefore(c, group, ever, until), o => o.value.length === group.length, true);
      if (read?.length) await steps.do(`${OLDER_READ} ${k + 1}`, () => markOlder(db, runId, k + 1, read, at()));
    }
    // What only a switched-off provider has is not asked for: that is a choice and no fault (ADR-019).
    if (!off.has('finnhub')) for (const [k, group] of inGroups(quiet, NEWS_NAMES).entries()) await stage(`backup news ${k + 1}`, c => backupNews(c, group));

    const names = new Map(universe.names);
    const ids = await stage('company ids', c => secIds(c, shares, londonDate)) ?? [];
    const reports: { symbol: string; cik: string; period: string }[] = [];
    for (const [k, group] of inGroups(ids, FILING_NAMES).entries()) reports.push(...await stage(`filings ${k + 1}`, c => filings(c, group, names)) ?? []);
    if (ids.length) await stage('event numbers', c => eventNumbers(c, shares), o => o.value);
    for (const report of reports) await stage(`facts of ${report.symbol}`, c => facts(c, report));

    if (!off.has('finnhub') || !off.has('coingecko')) await stage('events', c => events(c, off.has('finnhub') ? null : shares, off.has('coingecko') ? null : coins, londonDate));
    // For the Calendar alone: nothing the evening decides on waits for it.
    if (!off.has('fred')) await stage('release dates', c => releases(c, londonDate), o => !o.dropped && o.note === null, true);
    let left = told ? told.left : everyone;
    const refused = told ? [...told.refused] : [];
    if (left.length) {
      const again = await stage('news again', c => news(c, asks.map(a => ({ since: a.since, names: a.names.filter(s => left.includes(s)) })).filter(a => a.names.length), ever), o => !o.value.left.length);
      if (again) { left = again.left; refused.push(...again.refused); }
    }
    // A coin the news doesn't know has no news to wait for; a share has.
    await steps.do(NEWS_READ, () => markNews(db, runId, { of: everyone.length, left, refused: refused.filter(s => !s.includes('/')), begun: askedAt, at: at() }));
    const weekly = off.has('finnhub') ? [] : await steps.do('weekly names', () => sweepToday({ db, client: new ProviderClient(env, options), now }, shares, londonDate));
    for (const [k, group] of inGroups(weekly, SWEEP_NAMES).entries()) await stage(`analysts ${k + 1}`, c => sweep(c, group));
    await stage('coin prices', c => coinPrices(c, coins));

    // From here on nothing is fetched. Every later step reads what was there at this moment and nothing after it.
    const run = await steps.do('collected', (): Promise<Run> => Promise.resolve({ runId, accountId, londonDate, asOf: at(), usSession: market?.usSession ?? null, coinSession: market?.coinSession ?? new Date(now() - 86_400_000).toISOString().slice(0, 10), universeVersion: universe.version }));
    for (const { name, decides = false, work } of thinking) {
      await stage(name, async (_, attempt) => {
        if (decides && nextRunIsDue(londonDate, trading.run.RUN_TIME_LONDON, now())) return { value: false, items: 0, dropped: 0, note: "not done: the next evening's run is due", costMicroUsd: 0 };
        const { items, dropped, costMicroUsd, note, lasting: cause, whole = true } = await work(run, also, attempt);
        return { value: whole, items, dropped, note, costMicroUsd, lasting: cause };
      }, o => o.value);
      if (name === 'publish') await steps.do('tell of proposals', () => tellProposals(db, accountId, runId, at()));
    }

    const status = troubles.length ? 'degraded' : 'complete', problems = troubles.filter(t => t.told).map(t => t.step.replace(/ again$/, ''));
    await steps.do('finish', async () => {
      const waited = Math.round(waitedMs / 60_000), took = (now() - begun) / 60_000;
      // Its own row, so that waiting for the market is never taken for slow work. `items` is minutes.
      await recordJob(db, { id: `${runId}:waiting`, runId, step: 'waiting for prices', startedAt: new Date(begun).toISOString(), finishedAt: at(), ok: true, items: waited, dropped: 0, costMicroUsd: 0, note: null });
      const notes = [gone.length > 0 && gone.join(', '), moves.size > 0 && `no price after a big move: ${[...moves.values()].map(m => `${m.symbol} (${m.pct}%)`).join(', ')}`, lasting.length > 0 && lasting.join(' '), problems.length > 0 && `not whole: ${[...new Set(problems)].join(', ')}`, took > trading.run.RUN_MAX_MINUTES && `over ${trading.run.RUN_MAX_MINUTES} minutes (${Math.round(took)}), waited ${waited} minutes for prices`].filter(Boolean);
      await end(db, accountId, runId, status, notes.join('; ').slice(0, 1000) || null, await reviewed(db, runId, shares.length + coins.length, problems, !troubles.length, market !== null && market.usSession === null), at(), lasting.join(' '));
    });
    return status;
  }
}
