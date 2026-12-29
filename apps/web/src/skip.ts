import { refresh } from './api.ts';
import { send } from './change.ts';

/** Skip acts at once and can be undone for 5 seconds (design/states.md). The journal cannot unsay a skip, so it is sent when the 5 seconds end. */
const UNDO_MS = 5000;
export type SkipState = { symbol: string; state: 'waiting' | 'failed' } | null;

let now: SkipState = null;
let finish: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (s: SkipState): void => { now = s; for (const l of listeners) l(); };

export const skipState = (): SkipState => now;
export const onSkip = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };

export function skip(id: string, symbol: string): void {
  finish?.(); // an earlier one still waiting is sent now
  const timer = setTimeout(() => finish?.(), UNDO_MS);
  const stop = (): void => { clearTimeout(timer); window.removeEventListener('pagehide', act); finish = null; };
  const act = (): void => {
    stop();
    set(null);
    void send(`/api/proposals/${id}/skip`).then(ok => { if (ok) refresh(); else set({ symbol, state: 'failed' }); });
  };
  undo = () => { stop(); set(null); };
  finish = act;
  window.addEventListener('pagehide', act);
  set({ symbol, state: 'waiting' });
}
export let undo: () => void = () => { /* nothing is waiting */ };
export const dismiss = (): void => set(null);
