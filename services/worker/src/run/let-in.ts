// A list of names that waits for a person (ADR-019): the very first one, and the one after the ranking has changed. It is kept whole in
// R2 under a name made from what it holds. The word by hand carries that name, so what comes into force is what was read, and
// nothing is asked of a provider at that moment.
import trading from '../../../../config/trading.json';
import { sha256 } from '../storage/manifest.ts';
import { openMembers, rankedBy, saveUniverse, versionOf } from '../storage/universe.ts';
import type { Member, RankBy } from './universe.ts';

/** `replaces` is the version in force when it was made, or null for the first. */
export interface Waiting { londonDate: string; rankBy: RankBy; replaces: string | null; members: Member[] }

const NAME = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{16}$/, KEPT_DAYS = 3, DAY = 86_400_000;
const keyOf = (name: string): string => `lists/${name}.json`;
const hashOf = async (text: string): Promise<string> => (await sha256(text)).slice(0, 16);
const AGAIN = 'build again and read it', OVERTAKEN = 'another list has come into force since';

/** Gives its name. The same list on the same day has the same one. */
export async function keepWaiting(bucket: R2Bucket, waiting: Waiting): Promise<string> {
  const text = JSON.stringify(waiting), name = `${waiting.londonDate}-${await hashOf(text)}`;
  await bucket.put(keyOf(name), text, { httpMetadata: { contentType: 'application/json' } });
  return name;
}

export type LetIn = { outcome: 'saved'; version: string; members: number } | { outcome: 'refused'; reason: string };
/** Exactly the list of that name comes into force, or nothing changes. `accountId` is whose watchlist the first one fills (ENG-012). */
export async function letIn({ db, bucket, name, londonDate, now, accountId }: { db: D1Database; bucket: R2Bucket; name: string; londonDate: string; now: string; accountId: string }): Promise<LetIn> {
  const no = (reason: string): LetIn => ({ outcome: 'refused', reason: `${reason}: ${AGAIN}` });
  const text = NAME.test(name) ? await (await bucket.get(keyOf(name)))?.text() : undefined;
  if (text === undefined) return no('there is no list of that name');
  // Before it is read at all: what was damaged may be no list any more.
  if (await hashOf(text) !== name.slice(11)) return no('the list is not what it was when it was read');
  const waiting = JSON.parse(text) as Waiting;
  if (Date.parse(londonDate) - Date.parse(name.slice(0, 10)) > KEPT_DAYS * DAY) return no(`the list is older than ${KEPT_DAYS} days`);
  const inForce = (await openMembers(db))[0]?.version ?? null;
  // Tried again after it was cut off, it finds its own work done.
  if (inForce !== waiting.replaces && inForce !== await versionOf(londonDate, waiting.members, waiting.rankBy)) return no(OVERTAKEN);
  const { version } = await saveUniverse(db, londonDate, waiting.members, now, waiting.rankBy, { accountId, slots: trading.watchlist.WATCHLIST_SLOTS }, waiting.replaces);
  // Of two words at the same moment one list comes in, and the other word hears so.
  if ((await openMembers(db))[0]?.version !== version) return no(OVERTAKEN);
  return { outcome: 'saved', version, members: waiting.members.length };
}
/** Whether a list that would replace so many names is one a person may let in: the ranking is another one than that of the list in force. */
export const mayWait = (inForce: string | null, rankBy: RankBy): boolean => inForce === null || rankedBy(inForce) !== rankBy;
