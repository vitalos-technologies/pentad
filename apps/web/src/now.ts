import { useSyncExternalStore } from 'react';
import { newYorkTrades } from '@pentad/shared/new-york';
import { again, lastLook, NOW, read, type Loaded, type Mode } from './api.ts';

/** `GET /api/now` (docs/47-api.md). */
export interface Now {
  mode: Mode; sample: boolean; as_of: string;
  unread: number; /** `open_orders`: those that wait for their end. A resting stop-loss is none. */ run: { status: string; done: number | null; total: number | null } | null; waiting: number; open_orders: number; stopped: boolean;
  /** Changes when any of the records behind the screens changed. */
  mark: string;
  /** `SCREEN_REFRESH`: false stops the timer on a page that is open already. */
  refresh: boolean;
}
/** `since` is when it last worked, or null when it never has on this page. */
export interface Timer { works: boolean; since: string | null; now: Now | null }

const SECOND = 1000, FAST = 15 * SECOND, SLOW = 30 * SECOND, SHARES = 60 * SECOND, COINS = 300 * SECOND, LONGEST = 300 * SECOND, NO_ANSWER = 15 * SECOND, LOOKS = 60 * SECOND;

let timer: Timer = { works: true, since: null, now: null };
const listeners = new Set<() => void>();
const tell = (t: Timer): void => { timer = t; for (const l of listeners) l(); };
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };
/** How the timer stands, with its last answer. */
export const useTimer = (): Timer => useSyncExternalStore(subscribe, () => timer);

/** An answer, or null after 15 seconds: a question that hangs must not stop the timer in silence. */
const soon = async <T,>(answer: Promise<T>): Promise<T | null> => {
  let late: ReturnType<typeof setTimeout> | undefined;
  try { return await Promise.race([answer, new Promise<null>(done => { late = setTimeout(() => done(null), NO_ANSWER); })]); } finally { clearTimeout(late); }
};

/**
 * One timer for the whole app (APP-018). It asks one small question and has the open screen read again only when the answer
 * changed, or where the clock alone changes something: shares' prices once a minute while New York trades, coins' every five minutes, New York's
 * open and close, and what lapses. It never counts as the Owner looking, and sends nothing (APP-019).
 */
export function start(): () => void {
  let next: ReturnType<typeof setTimeout> | undefined, turn = 0, errors = 0, ended = false;
  /** The mark that the screens were read for. Null: they have to be read again. */
  let mark: string | null | undefined, shares = Date.now(), coins = shares, trades = newYorkTrades(shares);
  tell({ works: true, since: null, now: null });

  const rest = (): void => { turn++; clearTimeout(next); };
  const fails = (): number => { errors++; tell({ ...timer, works: false }); return Math.min(SLOW * 2 ** errors, LONGEST); };
  /** Asks, does what the answer says, and gives the time to the next question; null for none. */
  const ask = async (mine: number): Promise<number | null> => {
    const got: Loaded<Now> | null = await soon(read<Now>(NOW));
    if (mine !== turn) return null;
    if (got?.state === 'signed-out') { ended = true; tell({ ...timer, works: false }); void again('self'); return null; }
    if (got?.state !== 'ready' || typeof got.data.mark !== 'string') return fails();
    const now = got.data;
    if (!now.refresh) { tell({ ...timer, works: false, now }); return null; }
    const at = Date.now(), trading = newYorkTrades(at), turned = trading !== trades;
    const all = turned || (mark !== undefined && mark !== now.mark), forShares = trading && at - shares >= SHARES, forCoins = at - coins >= COINS;
    const done = await soon(again('self', m => all || (forShares && m.shares) || (forCoins && m.coins) || (m.until !== null && Date.parse(m.until) <= at)));
    if (mine !== turn) { if (all) mark = null; return null; }
    if (!done) { mark = null; return fails(); }
    trades = trading;
    if (all || forShares) shares = at;
    if (all || forCoins) coins = at;
    mark = now.mark;
    errors = 0;
    tell({ works: true, since: new Date().toISOString(), now });
    return now.run?.status === 'running' || now.open_orders > 0 ? FAST : SLOW;
  };
  const go = async (): Promise<void> => {
    rest();
    if (ended || document.visibilityState !== 'visible') return;
    if (!navigator.onLine) { tell({ ...timer, works: false }); return; }
    const mine = turn, wait = await ask(mine);
    if (wait !== null && mine === turn) next = setTimeout(() => void go(), wait);
  };

  const seen = (): void => { errors = 0; void go(); };
  // On the way back to the front every screen is read anyway (api.ts).
  const front = (): void => { shares = coins = Date.now(); trades = newYorkTrades(shares); seen(); };
  // The network is back: what is on the screen may be from before it went.
  const online = (): void => { mark = null; seen(); };
  // After a while without one, a tap says that somebody is there again. What the tap itself reads comes first, and then this is not needed.
  const tapped = (): void => { setTimeout(() => { if (!ended && document.visibilityState === 'visible' && Date.now() - lastLook() >= LOOKS) void again('tap'); }, 0); };
  document.addEventListener('visibilitychange', front);
  window.addEventListener('online', online);
  window.addEventListener('offline', seen);
  for (const how of ['click', 'keydown'] as const) document.addEventListener(how, tapped, true);
  void go();
  return () => {
    rest();
    ended = true;
    document.removeEventListener('visibilitychange', front);
    window.removeEventListener('online', online);
    window.removeEventListener('offline', seen);
    for (const how of ['click', 'keydown'] as const) document.removeEventListener(how, tapped, true);
  };
}
