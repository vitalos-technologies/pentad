import { useCallback, useEffect, useRef, useState } from 'react';
import type { LimitChange } from '@pentad/core/limits';
import type { AcceptSent, Apart, ConfirmBody, ConfirmResult, ConfirmSent, Differences, Limits, LimitsSent, NewCode, NewPasskey, OrderChallenge, PasskeyChallenge, Proof, SwitchChange } from '@pentad/shared/schemas';
import { useChange } from './change.ts';
import { apiPath } from './routes.ts';

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
const text = (b: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const allowed = (ids: readonly string[]): PublicKeyCredentialDescriptor[] => ids.map(id => ({ type: 'public-key', id: bytes(id) }));

type Asked<T> = { ok: true; value: T } | { ok: false; message: string };
const ELSEWHERE = { ok: false, message: 'Passkeys work only at Pentad’s own address. Open the app there.' } as const;
let open: AbortController | null = null;
/** A second tap in the same moment, before the button is off, asks nothing. */
const already = (): boolean => open !== null && !open.signal.aborted;
/** One question to the phone at a time, so a new one ends the last. The browser gives one reason for "cancelled", "too late" and "none here", so the words name all three. */
async function ask<T>(rpId: string, question: (signal: AbortSignal) => Promise<T>): Promise<Asked<T>> {
  if (rpId !== window.location.hostname) return ELSEWHERE;
  if (!('PublicKeyCredential' in window)) return { ok: false, message: 'This browser has no passkeys. Open Pentad in another one.' };
  open?.abort();
  const mine = (open = new AbortController());
  try { return { ok: true, value: await question(mine.signal) }; } catch (e) {
    const why = (e as Partial<Error> | null)?.name;
    if (why === 'InvalidStateError') return { ok: false, message: 'This device already has a passkey for Pentad.' };
    if (why === 'SecurityError') return ELSEWHERE;
    return { ok: false, message: 'The passkey check was cancelled, took too long, or found no passkey on this device. Tap again to go on.' };
  } finally { if (open === mine) open = null; }
}

const prove = (rpId: string, { challenge, passkey_ids }: Pick<OrderChallenge, 'challenge' | 'passkey_ids'>): Promise<Asked<Proof>> => ask(rpId, async signal => {
  const c = (await navigator.credentials.get({ signal, publicKey: { challenge: bytes(challenge), rpId, allowCredentials: allowed(passkey_ids), userVerification: 'required' } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAssertionResponse;
  return { passkey_id: text(c.rawId), client_data: text(r.clientDataJSON), authenticator_data: text(r.authenticatorData), signature: text(r.signature) };
});

/** `residentKey` makes it one that Google and Apple copy to a new phone (ADR-018, section 3). */
const make = (a: PasskeyChallenge): Promise<Asked<Omit<NewPasskey, 'name' | 'proof' | 'code'>>> => ask(a.rp_id, async signal => {
  const c = (await navigator.credentials.create({ signal, publicKey: {
    challenge: bytes(a.challenge), rp: { id: a.rp_id, name: 'Pentad' }, user: { id: bytes(a.user_id), name: 'Pentad', displayName: 'Pentad' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, attestation: 'none', excludeCredentials: allowed(a.existing_ids),
  } })) as PublicKeyCredential;
  const r = c.response as AuthenticatorAttestationResponse;
  return { id: text(c.rawId), client_data: text(r.clientDataJSON), authenticator_data: text(r.getAuthenticatorData()) };
});

/** A challenge lasts 5 minutes at the Worker. */
const FRESH_MS = 270_000;
const ignore = (): void => { /* what comes next reads the answer itself */ };

/** Leaving the screen is a no: a question that is open ends, and none opens over another screen. */
function useHere(): () => boolean {
  const here = useRef(false);
  useEffect(() => { here.current = true; return () => { here.current = false; open?.abort(); }; }, []);
  return useCallback(() => here.current, []);
}

/**
 * What a change that needs a passkey has so far. Kept here and not in the screen, as with every change. A challenge the phone
 * did not answer is asked again at the next tap, at once: a browser may refuse the question when it comes too long after the tap.
 */
const held = new Map<string, { about: string; ask: OrderChallenge; at: number; proof: Proof | null }>();
/** What it was for has moved on, or the proof is spent: nothing kept for it is of use. */
export const letGo = (path: string): void => { held.delete(path); };

interface Proving { get: (body: object) => Promise<{ proof: Proof } | null>; busy: boolean; touching: boolean; problem: string | null; code: string | null; clear: () => void }

/** A proof for exactly this body, from the challenge at `path`; null when there is none, and `problem` says why, after `nothing`. */
function useProof(path: string, nothing: string): Proving {
  const { change: challenge, clear: clearAsking, busy, problem, code } = useChange(ignore);
  const [touching, setTouching] = useState(false);
  const [untouched, setUntouched] = useState<string | null>(null);
  const here = useHere();
  const clear = useCallback(() => { clearAsking(); setUntouched(null); }, [clearAsking]);
  const get = useCallback(async (body: object): Promise<{ proof: Proof } | null> => {
    clear();
    const about = JSON.stringify(body);
    let h = held.get(path);
    if (h && (h.about !== about || (!h.proof && Date.now() - h.at > FRESH_MS))) h = undefined;
    if (!h) {
      const a = await challenge(`${path}/challenge`, { body });
      if (!a.ok) { if (a.unsure && !a.code) setUntouched(`${nothing} No answer came back. Try again.`); return null; }
      h = { about, ask: a.data as OrderChallenge, at: Date.now(), proof: null };
      held.set(path, h);
    }
    if (!h.proof) {
      if (!here() || already()) return null;
      setTouching(true);
      const p = await prove(h.ask.rp_id, h.ask);
      setTouching(false);
      if (!p.ok) { setUntouched(`${nothing} ${p.message}`); return null; }
      h.proof = p.value;
    }
    return { proof: h.proof };
  }, [path, nothing, challenge, clear, here]);
  return { get, clear, touching, busy: busy || touching, problem: untouched ?? problem, code };
}

/** The sample has no passkeys, and its changes go nowhere. */
const NO_PROOF = { proof: null };

interface Confirming extends Omit<Proving, 'get'> { confirm: (figures: ConfirmBody) => Promise<void> }

/** Confirm order: the passkey's proof for these figures, then the order. A proof with no answer goes again as it is: then the Worker finds the order, or uses the proof for the first time. */
export function useConfirm(id: string, sample: boolean, done: (r: ConfirmResult) => void): Confirming {
  const path = apiPath('proposals', id);
  const { get, clear: clearProving, ...proving } = useProof(path, 'Nothing was sent.');
  const { change: send, clear: clearSending, ...sending } = useChange(done);
  const clear = useCallback(() => { clearProving(); clearSending(); }, [clearProving, clearSending]);
  const confirm = useCallback(async (figures: ConfirmBody): Promise<void> => {
    clear();
    const got = sample ? NO_PROOF : await get(figures);
    if (!got) return;
    const sent = await send(`${path}/confirm`, { body: { ...figures, ...got } satisfies ConfirmSent });
    if (sent.ok || !sent.unsure) letGo(path);
  }, [path, sample, get, send, clear]);
  return { confirm, clear, touching: proving.touching, busy: proving.busy || sending.busy, problem: proving.problem ?? sending.problem, code: proving.code ?? sending.code };
}

/** Resume trading: the proof for the stop that the screen shows, then `send`. It goes once: after no answer the screen reads what is true, and another tap takes a new touch. */
export function useResume(sample: boolean, send: (body: SwitchChange) => Promise<unknown>): Omit<Proving, 'get'> & { resume: (ends: string) => Promise<void> } {
  const { get, ...proving } = useProof('/api/switch', 'Trading is still stopped.');
  const resume = useCallback(async (ends: string): Promise<void> => {
    const got = sample ? NO_PROOF : await get({ ends });
    if (!got) return;
    letGo('/api/switch');
    await send({ state: 'off', ends, ...got });
  }, [sample, get, send]);
  return { resume, ...proving };
}

/** Accept Alpaca's figures: the proof for exactly the differences and the orders on the screen, then those. As with an order, a proof with no answer goes again as it is. */
export function useAccept(done: (a: Differences) => void): Omit<Proving, 'get' | 'clear'> & { accept: (apart: Apart) => Promise<void> } {
  const { get, ...proving } = useProof('/api/differences', 'Nothing was accepted.');
  const { change: send, clear, ...sending } = useChange(done);
  const accept = useCallback(async (apart: Apart): Promise<void> => {
    clear();
    const got = await get(apart);
    if (!got) return;
    const sent = await send('/api/differences/accept', { body: { ...apart, ...got } satisfies AcceptSent });
    if (sent.ok || !sent.unsure) letGo('/api/differences');
  }, [get, send, clear]);
  return { accept, touching: proving.touching, busy: proving.busy || sending.busy, problem: proving.problem ?? sending.problem, code: proving.code ?? sending.code };
}

/** The Owner's limits: a raise takes the proof for exactly these values, and lowering none. As with an order, a proof with no answer goes again as it is. */
export function useLimits(done: (a: Limits) => void): Omit<Proving, 'get'> & { change: (changes: readonly LimitChange[], raised: boolean) => Promise<void> } {
  const { get, clear: clearProving, ...proving } = useProof('/api/limits', 'Nothing was changed.');
  const { change: send, clear: clearSending, ...sending } = useChange(done);
  const clear = useCallback(() => { clearProving(); clearSending(); }, [clearProving, clearSending]);
  const change = useCallback(async (changes: readonly LimitChange[], raised: boolean): Promise<void> => {
    clear();
    const got = raised ? await get({ changes }) : NO_PROOF;
    if (!got) return;
    const sent = await send('/api/limits', { body: { changes: [...changes], ...got } satisfies LimitsSent });
    if (sent.ok || !sent.unsure) letGo('/api/limits');
  }, [get, send, clear]);
  return { change, clear, touching: proving.touching, busy: proving.busy || sending.busy, problem: proving.problem ?? sending.problem, code: proving.code ?? sending.code };
}

/** A new recovery code without a new passkey: the proof, then the code, which is shown once. After no answer another tap takes a new touch and brings another code. */
export function useNewCode(done: (a: NewCode) => void): Omit<Proving, 'get'> & { ask: () => Promise<void> } {
  const { get, ...proving } = useProof('/api/passkeys/code', 'No new code was made.');
  const { change, busy, problem } = useChange(done);
  const ask = useCallback(async (): Promise<void> => {
    const got = await get({});
    if (!got) return;
    letGo('/api/passkeys/code');
    await change('/api/passkeys/code', { body: got });
  }, [get, change]);
  return { ...proving, ask, busy: proving.busy || busy, problem: proving.problem ?? problem };
}

interface Adding { add: (name: string, code: string | null) => Promise<void>; busy: boolean; touching: 'old' | 'new' | null; problem: string | null }

/** Makes a passkey: the proof from one the Owner has, where the Worker asks for it, then the new one. With the recovery code, while a reset is open, no old one is asked for. A step already done is not asked for again. */
export function useAdd(done: (a: NewCode) => void, lost: () => void): Adding {
  const asking = useChange(ignore), saving = useChange(done);
  const [touching, setTouching] = useState<'old' | 'new' | null>(null);
  const [untouched, setUntouched] = useState<string | null>(null);
  const so = useRef<{ code: string | null; ask: PasskeyChallenge; at: number; proof: Proof | null; body: NewPasskey | null } | null>(null);
  const here = useHere();
  const { change: challenge, clear: clearAsking } = asking, { change: save, clear: clearSaving } = saving;
  const add = useCallback(async (name: string, code: string | null): Promise<void> => {
    if (already()) return;
    clearAsking(); clearSaving(); setUntouched(null);
    if (so.current && !so.current.body && (so.current.code !== code || Date.now() - so.current.at > FRESH_MS)) so.current = null;
    if (!so.current) {
      const a = await challenge('/api/passkeys/challenge', { body: { with: code ? 'code' : 'passkey' } });
      if (!a.ok) return;
      so.current = { code, ask: a.data as PasskeyChallenge, at: Date.now(), proof: null, body: null };
    }
    const now = so.current;
    if (!here()) return;
    if (now.ask.prove && !now.proof) {
      setTouching('old');
      const p = await prove(now.ask.rp_id, now.ask.prove);
      setTouching(null);
      if (!p.ok) { setUntouched(`Nothing was added. ${p.message}`); return; }
      now.proof = p.value;
      if (!here()) return;
    }
    if (!now.body) {
      setTouching('new');
      const made = await make(now.ask);
      setTouching(null);
      if (!made.ok) { setUntouched(`Nothing was added. ${made.message}`); return; }
      now.body = { name, ...made.value, proof: now.proof, code };
    }
    const sent = await save('/api/passkeys', { body: now.body });
    // The first try got there, and its answer is not kept, because the recovery code was in it.
    const got = !sent.ok && sent.code === 'in_progress';
    if (sent.ok || !sent.unsure || got) so.current = null;
    if (got) { clearSaving(); lost(); }
  }, [challenge, save, clearAsking, clearSaving, here, lost]);
  return { add, touching, busy: asking.busy || touching !== null || saving.busy, problem: untouched ?? asking.problem ?? saving.problem };
}
