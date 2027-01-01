// The three checks of one name as Asset detail shows them (ENG-035, AGT-043): the last finished run that looked at the name,
// with its reasons, and for a check without a verdict why there is none. An older verdict is never shown as if it were this one.
import { ukDay } from '@pentad/core/format';
import type { Signal } from '@pentad/core/technicals';
import type { Against, Asset, Verdict } from '@pentad/shared/schemas';
import { NEWS_NOT_USED } from '../agents/outlets.ts';
import { CARRIED } from '../agents/research.ts';
import { byCode } from '../agents/setups.ts';
import { GRAVE } from '../agents/write.ts';

type Check = 'fundamentals' | 'sentiment' | 'technicals';

/** The newest finished run of the account at ?1 with a verdict on the name at ?2. One from when the model still wrote its own sentences does not count (ADR-021). */
const RUN = `(SELECT r.id FROM runs r WHERE r.account_id = ?1 AND r.kind = 'daily' AND ${byCode('r.prompt_version')} AND (SELECT s.status FROM v_run_status s WHERE s.run_id = r.id) IN ('complete', 'degraded')
  AND EXISTS (SELECT 1 FROM verdicts v WHERE v.run_id = r.id AND v.symbol = ?2) ORDER BY r.london_date DESC LIMIT 1)`;

export interface Made { run: string; check: Check; signal: Signal; label: string; text: string | null; pct: number | null; why: string | null; since: string | null }
export interface Asked { check: string; outcome: string; reason: string | null }

/** Two reads: the verdicts of that run, and what became of the questions put in it. A call's id begins with its run and name. */
export const verdictReads = (db: D1Database, account: string, symbol: string): [D1PreparedStatement, D1PreparedStatement] => [
  db.prepare(`SELECT v.run_id AS run, v.check_name AS "check", v.signal, v.label, v.text, v.short_reason AS short, v.bullish_pct AS pct, c.reject_reason AS why, (SELECT o.created_at FROM verdicts o WHERE o.id = v.reused_from) AS since
    FROM verdicts v LEFT JOIN agent_calls c ON c.id = v.agent_call_id WHERE v.symbol = ?2 AND v.run_id = ${RUN}`).bind(account, symbol),
  db.prepare(`SELECT a.agent AS "check", a.outcome, a.reject_reason AS reason FROM agent_calls a WHERE a.id > ${RUN} || ':' || ?2 || ':' AND a.id < ${RUN} || ':' || ?2 || ';' ORDER BY a.rowid`).bind(account, symbol),
];

const none = (text: string): Verdict => ({ state: 'none', label: 'No verdict', text, bullish_bps: null, unchanged_since: null });

/** Why a check of a finished run has no verdict, for the Owner and not in the log's words. */
export function whyNone(asked: Asked | undefined): string {
  if (!asked) return 'The last run did not reach it.';
  if (asked.outcome === 'rejected') return 'The AI\'s answer did not pass its checks, so it was dropped.';
  if (asked.outcome === 'skipped_budget') return 'The day\'s AI budget was used up before this check.';
  if (asked.reason?.startsWith('market closed')) return 'The US market was closed, and there was nothing recent to carry over.';
  if (asked.reason === 'no sheet could be built') return 'Its stored data could not be read.';
  return 'The AI gave no answer.';
}

const STATES = { '+': 'positive', '=': 'neutral', '-': 'negative', none: 'none' } as const;
export function shown(v: Made, now: string): Verdict {
  // Nothing on the sheet: it counts as "=" in the rules, and is no opinion. What is known of its SEC filings is said all the same (ADR-024).
  if (v.label === 'No data' && v.text === NEWS_NOT_USED) return { state: 'none', label: 'Not used', text: v.text, bullish_bps: null, unchanged_since: null };
  if (v.label === 'No data') return { state: 'none', label: v.label, text: `There was nothing to judge it on.${v.check === 'fundamentals' && v.text ? ` ${v.text}` : ''}`, bullish_bps: null, unchanged_since: null };
  const carried = v.since !== null && v.why?.startsWith(CARRIED) === true;
  const from = carried ? ` From ${ukDay(v.since!, now)}: ${v.why!.includes('budget') ? 'the day\'s AI budget was used up' : 'the US market was closed'}.` : '';
  return { state: STATES[v.signal], label: v.label, text: `${v.text ?? ''}${from}`.trim(), bullish_bps: v.pct === null ? null : v.pct * 100, unchanged_since: carried ? null : v.since };
}

/** `run` is the run they are of, or null while no finished run has looked at the name. */
export function verdictsOf(made: readonly unknown[], asked: readonly unknown[], now: string): { run: string | null; research: Asset['research'] } {
  const rows = made as readonly Made[], questions = asked as readonly Asked[], run = rows[0]?.run ?? null;
  const one = (check: Check): Verdict => {
    const v = rows.find(r => r.check === check);
    return v ? shown(v, now) : none(run === null ? 'No run has looked at it yet.' : whyNone(questions.filter(q => q.check === check).at(-1)));
  };
  return { run, research: { fundamentals: one('fundamentals'), sentiment: one('sentiment'), technicals: one('technicals') } };
}
type Judged = Pick<Made, 'check' | 'signal' | 'label' | 'text'> & { short: string | null };
const ORDER: readonly Check[] = ['fundamentals', 'sentiment', 'technicals'];
/** The sentence that code puts behind "Against that," when it writes a verdict (agents/write.ts). */
const COUNTER = /(?:^|\s)Against that, (.+?)\.(?=\s|$)/;
/** The day its figure is of stands in the report this leads to. */
const PERIOD = / (?:in the (?:\w+|\d+ months) to|at) \d{1,2} \w+ \d{4}$/;
/** What speaks most against a buy or a sale (APP-266): a check that says the opposite, else one that is neutral, else the strongest figure against it. */
export function againstIt(side: 'buy' | 'sell', made: readonly unknown[]): Against | null {
  const rows = ORDER.flatMap(check => (made as readonly Judged[]).filter(v => v.check === check && v.label !== 'No data')), other = side === 'buy' ? '-' : '+';
  // What took the "+" away was a grave event told to the SEC: that is no doubt. It speaks against a buy, and for a sale.
  const grave = (v: Judged): boolean => v.short === GRAVE, against = (v: Judged): boolean => v.signal === other || (side === 'buy' && grave(v));
  const of = rows.find(against) ?? rows.find(v => v.signal === '=' && !grave(v));
  if (of) return { check: of.check, undecided: !against(of), label: of.label, fact: null };
  for (const v of rows) { const fact = COUNTER.exec(v.text ?? '')?.[1]?.replace(PERIOD, ''); if (fact) return { check: v.check, undecided: false, label: null, fact }; }
  return null;
}
/** The signs of the checks that have a verdict; one that had nothing to judge counts for none. */
export const signalsOf = (made: readonly unknown[]): Signal[] => (made as readonly Made[]).map(v => (v.label === 'No data' ? 'none' : v.signal));
