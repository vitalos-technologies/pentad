// An order that the Owner starts: for now the sale of a whole holding (ADR-031, ADR-036, APP-268). This makes the proposal and puts it to
// the gate once. It sends nothing: Review order, the passkey and the second check are those of every order (decide.ts). No code of the
// agents, the pipeline or the run may import this file; a test holds that.
import { londonDate } from '@pentad/core/days';
import { formatDecimal } from '@pentad/core/decimal';
import { utcMillis, type AssetClass } from '@pentad/core/indicators';
import { orderTerms, sellQty } from '@pentad/core/sizing';
import type { Ticket } from '@pentad/shared/schemas';
import { newYorkClock } from '../providers/zones.ts';
import { membersOfVersion } from '../storage/members.ts';
import { versionOn } from '../storage/universe.ts';
import type { BrokerAsset, BrokerPosition } from './broker.ts';
import { check, isFresh, type Checked } from './check.ts';
import { TRIES, proposalEvent, review } from './decide.ts';
import { APPROVAL_MS, RUN_BEGAN, WAITING, isOver, journalJson, journalVersion, newId, writeDecision, type Proposal, type Row } from './ledger.ts';
import { readGateState, type Desk, type GateState, type Quote } from './state.ts';

/** Shut, whatever the settings say, and apart from the broker's own line (connect.ts). Only a change to this line opens it, in a pull request of its own, on the Owner's word. */
export const OWN_ORDERS: boolean = false;

/** Refused ones count too, and a repeat with the same key is the same try. They are counted in `idempotency_keys`: whoever clears that table one day keeps two days of it. */
const TRIES_A_DAY = 20;
const TRIED = "route LIKE 'POST /api/assets/%/order'";
/** An evening run that says it is going on for longer than this has died. */
const RUN_MS = 3 * 3_600_000;
/** A week holds a session, whatever the holidays. */
const DAYS_BACK = 7;
const DAY_MS = 86_400_000;

export type WhyNot = Ticket['why_not'];
export interface Own {
  why: WhyNot;
  /** Null while nothing was asked of Alpaca. */
  state: GateState | null;
  position: BrokerPosition | null;
  asset: BrokerAsset | null;
  /** What a sale is made from. Null while `why` says that none can be made. */
  from: { held: BrokerPosition; quote: Quote; assetClass: AssetClass; sessionDate: string | null; inUniverseNow: boolean } | null;
}
const because = (code: NonNullable<WhyNot>['code'], proposalId: string | null = null): NonNullable<WhyNot> => ({ code, proposal_id: proposalId });

/** Whether the Owner can start an order for this name now, and what it would rest on. What can't be read is no yes. `counted`: the tries of today that are this one itself. */
export async function ownState(desk: Desk, accountId: string, symbol: string, counted: 0 | 1 = 0): Promise<Own> {
  // The list first: a name that was never on it is not asked for at Alpaca.
  const now = desk.now(), known = await told(knownAs(desk.db, symbol, now)), { assetClass = null, inUniverseNow = false } = known?.value ?? {};
  if (assetClass === null) return { why: because(known ? 'ticker_unclear' : 'not_read'), state: null, position: null, asset: null, from: null };
  const [state, asset, quotes, session, waiting, tries, running] = await Promise.all([
    readGateState(desk, accountId), told(desk.broker.asset(symbol)), told(desk.prices.latest([symbol])), told(lastSession(desk, now)),
    ownWaiting(desk, accountId, now), triesToday(desk.db, now), eveningRuns(desk.db, accountId, now),
  ]);
  const position = state.positions?.find(p => p.symbol === symbol && p.qty !== 0n) ?? null, found = asset && asset.value;
  const own = { state, position, asset: found }, not = (why: NonNullable<WhyNot>): Own => ({ ...own, why, from: null });
  const coin = symbol.includes('/');
  if (state.positions === null || state.openOrders === null || state.clock === null || state.canTrade === null || state.killSwitchOn === null || !asset || !quotes || (!coin && !session)) return not(because('not_read'));
  if (state.killSwitchOn) return not(because('stopped'));
  if (waiting !== null) return not(because('own_waiting', waiting));
  // Buying by hand isn't there yet, and what isn't held can't be sold.
  if (position === null) return not(because('practice'));
  const quote = quotes.value.get(symbol), sessionDate = coin ? null : session!.value;
  const sure = found !== null && found.symbol === symbol && found.assetClass === assetClass && position.assetClass === assetClass && position.qty > 0n;
  // How new a price has to be is the check's own rule, asked here so that the page can say it before the tap.
  const fresh = quote !== undefined && quote.price > 0n && (!sure || isFresh({ assetClass, sessionDate }, quote.at, state.clock, now) === true);
  if (!fresh) return not(because('no_price'));
  if (!sure) return not(because('ticker_unclear'));
  if (tries - counted >= TRIES_A_DAY) return not(because('tries_used'));
  if (running) return not(because('evening_run'));
  return { ...own, why: null, from: { held: position, quote, assetClass, sessionDate, inUniverseNow } };
}

export type Made = { refused: NonNullable<WhyNot> | 'not_held' | 'busy' } | { proposalId: string; checked: Checked };

/**
 * Makes the proposal to sell all that is held of a name, and puts it to the gate. The request gives the name alone: the quantity is what
 * Alpaca says is held. What the Owner did, the proposal, its check and the approval are written together or not at all, and only while
 * the journal is as it was read: of two at the same moment one is made.
 */
export async function sellOwn(desk: Desk, accountId: string, symbol: string): Promise<Made> {
  for (let i = 0; i < TRIES; i++) {
    // Made before anything is looked at, so that an evening run which begins meanwhile ends it.
    const at = desk.now(), version = await journalVersion(desk.db), { why, from, asset } = await ownState(desk, accountId, symbol, 1); // it was counted before it came here (idempotency.ts)
    if (from === null) return { refused: why === null || why.code === 'practice' ? 'not_held' : why };
    const step = from.assetClass === 'crypto' ? asset!.qtyStep : desk.rules.sizing.shareQtyStep;
    if (!step) return { refused: because('not_read') };
    const qty = sellQty(from.held.qty, from.assetClass, step);
    if (qty <= 0n) return { refused: 'not_held' };
    const id = newId(at), action = newId(at);
    const p: Proposal = {
      id, accountId, symbol, side: 'sell', assetClass: from.assetClass, inUniverseNow: from.inUniverseNow, sessionDate: from.sessionDate, qty, limitPrice: null, stopPrice: null, maxCostCents: null,
      referencePrice: from.quote.price, mode: desk.tradingMode, createdAt: at, status: 'awaiting_approval', approvalLapsed: false, old: false, origin: 'owner',
    };
    const checked = await check(desk, p), now = desk.now(), origin = `owner:${action}`;
    const action_: Row = { id: action, account_id: accountId, action: 'sell_by_hand', subject_kind: 'asset', subject_id: symbol, shown_json: journalJson({ held: from.held.qty, session_date: from.sessionDate }), created_at: at };
    const made: Row = {
      id, run_id: origin, account_id: accountId, call_id: origin, symbol, side: 'sell', weight_bps: null, notional_cents: null, qty: formatDecimal(qty), order_type: orderTerms('sell', from.assetClass).type, limit_price: null, stop_price: null,
      max_cost_cents: null, reference_price: formatDecimal(from.quote.price), initial_status: checked.ok ? 'awaiting_approval' : 'blocked', mode: desk.tradingMode, origin: 'owner', created_at: at,
    };
    // The tap that made it is its approval. Confirm, with the passkey, is a step of its own.
    const written = await writeDecision(desk.db, version, [['owner_actions', action_], ['proposals', made], review(desk, p, 'proposed', checked, now), ...(checked.ok ? [proposalEvent(p, 'approved', null, now)] : [])]);
    if (written) return { proposalId: id, checked };
  }
  return { refused: 'busy' };
}

/** What was read, or null when it couldn't be: "there is none" is an answer. */
const told = <T>(read: Promise<T>): Promise<{ value: T } | null> => read.then(value => ({ value }), () => null);

/** The newest New York session that has begun, by the exchange's calendar: no run stands behind an own order to read it from. Throws while the calendar can't be read. */
async function lastSession(desk: Desk, now: string): Promise<string> {
  const today = Date.parse(newYorkClock(utcMillis(now)).slice(0, 10));
  for (let back = 0; back <= DAYS_BACK; back++) {
    const date = new Date(today - back * DAY_MS), day = date.toISOString().slice(0, 10);
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
    const session = await desk.sessions.on(day);
    if (session === undefined) throw new Error('the calendar could not be read');
    if (session && utcMillis(session.opensAt) <= utcMillis(now)) return day;
  }
  throw new Error('no session in a week');
}

/** What the list says of a name, one that has left it included. */
async function knownAs(db: D1Database, symbol: string, now: string): Promise<{ assetClass: AssetClass | null; inUniverseNow: boolean }> {
  const version = await versionOn(db, londonDate(now));
  if (version === null) throw new Error('there is no universe');
  const [named, members] = await Promise.all([membersOfVersion(db, version, [symbol]), membersOfVersion(db, version, [])]);
  return { assetClass: named.find(m => m.symbol === symbol)?.assetClass ?? null, inUniverseNow: members.some(m => m.symbol === symbol) };
}

/** The own order that waits for the passkey, whatever its name: one at a time. */
async function ownWaiting(desk: Desk, accountId: string, now: string): Promise<string | null> {
  const since = new Date(utcMillis(now) - APPROVAL_MS).toISOString();
  const { results } = await desk.db.prepare(`SELECT p.id, p.origin, p.created_at AS madeAt, ${RUN_BEGAN} AS runBegan, p.initial_status AS initial, s.status FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id
    WHERE p.account_id = ?1 AND p.origin = 'owner' AND julianday(p.created_at) >= julianday(?2)`).bind(accountId, since).all<{ id: string; origin: 'owner'; madeAt: string; runBegan: number; initial: string; status: Proposal['status'] }>();
  return results.find(r => r.initial !== 'blocked' && WAITING.includes(r.status) && !isOver(r, now, desk.runTimeLondon))?.id ?? null;
}

async function triesToday(db: D1Database, now: string): Promise<number> {
  const { results } = await db.prepare(`SELECT created_at AS at FROM idempotency_keys WHERE created_at >= ? AND ${TRIED}`).bind(new Date(utcMillis(now) - 26 * 3_600_000).toISOString()).all<{ at: string }>();
  return results.filter(r => londonDate(r.at) === londonDate(now)).length;
}

const eveningRuns = async (db: D1Database, accountId: string, now: string): Promise<boolean> => (await db.prepare(
  `SELECT 1 AS found FROM runs r JOIN v_run_status s ON s.run_id = r.id WHERE r.account_id = ?1 AND r.kind = 'daily' AND s.status IN ('scheduled', 'running') AND julianday(r.created_at) >= julianday(?2) LIMIT 1`,
).bind(accountId, new Date(utcMillis(now) - RUN_MS).toISOString()).first<number>('found')) === 1;
