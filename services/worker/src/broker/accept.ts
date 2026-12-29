// The Owner takes Alpaca's figures over (docs/45-broker-spec.md, BRK-034): when something small never gets explained, trading would stop
// again within two minutes of every Resume. Only with his passkey, for exactly the figures he was shown, and written down.
import { parseDecimal } from '@pentad/core/decimal';
import { utcMillis } from '@pentad/core/indicators';
import { termsHash } from '@pentad/core/passkey';
import type { Difference } from '@pentad/shared/schemas';
import { insertIf, journalJson, newId, type Row } from './ledger.ts';
import { lastRound } from './reconcile.ts';

/** Older figures are not offered: the account may have moved on. */
const FRESH_MS = 2 * 60_000;

export interface Shown { comparedAt: string | null; differences: Difference[]; canAccept: boolean; /** The newest outside event that these figures know of. */ events: number }

/** What the last comparison that finished found, from the journal. It may be accepted once two rounds in a row have found all of it, while the last one went through and is fresh, and until anything explains a part of it. */
export async function differencesNow(db: D1Database, accountId: string, now: string): Promise<Shown> {
  const { at, note } = await lastRound(db, accountId), account = note?.account;
  if (!account) return { comparedAt: null, differences: [], canAccept: false, events: 0 };
  const isLast = at !== null && utcMillis(at) - utcMillis(account.at) < 1_000 && utcMillis(now) - utcMillis(account.at) < FRESH_MS;
  const { since, taken } = (await db.prepare("SELECT COUNT(*) AS since, COALESCE(MAX(kind = 'accepted' AND account_id = ?1), 0) AS taken FROM external_events WHERE rowid > ?2").bind(accountId, account.events).first<{ since: number; taken: number }>())!;
  if (taken) return { comparedAt: account.at, differences: [], canAccept: false, events: account.events }; // taken over already: the next round compares again
  return { comparedAt: account.at, differences: account.figures, canAccept: since === 0 && isLast && account.whole && account.figures.length > 0, events: account.events };
}

export const aboutFigures = async (differences: readonly Difference[]): Promise<{ purpose: 'accept'; termsHash: string }> => ({ purpose: 'accept', termsHash: await termsHash([sameWords(differences)]) });
/** One text for the same figures, whatever the order of an object's fields. */
const sameWords = (differences: readonly Difference[]): string => JSON.stringify(differences.map(d => (d.kind === 'cash' ? ['cash', d.alpaca_cents, d.pentad_cents] : [d.symbol, d.alpaca_qty, d.pentad_qty])));
export const areThese = (a: readonly Difference[], b: readonly Difference[]): boolean => sameWords(a) === sameWords(b);

/**
 * Writes the gaps down as outside events, so that from now on Pentad's records add up to what Alpaca has. The gap is what is taken over, not
 * the total, so an order that fills meanwhile changes nothing. False when something was explained since the figures were
 * made: then the same gap would count twice.
 */
export async function acceptFigures(db: D1Database, accountId: string, shown: Shown, use: Row, now: string): Promise<boolean> {
  const proved = 'EXISTS (SELECT 1 FROM passkey_uses WHERE id = ?)';
  const [first] = await db.batch([
    insertIf(db, 'passkey_uses', use, 'COALESCE((SELECT MAX(rowid) FROM external_events), 0) = ?', shown.events),
    ...shown.differences.map((d, i) => insertIf(db, 'external_events', {
      id: `${accountId}:accepted-${use.id}-${i}`, account_id: accountId, kind: 'accepted', symbol: d.kind === 'cash' ? null : d.symbol, amount_cents: d.kind === 'cash' ? d.alpaca_cents - d.pentad_cents : null,
      detail_json: journalJson({ activity: 'accepted', change: d.kind === 'cash' ? null : parseDecimal(d.alpaca_qty) - parseDecimal(d.pentad_qty) }), broker_time: null, created_at: now,
    }, proved, use.id)),
    insertIf(db, 'owner_actions', { id: newId(now), account_id: accountId, action: 'accept_account', subject_kind: 'account', subject_id: null, shown_json: journalJson({ comparedAt: shown.comparedAt, differences: shown.differences }), created_at: now }, proved, use.id),
  ]);
  return first!.meta.changes === 1;
}
