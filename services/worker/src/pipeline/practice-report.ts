// The part of the Phase 4 report about the practice evenings (docs/50-phases.md): every proposal with its checks and what the price
// did after, what was dropped, what each evening cost and what was missing. Written again after each of them, so the newest one
// has all. It holds prices and results, so it goes to R2 and nowhere else (ADR-013): its job row says only that it is there.
import { parseDecimal } from '@pentad/core/decimal';
import { changeBps } from '@pentad/core/discover';
import { NEWS_NOT_USED, newsCounted, newsWasNoCheck } from '../agents/outlets.ts';
import type { CheckResult } from '@pentad/core/risk';
import { barsAsOf } from '../storage/bars.ts';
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

/** What an evening did not get, and as a fact beside it what only a later try got. */
export function missed(rows: readonly Omit<Missing, 'run'>[]): string[] {
  const { rows: cured, says } = madeGood(rows);
  return [...some(rows.filter(j => !j.ok && !cured.has(j)), j => `${j.step}: ${(j.note ?? 'no reason kept').replace(/\s+/g, ' ')}`, 'Nothing.'), ...(says === null ? [] : ['', `- ${says}`])];
}

/** The run says for how many; which they are is said here. */
const noSheet = (names: readonly { symbol: string }[]): string[] => (names.length ? ['', `- Not researched, because their stored data could not be read: ${names.map(n => n.symbol).join(', ')}.`] : []);

/** The Owner's decision to work without news, once for the whole report and only when there was such an evening (ADR-023). */
export const withoutNews = (evenings: number, of: number): string[] => (evenings === 0 ? [] : [
  `The Owner decided to work without news for now: it was no check on ${evenings === of ? (of === 1 ? 'this evening' : `any of these ${of} evenings`) : `${evenings} of these ${of} evenings`}. A buy then needs both Fundamentals and Technicals to be good, so a coin without figures of its own is not bought.`, '',
]);

/** The close the proposal was made from, and those after it, all as adjusted now: a split in between changes nothing. */
async function pricesAfter(db: D1Database, run: Run, evenings: ReadonlyMap<string, Evening>, made: readonly Made[]): Promise<Map<string, string>> {
  const names = [...new Set(made.map(p => p.symbol))], bars = new Map<string, { day: string; close: bigint }[]>(), out = new Map<string, string>();
  const first = [...evenings.values()].map(e => e.day).sort()[0]!;
  for (let k = 0; k < names.length; k += NAMES_A_QUERY) {
    for (const b of (await barsAsOf(db, names.slice(k, k + NAMES_A_QUERY), addDays(first, -7), run.londonDate, run.asOf)).filter(isWholeDay)) bars.set(b.symbol, [...bars.get(b.symbol) ?? [], { day: b.sessionDate, close: parseDecimal(b.close) }]);
  }
  for (const p of made) {
    const evening = evenings.get(p.run)!, made = p.symbol.includes('/') ? addDays(evening.day, -1) : evening.session ?? evening.day, own = bars.get(p.symbol) ?? [];
    const then = own.filter(b => b.day <= made).at(-1), after = own.filter(b => b.day > made), last = after.at(-1);
    out.set(p.id, !then ? 'its price then is not stored' : !last ? 'no close since'
      : `${percent(changeBps(last.close, then.close))} by ${last.day}; lowest close since ${percent(changeBps(after.reduce((low, b) => (b.close < low ? b.close : low), last.close), then.close))}`);
  }
  return out;
}

export async function practiceReport(db: D1Database, run: Run): Promise<string> {
  const mine = "run_id IN (SELECT id FROM runs WHERE account_id = ?1 AND kind = 'daily')";
  const [e, p, d, r, m, s, u] = await db.batch([
    db.prepare(`SELECT r.id, r.london_date AS day, r.us_session_date AS session, (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) AS status, (SELECT b.note FROM publications b WHERE b.id = r.id) AS note,
      (SELECT COUNT(*) FROM agent_calls a WHERE a.run_id = r.id AND a.cost_micro_usd > 0) AS calls, (SELECT COALESCE(SUM(a.cost_micro_usd), 0) FROM agent_calls a WHERE a.run_id = r.id) AS cost FROM runs r WHERE r.account_id = ?1 AND r.kind = 'daily' ORDER BY r.london_date`).bind(run.accountId),
    db.prepare(`SELECT p.id, p.run_id AS run, p.symbol, p.side, p.weight_bps AS weight, p.qty, p.limit_price AS "limit", p.stop_price AS stop, p.reference_price AS price, p.initial_status AS status, c.reason, v.checks_json AS checks, v.portfolio_json -> 'reasons' AS reasons,
      ${(['fundamentals', 'sentiment', 'technicals'] as const).map(k => `(SELECT x.label FROM verdicts x WHERE x.run_id = p.run_id AND x.symbol = p.symbol AND x.check_name = '${k}') AS ${k[0]}`).join(', ')}
      FROM proposals p JOIN calls c ON c.id = p.call_id JOIN risk_reviews v ON v.proposal_id = p.id AND v.stage = 'proposed' WHERE p.account_id = ?1 AND p.mode = 'dry' ORDER BY p.created_at, p.rowid`).bind(run.accountId),
    db.prepare(`SELECT run_id AS run, agent || ': ' || COALESCE(CASE WHEN instr(reject_reason, ': ') > 0 THEN substr(reject_reason, 1, instr(reject_reason, ': ') - 1) ELSE reject_reason END, 'no reason kept') AS what, COUNT(*) AS n FROM agent_calls WHERE outcome = 'rejected' AND ${mine} GROUP BY 1, 2 ORDER BY 1, 3 DESC, 2`).bind(run.accountId),
    db.prepare(`SELECT run_id AS run, symbol, action, reason FROM rejected_actions WHERE ${mine} ORDER BY rowid`).bind(run.accountId),
    db.prepare(`SELECT run_id AS run, step, ok, note FROM job_runs WHERE (ok = 0 OR step LIKE 'prices %') AND ${mine} ORDER BY rowid`).bind(run.accountId),
    db.prepare(`SELECT run_id AS run, ok, note FROM job_runs WHERE step = 'sheets' AND ${mine} ORDER BY rowid`).bind(run.accountId),
    db.prepare(`SELECT DISTINCT run_id AS run, symbol FROM agent_calls WHERE reject_reason = 'no sheet could be built' AND ${mine} ORDER BY symbol`).bind(run.accountId),
  ]);
  const evenings = e!.results as unknown as Evening[], made = p!.results as unknown as Made[], dropped = d!.results as unknown as Counted[], refused = r!.results as unknown as Refused[], missing = m!.results as unknown as Missing[], sheets = s!.results as unknown as Sheets[], unread = u!.results as unknown as { run: string; symbol: string }[];
  const byId = new Map(evenings.map(x => [x.id, x])), after = await pricesAfter(db, run, byId, made), names = new Set(made.map(x => x.symbol)).size;
  const on = (id: string): string => byId.get(id)!.day, of = <T extends { run: string }>(all: readonly T[], id: string): T[] => all.filter(x => x.run === id), notUsed = (id: string): boolean => of(sheets, id).some(x => newsWasNoCheck(x.note));
  return [
    `# The practice evenings, up to ${run.londonDate}`, '',
    'Practice, with no account behind it: each evening worked on real data with a pretend account of $100,000 and nothing held. No order was or can be made from any of this.', '',
    `The pretend account is empty again every evening, so the same name can be proposed evening after evening. Proposals below: ${made.length}. Different names among them: ${names}.`, '',
    ...withoutNews(evenings.filter(x => notUsed(x.id)).length, evenings.length),
    '## The evenings', '', cells('Evening', 'Ended', 'Published', 'Proposals', 'Paid AI calls', 'AI cost'), cells('---', '---', '---', '---', '---', '---'),
    ...evenings.map(x => cells(x.day, x.id === run.runId ? 'was still running when this was written' : x.status ?? 'not known', x.note ?? 'nothing', of(made, x.id).length, x.calls, `$${(x.cost / 1_000_000).toFixed(4)}`)), '',
    `All evenings together cost $${(evenings.reduce((sum, x) => sum + x.cost, 0) / 1_000_000).toFixed(4)}.`, '',
    '## The proposals', '', ...(made.length ? [] : ['None.', '']),
    ...made.flatMap(x => [
      `### ${on(x.run)}: ${x.side === 'buy' ? 'Buy' : 'Sell'} ${x.symbol}, ${x.status === 'blocked' ? 'blocked' : 'would have waited for approval'}`, '',
      `- ${x.qty} at ${x.limit === null ? 'the market price' : `$${x.limit} or less`}${x.weight === null ? '' : `, ${x.weight / 100}% of the account`}${x.stop === null ? '' : `, stop $${x.stop}`}; last close $${x.price}`,
      `- What the price did after: ${after.get(x.id)!}`,
      `- Research: Fundamentals ${x.f ?? 'none'}, Sentiment ${notUsed(x.run) ? 'not used' : x.s ?? 'none'}, Technicals ${x.t ?? 'none'}`, `- The manager: ${x.reason.replace(/\s+/g, ' ')}`,
      ...(JSON.parse(x.checks) as CheckResult[]).map(c => `- ${c.ok ? 'Passed' : 'Failed'}: ${c.label}, ${c.value}`), ...(x.reasons === null ? [] : JSON.parse(x.reasons) as string[]).map(w => `- Failed before that: ${w}`), '',
    ]),
    '## What was dropped', '', 'An answer of the AI that does not hold against its own facts is dropped and never mended.', '',
    ...evenings.flatMap(x => [`**${x.day}**`, '', ...some(of(dropped, x.id), c => `${c.what}: ${c.n}`, 'No answer was dropped.'), ...of(refused, x.id).map(a => `- ${a.action} ${a.symbol} became no proposal: ${a.reason.replace(/\s+/g, ' ')}`), '']),
    '## What was missing', '', ...evenings.flatMap(x => [`**${x.day}**`, '', ...missed(of(missing, x.id)), ...noSheet(of(unread, x.id)), '', ...newsLine(of(sheets, x.id).at(-1)), '']),
  ].join('\n');
}
