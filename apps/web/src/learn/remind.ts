// When Learn asks somebody back (APP-293). Code decides it from what this phone knows: which lessons are done, when it last asked, and how often
// that was left alone. Nothing of it leaves the phone.
import { put } from '../storage.ts';

const KEY = 'pentad:learn-ask', DAY = 86_400_000;
/** Days until it asks again, by how many times in a row nobody followed it. */
const WAIT = [3, 7, 14] as const;
export interface Asked { at: number; ignored: number; off: boolean }

const read = (): Asked | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Asked> | null;
    return v && Number.isFinite(v.at) && Number.isInteger(v.ignored) && v.ignored! >= 0 ? { at: v.at!, ignored: v.ignored!, off: v.off === true } : null;
  } catch { return null; }
};
const write = (a: Asked): void => { try { put(KEY, JSON.stringify(a)); } catch { /* a phone that refuses storage is never asked */ } };
/** A new phone is asked for the first time a day after its first look. */
const known = (now: number): Asked => { const a = read(); if (a) return a; const first = { at: now - (WAIT[0] - 1) * DAY, ignored: 0, off: false }; write(first); return first; };

export const due = (now = Date.now()): boolean => { const a = known(now); return !a.off && read() !== null && now - a.at >= WAIT[Math.min(a.ignored, WAIT.length - 1)]! * DAY; };
/** It counts as left alone from the moment it shows, so that an app that is closed on it counts too. */
export const asked = (now = Date.now()): void => { const a = known(now); write({ ...a, at: now, ignored: a.ignored + 1 }); };
/** A lesson was opened or finished: the count begins again, and nobody is asked for some days. */
export const learning = (now = Date.now()): void => write({ ...known(now), at: now, ignored: 0 });
export const reminds = (): boolean => read()?.off !== true;
export const setReminds = (on: boolean, now = Date.now()): void => write({ ...known(now), at: now, off: !on });
