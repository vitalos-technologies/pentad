// One message to one device (ALR-002): the Web Push standard. The text is encrypted for that device alone (RFC 8291, RFC 8188), and
// the push service knows us by our own key (VAPID, RFC 8292). Nothing here reads the database.
export interface Device { endpoint: string; /** The device's public key and its shared secret, as the browser gives them. */ p256dh: string; auth: string }
export interface Keys { publicKey: string; privateKey: string; /** Where the push service can reach us: an https or mailto address. */ subject: string }
export type Sent = 'ok' | 'gone' | { failed: string };

const bytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export const base64url = (b: ArrayBuffer | Uint8Array): string => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const utf8 = (text: string): Uint8Array<ArrayBuffer> => new TextEncoder().encode(text);
const joined = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; } return all; };

/** The push services of the browsers there are. An address anywhere else is never stored and never called. */
const SERVICES = ['fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com'];
export function isPushService(endpoint: string): boolean {
  if (!URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return protocol === 'https:' && !port && !username && !password && SERVICES.some(s => (s.startsWith('.') ? hostname.endsWith(s) : hostname === s));
}
/** Whether a browser's keys have the right form: a point on the curve, and 16 bytes. */
export async function isDeviceKey(p256dh: string, auth: string): Promise<boolean> {
  try { await theirKey(p256dh); return bytes(auth).length === 16; } catch { return false; }
}

const CURVE = { name: 'ECDH', namedCurve: 'P-256' };
const theirKey = (raw: string): Promise<CryptoKey> => crypto.subtle.importKey('raw', bytes(raw), CURVE, false, []);
async function derived(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** The body, in one record. `ours` and `salt` are new for every message; a test gives those of the standard's own example. */
export async function encrypted(text: string, device: Device, ours?: CryptoKeyPair, salt: Uint8Array<ArrayBuffer> = crypto.getRandomValues(new Uint8Array(16))): Promise<Uint8Array<ArrayBuffer>> {
  const pair = ours ?? await crypto.subtle.generateKey(CURVE, true, ['deriveBits']) as CryptoKeyPair;
  const mine = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), theirs = bytes(device.p256dh);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await theirKey(device.p256dh) } as unknown as Parameters<SubtleCrypto['deriveBits']>[0], pair.privateKey, 256));
  const secret = await derived(shared, bytes(device.auth), joined(utf8('WebPush: info\0'), theirs, mine), 32);
  const key = await crypto.subtle.importKey('raw', await derived(secret, salt, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await derived(secret, salt, utf8('Content-Encoding: nonce\0'), 12);
  const box = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, joined(utf8(text), Uint8Array.of(2))));
  return joined(salt, Uint8Array.of(0, 0, 16, 0, mine.length), mine, box);
}

/** Who sends, signed for one push service for 12 hours. */
export async function vapid(endpoint: string, keys: Keys, now: number): Promise<string> {
  const point = bytes(keys.publicKey), part = (from: number): string => base64url(point.slice(from, from + 32));
  const key = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: part(1), y: part(33), d: keys.privateKey }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const told = [{ typ: 'JWT', alg: 'ES256' }, { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: keys.subject }].map(o => base64url(utf8(JSON.stringify(o)))).join('.');
  return `vapid t=${told}.${base64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(told)))}, k=${keys.publicKey}`;
}

export interface Message { text: string; /** One word for the message: a newer one with the same word takes its place while the phone is off. */ topic: string; /** How many seconds it is worth delivering. */ ttl: number }
const TIMEOUT_MS = 10_000;

/** Never throws. What failed is said without the address, which is a secret of the device. */
export async function send(device: Device, message: Message, keys: Keys, now: number, transport: typeof fetch = (...a) => fetch(...a)): Promise<Sent> {
  if (!isPushService(device.endpoint)) return { failed: 'not a push service' };
  try {
    const res = await transport(device.endpoint, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), body: await encrypted(message.text, device),
      headers: { authorization: await vapid(device.endpoint, keys, now), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(message.ttl), urgency: 'high', topic: message.topic },
    });
    await res.body?.cancel();
    return res.ok ? 'ok' : res.status === 404 || res.status === 410 ? 'gone' : { failed: String(res.status) };
  } catch (error) {
    return { failed: error instanceof Error ? error.name : 'unknown' };
  }
}
