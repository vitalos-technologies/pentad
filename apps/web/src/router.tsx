import { useCallback, useState, useSyncExternalStore, type AnchorHTMLAttributes, type MouseEvent } from 'react';

const listeners = new Set<() => void>();
export const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  window.addEventListener('popstate', l);
  return () => { listeners.delete(l); window.removeEventListener('popstate', l); };
};
export const usePath = (): string => useSyncExternalStore(subscribe, () => window.location.pathname);

/** What an entry of the history remembers: the screen it was opened from, how many of the app's own lie behind it, that the chart fills the screen or the menu is open over it, what was chosen on it, and the random name `useTyped` knows it by. */
interface Entry { from?: string; deep?: number; full?: boolean; menu?: boolean; kept?: Record<string, unknown>; typed?: string }
export const entry = (): Entry => (window.history.state as Entry | null) ?? {};

const shown = (): void => { wanted = ''; window.scrollTo(0, 0); for (const l of listeners) l(); };
/** One entry more, which knows how many lie behind it. */
export const push = (more: Entry, to?: string): void => window.history.pushState({ ...more, deep: (entry().deep ?? 0) + 1 } satisfies Entry, '', to);
export function go(to: string): void {
  if (isToday(to)) { begin(to); return; }
  push({ from: window.location.pathname }, to);
  shown();
}
/**
 * The way back at the top of a screen. When that is where he came from, it is the phone's own back, and the list stands as he left it.
 * Otherwise it takes this screen's place. Either way the phone's back never leads into the screen that was just left.
 */
export function back(to: string): void {
  if (entry().from === new URL(to, window.location.origin).pathname) { stepBack(); return; }
  if (isToday(to)) { begin(to); return; }
  // Where this screen was opened from still holds. What was chosen on it is not the other's.
  const { from, deep } = entry();
  window.history.replaceState(from === undefined ? null : { from, ...(deep && { deep }) } satisfies Entry, '', to);
  shown();
}

let going = false;
const isToday = (to: string): boolean => new URL(to, window.location.origin).pathname === '/';
/**
 * Today is where the app begins: whoever goes there stands at its beginning again, and no screen that was opened since is left behind it. So the
 * phone's back leaves the app from Today (APP-314), and doesn't lead through all of them. At the beginning itself Today takes that screen's place.
 */
function begin(to: string): void {
  if (going) return;
  const { deep } = entry();
  if (!deep) { window.history.replaceState(null, '', to); shown(); return; }
  going = true;
  const over = (): void => { going = false; window.removeEventListener('popstate', there, true); clearTimeout(late); };
  // Before anybody else hears of the step: what the first entry was is never drawn in between.
  const there = (): void => { over(); window.history.replaceState(null, '', to); shown(); };
  const late = setTimeout(() => { over(); push({ from: window.location.pathname }, to); shown(); }, 500);
  window.addEventListener('popstate', there, { capture: true });
  window.history.go(-deep);
}
/** One step back in the history. It takes effect a moment later, and a second quick tap until then is the same tap. */
export function stepBack(): void {
  if (going) return;
  going = true;
  const over = (): void => { going = false; window.removeEventListener('popstate', over); clearTimeout(late); };
  // With nothing to go back to no word comes, and the next tap must count again.
  const late = setTimeout(over, 500);
  window.addEventListener('popstate', over);
  window.history.back();
}

/** The menu over a screen is a step of its own in the history, so the phone's back closes it (APP-016). */
export function openMenu(): void {
  push({ ...entry(), menu: true });
  for (const l of listeners) l();
}
/** A screen chosen in the menu takes that step's place: back leads to where the menu was opened, and not into it. */
export function fromMenu(to: string): void {
  if (going || !entry().menu) return; // the second of two quick taps
  if (new URL(to, window.location.origin).pathname === window.location.pathname) {
    // It is the screen under the menu.
    window.addEventListener('popstate', () => { setTimeout(() => showPart(to)); }, { once: true });
    stepBack();
    return;
  }
  if (isToday(to)) { begin(to); return; }
  const { deep } = entry();
  window.history.replaceState({ from: window.location.pathname, ...(deep && { deep }) } satisfies Entry, '', to);
  shown();
}
/** The part that was asked for before its screen had its data ("Stop all trading" in the menu over a page that still loads). Any other step forgets it. */
let wanted = '';
/** Brings the part of the screen that an address names ("/agents#stop") into view, or as soon as the screen draws it. It only scrolls. */
export const showPart = (to: string = wanted || window.location.hash): void => {
  const part = to.split('#')[1];
  if (!part) return;
  const there = document.getElementById(part);
  wanted = there ? '' : to;
  if (there) there.scrollIntoView({ block: 'center' });
  else window.addEventListener('popstate', () => { wanted = ''; }, { once: true });
};

/** What `useKept` may take back: one of these, any text, a day or none, yes or no. */
export const oneOf = (all: readonly unknown[]) => (v: unknown): boolean => all.includes(v);
export const isText = (v: unknown): boolean => typeof v === 'string';
export const isDay = (v: unknown): boolean => v === null || (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v));
export const isSet = oneOf([true, false]);

/**
 * A search, a filter or a tab. It is still there when he comes back to this screen, or loads it again, and a screen opened anew
 * begins as it is drawn. Kept with the entry of the history: on this phone only, and gone with the app's window.
 * It outlives an update of the app, so only what the screen still knows is taken: a word it lost would break it at every load.
 */
export function useKept<T>(name: string, first: T, known: (value: unknown) => boolean): [value: T, choose: (value: T) => void] {
  const [value, set] = useState<T>(() => { const was = entry().kept?.[name]; return known(was) ? was as T : first; });
  const choose = useCallback((v: T): void => {
    set(v);
    // A browser may refuse when it is asked too often, as in fast typing. Then it is only not kept.
    try { window.history.replaceState({ ...entry(), kept: { ...entry().kept, [name]: v } } satisfies Entry, ''); } catch { /* the choice itself holds */ }
  }, [name]);
  return [value, choose];
}

const typedTexts = new Map<string, string>();
/**
 * What is typed into a search. It is still there when he comes back to this screen, like a filter, but a browser writes an entry of the history
 * to the phone, and typed words belong in no history. So the entry has a random name only, and the text is in the app's memory: gone with a reload.
 */
export function useTyped(first: string): [text: string, type: (text: string) => void] {
  const [text, set] = useState(() => typedTexts.get(entry().typed ?? '') ?? first);
  const type = useCallback((t: string): void => {
    set(t);
    let { typed } = entry();
    if (typed === undefined) {
      typed = crypto.randomUUID();
      try { window.history.replaceState({ ...entry(), typed } satisfies Entry, ''); } catch { return; /* the text itself holds */ }
    }
    typedTexts.set(typed, t);
  }, []);
  return [text, type];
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
