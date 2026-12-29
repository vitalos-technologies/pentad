import { useCallback, useState, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  window.addEventListener('popstate', l);
  return () => { listeners.delete(l); window.removeEventListener('popstate', l); };
};
export const usePath = (): string => useSyncExternalStore(subscribe, () => window.location.pathname);

/** What an entry of the history remembers: the screen it was opened from, that the chart fills the screen, and what was chosen on it. */
interface Entry { from?: string; full?: boolean; kept?: Record<string, unknown> }
export const entry = (): Entry => (window.history.state as Entry | null) ?? {};

const shown = (): void => { window.scrollTo(0, 0); for (const l of listeners) l(); };
export function go(to: string): void {
  window.history.pushState({ from: window.location.pathname } satisfies Entry, '', to);
  shown();
}
/**
 * The way back at the top of a screen. When that is where he came from, it is the phone's own back, and the list stands as he left it.
 * Otherwise it takes this screen's place. Either way the phone's back never leads into the screen that was just left.
 */
export function back(to: string): void {
  if (entry().from === new URL(to, window.location.origin).pathname) { window.history.back(); return; }
  window.history.replaceState(entry(), '', to);
  shown();
}

/**
 * A search, a filter or a tab. It is still there when he comes back to this screen, or loads it again, and a screen opened anew
 * begins as it is drawn. Kept with the entry of the history: on this phone only, and gone with the app's window.
 */
export function useKept<T>(name: string, first: T): [value: T, choose: (value: T) => void] {
  const [value, set] = useState<T>(() => { const { kept } = entry(); return kept && name in kept ? kept[name] as T : first; });
  const choose = useCallback((v: T): void => {
    set(v);
    // A browser may refuse when it is asked too often, as in fast typing. Then it is only not kept.
    try { window.history.replaceState({ ...entry(), kept: { ...entry().kept, [name]: v } } satisfies Entry, ''); } catch { /* the choice itself holds */ }
  }, [name]);
  return [value, choose];
}

/** Whether an address from an answer may become a link out of the app: https only. */
export const secure = (url: string): boolean => { try { return new URL(url).protocol === 'https:'; } catch { return false; } };

/** A link inside the app. A plain tap changes the screen in place; anything else is left to the browser. */
export function Link({ to, by = go, ...rest }: { to: string; by?: (to: string) => void } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'onClick'>) {
  const onClick = (e: MouseEvent): void => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    by(to);
  };
  return <a href={to} onClick={onClick} {...rest} />;
}
