import { useCallback, useEffect, useState } from 'react';

export type Loaded<T> =
  | { state: 'loading' }
  /** `savedAt` is set when there was no connection and this is the last answer the phone kept. */
  | { state: 'ready'; data: T; savedAt: string | null }
  | { state: 'error' }
  | { state: 'signed-out' };

const slot = (path: string): string => `pentad:saved:${path}`;
const save = (path: string, data: unknown): void => {
  try { localStorage.setItem(slot(path), JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* storage is full or off: only offline use is lost */ }
};
/** Signed out: the figures leave the phone too. */
const forget = (path: string): void => { try { localStorage.removeItem(slot(path)); } catch { /* nothing could have been saved */ } };
const saved = <T,>(path: string): { at: string; data: T } | null => {
  try { return JSON.parse(localStorage.getItem(slot(path)) ?? 'null') as { at: string; data: T } | null; } catch { return null; }
};

export async function read<T>(path: string): Promise<Loaded<T>> {
  let res: Response;
  try {
    // An expired sign-in is answered with a redirect to Cloudflare Access, which a page cannot follow in the background.
    res = await fetch(path, { redirect: 'manual', headers: { accept: 'application/json' } });
  } catch {
    const last = saved<T>(path);
    return last ? { state: 'ready', data: last.data, savedAt: last.at } : { state: 'error' };
  }
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    forget(path);
    return { state: 'signed-out' };
  }
  if (!res.ok) return { state: 'error' };
  try {
    const data = (await res.json()) as T;
    save(path, data);
    return { state: 'ready', data, savedAt: null };
  } catch {
    return { state: 'error' };
  }
}

export function useApi<T>(path: string): [Loaded<T>, retry: () => void] {
  const [loaded, set] = useState<Loaded<T>>({ state: 'loading' });
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let current = true;
    void read<T>(path).then(l => { if (current) set(l); });
    return () => { current = false; };
  }, [path, tries]);
  const retry = useCallback(() => { set({ state: 'loading' }); setTries(n => n + 1); }, []);
  return [loaded, retry];
}
