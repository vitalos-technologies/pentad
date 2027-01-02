// The record of safety incidents (APP-240): when each was seen and when it was over. It looks at what the journal and the notices already
// say and writes down what is missing, so nothing that keeps the account safe waits for it, and one that could not be written is written by
// the next look. Nothing here is ever asked by the switch or the risk gate.
import { utcMillis } from '@pentad/core/indicators';
import type { Env } from '../env.ts';
import { logError } from '../log.ts';
import { insertIf, loadOrders } from './ledger.ts';
import { NOTHING_HELD, NO_STOP_MS, workingTimes, type StopEvent } from './stops.ts';

/** `stopped`: all trading. `stops_unread`: Alpaca's list of orders could not be read. `unwatched`: no good round for ten minutes. */
export type IncidentKind = 'stopped' | 'loss_day' | 'no_stop' | 'stops_unread' | 'unwatched';
interface Incident { id: string; kind: IncidentKind; symbol: string | null; /** What set it off, by its id. */ about: string; seenAt: string; overAt: string | null }
/** One that has been over for longer and has no record keeps none: it is from before there was one, and its end would be a guess. */
const KEPT_MS = 86_400_000;

/** What has its end already is not looked at again. */
const notEnded = (kind: IncidentKind, id: string): string => `NOT EXISTS (SELECT 1 FROM incident_ends x WHERE x.incident_id = '${kind}-' || ${id})`;

/** Trading stopped: from the first Stop to the Resume, however many stops came between. */
async function stopped(db: D1Database, account: string): Promise<Incident[]> {
  const { results } = await db.prepare(`SELECT s.id, s.created_at AS at, (SELECT o.created_at FROM switch_events o WHERE o.account_id = ?1 AND o.state = 'off' AND o.rowid > s.rowid ORDER BY o.rowid LIMIT 1) AS over
    FROM switch_events s WHERE s.account_id = ?1 AND s.state = 'on' AND COALESCE((SELECT b.state FROM switch_events b WHERE b.account_id = ?1 AND b.rowid < s.rowid ORDER BY b.rowid DESC LIMIT 1), 'off') = 'off' AND ${notEnded('stopped', 's.id')}`)
    .bind(account).all<{ id: string; at: string; over: string | null }>();
  return results.map(r => ({ id: `stopped-${r.id}`, kind: 'stopped', symbol: null, about: r.id, seenAt: r.at, overAt: r.over }));
}

/** The daily loss limit: until an evening's run of a later day has looked at the loss again, as for the buys themselves (RSK-025). */
async function lossDays(db: D1Database, account: string): Promise<Incident[]> {
  const { results } = await db.prepare(`SELECT l.id, l.breached_at AS at, (SELECT MIN(j.created_at) FROM runs r JOIN job_runs j ON j.run_id = r.id AND j.step = 'loss_check' AND j.ok = 1 JOIN v_run_status s ON s.run_id = r.id
      WHERE r.account_id = l.account_id AND r.kind = 'daily' AND r.london_date > l.london_date AND s.status IN ('complete', 'degraded')) AS over FROM loss_days l WHERE l.account_id = ? AND ${notEnded('loss_day', 'l.id')}`).bind(account).all<{ id: string; at: string; over: string | null }>();
  return results.map(r => ({ id: `loss_day-${r.id}`, kind: 'loss_day', symbol: null, about: r.id, seenAt: r.at, overAt: r.over }));
}

/** Seen when it was told. Between two of them on one holding a stop-loss has worked for ten minutes, so a new one has a new key. */
async function noStops(db: D1Database, account: string, now: string, isEnded: (id: string) => boolean): Promise<Incident[]> {
  const first = new Map<string, Told>();
  for (const t of await told(db, account, 'no-stop')) { const key = t.key.replace(/:(split|changed)$/, ''); if (!first.has(key)) first.set(key, t); }
  return Promise.all([...first.values()].filter(t => !isEnded(`no_stop-${t.id}`)).map(async t => {
    const entry = t.key.split(':')[0]!;
    return { id: `no_stop-${t.id}`, kind: 'no_stop' as const, symbol: t.symbol, about: entry, seenAt: t.at, overAt: await protectedAgain(db, account, entry, t, now) };
  }));
}

/** When the stop-loss came to rest that then worked for ten minutes, or when nothing was held any more. */
async function protectedAgain(db: D1Database, account: string, entry: string, { symbol, at: since }: Told, now: string): Promise<string | null> {
  const { results: events } = await db.prepare('SELECT o.id AS stop, e.status, e.note, e.created_at AS at FROM orders o CROSS JOIN order_events e ON e.order_id = o.id WHERE o.parent_order_id = ? ORDER BY e.rowid').bind(entry).all<StopEvent>();
  const works = workingTimes(events, utcMillis(now)).find(w => w.to - w.from >= NO_STOP_MS && w.to > utcMillis(since));
  const orders = await loadOrders(db, 'o.account_id = ? AND o.symbol = ?', account, symbol ?? ''), start = orders.findIndex(o => o.id === entry), bought = orders[start];
  // Only for a coin, of which a crumb may stay. How many shares were sold of how many says nothing once they have been split: there only what
  // the account was seen to hold counts, and it is written down after each fill.
  let left = bought?.filledQty ?? 0n, soldAt: string | null = null;
  for (const o of bought?.assetClass === 'crypto' ? orders.slice(start + 1) : []) {
    if (o.purpose === 'entry') break;
    left -= o.filledQty;
    // What is left of a coin below its step, and its fee, are in no order.
    if (o.filledQty > 0n && left * 100n <= bought!.filledQty) { soldAt = o.statusAt; break; }
  }
  // Nothing is held: the account was written down without the name. Once Pentad's own sale of all there was has filled, that is enough. Without one it is so
  // after a change of ticker as well, though the shares are still there under another name. Then it counts only when every name in it is one that was bought
  // here, and else the incident stays open. A stop that was cancelled because nothing was held, as after a sale in Alpaca's own app, then says since when.
  const sale = orders.slice(start + 1).find(o => (o.purpose === 'exit' || o.purpose === 'stop') && o.filledQty > 0n && o.filledQty === o.qty && utcMillis(o.statusAt) >= utcMillis(since));
  const without = await db.prepare(`SELECT taken_at AS at FROM equity_snapshots WHERE account_id = ?1 AND julianday(taken_at) > julianday(?2)
    AND NOT EXISTS (SELECT 1 FROM json_each(positions_json) p WHERE p.value ->> 'symbol' = ?3
      OR ((?4 IS NULL OR julianday(taken_at) < julianday(?4)) AND NOT EXISTS (SELECT 1 FROM orders o JOIN fills f ON f.order_id = o.id WHERE o.account_id = ?1 AND o.symbol = p.value ->> 'symbol' AND o.purpose = 'entry')))
    ORDER BY rowid LIMIT 1`).bind(account, since, symbol, sale?.statusAt ?? null).first<string>('at');
  const gone = without === null ? null : events.find(e => e.note === NOTHING_HELD && utcMillis(e.at) >= utcMillis(since))?.at ?? without;
  return [works ? new Date(works.from).toISOString() : null, soldAt, gone].filter(at => at !== null).sort((a, b) => utcMillis(a) - utcMillis(b))[0] ?? null;
}

/** Until a round went well again. Only its last good time is kept, so what is written here is the first one that a look saw. */
async function rounds(db: D1Database, account: string): Promise<Incident[]> {
  const goodAt = await db.prepare('SELECT good_at FROM broker_rounds WHERE account_id = ?').bind(account).first<string>('good_at');
  // A watch that is still late when New York closes is told once more, with `:ended` behind the key. It is the same stretch.
  const of = async (kind: IncidentKind, key: string): Promise<Incident[]> => (await told(db, account, key)).filter((t, i, all) => all.findIndex(x => x.key.replace(/:ended$/, '') === t.key.replace(/:ended$/, '')) === i).map(t => ({ id: `${kind}-${t.id}`, kind, symbol: null, about: t.id, seenAt: t.at, overAt: goodAt !== null && utcMillis(goodAt) > utcMillis(t.at) ? goodAt : null }));
  return [...await of('stops_unread', 'stops-unread'), ...await of('unwatched', 'round-late')];
}

/** By the key's index, so that a look reads these few rows and not every notice: `;` is the character after `:`. */
interface Told { id: string; symbol: string | null; at: string; key: string }
const told = async (db: D1Database, account: string, what: string): Promise<Told[]> => (await db.prepare(`SELECT id, symbol, created_at AS at, substr(dedupe_key, length(?1) + 1) AS key FROM notifications
  WHERE dedupe_key >= ?1 AND dedupe_key < ?2 ORDER BY created_at, rowid`).bind(`${account}:${what}:`, `${account}:${what};`).all<Told>()).results;

/** Writes what is missing: that it was seen, and that it is over. Each by itself, so one that is refused is in no other's way. */
export async function recordIncidents(db: D1Database, account: string, mode: Env['TRADING_MODE'], now: string): Promise<void> {
  const attempt = async <T>(work: () => Promise<T>): Promise<T | null> => { try { return await work(); } catch (error) { logError('incidents', error); return null; } };
  const done = await attempt(async () => new Map((await db.prepare('SELECT i.id, e.incident_id IS NOT NULL AS ended FROM incidents i LEFT JOIN incident_ends e ON e.incident_id = i.id WHERE i.account_id = ?').bind(account).all<{ id: string; ended: number }>()).results.map(r => [r.id, r.ended === 1])));
  if (!done) return;
  const found = (await Promise.all([stopped, lossDays, noStops, rounds].map(of => attempt(() => of(db, account, now, id => done.get(id) === true))))).flatMap(all => all ?? []);
  for (const i of found.sort((a, b) => utcMillis(a.seenAt) - utcMillis(b.seenAt))) {
    if (done.get(i.id) === true || (!done.has(i.id) && i.overAt !== null && utcMillis(now) - utcMillis(i.overAt) > KEPT_MS)) continue;
    const overAt = i.overAt !== null && utcMillis(i.overAt) < utcMillis(i.seenAt) ? i.seenAt : i.overAt;
    await attempt(() => db.batch([
      insertIf(db, 'incidents', { id: i.id, account_id: account, mode, kind: i.kind, symbol: i.symbol, about: i.about, seen_at: i.seenAt, created_at: now }, 'NOT EXISTS (SELECT 1 FROM incidents WHERE id = ?)', i.id),
      ...(overAt === null ? [] : [insertIf(db, 'incident_ends', { id: `end-${i.id}`, incident_id: i.id, over_at: overAt, created_at: now }, 'NOT EXISTS (SELECT 1 FROM incident_ends WHERE incident_id = ?)', i.id)]),
    ]));
  }
}
