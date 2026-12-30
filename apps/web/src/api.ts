import { useCallback, useEffect, useState } from 'react';
import { ukWhen } from '@pentad/core/format';

export type Mode = 'paper' | 'live';
export type Loaded<T> =
  | { state: 'loading' }
  /** `saved` says when, if there was no connection and this is the last answer the phone kept: "28 Dec, 21:42". */
  | { state: 'ready'; data: T; saved: string | null }
  /** `message` is the Worker's own, when it is set up wrongly: trying again does not help, and the Owner should know why. */
  | { state: 'error'; message: string | null }
  /** The Worker has nothing real to answer with yet. That is no fault, and trying again would not help. */
  | { state: 'no-data'; mode: Mode | null }
  /** No connection, and nothing from the last day to show. */
  | { state: 'offline' }
  /** The API has nothing at this address, so trying again would not help. */
  | { state: 'missing' }
  | { state: 'signed-out' };

const SAVED = 'pentad:saved:';
/** Every read has a number, in the order in which they were asked. */
let count = 0;
const MODE = 'pentad:mode';
const slot = (path: string): string => SAVED + path;
const save = (path: string, data: unknown): void => {
  try { localStorage.setItem(slot(path), JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* storage is full or off: only offline use is lost */ }
};
/** The number of the last read that was asked before the sign-in ended. */
let forgotten = 0;
/** Signed out: every screen's figures leave the phone too, and those of a read that is still on its way are not kept when it comes. */
const forget = (): void => { forgotten = count; try { for (const k of Object.keys(localStorage)) if (k.startsWith(SAVED)) localStorage.removeItem(k); } catch { /* nothing could have been saved */ } };
/** A saved answer is shown for a day. After that it says too little about now: it is deleted, and the screen has no figures. */
const KEEP_MS = 24 * 3_600_000;
const saved = <T,>(path: string): { at: string; data: T } | null => {
  try {
    const last = JSON.parse(localStorage.getItem(slot(path)) ?? 'null') as { at: string; data: T } | null;
    const age = Date.now() - Date.parse(last?.at ?? '');
    if (last && age >= 0 && age <= KEEP_MS) return last;
    localStorage.removeItem(slot(path));
    return null;
  } catch { try { localStorage.removeItem(slot(path)); } catch { /* see save */ } return null; }
};

/** At start-up: figures from a screen nobody opens do not stay on the phone past their day either. */
export const clearOld = (): void => { try { for (const k of Object.keys(localStorage)) if (k.startsWith(SAVED)) saved(k.slice(SAVED.length)); } catch { /* nothing could have been saved */ } };

/** The mode in the last answer from the Worker, for the header while a screen loads or fails. Null before the first one. */
export const lastMode = (): Mode | null => {
  try { const m = localStorage.getItem(MODE); return m === 'paper' || m === 'live' ? m : null; } catch { return null; }
};

/** The number of the read whose answer is kept for each address. One that was asked earlier and comes later is older, and does not take its place. */
const keptFrom = new Map<string, number>();

export async function read<T extends { mode: Mode }>(path: string): Promise<Loaded<T>> {
  const mine = ++count;
  let res: Response;
  try {
    // Whether somebody can see the page: a tab left open behind others must not end the repeats of a safety notice (ALR-009).
    // An expired sign-in is answered with a redirect to Cloudflare Access, which a page cannot follow in the background.
    res = await fetch(path, { redirect: 'manual', headers: { accept: 'application/json', 'pentad-visible': document.visibilityState === 'visible' ? '1' : '0' } });
  } catch {
    const last = saved<T>(path);
    if (last) return { state: 'ready', data: last.data, saved: ukWhen(last.at, new Date().toISOString()) };
    return navigator.onLine ? { state: 'error', message: null } : { state: 'offline' };
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    forget();
    return { state: 'signed-out' };
  }
  if (res.status === 404) return { state: 'missing' };
  if (!res.ok) {
    const said = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string }; mode?: Mode } | null;
    if (said?.error?.code === 'no_data_yet') return { state: 'no-data', mode: said.mode ?? null };
    return { state: 'error', message: said?.error?.code === 'not_configured' ? (said.error.message ?? null) : null };
  }
  try {
    const data = (await res.json()) as T;
    if (mine > forgotten && (keptFrom.get(path) ?? 0) < mine) { keptFrom.set(path, mine); save(path, data); }
    try { localStorage.setItem(MODE, data.mode); } catch { /* the header waits for each answer instead */ }
    return { state: 'ready', data, saved: null };
  } catch {
    return { state: 'error', message: null };
  }
}

const readers = new Set<() => void>();
/** Asks again for everything on the screen, after a change that another screen's answer depends on. */
export const refresh = (): void => { for (const r of readers) r(); };

/** A new `along` asks again and keeps what is there until the new answer comes. */
export function useApi<T extends { mode: Mode }>(path: string, along?: string): [Loaded<T>, retry: () => void] {
  const [loaded, set] = useState<Loaded<T>>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let current = true;
    void read<T>(path).then(l => { if (current) set(l); });
    return () => { current = false; };
  }, [path, tries, along]);
  // An app brought back from the background shows what is true now, not what was true when it was put away.
  useEffect(() => {
    const again = (): void => setTries(n => n + 1);
    const seen = (): void => { if (document.visibilityState === 'visible') again(); };
    readers.add(again);
    document.addEventListener('visibilitychange', seen);
    return () => { readers.delete(again); document.removeEventListener('visibilitychange', seen); };
  }, []);
  const retry = useCallback(() => { set({ state: 'loading' }); setTries(n => n + 1); }, []);
  return [loaded, retry];
}
