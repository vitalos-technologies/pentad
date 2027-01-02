// A share that Pentad bought and the account no longer shows, while a name stands there that Pentad never bought: its company may have a new
// ticker (RSK-033). Is it the same share by Alpaca's own id, and the same number of them, its stop-loss moves to the new ticker (stops.ts).
// Otherwise its stop-loss is not taken away, and the Owner is told what it is still worth. A coin changes no ticker.
import { utcMillis } from '@pentad/core/indicators';
import { BrokerError, isOpen as isStillOpen, type Broker, type BrokerOrder, type BrokerPosition } from './broker.ts';
import { ENDED, type JournalOrder } from './ledger.ts';
import { notify } from './notify.ts';
import { isSafe, orNull, type Desk } from './state.ts';
import { turnOn } from './switch.ts';
import { follow } from './watch.ts';
import { logError } from '../log.ts';

interface Holding { entry: JournalOrder; sales: readonly JournalOrder[]; qty: bigint }
export interface Gone { symbol: string; /** Whether its stop-loss still stands at the broker. Null: not known, or not known yet whether it was sold. */ stands: boolean | null }
/** `moved`: the ticker of today, and the one it was bought under. */
export interface Tickers { gone: Gone[]; moved: Map<string, string> }

/** Shares in the account that no order of Pentad's ever asked for. */
async function strangeShares(db: D1Database, accountId: string, positions: readonly BrokerPosition[]): Promise<string[]> {
  const shares = positions.filter(p => p.assetClass === 'us_equity' && p.qty > 0n).map(p => p.symbol);
  if (!shares.length) return [];
  return (await db.prepare(`SELECT value AS symbol FROM json_each(?2) WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.account_id = ?1 AND o.symbol = value AND o.purpose = 'entry') ORDER BY value`)
    .bind(accountId, JSON.stringify(shares)).all<{ symbol: string }>()).results.map(r => r.symbol);
}

/** Whether the broker's own list of trades sells all that was bought since, by whoever. A split changes how many they are. After a change of ticker alone it doesn't. Asked there and then: the journal hears of a sale in the broker's own app up to a quarter of an hour later. */
const isSold = async (desk: Desk, { entry }: Holding, names: readonly string[]): Promise<boolean> => {
  const moves = (await desk.broker.activities(entry.createdAt)).filter(a => (a.kind === 'fill' || a.kind === 'split') && a.symbol !== null && names.includes(a.symbol) && a.qty !== null);
  // A list without even the buy, as when it is kept under the new ticker alone, says nothing of a sale.
  return moves.some(a => a.side === 'buy') && moves.reduce((left, a) => (a.side === 'sell' ? left - a.qty! : left + a.qty!), 0n) <= 0n;
};

/** The ticker that these very shares go by now, or null when nothing proves one: the broker's id of the share is the one on our own buy, and as many are held as were bought. Proven once, its stop under that ticker says so. */
async function tickerNow(desk: Desk, { entry, sales, qty }: Holding, strange: readonly BrokerPosition[]): Promise<string | null> {
  const known = strange.find(p => sales.some(o => o.purpose === 'stop' && o.symbol === p.symbol));
  if (known) return known.symbol;
  const id = (await orNull(desk.broker.getOrder(entry.clientOrderId)))?.assetId;
  return id ? strange.find(p => p.assetId === id && p.qty === qty)?.symbol ?? null : null;
}

/** Why a stop is taken away from an account that could sell short. */
const UNSAFE = 'the account may sell short';
/** Rounds are a minute apart, give or take. A list of trades may be as late as this before a name that is gone is called a new ticker. */
const PATIENCE_MS = 2 * 60_000 - 10_000, SAME_STRETCH_MS = 5 * 60_000;
/** The most that this whole question may take of a round: what else is held waits for its stop-loss. */
const MOST_MS = 15_000;
/** The broker for so long. After that every call fails, one that is under way too, so that nothing acts beside the rest of the round. */
function inTime(broker: Broker, ms: number): Broker {
  const ends = Date.now() + ms;
  return new Proxy(broker, {
    get(target, name) {
      const member: unknown = Reflect.get(target, name, target);
      if (typeof member !== 'function') return member;
      return async (...given: unknown[]): Promise<unknown> => {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const over = new Promise<never>((_, fail) => { timer = setTimeout(() => { fail(new BrokerError('no_answer', 'the look for a new ticker has had its time')); }, Math.max(0, ends - Date.now())); });
        try { return await Promise.race([over, Reflect.apply(member, target, given) as Promise<unknown>]); } finally { clearTimeout(timer); }
      };
    },
  });
}

/** Since when a buy's shares have been gone in every round with nothing that explains it, and whether the Owner was told by then. */
interface Stretch { first: string; last: string; told: boolean }
type Stretches = Record<string, Stretch>;
/** Kept in one row of `signals`, which is no journal. */
const nameOf = (accountId: string): string => `gone:${accountId}`;
const keep = (db: D1Database, accountId: string, all: Stretches, now: string): Promise<unknown> =>
  db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) SELECT ?1, 'unknown', ?2, ?3, ?2 WHERE ?3 <> '{}' OR EXISTS (SELECT 1 FROM signals WHERE name = ?1 AND about <> '{}')
    ON CONFLICT (name) DO UPDATE SET about = ?3, checked_at = ?2`).bind(nameOf(accountId), now, JSON.stringify(all)).run();

/** What moved a holding since it was bought, by the journal's outside events. `sold`: trades outside Pentad, splits, and figures that the Owner accepted. `all`: with any other change that the broker listed. */
async function movedOutside(db: D1Database, { accountId, createdAt }: JournalOrder, names: readonly string[]): Promise<{ sold: bigint; all: bigint }> {
  const { results } = await db.prepare("SELECT kind, detail_json ->> 'change' AS change FROM external_events WHERE account_id = ? AND symbol IN (SELECT value FROM json_each(?)) AND julianday(created_at) >= julianday(?) AND kind <> 'order' AND detail_json ->> 'change' IS NOT NULL")
    .bind(accountId, JSON.stringify(names), createdAt).all<{ kind: string; change: string }>();
  const sum = (rows: typeof results): bigint => rows.reduce((n, e) => n + BigInt(e.change), 0n);
  return { sold: sum(results.filter(e => ['trade', 'split', 'accepted'].includes(e.kind))), all: sum(results) };
}

/**
 * The holdings that may have a new ticker. Without a strange share, or once a sale explains it, a name that is gone was sold, and the caller takes its
 * stop away. So it does when the account could sell short, or nobody knows: a stop left behind would then not be held back by the broker.
 */
export async function newTickers(round: Desk, accountId: string, positions: readonly BrokerPosition[], listed: ReadonlyMap<string, BrokerOrder> | null, bought: () => Promise<Holding[]>): Promise<Tickers> {
  const { db } = round, gone: Gone[] = [], moved = new Map<string, string>(), stretches: Stretches = {};
  const strange = await strangeShares(db, accountId, positions);
  if (!strange.length) { await keep(db, accountId, {}, round.now()); return { gone, moved }; }
  const missing = (await bought()).filter(h => h.entry.assetClass === 'us_equity' && !positions.some(p => p.symbol === h.entry.symbol && p.qty > 0n));
  if (!missing.length) { await keep(db, accountId, {}, round.now()); return { gone, moved }; }
  const known = JSON.parse(await db.prepare('SELECT about FROM signals WHERE name = ?').bind(nameOf(accountId)).first<string>('about') ?? '{}') as Stretches;
  const inARow = (id: string, at: string): Stretch | null => { const last = known[id]; return last && utcMillis(at) - utcMillis(last.last) <= SAME_STRETCH_MS ? last : null; };
  const isOpen = (o: JournalOrder): boolean => !ENDED.includes(o.status), openStop = (h: Holding): JournalOrder | undefined => h.sales.find(o => o.purpose === 'stop' && isOpen(o));
  // What protects comes first and has all the time of the round: from an account that could sell short, or that can't be read, the stop goes before anything is asked.
  const account = await orNull(round.broker.account());
  if (!account || !isSafe(account)) {
    // Not one that went out under the new ticker already: it covers shares that are held.
    const leftOver = (h: Holding): JournalOrder | undefined => h.sales.find(o => o.purpose === 'stop' && isOpen(o) && !positions.some(p => p.symbol === o.symbol && p.qty > 0n));
    for (const h of missing) { const order = leftOver(h); if (order) await follow(round, order, UNSAFE).catch((error: unknown) => { logError('stops', error, { order: order.id }); }); }
    for (const h of (await bought()).filter(b => missing.some(m => m.entry.id === b.entry.id))) {
      const stop = leftOver(h), { id, symbol } = h.entry;
      if (!stop) continue;
      // One that has sold, or never arrived, is not open, whatever the journal has heard.
      const found = await round.broker.getOrder(stop.clientOrderId).catch(() => undefined);
      if (found === null || (found && !isStillOpen(found.status))) continue;
      // Alpaca may take a moment to cancel. Still open in the next round, it is told.
      const at = round.now(), key = `${id}:open`, last = inARow(key, at);
      stretches[key] = { first: last?.first ?? at, last: at, told: last !== null };
      if (last) await notify(db, accountId, { kind: 'safety', category: 'trades', title: `${symbol}'s stop-loss could not be cancelled`, body: "The account no longer shows the share and may sell short. Pentad keeps trying. Cancel it in Alpaca's own app.", symbol, link: '/portfolio', key: `stop-open:${id}` }, at);
    }
  }
  const desk: Desk = { ...round, broker: inTime(round.broker, MOST_MS) };
  for (const { entry: { id, symbol } } of missing) {
    const now = async (): Promise<Holding | undefined> => (await bought()).find(h => h.entry.id === id);
    const before = await now(), stop = before && openStop(before);
    if (!before) continue;
    const to = await tickerNow(desk, before, positions.filter(p => strange.includes(p.symbol))), names = [symbol, ...before.sales.map(o => o.symbol), ...(to === null ? [] : [to])];
    const outside = await movedOutside(db, before.entry, names);
    if (before.qty + outside.sold <= 0n) continue; // explained, or accepted by the Owner: not asked about again
    // Pentad's own sale may have filled and not be in the list of trades yet: the order itself says so.
    let left = before.qty + outside.sold, isSure = true;
    for (const o of before.sales.filter(isOpen)) {
      const found = await desk.broker.getOrder(o.clientOrderId).catch(() => undefined);
      if (found === undefined) isSure = false;
      else if (found) left -= found.filledQty - o.filledQty;
    }
    // A list that can't be read says nothing: the stop then stays, and the Owner hears of it, as if no sale were in it.
    if (left <= 0n || await orNull(isSold(desk, before, names)) === true) continue;
    if (to !== null) {
      moved.set(to, symbol);
      // Told once one went out: after a split, for instance, none does yet, and that has a notice of its own.
      if (before.sales.some(o => o.purpose === 'stop' && o.symbol === to && o.status !== 'rejected')) await notify(db, accountId, { kind: 'safety', category: 'trades', title: `${symbol} has a new ticker: ${to}`, body: `Its stop-loss moved to the new ticker. Buying waits while ${to} is not on the list of names.`, symbol: to, link: '/portfolio', key: `ticker:${id}:moved:${to}` }, desk.now());
      continue;
    }
    // One that can't be read keeps no other name from being looked at.
    if (stop) await follow(desk, stop).catch(() => { isSure = false; });
    const after = await now();
    if (!after) continue; // it was this stop that sold it
    // Not told on a guess: a sale in the broker's own app may be listed a little late as well.
    const at = desk.now(), same = inARow(id, at), again = same?.told === true;
    const stretch: Stretch = stretches[id] = { first: same?.first ?? at, last: at, told: again };
    if (!isSure || utcMillis(at) - utcMillis(stretch.first) < PATIENCE_MS) { gone.push({ symbol, stands: null }); continue; }
    // It stands when the broker shows it. That the journal knows of no end is not enough: one may never have arrived.
    const open = openStop(after), stands = open ? listed && listed.has(open.clientOrderId) : false, newest = after.sales.filter(o => o.purpose === 'stop').at(-1);
    const key = (is: string): string => `ticker:${id}:${is}`;
    gone.push({ symbol, stands });
    if (stands !== null || !again) await notify(db, accountId, {
      kind: 'safety', category: 'trades', title: `${symbol} may have a new ticker`, symbol, link: '/portfolio', key: key(stands === null ? 'unread' : stands ? 'stands' : 'none'),
      body: `The account shows ${strange.join(', ')}. ${stands === null ? 'Its stop-loss could not be read' : stands ? 'Its stop-loss may not work any more, ends at the next close' : newest?.status === 'cancelled' && newest.note === UNSAFE ? 'Pentad cancelled its stop-loss, because the account may sell short' : 'It has no stop-loss'}, and Pentad places no new one. Look in Alpaca's own app.`,
    }, desk.now());
    stretch.told = true;
    // Two rounds running, as for every other difference (reconcile.ts), which by itself looks only every quarter of an hour. Not when the broker's list has moved the shares: then the two match.
    if (again && before.qty + outside.all > 0n) await turnOn(db, accountId, 'reconciliation', `The account does not match Pentad's records: ${[symbol, ...strange].join(', ')}.`, desk.now(), { about: [symbol, ...strange] });
  }
  await keep(db, accountId, stretches, desk.now());
  return { gone, moved };
}
