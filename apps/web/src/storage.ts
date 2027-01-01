import { useSyncExternalStore } from 'react';

/** What the app keeps on this phone, all of it under this name (APP-245). Only this file writes it, so that after a sign-out nothing does. */
const OURS = 'pentad:';
/** The one thing that outlives a sign-out: that amounts are hidden. */
export const HIDE = 'pentad:hide-amounts';
/** Written for a moment, so that the app's other tabs hear of it. */
const CLEARED = 'pentad:cleared';

let closed = false;
const listeners = new Set<() => void>();
/** Whether this phone was cleared, here or in another tab. The app then shows nothing it had, until it is loaded again. */
export const useCleared = (): boolean => useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, () => closed);

/** Throws where the phone refuses storage, as the browser does. After a sign-out it keeps nothing: an answer that was still on its way least of all. */
export const put = (key: string, value: string): void => { if (!closed || key === HIDE) localStorage.setItem(key, value); };

function empty(): void {
  closed = true;
  try { for (const k of Object.keys(localStorage)) if (k.startsWith(OURS) && k !== HIDE) localStorage.removeItem(k); } catch { /* a phone that refuses storage has kept nothing */ }
  for (const l of listeners) l();
}
/** By what may stay and not by a list of what goes, so that a later screen cannot be forgotten. The writers are stopped first. */
export function clearPhone(): void {
  empty();
  try { localStorage.setItem(CLEARED, new Date().toISOString()); localStorage.removeItem(CLEARED); } catch { /* then no tab has kept anything either */ }
}
export function watchOtherTabs(): () => void {
  const heard = (e: StorageEvent): void => { if (e.key === CLEARED && e.newValue !== null) empty(); };
  window.addEventListener('storage', heard);
  return () => window.removeEventListener('storage', heard);
}
/** For the tests: a page that was loaded again. */
export const loadedAgain = (): void => { closed = false; };
