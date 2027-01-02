// Does the account hold what the journal says (BRK-030 to BRK-033)? What the broker's own list of activities explains is
// written down as an outside event. What nothing explains in two rounds running stops trading.
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import type { Difference, MissingOrder } from '@pentad/shared/schemas';
import type { BrokerAccount, BrokerActivity, BrokerOrder } from './broker.ts';
import { ENDED, LOST, MAY_FILL, SEEN, UNLISTED, insertIf, journalJson, loadOrders, newId, writeIf, type JournalOrder } from './ledger.ts';
import { notify } from './notify.ts';
import { cancelReturned } from './returned.ts';
import { addDays } from '../run/collect.ts';
import { LATE_MS, UNANSWERED, isSafe, listedAtStart, needsStop, once, orNull, type Desk } from './state.ts';
import { turnOn } from './switch.ts';
import { lossCheck, snapshotRow, takeSnapshot } from './value.ts';
import { nearestCents, watch } from './watch.ts';
import { logError } from '../log.ts';

const MARKET_HOURS_MS = 15 * 60_000, COIN_HOURS_MS = 60 * 60_000;
/** Alpaca's highest fee for a coin. It is taken from what was received, the coin or the dollars, and is listed at the end of the day. */
const COIN_FEE_BPS = 25n;

/** What a round found, kept in its job row for the next one. */
interface Note { open: boolean; next_open: string; next_close: string; /** Since when something is held that needs a stop. */ held_since: string | null; coins: boolean; differences: string[]; /** Finished rounds in a row that found any difference. */ rounds: number; account: Compared }
/** What the Owner may accept (accept.ts): the figures as they were compared, when, and the newest outside event by then. `whole` is false in the first round that finds any of it, and while an order of Pentad's own may be part of it. */
interface Compared { at: string; figures: Difference[]; /** Not in a note from before it was looked at. */ orders?: Missing[]; whole: boolean; events: number }
/** Open in the journal and not on the broker's list, or the other way round. `gone`: the broker says it has no such order. `seen` is the newest word on it in the journal. */
export interface Missing extends MissingOrder { gone: boolean; seen: number }
/** What differs, without by how much. */
const nameOf = (difference: string): string => difference.split(':')[0]!;
/** The last round, and what the journal says needs watching: since when an order is open, and when one last changed. */
export interface Round { at: string | null; ok: boolean; note: Note | null; openSince: string | null; changedAt: string | null; /** Since when an order is off the records that may still fill (returned.ts). */ takenOffSince: string | null }

const SINCE = '(SELECT MAX(e.created_at) FROM order_events e WHERE e.order_id = o.id)';
/** One read, made every minute. */
export async function lastRound(db: D1Database, accountId: string, now: string): Promise<Round> {
  const row = (await db.prepare(`
    SELECT r.ok, r.note, r.created_at AS at,
      (SELECT MIN(o.created_at) FROM orders o JOIN v_order_status s ON s.order_id = o.id WHERE o.account_id = ?1 AND s.status NOT IN (SELECT value FROM json_each(?2))) AS open_since,
      (SELECT e.created_at FROM order_events e JOIN orders o ON o.id = e.order_id WHERE o.account_id = ?1 AND COALESCE(e.note, '') NOT IN (?3, ?4, ?5) ORDER BY e.rowid DESC LIMIT 1) AS changed_at,
      (SELECT MIN(${SINCE}) FROM orders o WHERE o.account_id = ?1 AND ${MAY_FILL.replace('?NOW', '?6')}) AS taken_off_since
    FROM (SELECT 1) LEFT JOIN (SELECT ok, note, created_at FROM job_runs WHERE step = 'reconcile' AND agent = ?1 ORDER BY rowid DESC LIMIT 1) r ON 1 = 1`)
    .bind(accountId, JSON.stringify(ENDED), SEEN, LOST, UNLISTED, now).first<{ ok: number | null; note: string | null; at: string | null; open_since: string | null; changed_at: string | null; taken_off_since: string | null }>())!;
  return { at: row.at, ok: row.ok === 1, note: row.note === null ? null : JSON.parse(row.note) as Note, openSince: row.open_since, changedAt: row.changed_at, takenOffSince: row.taken_off_since };
}

/** After every change to an order, every 15 minutes while the US market is open, every hour while a coin is held, at each open and close, and again the next minute after a round that did not end well. */
export function isRoundDue(last: Round, now: string): boolean {
  if (!last.ok || !last.note || last.at === null) return true;
  if (last.changedAt !== null && utcMillis(last.changedAt) > utcMillis(last.at)) return true;
  const { open, next_open, next_close, coins } = last.note, age = utcMillis(now) - utcMillis(last.at);
  return utcMillis(now) >= utcMillis(open ? next_close : next_open) || (open && age >= MARKET_HOURS_MS) || (coins && age >= COIN_HOURS_MS);
}

/** Asks the broker only when a round is due. False when one was due and could not be finished. */
export async function reconcileWhenDue(desk: Desk, accountId: string): Promise<boolean> {
  const last = await lastRound(desk.db, accountId, desk.now());
  return !isRoundDue(last, desk.now()) || (await reconcile(desk, accountId, last)) !== null;
}

export async function reconcile(desk: Desk, accountId: string, before?: Round): Promise<string[] | null> {
  const last = before ?? await lastRound(desk.db, accountId, desk.now());
  const startedAt = desk.now();
  const write = (ok: boolean, note: Note | null): Promise<boolean> => {
    const now = desk.now();
    return writeIf(desk.db, 'job_runs', { id: newId(now), run_id: null, step: 'reconcile', agent: accountId, started_at: startedAt, finished_at: now, ok: ok ? 1 : 0, items: null, dropped: note?.differences.length ?? null, note: note && JSON.stringify(note), created_at: now }, '1 = 1');
  };
  let clock, differences: string[], held: boolean, coins: boolean, account: Omit<Compared, 'at'>, returned: Map<string, BrokerOrder>, alpaca: BrokerAccount;
  try {
    await watch(desk, accountId); // so that what the broker has already done is in the journal
    clock = await desk.broker.clock();
    ({ differences, held, coins, account, returned, alpaca } = await compare(desk, accountId, last));
  } catch (error) {
    logError('reconcile', error);
    // Keep what the last round knew: a close that passes meanwhile is still noticed, and a difference is not forgotten because the broker fell silent.
    await write(false, last.note);
    return null;
  }
  const twice = new Set(last.note?.differences.map(nameOf)), names = differences.map(nameOf), rounds = differences.length ? (last.note?.rounds ?? 0) + 1 : 0;
  await write(differences.length === 0, { open: clock.isOpen, next_open: clock.nextOpen, next_close: clock.nextClose, held_since: held ? last.note?.held_since ?? startedAt : null, coins, differences, rounds, account: { ...account, whole: account.whole && names.every(n => twice.has(n)) && (account.orders ?? []).every(o => o.gone && last.note?.account.orders?.some(b => b.id === o.id && b.gone)), at: desk.now() } });
  // The same thing differs in two finished rounds running, by whatever amount, or something or other in three: nothing that was on its way explains that.
  const still = rounds >= 3 ? names : names.filter(n => twice.has(n));
  if (still.length) await turnOn(desk.db, accountId, 'reconciliation', `The account does not match Pentad's records: ${still.join(', ')}.`, desk.now(), { about: still });
  await tellOfSettings(desk, accountId, alpaca);
  // Now, and not after what follows, which can fail. Its own failure is told at the end: the round is no good one, and the next tries again.
  const cancelled = cancelReturned(desk, accountId, returned);
  await cancelled.catch(() => undefined);
  if (last.note?.open && utcMillis(startedAt) >= utcMillis(last.note.next_close)) await closeSnapshot(desk, accountId, last.note.next_close);
  await lossCheck(desk, accountId);
  await cancelled;
  return differences;
}

/** What changed on the account itself, and what goes on all the same (RSK-021). Once a day while it is so. */
async function tellOfSettings(desk: Desk, accountId: string, a: BrokerAccount): Promise<void> {
  if (a.canTrade && isSafe(a)) return;
  const [what, title, body] = !a.canTrade ? ['blocked', 'Alpaca has blocked the account', "No order goes out, not even a stop-loss. Look in Alpaca's own app."]
    : ['settings', 'A setting at Alpaca has changed', "The account may sell short or borrow now, so buying waits. Stop-losses and sales go on. Change it back in Alpaca's own app."];
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title, body, symbol: null, link: '/agents', key: `account-${what}:${desk.now().slice(0, 10)}` }, desk.now());
}

/** The value at the US close, taken in the first round after it. The daily loss is measured from it. The close is the broker's own, so half days are right. */
const closeSnapshot = (desk: Desk, accountId: string, closedAt: string): Promise<void> => takeSnapshot(desk, accountId, `close-${accountId}-${closedAt}`, 'close', closedAt, closedAt.slice(0, 10));

async function compare(desk: Desk, accountId: string, last: Round): Promise<{ differences: string[]; held: boolean; coins: boolean; account: Omit<Compared, 'at'>; returned: Map<string, BrokerOrder>; alpaca: BrokerAccount }> {
  const { db, broker } = desk;
  const [account, allPositions] = await Promise.all([broker.account(), broker.positions()]), positions = once(allPositions, p => p.symbol);
  const start = await startOf(desk, accountId);
  const from = new Date(Math.max(utcMillis(last.at ?? start.at), utcMillis(start.at)) - LATE_MS).toISOString();
  const [activities, openOrders] = await Promise.all([broker.activities(from), broker.openOrders()]);

  // What the broker says an order has filled and its list of activities does not show yet, worked out from the order itself. It counts like
  // the fills that are to come, so a late list is no difference and nothing else hides behind it.
  const mine = await loadOrders(db, 'o.account_id = ?', accountId), ids = new Set(mine.map(o => o.clientOrderId));
  const late: { order: JournalOrder; qty: bigint; cents: bigint }[] = [];
  // Orders the broker has not answered for. One of them, or one that cannot be read now, may have filled without Pentad knowing.
  const unheard = new Set(mine.filter(o => ['created', 'unknown', 'not_sent'].includes(o.status)).map(o => o.symbol));
  let unsure = unheard.size > 0;
  const gone = new Set<string>();
  for (const order of mine.filter(o => o.status === 'accepted' || o.status === 'partially_filled' || o.status === 'other')) {
    // One that cannot be read does not keep the account from being compared.
    const found = await broker.getOrder(order.clientOrderId).catch(() => undefined), { results: written } = await db.prepare('SELECT qty, amount_cents AS cents FROM fills WHERE order_id = ?').bind(order.id).all<{ qty: string; cents: number }>();
    if (found === null) gone.add(order.id);
    unsure ||= found === undefined || (found === null && order.status === 'other');
    const qty = (found?.filledQty ?? 0n) - written.reduce((sum, f) => sum + parseDecimal(f.qty), 0n);
    if (qty <= 0n) continue;
    if (found!.avgFillPrice === null) throw new Error('an order has filled at a price nobody knows');
    late.push({ order, qty, cents: nearestCents(found!.filledQty, found!.avgFillPrice) - written.reduce((sum, f) => sum + BigInt(f.cents), 0n) });
  }

  const known = new Set((await db.prepare('SELECT DISTINCT b.broker_order_id AS id FROM order_events b JOIN orders o ON o.id = b.order_id WHERE o.account_id = ? AND b.broker_order_id IS NOT NULL').bind(accountId).all<{ id: string }>()).results.map(r => r.id));
  for (const a of once(activities, x => x.id)) {
    if (a.dated ? start.listed.has(a.id) : utcMillis(a.at) <= utcMillis(start.at)) continue; // part of what the account started with
    if (a.kind === 'fill' && a.brokerOrderId !== null && known.has(a.brokerOrderId)) continue; // Pentad's own: `watch` writes it
    if (a.kind === 'fill' && a.symbol !== null && unheard.has(a.symbol)) throw new Error('this fill may belong to an order the broker has not answered for');
    await outside(desk, accountId, a);
  }
  for (const o of once(openOrders, x => x.brokerOrderId)) {
    if (!ids.has(o.clientOrderId)) await ask(desk, accountId, `order-${o.brokerOrderId}`, 'order', o.symbol, null, { side: o.side, qty: o.qty }, o.submittedAt);
  }

  // What the journal says there should be: the start, Pentad's fills and the outside events.
  let cash = start.cashCents;
  const held = new Map(start.positions);
  const add = (symbol: string, qty: bigint): void => void held.set(symbol, (held.get(symbol) ?? 0n) + qty);
  const { results: fills } = await db.prepare('SELECT o.symbol, o.side, o.time_in_force AS lasts, f.qty, f.amount_cents AS cents, f.filled_at AS at FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ?').bind(accountId).all<{ symbol: string; side: string; lasts: string; qty: string; cents: number; at: string }>();
  // A coin's fee that is due and not listed yet: at most the highest one, for what was traded yesterday and today, less what was listed for those days.
  const recent = addDays(desk.now().slice(0, 10), -1), due = new Map<string, bigint>();
  const fee = (what: string, n: bigint): void => void due.set(what, (due.get(what) ?? 0n) + n), highest = (n: bigint): bigint => (n * COIN_FEE_BPS + 9_999n) / 10_000n;
  const coming = late.map(l => ({ symbol: l.order.symbol, side: l.order.side, lasts: l.order.assetClass === 'crypto' ? 'gtc' : 'day', qty: formatDecimal(l.qty), cents: l.cents, at: desk.now() }));
  for (const f of [...fills, ...coming]) {
    const sign = f.side === 'buy' ? 1n : -1n;
    add(f.symbol, sign * parseDecimal(f.qty)); cash -= sign * BigInt(f.cents);
    if (f.lasts === 'gtc' && f.at.slice(0, 10) >= recent) fee(...(f.side === 'buy' ? [f.symbol, highest(parseDecimal(f.qty))] as const : ['cash', highest(BigInt(f.cents))] as const));
  }
  const newest = (await db.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM external_events').first<number>('n'))!;
  const { results: events } = await db.prepare("SELECT kind, symbol, amount_cents AS cents, detail_json AS detail, created_at AS at FROM external_events WHERE account_id = ? AND kind <> 'order'").bind(accountId).all<{ kind: string; symbol: string | null; cents: number | null; detail: string; at: string }>();
  for (const e of events) {
    cash += BigInt(e.cents ?? 0);
    const { change, day } = JSON.parse(e.detail) as { change: string | null; day?: string };
    if (e.symbol !== null && change !== null) add(e.symbol, BigInt(change));
    // A coin traded in Alpaca's own app has its fee to come as well.
    if (e.kind === 'trade' && e.symbol?.includes('/') && change !== null && e.at.slice(0, 10) >= recent) fee(...(BigInt(change) > 0n ? [e.symbol, highest(BigInt(change))] as const : ['cash', highest(BigInt(e.cents ?? 0))] as const));
    if (e.kind === 'fee' && e.symbol?.includes('/') && (day ?? e.at.slice(0, 10)) >= recent) { fee(e.symbol, BigInt(change ?? 0)); fee('cash', BigInt(e.cents ?? 0)); }
  }

  // Shares whose stop-loss went out under a new ticker (ticker.ts) are held under that one. Not when something else has moved them already: the broker's list, or figures that the Owner accepted.
  for (const { id, symbol: was } of mine.filter(o => o.purpose === 'entry')) {
    const now = mine.filter(o => o.parentOrderId === id).at(-1)?.symbol, its = mine.filter(o => o.id === id || o.parentOrderId === id);
    if (now === undefined || now === was) continue;
    for (const symbol of new Set(its.map(o => o.symbol))) {
      const left = its.filter(o => o.symbol === symbol).reduce((n, o) => (o.side === 'buy' ? n + o.filledQty : n - o.filledQty), 0n);
      if (symbol !== now && (symbol !== was || (held.get(was) ?? 0n) >= left)) { add(symbol, -left); add(now, left); }
    }
  }

  const differences: string[] = [], figures: Difference[] = [], isFee = (what: string, gap: bigint): boolean => gap < 0n && -gap <= (due.get(what) ?? 0n);
  // An average price is rounded, so what a late order moved is known to a thousandth of its own value and the cent of each sum. Never by the number: a coin can cost a thousandth of a cent.
  const off = account.cashCents - cash, near = late.reduce((sum, l) => sum + 2n + l.cents / 1_000n, 0n);
  if ((off < 0n ? -off : off) > near && !isFee('cash', off + near)) { differences.push(`cash:${off}`); figures.push({ kind: 'cash', alpaca_cents: Number(account.cashCents), pentad_cents: Number(cash) }); }
  const real = new Map(positions.map(p => [p.symbol, p.qty]));
  for (const symbol of new Set([...held.keys(), ...real.keys()])) {
    const gap = (real.get(symbol) ?? 0n) - (held.get(symbol) ?? 0n);
    if (gap !== 0n && !isFee(symbol, gap)) { differences.push(`${symbol}:${formatDecimal(gap)}`); figures.push({ kind: 'holding', symbol, alpaca_qty: formatDecimal(real.get(symbol) ?? 0n), pentad_qty: formatDecimal(held.get(symbol) ?? 0n) }); }
  }
  const listed = new Set([...openOrders.map(o => o.clientOrderId), ...late.map(l => l.order.clientOrderId)]);
  const missing = mine.filter(o => (o.status === 'accepted' || o.status === 'partially_filled') && !listed.has(o.clientOrderId)).map((o): Missing => ({ id: o.id, symbol: o.symbol, open_at: 'pentad', gone: gone.has(o.id), seen: o.seen }));
  // The other way round: ended here and still open there. It can buy or sell, so the two do not agree until it is gone.
  const returned = new Map(once(openOrders, x => x.brokerOrderId).flatMap(x => { const o = mine.find(m => m.clientOrderId === x.clientOrderId); return o && o.status !== 'filled' && ENDED.includes(o.status) ? [[o, x] as const] : []; }).map(([o, x]) => { missing.push({ id: o.id, symbol: o.symbol, open_at: 'alpaca', gone: false, seen: o.seen }); return [o.id, x]; }));
  for (const o of missing) differences.push(`order for ${o.symbol}:${o.id}`);
  // A gap that such an order would explain, or one that was taken off and may still fill, is not to be accepted: heard of later, its fill would count twice.
  const open = new Set(missing.map(o => o.id)), taken = await loadOrders(db, `o.account_id = ? AND ${MAY_FILL.replace('?NOW', '?')}`, accountId, desk.now());
  unsure ||= [...mine.filter(o => open.has(o.id)), ...taken].some(o => { const gap = (real.get(o.symbol) ?? 0n) - (held.get(o.symbol) ?? 0n); return o.side === 'buy' ? gap > 0n : gap < 0n; });
  // A coin's crumb is no holding: it needs no stop, so it does not keep the round going every minute (RSK-030), only every hour, because it may grow. What cannot be told to be one is.
  const coins = positions.filter(p => p.assetClass === 'crypto' && p.qty > 0n), quotes = coins.length ? await orNull(desk.prices.latest(coins.map(p => p.symbol))) : null;
  const holdings = await Promise.all(coins.map(async p => needsStop(p, {
    quote: quotes?.get(p.symbol) ?? null, now: desk.now(), asset: await orNull(broker.asset(p.symbol)), paid: mine.filter(o => o.symbol === p.symbol && o.purpose === 'entry' && o.filledQty > 0n).at(-1)?.avgFillPrice ?? null,
  }))), someCoin = holdings.includes(true);
  return { differences, held: someCoin || positions.some(p => p.assetClass !== 'crypto' && p.qty > 0n), coins: coins.length > 0, returned, alpaca: account, account: { figures, orders: missing, whole: !unsure && late.length === 0, events: newest } };
}

/**
 * What the account held when Pentad first looked: written down once, before Pentad has ever traded in it. With it goes what was
 * listed by then with a day and no time, because nothing else tells later whether such a row was in the account already.
 */
async function startOf(desk: Desk, accountId: string): Promise<{ at: string; cashCents: bigint; positions: [string, bigint][]; listed: Set<string> }> {
  const id = `start-${accountId}`;
  const read = (): Promise<{ at: string; cash: number; positions: string } | null> => desk.db.prepare('SELECT taken_at AS at, cash_cents AS cash, positions_json AS positions FROM equity_snapshots WHERE id = ?').bind(id).first();
  let row = await read();
  if (!row) {
    if (await desk.db.prepare('SELECT 1 AS any_fill FROM fills f JOIN orders o ON o.id = f.order_id WHERE o.account_id = ? LIMIT 1').bind(accountId).first()) throw new Error('Pentad has traded without a start to count from');
    const now = desk.now(), days = async (): Promise<string> => JSON.stringify(once(await desk.broker.activities(new Date(utcMillis(now) - LATE_MS).toISOString()), a => a.id).filter(a => a.dated).map(a => a.id).sort());
    const listed = await days(), snapshot = await snapshotRow(desk, accountId, id, 'start', now, null);
    if (await days() !== listed) throw new Error('the account changed while it was first looked at');
    const none = `NOT EXISTS (SELECT 1 FROM equity_snapshots WHERE id = ?)`;
    await desk.db.batch([
      insertIf(desk.db, 'job_runs', { id, run_id: null, step: 'start', agent: accountId, started_at: now, finished_at: desk.now(), ok: 1, items: null, dropped: null, note: listed, created_at: desk.now() }, none, id),
      insertIf(desk.db, 'equity_snapshots', snapshot, none, id),
    ]);
    row = (await read())!;
  }
  return { at: row.at, cashCents: BigInt(row.cash), positions: (JSON.parse(row.positions) as { symbol: string; qty: string }[]).map(p => [p.symbol, parseDecimal(p.qty)]), listed: await listedAtStart(desk.db, accountId) };
}

/** BRK-032, BRK-033: something the broker lists that Pentad did not do. Dividends, fees and splits explain themselves; anything else might not be the Owner. */
async function outside(desk: Desk, accountId: string, a: BrokerActivity): Promise<void> {
  const change = a.qty === null ? null : a.kind === 'fill' && a.side === 'sell' ? -a.qty : a.qty;
  // Alpaca lists a fill without what it moved in cash, so that is worked out as for Pentad's own fills.
  const cents = a.amountCents ?? (a.kind === 'fill' && a.qty !== null && a.price !== null ? (a.side === 'sell' ? 1n : -1n) * nearestCents(a.qty, a.price) : null);
  // Without a time of its own it stands at the moment Pentad saw it, and its day is kept beside it.
  const detail = { activity: a.kind, side: a.side, price: a.price, change, ...(a.dated ? { day: a.at.slice(0, 10) } : {}) }, at = a.dated ? null : a.at;
  if (a.kind === 'dividend' || a.kind === 'fee' || a.kind === 'split') await put(desk, accountId, `activity-${a.id}`, a.kind, a.symbol, cents, detail, at);
  else await ask(desk, accountId, `activity-${a.id}`, a.kind === 'fill' ? 'trade' : a.kind === 'other' ? 'other' : 'transfer', a.symbol, cents, detail, at);
}

const put = (desk: Desk, accountId: string, ref: string, kind: string, symbol: string | null, cents: bigint | null, detail: object, at: string | null): Promise<boolean> =>
  writeIf(desk.db, 'external_events', { id: `${accountId}:${ref}`, account_id: accountId, kind, symbol, amount_cents: cents === null ? null : Number(cents), detail_json: journalJson(detail), broker_time: at, created_at: desk.now() },
    'NOT EXISTS (SELECT 1 FROM external_events WHERE id = ?)', `${accountId}:${ref}`);

const WHAT = { trade: 'A trade', order: 'An order', transfer: 'A transfer', other: 'A change' } as const;
type Kind = keyof typeof WHAT;
/** One plain sentence, for the notification and for Order history. */
const sentence = (kind: Kind, symbol: string | null): string => `${WHAT[kind]}${symbol === null ? '' : ` in ${symbol}`} was made outside Pentad.`;

export interface Question { id: string; kind: Kind; symbol: string | null; amount_cents: number | null; at: string; text: string }

/** What the Owner has not answered for yet, newest first (GET /api/orders). */
export async function openQuestions(db: D1Database, accountId: string): Promise<Question[]> {
  const { results } = await db.prepare(`
    SELECT x.id, x.kind, x.symbol, x.amount_cents, COALESCE(x.broker_time, x.created_at) AS at FROM external_events x
    WHERE x.account_id = ? AND ${UNANSWERED} ORDER BY at DESC, x.rowid DESC`).bind(accountId).all<Omit<Question, 'text'>>();
  return results.map(q => ({ ...q, text: sentence(q.kind, q.symbol) }));
}

async function ask(desk: Desk, accountId: string, ref: string, kind: Kind, symbol: string | null, cents: bigint | null, detail: object, at: string | null): Promise<void> {
  await put(desk, accountId, ref, kind, symbol, cents, detail, at);
  await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: 'Was this you?', body: `${sentence(kind, symbol)} Buying waits for your answer.`, symbol, link: '/orders', key: `outside:${ref}` }, desk.now());
}

/** The Owner's answer, and what stands after it. "No" stops all trading, also after a "Yes"; a "Yes" that comes after a "No" changes nothing. Null when there is nothing to answer. */
export async function answerOutside(db: D1Database, accountId: string, eventId: string, mine: boolean, now: string): Promise<{ mine: boolean } | null> {
  const asked = await db.prepare('SELECT kind, symbol, amount_cents, COALESCE(broker_time, created_at) AS at FROM external_events WHERE id = ? AND account_id = ?').bind(eventId, accountId).first<{ kind: string; symbol: string | null; amount_cents: number | null; at: string }>();
  if (!asked) return null;
  // A "No" stops trading before it is written down, and as a stop of its own: a Resume meant for an older one cannot end it.
  if (!mine) await turnOn(db, accountId, 'reconciliation', 'You said that something done in the account was not you.', now, { hisWord: true });
  await writeIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: mine ? 'outside_mine' : 'outside_not_mine', subject_kind: 'external_event', subject_id: eventId, shown_json: journalJson({ text: sentence(asked.kind in WHAT ? asked.kind as Kind : 'other', asked.symbol), amountCents: asked.amount_cents, at: asked.at }), created_at: now }, '1 = 1');
  return { mine: mine && !(await db.prepare("SELECT 1 AS found FROM owner_actions WHERE action = 'outside_not_mine' AND subject_id = ?").bind(eventId).first()) };
}
