import { useCallback, useState } from 'react';

interface Change { method?: 'POST' | 'DELETE'; body?: object }
type Sent = { ok: true; data: unknown } | { ok: false; message: string; code: string | null; /** The Worker may still have done it: only the same key may ask again. */ unsure: boolean };

/** One change, with the key that makes a repeat of it harmless (API-002). */
async function post(path: string, key: string, { method = 'POST', body }: Change = {}): Promise<Sent> {
  let res: Response;
  try {
    // `keepalive` lets a change finish when the app is put away in the same moment.
    res = await fetch(path, { method, redirect: 'manual', keepalive: true, headers: { accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body ?? {}) });
  } catch {
    return { ok: false, code: null, unsure: true, message: 'No answer came back. Try again: the same tap is never done twice.' };
  }
  // The sign-in page answered, so the change never reached the Worker.
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) return { ok: false, code: 'signed_out', unsure: false, message: 'You are signed out. Nothing was sent. Open Pentad again to sign in.' };
  const answer = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (res.ok && answer) return { ok: true, data: answer };
  const { message: said, code = null } = answer?.error ?? {};
  // `in_progress` is the first tap still being done: only its own key may ask again. Every other refusal is final for its key.
  return { ok: false, code, unsure: code === 'in_progress' || !said, message: said ?? 'Something went wrong. Check what happened before trying again.' };
}

/** A change whose answer nobody reads but for whether it worked. */
export const send = async (path: string): Promise<boolean> => (await post(path, crypto.randomUUID())).ok;

// Kept here and not in a screen: a screen can be drawn again, or left and opened again, while a change has no answer yet.
const running = new Set<string>();
const unsure = new Map<string, string>();

/** A button's change: one at a time to an address, and after no answer the next tap repeats the same one. `done` names the shape it expects. */
export function useChange(done: (data: never) => void): { change: (path: string, c?: Change) => Promise<void>; busy: boolean; problem: string | null; code: string | null; clear: () => void } {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ message: string; code: string | null } | null>(null);
  const clear = useCallback(() => setFailed(null), []);
  const change = useCallback(async (path: string, c: Change = {}): Promise<void> => {
    if (running.has(path)) { setFailed({ message: 'The first tap is still being sent. Wait for its answer.', code: 'running' }); return; }
    running.add(path);
    setBusy(true);
    setFailed(null);
    const what = `${c.method ?? 'POST'} ${path} ${JSON.stringify(c.body ?? {})}`;
    const key = unsure.get(what) ?? crypto.randomUUID();
    const sent = await post(path, key, c);
    if (!sent.ok && sent.unsure) unsure.set(what, key); else unsure.delete(what);
    running.delete(path);
    setBusy(false);
    if (sent.ok) done(sent.data as never); else setFailed(sent);
  }, [done]);
  return { change, clear, busy, problem: failed?.message ?? null, code: failed?.code ?? null };
}
