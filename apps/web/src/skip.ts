import { useSyncExternalStore } from 'react';
import { refresh } from './api.ts';
import { send } from './change.ts';
import { apiPath } from './routes.ts';

/** Skip acts at once and can be undone for 5 seconds (design/states.md). The journal cannot unsay a skip, so it is sent when the 5 seconds end. */
const UNDO_MS = 5000;
export type SkipState = { id: string; symbol: string; state: 'waiting' | 'refused' | 'unknown' } | null;

let now: SkipState = null;
let finish: (() => void) | null = null;
let sending: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
const set = (s: SkipState): void => { now = s; for (const l of listeners) l(); };

const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };
export const useSkip = (): SkipState => useSyncExternalStore(subscribe, () => now);
/** While a skip waits out its Undo, the same proposal offers neither Approve nor Confirm. */
export const useSkipping = (id: string): boolean => { const s = useSkip(); return s?.id === id && s.state === 'waiting'; };

export function skip(id: string, symbol: string): void {
  finish?.(); // an earlier one still waiting is sent now
  const timer = setTimeout(() => finish?.(), UNDO_MS);
  const stop = (): void => { clearTimeout(timer); window.removeEventListener('pagehide', act); finish = null; };
  const act = (): void => {
    stop();
    set(null);
    sending = send(apiPath('proposals', id, '/skip')).then(how => { if (how !== 'done') set({ id, symbol, state: how }); if (how !== 'refused') refresh(); });
  };
  undo = () => { stop(); set(null); };
  finish = act;
  window.addEventListener('pagehide', act);
  set({ id, symbol, state: 'waiting' });
}
/** Before the sign-in ends: a skip that still waits is sent now, and this waits for its answer. */
export const sendWaiting = (): Promise<unknown> => { finish?.(); return sending; };
export let undo: () => void = () => { /* nothing is waiting */ };
export const dismiss = (): void => set(null);
