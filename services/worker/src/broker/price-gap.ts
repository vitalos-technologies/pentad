// A holding that Pentad has had no price for (RSK-031): its own check of the price cannot act meanwhile, so the Owner hears of it.
import { formatDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import type { BrokerPosition } from './broker.ts';
import { fromNewYork } from '../providers/zones.ts';
import { notify } from './notify.ts';
import { FRESH_MS, type Desk, type Quote } from './state.ts';

/** So long without a price while the name trades. */
const GAP_MS = 10 * 60_000;
/** What this very round saw of its stop-loss at the broker: all of the holding is covered, or only so much of it, or none is there, or nobody can say. */
export type Seen = 'stands' | 'none' | 'unknown' | { covers: bigint };
export interface Watched { held: Pick<BrokerPosition, 'symbol' | 'assetClass' | 'qty'>; stop: Seen }
/** Since when each name has had none, and the day it was last told. Kept in one row of `signals`, which is no journal. */
type Gaps = Record<string, { since: string | null; told: string | null }>;

/** Every round, after the stops. It says so once a day for each name, and names that go together are told together. */
export async function tellOfGaps(desk: Desk, accountId: string, watched: readonly Watched[], quotes: ReadonlyMap<string, Quote> | null): Promise<void> {
  const now = desk.now(), day = now.slice(0, 10), name = `price_gaps:${accountId}`;
  const text = await desk.db.prepare('SELECT about FROM signals WHERE name = ?').bind(name).first<string>('about'), known = JSON.parse(text ?? '{}') as Gaps;
  const without = watched.filter(w => { const last = quotes?.get(w.held.symbol); return !last || utcMillis(now) - utcMillis(last.at) > FRESH_MS; });
  // Only the time while a name trades counts, and a share's begins anew with each session. Not known whether it trades: nothing is changed.
  const clock = without.some(w => w.held.assetClass === 'us_equity') ? await desk.broker.clock() : null, opened = clock ? utcMillis(fromNewYork(clock.nextClose.slice(0, 10), '09:30')) : 0;
  const missing = without.filter(w => w.held.assetClass === 'crypto' || clock?.isOpen);

  const gaps: Gaps = Object.fromEntries(Object.entries(known).filter(([, g]) => g.told === day).map(([symbol, g]) => [symbol, { since: null, told: g.told }]));
  // Also when no round ran overnight.
  const earlier = (symbol: string, coin: boolean): string | null => { const since = known[symbol]?.since ?? null; return since !== null && (coin || utcMillis(since) >= opened) ? since : null; };
  for (const { held: { symbol, assetClass } } of missing) gaps[symbol] = { since: earlier(symbol, assetClass === 'crypto') ?? now, told: gaps[symbol]?.told ?? null };
  const due = missing.filter(w => { const g = gaps[w.held.symbol]!; return g.told === null && utcMillis(now) - utcMillis(g.since!) >= GAP_MS; });
  if (due.length) {
    const names = due.map(w => w.held.symbol).sort(), one = names.length === 1, saw = (stop: Seen): string => due.filter(w => w.stop === stop).map(w => w.held.symbol).sort().join(', ');
    const none = saw('none'), unknown = saw('unknown');
    const stops = [
      due.every(w => w.stop === 'stands') && (one ? 'Its stop-loss at Alpaca stands.' : 'Their stop-losses at Alpaca stand.'),
      none && `No stop-loss is working at Alpaca for ${none}.`,
      ...due.map(({ held, stop }) => typeof stop === 'object' && `At Alpaca a stop-loss covers only ${formatDecimal(stop.covers)} of ${formatDecimal(held.qty)} ${held.symbol}.`),
      unknown && `The stop-loss of ${unknown} could not be checked.`,
      due.some(w => w.stop !== 'stands') && "Look in Alpaca's own app.",
    ].filter(Boolean).join(' ');
    await notify(desk.db, accountId, {
      kind: 'safety', category: 'trades', title: `Pentad has no fresh price for ${one ? names[0]! : `${names.length} holdings`}`, body: one ? stops : `${names.join(', ')}. ${stops}`, symbol: one ? names[0]! : null, link: '/portfolio', key: `no-price:${day}:${names.join(',')}`,
    }, now);
    for (const symbol of names) gaps[symbol]!.told = day;
  }
  const next = JSON.stringify(gaps);
  if (next === (text ?? '{}')) return;
  await desk.db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) VALUES (?1, ?2, ?3, ?4, ?3)
    ON CONFLICT (name) DO UPDATE SET since = CASE WHEN state = ?2 THEN since ELSE ?3 END, state = ?2, about = ?4, checked_at = ?3`).bind(name, missing.length ? 'bad' : 'ok', now, next).run();
}
