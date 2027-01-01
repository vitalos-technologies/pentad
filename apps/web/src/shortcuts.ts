import { useSyncExternalStore } from 'react';
import { GROUPS, STOPPING, type Place } from './components/places.tsx';
import { put } from './storage.ts';

/** The screens that the Owner pinned to the top of the menu, on this phone only (APP-223). */
const KEY = 'pentad:shortcuts';
export const MOST = 5;
/** Every screen of the menu but the page that pins them, and the way to the stop button, which is always there. The tabs are below every screen anyway. */
export const PINNABLE: readonly Place[] = GROUPS.flatMap(([, places]) => places).filter(p => p !== STOPPING && p.id !== 'shortcuts');

/** Only for a phone that refused to store them: it remembers them until the app is closed. */
let own: string | null = null;
const kept = (): string => { try { return own ?? localStorage.getItem(KEY) ?? '[]'; } catch { return '[]'; } };
const listeners = new Set<() => void>();
export const pin = (places: readonly Place[]): void => {
  const text = JSON.stringify(places.slice(0, MOST).map(p => p.id));
  try { put(KEY, text); own = null; } catch { own = text; }
  for (const l of listeners) l();
};
/** A screen that this version of the app does not know is left out. */
export function usePinned(): Place[] {
  const text = useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, kept);
  try {
    const ids: unknown = JSON.parse(text);
    return Array.isArray(ids) ? [...new Set(ids)].flatMap(id => PINNABLE.find(p => p.id === id) ?? []).slice(0, MOST) : [];
  } catch { return []; }
}
