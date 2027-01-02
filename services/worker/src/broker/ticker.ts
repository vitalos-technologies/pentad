// A share that Pentad bought and the account no longer shows, while a name stands there that Pentad never bought: its company may have a new
// ticker (RSK-033). Is it the same share by Alpaca's own id, and the same number of them, its stop-loss moves to the new ticker (stops.ts).
// Otherwise its stop-loss is not taken away, and the Owner is told what it is still worth. A coin changes no ticker.
import type { BrokerPosition } from './broker.ts';
import { ENDED, type JournalOrder } from './ledger.ts';
import { notify } from './notify.ts';
import { isSafe, orNull, type Desk } from './state.ts';
import { turnOn } from './switch.ts';
import { follow } from './watch.ts';

interface Holding { entry: JournalOrder; sales: readonly JournalOrder[]; qty: bigint }
export interface Gone { symbol: string; /** Whether its stop-loss still stands at the broker. */ stands: boolean }
/** `moved`: the ticker of today, and the one it was bought under. */
export interface Tickers { gone: Gone[]; moved: Map<string, string> }

/** Shares in the account that no order of Pentad's ever asked for. */
async function strangeShares(db: D1Database, accountId: string, positions: readonly BrokerPosition[]): Promise<string[]> {
  const shares = positions.filter(p => p.assetClass === 'us_equity' && p.qty > 0n).map(p => p.symbol);
  if (!shares.length) return [];
  return (await db.prepare(`SELECT value AS symbol FROM json_each(?2) WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.account_id = ?1 AND o.symbol = value AND o.purpose = 'entry') ORDER BY value`)
    .bind(accountId, JSON.stringify(shares)).all<{ symbol: string }>()).results.map(r => r.symbol);
}

/** Whether the broker's own list of trades sells all that was bought since, by whoever. After a change of ticker alone it doesn't. Asked there and then: the journal hears of a sale in the broker's own app up to a quarter of an hour later. */
const isSold = async (desk: Desk, { entry, sales }: Holding, to: string | null): Promise<boolean> => {
  const names = [entry.symbol, to, ...sales.map(o => o.symbol)];
  const fills = (await desk.broker.activities(entry.createdAt)).filter(a => a.kind === 'fill' && names.includes(a.symbol) && a.qty !== null);
  // A list without even the buy, as when it is kept under the new ticker alone, says nothing of a sale.
  return fills.some(a => a.side === 'buy') && fills.reduce((left, a) => (a.side === 'sell' ? left - a.qty! : left + a.qty!), 0n) <= 0n;
};

/** The ticker that these very shares go by now, or null when nothing proves one: the broker's id of the share is the one on our own buy, and as many are held as were bought. Proven once, its stop under that ticker says so. */
async function tickerNow(desk: Desk, { entry, sales, qty }: Holding, strange: readonly BrokerPosition[]): Promise<string | null> {
  const known = strange.find(p => sales.some(o => o.purpose === 'stop' && o.symbol === p.symbol));
  if (known) return known.symbol;
  const id = (await orNull(desk.broker.getOrder(entry.clientOrderId)))?.assetId;
  return id ? strange.find(p => p.assetId === id && p.qty === qty)?.symbol ?? null : null;
}

/**
 * The holdings that may have a new ticker. Without a strange share, or once a sale explains it, a name that is gone was sold, and the caller takes its
 * stop away. So it does when the account could sell short, or nobody knows: a stop left behind would then not be held back by the broker.
 */
export async function newTickers(desk: Desk, accountId: string, positions: readonly BrokerPosition[], bought: () => Promise<Holding[]>): Promise<Tickers> {
  const strange = await strangeShares(desk.db, accountId, positions);
  const gone: Gone[] = [], moved = new Map<string, string>();
  if (!strange.length) return { gone, moved };
  const missing = (await bought()).filter(h => h.entry.assetClass === 'us_equity' && !positions.some(p => p.symbol === h.entry.symbol && p.qty > 0n));
  if (!missing.length) return { gone, moved };
  const account = await orNull(desk.broker.account()), safe = account !== null && isSafe(account);
  for (const holding of missing) {
    const { entry: { id, symbol } } = holding, to = await tickerNow(desk, holding, positions.filter(p => strange.includes(p.symbol)));
    const now = async (): Promise<Holding | undefined> => (await bought()).find(h => h.entry.id === id);
    const isOpen = (h: Holding): JournalOrder | undefined => h.sales.find(o => o.purpose === 'stop' && !ENDED.includes(o.status));
    const before = await now(), stop = before && isOpen(before);
    // A list that can't be read says nothing: the stop then stays, and the Owner hears of it, as if no sale were in it. An account that is not safe goes before that.
    if (!before || await orNull(isSold(desk, before, to)) === true) continue;
    if (to !== null) {
      moved.set(to, symbol);
      await notify(desk.db, accountId, { kind: 'safety', category: 'trades', title: `${symbol} has a new ticker: ${to}`, body: 'Pentad places its stop-loss under the new ticker, at the same price.', symbol: to, link: '/portfolio', key: `ticker:${id}:moved:${to}` }, desk.now());
      continue;
    }
    if (stop) await follow(desk, stop, safe ? null : 'the account may sell short');
    const after = await now();
    if (!after) continue; // it was this stop that sold it
    const stands = isOpen(after) !== undefined, key = (is: string): string => `ticker:${id}:${is}`;
    const again = await desk.db.prepare('SELECT 1 AS told FROM notifications WHERE dedupe_key IN (?, ?)').bind(`${accountId}:${key('stands')}`, `${accountId}:${key('none')}`).first('told') !== null;
    gone.push({ symbol, stands });
    await notify(desk.db, accountId, {
      kind: 'safety', category: 'trades', title: `${symbol} may have a new ticker`, symbol, link: '/portfolio', key: key(stands ? 'stands' : 'none'),
      body: `The account shows ${strange.join(', ')}. ${stands ? 'Its stop-loss may not work any more, ends at the next close' : stop && !safe ? 'Pentad cancelled its stop-loss, because the account may sell short' : 'It has no stop-loss'}, and Pentad places no new one. Look in Alpaca's own app.`,
    }, desk.now());
    // Two rounds running, as for every other difference (reconcile.ts), which by itself looks only every quarter of an hour.
    if (again) await turnOn(desk.db, accountId, 'reconciliation', `The account does not match Pentad's records: ${[symbol, ...strange].join(', ')}.`, desk.now(), { about: [symbol, ...strange] });
  }
  return { gone, moved };
}
