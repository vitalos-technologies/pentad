// The analyst at work (INT-041, INT-042). Every hour: the names whose evidence changed since they were last asked about, the Owner's own first, and at
// most so many. Once a day, after the evening: the market as a whole. What it writes is read by the Owner and by no other agent (ADR-037).
import config from '../../../../../config/intelligence.json' with { type: 'json' };
import register from '../../../../../config/intel-sources.json' with { type: 'json' };
import words from '../../../../../scripts/banned_words.yaml';
import { londonDate } from '@pentad/core/days';
import { ask, type Clock } from '../../agents/ask.ts';
import type { Meter } from '../../agents/meter.ts';
import type { Model } from '../../agents/model.ts';
import type { Models } from '../../agents/setups.ts';
import type { Env } from '../../env.ts';
import { logError, logWarning } from '../../log.ts';
import type { StepResult } from '../../pipeline/run.ts';
import { theAccount } from '../../storage/account.ts';
import { instant } from '../../storage/asof.ts';
import { appendOnce } from '../../storage/journal.ts';
import { pinnedNames } from '../../storage/names.ts';
import { Failed, Later } from '../job.ts';
import { LISTS, type ListName } from './answer.ts';
import { engineMeter } from './budget.ts';
import { bannedFrom, checkAnalyst, type Checked } from './check.ts';
import { back, coveredOn, holdings, readingsBy, rowsOfMarket, rowsOfName, type Around, type Linked } from './rows.ts';
import { analystSetups } from './setup.ts';
import { analystHash, analystSheet, saysSomething, type Ref, type Rows } from './sheet.ts';

/** `linksOf`: the names that hang together with one, from config/entities.json. */
export interface AnalystDeps { model: Model; models: Models; clock?: Clock; linksOf?: (symbol: string) => readonly Linked[] }
type Store = Pick<Env, 'DB' | 'RAW' | 'DATA_SOURCE'>;

const BANNED = bannedFrom(words), IN_FLIGHT = 5, MOST = config.ai.max_names_per_hour, MOVED = config.direction.moved_by, WINDOW = config.stories.too_old_hours / 24;
const realClock: Clock = { now: () => Date.now(), sleep: ms => new Promise(done => { setTimeout(done, ms); }) };
const JSON_FILE = { httpMetadata: { contentType: 'application/json' } };

interface Asked { subject: string; as_of: string; sheet_hash: string }
/** The last time each was asked about and an answer came, good or not: one that was refused is asked about again when there is something new, not every hour. */
async function lastAsked(db: D1Database, subjects: readonly string[], asOf: string): Promise<Map<string, Asked>> {
  const { results } = await db.prepare(`SELECT r.subject, r.as_of, r.sheet_hash FROM json_each(?1) s JOIN intel_reports r ON r.rowid = (
    SELECT x.rowid FROM intel_reports x WHERE x.subject = s.value AND x.outcome IN ('ok','rejected') AND x.as_of <= ?2 ORDER BY x.created_at DESC LIMIT 1)`).bind(JSON.stringify(subjects), asOf).all<Asked>();
  return new Map(results.map(r => [r.subject, r]));
}

/** How much is new about each name since it was last asked about. A name without anything new isn't in the answer. */
export async function whatIsNew(db: D1Database, subjects: readonly string[], asked: ReadonlyMap<string, Pick<Asked, 'as_of'>>, asOf: string): Promise<Map<string, number>> {
  const at = instant(asOf), out = new Map<string, number>(), add = (symbol: string, n: number): void => { if (n) out.set(symbol, (out.get(symbol) ?? 0) + n); }, since = JSON.stringify(subjects.map(s => ({ s, t: asked.get(s)?.as_of ?? '' })));
  const count = async (sql: string, ...given: string[]): Promise<void> => {
    const { results } = await db.prepare(`SELECT j.value ->> 's' AS symbol, (SELECT COUNT(*) FROM ${sql}) AS n FROM json_each(?1) j`).bind(since, at, ...given).all<{ symbol: string; n: number }>();
    for (const r of results) add(r.symbol, r.n);
  };
  const T = "j.value ->> 't'", OF = "x.symbol = j.value ->> 's'";
  await count(`intel_events x WHERE ${OF} AND x.announced_at BETWEEN ?3 AND ?2 AND x.fetched_at > ${T} AND x.fetched_at <= ?2`, back(at, config.events.days));
  // A sale that a plan had set long ago says nothing new.
  await count(`intel_insiders x WHERE ${OF} AND x.filed_at BETWEEN ?3 AND ?2 AND x.fetched_at > ${T} AND x.fetched_at <= ?2 AND (x.kind = 'buy' OR (x.kind = 'sale' AND COALESCE(x.planned, 0) = 0))`, back(at, config.insiders.days));
  // First seen is when the site had it, which can be an hour before it got here. One that grew later shows in the readings.
  await count(`intel_stories x WHERE ${OF} AND x.last_seen BETWEEN ?3 AND ?2 AND x.updated_at <= ?2 AND x.first_seen > IIF(${T} = '', '', strftime('%Y-%m-%dT%H:%M:%fZ', ${T}, '-1 hour')) AND (x.sites >= 3 OR x.best_standing >= 2)`, back(at, WINDOW));

  // By points for what has them, and by its level for what is told in levels. How much evidence there is changes by itself as it ages.
  const now = await readingsBy(db, subjects, at, '["overall","news","insiders","events","reaction","opportunity","momentum","risk","macro"]'), { results: was } = await db.prepare(`SELECT r.subject, r.reading, r.value, r.level FROM json_each(?1) j CROSS JOIN json_each(?2) k
    JOIN intel_readings r ON r.rowid = (SELECT x.rowid FROM intel_readings x WHERE x.subject = j.value ->> 's' AND x.reading = k.value AND x.as_of <= j.value ->> 't' ORDER BY x.as_of DESC LIMIT 1) WHERE j.value ->> 't' <> ''`)
    .bind(since, JSON.stringify([...new Set(now.map(r => r.reading))])).all<{ subject: string; reading: string; value: number | null; level: string | null }>();
  const then = new Map(was.map(r => [`${r.subject} ${r.reading}`, r]));
  for (const r of now) {
    const old = then.get(`${r.subject} ${r.reading}`), a = r.value, b = old?.value ?? null, inLevels = ['momentum', 'risk', 'macro'].includes(r.reading);
    // That nothing is unusual is no reason to ask for the first time.
    if (inLevels && !asked.has(r.subject)) continue;
    if ((a === null) !== (b === null) || (a !== null && b !== null && (inLevels ? r.level !== old!.level : Math.abs(a - b) >= MOVED))) add(r.subject, 1);
  }
  return out;
}

/** Held, pinned, proposed, opportunities, the rest; in each the ones with most that is new first. */
async function inOrder(db: D1Database, news: ReadonlyMap<string, number>, held: Around['held'], asOf: string): Promise<string[]> {
  const account = await theAccount(db), one = async (sql: string, ...given: string[]): Promise<Set<string>> => new Set((await db.prepare(sql).bind(...given).all<{ symbol: string }>()).results.map(r => r.symbol));
  const groups = [
    new Set(held.keys()), new Set(account === null ? [] : await pinnedNames(db, account)),
    await one("SELECT DISTINCT p.symbol FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.origin IS NULL AND s.status IN ('awaiting_approval','approved','failed_recheck')"),
    await one("SELECT subject AS symbol FROM intel_findings WHERE kind = 'opportunity' AND opened_at <= ?1 AND (closed_at IS NULL OR closed_at > ?1)", asOf),
  ];
  const rank = (s: string): number => { const k = groups.findIndex(g => g.has(s)); return k < 0 ? groups.length : k; };
  return [...news.keys()].sort((a, b) => rank(a) - rank(b) || news.get(b)! - news.get(a)! || (a < b ? -1 : 1));
}

interface Got { outcome: 'ok' | 'rejected' | 'error' | 'skipped_budget'; costMicroUsd: number }
/** The body of a report: its twelve lists, and with each statement what the Owner sees of its items. */
const bodyOf = (lists: Checked['lists'], refs: Record<string, Ref>): Record<ListName, unknown[]> => Object.fromEntries(LISTS.map(l => [l, lists[l].map(s => ({ kind: s.kind, text: s.text, items: s.items.map(i => refs[i]!) }))])) as Record<ListName, unknown[]>;

/** One subject, from its rows to its row in `intel_reports`. Null when there is nothing to ask: the sheet says nothing, or what it said last time. */
async function report(env: Store, id: string, rows: Rows, last: string | null, deps: AnalystDeps, meter: Meter): Promise<Got | null> {
  const { sheet, refs, planted } = analystSheet(rows, register), hash = await analystHash(sheet), day = londonDate(rows.asOf), sheetKey = `intel/sheets/${day}/${hash}.json`;
  if (planted) logWarning('analyst', { note: 'a page that tells a writer what to say was left off' });
  if (hash === last || !saysSomething(sheet)) return null;
  await env.RAW.put(sheetKey, JSON.stringify({ sheet, refs }), JSON_FILE);
  const setup = analystSetups(deps.models)[rows.subject === 'market' ? 'market' : 'name'], tries: { raw: string; checked?: Checked }[] = [];
  const got = await ask(setup, `intel:${id}`, sheet, hash, raw => { const one: (typeof tries)[number] = { raw }; tries.push(one); return checkAnalyst(raw, sheet, BANNED, c => { one.checked = c; }); }, { model: deps.model, meter, clock: deps.clock ?? realClock });
  const lost = tries.at(-1)?.checked?.dropped ?? [], sum = (of: 'tokens_in' | 'tokens_out' | 'cost_micro_usd'): number => got.calls.reduce((n, c) => n + (c[of] ?? 0), 0), outcome = got.answer ? 'ok' as const : got.calls.flatMap(c => (c.outcome === 'rejected' || c.outcome === 'error' ? [c.outcome] : [])).at(-1) ?? 'skipped_budget' as const;
  // It wasn't asked at all, so there is nothing to write down: it is taken up when there is money again.
  if (outcome === 'skipped_budget') { logWarning('analyst', { note: 'not asked: the engine has used up its money for today' }); return { outcome, costMicroUsd: 0 }; }
  // What went and why, for whoever tunes the checker. Never in a log, and on no screen.
  if (lost.length || !got.answer) await env.RAW.put(`intel/sheets/${day}/${id}-dropped.json`, JSON.stringify({ sheet: sheetKey, calls: got.calls.map(c => [c.outcome, c.reject_reason]), tries: tries.map(t => ({ raw: t.raw, dropped: t.checked?.dropped ?? null })) }), JSON_FILE);
  await appendOnce(env.DB, 'intel_reports', {
    id, subject: rows.subject, sheet_hash: hash, sheet_key: sheetKey, model: setup.model, prompt_version: setup.promptVersion, outcome, body: got.answer ? JSON.stringify(bodyOf(got.answer.lists, refs)) : null,
    kept: got.answer?.kept ?? 0, dropped: lost.length, tokens_in: sum('tokens_in'), tokens_out: sum('tokens_out'), cost_micro_usd: sum('cost_micro_usd'), as_of: rows.asOf, created_at: new Date().toISOString(),
  });
  return { outcome, costMicroUsd: sum('cost_micro_usd') };
}
const around = async (env: Store, asOf: string): Promise<Around> => { const held = await holdings(env.DB, asOf), covered = await coveredOn(env, londonDate(asOf), [...held.keys()]); return { covered: new Map(covered.map(c => [c.symbol, c])), held }; };
const nothing = (note: string): StepResult => ({ items: 0, dropped: 0, costMicroUsd: 0, note });

/** One hour's names. A second go in the same hour asks about those that the first one didn't get to. */
export async function analystJob(env: Store, asOf: string, deps: AnalystDeps): Promise<StepResult> {
  if (!config.on.analyst) return nothing('the analyst is off');
  const db = env.DB, at = instant(asOf), all = await around(env, at), hour = at.slice(0, 13).replace('T', '-'), idOf = (symbol: string): string => `${hour}-${symbol.replace('/', '-')}`, symbols = [...all.covered.keys()];
  const { results } = await db.prepare('SELECT subject FROM intel_reports WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(symbols.map(idOf))).all<{ subject: string }>(), done = new Set(results.map(r => r.subject));
  const asked = await lastAsked(db, symbols, at), news = await whatIsNew(db, symbols.filter(s => !done.has(s)), asked, at), waiting = await inOrder(db, news, all.held, at), meter = engineMeter(db, londonDate(at));
  let room = MOST - done.size, cost = 0;
  const count = { ok: 0, rejected: 0, error: 0, skipped_budget: 0, same: 0 }, queue = waiting.slice(0, 2 * MOST);
  await Promise.all(Array.from({ length: IN_FLIGHT }, async () => {
    while (room > 0 && !count.skipped_budget) {
      const symbol = queue.shift();
      if (symbol === undefined) return;
      room--;
      try {
        const got = await report(env, idOf(symbol), await rowsOfName(env, all.covered.get(symbol)!, at, all, deps.linksOf?.(symbol)), asked.get(symbol)?.sheet_hash ?? null, deps, meter);
        if (!got) { room++; count.same++; continue; }
        count[got.outcome]++; cost += got.costMicroUsd;
      } catch (error) { count.error++; logError('analyst', error); } // one name's trouble is no other's
    }
  }));
  const made = count.ok + count.rejected + count.error, left = waiting.length - made - count.same;
  return { items: count.ok, dropped: count.rejected + count.error, costMicroUsd: cost, note: [`${news.size} names with something new, ${made} asked about`, count.same && `${count.same} with the same sheet`, count.rejected && `${count.rejected} answers refused`, count.error && `${count.error} failed`, count.skipped_budget && 'the engine has used up its money for today', left > 0 && `${left} wait`].filter(Boolean).join('; ') };
}

const TRIES = 3;
/** The market brief of the evening of `day`, a day of London: once. A call that failed is a try that failed, three at most; an answer that was refused is not asked for again. */
export async function marketBrief(env: Store, asOf: string, deps: AnalystDeps, day: string): Promise<StepResult> {
  if (!config.on.analyst) return nothing('the analyst is off');
  const db = env.DB, at = instant(asOf), ids = Array.from({ length: TRIES }, (_, k) => `${day}-market${k ? `-${k + 1}` : ''}`);
  const { results: tries } = await db.prepare('SELECT outcome FROM intel_reports WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all<{ outcome: string }>();
  if (tries.some(t => t.outcome !== 'error')) return nothing("the day's brief has been asked for");
  if (tries.length === TRIES) throw new Failed('no brief: each try failed');
  // After midnight it is paid for from the new day's money.
  const got = await report(env, ids[tries.length]!, await rowsOfMarket(env, at, await around(env, at)), null, deps, engineMeter(db, londonDate(at)));
  if (!got || got.outcome === 'skipped_budget') throw new Later(); // nothing is known about the market yet, or there is no money left today
  if (got.outcome === 'error') throw new Failed('no brief: the call failed');
  return { items: Number(got.outcome === 'ok'), dropped: Number(got.outcome !== 'ok'), costMicroUsd: got.costMicroUsd, note: got.outcome === 'ok' ? null : 'no brief: the answer was refused' };
}
