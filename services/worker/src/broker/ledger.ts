// Reading and writing the journal for proposals and orders. What state one is in comes from the views (DBS-005).
import { parseDecimal } from '@pentad/core/decimal';
import type { Side } from '@pentad/core/sizing';
import { londonDate } from '@pentad/core/days';
import { ukClock } from '@pentad/core/format';
import { utcMillis, type AssetClass } from '@pentad/core/indicators';
import { ulid } from '../storage/ids.ts';
import { membersOfVersion } from '../storage/members.ts';
import { versionOn } from '../storage/universe.ts';
import type { OrderStatus, OrderType } from './broker.ts';

/** Why a proposal expired, as the app is told it, and the note in the journal that says so. */
export const EXPIRED = { newer_run: 'a new run was published', stopped: 'trading was stopped', daily_loss: 'the daily loss limit was reached', too_old: 'not confirmed in time' } as const;
export type ExpiredBecause = keyof typeof EXPIRED;
export type ProposalStatus = 'awaiting_approval' | 'blocked' | 'approved' | 'skipped' | 'expired' | 'confirmed' | 'failed_recheck' | 'closed';
/** Still up to the Owner. A failed re-check may pass later: a price moves back, a broker answers again. */
export const WAITING: readonly ProposalStatus[] = ['awaiting_approval', 'approved', 'failed_recheck'];
/** How long an approval lasts. After it the proposal has to be reviewed again, and it holds no cash and no trade. */
export const APPROVAL_MS = 10 * 60_000;
export const isLive = (approvedAt: string, now: string): boolean => utcMillis(now) - utcMillis(approvedAt) <= APPROVAL_MS;

/** The evening whose run a time belongs to: from one evening run's due time to the next. */
function evening(utc: string, runTimeLondon: string): string {
  const date = londonDate(utc);
  return ukClock(utc) >= runTimeLondon ? date : new Date(Date.parse(date) - 86_400_000).toISOString().slice(0, 10);
}

/**
 * What the journal knows of an order. Beyond the broker's own states: `waiting` is a share sale held here until the US
 * market opens, `created` is written before anything is sent,
 * `unknown` means the broker did not answer, `not_sent` means it answered that it has no such order.
 */
export type JournalOrderStatus = 'waiting' | 'created' | 'unknown' | 'not_sent' | OrderStatus;
/** Notes on a stop's events: a later round found it open and right, or found it so no longer. They change nothing about the order. */
/** How an order ends that the broker says it does not have, by the Owner's word (accept.ts), and the one word more when it turns up there after all (returned.ts). */
export const TAKEN_OFF = 'Alpaca has no such order; taken off the records by the Owner', BACK = 'it is at Alpaca after all';
/** Alpaca has closed it: it can no longer fill, and what it had filled is in the journal. */
export const CLOSED_THERE = 'closed at Alpaca';
/** Of the orders that were taken off, those that may still fill: a share's until its day is surely over, a coin's until Alpaca has closed it. ?NOW is the time. */
export const MAY_FILL = `EXISTS (SELECT 1 FROM order_events t WHERE t.order_id = o.id AND t.note = '${TAKEN_OFF}') AND NOT EXISTS (SELECT 1 FROM order_events t WHERE t.order_id = o.id AND t.note = '${CLOSED_THERE}')
  AND (o.time_in_force = 'gtc' OR julianday(o.created_at) >= julianday(?NOW) - 7)`;
/** The end of the note of an order that could no longer be sent and never arrived. */
export const NEVER_CAME = 'it never reached the broker';
export const SEEN = 'seen open at the broker', LOST = 'no longer open at the broker as it was placed';
/** Written once when the broker says that an order has filled and lists no fill, or not all of them. */
export const UNLISTED = 'filled at the broker, which does not list the fills yet';
export const ENDED: readonly JournalOrderStatus[] = ['filled', 'cancelled', 'expired', 'rejected'];
/** Whether another evening run has been due since a proposal was made, finished or not. */
export const isOld = (madeAt: string, now: string, runTimeLondon: string): boolean => evening(madeAt, runTimeLondon) < evening(now, runTimeLondon);

export interface Proposal {
  id: string;
  accountId: string;
  symbol: string;
  side: Side;
  /** From the universe the name was last in. Null when it was never in one. */
  assetClass: AssetClass | null;
  inUniverseNow: boolean;
  /** The US session the proposing run worked from. */
  sessionDate: string | null;
  qty: bigint;
  limitPrice: bigint | null;
  stopPrice: bigint | null;
  maxCostCents: bigint | null;
  referencePrice: bigint;
  /** Null only for one from before migration 0007: it is never sent. */
  mode: 'paper' | 'live' | null;
  createdAt: string;
  /** An approval that has run out reads as `awaiting_approval`. */
  status: ProposalStatus;
  approvalLapsed: boolean;
  /** Another evening run has been due since it was made, whether or not that run finished. */
  old: boolean;
}

const units = (text: string | null): bigint | null => (text === null ? null : parseDecimal(text));

export async function loadProposal(db: D1Database, id: string, now: string, runTimeLondon: string): Promise<Proposal | null> {
  const row = await db.prepare(`
    SELECT p.id, p.account_id, p.symbol, p.side, p.qty, p.limit_price, p.stop_price, p.max_cost_cents, p.reference_price, p.initial_status, p.mode, p.created_at,
      s.status, s.since AS status_at,
      (SELECT us_session_date FROM runs r WHERE r.id = p.run_id) AS session_date
    FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.id = ?`).bind(id).first<{
    id: string; account_id: string; symbol: string; side: Side; qty: string; limit_price: string | null; stop_price: string | null; max_cost_cents: number | null;
    reference_price: string; initial_status: 'awaiting_approval' | 'blocked'; mode: 'paper' | 'live' | null; created_at: string; status: ProposalStatus; status_at: string; session_date: string | null;
  }>();
  if (!row) return null;
  // The pre-checks ask about today's universe (docs/33-risk-gate.md section 2), not the one of the run that proposed it. With
  // no universe in force nothing is known of the name, and that blocks.
  // Asked for by name as well, so a holding that has left the universe is still known for what it is.
  const version = await versionOn(db, londonDate(now));
  const [named, members] = version === null ? [[], []] : await Promise.all([membersOfVersion(db, version, [row.symbol]), membersOfVersion(db, version, [])]);
  const is = (m: { symbol: string }): boolean => m.symbol === row.symbol;
  // RSK-002: what was blocked when it was made stays blocked, whatever was written after it.
  const status = row.initial_status === 'blocked' ? 'blocked' : row.status;
  const approvalLapsed = status === 'approved' && !isLive(row.status_at, now);
  return {
    id: row.id, accountId: row.account_id, symbol: row.symbol, side: row.side, assetClass: named.find(is)?.assetClass ?? null, inUniverseNow: members.some(is), sessionDate: row.session_date,
    qty: parseDecimal(row.qty), limitPrice: units(row.limit_price), stopPrice: units(row.stop_price), maxCostCents: row.max_cost_cents === null ? null : BigInt(row.max_cost_cents),
    referencePrice: parseDecimal(row.reference_price), mode: row.mode, createdAt: row.created_at,
    status: approvalLapsed ? 'awaiting_approval' : status, approvalLapsed, old: isOld(row.created_at, now, runTimeLondon),
  };
}

export interface JournalOrder {
  id: string;
  accountId: string;
  clientOrderId: string;
  /** Null until the broker has named it. */
  brokerOrderId: string | null;
  proposalId: string | null;
  /** For a stop: the buy it protects. */
  parentOrderId: string | null;
  symbol: string;
  side: Side;
  type: OrderType;
  purpose: 'entry' | 'exit' | 'stop' | 'external';
  qty: bigint;
  limitPrice: bigint | null;
  stopPrice: bigint | null;
  maxCostCents: bigint | null;
  assetClass: AssetClass;
  status: JournalOrderStatus;
  statusAt: string;
  /** What its newest event says about it. */
  note: string | null;
  createdAt: string;
  filledQty: bigint;
  avgFillPrice: bigint | null;
  /** The newest event's rowid, for writing the next one only if nothing came between. */
  seen: number;
}

/** Orders with their newest event. `where` is written here in code, never taken from input. */
export async function loadOrders(db: D1Database, where: string, ...values: (string | number)[]): Promise<JournalOrder[]> {
  const { results } = await db.prepare(`
    SELECT o.id, o.account_id, o.created_at, o.client_order_id,
      (SELECT broker_order_id FROM order_events b WHERE b.order_id = o.id AND b.broker_order_id IS NOT NULL ORDER BY b.rowid DESC LIMIT 1) AS broker_order_id,
      o.proposal_id, o.symbol, o.side, o.purpose, o.parent_order_id, o.order_type, o.time_in_force, o.qty, o.limit_price, o.stop_price, o.max_cost_cents,
      e.status, e.since AS status_at, e.filled_qty, e.avg_fill_price, (SELECT MAX(rowid) FROM order_events x WHERE x.order_id = o.id) AS seen,
      (SELECT note FROM order_events x WHERE x.order_id = o.id ORDER BY rowid DESC LIMIT 1) AS note
    FROM orders o JOIN v_order_status e ON e.order_id = o.id WHERE ${where} ORDER BY o.rowid`).bind(...values).all<{
    id: string; account_id: string; created_at: string; client_order_id: string; broker_order_id: string | null; proposal_id: string | null; parent_order_id: string | null; order_type: OrderType; symbol: string; side: Side; purpose: JournalOrder['purpose']; time_in_force: string; qty: string;
    limit_price: string | null; stop_price: string | null; max_cost_cents: number | null; status: JournalOrderStatus; status_at: string; filled_qty: string | null; avg_fill_price: string | null; seen: number; note: string | null;
  }>();
  return results.map(r => ({
    id: r.id, accountId: r.account_id, createdAt: r.created_at, clientOrderId: r.client_order_id, brokerOrderId: r.broker_order_id, proposalId: r.proposal_id, parentOrderId: r.parent_order_id, type: r.order_type, symbol: r.symbol, side: r.side, purpose: r.purpose, qty: parseDecimal(r.qty),
    limitPrice: units(r.limit_price), stopPrice: units(r.stop_price), maxCostCents: r.max_cost_cents === null ? null : BigInt(r.max_cost_cents),
    assetClass: r.time_in_force === 'day' ? 'us_equity' : 'crypto', // docs/45-broker-spec.md section 2: Day for every share order, gtc for every coin order
    status: r.status, statusAt: r.status_at, note: r.note, filledQty: units(r.filled_qty) ?? 0n, avgFillPrice: units(r.avg_fill_price), seen: r.seen,
  }));
}

const isBuy = (o: JournalOrder): boolean => o.purpose === 'entry' && !(ENDED.includes(o.status) && o.filledQty === 0n);
/** Of orders in the order they were written, which ones belong to this buy: itself, its stops, and the sales since, until the name is bought again. A sale under a later ticker too, once a stop of this buy went out under it (ticker.ts). */
export function ofBuy(all: readonly JournalOrder[], buy: JournalOrder): JournalOrder[] {
  const from = new Map([[buy.symbol, all.indexOf(buy)]]);
  for (const [i, o] of all.entries()) if (o.parentOrderId === buy.id && !from.has(o.symbol)) from.set(o.symbol, i);
  return all.filter((o, i) => {
    if (o.id === buy.id || o.parentOrderId !== null) return o.id === buy.id || o.parentOrderId === buy.id;
    const since = from.get(o.symbol);
    return o.side === 'sell' && since !== undefined && i > since && !all.slice(since + 1, i).some(b => b.symbol === o.symbol && isBuy(b));
  });
}
/** Of all orders, those of this name: its own, and those of every buy that went by it, under whatever ticker. */
export function ordersOf(all: readonly JournalOrder[], symbol: string): JournalOrder[] {
  const parents = new Set(all.filter(o => o.symbol === symbol && o.parentOrderId !== null).map(o => o.parentOrderId));
  const ids = new Set(all.filter(o => o.purpose === 'entry' && (o.symbol === symbol || parents.has(o.id))).flatMap(buy => ofBuy(all, buy)).map(o => o.id));
  return all.filter(o => o.symbol === symbol || ids.has(o.id));
}
/** The buy behind what is held now, and the sales written since. Null when Pentad did not buy it. */
export function behind(orders: readonly JournalOrder[]): { entry: JournalOrder; sales: JournalOrder[] } | null {
  const entry = orders.filter(isBuy).at(-1);
  return entry ? { entry, sales: ofBuy(orders, entry).filter(o => o.side === 'sell') } : null;
}

/** What the account's last buy of a name paid on average. Null when Pentad did not buy it. */
export const paidFor = async (db: D1Database, accountId: string, symbol: string): Promise<bigint | null> =>
  (await loadOrders(db, "o.account_id = ? AND o.symbol = ? AND o.purpose = 'entry'", accountId, symbol)).filter(o => o.filledQty > 0n).at(-1)?.avgFillPrice ?? null;

export type Row = { id: string } & Record<string, string | number | null>;

export const insertIf = (db: D1Database, table: string, row: Row, condition: string, ...values: (string | number)[]): D1PreparedStatement =>
  db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) SELECT ${Object.keys(row).map(() => '?').join(', ')} WHERE ${condition}`).bind(...Object.values(row), ...values);

/** Everything a decision rests on in the journal. Any new row in one of these tables gives another version. */
export const VERSION = `(SELECT ${['proposal_events', 'orders', 'order_events', 'owner_actions', 'switch_events', 'loss_days', 'passkey_uses', 'passkey_removals'].map(t => `COALESCE((SELECT MAX(rowid) FROM ${t}), 0)`).join(" || '.' || ")})`;
export const journalVersion = async (db: D1Database): Promise<string> => (await db.prepare(`SELECT ${VERSION} AS v`).first<string>('v'))!;

/**
 * Writes a decision and everything that goes with it, together or not at all, and only while the journal is as it was
 * when the decision was worked out. False when it is not: read again and decide again. So two taps at once, two buys for
 * the last place of the day, and a kill switch turned on meanwhile can never both go through.
 */
export async function writeDecision(db: D1Database, version: string, rows: readonly [first: readonly [table: string, row: Row], ...rest: (readonly [table: string, row: Row])[]]): Promise<boolean> {
  const [[table, first], ...rest] = rows;
  const [written] = await db.batch([
    insertIf(db, table, first, `${VERSION} = ?`, version),
    ...rest.map(([t, row]) => insertIf(db, t, row, `EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`, first.id)),
  ]);
  return written!.meta.changes === 1;
}

/**
 * Writes an order's next event unless another one came since `seen`. `closes` ends the order's proposal with it, in the
 * same batch, so there is never an ended order whose proposal still stands.
 */
export async function writeOrderEvent(db: D1Database, seen: number, row: Row & { order_id: string }, closes: { proposalId: string; note: string } | null = null): Promise<boolean> {
  const statements = [insertIf(db, 'order_events', row, '(SELECT MAX(rowid) FROM order_events WHERE order_id = ?) = ?', row.order_id, seen)];
  if (closes) {
    statements.push(insertIf(db, 'proposal_events', { id: newId(row.created_at as string), proposal_id: closes.proposalId, status: 'closed', note: closes.note, created_at: row.created_at! },
      "EXISTS (SELECT 1 FROM order_events WHERE id = ?) AND NOT EXISTS (SELECT 1 FROM proposal_events WHERE proposal_id = ? AND status = 'closed')", row.id, closes.proposalId));
  }
  const [written] = await db.batch(statements);
  return written!.meta.changes === 1;
}

export const newId = (now: string): string => ulid(utcMillis(now));

/** JSON for the journal: exact numbers as text. */
export const journalJson = (value: unknown): string => JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v));

/** One row, unless `condition` finds it is not wanted. True when it was written. */
export const writeIf = async (db: D1Database, table: string, row: Row, condition: string, ...values: (string | number)[]): Promise<boolean> =>
  (await insertIf(db, table, row, condition, ...values).run()).meta.changes === 1;

/**
 * The statements that expire proposals still waiting for the Owner, for the evening run to put into the batch that
 * publishes the new ones (ENG-072). Read before that batch is made, so the new proposals are not among them. One that is
 * confirmed or skipped meanwhile is left alone.
 */
export async function expireProposals(db: D1Database, accountId: string, now: string, which: { side?: Side; onlyOld?: { runTimeLondon: string }; /** Only those made by then. */ madeBy?: string; because: ExpiredBecause }): Promise<D1PreparedStatement[]> {
  const waiting = `p.initial_status <> 'blocked' AND (SELECT status FROM v_proposal_status s WHERE s.proposal_id = p.id) IN (${WAITING.map(s => `'${s}'`).join(', ')})`;
  const { results } = await db.prepare(`SELECT p.id, p.side, p.created_at AS at FROM proposals p WHERE p.account_id = ? AND ${waiting}`).bind(accountId).all<{ id: string; side: Side; at: string }>();
  return results.filter(r => (which.side === undefined || r.side === which.side) && (!which.onlyOld || isOld(r.at, now, which.onlyOld.runTimeLondon)) && (which.madeBy === undefined || utcMillis(r.at) <= utcMillis(which.madeBy))).map(r =>
    insertIf(db, 'proposal_events', { id: newId(now), proposal_id: r.id, status: 'expired', note: EXPIRED[which.because], created_at: now }, `EXISTS (SELECT 1 FROM proposals p WHERE p.id = ? AND ${waiting})`, r.id));
}
