// The part of the Phase 4 report about the practice evenings (docs/50-phases.md): every proposal with its checks and what the price
// did after, what was dropped, what each evening cost and what was missing. Written again after each of them, so the newest one
// has all. It holds prices and results, so it goes to R2 and nowhere else (ADR-013): its job row says only that it is there.
import config from '../../../../config/trading.json';
import { parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import { NEWS_NOT_USED, newsCounted, newsWasNoCheck } from '../agents/outlets.ts';
import { isEventReason } from '@pentad/core/events';
import type { CheckResult } from '@pentad/core/risk';
import { tradingRules } from '@pentad/core/rules';
import { barsAsOf } from '../storage/bars.ts';
import { pinsOfRun } from '../storage/names.ts';
import { addDays } from '../run/collect.ts';
import { madeGood } from '../run/tries.ts';
import { isWholeDay } from './bars.ts';
import type { Run } from './run.ts';

interface Evening { id: string; day: string; session: string | null; status: string | null; note: string | null; calls: number; cost: number }
interface Made { id: string; run: string; symbol: string; side: string; weight: number | null; qty: string; limit: string | null; stop: string | null; price: string; status: string; reason: string; checks: string; reasons: string | null; f: string | null; s: string | null; t: string | null }
interface Counted { run: string; what: string; n: number }
interface Refused { run: string; symbol: string; action: string; reason: string }
interface Sheets { run: string; ok: number; note: string | null }
interface Missing { run: string; step: string; ok: number; note: string | null }

const NAMES_A_QUERY = 50;
export const percent = (bps: bigint | null): string => (bps === null ? 'not known' : `${bps < 0n ? '-' : '+'}${(Number(bps < 0n ? -bps : bps) / 100).toFixed(2)}%`);
export const some = <T>(all: readonly T[], line: (x: T) => string, none: string): string[] => (all.length ? all.map(x => `- ${line(x)}`) : [none]);
/** One row of a table: a bar or a line break in a text would end its cell. */
export const cells = (...all: (string | number)[]): string => `| ${all.map(c => String(c).replace(/\s+/g, ' ').replaceAll('|', '/')).join(' | ')} |`;

const stories = (n: number): string => `${n} ${n === 1 ? 'story' : 'stories'}`;
/** Whose news did not count that evening (ADR-023). Nothing when the step was not whole: then its own note stands below, and says it. */
export function newsLine(sheets: Omit<Sheets, 'run'> | undefined): string[] {
  if (newsWasNoCheck(sheets?.note)) return [`- ${NEWS_NOT_USED}`];
  if (sheets?.ok === 0) return [];
  const n = newsCounted(sheets?.note ?? null);
  if (!n) return ['- News: not known.'];
  if (!n.of) return ['- News: there were no stories.'];
  if (!n.left) return [`- News: every one of ${stories(n.of)} came from a source on the list.`];
  const named = n.sources.reduce((sum, s) => sum + s.count, 0) < n.left ? ' among others' : '';
  return [`- News: ${n.left} of ${stories(n.of)} did not count, because the source is not on the list (${n.sources.map(s => `${s.name} ${s.count}`).join(', ')}${named}).${n.short ? ` Because of it ${n.short} ${n.short === 1 ? 'name' : 'names'} had too few left.` : ''}`];
}

/** A request that failed is on record as the provider's part, the reason and the answer's number, and nothing else. */
const fault = (j: Pick<Missing, 'step' | 'note'>, quoted: (note: string) => string): string => (j.note === null ? 'no reason kept' : j.step.endsWith(': dropped') && /^[a-z_.]+ [a-z_ ]+(?: \([1-5]\d\d\))?$/.test(j.note) ? j.note : quoted(j.note));
/** What an evening did not get, and as a fact beside it what only a later try got. */
export function missed(rows: readonly Omit<Missing, 'run'>[], quoted: (note: string) => string = note => note.replace(/\s+/g, ' ')): string[] {
  const { rows: cured, says } = madeGood(rows);
  return [...some(rows.filter(j => !j.ok && !cured.has(j)), j => `${j.step}: ${fault(j, quoted)}`, 'Nothing.'), ...(says === null ? [] : ['', `- ${says}`])];
}

/** The run says for how many; which they are is said here. */
const noSheet = (names: readonly { symbol: string }[]): string[] => (names.length ? ['', `- Not researched, because their stored data could not be read: ${names.map(n => n.symbol).join(', ')}.`] : []);

/** The Owner's decision to work without news, once for the whole report and only when there was such an evening (ADR-023). */
export const withoutNews = (evenings: number, of: number): string[] => (evenings === 0 ? [] : [
  `The Owner decided to work without news for now: it was no check on ${evenings === of ? (of === 1 ? 'this evening' : `any of these ${of} evenings`) : `${evenings} of these ${of} evenings`}. A buy then needs both Fundamentals and Technicals to be good, so a coin without figures of its own is not bought.`, '',
]);

const BANDS = tradingRules(config).grading.bandBps, [SMALL, LARGE] = [BANDS.us_equity, BANDS.crypto].sort((a, b) => Number(a - b)) as [bigint, bigint];
/** How far a price went, in the bands of the grading only, and whether that is what the proposal was for. Judged on the exact prices. */
export function inBands(then: bigint, now: bigint, side: string, coin: boolean): string {
  const change = (now - then) * 10_000n, size = change < 0n ? -change : change, over = (bps: bigint): boolean => size >= bps * then, way = change < 0n ? 'down' : 'up', pct = (bps: bigint): string => `${Number(bps) / 100}%`;
  const right = over(coin ? BANDS.crypto : BANDS.us_equity) && way === (side === 'buy' ? 'up' : 'down');
  return `${over(LARGE) ? `${way} ${pct(LARGE)} or more` : over(SMALL) ? `${way} ${pct(SMALL)} to ${pct(LARGE)}` : `within ${pct(SMALL)}`}, so ${right ? 'right' : 'wrong'} so far`;
}

/** What the price did after, for the Owner exactly and for the version that is passed on in bands. */
interface After { exact: string; bands: string }
/** The close the proposal was made from, and those after it, all as adjusted now: a split in between changes nothing. */
async function pricesAfter(db: D1Database, run: Run, evenings: ReadonlyMap<string, Evening>, made: readonly Made[]): Promise<Map<string, After>> {
  const names = [...new Set(made.map(p => p.symbol))], bars = new Map<string, { day: string; close: bigint }[]>(), out = new Map<string, After>();
  const first = [...evenings.values()].map(e => e.day).sort()[0]!;
  for (let k = 0; k < names.length; k += NAMES_A_QUERY) {
    for (const b of (await barsAsOf(db, names.slice(k, k + NAMES_A_QUERY), addDays(first, -7), run.londonDate, run.asOf)).filter(isWholeDay)) bars.set(b.symbol, [...bars.get(b.symbol) ?? [], { day: b.sessionDate, close: parseDecimal(b.close) }]);
  }
  for (const p of made) {
    const evening = evenings.get(p.run)!, made = p.symbol.includes('/') ? addDays(evening.day, -1) : evening.session ?? evening.day, own = bars.get(p.symbol) ?? [];
    const then = own.filter(b => b.day <= made).at(-1), after = own.filter(b => b.day > made), last = after.at(-1);
    const none = !then ? 'its price then is not stored' : 'no close since';
    out.set(p.id, !then || !last ? { exact: none, bands: none } : { bands: `${inBands(then.close, last.close, p.side, p.symbol.includes('/'))}, by ${last.day}`, exact: `${percent(changeBps(last.close, then.close))} by ${last.day}; lowest close since ${percent(changeBps(after.reduce((low, b) => (b.close < low ? b.close : low), last.close), then.close))}` });
  }
  return out;
}

/**
 * The evenings a report is about: those under the settings of the one that writes it (`rules_hash`, `prompt_version`), which is what the gate counts as
 * one row (docs/50-phases.md, Phase 4). ?1 is the account and ?2 the run. Figures of two kinds of evening added up would speak of neither.
 */
export const ITS_KIND = "SELECT k.id FROM runs k JOIN runs w ON w.id = ?2 WHERE k.account_id = ?1 AND k.kind = 'daily' AND k.rules_hash = w.rules_hash AND k.prompt_version = w.prompt_version";
/** The days of the others, the oldest first. */
export const otherDays = async (db: D1Database, run: Run): Promise<string[]> =>
  (await db.prepare(`SELECT london_date AS day FROM runs WHERE account_id = ?1 AND kind = 'daily' AND id NOT IN (${ITS_KIND}) ORDER BY london_date`).bind(run.accountId, run.runId).all<{ day: string }>()).results.map(x => x.day);
export const notCounted = (days: readonly string[]): string[] => (days.length ? [`Not counted anywhere below: ${days.length === 1 ? 'one evening' : `${days.length} evenings`} under other rules, limits, models or prompts than tonight's (${days.join(', ')}).`, ''] : []);
/** A share is bought only on a day with a US session, so these evenings tried less. */
export const marketClosed = (evenings: readonly { day: string; session: string | null }[]): string[] => {
  const closed = evenings.filter(x => x.session === null).map(x => x.day);
  return closed.length ? [`The US market was closed on ${closed.length} of these ${evenings.length} days (${closed.join(', ')}): no share could be bought then, only coins.`, ''] : [];
};
/**
 * Which names the Owner had pinned on each evening. They always go before the manager, so a pin in the middle can change what is proposed: each
 * evening that began with others than the one before is named. Their order decides nothing.
 */
export function pinned(evenings: readonly { day: string; pins: readonly string[] }[]): string[] {
  const all = evenings.map(x => ({ day: x.day, names: [...x.pins].sort().join(', ') || 'none' })), [first] = all;
  if (!first) return [];
  const changes = all.filter((x, k) => k > 0 && x.names !== all[k - 1]!.names);
  return [`Pinned names always go before the manager. ${changes.length ? `They changed between these evenings. ${[first, ...changes].map(x => `From ${x.day}: ${x.names}.`).join(' ')}` : `They were the same on all these evenings: ${first.names}.`}`, ''];
}

interface Rows { /** Days of evenings of another kind. */ others: string[]; /** When a name was proposed on one of those, the first day. */ earlier: Map<string, string>; evenings: Evening[]; made: Made[]; dropped: Counted[]; refused: Refused[]; missing: Missing[]; sheets: Sheets[]; unread: { run: string; symbol: string }[]; after: Map<string, After> }
async function rowsOf(db: D1Database, run: Run): Promise<Rows> {
  const mine = `run_id IN (${ITS_KIND})`, others = await otherDays(db, run);
  const [e, p, d, r, m, s, u, o] = await db.batch([
    db.prepare(`SELECT r.id, r.london_date AS day, r.us_session_date AS session, (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) AS status, (SELECT b.note FROM publications b WHERE b.id = r.id) AS note,
      (SELECT COUNT(*) FROM agent_calls a WHERE a.run_id = r.id AND a.cost_micro_usd > 0) AS calls, (SELECT COALESCE(SUM(a.cost_micro_usd), 0) FROM agent_calls a WHERE a.run_id = r.id) AS cost FROM runs r WHERE r.id IN (${ITS_KIND}) ORDER BY r.london_date`).bind(run.accountId, run.runId),
    db.prepare(`SELECT p.id, p.run_id AS run, p.symbol, p.side, p.weight_bps AS weight, p.qty, p.limit_price AS "limit", p.stop_price AS stop, p.reference_price AS price, p.initial_status AS status, c.reason, v.checks_json AS checks, v.portfolio_json -> 'reasons' AS reasons,
      ${(['fundamentals', 'sentiment', 'technicals'] as const).map(k => `(SELECT x.label FROM verdicts x WHERE x.run_id = p.run_id AND x.symbol = p.symbol AND x.check_name = '${k}') AS ${k[0]}`).join(', ')}
      FROM proposals p JOIN calls c ON c.id = p.call_id JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.account_id = ?1 AND p.mode = 'dry' AND p.${mine} ORDER BY p.created_at, p.rowid`).bind(run.accountId, run.runId),
    db.prepare(`SELECT run_id AS run, agent || ': ' || COALESCE(CASE WHEN instr(reject_reason, ': ') > 0 THEN substr(reject_reason, 1, instr(reject_reason, ': ') - 1) ELSE reject_reason END, 'no reason kept') AS what, COUNT(*) AS n FROM agent_calls WHERE outcome = 'rejected' AND ${mine} GROUP BY 1, 2 ORDER BY 1, 3 DESC, 2`).bind(run.accountId, run.runId),
    db.prepare(`SELECT run_id AS run, symbol, action, reason FROM rejected_actions WHERE ${mine} ORDER BY rowid`).bind(run.accountId, run.runId),
    db.prepare(`SELECT run_id AS run, step, ok, note FROM job_runs WHERE (ok = 0 OR step LIKE 'prices %') AND ${mine} ORDER BY rowid`).bind(run.accountId, run.runId),
    db.prepare(`SELECT run_id AS run, ok, note FROM job_runs WHERE step = 'sheets' AND ${mine} ORDER BY rowid`).bind(run.accountId, run.runId),
    db.prepare(`SELECT DISTINCT run_id AS run, symbol FROM agent_calls WHERE reject_reason = 'no sheet could be built' AND ${mine} ORDER BY symbol`).bind(run.accountId, run.runId),
    db.prepare(`SELECT p.symbol, MIN(r.london_date) AS day FROM proposals p JOIN runs r ON r.id = p.run_id WHERE p.account_id = ?1 AND p.mode = 'dry' AND p.run_id NOT IN (${ITS_KIND}) GROUP BY p.symbol`).bind(run.accountId, run.runId),
  ]);
  const evenings = e!.results as unknown as Evening[], made = p!.results as unknown as Made[], dropped = d!.results as unknown as Counted[], refused = r!.results as unknown as Refused[], missing = m!.results as unknown as Missing[], sheets = s!.results as unknown as Sheets[], unread = u!.results as unknown as { run: string; symbol: string }[];
  return { others, earlier: new Map((o!.results as { symbol: string; day: string }[]).map(x => [x.symbol, x.day])), evenings, made, dropped, refused, missing, sheets, unread, after: await pricesAfter(db, run, new Map(evenings.map(x => [x.id, x])), made) };
}

const of = <T extends { run: string }>(all: readonly T[], id: string): T[] => all.filter(x => x.run === id);
const titleOf = (day: string, x: Pick<Made, 'side' | 'symbol' | 'status'>): string => `### ${day}: ${x.side === 'buy' ? 'Buy' : 'Sell'} ${x.symbol}, ${x.status === 'blocked' ? 'blocked' : 'would have waited for approval'}`;
const PRACTICE = 'Practice, with no account behind it: each evening worked on real data with a pretend account of $100,000 and nothing held. No order was or can be made from any of this.';

export async function practiceReport(db: D1Database, run: Run): Promise<string> {
  const { others, evenings, made, dropped, refused, missing, sheets, unread, after } = await rowsOf(db, run);
  const byId = new Map(evenings.map(x => [x.id, x])), names = new Set(made.map(x => x.symbol)).size;
  const on = (id: string): string => byId.get(id)!.day, notUsed = (id: string): boolean => of(sheets, id).some(x => newsWasNoCheck(x.note));
  return [
    `# The practice evenings, up to ${run.londonDate}`, '',
    PRACTICE, '', ...notCounted(others),
    `The pretend account is empty again every evening, so the same name can be proposed evening after evening. Proposals below: ${made.length}. Different names among them: ${names}.`, '',
    ...marketClosed(evenings), ...pinned(await Promise.all(evenings.map(async x => ({ day: x.day, pins: await pinsOfRun(db, { runId: x.id, accountId: run.accountId }) })))), ...withoutNews(evenings.filter(x => notUsed(x.id)).length, evenings.length),
    '## The evenings', '', cells('Evening', 'Ended', 'Published', 'Proposals', 'Paid AI calls', 'AI cost'), cells('---', '---', '---', '---', '---', '---'),
    ...evenings.map(x => cells(x.day, x.id === run.runId ? 'was still running when this was written' : x.status ?? 'not known', x.note ?? 'nothing', of(made, x.id).length, x.calls, `$${(x.cost / 1_000_000).toFixed(4)}`)), '',
    `All evenings together cost $${(evenings.reduce((sum, x) => sum + x.cost, 0) / 1_000_000).toFixed(4)}.`, '',
    '## The proposals', '', ...(made.length ? [] : ['None.', '']),
    ...made.flatMap(x => [
      titleOf(on(x.run), x), '',
      `- ${x.qty} at ${x.limit === null ? 'the market price' : `$${x.limit} or less`}${x.weight === null ? '' : `, ${x.weight / 100}% of the account`}${x.stop === null ? '' : `, stop $${x.stop}`}; last close $${x.price}`,
      `- What the price did after: ${after.get(x.id)!.exact}`,
      `- Research: Fundamentals ${x.f ?? 'none'}, Sentiment ${notUsed(x.run) ? 'not used' : x.s ?? 'none'}, Technicals ${x.t ?? 'none'}`, `- The manager: ${x.reason.replace(/\s+/g, ' ')}`,
      ...(JSON.parse(x.checks) as CheckResult[]).map(c => `- ${c.ok ? 'Passed' : 'Failed'}: ${c.label}, ${c.value}`), ...(x.reasons === null ? [] : JSON.parse(x.reasons) as string[]).map(w => `- Failed before that: ${w}`), '',
    ]),
    '## What was dropped', '', 'An answer of the AI that does not hold against its own facts is dropped and never mended.', '',
    ...evenings.flatMap(x => [`**${x.day}**`, '', ...some(of(dropped, x.id), c => `${c.what}: ${c.n}`, 'No answer was dropped.'), ...of(refused, x.id).map(a => `- ${a.action} ${a.symbol} became no proposal: ${a.reason.replace(/\s+/g, ' ')}`), '']),
    '## What was missing', '', ...evenings.flatMap(x => [`**${x.day}**`, '', ...missed(of(missing, x.id)), ...noSheet(of(unread, x.id)), '', ...newsLine(of(sheets, x.id).at(-1)), '']),
  ].join('\n');
}

// ---- a version without prices, to be passed on ----

/**
 * The numbers a text may hold and still be quoted there. Any other, and every amount of money, could be a price. The words of a count
 * ("3 blocked", "no sheet for 3") are written by our own code behind a count and nowhere behind a price.
 */
const HARMLESS = new RegExp([
  String.raw`\b20\d\d-\d\d-\d\d\b`, String.raw`\bQ[1-4] 20\d\d\b`, String.raw`\b[1-3]?\d (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: 20\d\d)?\b`, // days
  String.raw`(?<![\d.,])\d{1,3}(?:\.\d+)?%`, String.raw`(?<![\d.,])(?:10|\d(?:\.\d)?)/10\b`, String.raw`\b\d+-(?:day|week)\b`, String.raw`\b(?:10-[KQ]|8-K|6-K|[24]0-F)\b`, String.raw`\bitem \d\.\d\d\b`,
  String.raw`(?<![\d.,])\d+ (?:waiting for approval|blocked|more|bad rows|bad items|rows not stored|filings or lists|splits listed twice|carried forward|names were not reached|stories)\b`,
  String.raw`(?<![\d.,])\d+ of \d+ (?:researched|names)\b`, String.raw`\b(?:the call failed|the AI budget was used up|the answer was refused|no sheet) for \d+(?![\d.,])`,
].join('|'), 'g');
/** A per cent with decimals beside one of these words may be how far a price went, or a yield: more exact than the bands. Whole per cents may stay. */
const OF_A_PRICE = /\b(?:clos(?:e[ds]?|ing)|prices?|averages?|high(?:er)?|low(?:er)?|rose|risen|rises?|f[ae]ll(?:en|s)?|up|down|gain(?:ed|s)?|lost|moved?|yields?|days?|daily|weeks?|since)\b/i;
const isHarmless = (text: string): boolean => !(/\d\.\d+%/.test(text) && OF_A_PRICE.test(text)) && !/[\p{N}$\u20ac\u00a3]/u.test(text.replace(HARMLESS, ''));
const LEFT_OUT = 'left out here, because a figure in it could be a price';
/** How far a price that is not believed has moved goes as well, and how far one stands from its average: only that it did, and on which side. */
const withoutMoves = (text: string): string => text.replace(/ \([-+\u2212]?\d+(?:\.\d+)?%\)/g, '').replace(/ moved \d+(?:\.\d+)?% in a day/g, ' moved far in a day').replace(/ (fell|rose) \d+(?:\.\d+)?% on /g, ' $1 far on ').replace(/\d+(?:\.\d+)?% (?=(?:above|below)\b)/g, '');
/** Why a name waits after something its company told or a headline said is for the Owner alone: here as in the manager's sheet, in one sentence for every cause. */
const WAITS = 'Not to be bought for now';
export const withoutPrices = (text: string): string => { if (isEventReason(text) || /\bheadlines?\b/i.test(text)) return WAITS; const t = withoutMoves(text); return isHarmless(t) ? t.replace(/\s+/g, ' ') : LEFT_OUT; };
/** The manager's sentence is a fixed one and then the checks' short reasons, one after the other: only those with such a figure go. */
export function reasonWithoutPrices(written: string): string {
  const reason = withoutMoves(written);
  if (isHarmless(reason)) return withoutPrices(reason);
  const at = reason.lastIndexOf(': '), says = reason.slice(0, at);
  if (at < 0 || !isHarmless(says)) return LEFT_OUT;
  return `${says}: ${[...reason.slice(at + 2).replace(/\.$/, '').split(', ').filter(isHarmless), 'and a figure that is left out here'].join(', ')}.`;
}
/** What the version to be passed on is written from: the type has no price and no quantity, which beside the weight would give the price. */
type Shown = Pick<Made, 'id' | 'run' | 'symbol' | 'side' | 'weight' | 'status' | 'reason' | 'f' | 's' | 't'> & { checks: { ok: boolean; label: string }[]; reasons: string[] };
const shownOf = (x: Made): Shown => ({
  id: x.id, run: x.run, symbol: x.symbol, side: x.side, weight: x.weight, status: x.status, reason: x.reason, f: x.f, s: x.s, t: x.t,
  checks: (JSON.parse(x.checks) as CheckResult[]).map(({ ok, label }) => ({ ok, label })), reasons: x.reasons === null ? [] : JSON.parse(x.reasons) as string[],
});

/** The same evenings from the same rows, without any price: in per cent only, and no amount of money but what the AI cost. */
export async function reportToPassOn(db: D1Database, run: Run): Promise<string> {
  const { others, earlier, evenings, made: whole, dropped, refused, missing, sheets, unread, after } = await rowsOf(db, run), made = whole.map(shownOf);
  // `whole` has the oldest first: a name's first proposal is the same in the file of every evening. One that an evening of another kind made counts for that
  // too, though it isn't here: its file may have been passed on, and a second range beside the first would nearly give a price.
  const first = new Map<string, Shown>();
  for (const x of made) if (!first.has(x.symbol)) first.set(x.symbol, x);
  const days = new Map(evenings.map(x => [x.id, x.day])), notUsed = (id: string): boolean => of(sheets, id).some(x => newsWasNoCheck(x.note)), quiet = evenings.filter(x => notUsed(x.id)).length, label = (l: string | null): string => (l === null ? 'none' : withoutPrices(l));
  const soFar = (x: Shown): string => {
    const one = first.get(x.symbol)!, before = earlier.get(x.symbol), day = days.get(one.run)!;
    if (before !== undefined && before < day) return `not said here, because it was first proposed on ${before}, an evening that isn't counted`;
    return one === x ? after.get(x.id)!.bands : `see its first proposal, of ${day}`;
  };
  // The counts without the names of the sources.
  const news = (id: string): string[] => {
    const own = of(sheets, id).at(-1), n = newsWasNoCheck(own?.note) || own?.ok === 0 ? null : newsCounted(own?.note ?? null);
    return n?.left ? [`- News: ${n.left} of ${stories(n.of)} did not count, because the source is not on the list.`] : newsLine(own);
  };
  return [
    `# The practice evenings, up to ${run.londonDate}: a version without prices, to be passed on`, '', PRACTICE, '', ...notCounted(others),
    `Left out here: every price, limit, stop, quantity and amount of money, except what the AI cost. How far a price went is said in bands only, and only at a name's first proposal. "So far" starts from the last close before the proposal; the Scorecard starts from the next opening, so the two can differ. Proposals below: ${made.length}. Different names among them: ${new Set(made.map(x => x.symbol)).size}.`, '',
    ...marketClosed(evenings), ...withoutNews(quiet, evenings.length), ...(quiet ? ['On such an evening a Buy rests on 2 of 2 checks. Where the manager writes "Two of three checks agree", those are the two.', ''] : []),
    '## The evenings', '', cells('Evening', 'Ended', 'Published', 'Proposals', 'Paid AI calls', 'AI cost'), cells('---', '---', '---', '---', '---', '---'),
    ...evenings.map(x => cells(x.day, x.id === run.runId ? 'was still running when this was written' : x.status ?? 'not known', x.note === null ? 'nothing' : withoutPrices(x.note), of(made, x.id).length, x.calls, `$${(x.cost / 1_000_000).toFixed(4)}`)), '',
    `All evenings together cost $${(evenings.reduce((sum, x) => sum + x.cost, 0) / 1_000_000).toFixed(4)}.`, '',
    '## The proposals', '', ...(made.length ? [] : ['None.', '']),
    ...made.flatMap(x => [
      titleOf(days.get(x.run)!, x), '',
      ...(x.weight === null ? [] : [`- Weight: ${x.weight / 100}% of the account`]), `- What the price did after: ${soFar(x)}`,
      `- Research: Fundamentals ${label(x.f)}, Sentiment ${notUsed(x.run) ? 'not used' : label(x.s)}, Technicals ${label(x.t)}`, `- The manager: ${reasonWithoutPrices(x.reason)}`,
      ...x.checks.map(c => `- ${c.ok ? 'Passed' : 'Failed'}: ${withoutPrices(c.label)}`), ...x.reasons.map(w => `- Failed before that: ${withoutPrices(w)}`), '',
    ]),
    '## What was dropped', '', 'An answer of the AI that does not hold against its own facts is dropped and never mended.', '',
    ...evenings.flatMap(x => [`**${x.day}**`, '', ...some(of(dropped, x.id), c => `${withoutPrices(c.what)}: ${c.n}`, 'No answer was dropped.'), ...of(refused, x.id).map(a => `- ${a.action} ${a.symbol} became no proposal: ${withoutPrices(a.reason)}`), '']),
    '## What was missing', '', ...evenings.flatMap(x => [`**${x.day}**`, '', ...missed(of(missing, x.id), withoutPrices), ...noSheet(of(unread, x.id)), '', ...news(x.id), '']),
  ].join('\n');
}
