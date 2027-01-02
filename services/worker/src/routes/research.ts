// What an evening found, name by name; one name in one evening as it was stored then; and every decision with what became of it: screens 32,
// 33 and 34 (APP-232 to APP-234). From the journal and the stored fact sheets alone. Nothing here changes anything, and no sentence
// is a model's: an evening from when a model still wrote its own is not shown (ADR-021).
import concepts from '../../../../config/sec-concepts.json' with { type: 'json' };
import { formatDecimal } from '@pentad/core/decimal';
import { demoAgentReport, demoDecisions, demoResearchCentre } from '@pentad/shared/demo';
import type { AgentReport, Decision, DecisionJournal, ResearchCentre, ResearchCheck, ResearchName } from '@pentad/shared/schemas';
import type { Check } from '@pentad/shared/schemas';
import type { Signal } from '@pentad/core/technicals';
import type { Context } from 'hono';
import { NEWS_NOT_USED } from '../agents/outlets.ts';
import { CARRIED, labelsKey } from '../agents/research.ts';
import { byCode } from '../agents/setups.ts';
import type { FactSheet } from '../agents/sheet.ts';
import { loadOrders, type ProposalStatus } from '../broker/ledger.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { coinCredit } from '../storage/company.ts';
import { membersOfVersion, nameOf } from '../storage/members.ts';
import { nameRow, pinsOfRun } from '../storage/names.ts';
import { CANCELS, status as orderStatus } from './orders.ts';
import { PRACTICE, accountOf, expiredBecause, headOf, named, runHead, statusNow, type RunHead } from './rows.ts';
import { shown, whyNone, type Asked, type Made } from './verdicts.ts';

type C<P extends string = string> = Context<App, P>;
const CHECKS = ['fundamentals', 'sentiment', 'technicals'] as const;
/** How far back an earlier verdict still says something about a change. */
const LOOK_BACK_DAYS = 14;
/** How many decisions a page holds. */
const PAGE = 40;

/** The id of an evening ends with its day. */
const dayOf = (runId: string): string => runId.slice(-10);
const evening = (h: RunHead): NonNullable<ResearchCentre['run']> => ({ id: h.id, date: dayOf(h.id), status: h.status, finished_at: h.finishedAt, practice: h.practice });

/** An evening `r` that has reports to open: it finished, and its words are all by code. */
export const HAS_REPORTS = `r.kind = 'daily' AND ${byCode('r.prompt_version')} AND (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) IN ('complete', 'degraded')`;
/** One of those: the newest, the one asked for, or the one before it. With `symbol`, one that looked at that name. */
const finished = (db: D1Database, account: string, asked: string | null, before: string | null, symbol: string | null = null): Promise<string | null> => db.prepare(
  `SELECT r.id FROM runs r WHERE r.account_id = ?1 AND ${HAS_REPORTS} AND (?2 IS NULL OR r.id = ?2) AND (?3 IS NULL OR r.id < ?3) AND (?4 IS NULL OR EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = r.id AND v.symbol = ?4))
     ORDER BY r.london_date DESC LIMIT 1`).bind(account, asked, before, symbol).first<string>('id');
/** The range of the ids that begin with `head:`. */
const from = (head: string): [string, string] => [`${head}:`, `${head};`];

type Row = Made & { symbol: string; id: string; cited: string | null; reused: string | null; above: string | null; weeks: number | null; average: string | null };
const VERDICTS = `SELECT v.id, v.symbol, v.run_id AS run, v.check_name AS "check", v.signal, v.label, v.text, v.cited, v.bullish_pct AS pct, c.reject_reason AS why, v.reused_from AS reused,
    v.above_200d_pct AS above, v.rising_weeks AS weeks, v.avg_200d AS average, (SELECT o.created_at FROM verdicts o WHERE o.id = v.reused_from) AS since
  FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.run_id = ?1`;
const carried = (v: Row): boolean => v.reused !== null && v.why?.startsWith(CARRIED) === true;
/** One that had nothing to judge counts for none, as on Asset detail. */
const signOf = (v: Pick<Row, 'signal' | 'label'> | undefined): Signal => (!v || v.label === 'No data' ? 'none' : v.signal);

/** Why there is no verdict. The evening shown need not be the last one. */
const whyNot = (asked: readonly Asked[], check: ResearchCheck): string => { const q = asked.filter(a => a.check === check).at(-1); return q ? whyNone(q) : 'That evening did not reach it.'; };
const runAsked = (c: C): string | null => { const id = c.req.query('run'); return id === undefined || id === 'latest' ? null : id; };

/** Screen 32: `?run=` an evening's id, or the newest that finished. */
export async function researchCentre(c: C): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, asked = runAsked(c), missing = (): Response => fail(c, 404, 'not_found', 'There is no such evening, or it has not finished.');
  if (DATA_SOURCE === 'demo') return asked === null || asked === 'demo' ? c.json(demoResearchCentre(mode)) : missing();
  const now = new Date().toISOString(), account = await accountOf(db), id = account === null ? null : await finished(db, account, asked, null);
  const head = id === null ? null : headOf(await runHead(db, account!, id).first());
  if (!head) return asked === null ? c.json({ as_of: now, mode, sample: false, credit: null, run: null, due: 0, done: 0, pinned: 0, coins_only: false, compared_with: null, names: [] } satisfies ResearchCentre) : missing();
  const [first, last] = from(head.id), since = new Date(Date.parse(dayOf(head.id)) - LOOK_BACK_DAYS * 86_400_000).toISOString().slice(0, 10), previous = await finished(db, account!, null, head.id), before = previous !== null && dayOf(previous) >= since ? previous : null;
  const [[verdicts, questions, calls, earlier, version, stood], pins] = await Promise.all([
    db.batch([
      db.prepare(VERDICTS).bind(head.id),
      db.prepare('SELECT symbol, agent AS "check", outcome, reject_reason AS reason FROM agent_calls WHERE id > ?1 AND id < ?2 AND symbol IS NOT NULL ORDER BY rowid').bind(first, last),
      db.prepare('SELECT symbol, action, held FROM calls WHERE run_id = ?').bind(head.id),
      // Of each check of each name the newest one before this evening that had something to judge: with MAX, SQLite takes the other columns from that same row.
      db.prepare(`SELECT v.symbol, v.check_name AS "check", v.signal, MAX(r.london_date) AS day FROM runs r JOIN verdicts v ON v.run_id = r.id
        WHERE r.account_id = ?1 AND r.kind = 'daily' AND ${byCode('r.prompt_version')} AND r.london_date >= ?2 AND r.london_date < ?3 AND v.signal <> 'none' AND v.label <> 'No data'
          AND (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) IN ('complete', 'degraded') GROUP BY v.symbol, v.check_name`).bind(account, since, dayOf(head.id)),
      db.prepare('SELECT universe_version AS version FROM runs WHERE id = ?').bind(head.id),
      db.prepare('SELECT status FROM v_run_status WHERE run_id = ?').bind(before ?? ''),
    ]),
    pinsOfRun(db, { runId: head.id, accountId: account! }),
  ]);
  const made = verdicts!.results as unknown as Row[], put = questions!.results as unknown as (Asked & { symbol: string })[], called = calls!.results as unknown as { symbol: string; action: 'buy' | 'hold' | 'sell'; held: number }[];
  const was = earlier!.results as unknown as { symbol: string; check: ResearchCheck; signal: Exclude<Signal, 'none'>; day: string }[];
  const names = await membersOfVersion(db, (version!.results[0] as { version: string }).version, [...new Set([...made, ...called].map(r => r.symbol))]);
  const by = <T extends { symbol: string }>(rows: readonly T[]): Map<string, T[]> => { const all = new Map<string, T[]>(); for (const r of rows) all.set(r.symbol, [...(all.get(r.symbol) ?? []), r]); return all; };
  const madeOf = by(made), putOf = by(put), wasOf = by(was), callOf = by(called);
  const list = names.map(({ symbol, name }): ResearchName => {
    const mine = madeOf.get(symbol) ?? [], old = wasOf.get(symbol), call = callOf.get(symbol)?.[0], of = (check: ResearchCheck): Row | undefined => mine.find(v => v.check === check);
    const why = (check: ResearchCheck): string | null => {
      const v = of(check);
      if (v?.text === NEWS_NOT_USED) return null; // a decision and not something that is missing
      if (!v) return whyNot(putOf.get(symbol) ?? [], check);
      return v.label === 'No data' ? shown(v, now).text : carried(v) ? shown({ ...v, text: null }, now).text : null;
    };
    return {
      ...named(symbol, name), pinned: pins.includes(symbol), held: call?.held === 1, call: call?.action ?? null,
      checks: Object.fromEntries(CHECKS.map(k => { const v = of(k); return [k, { sign: signOf(v), label: v?.text === NEWS_NOT_USED ? 'Not used' : v?.label ?? 'No verdict' }]; })) as ResearchName['checks'],
      changed: old ? CHECKS.flatMap(check => { const then = old.find(v => v.check === check), now = signOf(of(check)); return !then || now === 'none' || then.signal === now ? [] : [{ check, from: then.signal, on: before !== null && then.day === dayOf(before) ? null : then.day }]; }) : null,
      missing: CHECKS.flatMap(check => { const w = why(check); return w === null ? [] : [{ check, why: w }]; }),
    };
  });
  const place = (n: ResearchName): number => (n.pinned ? pins.indexOf(n.symbol) : n.held ? pins.length : pins.length + 1);
  list.sort((a, b) => place(a) - place(b) || (a.symbol < b.symbol ? -1 : 1));
  return c.json({
    as_of: now, mode, sample: false, credit: await coinCredit(c.env, list.map(n => n.symbol), now), run: evening(head), due: head.total, done: head.done, pinned: list.filter(n => n.pinned).length,
    coins_only: head.coinsOnly, compared_with: before === null ? null : { date: dayOf(before), whole: (stood!.results[0] as { status: string }).status === 'complete' }, names: list,
  } satisfies ResearchCentre);
}

const COIN_FACTS = { market_value: 'Market value', supply: 'Coins in circulation', change_7d: 'Price change over 7 days', change_30d: 'Price change over 30 days' };
/** What a sheet of figures should have, by the word the code knows it by. */
const expected = (coin: boolean): (readonly [key: string, label: string])[] => (coin ? Object.entries(COIN_FACTS) : [...concepts.derived, ...concepts.facts].map(f => [f.key, f.label] as const));

/** What the agent had in front of it for this verdict, on the evening it was made. */
async function hadBy(env: Pick<Env, 'DB' | 'RAW'>, v: Row): Promise<AgentReport['fundamentals']['had']> {
  // Unchanged, the sheet of this evening says the same; carried over, there may be none of this evening.
  const made = carried(v) ? v.reused! : v.id;
  const stored = await env.DB.prepare(`SELECT f.r2_key AS file, o.run_id AS run, o.symbol, o.agent_call_id AS call, (SELECT r.london_date FROM runs r WHERE r.id = o.run_id) AS day
    FROM fact_sheets f JOIN verdicts o ON o.id = ?2 WHERE f.id = ?1`).bind(made, v.reused ?? v.id).first<{ file: string; run: string; symbol: string; call: string | null; day: string }>();
  const sheet = stored && await (await env.RAW.get(stored.file))?.json<FactSheet>();
  if (!sheet) return null;
  const used = new Set(JSON.parse(v.cited ?? '[]') as string[]);
  const kept = v.check === 'sentiment' && stored.call !== null ? await (await env.RAW.get(labelsKey({ londonDate: stored.day, runId: stored.run }, stored.symbol, stored.call)))?.json<{ labels: { id: string; label: 'bullish' | 'bearish' | 'neutral' }[] }>() : null;
  const labels = new Map(kept?.labels.map(l => [l.id, l.label])), facts = sheet.items.flatMap(i => ('fact' in i ? [i] : [])), has = new Set(facts.map(i => i.fact));
  return {
    facts: facts.map(i => ({ id: i.id, label: i.label, value: i.value, period: i.period ?? null, source: i.source, date: /^\d{4}-\d{2}-\d{2}/.exec(i.date)?.[0] ?? null, used: used.has(i.id) })),
    stories: sheet.items.flatMap(i => ('headline' in i ? [{ id: i.id, headline: i.headline, source: i.source, published_at: i.published, read_as: labels.get(i.id) ?? null, used: used.has(i.id) }] : [])),
    missing: v.check === 'fundamentals' ? expected(sheet.asset_class === 'crypto').filter(([key]) => !has.has(key)).map(([, label]) => label) : [],
  };
}

/** Screen 33: one name in one evening, `?run=` its id, or the newest finished one that looked at the name. */
export async function agentReport(c: C<'/api/research/:symbol'>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, symbol = c.req.param('symbol'), asked = runAsked(c), missing = (): Response => fail(c, 404, 'not_found', 'There is no report on this name of that evening.');
  if (DATA_SOURCE === 'demo') { const found = asked === null || asked === 'demo' ? demoAgentReport(mode, symbol) : null; return found ? c.json(found) : missing(); }
  const now = new Date().toISOString(), account = await accountOf(db);
  const id = account === null ? null : await finished(db, account, asked, null, symbol);
  const head = id === null ? null : headOf(await runHead(db, account!, id).first());
  if (!head) return missing();
  const [first, last] = from(`${head.id}:${symbol}`);
  const [verdicts, questions, calls, names] = await db.batch([
    db.prepare(`${VERDICTS} AND v.symbol = ?2`).bind(head.id, symbol),
    db.prepare('SELECT agent AS "check", outcome, reject_reason AS reason FROM agent_calls WHERE id > ?1 AND id < ?2 ORDER BY rowid').bind(first, last),
    db.prepare('SELECT action, weight_bps AS weight, reason, note FROM calls WHERE run_id = ?1 AND symbol = ?2').bind(head.id, symbol),
    nameRow(db, symbol),
  ]);
  const made = verdicts!.results as unknown as Row[], put = questions!.results as unknown as Asked[], call = calls!.results[0] as { action: 'buy' | 'hold' | 'sell'; weight: number | null; reason: string; note: string | null } | undefined;
  const name = (names!.results[0] as { name: string } | undefined)?.name ?? null, of = (check: ResearchCheck): Row | undefined => made.find(v => v.check === check);
  const verdictOf = (check: ResearchCheck): AgentReport['fundamentals']['verdict'] => {
    const v = of(check);
    return v ? shown(v, now) : { state: 'none', label: 'No verdict', text: whyNot(put, check), bullish_bps: null, unchanged_since: null };
  };
  const read = async (check: 'fundamentals' | 'sentiment'): Promise<AgentReport['fundamentals']> => {
    const v = of(check);
    return { verdict: verdictOf(check), from: v && carried(v) ? dayOf(v.reused!.split(':')[0]!) : null, had: v ? await hadBy(c.env, v) : null };
  };
  const [fundamentals, sentiment, credit] = await Promise.all([read('fundamentals'), read('sentiment'), coinCredit(c.env, [symbol], now)]);
  const t = of('technicals'), which = (sign: Signal): ResearchCheck[] => CHECKS.filter(k => signOf(of(k)) === sign);
  return c.json({
    as_of: now, mode, sample: false, credit, ...named(symbol, name), name: name ?? symbol, run: evening(head), fundamentals, sentiment,
    technicals: { verdict: verdictOf('technicals'), above_bps: t?.above ? Math.round(Number(t.above) * 100) : null, rising_weeks: t?.weeks ?? null, average: t?.average ?? null },
    manager: call ? { call: call.action, weight_bps: call.weight, reason: call.reason, note: call.note } : null,
    signs: { plus: which('+'), equal: which('='), minus: which('-'), none: which('none') },
  } satisfies AgentReport);
}

interface DecisionRow {
  id: string; symbol: string; name: string | null; run: string; report: number; at: string; action: 'buy' | 'hold' | 'sell'; weight: number | null; reason: string | null; note: string | null; practice: number;
  proposal: string | null; side: 'buy' | 'sell'; initial: ProposalStatus; status: ProposalStatus; since: string; madeAt: string; said: string | null; checks: string | null; answer: string | null;
  grade: 'right' | 'wrong' | null; final: number | null; move: number | null; reference: string | null; gradeId: string | null;
}

/** Screen 34: every decision, or with `?only=trades` each to buy or sell; newest first, `?before=` the last one of the page before. */
export async function decisions(c: C): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, before = c.req.query('before') ?? null, only = c.req.query('only') ?? 'all';
  if (only !== 'all' && only !== 'trades') return fail(c, 400, 'bad_filter', 'There is no such filter.');
  if (DATA_SOURCE === 'demo') return c.json(demoDecisions(mode, only === 'trades'));
  const now = new Date().toISOString(), account = await accountOf(db);
  const start = before === null ? Number.MAX_SAFE_INTEGER : await db.prepare('SELECT rowid AS n FROM calls WHERE id = ? AND account_id = ?').bind(before, account ?? '').first<number>('n');
  if (start === null) return fail(c, 404, 'not_found', 'There is no such decision.');
  const rows = account === null ? [] : (await db.prepare(`SELECT k.id, k.symbol, ${nameOf('k.symbol')} AS name, k.run_id AS run, EXISTS (SELECT 1 FROM runs r WHERE r.id = k.run_id AND ${HAS_REPORTS} AND EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = r.id AND v.symbol = k.symbol)) AS report, k.created_at AS at, k.action, k.weight_bps AS weight, k.note,
      CASE WHEN ${byCode('(SELECT r.prompt_version FROM runs r WHERE r.id = k.run_id)')} THEN k.reason END AS reason, ${PRACTICE.replaceAll('e.run_id', 'k.run_id')} AS practice,
      p.id AS proposal, p.side, p.initial_status AS initial, s.status, s.since, p.created_at AS madeAt, s.note AS said,
      (SELECT x.checks_json FROM risk_reviews x WHERE x.proposal_id = p.id ORDER BY x.rowid DESC LIMIT 1) AS checks,
      (SELECT json_object('what', x.status, 'at', x.created_at) FROM proposal_events x WHERE x.proposal_id = p.id AND x.status IN ('approved', 'confirmed', 'skipped') ORDER BY x.rowid DESC LIMIT 1) AS answer,
      g.id AS gradeId, g.grade, g.final, g.move_bps AS move, g.reference_price AS reference
    FROM (SELECT rowid AS n, * FROM calls WHERE account_id = ?1 AND rowid < ?2 ${only === 'trades' ? "AND action <> 'hold' " : ''}ORDER BY rowid DESC LIMIT ${PAGE + 1}) k
      LEFT JOIN proposals p ON p.call_id = k.id AND p.mode = ?3 LEFT JOIN v_proposal_status s ON s.proposal_id = p.id
      LEFT JOIN grades g ON g.rowid = (SELECT x.rowid FROM grades x WHERE x.subject_kind = 'call' AND x.subject_id = k.id ORDER BY x.final DESC, x.days_elapsed DESC, x.rowid DESC LIMIT 1)
    ORDER BY k.n DESC`).bind(account, start, mode).all<DecisionRow>()).results;
  const page = rows.slice(0, PAGE), ids = page.flatMap(r => (r.proposal === null ? [] : [r.proposal]));
  const [orders, cancels] = ids.length ? await Promise.all([
    loadOrders(db, "o.purpose IN ('entry', 'exit') AND o.proposal_id IN (SELECT value FROM json_each(?))", JSON.stringify(ids)),
    db.prepare(CANCELS).bind(account).all<{ id: string }>().then(r => r.results),
  ]) : [[], []];
  return c.json({
    as_of: now, mode, sample: false, credit: await coinCredit(c.env, page.map(r => r.symbol), now), next: rows.length > PAGE ? page.at(-1)!.id : null,
    items: page.map((r): Decision => {
      const p = r.proposal === null || r.practice === 1 ? null : r, order = p === null || p.initial === 'blocked' ? undefined : orders.find(o => o.proposalId === p.proposal);
      return {
        id: r.id, ...named(r.symbol, r.name), run_id: r.run, has_report: r.report === 1, at: r.at, practice: r.practice === 1, call: r.action, weight_bps: r.weight, reason: r.reason, note: r.note,
        proposal: p && {
          id: p.proposal!, side: p.side, status: statusNow({ ...p, note: p.said } as Parameters<typeof statusNow>[0], now), expired_because: expiredBecause({ ...p, note: p.said }, now),
          failed: (JSON.parse(p.checks ?? '[]') as Check[]).filter(k => !k.ok), answer: p.answer === null ? null : JSON.parse(p.answer) as { what: 'approved'; at: string },
        },
        order: order ? { id: order.id, status: orderStatus(order, cancels.some(x => x.id === order.id)), qty: formatDecimal(order.qty), filled_qty: formatDecimal(order.filledQty), avg_fill_price: order.avgFillPrice === null ? null : formatDecimal(order.avgFillPrice) } : null,
        // A price of 0 stands where none ever came: how far it moved is not known then.
        grade: r.grade === null ? null : { of: order && order.filledQty > 0n ? 'trade' : 'call', grade: r.grade, final: r.final === 1, move_bps: Number(r.reference) === 0 ? null : r.move, let_go: r.gradeId?.endsWith(':let-go') === true },
      };
    }),
  } satisfies DecisionJournal);
}
