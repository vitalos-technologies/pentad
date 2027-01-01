import { useCallback, useState } from 'react';
import type { Marked } from '@pentad/shared/schemas';
import { refresh } from './api.ts';
import { useChange } from './change.ts';

/** Small on-and-off marks: a saved story, a reminder. What the Worker answered holds until its next answer, which then says it. */
export function useMarks(asOf: string, address: (id: string) => string): { is: (id: string, was: boolean) => boolean; turn: (id: string, on: boolean) => void; busy: boolean; at: string | null; problem: string | null; moved: number } {
  const [marked, set] = useState<{ since: string; on: Record<string, boolean> }>({ since: asOf, on: {} });
  const [at, setAt] = useState<string | null>(null);
  const now = marked.since === asOf ? marked.on : {};
  const { change, busy, problem } = useChange(useCallback((m: Marked) => {
    set(old => ({ since: asOf, on: { ...(old.since === asOf ? old.on : {}), [m.id]: m.on } }));
    refresh();
  }, [asOf]));
  return { is: (id, was) => now[id] ?? was, turn: (id, on) => { setAt(id); void change(address(id), { method: on ? 'POST' : 'DELETE' }); }, busy, at: busy ? at : null, problem, moved: Object.keys(now).length };
}
