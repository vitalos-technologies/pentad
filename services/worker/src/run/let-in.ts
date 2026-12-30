// A list of names that waits for a person (ADR-019): the very first one, and the one after the ranking has changed. It is kept whole in
// R2 under a name made from what it holds. The word by hand carries that name, so what comes into force is what was read, and
// nothing is asked of a provider at that moment.
import trading from '../../../../config/trading.json';
import { sha256 } from '../storage/manifest.ts';
import type { Notice } from '../storage/notify.ts';
import { openMembers, rankedBy, saveUniverse, versionOf } from '../storage/universe.ts';
import type { Dropped, Member, RankBy } from './universe.ts';

/** `replaces` is the version in force when it was made, or null for the first. */
export interface Waiting { londonDate: string; rankBy: RankBy; replaces: string | null; members: Member[]; /** Who was left out and why, for the screen. */ dropped?: Dropped[] }

const NAME = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{16}$/, KEPT_DAYS = 3, DAY = 86_400_000;
const keyOf = (name: string): string => `lists/${name}.json`;
const hashOf = async (text: string): Promise<string> => (await sha256(text)).slice(0, 16);
const AGAIN = 'build again and read it', OVERTAKEN = 'another list has come into force since';

export const tooOld = (name: string, londonDate: string): boolean => Date.parse(londonDate) - Date.parse(name.slice(0, 10)) > KEPT_DAYS * DAY;
/** How far back a list is looked for. One older than KEPT_DAYS is still shown, so that it can be built again. */
const LOOK_DAYS = 60;
/**
 * The one list that may be let in: the newest that was kept, whole, and made after the list in force. An older one never steps in for
 * it. Null when none waits.
 */
export async function newestWaiting(db: D1Database, bucket: R2Bucket, londonDate: string): Promise<{ name: string; waiting: Waiting } | null> {
  const from = new Date(Date.parse(londonDate) - LOOK_DAYS * DAY).toISOString().slice(0, 10);
  const { objects } = await bucket.list({ prefix: 'lists/', startAfter: `lists/${from}` });
  const newest = objects.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())[0];
  const name = newest?.key.slice(6, -5), text = newest && await (await bucket.get(newest.key))?.text();
  if (!name || !NAME.test(name) || text === undefined || await hashOf(text) !== name.slice(11)) return null;
  const waiting = JSON.parse(text) as Waiting;
  return ((await openMembers(db))[0]?.version ?? null) === waiting.replaces ? { name, waiting } : null;
}

/** Gives its name. The same list on the same day has the same one. */
export async function keepWaiting(bucket: R2Bucket, waiting: Waiting): Promise<string> {
  const text = JSON.stringify(waiting), name = `${waiting.londonDate}-${await hashOf(text)}`;
  await bucket.put(keyOf(name), text, { httpMetadata: { contentType: 'application/json' } });
  return name;
}

export type LetIn = { outcome: 'saved'; version: string; members: number; /** Rows added. None when it was in force already. */ added: number } | { outcome: 'refused'; reason: string };
/** Exactly the list of that name comes into force, or nothing changes. `accountId` is whose watchlist the first one fills (ENG-012). */
export async function letIn({ db, bucket, name, londonDate, now, accountId, also }: { db: D1Database; bucket: R2Bucket; name: string; londonDate: string; now: string; accountId: string; /** What is to be written with it, or not at all. */ also?: (version: string) => D1PreparedStatement[] }): Promise<LetIn> {
  const no = (reason: string): LetIn => ({ outcome: 'refused', reason: `${reason}: ${AGAIN}` });
  const text = NAME.test(name) ? await (await bucket.get(keyOf(name)))?.text() : undefined;
  if (text === undefined) return no('there is no list of that name');
  // Before it is read at all: what was damaged may be no list any more.
  if (await hashOf(text) !== name.slice(11)) return no('the list is not what it was when it was read');
  const waiting = JSON.parse(text) as Waiting;
  if (tooOld(name, londonDate)) return no(`the list is older than ${KEPT_DAYS} days`);
  const inForce = (await openMembers(db))[0]?.version ?? null;
  // Tried again after it was cut off, it finds its own work done.
  const own = await versionOf(londonDate, waiting.members, waiting.rankBy);
  if (inForce !== waiting.replaces && inForce !== own) return no(OVERTAKEN);
  const { version, added } = await saveUniverse(db, londonDate, waiting.members, now, waiting.rankBy, { accountId, slots: trading.watchlist.WATCHLIST_SLOTS }, waiting.replaces, also?.(own));
  // Of two words at the same moment one list comes in, and the other word hears so.
  if ((await openMembers(db))[0]?.version !== version) return no(OVERTAKEN);
  return { outcome: 'saved', version, members: waiting.members.length, added };
}
/** Whether a list that would replace so many names is one a person may let in: the ranking is another one than that of the list in force. */
export const mayWait = (inForce: string | null, rankBy: RankBy): boolean => inForce === null || rankedBy(inForce) !== rankBy;

/** A build that was asked for in the app has an id that begins like this. */
export const ASKED = 'universe-asked-';
const dayInWords = (date: string): string => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
/** The word that another list is in force. `byTap`: somebody asked for it in the app, so it goes to every phone in any case, for the Owner to see a tap that was not theirs. */
export function newListNotice({ accountId, version, builtOn, came, went, held, byTap }: { accountId: string; version: string; builtOn: string; came: number; went: number; held: number; byTap: boolean }): Notice {
  return {
    accountId, kind: byTap ? 'list_let_in' : 'list_renewed', category: 'research', title: 'A new list of names is in use', link: '/agents', dedupeKey: `let-in:${accountId}:${version}`,
    body: `The list built on ${dayInWords(builtOn)}: ${came} in, ${went} out${held ? `, ${held} of them held` : ''}.${byTap ? ' Not you? Open Pentad and stop all trading.' : ''}`,
  };
}
