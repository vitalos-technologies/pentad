// The passkey's proof (ADR-018, sections 1, 2 and 5). ES256 and nothing else, checked with WebCrypto. Every byte string comes as
// base64url without padding. Whatever is not exactly in the expected form is refused, and nothing here throws.

/** What a proof has to answer: our question, and the exact place it was asked from. */
export interface Asked { challenge: string; origin: string; host: string }
export interface Signed { clientData: string; authenticatorData: string; signature: string }
/** The public key as stored: the curve point, 65 bytes. `signCount` is the highest counter seen so far. */
export interface StoredKey { publicKey: string; signCount: number }
export type Refusal = 'form' | 'type' | 'challenge' | 'origin' | 'host' | 'not_verified' | 'counter' | 'signature';
export type Proved = { ok: true; signCount: number } | { ok: false; why: Refusal };

type Bytes = Uint8Array<ArrayBuffer>;
const no = (why: Refusal): { ok: false; why: Refusal } => ({ ok: false, why });
const ES256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

export function toBase64url(bytes: Uint8Array): string {
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Null for anything that `toBase64url` would not have written. */
export function fromBase64url(text: string): Bytes | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  return toBase64url(bytes) === text ? bytes : null;
}

const sha256 = async (bytes: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

/** The figures of an order, as one short text that is stored with its challenge. */
export const termsHash = async (terms: readonly (string | null)[]): Promise<string> => toBase64url(await sha256(utf8(JSON.stringify(terms))));

/** What the browser says it signed. Null when it is right. */
function wrongClientData(bytes: Bytes, type: 'webauthn.get' | 'webauthn.create', asked: Asked): Refusal | null {
  let said: unknown;
  try { said = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)); } catch { return 'form'; }
  if (typeof said !== 'object' || said === null || Array.isArray(said)) return 'form';
  const { type: t, challenge, origin, crossOrigin } = said as Record<string, unknown>;
  if (t !== type) return 'type';
  if (challenge !== asked.challenge) return 'challenge';
  return origin === asked.origin && (crossOrigin === undefined || crossOrigin === false) ? null : 'origin';
}

const PRESENT = 0x01, VERIFIED = 0x04, NEW_KEY = 0x40;
/** The two flags that say a passkey may be, or is, copied to the Owner's other devices. They change nothing here. */
const COPIED = 0x18;
const HEAD = 37;

/** The first 37 bytes: whose host it is for, what the phone checked, and its counter. */
async function readHead(data: Bytes, host: string, extra: 0 | typeof NEW_KEY): Promise<{ why: Refusal } | { signCount: number }> {
  if (data.length < HEAD) return { why: 'form' };
  if (!same(data.subarray(0, 32), await sha256(utf8(host)))) return { why: 'host' };
  const flags = data[32]!;
  if ((flags & (PRESENT | VERIFIED)) !== (PRESENT | VERIFIED)) return { why: 'not_verified' };
  // No extension is asked for, so none may be there; nor any flag that has no meaning.
  if ((flags & ~COPIED) !== (PRESENT | VERIFIED | extra)) return { why: 'form' };
  return { signCount: new DataView(data.buffer, data.byteOffset).getUint32(33) };
}

/** The signature as DER, the way a phone gives it, to the 64 bytes that WebCrypto takes. */
function rawSignature(der: Bytes): Bytes | null {
  const raw = new Uint8Array(64);
  let at = 2;
  if (der[0] !== 0x30 || der[1] !== der.length - 2 || der[1] > 70) return null;
  for (const end of [32, 64]) {
    const size = der[at + 1] ?? 0;
    const number = der.subarray(at + 2, at + 2 + size);
    if (der[at] !== 0x02 || size === 0 || number.length !== size || number[0]! >= 0x80) return null;
    const padded = number[0] === 0 && size > 1;
    if (padded && number[1]! < 0x80) return null; // a zero that is not needed
    const digits = padded ? number.subarray(1) : number;
    if (digits.length > 32) return null;
    raw.set(digits, end - digits.length);
    at += 2 + size;
  }
  return at === der.length ? raw : null;
}

type VerifyKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
const importKey = (point: Bytes): Promise<VerifyKey | null> => crypto.subtle.importKey('raw', point, ES256, false, ['verify']).catch(() => null);

/** Whether the Owner was there and said yes to this one question (section 1, point 3). Used once and in time are for the caller. */
export async function checkProof(asked: Asked, signed: Signed, stored: StoredKey): Promise<Proved> {
  const [client, data, der, point] = [signed.clientData, signed.authenticatorData, signed.signature, stored.publicKey].map(fromBase64url);
  if (!client || !data || !der || !point) return no('form');
  const wrong = wrongClientData(client, 'webauthn.get', asked);
  if (wrong) return no(wrong);
  const head = await readHead(data, asked.host, 0);
  if ('why' in head) return no(head.why);
  if (data.length !== HEAD) return no('form');
  const signature = rawSignature(der), key = await importKey(point);
  if (!signature || !key) return no('form');
  const covered = new Uint8Array(HEAD + 32);
  covered.set(data);
  covered.set(await sha256(client), HEAD);
  if (!(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, covered))) return no('signature');
  // Many passkeys always say zero. One that counts has to count up.
  if ((head.signCount > 0 || stored.signCount > 0) && head.signCount <= stored.signCount) return no('counter');
  return { ok: true, signCount: head.signCount };
}

/** An ES256 key as WebAuthn writes it: 77 bytes, always these, with x and y at 10 and 45. */
const KEY_SIZE = 77;
const KEY_START = [0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21, 0x58, 0x20], KEY_MIDDLE = [0x22, 0x58, 0x20];

/** Reads a new passkey's key out of what the browser made (section 2). `id` has to be the one inside. */
export async function readNewPasskey(asked: Asked, made: { id: string; clientData: string; authenticatorData: string }): Promise<({ ok: true } & StoredKey) | { ok: false; why: Refusal }> {
  const [id, client, data] = [made.id, made.clientData, made.authenticatorData].map(fromBase64url);
  if (!id?.length || !client || !data) return no('form');
  const wrong = wrongClientData(client, 'webauthn.create', asked);
  if (wrong) return no(wrong);
  const head = await readHead(data, asked.host, NEW_KEY);
  if ('why' in head) return no(head.why);
  // Sixteen bytes name the maker, which nobody asks about; then the id with its length, then the key, and nothing after it.
  const idAt = HEAD + 18, keyAt = idAt + id.length;
  if (data.length !== keyAt + KEY_SIZE || new DataView(data.buffer, data.byteOffset).getUint16(HEAD + 16) !== id.length || !same(data.subarray(idAt, keyAt), id)) return no('form');
  const key = data.subarray(keyAt);
  if (!same(key.subarray(0, 10), Uint8Array.from(KEY_START)) || !same(key.subarray(42, 45), Uint8Array.from(KEY_MIDDLE))) return no('form');
  const point = Uint8Array.from([0x04, ...key.subarray(10, 42), ...key.subarray(45)]);
  return (await importKey(point)) ? { ok: true, publicKey: toBase64url(point), signCount: head.signCount } : no('form');
}
