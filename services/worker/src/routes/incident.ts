// Screen 40: one safety incident (APP-240). When it was seen and when it was over come from its record; what Pentad did comes from the journal
// itself. Reading it ends nothing.
import type { Context } from 'hono';
import { demoIncident } from '@pentad/shared/demo';
import { Incident, IncidentKind } from '@pentad/shared/schemas';
import type { App, Env } from '../env.ts';
import { SEEN, EXPIRED } from '../broker/ledger.ts';
import { fail } from '../respond.ts';
import { named, shownNames } from '../storage/names.ts';
import { accountOf } from './rows.ts';

const MOST = 40;
type Mode = Env['TRADING_MODE'];
interface Row { id: string; kind: string; symbol: string | null; about: string; seen_at: string; over_at: string | null }
const RECORD = 'SELECT i.id, i.kind, i.symbol, i.about, i.seen_at, e.over_at FROM incidents i LEFT JOIN incident_ends e ON e.incident_id = i.id';
const kindOf = (kind: string): IncidentKind => IncidentKind.safeParse(kind).data ?? 'other';

/** The incidents that are not over, newest first, for the screens that lead to them. */
export async function openIncidents(db: D1Database, account: string, mode: Mode): Promise<{ id: string; kind: IncidentKind; symbol: string | null; seen_at: string }[]> {
  const { results } = await db.prepare(`${RECORD} WHERE i.account_id = ? AND i.mode = ? AND e.id IS NULL ORDER BY i.seen_at DESC LIMIT 20`).bind(account, mode).all<Row>();
  return results.map(({ id, kind, symbol, seen_at }) => ({ id, kind: kindOf(kind), symbol, seen_at }));
}

/** By its own id, or by that of the notice that told of it. A safety notice without a record is shown by itself. */
async function find(db: D1Database, account: string, mode: Mode, id: string): Promise<{ row: Row; isKept: boolean } | null> {
  const own = (where: string, ...values: string[]): Promise<Row | null> => db.prepare(`${RECORD} WHERE i.account_id = ? AND i.mode = ? AND ${where} LIMIT 1`).bind(account, mode, ...values).first<Row>();
  const kept = await own('i.id = ?', id);
  if (kept) return { row: kept, isKept: true };
  const told = await db.prepare("SELECT id, symbol, created_at AS at, substr(dedupe_key, length(account_id) + 2) AS key FROM notifications WHERE account_id = ? AND id = ? AND kind = 'safety'").bind(account, id).first<{ id: string; symbol: string | null; at: string; key: string }>();
  if (!told) return null;
  const during = "julianday(i.seen_at) <= julianday(?) AND (e.over_at IS NULL OR julianday(e.over_at) >= julianday(?)) AND i.kind = 'stopped' ORDER BY i.seen_at DESC";
  const [word, second = ''] = told.key.split(':');
  const its = word === 'switch' ? await own(during, told.at, told.at) : word === 'loss-day' ? await own("i.kind = 'loss_day' AND i.about = (SELECT id FROM loss_days WHERE account_id = i.account_id AND london_date = ?)", second)
    : word === 'no-stop' ? await own("i.kind = 'no_stop' AND i.about = ? AND julianday(i.seen_at) <= julianday(?) ORDER BY i.seen_at DESC", second, told.at) : await own('i.about = ?', told.id);
  if (its) return { row: its, isKept: true };
  const kind = ({ switch: 'stopped', 'loss-day': 'loss_day', 'no-stop': 'no_stop', 'stops-unread': 'stops_unread', 'round-late': 'unwatched' } as Record<string, IncidentKind>)[word!] ?? 'other';
  return { row: { id: told.id, kind, symbol: told.symbol, about: kind === 'no_stop' ? second : told.id, seen_at: told.at, over_at: null }, isKept: false };
}

interface Step { at: string; what: string; symbol: string | null; order_id: string | null }
/** From when it was seen to its end. Of a holding without a stop-loss also its new ones; of a stop also the orders and proposals that ended. */
async function stepsOf(db: D1Database, account: string, mode: Mode, { kind, about, seen_at: from, over_at: to }: Row): Promise<Step[]> {
  const during = (at: string): string => `julianday(${at}) >= julianday(?2) AND julianday(${at}) <= julianday(COALESCE(?3, '9999-12-31'))`;
  const ask = async (sql: string, ...more: string[]): Promise<Step[]> => (await db.prepare(`${sql} ORDER BY at LIMIT ${MOST + 1}`).bind(account, from, to, ...more).all<Step>()).results;
  const all = [
    ask(`SELECT created_at AS at, 'told' AS what, symbol, NULL AS order_id FROM notifications WHERE account_id = ?1 AND kind = 'safety' AND ${during('created_at')} AND substr(dedupe_key, length(?1) + 2) GLOB ?4`,
      ({ stopped: 'switch:*', loss_day: 'loss-day:*', no_stop: `no-stop:${about}:*`, stops_unread: 'stops-unread:*', unwatched: 'round-late:*' } as Record<string, string>)[kind] ?? ''),
    ask(`SELECT created_at AS at, CASE state WHEN 'on' THEN 'trading_stopped' ELSE 'trading_resumed' END AS what, NULL AS symbol, NULL AS order_id FROM switch_events s WHERE account_id = ?1 AND ${during('created_at')}
      AND state <> COALESCE((SELECT b.state FROM switch_events b WHERE b.account_id = ?1 AND b.rowid < s.rowid ORDER BY b.rowid DESC LIMIT 1), 'off')`),
    ...(kind === 'stopped' || kind === 'loss_day' ? [
      ask(`SELECT MIN(e.created_at) AS at, 'proposals_ended' AS what, NULL AS symbol, NULL AS order_id FROM proposal_events e JOIN proposals p ON p.id = e.proposal_id WHERE p.account_id = ?1 AND p.mode = ?4 AND ${during('e.created_at')} AND e.status = 'expired' AND e.note = ?5 HAVING COUNT(*) > 0`,
        mode, kind === 'stopped' ? EXPIRED.stopped : EXPIRED.daily_loss),
      ask(`SELECT MIN(e.created_at) AS at, 'order_cancelled' AS what, o.symbol, o.id AS order_id FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ?1 AND o.mode = ?4 AND o.purpose IN ('entry', 'exit') AND e.status = 'cancelled' AND substr(e.note, 1, length(?5)) = ?5 AND ${during('e.created_at')} GROUP BY o.id`,
        mode, kind === 'stopped' ? EXPIRED.stopped : EXPIRED.daily_loss), // for this reason: one that the Owner cancelled, or Alpaca, is not Pentad's doing
    ] : []),
    ...(kind === 'no_stop' ? [
      // Not when it was written down: one that Alpaca turned down is sent again as the same order.
      ask(`SELECT MIN(e.created_at) AS at, 'stop_taken' AS what, o.symbol, o.id AS order_id FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ?1 AND o.parent_order_id = ?4 AND o.purpose = 'stop' AND e.status = 'accepted' AND COALESCE(e.note, '') <> ?5 AND ${during('e.created_at')} GROUP BY o.id`, about, SEEN),
      ask(`SELECT MIN(e.created_at) AS at, 'stop_confirmed' AS what, o.symbol, o.id AS order_id FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ?1 AND o.parent_order_id = ?4 AND e.note = ?5 AND ${during('e.created_at')} GROUP BY o.id`, about, SEEN),
    ] : []),
  ];
  return (await Promise.all(all)).flat().sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export const incident = async (c: Context<App, '/api/incidents/:id'>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, id = c.req.param('id'), none = (): Response => fail(c, 404, 'not_found', 'There is no such incident.');
  if (DATA_SOURCE === 'demo') return id === 'demo' ? c.json(demoIncident(mode)) : none();
  const account = await accountOf(db), found = account === null ? null : await find(db, account, mode, id);
  if (account === null || !found) return none();
  const { row, isKept } = found, kind = kindOf(row.kind);
  const [names, all, cause] = await Promise.all([shownNames(db), isKept ? stepsOf(db, account, mode, row) : [], kind === 'stopped' && isKept ? db.prepare('SELECT cause FROM switch_events WHERE id = ?').bind(row.about).first<string>('cause') : null]);
  const nameOf = (symbol: string | null): Incident['name'] => symbol === null ? null : named(names, symbol);
  return c.json({
    as_of: new Date().toISOString(), mode, sample: false, id: row.id, kind, cause: Incident.shape.cause.safeParse(cause).data ?? null, name: nameOf(row.symbol), seen_at: row.seen_at,
    state: !isKept ? 'unknown' : row.over_at === null ? 'open' : 'over', over_at: row.over_at,
    steps: all.slice(0, MOST).map(({ at, what, symbol, order_id: order }) => ({ at, what: what as Incident['steps'][number]['what'], name: nameOf(symbol), order })), more: all.length > MOST,
  } satisfies Incident);
};
