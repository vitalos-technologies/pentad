// SEC-014, SEC-015: a proof counts only when everything about it is right. The phone here is Node's own crypto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { checkProof, fromBase64url, readNewPasskey, termsHash, toBase64url, type Asked } from '../src/passkey.ts';

const b64 = (b: Uint8Array): string => Buffer.from(b).toString('base64url');
const hash = (b: string | Uint8Array): Buffer => createHash('sha256').update(b).digest();
const asked: Asked = { challenge: b64(randomBytes(32)), origin: 'https://pentad.example.workers.dev', host: 'pentad.example.workers.dev' };

const phone = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwk = publicKey.export({ format: 'jwk' }), x = Buffer.from(jwk.x!, 'base64url'), y = Buffer.from(jwk.y!, 'base64url');
  return { privateKey, x, y, id: randomBytes(20), stored: { publicKey: b64(Buffer.concat([Buffer.from([4]), x, y])), signCount: 0 } };
};
type Phone = ReturnType<typeof phone>;
const head = (host: string, flags: number, count: number): Buffer => { const n = Buffer.alloc(4); n.writeUInt32BE(count); return Buffer.concat([hash(host), Buffer.from([flags]), n]); };
const says = (over: object = {}, type = 'webauthn.get'): Buffer => Buffer.from(JSON.stringify({ type, challenge: asked.challenge, origin: asked.origin, crossOrigin: false, ...over }));
const prove = (p: Phone, { client = says(), data = head(asked.host, 0x1d, 0) }: { client?: Buffer; data?: Buffer } = {}) =>
  ({ clientData: b64(client), authenticatorData: b64(data), signature: b64(sign('sha256', Buffer.concat([data, hash(client)]), p.privateKey)) });

test('a right proof is accepted, every time, whatever the length of its signature', async () => {
  const p = phone();
  for (let i = 0; i < 200; i++) assert.deepEqual(await checkProof(asked, prove(p), p.stored), { ok: true, signCount: 0 });
});

test('each thing made wrong by itself is refused, although the signature is right', async () => {
  const p = phone();
  const cases: [string, Parameters<typeof prove>[1], string][] = [
    ['the answer to making a passkey', { client: says({}, 'webauthn.create') }, 'type'],
    ['another challenge', { client: says({ challenge: b64(randomBytes(32)) }) }, 'challenge'],
    ['another site', { client: says({ origin: 'https://pentad.example.workers.dev.evil.example' }) }, 'origin'],
    ['http', { client: says({ origin: 'http://pentad.example.workers.dev' }) }, 'origin'],
    ['inside another page', { client: says({ crossOrigin: true }) }, 'origin'],
    ['crossOrigin in words', { client: says({ crossOrigin: 'false' }) }, 'origin'],
    ['not an object', { client: Buffer.from('[]') }, 'form'],
    ['not JSON', { client: Buffer.from('x') }, 'form'],
    ['another host', { data: head('workers.dev', 0x1d, 0) }, 'host'],
    ['touched, not verified', { data: head(asked.host, 0x01, 0) }, 'not_verified'],
    ['verified, not present', { data: head(asked.host, 0x04, 0) }, 'not_verified'],
    ['a flag without a meaning', { data: head(asked.host, 0x07, 0) }, 'form'],
    ['an extension nobody asked for', { data: Buffer.concat([head(asked.host, 0x85, 0), Buffer.from([0xa0])]) }, 'form'],
    ['a byte too many', { data: Buffer.concat([head(asked.host, 0x05, 0), Buffer.from([0])]) }, 'form'],
    ['too short', { data: head(asked.host, 0x05, 0).subarray(0, 36) }, 'form'],
  ];
  for (const [what, over, why] of cases) assert.deepEqual(await checkProof(asked, prove(p, over), p.stored), { ok: false, why }, what);
});

test('a signature by another key, or over anything else, is refused', async () => {
  const p = phone(), good = prove(p);
  assert.deepEqual(await checkProof(asked, good, phone().stored), { ok: false, why: 'signature' });
  assert.deepEqual(await checkProof(asked, { ...good, authenticatorData: b64(head(asked.host, 0x05, 0)) }, p.stored), { ok: false, why: 'signature' });
  const der = Buffer.from(good.signature, 'base64url');
  for (let i = 0; i < der.length; i++) {
    const bent = Buffer.from(der);
    bent[i]! ^= 1;
    assert.equal((await checkProof(asked, { ...good, signature: b64(bent) }, p.stored)).ok, false, `byte ${i}`);
  }
  // The same two numbers written another way: longer, with a zero in front, with something after them.
  const r = der.subarray(4, 4 + der[3]!), rest = der.subarray(4 + der[3]!);
  for (const [what, bytes] of [
    ['a needless zero', Buffer.concat([Buffer.from([0x30, der[1]! + 1, 0x02, r.length + 1, 0]), r, rest])],
    ['a byte after it', Buffer.concat([der, Buffer.from([0])])], ['a byte after it, counted', Buffer.concat([Buffer.from([0x30, der[1]! + 1]), der.subarray(2), Buffer.from([0])])],
    ['nothing', Buffer.alloc(0)], ['64 plain bytes', randomBytes(64)], ['cut off', der.subarray(0, 40)], ['all zero', Buffer.from([0x30, 6, 2, 1, 0, 2, 1, 0])],
  ] as const) assert.equal((await checkProof(asked, { ...good, signature: b64(bytes) }, p.stored)).ok, false, what);
  // The length that stands before both numbers has to be theirs, one less as little as one more.
  for (const by of [-1, 1]) { const off = Buffer.from(der); off[1]! += by; assert.deepEqual(await checkProof(asked, { ...good, signature: b64(off) }, p.stored), { ok: false, why: 'form' }, `length ${by}`); }
});

test('a number that begins with a high bit needs its zero in front', async () => {
  const p = phone();
  // Signed until the first number is just that, at its edge: a zero and then 0x80. One signature in 256 is.
  let der = Buffer.alloc(0), good = prove(p);
  for (let k = 0; k < 20_000 && !(der[3] === 33 && der[5] === 0x80); k++) { good = prove(p); der = Buffer.from(good.signature, 'base64url'); }
  assert.deepEqual([der[3], der[4], der[5]], [33, 0, 0x80]);
  assert.equal((await checkProof(asked, good, p.stored)).ok, true);
  const bare = Buffer.concat([Buffer.from([0x30, der[1]! - 1, 0x02, 32]), der.subarray(5)]);
  assert.deepEqual(await checkProof(asked, { ...good, signature: b64(bare) }, p.stored), { ok: false, why: 'form' });
});

test('a counter has to count up, and one that always says zero is fine', async () => {
  const p = phone(), at = (count: number) => prove(p, { data: head(asked.host, 0x05, count) });
  for (const [was, now, ok] of [[0, 0, true], [0, 1, true], [5, 6, true], [5, 5, false], [5, 4, false], [5, 0, false], [0, 4_294_967_295, true]] as const) {
    assert.deepEqual(await checkProof(asked, at(now), { ...p.stored, signCount: was }), ok ? { ok, signCount: now } : { ok, why: 'counter' }, `${was} to ${now}`);
  }
});

interface Made { client?: Buffer; flags?: number; id?: Buffer; key?: Buffer; after?: Buffer }
const made = (p: Phone, { client = says({}, 'webauthn.create'), flags = 0x45, id = p.id, key = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), p.x, Buffer.from('225820', 'hex'), p.y]), after = Buffer.alloc(0) }: Made = {}) => {
  const size = Buffer.alloc(2);
  size.writeUInt16BE(id.length);
  return { id: b64(p.id), clientData: b64(client), authenticatorData: b64(Buffer.concat([head(asked.host, flags, 0), Buffer.alloc(16), size, id, key, after])) };
};

test('a new passkey gives its key, and that key then checks its proofs', async () => {
  const p = phone(), read = await readNewPasskey(asked, made(p));
  assert.deepEqual(read, { ok: true, ...p.stored });
  assert.equal(read.ok && (await checkProof(asked, prove(p), read)).ok, true);
});

test('a new passkey in any other form is refused', async () => {
  const p = phone(), cose = (hex: string): Buffer => Buffer.concat([Buffer.from(hex, 'hex'), p.x, Buffer.from('225820', 'hex'), p.y]);
  for (const [what, over, why] of [
    ['a proof in its place', { client: says() }, 'type'], ['another challenge', { client: says({ challenge: 'AAAA' }, 'webauthn.create') }, 'challenge'], ['not verified', { flags: 0x41 }, 'not_verified'],
    ['no key announced', { flags: 0x05 }, 'form'], ['another id inside', { id: randomBytes(20) }, 'form'], ['a shorter id inside', { id: p.id.subarray(1) }, 'form'],
    ['another algorithm', { key: cose('a5010203382520012158' + '20') }, 'form'], ['the same length, another algorithm', { key: cose('a5010203272001215820') }, 'form'],
    ['not a point on the curve', { key: Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.alloc(32, 1), Buffer.from('225820', 'hex'), Buffer.alloc(32, 1)]) }, 'form'],
    ['something after it', { after: Buffer.from([0]) }, 'form'],
  ] as const) assert.deepEqual(await readNewPasskey(asked, made(p, over)), { ok: false, why }, what);
  assert.deepEqual(await readNewPasskey(asked, { ...made(p), id: '' }), { ok: false, why: 'form' });
  // The length that stands before the id, and nothing else, is wrong.
  const wrong = made(p), bytes = Buffer.from(wrong.authenticatorData, 'base64url');
  bytes[54]! += 1;
  assert.deepEqual(await readNewPasskey(asked, { ...wrong, authenticatorData: b64(bytes) }), { ok: false, why: 'form' });
});

test('a field that cannot be read is refused, each by itself, and never throws', async () => {
  const p = phone(), proof = prove(p), key = made(p), form = { ok: false, why: 'form' };
  for (const field of ['clientData', 'authenticatorData', 'signature'] as const) assert.deepEqual(await checkProof(asked, { ...proof, [field]: '!' }, p.stored), form, field);
  assert.deepEqual(await checkProof(asked, proof, { ...p.stored, publicKey: '!' }), form);
  for (const said of ['null', '1', '"x"']) assert.deepEqual(await checkProof(asked, prove(p, { client: Buffer.from(said) }), p.stored), form, said);
  for (const field of ['id', 'clientData', 'authenticatorData'] as const) assert.deepEqual(await readNewPasskey(asked, { ...key, [field]: '!' }), form, field);
});

test('base64url: there and back, and only the one way of writing it', () => {
  for (let n = 0; n < 70; n++) { const b = randomBytes(n); assert.equal(toBase64url(b), b64(b)); assert.deepEqual(Buffer.from(fromBase64url(b64(b))!), b); }
  for (const bad of ['A', 'AA==', 'A+8', 'A/8', 'AB', 'A A', '\u00e9A']) assert.equal(fromBase64url(bad), null, bad); // "AB" has bits left over
});

test('the hash of an order\'s figures changes with every one of them', async () => {
  const terms = ['buy', 'NOVA', '9.895', '414', '379.6', '409653'], first = await termsHash(terms);
  assert.equal(await termsHash([...terms]), first);
  for (const i of terms.keys()) for (const other of [null, 'x']) assert.notEqual(await termsHash(terms.map((t, k) => (k === i ? other : t))), first);
  assert.notEqual(await termsHash(['ab', 'c']), await termsHash(['a', 'bc']));
});
