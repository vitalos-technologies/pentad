// The kill switch (RSK-020 to RSK-023). Turning it on needs the database and nothing else: the row is written first. From
// then on the gate blocks, and `watch` cancels every open order that is not a protective stop until each one is closed.
import { expireProposals, journalJson, newId, writeIf } from './ledger.ts';
import { notify } from './notify.ts';

/** The words the app shows a sentence for. */
export type SwitchCause = 'owner' | 'reconciliation' | 'broker' | 'overspend' | 'no_stop';
const NOW = "COALESCE((SELECT state FROM v_switch_state WHERE account_id = ?), 'off')";

const ownerAction = (db: D1Database, accountId: string, action: string, now: string): Promise<boolean> =>
  writeIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action, subject_kind: 'switch', subject_id: null, shown_json: journalJson({}), created_at: now }, '1 = 1');

/**
 * The row comes first and depends on nothing. A stop by the Owner is always an event of its own, also when trading was
 * stopped already, so that a slow "off" for the stop before it can no longer end anything. True when a row was written.
 */
export async function turnOn(db: D1Database, accountId: string, cause: SwitchCause, detail: string, now: string): Promise<boolean> {
  const id = newId(now), row = { id, account_id: accountId, state: 'on', cause, detail, created_at: now };
  const written = cause === 'owner' ? await writeIf(db, 'switch_events', row, '1 = 1') : await writeIf(db, 'switch_events', row, `${NOW} <> 'on'`, accountId);
  // Trading is stopped now. What follows only tidies up: the gate blocks waiting proposals all the same.
  try {
    if (cause === 'owner') await ownerAction(db, accountId, 'switch_on', now);
    else if (written) await notify(db, accountId, { kind: 'safety', category: 'trades', title: 'Trading stopped', body: detail, symbol: null, link: '/agents', key: `switch:${id}` }, now);
    const waiting = await expireProposals(db, accountId, now, { note: 'trading was stopped' });
    if (waiting.length) await db.batch(waiting);
  } catch (error) {
    console.error(JSON.stringify({ at: 'switch', error: error instanceof Error ? error.name : 'unknown' }));
  }
  return written;
}
