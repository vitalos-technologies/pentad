// Price alerts (APP-112): what is asked to be told, and whether the price has crossed it since the last look (ALR-005, ALR-006).
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { price as shown } from '@pentad/core/format';
import type { Alert, AlertCentre, Alerts } from '@pentad/shared/schemas';
import type { LatestPrice } from '../providers/latest.ts';
import { newYorkClock } from '../providers/zones.ts';
import { barsAsOf, finalAt } from './bars.ts';
import { named, shownNames } from './names.ts';
import { notice } from './notify.ts';
import { ownerDidIfChanged } from './owner.ts';
import { splitsAsOf } from './splits.ts';

const POINTS = 60, MOST = 50;
const COLUMNS = 'id, symbol, direction, target, frequency, push';
interface Row { id: string; symbol: string; direction: 'above' | 'below'; target: string; frequency: 'once' | 'daily' | 'always'; push: number }
const alertOf = ({ id, symbol, direction, target, frequency, push }: Row): Alert => ({ id, symbol, direction, target, frequency, push: push === 1 });

/** One press of plus or minus: about a thousandth of the price, and never finer than the name trades in. $412 moves by 10 cents. */
export function pressOf(price: bigint, finest: bigint): bigint {
  let step = 1n;
  while (step * 10_000n <= price) step *= 10n;
  return step > finest ? step : finest;
}

export type Latest = (symbol: string) => Promise<LatestPrice | null>;
interface Known { price: bigint; /** When that price was made. */ at: string; /** Its day, when it is a close. */ closeOf: string | null; finest: bigint; series: string[] }

/** Null for a name that is not covered today, or that has no price at all. The last close stands in when no newer price can be had. */
async function known(db: D1Database, symbol: string, latest: Latest, now: string): Promise<Known | null> {
  const n = (await shownNames(db)).get(symbol);
  if (!n?.current) return null;
  const from = new Date(Date.parse(now) - POINTS * 2 * 86_400_000).toISOString().slice(0, 10);
  const closes = (await barsAsOf(db, [symbol], from, now.slice(0, 10), now)).filter(b => b.fetchedAt >= finalAt(b)).slice(-POINTS), last = closes.at(-1);
  const newest = await latest(symbol);
  const { price, at } = newest ?? (last ? { price: parseDecimal(last.close), at: finalAt(last) } : { price: null, at: '' });
  if (price === null) return null;
  // A share trades in cents, and in hundredths of a cent below a dollar.
  return { price, at, closeOf: newest ? null : last!.sessionDate, finest: n.crypto ? parseDecimal(n.priceStep ?? '0.01') : price >= ONE ? ONE / 100n : ONE / 10_000n, series: closes.map(b => b.close) };
}

/** What was set can always be seen and removed, also when the name has left the list or has no price: it still tells. */
export async function readAlerts(db: D1Database, accountId: string, symbol: string, latest: Latest, now: string): Promise<Omit<Alerts, 'as_of' | 'mode' | 'sample'> | null> {
  const n = (await shownNames(db)).get(symbol), k = n?.current ? await known(db, symbol, latest, now) : null;
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM price_alerts WHERE account_id = ? AND symbol = ? AND status = 'active' ORDER BY created_at, id`).bind(accountId, symbol).all<Row>();
  if (!n || (!n.current && !results.length)) return null;
  const step = k && pressOf(k.price, k.finest), up = k && (k.price * 102n) / 100n;
  return {
    ...named(new Map(), symbol), sub: n.sub, name: n.name, covered: n.current, alerts: results.map(alertOf),
    form: k && step && up ? { price: formatDecimal(k.price), priced_on: k.closeOf ?? (symbol.includes('/') ? k.at.slice(0, 10) : newYorkClock(Date.parse(k.at)).slice(0, 10)), priced_at: k.closeOf === null ? k.at : null, price_step: formatDecimal(step), series: k.series, suggested: { direction: 'above', target: formatDecimal((up / step + 1n) * step), frequency: 'once', push: true } } : null,
  };
}

const OVER_SHOWN = 50;
/** Screen 41 (APP-241): every alert that is set, by name, then the newest of those that are over. */
export async function allAlerts(db: D1Database, accountId: string): Promise<Pick<AlertCentre, 'alerts' | 'most'>> {
  const rows = (status: string, order: string): D1PreparedStatement => db.prepare(`SELECT ${COLUMNS}, status, created_at, last_fired_at, last_price, last_price_at FROM price_alerts WHERE account_id = ? AND ${status} ORDER BY ${order}`).bind(accountId);
  type Full = Row & Pick<AlertCentre['alerts'][number], 'created_at' | 'last_fired_at' | 'last_price' | 'last_price_at'> & { status: string };
  const [set, over] = await db.batch<Full>([rows("status = 'active'", 'symbol, created_at, id'), rows("status IN ('fired', 'split')", `COALESCE(last_price_at, created_at) DESC, id DESC LIMIT ${OVER_SHOWN}`)]), names = await shownNames(db);
  const stateOf = (r: Full): AlertCentre['alerts'][number]['state'] => {
    if (r.status !== 'active') return r.status === 'split' ? 'split' : 'went_off';
    if (r.last_price === null) return 'not_seen';
    const price = parseDecimal(r.last_price), target = parseDecimal(r.target);
    return (r.direction === 'above' ? price >= target : price <= target) ? 'past' : 'waiting';
  };
  return { most: MOST, alerts: [...set!.results, ...over!.results].map(r => { const n = names.get(r.symbol); return { ...alertOf(r), created_at: r.created_at, last_fired_at: r.last_fired_at, last_price: r.last_price, last_price_at: r.last_price_at, logo: null, name: n?.name ?? null, covered: n?.current ?? false, state: stateOf(r) }; }) };
}

export type Added = { alert: Alert } | { refused: 'unknown' | 'full' } | { refused: 'passed'; direction: 'above' | 'below' };
/** An alert whose price has passed the target already is refused: it would wait for a crossing that is behind it. */
export async function addAlert(db: D1Database, accountId: string, a: Omit<Alert, 'id'>, id: string, latest: Latest, now: string): Promise<Added> {
  const k = await known(db, a.symbol, latest, now), target = parseDecimal(a.target);
  if (!k) return { refused: 'unknown' };
  if (target <= 0n || (a.direction === 'above' ? k.price >= target : k.price <= target)) return { refused: 'passed', direction: a.direction };
  const [made] = await db.batch([db.prepare(`INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at, last_price, last_price_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10 WHERE (SELECT COUNT(*) FROM price_alerts WHERE account_id = ?2 AND status = 'active') < ${MOST}`)
    .bind(id, accountId, a.symbol, a.direction, formatDecimal(target), a.frequency, a.push ? 1 : 0, now, formatDecimal(k.price), k.at), ownerDidIfChanged(db, accountId, 'alert_added', { kind: 'alert', id }, a, now)]);
  return made!.meta.changes ? { alert: { ...a, id, target: formatDecimal(target) } } : { refused: 'full' };
}

/** The alert it was, or null when there is none. */
export async function removeAlert(db: D1Database, accountId: string, id: string, now: string): Promise<Alert | null> {
  const [removed] = await db.batch<Row>([db.prepare(`UPDATE price_alerts SET status = 'removed' WHERE id = ? AND account_id = ? AND status = 'active' RETURNING ${COLUMNS}`).bind(id, accountId), ownerDidIfChanged(db, accountId, 'alert_removed', { kind: 'alert', id }, {}, now)]);
  const row = removed?.results[0];
  return row ? alertOf(row) : null;
}

interface Waiting { id: string; accountId: string; symbol: string; direction: 'above' | 'below'; target: string; frequency: 'once' | 'daily' | 'always'; push: number; lastPrice: string | null; lastPriceAt: string | null; lastFiredAt: string | null; createdAt: string }
const HOUR = 3_600_000;

/** The names with an alert to look at now: coins always, shares only while the US market is open. */
export const waiting = async (db: D1Database, open: boolean): Promise<Waiting[]> =>
  (await db.prepare(`SELECT id, account_id AS accountId, symbol, direction, target, frequency, push, last_price AS lastPrice, last_price_at AS lastPriceAt, last_fired_at AS lastFiredAt, created_at AS createdAt
    FROM price_alerts WHERE status = 'active' AND (?1 OR instr(symbol, '/') > 0) ORDER BY created_at, id`).bind(open ? 1 : 0).all<Waiting>()).results;

/** Every share with an alert that waits, one that has left the list too: a split ends the alert, so its splits have to be known. */
export const sharesWithAlerts = async (db: D1Database): Promise<string[]> =>
  (await db.prepare("SELECT DISTINCT symbol FROM price_alerts WHERE status = 'active' AND instr(symbol, '/') = 0 ORDER BY symbol").all<{ symbol: string }>()).results.map(r => r.symbol);

/** The day a price is of: New York's for a share, UTC's for a coin. */
const sessionOf = (symbol: string, at: string): string => (symbol.includes('/') ? at : newYorkClock(Date.parse(at))).slice(0, 10);

/**
 * Compares each alert with the newest price. It fires when the price went over its target since the last look. `dayOf`
 * is the London day of a moment. Gives how many fired. A share that split since the last look has another price for each share, so
 * its target means nothing any more: the alert ends and says so. The change comes first and the word after it, only when there was one:
 * an alert that was removed meanwhile, or that another look has dealt with, tells nothing.
 */
export async function checkAlerts(db: D1Database, all: readonly Waiting[], prices: ReadonlyMap<string, LatestPrice>, dayOf: (at: string) => string, now: string): Promise<number> {
  const splits = await splitsAsOf(db, [...new Set(all.map(a => a.symbol))].filter(s => prices.has(s) && !s.includes('/')), now);
  let fired = 0;
  for (const a of all) {
    const newest = prices.get(a.symbol);
    if (!newest || (a.lastPriceAt !== null && newest.at <= a.lastPriceAt)) continue; // no price since the last look
    const seen = sessionOf(a.symbol, a.lastPriceAt ?? a.createdAt), today = sessionOf(a.symbol, newest.at);
    const about = { accountId: a.accountId, kind: 'price_alert', category: 'alerts', symbol: a.symbol, silent: a.push === 0 } as const;
    const split = splits.find(x => x.symbol === a.symbol && x.exDate > seen && x.exDate <= today);
    if (split) {
      await db.batch([
        db.prepare("UPDATE price_alerts SET status = 'split' WHERE id = ?1 AND status = 'active' AND last_price_at IS ?2").bind(a.id, a.lastPriceAt),
        notice(db, { ...about, title: `${a.symbol} split ${split.newRate} for ${split.oldRate}`, body: `Your alert at ${shown(a.target)} has ended. Set a new one.`, link: `/asset/${encodeURIComponent(a.symbol)}/alert`, dedupeKey: `alert:${a.id}:split` }, now, 'changes() > 0'),
      ]);
      continue;
    }
    const target = parseDecimal(a.target), last = a.lastPrice === null ? null : parseDecimal(a.lastPrice);
    const crossed = last !== null && (a.direction === 'above' ? last < target && newest.price >= target : last > target && newest.price <= target);
    const rested = a.lastFiredAt === null || (a.frequency === 'daily' ? dayOf(a.lastFiredAt) !== dayOf(now) : Date.parse(now) - Date.parse(a.lastFiredAt) >= HOUR);
    const fire = crossed && rested;
    const look = db.prepare(`UPDATE price_alerts SET last_price = ?2, last_price_at = ?3, last_fired_at = CASE WHEN ?4 THEN ?5 ELSE last_fired_at END, status = CASE WHEN ?4 AND frequency = 'once' THEN 'fired' ELSE status END
      WHERE id = ?1 AND status = 'active' AND last_price_at IS ?6`).bind(a.id, formatDecimal(newest.price), newest.at, fire ? 1 : 0, now, a.lastPriceAt);
    if (!fire) { await look.run(); continue; }
    // Its key holds the look before, so two that look at once tell it once.
    const [looked] = await db.batch([look, notice(db, { ...about, title: `${a.symbol} crossed ${shown(a.target)}`, body: 'Price alert triggered', link: `/asset/${encodeURIComponent(a.symbol)}`, dedupeKey: `alert:${a.id}:${a.lastPriceAt ?? ''}` }, now, 'changes() > 0')]);
    fired += looked!.meta.changes;
  }
  return fired;
}
