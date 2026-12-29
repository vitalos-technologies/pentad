// The Owner's phone in the tests: the rows a proof leaves behind, for tests that are about something else, and a phone that really signs.
import { fromBase64url, toBase64url } from '@pentad/core/passkey';
import type { NewPasskey, PasskeyChallenge, Proof } from '@pentad/shared/schemas';
import type { About, Prover } from '../src/broker/passkeys.ts';

const run = (db: D1Database, table: string, row: Record<string, string | number | null>): Promise<unknown> =>
  db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) SELECT ${Object.keys(row).map(() => '?').join(', ')} WHERE NOT EXISTS (SELECT 1 FROM ${table} WHERE id = ?)`).bind(...Object.values(row), row.id!).run();

/** Later than any time that a test writes, the ones that are only a letter included. */
const LAST = '~';
/** Every question about this account is answered by a passkey that was asked just now. */
export const willing = (db: D1Database, mode = 'paper'): Prover => async (accountId, about: About, now) => {
  const id = crypto.randomUUID(), key = `key-${accountId}`, same = { account_id: accountId, host: 'h', generation: 1 };
  await run(db, 'passkeys', { id: key, ...same, public_key: 'k', name: 'Phone', created_at: now });
  await run(db, 'passkey_challenges', { id, ...same, purpose: about.purpose, subject_id: 'subject' in about ? about.subject : null, terms_hash: 'termsHash' in about ? about.termsHash : null, mode, expires_at: LAST, created_at: now });
  return { until: LAST, use: time => ({ id: `use-${id}`, challenge_id: id, passkey_id: key, sign_count: 0, created_at: time }) };
};
/** The rows of a yes to a proposal, written straight into the journal at `now`. */
export async function sayYes(db: D1Database, proposalId: string, now: string): Promise<void> {
  const accountId = (await db.prepare('SELECT account_id AS id FROM proposals WHERE id = ?').bind(proposalId).first<string>('id'))!;
  const proof = await willing(db)(accountId, { purpose: 'confirm', subject: proposalId, termsHash: 'h' }, now);
  if ('use' in proof) await run(db, 'passkey_uses', proof.use(now));
}

const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const sha = async (b: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const join = (...parts: (Uint8Array | number[])[]): Uint8Array<ArrayBuffer> => Uint8Array.from(parts.flatMap(p => [...p]));
/** The way a phone writes a signature: DER. */
function der(raw: Uint8Array): Uint8Array {
  const number = (b: Uint8Array): number[] => { let d = [...b]; while (d.length > 1 && d[0] === 0) d = d.slice(1); if (d[0]! >= 0x80) d = [0, ...d]; return [2, d.length, ...d]; };
  const body = [...number(raw.subarray(0, 32)), ...number(raw.subarray(32))];
  return Uint8Array.from([0x30, body.length, ...body]);
}
export interface Phone { id: string; counter: number; sign(challenge: string, over?: { origin?: string; host?: string; flags?: number; type?: string }): Promise<Proof>; make(ask: Pick<PasskeyChallenge, 'challenge'>, name: string, proof?: Proof | null): Promise<NewPasskey> }

/** A device with one passkey. With a `counter` above zero it counts up each time, as some do. */
export async function phone(origin: string, counter = 0): Promise<Phone> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const point = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), id = crypto.getRandomValues(new Uint8Array(20)), here = new URL(origin).hostname;
  const said = (type: string, challenge: string, from: string): Uint8Array<ArrayBuffer> => utf8(JSON.stringify({ type, challenge, origin: from, crossOrigin: false }));
  const head = async (host: string, flags: number, count: number): Promise<Uint8Array<ArrayBuffer>> => { const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, count); return join(await sha(utf8(host)), [flags], n); };
  const self: Phone = {
    id: toBase64url(id), counter,
    async sign(challenge, { origin: from = origin, host = here, flags = 0x1d, type = 'webauthn.get' } = {}) {
      const client = said(type, challenge, from), data = await head(host, flags, self.counter ? ++self.counter : 0);
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, join(data, await sha(client))));
      return { passkey_id: self.id, client_data: toBase64url(client), authenticator_data: toBase64url(data), signature: toBase64url(der(raw)) };
    },
    async make(ask, name, proof = null) {
      const key = join([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 0x20], point.subarray(1, 33), [0x22, 0x58, 0x20], point.subarray(33));
      const data = join(await head(here, 0x5d, self.counter), new Uint8Array(16), [0, id.length], id, key);
      return { name, id: self.id, client_data: toBase64url(said('webauthn.create', ask.challenge, origin)), authenticator_data: toBase64url(data), proof, code: null };
    },
  };
  return self;
}
export const bent = (text: string): string => { const b = fromBase64url(text)!; b[b.length - 1]! ^= 1; return toBase64url(b); };

export const STATE = 'passkeys/state.json';
export const setState = (raw: R2Bucket, passkey_has_existed: 'no' | 'yes', generation = 1): Promise<unknown> => raw.put(STATE, JSON.stringify({ passkey_has_existed, generation }));
const phones = new Map<string, Promise<Phone>>();
/** The phone whose passkey the account has already. */
export const ownPhone = (db: D1Database, raw: R2Bucket, accountId: string, origin: string, counter = 0): Promise<Phone> => { const has = phones.get(accountId) ?? registered(db, raw, accountId, origin, counter); phones.set(accountId, has); return has; };
async function registered(db: D1Database, raw: R2Bucket, accountId: string, origin: string, counter: number): Promise<Phone> {
  const p = await phone(origin, counter), made = await p.make({ challenge: 'x' }, 'Phone'), data = fromBase64url(made.authenticator_data)!;
  await setState(raw, 'yes');
  await run(db, 'passkeys', { id: p.id, account_id: accountId, host: new URL(origin).hostname, public_key: toBase64url(join([4], data.subarray(85, 117), data.subarray(120))), name: 'Phone', generation: 1, created_at: '2026-12-01T10:00:00Z' });
  return p;
}
type Post = (path: string, body?: unknown, key?: string) => Promise<Response>;
/** Sends as the app does: before a confirm the question for its figures, then the phone's answer with them. A body that says something of a proof itself goes as it is. */
export const tapping = (post: Post, owner: () => Promise<Phone>): Post => {
  let own: Promise<Phone> | null = null;
  return async (path, body = {}, key) => {
    if (!path.endsWith('/confirm') || typeof body !== 'object' || body === null || 'proof' in body) return post(path, body, key);
    const p = await (own ??= owner()), asked = await post(path.replace(/confirm$/, 'challenge'), body);
    return post(path, asked.ok ? { ...body, proof: await p.sign((await asked.json<{ challenge: string }>()).challenge) } : body, key);
  };
};
