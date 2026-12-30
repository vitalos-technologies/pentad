// The kill switch (RSK-020 to RSK-023). Turning it on needs the database and nothing else: the row is written first. From
// then on the gate blocks, and `watch` cancels every open order that is not a protective stop until each one is closed.
import { utcMillis } from '@pentad/core/indicators';
import { expireProposals, insertIf, journalJson, newId, writeIf, type Row } from './ledger.ts';
import { notify } from './notify.ts';
import { logError } from '../log.ts';

/** The words the app shows a sentence for. */
export type SwitchCause = 'owner' | 'reconciliation' | 'broker' | 'overspend' | 'no_stop' | 'journal';
const NOW = "COALESCE((SELECT state FROM v_switch_state WHERE account_id = ?), 'off')";

/** What the screen shows of the switch (JRN-005): whether trading is stopped, and if so why and since when. */
interface Stood { state: string; cause: string; at: string }
const shownOf = (e: Stood | null): string => journalJson(e?.state === 'on' ? { stopped: true, cause: e.cause, since: e.at } : { stopped: false });

const DEVICES = 'the devices at the end of Notifications.', SAME_PRESS_MS = 60_000;
/** Told once to every device, the one that pressed too: it may not have been the Owner. The switch has turned by now, and nothing here can turn it back. */
const tellAll = (db: D1Database, accountId: string, title: string, body: string, key: string, now: string): Promise<void> =>
  notify(db, accountId, { kind: 'device', category: 'trades', title, body, symbol: null, link: '/notifications', key }, now).catch((error: unknown) => { logError('switch', error); });

/**
 * The row comes first and depends on nothing. A stop by the Owner's word is always an event of its own, also when trading was
 * stopped already, so that a slow "off" for the stop before it can no longer end anything. True when a row was written. `about` names
 * what it is about, for telling the same thing once.
 */
export async function turnOn(db: D1Database, accountId: string, cause: SwitchCause, detail: string, now: string, { hisWord = cause === 'owner', about }: { hisWord?: boolean; about?: readonly string[] } = {}): Promise<boolean> {
  const id = newId(now), row = { id, account_id: accountId, state: 'on', cause, detail, created_at: now };
  const written = hisWord ? await writeIf(db, 'switch_events', row, '1 = 1') : await writeIf(db, 'switch_events', row, `${NOW} <> 'on'`, accountId);
  // Trading is stopped now. What follows only tidies up: the gate blocks waiting proposals all the same. Each step stands by itself, and
  // telling comes last: nothing else that fails keeps a proposal waiting. One that cannot expire now does so before a Resume (RSK-020).
  const tidy = (step: () => Promise<unknown>): Promise<unknown> => step().catch((error: unknown) => { logError('switch', error); });
  await tidy(async () => {
    const waiting = await expireProposals(db, accountId, now, { note: 'trading was stopped' });
    if (waiting.length) await db.batch(waiting);
  });
  if (cause !== 'owner') {
    await tidy(() => tellWhy(db, accountId, cause, detail, about ?? [hisWord ? id : detail], written, now));
    return written;
  }
  let before: Stood | null = null;
  await tidy(async () => {
    // As it stood just before: his Stop may come while something else had stopped trading already.
    before = await db.prepare('SELECT state, cause, created_at AS at FROM switch_events WHERE account_id = ? AND rowid < (SELECT rowid FROM switch_events WHERE id = ?) ORDER BY rowid DESC LIMIT 1').bind(accountId, id).first<Stood>();
    await writeIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: 'switch_on', subject_kind: 'switch', subject_id: id, shown_json: shownOf(before), created_at: now }, '1 = 1');
  });
  const held = before as Stood | null, pressedAgain = held?.state === 'on' && held.cause === 'owner' && utcMillis(now) - utcMillis(held.at) < SAME_PRESS_MS;
  if (!pressedAgain) await tellAll(db, accountId, 'Trading stopped', `You pressed Stop all trading. Not you? Look at ${DEVICES}`, `switch:${id}`, now);
  return written;
}

/**
 * Tells why trading stopped, or what else was found while it was stopped already: once for each thing between one Resume and the next, and
 * not in every round that finds it again.
 */
async function tellWhy(db: D1Database, accountId: string, cause: SwitchCause, detail: string, about: readonly string[], stopped: boolean, now: string): Promise<void> {
  if (!stopped && cause === 'journal') return; // the watchdog tells that itself (ops/watchdog.ts)
  const since = await db.prepare("SELECT id FROM switch_events WHERE account_id = ? AND state = 'off' ORDER BY rowid DESC LIMIT 1").bind(accountId).first<string>('id') ?? 'the start';
  const start = `switch:${since}:${cause}:`, prefix = `${accountId}:${start}`;
  const { results } = await db.prepare('SELECT dedupe_key AS key FROM notifications WHERE account_id = ?1 AND substr(dedupe_key, 1, length(?2)) = ?2').bind(accountId, prefix).all<{ key: string }>();
  const told = new Set(results.flatMap(r => JSON.parse(r.key.slice(prefix.length)) as string[]));
  if (!stopped && about.every(a => told.has(a))) return;
  await notify(db, accountId, {
    kind: 'safety', category: 'trades', title: stopped ? 'Trading stopped' : 'There is something else to look at', body: stopped ? detail : `${detail} Trading was stopped already.`, symbol: null, link: '/agents', key: start + JSON.stringify([...about].sort()),
  }, now);
}

/**
 * Only the Owner's own route calls this (RSK-023). `ends` is the stop his screen showed: when there has been a newer one
 * since, nothing changes and this is false. `use` uses up the passkey's proof for ending that stop, in the same write
 * (ADR-018, section 1, point 8); the database refuses an "off" without one.
 */
export async function turnOff(db: D1Database, accountId: string, ends: string, use: Row, now: string): Promise<boolean> {
  const proved = 'EXISTS (SELECT 1 FROM passkey_uses WHERE id = ?)', stop = await db.prepare('SELECT state, cause, created_at AS at FROM switch_events WHERE id = ? AND account_id = ?').bind(ends, accountId).first<Stood>();
  // What was made before the stop and could not expire then does so here, before trading is on again. When that fails nothing changes, and the Owner can press Resume once more.
  if (stop && (await switchState(db, accountId)).event === ends) {
    const waiting = await expireProposals(db, accountId, now, { madeBy: stop.at, note: 'trading was stopped' });
    if (waiting.length) await db.batch(waiting);
  }
  const [, off] = await db.batch([
    insertIf(db, 'passkey_uses', use, "EXISTS (SELECT 1 FROM switch_events WHERE id = ? AND state = 'on' AND rowid = (SELECT MAX(rowid) FROM switch_events WHERE account_id = ?))", ends, accountId),
    insertIf(db, 'switch_events', { id: newId(now), account_id: accountId, state: 'off', cause: 'owner', detail: null, created_at: now }, proved, use.id),
    insertIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: 'switch_off', subject_kind: 'switch', subject_id: ends, shown_json: shownOf(stop), created_at: now }, proved, use.id),
  ]);
  if (off!.meta.changes !== 1) return false;
  await tellAll(db, accountId, 'Trading is on again', `You pressed Resume with your passkey. Not you? Press Stop all trading, then look at ${DEVICES}`, `resumed:${ends}`, now);
  return true;
}

export async function switchState(db: D1Database, accountId: string): Promise<{ on: boolean; event: string | null; cause: SwitchCause | null; at: string | null }> {
  const row = await db.prepare('SELECT id, state, cause, created_at AS at FROM switch_events WHERE account_id = ? ORDER BY rowid DESC LIMIT 1').bind(accountId).first<{ id: string; state: string; cause: SwitchCause; at: string }>();
  return row?.state === 'on' ? { on: true, event: row.id, cause: row.cause, at: row.at } : { on: false, event: null, cause: null, at: null };
}

/** RSK-022: two orders in a row turned down by the broker, or a buy that cost more than its maximum. Only what happened since the switch was last turned off counts. */
export async function tripwires(db: D1Database, accountId: string, now: string): Promise<void> {
  const off = await db.prepare("SELECT MAX(created_at) AS at FROM switch_events WHERE account_id = ? AND state = 'off'").bind(accountId).first<string>('at') ?? '';
  const { results: last } = await db.prepare(`SELECT s.status, s.since, o.symbol, o.purpose FROM orders o JOIN v_order_status s ON s.order_id = o.id
    WHERE o.account_id = ? AND s.status IN ('accepted', 'partially_filled', 'filled', 'cancelled', 'expired', 'rejected') AND o.purpose <> 'external' ORDER BY o.rowid DESC LIMIT 2`).bind(accountId).all<{ status: string; since: string; symbol: string; purpose: string }>();
  if (last.length === 2 && last.every(o => o.status === 'rejected' && o.since > off)) {
    // The same holding's protection twice: after a Resume it would be turned down again, so the way out is said.
    const [a, b] = last, one = a!.purpose === 'stop' && b!.purpose === 'stop' && a!.symbol === b!.symbol ? a!.symbol : null;
    await turnOn(db, accountId, 'broker', one === null ? 'The broker turned down two orders in a row.' : `Alpaca turned down the stop-loss of ${one} twice. Sell it in Alpaca's own app, then press Resume.`, now);
  }
  const dear = await db.prepare(`SELECT o.symbol FROM orders o JOIN fills f ON f.order_id = o.id WHERE o.account_id = ? AND o.purpose = 'entry' AND o.created_at > ?
    GROUP BY o.id HAVING SUM(f.amount_cents) > o.max_cost_cents LIMIT 1`).bind(accountId, off).first<string>('symbol');
  if (dear !== null) await turnOn(db, accountId, 'overspend', `${dear} cost more than the maximum you approved.`, now);
}
