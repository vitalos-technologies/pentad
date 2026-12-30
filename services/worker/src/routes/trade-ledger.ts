// Screen 30: every fill once, and the fees that the broker takes by the day, newest first, a page at a time (APP-230). It reads the journal
// and changes nothing.
import type { Context } from 'hono';
import { formatDecimal } from '@pentad/core/decimal';
import { demoTrades } from '@pentad/shared/demo';
import { TradeFilter, TradeName, type TradeRow, type Trades } from '@pentad/shared/schemas';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { nameOf } from '../storage/members.ts';
import { accountOf, named } from './rows.ts';

const PAGE = 40;
interface Row {
  id: string; at: string; dayOnly: number; kind: 'fill' | 'fee'; symbol: string | null; name: string | null; side: 'buy' | 'sell' | null; cents: number | null; orderId: string | null; part: number; parts: number;
  /** As the broker wrote them, for our own fills; in whole numbers of 1e-9, with a sign, for the rest. */ qty: string | null; price: string | null; change: string | null; paid: string | null;
}
/** Our own fills, then what `external_events` has beside them: trades made in the broker's own app, and fees. The rest there is no trade. */
const RECORDS = [
  `SELECT 'f:' || f.rowid AS id, f.filled_at AS at, 0 AS dayOnly, 'fill' AS kind, o.symbol, o.side, f.amount_cents AS cents, o.id AS orderId, f.qty, f.price, NULL AS change, NULL AS paid,
    (SELECT COUNT(*) FROM fills b WHERE b.order_id = f.order_id AND (b.filled_at, b.rowid) <= (f.filled_at, f.rowid)) AS part, (SELECT COUNT(*) FROM fills b WHERE b.order_id = f.order_id) AS parts
  FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?1 AND o.mode = ?2`,
  `SELECT 'x:' || x.rowid AS id, COALESCE(x.broker_time, x.detail_json ->> 'day' || 'T00:00:00.000Z', x.created_at) AS at, x.broker_time IS NULL AND x.detail_json ->> 'day' IS NOT NULL AS dayOnly, CASE x.kind WHEN 'fee' THEN 'fee' ELSE 'fill' END AS kind, x.symbol,
    CASE WHEN x.kind = 'trade' THEN x.detail_json ->> 'side' END AS side, x.amount_cents AS cents, NULL AS orderId, NULL AS qty, NULL AS price, x.detail_json ->> 'change' AS change, CASE WHEN x.kind = 'trade' THEN x.detail_json ->> 'price' END AS paid, 1 AS part, 1 AS parts
  FROM external_events x WHERE x.account_id = ?1 AND ?2 = ?2 AND (x.kind = 'fee' OR (x.kind = 'trade' AND x.symbol IS NOT NULL AND x.detail_json ->> 'side' IN ('buy', 'sell')))`,
];

const size = (n: string): string => formatDecimal(BigInt(n.replace('-', '')));
function rowOf(r: Row): TradeRow {
  const qty = r.qty ?? (r.change === null ? null : size(r.change));
  return {
    id: r.id, kind: r.kind, at: r.at, day_only: r.dayOnly === 1, name: r.symbol === null ? null : named(r.symbol, r.name), side: r.side, qty, unit: qty === null || r.symbol === null ? null : r.symbol.includes('/') ? 'units' : 'shares',
    price: r.price ?? (r.paid === null ? null : size(r.paid)), amount_cents: r.cents === null ? null : Math.abs(r.cents), returned: r.kind === 'fee' && (r.cents ?? 0) > 0, order_id: r.orderId, part: r.parts > 1 ? { n: r.part, of: r.parts } : null,
  };
}

interface Asked { filter: TradeFilter; name: string | null; at: string | null; id: string | null }
/** What the address asks for, or null when there is no such thing. */
function askedOf(c: Context<App>): Asked | null {
  const filter = TradeFilter.safeParse(c.req.query('filter') ?? 'all'), name = TradeName.nullable().safeParse(c.req.query('name') ?? null), before = c.req.query('before');
  const [, at = null, id = null] = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)~([fx]:\d+)$/.exec(before ?? '') ?? [];
  return !filter.success || !name.success || (before !== undefined && at === null) ? null : { filter: filter.data, name: name.data, at, id };
}
const bad = (c: Context<App>): Response => fail(c, 400, 'bad_request', 'There is no such list.');

/** By time and then by id, so that of two in the same moment neither is lost between two pages nor stands on both. */
async function read(db: D1Database, account: string, mode: string, { filter, name, at, id }: Asked, most: number | null): Promise<TradeRow[]> {
  const found = await db.batch<Row>(RECORDS.map(of => db.prepare(`SELECT r.*, ${nameOf('r.symbol')} AS name FROM (${of}) r
    WHERE (?3 = 'all' OR ?3 = CASE WHEN r.kind = 'fee' THEN 'fees' ELSE r.side || 's' END) AND (?4 IS NULL OR r.symbol = ?4) AND (?5 IS NULL OR r.at < ?5 OR (r.at = ?5 AND r.id < ?6))
    ORDER BY r.at DESC, r.id DESC LIMIT COALESCE(?7, -1)`).bind(account, mode, filter, name, at, id, most)));
  return found.flatMap(f => f.results).sort((x, y) => (x.at === y.at ? (x.id < y.id ? 1 : -1) : x.at < y.at ? 1 : -1)).slice(0, most ?? undefined).map(rowOf);
}

/** Every name of the list, so that the phone can search them all and nothing that is typed has to be sent. */
const namesOf = async (db: D1Database, account: string, mode: string): Promise<Trades['names']> => (await db.prepare(`SELECT s.symbol, ${nameOf('s.symbol')} AS name FROM (
    SELECT o.symbol FROM orders o WHERE o.account_id = ?1 AND o.mode = ?2 AND EXISTS (SELECT 1 FROM fills f WHERE f.order_id = o.id)
    UNION SELECT x.symbol FROM external_events x WHERE x.account_id = ?1 AND x.kind IN ('trade', 'fee') AND x.symbol IS NOT NULL) s ORDER BY s.symbol`).bind(account, mode).all<{ symbol: string; name: string | null }>()).results.map(n => named(n.symbol, n.name));

export async function trades(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, asked = askedOf(c);
  if (!asked) return bad(c);
  if (DATA_SOURCE === 'demo') return c.json(demoTrades(mode, asked.filter, asked.name));
  const now = new Date().toISOString(), account = await accountOf(db), [rows, names] = account === null ? [[], []] : await Promise.all([read(db, account, mode, asked, PAGE + 1), namesOf(db, account, mode)]);
  const items = rows.slice(0, PAGE), last = items.at(-1);
  return c.json({ as_of: now, mode, sample: false, items, next: rows.length > PAGE && last ? `${last.at}~${last.id}` : null, names } satisfies Trades);
}

const dollars = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));
/**
 * What the screen shows, all pages of it. As in the export of Order history no figure has a sign (`side` says in or out for a fee), and no value
 * can hold a comma, a quote or a formula: they are ids, tickers, numbers and fixed words.
 */
export async function exportTrades(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, sample = DATA_SOURCE === 'demo', asked = askedOf(c);
  if (!asked) return bad(c);
  const account = sample ? null : await accountOf(db);
  const rows = sample ? demoTrades(mode, asked.filter, asked.name).items : account === null ? [] : await read(db, account, mode, asked, null);
  const lines = rows.map(r => [
    r.day_only ? r.at.slice(0, 10) : r.at, r.kind === 'fee' ? 'fee' : r.order_id === null ? 'trade_outside' : 'fill', r.order_id ?? '', r.part ? `${r.part.n} of ${r.part.of}` : '', r.name?.symbol ?? '',
    r.side ?? (r.returned ? 'in' : 'out'), r.qty ?? '', r.unit ?? '', r.price ?? '', dollars(r.amount_cents),
  ].join(','));
  return c.body(['date_utc,kind,order_id,part,symbol,side,quantity,unit,price_usd,amount_usd', ...lines].join('\r\n') + '\r\n', 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="pentad-trades${sample ? '-sample' : ''}.csv"` });
}
