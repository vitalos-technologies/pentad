import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ukWhen } from '@pentad/core/format';
import { newest, useNewer, want } from './live.ts';
import { put } from './storage.ts';

export type Mode = 'paper' | 'live';
export type Loaded<T> =
  | { state: 'loading' }
  /** `saved` says when, if no answer came and this is the last one the phone kept: "28 Dec, 21:42". `silent`: the phone had a connection, and Pentad did not answer. */
  | { state: 'ready'; data: T; saved: string | null; silent?: boolean }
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
/** As long as a change waits for its answer (change.ts). After that the screen says that it could not load, with a way to try again. */
const NO_ANSWER_MS = 15_000;
/** Every read has a number, in the order in which they were asked. */
let count = 0;
const MODE = 'pentad:mode';
/** What was searched for last (APP-222). It goes at sign-out with the figures. */
export const SEARCHES = 'pentad:searches';
const slot = (path: string): string => SAVED + path;
const save = (path: string, data: unknown): void => {
  try { put(slot(path), JSON.stringify({ at: new Date().toISOString(), data })); } catch { /* storage is full or off: only offline use is lost */ }
};
/** The number of the last read that was asked before the sign-in ended. */
let forgotten = 0;
/** Signed out: every screen's figures leave the phone too, and those of a read that is still on its way are not kept when it comes. */
const forget = (): void => { forgotten = count; try { for (const k of Object.keys(localStorage)) if (k.startsWith(SAVED) || k === SEARCHES) localStorage.removeItem(k); } catch { /* nothing could have been saved */ } };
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

/** The small question of the app's timer (now.ts). Its answer is about this moment only, so it is never kept. */
export const NOW = '/api/now';
/** The balance at Alpaca is shown while Alpaca says it, and no phone keeps it (APP-308). */
export const LOOKED_AT = '/api/paper-balance';
/**
 * Why something is read. `act`: the Owner entered a screen, came back to the app or tapped for it. `tap`: the Owner touched a screen that had been open
 * for a while. `self`: the app reads by itself. Only the first two are the Owner looking, and end the repeats of a safety notice (APP-019).
 */
export type Why = 'act' | 'tap' | 'self';
let lookedAt = 0;
/** When the Worker was last told that the Owner looks. */
export const lastLook = (): number => lookedAt;

/** Nobody looks, unless the caller says why somebody does. */
export async function read<T extends { mode: Mode }>(path: string, why: Why = 'self'): Promise<Loaded<T>> {
  const mine = ++count;
  // A page nobody can see is not looked at either: a tab left open behind others must not end the repeats (ALR-009).
  const looks = why !== 'self' && document.visibilityState === 'visible';
  if (looks) lookedAt = Date.now();
  let res: Response;
  const none = (): Loaded<T> => {
    const last = saved<T>(path);
    if (last) return { state: 'ready', data: last.data, saved: ukWhen(last.at, new Date().toISOString()), silent: navigator.onLine };
    return navigator.onLine ? { state: 'error', message: null } : { state: 'offline' };
  };
  try {
    // An expired sign-in is answered with a redirect to Cloudflare Access, which a page cannot follow in the background.
    res = await fetch(path, { redirect: 'manual', headers: { accept: 'application/json', 'pentad-visible': looks ? '1' : '0' }, signal: AbortSignal.timeout(NO_ANSWER_MS) });
  } catch { return none(); }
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
    if (path !== NOW && path !== LOOKED_AT && mine > forgotten && (keptFrom.get(path) ?? 0) < mine) { keptFrom.set(path, mine); save(path, data); }
    try { put(MODE, data.mode); } catch { /* the header waits for each answer instead */ }
    return { state: 'ready', data, saved: null };
  } catch (e) {
    // It began and did not come whole: no answer either. One that came whole and cannot be read is a fault.
    return e instanceof SyntaxError ? { state: 'error', message: null } : none();
  }
}

/** What the clock alone changes on a screen: whose prices it shows, and the next moment at which something on it lapses. */
export interface Moves { shares: boolean; coins: boolean; until: string | null }
interface Reader { ask: (why: Why) => Promise<boolean>; moves: () => Moves }
const readers = new Set<Reader>();
/** One that reads for many parts of the app at once (lines.ts). Gives the way out again. */
export const join = (reader: Reader): (() => void) => { readers.add(reader); return () => { readers.delete(reader); }; };
/** Asks again for everything on the screen, after a change that another screen's answer depends on. It belongs to the tap that made the change. */
export const refresh = (): void => { for (const r of readers) void r.ask('act'); };
/** The same for the timer, for a tap on a screen that was open for a while, or for a page drawn down: everything, or only what `which` picks. False when something could not be read. */
export const again = async (why: Why, which: (m: Moves) => boolean = () => true): Promise<boolean> => (await Promise.all([...readers].filter(r => which(r.moves())).map(r => r.ask(why)))).every(Boolean);

interface How<T> {
  /** The Owner entered a screen with it. A card that comes by itself, because the timer brought news, is nobody looking: so nothing says this but a screen (APP-019). */
  entered?: boolean;
  /** Another address is another list: what was there does not stand under the new choice until its own answer comes. */
  anew?: boolean;
  /** A new one asks again and keeps what is there until the new answer comes. */
  along?: string;
  /** Whose prices of now it shows: the timer reads it again where they move, also when nothing else changed. */
  prices?: (data: T) => string[];
  /** Whose come by themselves while it is open, the first on the screen first: they stand over what was read (APP-311). Not where a button asks for an order or an alert at a price. */
  live?: (data: T) => readonly string[];
  /** When something on it lapses by itself: then it is read again. */
  until?: (data: T) => string | null;
  /**
   * What the screen's buttons are about, or null while there is none. The timer never puts another in its place: `changed` offers it (APP-019).
   * To or from null it is drawn at once: then a button goes or comes, and none is about something else.
   */
  about?: (data: T) => unknown;
}
const same = <T,>(about: (data: T) => unknown, a: T, b: T): boolean => { try { return JSON.stringify(about(a)) === JSON.stringify(about(b)); } catch { return false; } };
const has = <T,>(about: ((data: T) => unknown) | undefined, l: Loaded<T>): l is Extract<Loaded<T>, { state: 'ready' }> => {
  // Of a saved answer no button works.
  if (!about || l.state !== 'ready' || l.saved !== null) return false;
  try { return about(l.data) !== null; } catch { return false; }
};

/** One object, so that a screen sees that nothing has changed. */
const LOADING = { state: 'loading' } as const;
/** `changed` is there while a newer answer waits for the Owner's word: it loads it. */
export function useApi<T extends { mode: Mode }>(path: string, { entered = false, anew = false, along, prices, live, about, until }: How<T> = {}): [Loaded<T>, retry: () => void, changed: (() => void) | null] {
  const [loaded, set] = useState<Loaded<T>>({ state: 'loading' });
  const [waits, setWaits] = useState(false);
  const [of, setOf] = useState(path);
  /** What is on the screen, and the newest question that was answered. Answers can come in another order than they were asked. */
  const on = useRef<{ path: string | null; last: string | null; asked: number; from: number; shown: Loaded<T>; about: How<T>['about']; until: How<T>['until']; prices: How<T>['prices']; live: How<T>['live'] }>({ path: null, last: null, asked: 0, from: 0, shown: { state: 'loading' }, about, until, prices, live });
  useEffect(() => { Object.assign(on.current, { about, until, prices, live }); });
  const ask = useCallback(async (why: Why): Promise<boolean> => {
    const it = on.current, mine = ++it.asked;
    const got = await read<T>(path, why);
    // Another screen is open by now, or something newer is on this one.
    if (it.path !== path || mine < it.from) return true;
    const failed = got.state === 'error' || got.state === 'offline' || (got.state === 'ready' && got.saved !== null);
    if (why !== 'act' && got.state !== 'signed-out' && it.shown.state !== 'loading') {
      // What is there is better than a failure that nobody asked for.
      if (failed) return false;
      if (has(it.about, it.shown) && has(it.about, got) && !same(it.about!, it.shown.data, got.data)) {
        // It is the newest there is, although it is not drawn: a slower, older one must not take the word back.
        it.from = mine;
        setWaits(true);
        return true;
      }
    }
    // A failure is no newer word: a good answer that was asked for earlier may still come and take its place.
    if (!failed) it.from = mine;
    it.shown = got;
    set(got);
    setOf(path);
    setWaits(false);
    return true;
  }, [path]);
  useEffect(() => {
    const it = on.current;
    // What another address answered is not what this one is compared with: its first answer is drawn, whoever asked.
    if (it.last !== path) it.shown = { state: 'loading' };
    it.path = it.last = path;
    void ask(entered ? 'act' : 'self');
    return () => { it.path = null; };
  }, [ask, path, along, entered]);
  // An app brought back from the background shows what is true now, not what was true when it was put away.
  useEffect(() => {
    const moves = (): Moves => {
      const { shown, until: next, prices: of } = on.current;
      if (shown.state !== 'ready') return { shares: false, coins: false, until: null };
      const names = of?.(shown.data) ?? [];
      return { shares: names.some(n => !n.includes('/')), coins: names.some(n => n.includes('/')), until: next?.(shown.data) ?? null };
    };
    const reader = { ask, moves };
    const seen = (): void => { if (document.visibilityState === 'visible') void ask('act'); };
    readers.add(reader);
    document.addEventListener('visibilitychange', seen);
    return () => { readers.delete(reader); document.removeEventListener('visibilitychange', seen); };
  }, [ask]);
  const retry = useCallback(() => { on.current.shown = { state: 'loading' }; set({ state: 'loading' }); void ask('act'); }, [ask]);
  const load = useCallback(() => { void ask('act'); }, [ask]);
  // A sample and an answer that the phone kept stay as they are.
  const comes = live !== undefined && loaded.state === 'ready' && loaded.saved === null && !(loaded.data as { sample?: boolean }).sample, newer = useNewer(comes);
  useEffect(() => { if (comes) want(on, on.current.live?.(loaded.data) ?? []); }, [comes, loaded]);
  useEffect(() => (comes ? () => { want(on, null); } : undefined), [comes]);
  const now = useMemo(() => (comes && newer ? { ...loaded, data: newest(loaded.data) } : loaded), [comes, loaded, newer]);
  return [anew && of !== path ? LOADING : now, retry, waits ? load : null];
}
