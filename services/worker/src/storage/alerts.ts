// Price alerts (APP-112): what is asked to be told, and whether the price has crossed it since the last look (ALR-005, ALR-006).
import { ONE, formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { price as shown } from '@pentad/core/format';
import type { Alert, Alerts } from '@pentad/shared/schemas';
import type { LatestPrice } from '../providers/latest.ts';
import { barsAsOf, finalAt } from './bars.ts';
import { named, shownNames } from './names.ts';
import { notice } from './notify.ts';
import { ownerDidIfChanged } from './owner.ts';

const POINTS = 60, MOST = 50;
const COLUMNS = 'id, symbol, direction, target, frequency, push';
interface Row { id: string; symbol: string; direction: 'above' | 'below'; target: string; frequency: 'once' | 'daily' | 'always'; push: number }
const alertOf = (r: Row): Alert => ({ ...r, push: r.push === 1 });

/** One press of plus or minus: about a thousandth of the price, and never finer than the name trades in. $412 moves by 10 cents. */
export function pressOf(price: bigint, finest: bigint): bigint {
  let step = 1n;
  while (step * 10_000n <= price) step *= 10n;
  return step > finest ? step : finest;
}

export type Latest = (symbol: string) => Promise<LatestPrice | null>;
interface Known { name: string; sub: string; price: bigint; finest: bigint; series: string[] }

/** Null for a name that is not covered today, or that has no price at all. The last close stands in when no newer price can be had. */
async function known(db: D1Database, symbol: string, latest: Latest, now: string): Promise<Known | null> {
  const n = (await shownNames(db)).get(symbol);
  if (!n?.current) return null;
  const from = new Date(Date.parse(now) - POINTS * 2 * 86_400_000).toISOString().slice(0, 10);
  const closes = (await barsAsOf(db, [symbol], from, now.slice(0, 10), now)).filter(b => b.fetchedAt >= finalAt(b)).slice(-POINTS).map(b => b.close);
  const price = (await latest(symbol))?.price ?? (closes.length ? parseDecimal(closes.at(-1)!) : null);
  if (price === null) return null;
  // A share trades in cents, and in hundredths of a cent below a dollar.
  return { name: n.name, sub: n.sub, price, finest: n.crypto ? parseDecimal(n.priceStep ?? '0.01') : price >= ONE ? ONE / 100n : ONE / 10_000n, series: closes };
}

export async function readAlerts(db: D1Database, accountId: string, symbol: string, latest: Latest, now: string): Promise<Omit<Alerts, 'as_of' | 'mode' | 'sample'> | null> {
  const k = await known(db, symbol, latest, now);
  if (!k) return null;
  const step = pressOf(k.price, k.finest), up = (k.price * 102n) / 100n;
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM price_alerts WHERE account_id = ? AND symbol = ? AND status = 'active' ORDER BY created_at, id`).bind(accountId, symbol).all<Row>();
  return {
    ...named(new Map(), symbol), sub: k.sub, name: k.name, price: formatDecimal(k.price), price_step: formatDecimal(step), series: k.series,
    suggested: { direction: 'above', target: formatDecimal((up / step + 1n) * step), frequency: 'once', push: true }, alerts: results.map(alertOf),
  };
}

export type Added = { alert: Alert } | { refused: 'unknown' | 'full' } | { refused: 'passed'; direction: 'above' | 'below' };
/** An alert whose price has passed the target already is refused: it would wait for a crossing that is behind it. */
export async function addAlert(db: D1Database, accountId: string, a: Omit<Alert, 'id'>, id: string, latest: Latest, now: string): Promise<Added> {
  const k = await known(db, a.symbol, latest, now), target = parseDecimal(a.target);
  if (!k) return { refused: 'unknown' };
  if (target <= 0n || (a.direction === 'above' ? k.price >= target : k.price <= target)) return { refused: 'passed', direction: a.direction };
  const [made] = await db.batch([db.prepare(`INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at, last_price, last_price_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?8 WHERE (SELECT COUNT(*) FROM price_alerts WHERE account_id = ?2 AND status = 'active') < ${MOST}`)
    .bind(id, accountId, a.symbol, a.direction, formatDecimal(target), a.frequency, a.push ? 1 : 0, now, formatDecimal(k.price)), ownerDidIfChanged(db, accountId, 'alert_added', { kind: 'alert', id }, a, now)]);
  return made!.meta.changes ? { alert: { ...a, id, target: formatDecimal(target) } } : { refused: 'full' };
}

/** The alert it was, or null when there is none. */
export async function removeAlert(db: D1Database, accountId: string, id: string, now: string): Promise<Alert | null> {
  const [removed] = await db.batch<Row>([db.prepare(`UPDATE price_alerts SET status = 'removed' WHERE id = ? AND account_id = ? AND status = 'active' RETURNING ${COLUMNS}`).bind(id, accountId), ownerDidIfChanged(db, accountId, 'alert_removed', { kind: 'alert', id }, {}, now)]);
  const row = removed?.results[0];
  return row ? alertOf(row) : null;
}

interface Waiting { id: string; accountId: string; symbol: string; direction: 'above' | 'below'; target: string; frequency: 'once' | 'daily' | 'always'; push: number; lastPrice: string | null; lastPriceAt: string | null; lastFiredAt: string | null }
const HOUR = 3_600_000;

/** The names with an alert to look at now: coins always, shares only while the US market is open. */
export const waiting = async (db: D1Database, open: boolean): Promise<Waiting[]> =>
  (await db.prepare(`SELECT id, account_id AS accountId, symbol, direction, target, frequency, push, last_price AS lastPrice, last_price_at AS lastPriceAt, last_fired_at AS lastFiredAt
    FROM price_alerts WHERE status = 'active' AND (?1 OR instr(symbol, '/') > 0) ORDER BY created_at, id`).bind(open ? 1 : 0).all<Waiting>()).results;

/**
 * Compares each alert with the newest price. It fires when the price went over its target since the last look. `dayOf`
 * is the London day of a moment. Gives how many fired.
 */
export async function checkAlerts(db: D1Database, all: readonly Waiting[], prices: ReadonlyMap<string, LatestPrice>, dayOf: (at: string) => string, now: string): Promise<number> {
  let fired = 0;
  for (const a of all) {
    const newest = prices.get(a.symbol);
    if (!newest || (a.lastPriceAt !== null && newest.at <= a.lastPriceAt)) continue; // no price since the last look
    const target = parseDecimal(a.target), last = a.lastPrice === null ? null : parseDecimal(a.lastPrice);
    const crossed = last !== null && (a.direction === 'above' ? last < target && newest.price >= target : last > target && newest.price <= target);
    const rested = a.lastFiredAt === null || (a.frequency === 'daily' ? dayOf(a.lastFiredAt) !== dayOf(now) : Date.parse(now) - Date.parse(a.lastFiredAt) >= HOUR);
    const fire = crossed && rested;
    const look = db.prepare(`UPDATE price_alerts SET last_price = ?2, last_price_at = ?3, last_fired_at = CASE WHEN ?4 THEN ?5 ELSE last_fired_at END, status = CASE WHEN ?4 AND frequency = 'once' THEN 'fired' ELSE status END
      WHERE id = ?1 AND status = 'active' AND last_price_at IS ?6`).bind(a.id, formatDecimal(newest.price), newest.at, fire ? 1 : 0, now, a.lastPriceAt);
    if (!fire) { await look.run(); continue; }
    // Its key holds the look before, so two that look at once tell it once.
    const told = notice(db, { accountId: a.accountId, kind: 'price_alert', category: 'alerts', title: `${a.symbol} crossed ${shown(a.target)}`, body: 'Price alert triggered', link: `/asset/${encodeURIComponent(a.symbol)}`, dedupeKey: `alert:${a.id}:${a.lastPriceAt ?? ''}`, symbol: a.symbol, silent: a.push !== 1 }, now);
    await db.batch([told, look]);
    fired++;
  }
  return fired;
}
