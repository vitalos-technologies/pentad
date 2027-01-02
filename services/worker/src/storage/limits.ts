// The Owner's changes of a limit (ADR-033, migration 0025). Kept here and read by the page alone: the risk gate, the evenings and the AI's money go by
// config/trading.json, and a test holds that no other file reads this table.
import trading from '../../../../config/trading.json';
import { ENDS, RAISE_WAITS_MS, changeTo, endedBy, keptUntil, limitsAt, saidLimit, type ChangeRow, type LimitChange, type LimitName, type Met, type Standings } from '@pentad/core/limits';
import { percentToBps } from '@pentad/core/rules';
import { insertIf, newId, type Row } from '../broker/ledger.ts';
import { notice } from '../broker/notify.ts';
import { fromLondon } from '../providers/zones.ts';
import { london } from '../run/schedule.ts';

type Mode = 'paper' | 'live';
/** What is in force. */
export const IN_FORCE: Readonly<Record<LimitName, number>> = {
  max_position: Number(percentToBps(trading.risk.MAX_POSITION_PCT)), daily_loss: Number(percentToBps(trading.risk.DAILY_LOSS_LIMIT_PCT)), ai_budget: Math.round(trading.budgets.AI_DAILY_BUDGET_USD * 1_000_000),
};
/** How each limit stands now, worked out anew each time from its rows, the stops and the loss days. Null for one whose rows can't be read. */
export async function standings(db: D1Database, accountId: string | null, mode: Mode, now: string): Promise<Standings> {
  if (accountId === null) return limitsAt(IN_FORCE, [], [], now);
  const [rows, met] = await db.batch([
    db.prepare(`SELECT name, id, kind, from_value AS "from", to_value AS "to", counts_from AS countsFrom, created_at AS at FROM limit_changes WHERE account_id = ? AND mode = ? ORDER BY rowid`).bind(accountId, mode),
    db.prepare(`SELECT created_at AS at, 'stopped' AS why FROM switch_events WHERE account_id = ?1 AND state = 'on' AND julianday(created_at) >= (SELECT MIN(julianday(created_at)) FROM limit_changes WHERE account_id = ?1)
      UNION ALL SELECT breached_at, 'loss_limit' FROM loss_days WHERE account_id = ?1 AND julianday(breached_at) >= (SELECT MIN(julianday(created_at)) FROM limit_changes WHERE account_id = ?1)`).bind(accountId),
  ]);
  return limitsAt(IN_FORCE, rows!.results as unknown as ChangeRow[], met!.results as unknown as Met[], now);
}

/** The start of the first evening that is at least 12 hours away. */
export function raiseCounts(now: string): string {
  const soonest = Date.parse(now) + RAISE_WAITS_MS, day = london(soonest).date, tonight = fromLondon(day, trading.run.RUN_TIME_LONDON);
  return Date.parse(tonight) >= soonest ? tonight : fromLondon(new Date(Date.parse(day) + 86_400_000).toISOString().slice(0, 10), trading.run.RUN_TIME_LONDON);
}

/** In words: "Maximum position 10% to 8%". */
const said = (c: LimitChange): string => `${ENDS[c.name].label} ${saidLimit(c.name, c.from)} to ${saidLimit(c.name, c.to)}`;

/**
 * Writes the changes, all or none, each against how its limit stood in `stand`. `use` is the passkey's, for the raises among them. False when a limit
 * moved meanwhile, or trading was stopped: then the database refuses, and nothing is written.
 */
export async function changeLimits(db: D1Database, accountId: string, mode: Mode, changes: readonly LimitChange[], stand: Standings, use: Row | null, now: string): Promise<boolean> {
  const rows: Row[] = [], told: string[] = [];
  for (const c of changes) {
    const s = stand[c.name], what = s && changeTo(s, c.to), same = { account_id: accountId, mode, name: c.name, created_at: now };
    if (!s || !what) return false;
    if (s.open) rows.push({ id: newId(now), ...same, kind: 'fell_away', from_value: s.open.value, to_value: s.value, counts_from: now, use_id: null, raise_id: s.open.id, cause: endedBy(s.open, what) });
    if (what !== 'take_back') rows.push({ id: newId(now), ...same, kind: what, from_value: s.value, to_value: c.to, counts_from: what === 'raise' ? raiseCounts(now) : now, use_id: what === 'raise' ? use!.id : null, raise_id: null, cause: null });
    told.push(what === 'take_back' ? `${ENDS[c.name].label} stays at ${saidLimit(c.name, s.value)}` : said(c));
  }
  const id = newId(now), later = keptUntil(changes);
  try {
    await db.batch([
      ...(use ? [insertIf(db, 'passkey_uses', use, '1 = 1')] : []), ...rows.map(r => insertIf(db, 'limit_changes', r, '1 = 1')),
      insertIf(db, 'owner_actions', { id, account_id: accountId, action: 'limits_changed', subject_kind: 'limits', subject_id: null, shown_json: JSON.stringify({ changes }), created_at: now }, '1 = 1'),
      notice(db, accountId, { kind: 'safety', category: 'trades', title: 'Your limits were changed', body: `${told.join('. ')}. Not in force yet: it counts ${later.all}.${later.ai ? ` ${later.ai}` : ''}`, symbol: null, link: '/settings/limits', key: `limits:${id}` }, now),
    ]);
    return true;
  } catch (error) {
    if (/limit refused|journal is immutable: (?:limit_changes|passkey_uses)/.test(String(error))) return false;
    throw error;
  }
}
/** Whether this proof has changed the limits already, for a tap that is sent again because its answer was lost. */
export const wasChangedBy = async (db: D1Database, accountId: string, challenge: string): Promise<boolean> =>
  (await db.prepare('SELECT 1 AS x FROM passkey_uses u JOIN limit_changes l ON l.use_id = u.id WHERE u.challenge_id = ? AND l.account_id = ? LIMIT 1').bind(challenge, accountId).first()) !== null;
