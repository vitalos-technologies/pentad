import { useCallback, useRef, useState } from 'react';

interface Change { method?: 'POST' | 'PUT' | 'DELETE'; body?: object }
export type Sent = { ok: true; data: unknown } | { ok: false; message: string; code: string | null; /** The Worker may have done it, or has not started: the same key may ask again. */ unsure: boolean };

const NO_ANSWER_MS = 15_000;
const KEY_MS = 120_000;
/** Refusals from in front of a route, in the app's own words. */
const REFUSED: Record<string, string> = {
  wrong_origin: 'Pentad did not accept this from here. Nothing was changed. Open the app at its own address and try again.',
  too_many_changes: 'Too many changes in a minute. Nothing was changed. Wait a moment, then tap again.',
};
/** The first tap is still being done, or was turned away before it began: only its own key may ask again. */
const SAME_KEY = new Set(['in_progress', 'too_many_changes']);

type Body = { error?: { code?: string; message?: string } } | null;
/** The answer and all of its body, or a failure after 15 seconds: a request that hangs, at its start or half-way, never holds a button. */
async function answered(path: string, init: RequestInit): Promise<{ res: Response; answer: Body }> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, no) => { timer = setTimeout(() => { stop.abort(); no(new Error('no answer')); }, NO_ANSWER_MS); });
  const whole = async (): Promise<{ res: Response; answer: Body }> => {
    const res = await fetch(path, { ...init, signal: stop.signal });
    // The sign-in's redirect has no body to read.
    const text = res.type === 'opaqueredirect' ? '' : await res.text();
    try { return { res, answer: JSON.parse(text) as Body }; } catch { return { res, answer: null }; }
  };
  try { return await Promise.race([whole(), late]); } finally { clearTimeout(timer); }
}

/** One change, with the key that makes a repeat of it harmless (API-002). */
async function post(path: string, key: string, { method = 'POST', body }: Change = {}): Promise<Sent> {
  let res: Response, answer: Body;
  try {
    // `keepalive` lets a change finish when the app is put away in the same moment.
    ({ res, answer } = await answered(path, { method, redirect: 'manual', keepalive: true, headers: { accept: 'application/json', 'content-type': 'application/json', 'idempotency-key': key }, body: JSON.stringify(body ?? {}) }));
  } catch {
    return { ok: false, code: null, unsure: true, message: 'No answer came back. Try again: the same tap is never done twice.' };
  }
  // The sign-in answered, so the change never reached its route.
  const signedOut = { ok: false, code: 'signed_out', unsure: false, message: 'You are signed out. Nothing was sent. Open Pentad again to sign in.' } as const;
  const { message: said, code = null } = answer?.error ?? {};
  // The one 401 that a route gives: the passkey's proof was wrong.
  if (res.type === 'opaqueredirect' || (res.status === 401 && code !== 'proof_wrong')) return signedOut;
  if (res.status === 403 && !(code && code in REFUSED)) return signedOut;
  if (res.ok && answer) return { ok: true, data: answer };
  return { ok: false, code, unsure: !said || (code !== null && SAME_KEY.has(code)), message: (code && REFUSED[code]) ?? said ?? 'Something went wrong. Check what happened before trying again.' };
}

/** A change that no screen waits for: whether it was done, was refused, or cannot be known. */
export const send = async (path: string): Promise<'done' | 'refused' | 'unknown'> => {
  const sent = await post(path, crypto.randomUUID());
  return sent.ok ? 'done' : sent.unsure ? 'unknown' : 'refused';
};

// Kept here and not in a screen: a screen can be drawn again, or left and opened again, while a change has no answer yet.
const running = new Set<string>();
/** Keys of changes with no sure answer, by what they are about: "/api/proposals/<id>" for approve, confirm and skip. */
const waiting = new Map<string, Map<string, { key: string; at: number }>>();
const subject = (path: string): string => path.split('/').slice(0, 4).join('/');
const waitingKey = (path: string, what: string): string | null => {
  const w = waiting.get(subject(path))?.get(what);
  return w && Date.now() - w.at < KEY_MS ? w.key : null;
};
/** An old key brings back an old answer. So once anything about a proposal or an order is known for sure, its waiting keys are gone. */
export const settled = (path: string): void => { waiting.delete(subject(path)); };

interface Problem { message: string; code: string | null }
interface Changing { change: (path: string, c?: Change) => Promise<Sent>; busy: boolean; problem: string | null; code: string | null; clear: () => void }

/** A button's change: one at a time to an address, and after no answer the next tap repeats the same one. `done` names the shape it expects. */
export function useChange(done: (data: never) => void): Changing {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Problem | null>(null);
  const clear = useCallback(() => setFailed(null), []);
  const change = useCallback(async (path: string, c: Change = {}): Promise<Sent> => {
    if (running.has(path)) { const early = { ok: false, unsure: true, message: 'The first tap is still being sent. Wait for its answer.', code: 'running' } as const; setFailed(early); return early; }
    running.add(path);
    setBusy(true);
    setFailed(null);
    const what = `${c.method ?? 'POST'} ${path} ${JSON.stringify(c.body ?? {})}`;
    const key = waitingKey(path, what) ?? crypto.randomUUID();
    const sent = await post(path, key, c);
    if (sent.ok || !sent.unsure) settled(path);
    else {
      const about = waiting.get(subject(path)) ?? new Map<string, { key: string; at: number }>();
      // Two minutes from the first tap, however often it is repeated.
      if (about.get(what)?.key !== key) about.set(what, { key, at: Date.now() });
      waiting.set(subject(path), about);
    }
    running.delete(path);
    setBusy(false);
    if (sent.ok) done(sent.data as never); else setFailed(sent);
    return sent;
  }, [done]);
  return { change, clear, busy, problem: failed?.message ?? null, code: failed?.code ?? null };
}

/**
 * The switch. Doing it twice does no harm, but an old answer would: it could say "stopped" when trading goes on. So every
 * tap has its own key, goes at once whatever is still running, and only the answer to the last tap counts.
 */
export function useSwitch(done: (data: never) => void, unknown: () => void): Changing {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Problem | null>(null);
  const last = useRef(0);
  const clear = useCallback(() => setFailed(null), []);
  const change = useCallback(async (path: string, c: Change = {}): Promise<Sent> => {
    const tap = ++last.current;
    setBusy(true);
    setFailed(null);
    let sent = await post(path, crypto.randomUUID(), c);
    // An answer that does not say how the switch stands says nothing.
    const said = sent.ok ? (sent.data as { done?: unknown; switch?: { on?: unknown } }) : null;
    if (said && (typeof said.switch?.on !== 'boolean' || (path === '/api/switch' && typeof said.done !== 'boolean'))) sent = { ok: false, code: null, unsure: true, message: '' };
    if (tap !== last.current) return sent;
    setBusy(false);
    if (sent.ok) { done(sent.data as never); return sent; }
    const known = !sent.unsure || sent.code === 'too_many_changes';
    setFailed({ code: sent.code, message: known ? sent.message : "We couldn't confirm it. Tap again." });
    if (!known) unknown();
    return sent;
  }, [done, unknown]);
  return { change, clear, busy, problem: failed?.message ?? null, code: failed?.code ?? null };
}
