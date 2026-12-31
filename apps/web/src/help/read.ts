// What of the help was read on this phone, and what was last typed in its search. The first is kept on the phone only; the second nowhere:
// not in the address, not in the browser's history, and gone when the app is closed (APP-250).
import { put } from '../storage.ts';
import { ORDER } from './articles.ts';

const READ = 'pentad:help-read';
const known = new Set(ORDER.map(([, a]) => a.id));
export const readOnes = (): ReadonlySet<string> => {
  try { const all: unknown = JSON.parse(localStorage.getItem(READ) ?? '[]'); return new Set(Array.isArray(all) ? all.filter((x): x is string => typeof x === 'string' && known.has(x)) : []); } catch { return new Set(); }
};
export const markRead = (id: string): void => { try { put(READ, JSON.stringify([...new Set([...readOnes(), id])])); } catch { /* a phone that refuses storage shows no ticks */ } };

let last = '';
export const lastTyped = (): string => last;
export const keepTyped = (typed: string): void => { last = typed; };
