// A share's stop-loss ends when New York closes, and Pentad places the next one at once. When none has come to rest a quarter of an hour
// later, the Owner hears of it that same evening (ALR-013), and once more when they are in place again. What stops trading after ten minutes
// without one counts only while New York is open (RSK-030).
import { utcMillis } from '@pentad/core/indicators';
import type { BrokerClock } from './broker.ts';
import { notify } from './notify.ts';
import type { Desk } from './state.ts';

const TOLD_AFTER_MS = 15 * 60_000;
/** One share as this round found it. `bare` is the sentence why none is working, null when one rests, and undefined when this round cannot say. */
export interface ShareSeen { symbol: string; bare: string | null | undefined }
/** Since when each has had none while New York is closed, and what was told: the session it was before, and since when the first had none. So one that is gone again after "in place again" is told again. Kept in one row of `signals`, which is no journal. */
interface Night { since: Record<string, string>; told: string | null; /** The names that were told. */ names?: string[] }

export async function tellOfNight(desk: Desk, accountId: string, shares: readonly ShareSeen[], clock: BrokerClock): Promise<void> {
  const now = desk.now(), name = `stops_night:${accountId}`, text = await desk.db.prepare('SELECT about FROM signals WHERE name = ?').bind(name).first<string>('about');
  const known = JSON.parse(text ?? '{"since":{},"told":null}') as Night, session = clock.nextOpen.slice(0, 10);
  const bare = shares.filter((s): s is { symbol: string; bare: string } => typeof s.bare === 'string').sort((a, b) => (a.symbol < b.symbol ? -1 : 1)), names = bare.map(s => s.symbol);
  const unsure = shares.filter(s => s.bare === undefined).map(s => s.symbol);
  const night: Night = { since: clock.isOpen ? {} : Object.fromEntries([...names.map(s => [s, known.since[s] ?? now]), ...unsure.flatMap(s => (known.since[s] ? [[s, known.since[s]]] : []))] as [string, string][]), told: known.told, ...(known.names && { names: known.names }) };
  if (!clock.isOpen && !known.told?.startsWith(session) && names.some(s => utcMillis(now) - utcMillis(night.since[s]!) >= TOLD_AFTER_MS)) {
    const stretch = `${session}:${names.map(s => night.since[s]!).sort((a, b) => utcMillis(a) - utcMillis(b))[0]!}`, one = names.length === 1, why = new Set(bare.map(s => s.bare));
    await notify(desk.db, accountId, {
      kind: 'safety', category: 'trades', title: `${one ? `${names[0]!} has` : `${names.length} shares have`} no stop-loss for the next session`,
      body: `${one ? '' : `${names.join(', ')}. `}${why.size === 1 ? `${bare[0]!.bare} ` : ''}Pentad keeps trying until New York opens. To be safe, look in Alpaca's own app.`, symbol: one ? names[0]! : null, link: '/portfolio', key: `no-stop-night:${stretch}`,
    }, now);
    night.told = stretch; night.names = names;
  }
  if (known.told !== null && !bare.length && !unsure.length) {
    // Nothing is said when one of them is gone: sold, or under another name. Then it is not in place again.
    const back = known.names?.every(n => shares.some(s => s.symbol === n)) ?? shares.length > 0;
    if (back) await notify(desk.db, accountId, { kind: 'stops_back', category: 'trades', title: 'Stop-losses are in place again', body: 'Alpaca shows one for every share that needs one.', symbol: null, link: '/portfolio', key: `no-stop-night-over:${known.told}` }, now);
    night.told = null; delete night.names;
  }
  const next = JSON.stringify(night);
  if (next === (text ?? '{"since":{},"told":null}')) return;
  await desk.db.prepare(`INSERT INTO signals (name, state, since, about, checked_at) VALUES (?1, ?2, ?3, ?4, ?3)
    ON CONFLICT (name) DO UPDATE SET since = CASE WHEN state = ?2 THEN since ELSE ?3 END, state = ?2, about = ?4, checked_at = ?3`).bind(name, Object.keys(night.since).length ? 'bad' : 'ok', now, next).run();
}
