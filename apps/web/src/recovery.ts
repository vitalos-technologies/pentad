import { useSyncExternalStore } from 'react';

/** The new recovery code while it is on the screen. In memory only, and outside the screen's own parts, so that a read that fails for a moment does not take it away. */
interface Shown { code: string; /** There was a code before, which works until this one is typed back. */ had: boolean }
let shown: Shown | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void): (() => void) => { listeners.add(l); return () => listeners.delete(l); };
export const showCode = (s: Shown | null): void => { if (s === shown) return; shown = s; for (const l of listeners) l(); };
/** Whether one stands on the screen now: nobody can ever show it again. */
export const codeShown = (): boolean => shown !== null;
export const useCode = (): Shown | null => useSyncExternalStore(subscribe, () => shown);
