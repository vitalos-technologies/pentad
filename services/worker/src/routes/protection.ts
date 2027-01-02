// Screen 38: every holding beside the stop-loss that Alpaca shows and the one that the software watches (APP-238). It places, moves and
// cancels nothing. The journal's word that a stop rests counts for nothing here: only what Alpaca showed in this read does.
import type { Context } from 'hono';
import { formatDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { demoProtection } from '@pentad/shared/demo';
import type { Protected, Protection } from '@pentad/shared/schemas';
import type { BrokerPosition } from '../broker/broker.ts';
import { ENDED, loadOrders } from '../broker/ledger.ts';
import { FRESH_MS, covers, needsStop, once, orNull, type Desk } from '../broker/state.ts';
import { behind, coverOf } from '../broker/stops.ts';
import type { App, Env } from '../env.ts';
import { fromNewYork } from '../providers/zones.ts';
import { named, shownNames } from '../storage/names.ts';
import { LATE_MS } from './agents.ts';
import { accountOf } from './rows.ts';

const WORST_FIRST: readonly Protected['broker']['state'][] = ['none', 'unknown', 'part', 'selling', 'crumb', 'whole'];

async function readAll(desk: Desk, db: D1Database, account: string): Promise<Protected[] | null> {
  // The orders before the positions, as the round reads them: a stop that sells in between has then taken its position with it.
  const open = await orNull(desk.broker.openOrders()), read = await orNull(desk.broker.positions());
  if (!read) return null;
  const held = once(read, p => p.symbol).filter(p => p.qty > 0n);
  if (!held.length) return [];
  const [clock, alpaca, quotes, orders, names, goodAt] = await Promise.all([
    orNull(desk.broker.clock()), orNull(desk.broker.account()), orNull(desk.prices.latest(held.map(p => p.symbol))), loadOrders(db, 'o.account_id = ? AND o.mode = ?', account, desk.tradingMode), shownNames(db),
    db.prepare('SELECT good_at FROM broker_rounds WHERE account_id = ?').bind(account).first<string>('good_at'),
  ]);
  const now = desk.now(), since = (at: string): number => utcMillis(now) - utcMillis(at), isLate = goodAt === null || since(goodAt) > LATE_MS;
  // As the watch does it: a share's price from before today's opening may be from before a split.
  const opening = clock && utcMillis(fromNewYork(clock.nextClose.slice(0, 10), '09:30'));

  const one = async (p: BrokerPosition): Promise<Protected> => {
    const mine = behind(orders.filter(o => o.symbol === p.symbol)), stops = mine?.sales.filter(o => o.purpose === 'stop') ?? [], last = quotes?.get(p.symbol) ?? null, coin = p.assetClass === 'crypto';
    const seen = open && coverOf(p, open), 
      // By the gate's own rule: another sale, or one of a part, leaves the rest without a stop-loss. What is left of a coin below its step is in no order.
      isSelling = (): boolean => (mine?.sales ?? []).some(o => o.purpose === 'exit' && covers(open!.find(x => x.clientOrderId === o.clientOrderId), o, coin ? (p.qty * 99n) / 100n : p.qty));
    const isCrumb = async (): Promise<boolean> => coin && !needsStop(p, { quote: last, now, asset: await orNull(desk.broker.asset(p.symbol)), paid: mine?.entry.avgFillPrice ?? null });
    const isPriced = last !== null && since(last.at) <= FRESH_MS && (coin || utcMillis(last.at) >= opening!);
    const watch = (): Protected['watch']['state'] => {
      if (!mine) return 'not_ours';
      if (!alpaca?.canTrade) return alpaca ? 'blocked' : 'unknown';
      if (!coin && !clock) return 'unknown';
      if (!coin && !clock!.isOpen) return 'closed';
      return isLate ? 'late' : !ENDED.includes(mine.entry.status) ? 'buying' : isPriced ? 'on' : 'no_price';
    };
    const watched = stops.at(-1)?.stopPrice ?? null;
    return {
      name: named(names, p.symbol), qty: formatDecimal(p.qty), unit: coin ? 'units' : 'shares',
      broker: {
        state: !seen ? 'unknown' : seen.isWhole ? 'whole' : seen.covers > 0n ? 'part' : isSelling() ? 'selling' : await isCrumb() ? 'crumb' : 'none',
        covers: seen && formatDecimal(seen.covers), stop: seen?.stopPrice ? formatDecimal(seen.stopPrice) : null,
      },
      sent: open !== null && stops.some(o => !ENDED.includes(o.status) && !open.some(x => x.clientOrderId === o.clientOrderId)),
      watch: { state: watch(), stop: watched === null ? null : formatDecimal(watched), priced_at: last?.at ?? null },
    };
  };
  const all = await Promise.all(held.map(one));
  return all.sort((a, b) => WORST_FIRST.indexOf(a.broker.state) - WORST_FIRST.indexOf(b.broker.state) || (a.name.symbol < b.name.symbol ? -1 : 1));
}

export const protection = (deskFor: (env: Env) => Desk | null) => async (c: Context<App>): Promise<Response> => {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env;
  if (DATA_SOURCE === 'demo') return c.json(demoProtection(mode));
  const desk = deskFor(c.env), account = await accountOf(db);
  return c.json({ as_of: desk?.now() ?? new Date().toISOString(), mode, sample: false, connected: desk !== null, holdings: desk && (account === null ? [] : await readAll(desk, db, account)) } satisfies Protection);
};
