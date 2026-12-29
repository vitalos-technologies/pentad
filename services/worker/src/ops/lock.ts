// Does the lock on `journal/` in R2 hold against the Worker itself? Whoever may replace this code can write to its bucket, so the
// manifests there are under a lock that the provision script made. Every night the Worker tries to break it on a file made for that
// (docs/80-runbook.md, "The lock on the journal's files"). No manifest is ever touched here.
import type { Env } from '../env.ts';
import { LOCK_TEST } from '../storage/manifest.ts';

const TEXT = 'This file is here to be tried: nobody may change or delete it.\n', OTHER = 'The lock does not hold.\n';
/** R2's own code for "locked by the bucket's policy". Any other failure says nothing: R2 being down refuses a write as well. */
const LOCKED = 10069;

export interface Tried { holds: boolean | null; why: string }
type Got = 'locked' | 'went through' | `no clear answer${string}`;

async function attempt(work: () => Promise<unknown>): Promise<Got> {
  try {
    await work();
    return 'went through';
  } catch (error) {
    const { code, message } = error as { code?: unknown; message?: unknown };
    if (code === LOCKED || new RegExp(`\\b${LOCKED}\\b`).test(String(message))) return 'locked';
    // R2's number and nothing of its words, so that an answer this does not know can be looked up.
    const number = Number.isInteger(code) ? code as number : /\b1\d{4}\b/.exec(String(message))?.[0];
    return `no clear answer${number === undefined ? '' : ` (${number})`}`;
  }
}

/** `made`: an earlier night left the file here, so if it is gone, somebody could take it away. */
export async function tryLock({ RAW: bucket }: Pick<Env, 'RAW'>, made: boolean): Promise<Tried> {
  const read = async (): Promise<string | null> => (await bucket.get(LOCK_TEST))?.text() ?? null;
  /** Never over a file that is there. */
  const make = (): Promise<unknown> => bucket.put(LOCK_TEST, TEXT, { onlyIf: { etagDoesNotMatch: '*' } });
  try {
    let text = await read();
    if (text === null && made) return { holds: false, why: 'the file made for the test is gone' };
    if (text === null) { await make(); text = await read(); }
    if (text !== TEXT) return text === null ? { holds: null, why: 'the file for the test could not be made' } : { holds: false, why: 'the file made for the test was changed' };
    const over = await attempt(() => bucket.put(LOCK_TEST, OTHER)), gone = await attempt(() => bucket.delete(LOCK_TEST)), after = await read();
    const got = `overwriting: ${over}, deleting: ${gone}`;
    // Put back as it was, so that the next night can try again. Whether that works changes nothing of what was seen.
    if (after !== TEXT) { await (after === null ? make() : bucket.put(LOCK_TEST, TEXT)).catch(() => undefined); return { holds: false, why: got }; }
    return over === 'went through' || gone === 'went through' ? { holds: false, why: got } : { holds: over === 'locked' && gone === 'locked' ? true : null, why: got };
  } catch {
    return { holds: null, why: 'R2 did not answer' };
  }
}
