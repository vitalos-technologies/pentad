// How the calls and the checks did (docs/34-journal-and-scorecard.md section 3), counted from the journal: for the Scorecard, the
// weekly report and the go-live conditions alike, so that no two of them count differently.
import { NEWS_NOT_USED } from '../agents/outlets.ts';
import { membersOfVersion } from '../storage/members.ts';
import type { StoredLine } from './line.ts';

/** `letGo`: final without all their prices, and counted with the last grade they had, or as wrong. They are among `final`. */
export interface Tally { final: number; right: number; letGo: number }
/** What became of the proposal of a call: carried out in whole or part, turned down or let lapse by the Owner, blocked by the gate, or none was made. */
type Outcome = 'done' | 'skipped' | 'expired' | 'blocked' | 'other' | 'none';
export interface Score {
  calls: Tally & {
    /** Their days are not over, or a price is still awaited. */
    open: number;
    /** On a name that was never in the universe, so bought outside Pentad. Nobody's judgement, and in no share. */
    notGraded: number;
    names: string[];
  };
  /** The same calls by what became of them (SCR-014). */
  outcomes: Record<Outcome, Tally & { calls: number }>;
  checks: Record<'fundamentals' | 'sentiment' | 'technicals', CheckScore>;
}
export interface CheckScore extends Tally { /** How often it had nothing to judge, so no opinion and no grade. */ noOpinion: number; /** What stands in place of a share when it never had an opinion at all; else null. */ says: 'Not used' | 'No data' | null }

const tally = (): Tally => ({ final: 0, right: 0, letGo: 0 }), check = (): CheckScore => ({ ...tally(), noOpinion: 0, says: null });
const made = "r.account_id = ?1 AND r.kind = 'daily' AND r.london_date >= ?2 AND (?3 IS NULL OR r.london_date < ?3)";
interface Row { symbol: string; grade: string | null; short: number | null; status: string | null; filled: number }

/**
 * Of the calls and checks made from the evening `from` to before the evening `until`, or to today when null: a segment of the trial
 * begins at one evening's close and the calls of that evening are its own.
 */
export async function scoreOf(db: D1Database, accountId: string, from: string, until: string | null): Promise<Score> {
  const [calls, checks, newest, silent] = await db.batch([
    db.prepare(`SELECT c.symbol, g.grade, g.days_elapsed < g.horizon_days AS short, s.status,
        EXISTS (SELECT 1 FROM orders o JOIN fills f ON f.order_id = o.id WHERE o.proposal_id = p.id AND o.purpose IN ('entry', 'exit')) AS filled
      FROM calls c JOIN runs r ON r.id = c.run_id LEFT JOIN grades g ON g.subject_kind = 'call' AND g.subject_id = c.id AND g.final = 1
        LEFT JOIN proposals p ON p.call_id = c.id LEFT JOIN v_proposal_status s ON s.proposal_id = p.id
      WHERE c.opened = 1 AND ${made}`).bind(accountId, from, until),
    db.prepare(`SELECT v.check_name AS name, COUNT(*) AS final, SUM(g.grade = 'right') AS good, SUM(g.days_elapsed < g.horizon_days) AS short
      FROM verdicts v JOIN runs r ON r.id = v.run_id JOIN grades g ON g.subject_kind = 'check' AND g.subject_id = v.id AND g.final = 1 WHERE ${made} GROUP BY v.check_name`).bind(accountId, from, until),
    db.prepare(`SELECT r.universe_version AS version FROM runs r WHERE ${made} ORDER BY r.london_date DESC LIMIT 1`).bind(accountId, from, until),
    // Only what would have been graded: a share's checks of a day the US market was closed are those of the session before.
    db.prepare(`SELECT v.check_name AS name, SUM(v.label = 'No data') AS silent, SUM(v.text IS ?4) AS unused, SUM(v.signal <> 'none' AND v.label <> 'No data') AS said
      FROM verdicts v JOIN runs r ON r.id = v.run_id WHERE ${made} AND (r.us_session_date IS NOT NULL OR instr(v.symbol, '/') > 0) GROUP BY v.check_name`).bind(accountId, from, until, NEWS_NOT_USED),
  ]);
  const score: Score = {
    calls: { ...tally(), open: 0, notGraded: 0, names: [] },
    outcomes: Object.fromEntries((['done', 'skipped', 'expired', 'blocked', 'other', 'none'] as const).map(o => [o, { ...tally(), calls: 0 }])) as Score['outcomes'],
    checks: { fundamentals: check(), sentiment: check(), technicals: check() },
  };
  const rows = calls!.results as unknown as Row[], version = (newest!.results[0] as { version: string } | undefined)?.version;
  // The members at the last of these evenings, and whoever was one before.
  const known = new Set(version === undefined ? [] : (await membersOfVersion(db, version, [...new Set(rows.map(c => c.symbol))])).map(m => m.symbol)), never = new Set<string>();
  for (const c of rows) {
    if (c.grade === null && !known.has(c.symbol)) { score.calls.notGraded++; never.add(c.symbol); continue; }
    const outcome = score.outcomes[outcomeOf(c)];
    outcome.calls++;
    if (c.grade === null) { score.calls.open++; continue; }
    for (const t of [score.calls, outcome]) { t.final++; if (c.grade === 'right') t.right++; if (c.short) t.letGo++; }
  }
  score.calls.names = [...never].sort();
  for (const c of checks!.results as { name: keyof Score['checks']; final: number; good: number; short: number }[]) score.checks[c.name] = { ...score.checks[c.name], final: c.final, right: c.good, letGo: c.short };
  for (const c of silent!.results as { name: keyof Score['checks']; silent: number; unused: number; said: number }[]) {
    const its = score.checks[c.name];
    its.noOpinion = c.silent;
    if (!its.final && !c.said && c.silent) its.says = c.unused === c.silent ? 'Not used' : 'No data';
  }
  return score;
}
/** The final calls of those evenings by name, as `scoreOf` counts them: how many there were and how many were right (APP-243). */
export async function callsByName(db: D1Database, accountId: string, from: string, until: string | null): Promise<{ symbol: string; final: number; right: number }[]> {
  return (await db.prepare(`SELECT c.symbol, COUNT(*) AS final, SUM(g.grade = 'right') AS right FROM calls c JOIN runs r ON r.id = c.run_id JOIN grades g ON g.subject_kind = 'call' AND g.subject_id = c.id AND g.final = 1
    WHERE c.opened = 1 AND ${made} GROUP BY c.symbol ORDER BY c.symbol`).bind(accountId, from, until).all<{ symbol: string; final: number; right: number }>()).results;
}

const outcomeOf = ({ status, filled }: Row): Outcome => (filled ? 'done' : status === null ? 'none' : status === 'skipped' || status === 'expired' || status === 'blocked' ? status : 'other');

/** Whole percent, half up, as the Scorecard shows it. Null while there is no final grade. */
export const sharePct = ({ final, right }: Tally): number | null => (final === 0 ? null : Math.floor((right * 200 + final) / (final * 2)));

/** What the line could not say, for the report to count and name: a merger or a spin-off, and days that nothing explains. */
export function unsaid(line: Pick<StoredLine, 'marks'>): { notComparable: { symbol: string; since: string }[]; notExplained: { symbol: string; days: string[] }[] } {
  const comparable = new Map<string, string>(), explained = new Map<string, string[]>();
  for (const { symbol, date, kind } of line.marks) {
    if (kind === 'not_comparable' && !comparable.has(symbol)) comparable.set(symbol, date);
    if (kind === 'not_explained') explained.set(symbol, [...new Set([...explained.get(symbol) ?? [], date])]);
  }
  return { notComparable: [...comparable].map(([symbol, since]) => ({ symbol, since })), notExplained: [...explained].map(([symbol, days]) => ({ symbol, days })) };
}
