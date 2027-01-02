// After a finished evening: portfolio A with that evening's own calls, and portfolio B with those of a second manager who also has the engine's
// readings (INT-050, docs/36-intelligence.md section 6). It reads what the run stored and changes none of it; no order comes of it (INT-004).
import config from '../../../../config/intelligence.json' with { type: 'json' };
import trading from '../../../../config/trading.json' with { type: 'json' };
import { shortlist, type NameState } from '@pentad/core/candidates';
import { parseDecimal } from '@pentad/core/decimal';
import { decide, engineSignal, openBook, settle, type Book, type Change, type PlayBar, type Signals, type Terms } from '@pentad/core/intel/shadow';
import { signed } from '@pentad/core/intel/rows';
import { tradingRules } from '@pentad/core/rules';
import { singleStep } from '@pentad/core/sizing';
import { managerSheet, storedAnswer, type CandidateRow, type ManagerDecisions, type ManagerSheet, type VerdictRow } from '../agents/manager.ts';
import { CARRIED } from '../agents/research.ts';
import type { Env } from '../env.ts';
import { isWholeDay, latestPrice } from '../pipeline/bars.ts';
import { statesOf } from '../pipeline/candidates.ts';
import { buyAndHold } from '../pipeline/line.ts';
import type { Run, StepResult } from '../pipeline/run.ts';
import { barsAsOf } from '../storage/bars.ts';
import { listedEventsAsOf } from '../storage/events.ts';
import { membersOfVersion } from '../storage/members.ts';
import { splitsAsOf } from '../storage/splits.ts';
import { dayRow, lastBooks, tradeRow } from './store-shadow.ts';

const RULES = tradingRules(trading), START = BigInt(config.shadow.STARTING_CASH_USD) * 100n;
/** An overall reading older than this isn't one of that evening: each name gets one every day. */
const READING_HOURS = 48;

/** The second manager call. It goes through the engine's own meter; null when there was no usable answer, whatever the reason. */
export type AskManagerB = (run: Run, sheet: ManagerSheet) => Promise<{ answer: ManagerDecisions | null; note: string | null; costMicroUsd: number }>;

export async function shadowJob(env: Pick<Env, 'DB' | 'RAW'>, askManagerB: AskManagerB, most = 5): Promise<StepResult> {
  const last = await lastBooks(env.DB), notes: string[] = [];
  let items = 0, cost = 0;
  for (const { run, rules } of await evenings(env.DB, last?.A.day ?? null, most)) {
    if (!last) { const { have, of } = await closesOf(env.DB, run); if (!of || have * 100 < of * config.shadow.begin_with_closes_pct) return { items: 0, dropped: 0, costMicroUsd: 0, note: `${run.londonDate}: not begun, ${have} of ${of} stocks have that day's close` }; }
    const got = await playEvening(env, run, rules, askManagerB);
    items++; cost += got.costMicroUsd; notes.push(`${run.londonDate}: ${got.note}`);
  }
  return { items, dropped: 0, costMicroUsd: cost, note: notes.join('; ') || 'no new evening' };
}

const AS_OF = "COALESCE((SELECT f.as_of FROM fact_sheets f WHERE f.run_id = p.id AND f.agent = 'manager' ORDER BY f.rowid LIMIT 1), p.created_at)";
/**
 * Published evenings that are not played yet, oldest first. The first one ever is the newest: both begin on that day, and so does the line of every name in
 * equal parts. So it has to be one on which New York traded, or no share would have a price to begin with, for good.
 */
async function evenings(db: D1Database, after: string | null, most: number): Promise<{ run: Run; rules: string }[]> {
  const { results } = await db.prepare(`SELECT p.id AS runId, p.account_id AS accountId, p.london_date AS londonDate, r.us_session_date AS usSession, r.universe_version AS universeVersion, r.rules_hash AS rules,
      ${AS_OF} AS asOf
    FROM publications p JOIN runs r ON r.id = p.id WHERE p.london_date > ?1 AND p.rowid = (SELECT MAX(q.rowid) FROM publications q WHERE q.london_date = p.london_date) ORDER BY p.london_date ${after === null ? 'DESC' : 'ASC'} LIMIT ?2`)
    .bind(after ?? '', after === null ? 1 : most).all<Omit<Run, 'coinSession'> & { rules: string }>();
  return results.filter(r => after !== null || r.usSession === r.londonDate).map(({ rules, ...r }) => ({ rules, run: { ...r, asOf: new Date(r.asOf).toISOString(), coinSession: new Date(Date.parse(r.asOf) - 86_400_000).toISOString().slice(0, 10) } }));
}

/** How many of the evening's stocks have a close of its own day. One without it on the first day is missing from the line in equal parts, or comes into it later than the rest. */
async function closesOf(db: D1Database, run: Run): Promise<{ have: number; of: number }> {
  const shares = (await membersOfVersion(db, run.universeVersion, [])).filter(m => m.assetClass !== 'crypto').map(m => m.symbol);
  return { have: (await barsAsOf(db, shares, run.londonDate, run.londonDate, run.asOf)).filter(b => isWholeDay(b)).length, of: shares.length };
}

async function playEvening(env: Pick<Env, 'DB' | 'RAW'>, run: Run, rules: string, askManagerB: AskManagerB): Promise<{ note: string; costMicroUsd: number }> {
  const db = env.DB, before = await lastBooks(db) ?? { A: openBook(run.londonDate, START), B: openBook(run.londonDate, START) }, begins = before.A.day === run.londonDate;
  const { evening, a, b, note, costMicroUsd } = await callsOf(env, run, askManagerB);
  // Everything that has to have a price this evening.
  const owned = [...new Set([before.A, before.B].flatMap(k => [...k.holdings, ...k.orders].map(x => x.symbol)))], needed = [...new Set([...owned, ...a.list.map(c => c.symbol), ...b.list.map(c => c.symbol)])];
  const listed = new Set((await membersOfVersion(db, run.universeVersion, [])).map(m => m.symbol)), terms = new Map<string, Terms>(), marks = new Map<string, bigint>();
  for (const m of await membersOfVersion(db, run.universeVersion, owned)) {
    if (m.assetClass === 'crypto' && m.priceStep === null) continue; // as when it is published: no order without a step
    terms.set(m.symbol, { assetClass: m.assetClass, qtyStep: parseDecimal(m.qtyStep), priceSteps: m.assetClass === 'crypto' ? singleStep(parseDecimal(m.priceStep!)) : RULES.sizing.sharePriceSteps, fractionable: true });
  }
  for (const symbol of needed) { const t = terms.get(symbol), price = t ? await latestPrice(db, run, symbol, t.assetClass) : null; if (price) marks.set(symbol, price); }

  const days = { to: run.londonDate, terms, marks, left: new Set(owned.filter(s => !listed.has(s))), ...(begins ? { sessions: new Set<string>(), bar: () => undefined, changes: [] } : await since(db, before, run, owned, [...listed].filter(s => !s.includes('/')).slice(0, 10))) };
  const rows: D1PreparedStatement[] = [], benchmark = await holdAll(db, run);
  for (const [portfolio, calls] of [['A', a], ['B', b]] as const) {
    const was = before[portfolio], went = begins ? { book: was, trades: [] } : settle(was, days, RULES);
    const { book, said } = decide(went.book, calls, { terms, marks }, was.valueCents, RULES);
    rows.push(...went.trades.map(t => tradeRow(db, portfolio, t)), dayRow(db, portfolio, book, { said, counts: evening, note, benchmark, rules: `${config.version}:${rules}`, runId: run.runId }));
  }
  await db.batch(rows); // both portfolios' evening or neither's
  return { note: [`${rows.length - 2} trades`, note].filter(Boolean).join(', '), costMicroUsd };
}

/** What happened between two evenings: prices, trading days, splits and dividends. */
async function since(db: D1Database, before: Record<'A' | 'B', Book>, run: Run, owned: readonly string[], some: readonly string[]) {
  const last = before.A.day, from = [last, ...[before.A, before.B].flatMap(b => b.holdings.flatMap(h => h.waits ?? []))].sort()[0]!;
  const lastAsOf = await db.prepare(`SELECT ${AS_OF} AS at FROM intel_shadow_days d JOIN publications p ON p.id = d.run_id WHERE d.portfolio = 'A' AND d.day = ?`).bind(last).first<string>('at');
  const bars = new Map<string, PlayBar>(), sessions = new Set<string>();
  for (const b of await barsAsOf(db, [...new Set([...owned, ...some])], from, run.londonDate, run.asOf)) {
    const coin = b.symbol.includes('/'), whole = isWholeDay(b);
    if (!coin && whole) sessions.add(b.sessionDate);
    // Of a coin's day that still runs only the open is asked for.
    if (coin || whole) bars.set(`${b.symbol} ${b.sessionDate}`, { open: parseDecimal(b.open), high: parseDecimal(b.high), low: parseDecimal(b.low), close: parseDecimal(b.close), fetchedAt: b.fetchedAt });
  }
  const of = (s: { symbol: string; kind: string; exDate: string }): string => `${s.symbol} ${s.kind} ${s.exDate}`, known = new Set((await splitsAsOf(db, owned, lastAsOf ?? run.asOf)).map(of));
  const changes: Change[] = [
    ...(await splitsAsOf(db, owned, run.asOf)).map((s): Change => ({ kind: 'split', late: !known.has(of(s)), symbol: s.symbol, exDate: s.exDate, newRate: parseDecimal(s.newRate), oldRate: parseDecimal(s.oldRate) })),
    ...(await listedEventsAsOf(db, owned, run.asOf)).flatMap((e): Change[] => (e.kind === 'cash_dividend' && e.amount !== null && (e.currency ?? 'USD') === 'USD' ? [{ kind: 'dividend', symbol: e.symbol, exDate: e.exDate, perShare: parseDecimal(e.amount) }] : [])),
  ];
  return { sessions, changes, bar: (symbol: string, day: string): PlayBar | undefined => bars.get(`${symbol} ${day}`) };
}

/** Every name of the first evening's list in equal parts, bought then and never touched. */
async function holdAll(db: D1Database, run: Run): Promise<bigint | null> {
  const { results } = await db.prepare("SELECT d.day, r.universe_version AS version FROM intel_shadow_days d JOIN runs r ON r.id = d.run_id WHERE d.portfolio = 'A' ORDER BY d.day").all<{ day: string; version: string }>();
  const members = await membersOfVersion(db, results[0]?.version ?? run.universeVersion, []);
  return (await buyAndHold(db, run, members.map(m => m.symbol), START, [...results.map(r => r.day), run.londonDate])).values?.at(-1) ?? null;
}

type Side = { list: { symbol: string; eligible: boolean }[]; decisions: ManagerDecisions['decisions']; signals: Map<string, Signals> };
type Verdict = VerdictRow & { bullish: number | null };
/** What each manager saw and said. `evening`: both gave an answer. An evening without one of them counts for neither, or a missing answer would look like caution. */
async function callsOf(env: Pick<Env, 'DB' | 'RAW'>, run: Run, askManagerB: AskManagerB): Promise<{ evening: boolean; a: Side; b: Side; note: string | null; costMicroUsd: number }> {
  const db = env.DB, shown = (await db.prepare('SELECT symbol, agree, eligible, ineligible_reason, score, shortlisted FROM candidates WHERE run_id = ?').bind(run.runId).all<CandidateRow & { shortlisted: number }>()).results;
  const verdicts = (await db.prepare(`SELECT v.symbol, v.check_name, v.signal, v.label, v.text, v.short_reason, v.bullish_pct AS bullish, CASE WHEN c.reject_reason LIKE '${CARRIED}%' THEN (SELECT o.london_date FROM verdicts w JOIN runs o ON o.id = w.run_id WHERE w.id = v.reused_from) END AS carried_from
    FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ?`).bind(run.runId).all<Verdict>()).results;
  const engine = await engineSays(db, shown.map(c => c.symbol), run.asOf), why = (reason: string): Set<string> => new Set(shown.filter(c => c.ineligible_reason === reason).map(c => c.symbol)), refused = why('Not tradable at the broker');
  // The evening's own list with the engine's answer in place of its Sentiment check, by the evening's own rules.
  const states = (await statesOf(db, run, why('Already held'), why('An order is already open'), new Map([...engine].map(([s, e]) => [s, { signal: e.signal, bullishPct: 50 + e.value / 2 }])))).map((n): NameState => ({ ...n, tradable: !refused.has(n.symbol) }));
  const listB = shortlist(states, RULES.candidates).map((c): CandidateRow => ({ symbol: c.symbol, agree: c.agree, eligible: c.eligible ? 1 : 0, ineligible_reason: c.ineligibleReason, score: c.score })), listA = shown.filter(c => c.shortlisted === 1);
  const words = verdicts.map((v): Verdict => { const e = v.check_name === 'sentiment' ? engine.get(v.symbol) : undefined; return e ? { ...v, signal: e.signal, label: 'Engine', text: e.text, short_reason: e.short, carried_from: null } : v; });
  const signals = (of: readonly Verdict[]): Map<string, Signals> => { const out = new Map<string, Signals>(); for (const v of of) out.set(v.symbol, { ...out.get(v.symbol) ?? { fundamentals: 'none', sentiment: 'none', technicals: 'none' }, [v.check_name]: v.signal }); return out; };
  const a: Side = { list: listA.map(c => ({ symbol: c.symbol, eligible: c.eligible === 1 })), decisions: [], signals: signals(verdicts) }, b: Side = { list: listB.map(c => ({ symbol: c.symbol, eligible: c.eligible === 1 })), decisions: [], signals: signals(words) };

  const answerA = await storedAnswer(env, run) ?? (shown.length && !listA.length ? { decisions: [], refused: [] } : null);
  if (!answerA) return { evening: false, a, b, note: 'the evening had no usable answer, so it counts for neither', costMicroUsd: 0 };
  const seen = (s: Side): string => JSON.stringify([...s.list].sort((x, y) => (x.symbol < y.symbol ? -1 : 1)).map(c => [c.symbol, c.eligible, s.signals.get(c.symbol)]));
  let got: { answer: ManagerDecisions | null; note: string | null; costMicroUsd: number };
  if (seen(a) === seen(b)) got = { answer: answerA, note: 'the readings changed no check on the list, so both have the same calls', costMicroUsd: 0 };
  else if (!listB.length) got = { answer: { decisions: [], refused: [] }, note: null, costMicroUsd: 0 };
  else {
    // Kept before anything rests on it: a second go neither asks nor pays again.
    const key = `intel/shadow/${run.runId}.json`, kept = await (await env.RAW.get(key))?.json<typeof got>();
    got = kept ? { ...kept, costMicroUsd: 0 } : await askManagerB(run, await sheetB(env, run, listB, words));
    if (!kept) await env.RAW.put(key, JSON.stringify(got), { httpMetadata: { contentType: 'application/json' } });
  }
  if (!got.answer) return { evening: false, a, b, note: `B's manager gave no usable answer, so the evening counts for neither${got.note ? `: ${got.note}` : ''}`, costMicroUsd: got.costMicroUsd };
  return { evening: true, a: { ...a, decisions: answerA.decisions }, b: { ...b, decisions: got.answer.decisions }, note: got.note, costMicroUsd: got.costMicroUsd };
}

/** The evening's own sheet but for the Sentiment check and the names that follow from it. What the account holds stands on both alike. */
async function sheetB(env: Pick<Env, 'DB' | 'RAW'>, run: Run, list: readonly CandidateRow[], verdicts: readonly VerdictRow[]): Promise<ManagerSheet> {
  const key = await env.DB.prepare("SELECT r2_key FROM fact_sheets WHERE run_id = ? AND agent = 'manager' ORDER BY rowid LIMIT 1").bind(run.runId).first<string>('r2_key'), own = key === null ? null : await (await env.RAW.get(key))?.json<ManagerSheet>();
  const sheet = managerSheet(run.asOf, list, verdicts, { valueCents: START, cashCents: START, positions: [] });
  if (!own) return sheet;
  const weights = new Map(own.names.map(n => [n.symbol, n.weight]));
  return { ...sheet, portfolio: own.portfolio, names: sheet.names.map(n => { const weight = weights.get(n.symbol); return weight === undefined ? n : { ...n, weight }; }) };
}

/** The engine's answer to the Sentiment check for each name with an overall reading of that evening. */
async function engineSays(db: D1Database, symbols: readonly string[], asOf: string): Promise<Map<string, { signal: '+' | '=' | '-'; value: number; short: string; text: string }>> {
  const newest = (reading: string): string => `(SELECT r.rowid FROM intel_readings r WHERE r.subject = s.value AND r.reading = '${reading}' AND r.as_of <= ?2 ORDER BY r.as_of DESC LIMIT 1)`;
  const { results } = await db.prepare(`SELECT s.value AS symbol, o.value, o.direction, o.as_of AS at, c.value AS confidence FROM json_each(?1) s JOIN intel_readings o ON o.rowid = ${newest('overall')} LEFT JOIN intel_readings c ON c.rowid = ${newest('confidence')}`)
    .bind(JSON.stringify(symbols), asOf).all<{ symbol: string; value: number | null; direction: string | null; at: string; confidence: number | null }>();
  return new Map(results.flatMap(r => {
    const signal = Date.parse(asOf) - Date.parse(r.at) > READING_HOURS * 3_600_000 ? null : engineSignal(r.value, r.confidence, config.shadow);
    return signal === null || r.value === null ? [] : [[r.symbol, { signal, value: r.value, short: `news and filings read ${signed(r.value)}`, text: `News, filings and insider trades read ${signed(r.value)} from -100 to +100${r.direction ? `, ${r.direction}` : ''}. Evidence ${r.confidence ?? 0} of 100.` }]];
  }));
}
