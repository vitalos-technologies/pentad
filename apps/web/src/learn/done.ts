// Which lessons were finished. On this phone only, as with Help (APP-291).
import { put } from '../storage.ts';
import { LESSONS } from './paths.ts';
import { learning } from './remind.ts';

const KEY = 'pentad:learned';
const known = new Set(LESSONS.map(([, l]) => l.id));
export const doneOnes = (): ReadonlySet<string> => {
  try { const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return new Set(Array.isArray(all) ? all.filter((x): x is string => typeof x === 'string' && known.has(x)) : []); } catch { return new Set(); }
};
export const markDone = (id: string): void => { learning(); try { put(KEY, JSON.stringify([...new Set([...doneOnes(), id])])); } catch { /* a phone that refuses storage lights no blade */ } };
