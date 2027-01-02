import { useSyncExternalStore } from 'react';
import { put } from './storage.ts';

/** When the Owner was last here, on this device only (APP-126). `since` is when the visit before this one ended, or null on the first. */
interface Visit { last: string; since: string | null }
const KEY = 'pentad:visit';
/** Away for less than this is the same visit. */
const AWAY_MS = 10 * 60_000;

const kept = (): Visit | null => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Visit | null;
    const time = (t: unknown): boolean => typeof t === 'string' && Date.parse(t) <= Date.now();
    return v && time(v.last) && (v.since === null || time(v.since)) ? { last: v.last, since: v.since } : null;
  } catch { return null; }
};
let visit: Visit | null = null;
const listeners = new Set<() => void>();
const keep = (v: Visit): void => { visit = v; try { put(KEY, JSON.stringify(v)); } catch { /* a phone that refuses storage has no last visit */ } for (const l of listeners) l(); };

/** Somebody is here: they opened the app, came back to it or tapped. The app reading by itself is nobody (APP-019). */
function here(): void {
  const now = new Date().toISOString(), before = visit ?? kept();
  keep({ last: now, since: before && Date.parse(now) - Date.parse(before.last) >= AWAY_MS ? before.last : before?.since ?? null });
}
/** They looked until now, tapped or not. */
const left = (): void => { if (visit) keep({ ...visit, last: new Date().toISOString() }); };

export function watchVisits(): () => void {
  visit = null;
  const turned = (): void => (document.visibilityState === 'visible' ? here() : left());
  if (document.visibilityState === 'visible') here();
  document.addEventListener('visibilitychange', turned);
  document.addEventListener('click', here, true);
  return () => { document.removeEventListener('visibilitychange', turned); document.removeEventListener('click', here, true); };
}
export const useSince = (): string | null => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => visit?.since ?? null);
