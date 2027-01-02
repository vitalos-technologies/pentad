// Screen 24: the cash at the start and what changed it, from the same rows that reconciliation adds up (APP-224). It writes nothing.
import type { Context } from 'hono';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { demoCash } from '@pentad/shared/demo';
import { CashCursor, CashFilter, type Cash, type CashWhat } from '@pentad/shared/schemas';
import { readGateState, type Desk, type GateState } from '../broker/state.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { named, shownNames } from '../storage/names.ts';
import { accountOf } from './rows.ts';

const PAGE = 30, NAME = /^[A-Z0-9./-]{1,20}$/;
const OF: Record<Exclude<CashFilter, 'all'>, readonly CashWhat[]> = { trades: ['bought', 'sold', 'outside'], income: ['dividend', 'fee'], transfers: ['paid_in', 'paid_out'], other: ['accepted', 'other'] };
const same = (at: string): string => `strftime('%Y-%m-%dT%H:%M:%fZ', ${at})`; // to the millisecond, so that text sorts as time
/**
 * Every row that moved cash, with what there was after it. Something with a day and no time stands at that day's beginning, and never before
 * the start. A split or shares that moved change no cash and are no line. ?1 is the account.
 */
const LINES = `SELECT id, at, day_only, what, symbol, qty, change, amount, order_id, ?2 + SUM(amount) OVER (ORDER BY at, id ROWS UNBOUNDED PRECEDING) AS after FROM (
  SELECT 'fill:' || f.rowid AS id, MAX(${same('f.filled_at')}, ?3) AS at, 0 AS day_only, CASE o.side WHEN 'buy' THEN 'bought' ELSE 'sold' END AS what, o.symbol, f.qty, NULL AS change, CASE o.side WHEN 'buy' THEN -f.amount_cents ELSE f.amount_cents END AS amount, o.id AS order_id
    FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?1
  UNION ALL SELECT 'event:' || x.rowid, MAX(${same("COALESCE(x.broker_time, x.detail_json ->> 'day', x.created_at)")}, ?3), x.broker_time IS NULL AND x.detail_json ->> 'day' IS NOT NULL,
    CASE x.kind WHEN 'trade' THEN 'outside' WHEN 'dividend' THEN 'dividend' WHEN 'fee' THEN 'fee' WHEN 'transfer' THEN CASE WHEN x.amount_cents > 0 THEN 'paid_in' ELSE 'paid_out' END WHEN 'accepted' THEN 'accepted' ELSE 'other' END,
    x.symbol, NULL, CASE x.kind WHEN 'trade' THEN x.detail_json ->> 'change' END, x.amount_cents, NULL FROM external_events x WHERE x.account_id = ?1 AND x.kind <> 'order' AND COALESCE(x.amount_cents, 0) <> 0)`;
interface Row { id: string; at: string; day_only: number; what: CashWhat; symbol: string | null; qty: string | null; change: string | null; amount: number; order_id: string | null; after: number }

/** Without its sign: the amount says which way it went. */
const qtyOf = ({ qty, change }: Row): string | null => { if (qty !== null) return formatDecimal(parseDecimal(qty)); if (change === null) return null; const n = BigInt(change); return formatDecimal(n < 0n ? -n : n); };

/** What a buy may still use: the cash at Alpaca less what is held back. Null when either isn't known. */
export const buyingPower = (state: Pick<GateState, 'cashCents' | 'reservedCents'> | null): number | null => (state && state.cashCents !== null && state.reservedCents !== null ? Number(state.cashCents - state.reservedCents) : null);

export const cash = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, given = c.req.query('before'), name = c.req.query('name') ?? '';
  const filter = CashFilter.safeParse(c.req.query('filter') ?? 'all'), from = given === undefined ? null : CashCursor.safeParse(given);
  if (!filter.success || (name !== '' && !NAME.test(name))) return fail(c, 400, 'bad_filter', 'There is no such list.');
  if (from && !from.success) return fail(c, 400, 'bad_page', 'There is no such page.');
  if (DATA_SOURCE === 'demo') return c.json(demoCash(mode, filter.data, name));
  const desk = deskFor(c.env), account = await accountOf(db), start = account === null ? null : await db.prepare("SELECT taken_at AS at, cash_cents AS cents FROM equity_snapshots WHERE id = 'start-' || ?1 AND account_id = ?1").bind(account).first<{ at: string; cents: number }>();
  const begins = start && new Date(start.at).toISOString(), [at, id] = from ? from.data.split('~') as [string, string] : ['~', ''], only = filter.data === 'all' ? null : JSON.stringify(OF[filter.data]);
  const [state, names, rows, total] = await Promise.all([
    desk && account !== null ? readGateState(desk, account) : null, shownNames(db),
    start ? db.prepare(`SELECT * FROM (${LINES}) WHERE (at < ?4 OR (at = ?4 AND id < ?5)) AND (?6 IS NULL OR what IN (SELECT value FROM json_each(?6))) AND (?7 = '' OR symbol = ?7) ORDER BY at DESC, id DESC LIMIT ${PAGE + 1}`).bind(account, start.cents, begins, at, id, only, name).all<Row>() : null,
    start ? db.prepare(`SELECT ?2 + COALESCE(SUM(amount), 0) AS cents FROM (${LINES})`).bind(account, start.cents, begins).first<number>('cents') : null,
  ]);
  const all = rows?.results ?? [], shown = all.slice(0, PAGE), last = shown.at(-1), atAlpaca = state?.cashCents ?? null, reserved = state?.reservedCents ?? null;
  return c.json({
    as_of: desk?.now() ?? new Date().toISOString(), mode, sample: false, connected: desk !== null, at_alpaca_cents: atAlpaca === null ? null : Number(atAlpaca), by_records_cents: total,
    reserved_cents: reserved === null ? null : Number(reserved), buying_power_cents: buyingPower(state), start: start && { at: begins!, cents: start.cents },
    items: shown.map(r => ({ id: r.id, at: r.at, day_only: r.day_only === 1, what: r.what, name: r.symbol === null ? null : named(names, r.symbol), qty: qtyOf(r), amount_cents: r.amount, after_cents: r.after, order: r.order_id })),
    next: last && all.length > PAGE ? `${last.at}~${last.id}` : null,
  } satisfies Cash);
};
