// Orders: screens 18 and 19, from the journal. Only Order status asks the broker, for the market's hours.
import type { Context } from 'hono';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { costCents } from '@pentad/core/sizing';
import { demoOrder, demoOrders } from '@pentad/shared/demo';
import type { Order, OrderStatus, Orders } from '@pentad/shared/schemas';
import { ENDED, LOST, RUN_BEGAN, loadOrders, type JournalOrder, type ProposalStatus } from '../broker/ledger.ts';
import { openQuestions } from '../broker/reconcile.ts';
import { isSwitchOn, orNull, type Desk } from '../broker/state.ts';
import { timeline } from '../broker/timeline.ts';
import type { App, Env } from '../env.ts';
import { fail } from '../respond.ts';
import { nameOf } from '../storage/members.ts';
import { canSendAgain } from './proposals.ts';
import { HELD, accountOf, named, statusNow } from './rows.ts';
import { averageOf, fillsOf, gainOf } from './trade-figures.ts';

type C = Context<App>;
type DeskFor = (env: Env) => Desk | null;

interface Fill { id: string; qty: string; cents: number }
interface About { symbol: string; name: string | null; held: number }
const isOver = (o: JournalOrder): boolean => ENDED.includes(o.status);

/** Cancelled by the Owner, asked again at every round until the broker says so. Until then it can still fill. */
export const CANCELS = "SELECT subject_id AS id FROM owner_actions WHERE account_id = ?1 AND action = 'cancel' AND subject_kind = 'order'";

export function status(o: JournalOrder, wanted: boolean): Order['status'] {
  if (wanted && !isOver(o)) return 'cancelling';
  switch (o.status) {
    case 'filled': case 'cancelled': case 'expired': case 'rejected': return o.status;
    case 'partially_filled': return 'partly_filled';
    case 'accepted': case 'waiting': case 'other': return 'queued';
    default: return 'checking'; // written down, and the broker has not been heard from, or has not got it
  }
}

/** What moved, once every fill is written down. With nothing filled, the most an open buy can still cost. */
function amount(o: JournalOrder, fills: readonly Fill[]): number | null {
  if (o.filledQty === 0n) return isOver(o) || o.maxCostCents === null ? null : Number(o.maxCostCents);
  const mine = fills.filter(f => f.id === o.id), qty = mine.reduce((sum, f) => sum + parseDecimal(f.qty), 0n);
  return qty === o.filledQty ? mine.reduce((sum, f) => sum + f.cents, 0) : null;
}

const shape = (o: JournalOrder, fills: readonly Fill[], about: readonly About[], cancels: readonly { id: string }[]): Order => {
  const its = about.find(a => a.symbol === o.symbol), isStop = o.type === 'stop' || o.type === 'stop_limit';
  return {
    id: o.id, ...named(o.symbol, its?.name ?? null), side: o.side, order_type: isStop ? 'stop' : o.type as 'limit' | 'market', unit: o.assetClass === 'crypto' ? 'units' : 'shares', qty: formatDecimal(o.qty), filled_qty: formatDecimal(o.filledQty),
    // A stop rests for weeks. Its day in the history is the day it sold.
    status: status(o, cancels.some(c => c.id === o.id)), amount_cents: amount(o, fills), created_at: isStop ? o.statusAt : o.createdAt, held: its?.held === 1, outside: o.purpose === 'external', origin: o.origin,
  };
};

/** Something done in the account outside Pentad, or that the broker did by itself: `external_events` (BRK-032, BRK-033). */
interface Outside { id: string; kind: string; symbol: string | null; cents: number | null; at: string; side: 'buy' | 'sell' | null; change: string | null; name: string | null; held: number | null }
const readOutside = (db: D1Database, account: string): D1PreparedStatement => db.prepare(`SELECT x.id, x.kind, x.symbol, x.amount_cents AS cents, COALESCE(x.broker_time, x.created_at) AS at, x.detail_json ->> 'side' AS side, COALESCE(x.detail_json ->> 'change', x.detail_json ->> 'qty') AS change,
  ${nameOf('x.symbol')} AS name, x.symbol IN ${HELD} AS held FROM external_events x WHERE x.account_id = ?1`).bind(account);
const size = (x: bigint): bigint => (x < 0n ? -x : x);
/** A trade stands among the orders, marked as made outside. The rest is in the activity file only. */
const asOrder = (x: Outside): Order[] => (x.kind !== 'trade' || x.symbol === null || x.side === null || x.change === null ? [] : [{
  id: x.id, ...named(x.symbol, x.name), side: x.side, order_type: null, unit: x.symbol.includes('/') ? 'units' : 'shares', qty: formatDecimal(size(BigInt(x.change))), filled_qty: formatDecimal(size(BigInt(x.change))),
  status: 'filled', amount_cents: x.cents === null ? null : Math.abs(x.cents), created_at: x.at, held: x.held === 1, outside: true, origin: null,
}]);

/** The account's orders in this mode, newest first. A stop is among them once it has sold something. */
export async function list(db: D1Database, account: string, mode: string): Promise<{ orders: Order[]; outside: Outside[] }> {
  const [all, [fills, about, cancels, events]] = await Promise.all([
    loadOrders(db, 'o.account_id = ? AND o.mode = ?', account, mode),
    db.batch([
      db.prepare('SELECT f.order_id AS id, f.qty, f.amount_cents AS cents FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?').bind(account),
      db.prepare(`SELECT o.symbol, ${nameOf('o.symbol')} AS name, o.symbol IN ${HELD} AS held FROM (SELECT DISTINCT symbol FROM orders WHERE account_id = ?1) o`).bind(account),
      db.prepare(CANCELS).bind(account), readOutside(db, account),
    ]),
  ]);
  const outside = events!.results as unknown as Outside[];
  const orders = all.filter(o => o.purpose !== 'stop' || o.filledQty > 0n).map(o => shape(o, fills!.results as unknown as Fill[], about!.results as unknown as About[], cancels!.results as unknown as { id: string }[]))
    .reverse().concat(outside.flatMap(asOrder)).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return { orders, outside };
}

/** Screen 19. Four trips to the database, none to the broker. */
export async function orders(c: C): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoOrders(mode));
  const account = await accountOf(db);
  const [stopped, all, questions] = account === null ? [false, [], []] : await Promise.all([isSwitchOn(db, account), list(db, account, mode).then(l => l.orders), openQuestions(db, account)]);
  return c.json({ as_of: new Date().toISOString(), mode, sample: false, switch_on: stopped, questions, orders: all } satisfies Orders);
}

/** Screen 18. */
export const order = (deskFor: DeskFor) => async (c: C): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, id = c.req.param('id')!;
  const missing = (): Response => fail(c, 404, 'not_found', 'There is no such order.');
  if (DATA_SOURCE === 'demo') { const found = demoOrder(mode, id); return found ? c.json(found) : missing(); }
  const desk = deskFor(c.env), now = desk?.now() ?? new Date().toISOString(), account = await accountOf(db);
  const [o] = account === null ? [] : await loadOrders(db, 'o.account_id = ? AND o.mode = ? AND o.id = ?', account, mode, id);
  if (!o) return missing();
  const over = isOver(o);
  const [clock, stops, [fills, about, made, cancels]] = await Promise.all([
    desk && !over && o.assetClass === 'us_equity' ? orNull(desk.broker.clock()) : null,
    o.purpose === 'entry' && o.filledQty > 0n ? loadOrders(db, "o.parent_order_id = ? AND o.purpose = 'stop'", id) : [],
    db.batch([
      db.prepare('SELECT order_id AS id, qty, amount_cents AS cents FROM fills WHERE order_id = ?').bind(id),
      db.prepare(`SELECT ?2 AS symbol, ${nameOf('?2')} AS name, ?2 IN ${HELD} AS held`).bind(account, o.symbol),
      db.prepare(`SELECT s.status, s.since, p.initial_status AS initial, p.created_at AS madeAt, p.origin, ${RUN_BEGAN} AS runBegan FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.id = ?`).bind(o.proposalId),
      db.prepare(`${CANCELS} AND subject_id = ?2`).bind(account, id),
    ]),
  ]);
  const p = made!.results[0] as { status: ProposalStatus; since: string; initial: ProposalStatus; madeAt: string; origin: 'owner' | null; runBegan: number } | undefined;
  const again = p !== undefined && await canSendAgain(db, o, p.status, statusNow({ ...p, status: 'awaiting_approval' }, now) === 'expired');
  const stop = stops.filter(s => (s.status === 'accepted' || s.status === 'partially_filled') && s.note !== LOST).at(-1);
  // Once part of a buy has filled, only the rest still holds cash.
  const reserved = over || o.side === 'sell' ? 0n : o.filledQty > 0n && o.limitPrice !== null ? costCents(o.qty - o.filledQty, o.limitPrice) : o.maxCostCents;
  const shown = shape(o, fills!.results as unknown as Fill[], about!.results as unknown as About[], cancels!.results as unknown as { id: string }[]);
  const moved = o.filledQty > 0n && shown.amount_cents !== null ? BigInt(shown.amount_cents) : null, average = moved === null ? null : averageOf(o.symbol, o.filledQty, moved);
  const all = moved === null || o.side === 'buy' ? [] : await fillsOf(db, account!, mode, o.symbol);
  const gain = all.length ? gainOf(o.symbol, all.slice(0, all.findIndex(f => f.order === id)), o.qty, o.filledQty, moved!) : { cents: null, bps: null };
  return c.json({
    as_of: now, mode, sample: false, order: shown, average_price: average === null ? null : formatDecimal(average), gain_cents: gain.cents, gain_bps: gain.bps,
    limit_price: o.limitPrice === null ? null : formatDecimal(o.limitPrice), stop_price: o.type === 'stop' || o.type === 'stop_limit' ? formatDecimal(o.stopPrice!) : null,
    cash_reserved_cents: reserved === null ? null : Number(reserved), stop_resting: stop ? formatDecimal(stop.stopPrice!) : null,
    can_cancel: !over && !cancels!.results.length && (o.purpose === 'entry' || o.purpose === 'exit'), unsent_proposal: again ? o.proposalId : null, reason: o.status === 'rejected' ? o.note : null,
    timeline: await timeline(db, id, clock),
  } satisfies OrderStatus);
};

const dollars = (cents: number | null): string => (cents === null ? '' : (cents / 100).toFixed(2));
/** The kinds of `external_events` that are no order, by their name in the file. */
const KINDS: Record<string, string> = { order: 'order_outside', transfer: 'transfer', other: 'other', dividend: 'dividend', fee: 'fee', split: 'split' };
/**
 * One line for each order, and for each dividend, fee, split, transfer and trade the account has beside them, newest first. An
 * amount is money that moved, so an order with nothing filled has none. No figure has a sign: `side` says whether it came in or went
 * out. No value here can hold a comma, a quote or a formula: they are ids, tickers, numbers and fixed words.
 */
const activityCsv = (orders: readonly Order[], outside: readonly Outside[] = []): string => {
  const lines = [
    ...orders.map(o => ({ at: o.created_at, cells: [o.id, o.outside ? 'trade_outside' : 'order', o.symbol, o.side, o.order_type ?? '', o.qty, o.filled_qty, o.unit, o.status, o.filled_qty === '0' ? '' : dollars(o.amount_cents)] })),
    ...outside.filter(x => asOrder(x).length === 0).map(x => {
      const change = x.change === null ? null : BigInt(x.change), out = x.cents !== null && x.cents !== 0 ? x.cents < 0 : change !== null && change < 0n;
      const qty = change === null ? '' : formatDecimal(size(change));
      return { at: x.at, cells: [x.id, KINDS[x.kind] ?? 'other', x.symbol ?? '', x.side ?? (x.cents === null && change === null ? '' : out ? 'out' : 'in'), '', qty, x.kind === 'order' ? '' : qty, x.symbol === null ? '' : x.symbol.includes('/') ? 'units' : 'shares', '', dollars(x.cents === null ? null : Math.abs(x.cents))] };
    }),
  ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return ['date_utc,id,kind,symbol,side,type,quantity,filled_quantity,unit,status,amount_usd', ...lines.map(l => [l.at, ...l.cells].join(','))].join('\r\n') + '\r\n';
};

/** Screen 19's "Export activity". */
export async function exportOrders(c: C): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, sample = DATA_SOURCE === 'demo';
  const account = sample ? null : await accountOf(db);
  const { orders, outside } = sample ? { orders: demoOrders(mode).orders, outside: [] } : account === null ? { orders: [], outside: [] } : await list(db, account, mode);
  return c.body(activityCsv(orders, outside), 200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="pentad-activity${sample ? '-sample' : ''}.csv"` });
}
