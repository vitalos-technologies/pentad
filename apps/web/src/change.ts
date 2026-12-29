import { useCallback, useRef, useState } from 'react';

type Sent = { ok: true; data: unknown } | { ok: false; message: string; /** The Worker may still have done it: only the same key may ask again. */ unsure: boolean };
interface Change { method?: 'POST' | 'DELETE'; body?: object }

/** One change, with the key that makes a repeat of it harmless (API-002). */
async function post(path: string, key: string, { method = 'POST', body }: Change = {}): Promise<Sent> {
  let res: Response;
  try {
    // `keepalive` lets a change finish when the app is put away in the same moment.
    res = await fetch(path, { method, redirect: 'manual', keepalive: true, headers: { accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body ?? {}) });
  } catch {
    return { ok: false, unsure: true, message: 'No answer came back. Try again: the same tap is never done twice.' };
  }
  // The sign-in page answered, so the change never reached the Worker.
  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) return { ok: false, unsure: false, message: 'You are signed out. Nothing was sent. Open Pentad again to sign in.' };
  const answer = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  if (res.ok && answer) return { ok: true, data: answer };
  const said = answer?.error?.message;
  return { ok: false, unsure: res.status === 409 || !said, message: said ?? 'Something went wrong. Check what happened before trying again.' };
}

/** A change whose answer nobody reads but for whether it worked. */
export const send = async (path: string): Promise<boolean> => (await post(path, crypto.randomUUID())).ok;

/** A button's change: one at a time, and after no answer the next tap repeats the same one. `done` names the shape it expects. */
export function useChange(done: (data: never) => void): { change: (path: string, c?: Change) => Promise<void>; busy: boolean; problem: string | null } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const unsure = useRef<{ what: string; key: string } | null>(null);
  const change = useCallback(async (path: string, c: Change = {}): Promise<void> => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    const what = `${c.method ?? 'POST'} ${path} ${JSON.stringify(c.body ?? {})}`;
    const key = unsure.current?.what === what ? unsure.current.key : crypto.randomUUID();
    const sent = await post(path, key, c);
    unsure.current = !sent.ok && sent.unsure ? { what, key } : null;
    running.current = false;
    setBusy(false);
    if (sent.ok) done(sent.data as never); else setProblem(sent.message);
  }, [done]);
  return { change, busy, problem };
}
