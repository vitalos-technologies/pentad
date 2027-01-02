// ALR-001 to 009: the phone. Which notice goes to which device, how it is encrypted, and what fires a price alert or a reminder.
// Companies and figures are invented. No push service is ever called.
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { parseDecimal } from '@pentad/core/decimal';
import { ErrorBody, Health, PushDevices, PushKey, PushState, Run } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import worker from '../src/index.ts';
import { base64url, encrypted, isPushService, send, vapid, type Device, type Keys } from '../src/providers/push.ts';
import { noticesRound, sendLast, sendPushes, usMarketHours } from '../src/run/notices.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { checkAlerts, waiting } from '../src/storage/alerts.ts';
import { notify } from '../src/storage/notify.ts';
import { devicesOf, nameOfDevice, subscribe, unheardSince } from '../src/storage/push.ts';
import { setReminder, tellReminders } from '../src/storage/read-calendar.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import phase8 from '../../../gates/phase-8.yaml';

const DB = bindings.DB;
const bytes = (t: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(t.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
/** The worked example of RFC 8291, section 5 and appendix A. These keys are printed in the standard. */
const RFC = {
  text: 'When I grow up, I want to be a watermelon', asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw', asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94', uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', salt: 'DGv6ra1nlYgDCS1FRnbzlw', auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const jwk = (pub: string, d?: string): JsonWebKey => ({ kty: 'EC', crv: 'P-256', x: base64url(bytes(pub).slice(1, 33)), y: base64url(bytes(pub).slice(33)), ...(d && { d }) });
const ecdh = (key: JsonWebKey, use: string[]): Promise<CryptoKey> => crypto.subtle.importKey('jwk', key, { name: 'ECDH', namedCurve: 'P-256' }, true, use);

/** What the phone does with a message, written from the standard's other side. */
async function opened(body: Uint8Array<ArrayBuffer>): Promise<string> {
  const salt = body.slice(0, 16), theirs = body.slice(21, 86), hkdf = async (secret: Uint8Array<ArrayBuffer>, s: Uint8Array<ArrayBuffer>, info: Uint8Array, n: number): Promise<Uint8Array<ArrayBuffer>> =>
    new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info: info as Uint8Array<ArrayBuffer> }, await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), n * 8));
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) } as never, await ecdh(jwk(RFC.uaPublic, RFC.uaPrivate), ['deriveBits']), 256);
  const say = (t: string): Uint8Array => new TextEncoder().encode(t);
  const secret = await hkdf(new Uint8Array(shared), bytes(RFC.auth), Uint8Array.from([...say('WebPush: info\0'), ...bytes(RFC.uaPublic), ...theirs]), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(secret, salt, say('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await hkdf(secret, salt, say('Content-Encoding: nonce\0'), 12) }, key, body.slice(86)));
  expect(plain.at(-1)).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

let keys: Keys, verify: CryptoKey, env: Env, account = '';
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  verify = pair.publicKey;
  keys = { publicKey: base64url(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey).d!, subject: 'https://pentad.example' };
});
beforeEach(async () => {
  vi.restoreAllMocks(); vi.useFakeTimers({ toFake: ['Date'], now: Date.parse(at(0)) }); serveKeys(); // the rows have fixed dates, so the clock has one too
  env = makeEnv({ DATA_SOURCE: 'recorded', VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject });
  await DB.batch(['notifications', 'push_subscriptions', 'push_deliveries', 'price_alerts', 'reminders', 'earnings_events', 'economic_events', 'universe_members', 'raw_fetches', 'idempotency_keys'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account = await ensureAccount(env);
});

const PHONE = 'https://web.push.apple.com/phone', LAPTOP = 'https://fcm.googleapis.com/fcm/send/laptop';
const device = (endpoint: string, over: { alerts?: 0 | 1; at?: string } = {}): Promise<unknown> => DB.prepare('INSERT INTO push_subscriptions (id, account_id, endpoint, p256dh, auth, proposal_alerts, created_at) VALUES (?1, ?2, ?1, ?3, ?4, ?5, ?6)').bind(endpoint, account, RFC.uaPublic, RFC.auth, over.alerts ?? 1, over.at ?? '2026-12-01T00:00:00.000Z').run();
const tell = (kind: string, title: string, at: string, over: object = {}): Promise<void> => notify(DB, { accountId: account, kind, category: 'trades', title, body: 'A body.', link: '/agents', dedupeKey: `${kind}:${title}`, ...over }, at);
/** A push service that answers as told, and what it was sent. */
const service = (answer: (url: string) => number = () => 201): { sent: [string, string][]; headers: Headers[]; transport: typeof fetch } => {
  const sent: [string, string][] = [], headers: Headers[] = [];
  return { sent, headers, transport: (async (url: string, init: RequestInit) => {
    const status = answer(url);
    if (status === 0) throw new TypeError(`could not reach ${url}`);
    headers.push(new Headers(init.headers));
    if (status < 300) sent.push([url, (JSON.parse(await opened(init.body as Uint8Array<ArrayBuffer>)) as { title: string }).title]);
    return new Response(null, { status });
  }) as unknown as typeof fetch };
};
/** What the routes send goes to `transport`; the sign-in's keys are served as before. */
const answersPushes = (transport: typeof fetch): void => {
  const mock = vi.mocked(globalThis.fetch), served = mock.getMockImplementation()!;
  mock.mockImplementation(async (input, init) => (isPushService(input instanceof Request ? input.url : String(input)) ? transport(input, init) : served(input, init)));
};
const at = (minutes: number, from = '2026-12-29T12:00:00.000Z'): string => new Date(Date.parse(from) + minutes * 60_000).toISOString();

// ---- the message itself ----
test('a message is encrypted exactly as in the example of the standard, and never twice alike', async () => {
  const phone: Device = { endpoint: PHONE, p256dh: RFC.uaPublic, auth: RFC.auth };
  const ours = { privateKey: await ecdh(jwk(RFC.asPublic, RFC.asPrivate), ['deriveBits']), publicKey: await ecdh(jwk(RFC.asPublic), []) };
  expect(base64url(await encrypted(RFC.text, phone, ours, bytes(RFC.salt)))).toBe(RFC.body);
  const [a, b] = [await encrypted('hello £', phone), await encrypted('hello £', phone)];
  expect(base64url(a)).not.toBe(base64url(b));
  expect(await opened(a)).toBe('hello £');
});
test('the sender is signed for the one push service, for 12 hours', async () => {
  const now = Date.parse(at(0)), said = await vapid(LAPTOP, keys, now), [, head, claims, sign, k] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(said)!;
  expect(k).toBe(keys.publicKey);
  expect(JSON.parse(atob(head!))).toEqual({ typ: 'JWT', alg: 'ES256' });
  expect(JSON.parse(new TextDecoder().decode(bytes(claims!)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: now / 1000 + 43_200, sub: 'https://pentad.example' });
  expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, verify, bytes(sign!), new TextEncoder().encode(`${head!}.${claims!}`))).toBe(true);
});
test('only the browsers’ own push services are called', async () => {
  for (const ok of [PHONE, LAPTOP, 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://db5p.notify.windows.com/w/?token=x']) expect(isPushService(ok), ok).toBe(true);
  for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com/x', 'https://fcm.googleapis.com:8443/x', ['https://a:b', 'fcm.googleapis.com/x'].join('@'), 'https://localhost/x', 'nonsense']) expect(isPushService(bad), bad).toBe(false);
  const never = vi.fn();
  expect(await send({ endpoint: 'https://inside.example/x', p256dh: RFC.uaPublic, auth: RFC.auth }, { text: 'x', topic: 't', ttl: 1 }, keys, 0, never)).toEqual({ failed: 'not a push service' });
  expect(never).not.toHaveBeenCalled();
});

// ---- which notice goes where ----
test('a notice goes once to every device there was when it came, with its title, its body, its place and nothing else', async () => {
  await device(PHONE); await device(LAPTOP); await device('https://web.push.apple.com/new', { at: at(5) });
  await tell('order_filled', 'KITE order filled', at(0), { link: '/orders/o1' });
  const s = service(), bodies: string[] = [];
  const spy = (async (url: string, init: RequestInit) => { bodies.push(await opened(init.body as Uint8Array<ArrayBuffer>)); return s.transport(url, init); }) as typeof fetch;
  expect(await sendPushes(env, at(10), spy)).toEqual({ sent: 2, failed: 0 });
  expect(await sendPushes(env, at(11), spy)).toEqual({ sent: 0, failed: 0 });
  expect(s.sent.sort()).toEqual([[LAPTOP, 'KITE order filled'], [PHONE, 'KITE order filled']]);
  expect(JSON.parse(bodies[0]!)).toEqual({ id: expect.stringMatching(/^[0-9A-Z]{26}$/), title: 'KITE order filled', body: 'A body.', link: '/orders/o1' });
  expect(s.headers[0]!.get('topic')).toMatch(/^[0-9A-Z]{26}$/);
  expect([s.headers[0]!.get('ttl'), s.headers[0]!.get('content-encoding')]).toEqual(['43200', 'aes128gcm']);
});
test('what is silent, was read in the app, or is a day old is not pushed', async () => {
  await device(PHONE);
  await tell('price_alert', 'silent', at(0), { silent: true }); await tell('order_filled', 'read', at(0)); await tell('order_filled', 'old', at(-24 * 60));
  await DB.prepare("UPDATE notifications SET read_at = 'x' WHERE title = 'read'").run();
  expect(await sendPushes(env, at(1), service().transport)).toEqual({ sent: 0, failed: 0 });
});
test('with "Proposal alerts" off proposals, ordinary fills and a whole evening stay in the app; what needs the Owner or tells of a fault goes out', async () => {
  await device(PHONE, { alerts: 0 });
  for (const kind of ['proposal_ready', 'order_filled', 'stop_sold', 'research_complete', 'run_problem', 'safety', 'journal_broken', 'passkey', 'price_alert', 'reminder']) await tell(kind, kind, at(0));
  const s = service();
  await sendPushes(env, at(1), s.transport);
  expect(s.sent.map(x => x[1]).sort()).toEqual(['journal_broken', 'passkey', 'price_alert', 'reminder', 'run_problem', 'safety', 'stop_sold']);
});
test('a safety notice comes again every half hour until the Owner opens the app', async () => {
  await device(PHONE); await tell('safety', 'Trading stopped', at(0)); await tell('order_filled', 'filled', at(0));
  const s = service(), minutes: number[] = [];
  for (let m = 1; m <= 95; m++) if ((await sendPushes(env, at(m), s.transport)).sent) minutes.push(m);
  expect(minutes).toEqual([1, 31, 61, 91]);
  expect(s.sent.filter(x => x[1] === 'filled')).toHaveLength(1);
  expect((await ask('/api/health', { env, jwt: null })).status).toBe(401); // nobody's request, so nobody saw it
  expect(await DB.prepare("SELECT seen_at FROM notifications WHERE kind = 'safety'").first('seen_at')).toBeNull();
  await ask('/api/notifications', { env, headers: { 'pentad-visible': '0' } }); await ask('/api/notifications', { env }); // a tab behind others
  expect((await sendPushes(env, at(125), s.transport)).sent).toBe(1);
  await ask('/api/notifications', { env, headers: { 'pentad-visible': '1' } });
  expect((await sendPushes(env, at(160), s.transport)).sent).toBe(0);
});
test('a page left open for two hours is nobody looking: the safety notice goes out every half hour, and one tap ends it (APP-019)', async () => {
  await device(PHONE); await tell('safety', 'Trading stopped', at(0));
  const s = service(), minutes: number[] = [];
  for (let m = 1; m <= 120; m++) {
    await ask('/api/now', { env, headers: { 'pentad-visible': m % 2 ? '0' : '1' } }); // the timer's question never counts, whatever it says
    if (m % 5 === 0) await ask('/api/agents', { env, headers: { 'pentad-visible': '0' } }); // the screen it reads again
    if ((await sendPushes(env, at(m), s.transport)).sent) minutes.push(m);
  }
  expect(minutes).toEqual([1, 31, 61, 91]);
  await ask('/api/agents', { env, headers: { 'pentad-visible': '1' } });
  expect((await sendPushes(env, at(130), s.transport)).sent).toBe(0);
});
test('a safety notice goes first, a new one before one that repeats, and is tried until the phone has it', async () => {
  await device(PHONE);
  await tell('safety', 'repeats', at(0)); await sendPushes(env, at(1), service().transport);
  for (const [k, title] of ['one', 'two'].entries()) await tell('order_filled', title, at(10 + k));
  await tell('safety', 'Trading stopped', at(20));
  const s = service(); await sendPushes(env, at(31), s.transport);
  expect(s.sent.map(x => x[1])).toEqual(['Trading stopped', 'repeats', 'one', 'two']);
  await tell('safety', 'No stop for NOVA', at(100));
  const tried: number[] = [];
  for (let m = 101; m <= 101 + 36 * 60; m += m < 140 ? 1 : 60) await sendPushes(env, at(m), service(() => { tried.push(m); return 503; }).transport);
  expect([...new Set(tried)].slice(0, 7)).toEqual([101, 102, 104, 107, 111, 116, 121]);
  expect(Math.max(...tried)).toBeGreaterThan(24 * 60 + 100); // longer than any other notice is tried
});
test('a safety notice no phone has after half an hour is said in the health report and on the Daily run, until a phone hears again', async () => {
  const told = async (more: Partial<Env> = {}): Promise<[string[], string[]]> => {
    const e = { ...env, ...more }, h = Health.parse(await (await ask('/api/health', { env: e })).json()), r = Run.parse(await (await ask('/api/runs/latest', { env: e })).json());
    expect(h.problems.some(p => p.includes('phone'))).toBe(false); // no deploy waits for it
    return [h.warnings, r.run!.missing];
  };
  await DB.prepare("INSERT INTO runs (id, account_id, london_date, universe_version, rules_hash, prompt_version, created_at) SELECT ?1, ?2, '2026-12-28', 'v', 'h', 'p', ?3 WHERE NOT EXISTS (SELECT 1 FROM runs WHERE id = ?1)").bind(`daily-${account}-2026-12-28`, account, at(-900)).run();
  await DB.prepare("INSERT INTO run_events (id, run_id, status, created_at) VALUES (?1 || ':running', ?1, 'running', ?2), (?1 || ':complete', ?1, 'complete', ?2)").bind(`daily-${account}-2026-12-28`, at(-880)).run();
  const now = Date.now(), ago = (m: number): string => new Date(now - m * 60_000).toISOString();
  await tell('safety', 'fresh', ago(29)); expect(await told()).toEqual([[], []]);
  await DB.prepare("DELETE FROM notifications").run(); await tell('safety', 'Trading stopped', ago(31));
  const deaf = [[`a safety notice of ${ago(31)} has reached no phone`], [expect.stringMatching(/^A safety message of .*\d\d:\d\d UK has reached no phone\. Turn "Proposal alerts" on again on the Agents screen\.$/)]];
  expect(await told()).toEqual(deaf); // no phone at all
  expect((await told({ VAPID_PRIVATE_KEY: '' }))[0]).toEqual(deaf[0]); // nor pushes set up
  await device(PHONE); await sendPushes(env, ago(20), service(() => 503).transport);
  expect(await told()).toEqual(deaf); // and the Owner has had the app open since: the phone is still deaf
  await tell('order_filled', 'filled', ago(3)); await sendPushes(env, ago(2), service().transport);
  expect(await told()).toEqual([[], []]);
});
test('a safety notice the Owner saw in the app at once, or that is a week old, is not held against the phone', async () => {
  const now = Date.now(), ago = (m: number): string => new Date(now - m * 60_000).toISOString();
  await tell('safety', 'seen', ago(60)); await DB.prepare('UPDATE notifications SET seen_at = ?').bind(ago(45)).run(); await tell('safety', 'old', ago(8 * 24 * 60));
  expect(await unheardSince(DB, ago(0))).toBeNull();
  await DB.prepare("UPDATE notifications SET seen_at = ? WHERE title = 'seen'").bind(ago(5)).run();
  expect(await unheardSince(DB, ago(0))).toBe(ago(60));
});
test('one phone whose push service does not answer holds up no other', async () => {
  await device(PHONE); await device(LAPTOP); await tell('safety', 'Trading stopped', at(0));
  let answer = (): void => undefined; const held = new Promise<void>(done => { answer = done; }), s = service(); let laptop = false;
  const transport = (async (url: string, init: RequestInit) => { if (url === PHONE) await held; else laptop = true; return s.transport(url, init); }) as typeof fetch;
  const round = sendPushes(env, at(1), transport);
  await vi.waitFor(() => expect(laptop).toBe(true));
  answer();
  expect(await round).toEqual({ sent: 2, failed: 0 });
});
test('two hundred old safety notices that keep failing on one device never keep a new one from a good phone, nor from being tried on that device', async () => {
  const then = (m: number): string => at(m, '2026-12-21T12:00:00.000Z'); // its own day: the failures stay in job_runs
  await device(LAPTOP, { at: then(-600) }); await device(PHONE, { at: then(-600) });
  await DB.batch(Array.from({ length: 200 }, (_, k) => DB.prepare("INSERT INTO notifications (id, account_id, kind, category, title, body, link, dedupe_key, created_at) VALUES (?1, ?2, 'safety', 'trades', ?1, 'A body.', '/agents', ?1, ?3)").bind(`old-${k}`, account, then(k / 100))));
  await DB.prepare("INSERT INTO push_deliveries (notification_id, subscription_id, tries, tried_at) SELECT id, ?1, 9, ?2 FROM notifications").bind(LAPTOP, then(10)).run();
  await DB.prepare("INSERT INTO push_deliveries (notification_id, subscription_id, tries, tried_at, ok_at) SELECT id, ?1, 0, ?2, ?2 FROM notifications").bind(PHONE, then(55)).run();
  await tell('safety', 'Trading stopped', then(60));
  const tried: string[] = [], s = service(url => (url === LAPTOP ? 503 : 201));
  const transport = (async (url: string, init: RequestInit) => { if (url === LAPTOP) tried.push((JSON.parse(await opened(init.body as Uint8Array<ArrayBuffer>)) as { title: string }).title); return s.transport(url, init); }) as typeof fetch;
  await sendPushes(env, then(61), transport);
  expect(s.sent).toEqual([[PHONE, 'Trading stopped']]);
  expect([tried[0], tried.length]).toEqual(['Trading stopped', 39]);
});
test('with ten devices, eight of them silent, three calls wait at most, a silent one is tried once a round, and the good phones come first', async () => {
  const then = (m: number): string => at(m, '2026-12-22T12:00:00.000Z'); // its own day: the failures stay in job_runs
  const silent = Array.from({ length: 8 }, (_, k) => `https://fcm.googleapis.com/fcm/send/silent-${k}`);
  for (const d of [...silent, LAPTOP, PHONE]) await device(d, { at: then(-600) });
  await DB.prepare('UPDATE push_subscriptions SET last_ok_at = ? WHERE id IN (?, ?)').bind(then(-5), PHONE, LAPTOP).run();
  for (const title of ['one', 'two']) await tell('safety', title, then(0));
  const called: string[] = []; let open = 0, most = 0;
  const s = service(url => (silent.includes(url) ? 0 : 201));
  const transport = (async (url: string, init: RequestInit) => {
    called.push(url); most = Math.max(most, ++open);
    try { await new Promise(done => { setTimeout(done, 5); }); return await s.transport(url, init); } finally { open--; }
  }) as typeof fetch;
  expect(await sendPushes(env, then(1), transport)).toEqual({ sent: 4, failed: 8 });
  expect(most).toBe(3);
  expect(called.slice(0, 2).sort()).toEqual([LAPTOP, PHONE].sort());
  expect(silent.map(d => called.filter(c => c === d).length)).toEqual(silent.map(() => 1));
});
test('a full round is shared out evenly, whichever device was heard last', async () => {
  const then = (m: number): string => at(m, '2026-12-23T12:00:00.000Z');
  for (const d of [PHONE, LAPTOP]) await device(d, { at: then(-600) });
  await DB.prepare('UPDATE push_subscriptions SET last_ok_at = ? WHERE id = ?').bind(then(-1), PHONE).run();
  await DB.batch(Array.from({ length: 45 }, (_, k) => DB.prepare("INSERT INTO notifications (id, account_id, kind, category, title, body, link, dedupe_key, created_at) VALUES (?1, ?2, 'order_filled', 'trades', ?1, 'A body.', '/orders', ?1, ?3)").bind(`even-${k}`, account, then(0))));
  const s = service(); await sendPushes(env, then(1), s.transport);
  expect([PHONE, LAPTOP].map(d => s.sent.filter(x => x[0] === d).length)).toEqual([20, 20]);
});
test('the cron of every minute sends, also when there is no broker', async () => {
  await device(PHONE); await tell('safety', 'Trading stopped', new Date(Date.now() - 1000).toISOString());
  const called: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async input => { called.push(input instanceof Request ? input.url : input.toString()); return new Response(null, { status: 201 }); });
  await worker.scheduled({ cron: '* * * * *', scheduledTime: Date.now(), noRetry: () => undefined }, { ...env, DATA_SOURCE: 'live' });
  expect(called).toEqual([PHONE]);
});
test('a device that is gone is forgotten, and the others still get theirs', async () => {
  await device(PHONE); await device(LAPTOP); await tell('order_filled', 'one', at(0)); await tell('order_filled', 'two', at(0));
  const s = service(url => (url === PHONE ? 410 : 201));
  expect(await sendPushes(env, at(1), s.transport)).toEqual({ sent: 2, failed: 0 });
  expect((await DB.prepare('SELECT endpoint FROM push_subscriptions').all()).results).toEqual([{ endpoint: LAPTOP }]);
});
test('what fails is tried again, further and further apart, and only for the device it failed for; it is written down once an hour without the address', async () => {
  await device(PHONE); await device(LAPTOP); await tell('order_filled', 'filled', at(0));
  const tried: number[] = [], sent: string[] = [];
  for (let m = 1; m <= 40; m++) {
    const s = service(url => { if (url === PHONE) tried.push(m); return url !== PHONE ? 201 : m < 32 ? (m % 2 ? 503 : 0) : 201; });
    await sendPushes(env, at(m), s.transport); sent.push(...s.sent.map(x => `${m} ${x[0]}`));
  }
  expect(tried).toEqual([1, 2, 6, 15, 31, 56].filter(m => m <= 40));
  expect(sent).toEqual([`1 ${LAPTOP}`]);
  const rows = (await DB.prepare("SELECT note, ok FROM job_runs WHERE run_id = 'notices-2026-12-29T12' AND step = 'push' ORDER BY note").all()).results;
  expect(rows).toEqual([{ note: 'web.push.apple.com 503', ok: 0 }, { note: 'web.push.apple.com TypeError', ok: 0 }]);
});
test('without the three keys, and on the sample, nothing is sent', async () => {
  await device(PHONE); await tell('safety', 'x', at(0));
  const never = vi.fn();
  for (const over of [{ VAPID_SUBJECT: '' }, { DATA_SOURCE: 'demo' as const }]) await noticesRound({ ...env, ...over }, Date.parse(at(1)), { transport: never });
  expect(never).not.toHaveBeenCalled();
});

// ---- the switch on the screen ----
const change = (method: string, body?: unknown, over: Partial<Env> = {}): Promise<Response> => ask('/api/push/subscribe', { method, env: { ...env, ...over }, headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }) });
const browser = (endpoint: string): object => ({ endpoint, keys: { p256dh: RFC.uaPublic, auth: RFC.auth } });
test('a device is added once; off keeps it for safety, and on again is for every device', async () => {
  expect(PushKey.parse(await (await ask('/api/push/key', { env })).json()).key).toBe(keys.publicKey);
  for (const e of [PHONE, PHONE, LAPTOP]) expect(PushState.parse(await (await change('POST', browser(e))).json()).proposal_alerts).toBe(true);
  const rows = async (): Promise<unknown[]> => (await DB.prepare('SELECT endpoint, proposal_alerts AS on_ FROM push_subscriptions ORDER BY endpoint').all()).results.map(r => Object.values(r));
  expect(await rows()).toEqual([[LAPTOP, 1], [PHONE, 1]]);
  expect(PushState.parse(await (await change('DELETE')).json()).proposal_alerts).toBe(false);
  expect(await rows()).toEqual([[LAPTOP, 0], [PHONE, 0]]);
  await change('POST', browser(PHONE));
  expect(await rows()).toEqual([[LAPTOP, 1], [PHONE, 1]]);
});
test('a device added for a price alert leaves "Proposal alerts" as it is, off or on', async () => {
  const add = async (endpoint: string, more = {}): Promise<boolean> => PushState.parse(await (await change('POST', { ...browser(endpoint), ...more })).json()).proposal_alerts;
  const only = { alerts_only: true };
  expect([await add(PHONE, only), await add(PHONE, only)]).toEqual([false, false]);
  await tell('order_filled', 'filled', at(60 * 24 * 365)); await tell('price_alert', 'crossed', at(60 * 24 * 365));
  const s = service();
  await sendPushes(env, at(60 * 24 * 365 + 1), s.transport);
  expect(s.sent).toEqual([[PHONE, 'crossed']]);
  expect([await add(LAPTOP), await add(`${PHONE}2`, only), await add(PHONE, only)]).toEqual([true, true, true]);
  expect(await DB.prepare('SELECT SUM(proposal_alerts) AS n FROM push_subscriptions').first('n')).toBe(3);
});
test('a new device is told to the others, never to itself, and each can be removed, which the others are told too', async () => {
  const list = async (): Promise<PushDevices['devices']> => PushDevices.parse(await (await ask('/api/push/devices', { env })).json()).devices;
  const agent = async (endpoint: string, ua: string): Promise<void> => { expect((await ask('/api/push/subscribe', { method: 'POST', env, body: JSON.stringify(browser(endpoint)), headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID(), 'content-type': 'application/json', 'user-agent': ua } })).status).toBe(200); };
  const notices = async (): Promise<unknown[]> => (await DB.prepare('SELECT kind, title, body FROM notifications ORDER BY rowid').all()).results.map(r => Object.values(r));
  await agent(PHONE, 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)'); await agent(PHONE, 'Mozilla/5.0 (iPhone)'); // the second time it is no news
  expect(await notices()).toEqual([['device', 'A device was added', 'iPhone. It gets your notifications now. Not you? See the devices at the end of Notifications.']]);
  const soon = (): string => new Date(Date.now() + 1000).toISOString(), s = service();
  await sendPushes(env, soon(), s.transport); expect(s.sent).toEqual([]);
  vi.setSystemTime(Date.now() + 1000);
  await agent(LAPTOP, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)');
  await sendPushes(env, soon(), s.transport);
  expect(s.sent).toEqual([[PHONE, 'A device was added']]);
  expect((await notices())[1]).toEqual(['safety', 'A device was added', 'Windows computer. It gets your notifications now. Not you? See the devices at the end of Notifications.']);
  const [phone, laptop] = await list();
  expect([phone!.name, laptop!.name, laptop!.reached_at]).toEqual(['iPhone', 'Windows computer', null]);
  expect(phone!.mark).toBe(Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(PHONE))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16));
  expect(JSON.stringify([phone, laptop])).not.toMatch(/push\.apple|googleapis|BCVx/); // no address, no key
  const last = service(); answersPushes(last.transport);
  const remove = (id: string): Promise<Response> => ask(`/api/push/devices/${id}`, { method: 'DELETE', env, headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID() } });
  expect(PushDevices.parse(await (await remove(laptop!.id)).json()).devices.map(d => d.name)).toEqual(['iPhone']);
  const t = service(); await sendPushes(env, soon(), t.transport);
  expect(t.sent).toEqual([[PHONE, 'A device was removed']]);
  expect((await remove(laptop!.id)).status).toBe(404);
  await remove(phone!.id);
  expect(last.sent).toEqual([[LAPTOP, 'This device was removed'], [PHONE, 'This device was removed']]); // each is told itself, the only one too
  expect((await notices()).at(-1)).toEqual(['device', 'A device was removed', 'iPhone. It gets no more notifications. Not you? See the devices at the end of Notifications.']);
  expect(await list()).toEqual([]);
});
test('JRN-005: what the Owner does with a device is in the journal, without its address; a device that only sends its address again is not', async () => {
  answersPushes(service().transport);
  const from = (await DB.prepare('SELECT COALESCE(MAX(rowid), 0) AS n FROM owner_actions').first<number>('n'))!;
  await change('POST', browser(PHONE)); await change('POST', { ...browser(PHONE), alerts_only: true }); await change('DELETE'); await change('POST', browser(PHONE));
  const [phone] = await devicesOf(DB, account);
  await ask(`/api/push/devices/${phone!.id}`, { method: 'DELETE', env, headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID() } });
  const rows = (await DB.prepare('SELECT action, subject_kind, subject_id, shown_json FROM owner_actions WHERE rowid > ? ORDER BY rowid').bind(from).all<{ action: string; subject_id: string | null; shown_json: string }>()).results;
  expect(rows.map(r => [r.action, r.subject_id])).toEqual([['device_added', phone!.id], ['alerts_off', null], ['alerts_on', phone!.id], ['device_removed', phone!.id]]);
  expect(JSON.stringify(rows)).not.toMatch(/push\.apple|BCVx/);
});
test('a new device, its row in the journal and the word to the others are stored together or not at all', async () => {
  await device(PHONE); await DB.prepare("CREATE TRIGGER no_actions BEFORE INSERT ON owner_actions BEGIN SELECT RAISE(ABORT, 'stopped'); END").run();
  try { await expect(subscribe(DB, account, 'n1', { endpoint: LAPTOP, p256dh: RFC.uaPublic, auth: RFC.auth }, false, null, at(5))).rejects.toThrow('stopped'); } finally { await DB.prepare('DROP TRIGGER no_actions').run(); }
  expect([(await devicesOf(DB, account)).length, await DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE dedupe_key LIKE 'device:%'").first('n')]).toEqual([1, 0]);
  expect(await subscribe(DB, account, 'n2', { endpoint: LAPTOP, p256dh: RFC.uaPublic, auth: RFC.auth }, false, null, at(6))).toBe(true);
  expect(await DB.prepare("SELECT action FROM owner_actions WHERE subject_id = 'n2'").first('action')).toBe('device_added');
});
test('one added and all removed within a minute: each removed one gets its message', async () => {
  const last = service(); answersPushes(last.transport);
  await device(PHONE); await device(`${PHONE}2`); await change('POST', browser(LAPTOP));
  for (const { id } of (await devicesOf(DB, account))) expect((await ask(`/api/push/devices/${encodeURIComponent(id)}`, { method: 'DELETE', env, headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID() } })).status).toBe(200);
  expect(last.sent.map(s => s[0]).sort()).toEqual([LAPTOP, PHONE, `${PHONE}2`].sort());
});
test('the last message is tried three times, and not again once it is taken or the device is gone', async () => {
  const phone: Device = { endpoint: PHONE, p256dh: RFC.uaPublic, auth: RFC.auth }, tries = async (...answers: number[]): Promise<[boolean, number]> => {
    let k = 0; const s = service(() => answers[k++]!);
    return [await sendLast(env, phone, 'd1', { transport: s.transport, pauses: [1, 1] }), k];
  };
  expect([await tries(201), await tries(503, 0, 201), await tries(503, 503, 503), await tries(410)]).toEqual([[true, 1], [true, 3], [false, 3], [false, 1]]);
});
test('a passkey and a safety notice go once to each device, read in the app or not; a proposal that was read does not', async () => {
  await device(PHONE); await device(LAPTOP);
  for (const kind of ['passkey', 'safety', 'proposal_ready']) await tell(kind, kind, at(0));
  await DB.prepare('UPDATE notifications SET read_at = ?1, seen_at = ?1').bind(at(0.5)).run();
  const s = service(); await sendPushes(env, at(1), s.transport);
  expect(s.sent.map(x => x.join(' ')).sort()).toEqual([LAPTOP, PHONE].flatMap(d => [`${d} passkey`, `${d} safety`]).sort());
  const later = service(); for (const m of [2, 32, 90]) await sendPushes(env, at(m), later.transport);
  expect(later.sent).toEqual([]);
});
test.each([['Mozilla/5.0 (iPad; CPU OS 18)', 'iPad'], ['Mozilla/5.0 (Linux; Android 16; Pixel)', 'Android phone'], ['Mozilla/5.0 (Macintosh; Intel)', 'Mac'], ['Mozilla/5.0 (X11; Linux x86_64)', 'Computer'], ['<b>call this number</b>', 'Unknown device'], [null, 'Unknown device']])('a browser that says %s is shown as %s, never in its own words', (agent, name) => { expect(nameOfDevice(agent)).toBe(name); });
test('an address that is no push service, or keys that are none, are refused; so is an eleventh device, and everything while there is no key', async () => {
  const code = async (r: Promise<Response>): Promise<[number, string]> => { const res = await r; return [res.status, ErrorBody.parse(await res.json()).error.code]; };
  for (const bad of [undefined, {}, browser('https://inside.example/x'), { endpoint: PHONE, keys: { p256dh: RFC.uaPublic.slice(0, 40), auth: RFC.auth } }, { endpoint: PHONE, keys: { p256dh: RFC.uaPublic, auth: 'AAAA' } }, { endpoint: PHONE, keys: { p256dh: '***', auth: '***' } }]) expect(await code(change('POST', bad))).toEqual([400, 'bad_change']);
  expect(await code(change('POST', browser(PHONE), { VAPID_PRIVATE_KEY: '' }))).toEqual([503, 'not_configured']);
  for (let k = 0; k < 10; k++) await device(`${PHONE}${k}`);
  expect(await code(change('POST', browser(PHONE)))).toEqual([422, 'too_many']);
  expect((await change('POST', browser(`${PHONE}3`))).status).toBe(200);
});

// ---- price alerts ----
let made = 0;
const alert = (symbol: string, direction: string, target: string, frequency: string, last: string | null, push = 1): Promise<unknown> => DB.prepare('INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at, last_price, last_price_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)').bind(`a${String(made++).padStart(4, '0')}`, account, symbol, direction, target, frequency, push, at(-60), last, last && at(-60)).run();
/** One look, with the coin at this price a moment before. */
const look = async (minute: number, price: number, from?: string): Promise<string[]> => {
  const now = at(minute, from), t = new Date(Date.parse(now) - 1000).toISOString();
  await noticesRound(env, Date.parse(now), { options: { transport: async r => Response.json(r.url.includes('crypto') ? { snapshots: { 'NOVA/USD': { latestTrade: { t, p: price, s: 1 } } } } : { AAA: { latestTrade: { t, p: price, s: 1 } } }), clock: { now: () => Date.parse(now), sleep: async () => undefined } }, transport: service().transport });
  return (await DB.prepare("SELECT title FROM notifications WHERE kind = 'price_alert' ORDER BY created_at, rowid").all<{ title: string }>()).results.map(r => r.title);
};
test('an alert fires when the price goes over its target, not for lying beyond it, and "once" is once', async () => {
  await alert('NOVA/USD', 'above', '410', 'once', '405');
  expect(await look(0, 409.99)).toEqual([]);
  expect(await look(2, 415)).toEqual([]); // not a fifth minute
  expect(await look(5, 410)).toEqual(['NOVA/USD crossed $410.00']);
  await look(10, 400); expect(await look(15, 420)).toHaveLength(1);
  await look(70, 400); expect(await look(75, 420)).toHaveLength(1); // nor when the hour of rest is over
  await alert('NOVA/USD', 'above', '390', 'always', null); // never compared yet: the first look only learns where the price is
  expect(await look(80, 420)).toHaveLength(1);
  await alert('NOVA/USD', 'below', '400', 'once', '420');
  expect(await look(85, 400)).toHaveLength(2);
  expect(await DB.prepare("SELECT body, link, symbol FROM notifications WHERE kind = 'price_alert' LIMIT 1").first()).toEqual({ body: 'Price alert triggered', link: '/asset/NOVA%2FUSD', symbol: 'NOVA/USD' });
});
test('"always" is at most once an hour, and "daily" once a London day', async () => {
  await alert('NOVA/USD', 'above', '100', 'always', '90');
  const counts: number[] = [];
  for (const [m, p] of [[0, 101], [5, 90], [10, 101], [35, 90], [40, 101], [55, 90], [60, 101]] as const) counts.push((await look(m, p)).length);
  expect(counts).toEqual([1, 1, 1, 1, 1, 1, 2]);
  await DB.batch([DB.prepare('DELETE FROM price_alerts'), DB.prepare('DELETE FROM notifications')]);
  await alert('NOVA/USD', 'below', '100', 'daily', '110');
  const day: number[] = [];
  for (const [m, p] of [[65, 99], [70, 110], [660, 99], [665, 110], [720, 99]] as const) day.push((await look(m, p)).length); // 23:00 is the same day, midnight is not
  expect(day).toEqual([1, 1, 1, 1, 2]);
});
test('an alert without a push is shown in the app only; one with is sent in the same minute', async () => {
  await device(PHONE); await alert('NOVA/USD', 'above', '100', 'once', '90', 0); await alert('NOVA/USD', 'above', '101', 'once', '90');
  await look(0, 105);
  expect((await DB.prepare("SELECT silent, pushed_at IS NOT NULL AS pushed FROM notifications ORDER BY rowid").all()).results.map(r => Object.values(r))).toEqual([[1, 0], [0, 1]]);
});
test('a share is looked at in US market hours only, on New York’s clock, winter and summer', async () => {
  expect(['2026-12-29T14:29:00Z', '2026-12-29T14:30:00Z', '2026-12-29T20:59:00Z', '2026-12-29T21:00:00Z', '2026-12-27T15:00:00Z', '2026-07-01T13:30:00Z', '2026-07-01T20:00:00Z'].map(t => usMarketHours(Date.parse(t)))).toEqual([false, true, true, false, false, true, false]);
  await alert('AAA', 'above', '100', 'once', '90');
  expect(await look(0, 105)).toEqual([]);
  expect(await look(0, 105, '2026-12-29T15:00:00.000Z')).toEqual(['AAA crossed $100.00']);
});
test('no price, an old price or two looks at once never fire twice or by mistake, and a failed call is written down', async () => {
  await alert('NOVA/USD', 'above', '100', 'always', '90');
  const now = at(600), down = { options: { transport: async () => new Response('', { status: 403 }), clock: { now: () => Date.parse(now), sleep: async () => undefined } }, transport: service().transport };
  await noticesRound(env, Date.parse(now), down);
  expect(await DB.prepare("SELECT ok, dropped FROM job_runs WHERE run_id = 'notices-2026-12-29T22'").first()).toEqual({ ok: 0, dropped: 1 });
  await Promise.all([look(605, 101), look(605, 101)]);
  expect(await look(610, 101)).toHaveLength(1);
});

/** One check by itself, with this price of this moment. */
const checked = async (all: Awaited<ReturnType<typeof waiting>>, symbol: string, price: string, t: string, now: string): Promise<number> => checkAlerts(DB, all, new Map([[symbol, { price: parseDecimal(price), at: t }]]), x => x.slice(0, 10), now);
const notes = async (): Promise<unknown[]> => (await DB.prepare("SELECT title, body, link FROM notifications ORDER BY rowid").all()).results.map(r => Object.values(r));
const share = (id: string, target: string, last: string, lastAt: string | null, direction = 'below'): Promise<unknown> => DB.prepare("INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at, last_price, last_price_at) VALUES (?1, ?2, ?3, ?4, ?5, 'always', 1, '2026-12-28T20:00:00.000Z', ?6, ?7)").bind(id, account, splitting, direction, target, last, lastAt).run();
let splitting = '', named = 0;
const splitOn = (exDate: string): Promise<unknown> => { splitting = `SPL${++named}`; return DB.prepare("INSERT INTO listed_splits (id, symbol, kind, ex_date, new_rate, old_rate, fetched_at) VALUES (?1, ?1, 'forward_split', ?2, '4', '1', '2026-12-28T21:30:00.000Z')").bind(splitting, exDate).run(); };

test.each(['daily', 'always'])('APP-241: an alert set to %s that stays past its price tells nothing more, not on the next day either; back and across again it does', async frequency => {
  await alert('NOVA/USD', 'above', '100', frequency, '90');
  const on = async (day: string, price: string): Promise<number> => checked(await waiting(DB, false), 'NOVA/USD', price, `2026-12-${day}:00.000Z`, `2026-12-${day}:01.000Z`);
  expect([await on('29T12:00', '101'), await on('29T18:00', '105'), await on('30T12:00', '104'), await on('31T12:00', '101'), await on('31T13:00', '99'), await on('31T14:00', '100')]).toEqual([1, 0, 0, 0, 0, 1]);
});
test('a split is no crossing: the alert ends, says so once, and never fires on the new price', async () => {
  await splitOn('2026-12-29');
  await share('down', '300', '412', '2026-12-28T20:55:00.000Z'); await share('up', '450', '412', '2026-12-28T20:55:00.000Z', 'above'); await share('never', '300', '412', null);
  for (const m of ['14:35', '14:40']) await checked(await waiting(DB, true), splitting, '103', `2026-12-29T${m}:00.000Z`, `2026-12-29T${m}:01.000Z`);
  const said = (target: string): string[] => [`${splitting} split 4 for 1`, `Your alert at ${target} has ended. Set a new one.`, `/asset/${splitting}/alert`];
  expect((await notes()).sort()).toEqual([said('$300.00'), said('$300.00'), said('$450.00')].sort());
  expect((await DB.prepare('SELECT DISTINCT status FROM price_alerts').all()).results).toEqual([{ status: 'split' }]);
});
test('a split still to come, one that is over, and one of another name end no alert', async () => {
  await splitOn('2026-12-30'); await share('before', '300', '412', '2026-12-29T14:35:00.000Z');
  expect(await checked(await waiting(DB, true), splitting, '299', '2026-12-29T14:40:00.000Z', '2026-12-29T14:40:01.000Z')).toBe(1);
  await splitOn('2026-12-29'); await share('after', '100', '103', '2026-12-29T14:35:00.000Z'); // set, or looked at, at the new price already
  expect(await checked((await waiting(DB, true)).filter(a => a.id === 'after'), splitting, '99', '2026-12-29T14:40:00.000Z', '2026-12-29T14:40:01.000Z')).toBe(1);
  expect((await notes()).map(n => (n as string[])[0]!.split(' ')[1])).toEqual(['crossed', 'crossed']);
});
test('an alert that is removed while its price is being asked for tells nothing; nor does the second of two looks, or a price older than the last', async () => {
  await alert('NOVA/USD', 'above', '100', 'always', '90');
  const now = at(0), t = '2026-12-29T11:59:59.000Z', all = await waiting(DB, false);
  await DB.prepare("UPDATE price_alerts SET status = 'removed'").run();
  expect([await checked(all, 'NOVA/USD', '105', t, now), await notes()]).toEqual([0, []]);
  await splitOn('2026-12-29'); await share('cut', '300', '412', '2026-12-28T20:55:00.000Z');
  const split = await waiting(DB, true);
  await DB.prepare("UPDATE price_alerts SET status = 'removed'").run();
  await checked(split, splitting, '103', '2026-12-29T14:35:00.000Z', '2026-12-29T14:35:01.000Z');
  expect(await notes()).toEqual([]); // nor that it has ended by a split
  await DB.prepare("DELETE FROM price_alerts WHERE id = 'cut'").run();
  await DB.prepare("UPDATE price_alerts SET status = 'active'").run();
  const stale = '2026-12-29T10:00:00.000Z'; // the last look had one of an hour before noon
  await DB.prepare("UPDATE price_alerts SET last_price_at = '2026-12-29T11:00:00.000Z'").run();
  expect(await checked(await waiting(DB, false), 'NOVA/USD', '105', stale, now)).toBe(0);
  expect(await DB.prepare('SELECT last_price AS p FROM price_alerts').first('p')).toBe('90');
  const both = await waiting(DB, false);
  expect((await Promise.all([checked(both, 'NOVA/USD', '105', t, now), checked(both, 'NOVA/USD', '106', '2026-12-29T11:59:59.500Z', now)])).sort()).toEqual([0, 1]);
  expect(await notes()).toHaveLength(1);
});

// ---- reminders ----
const remind = (event: string, fireAt: string): Promise<unknown> => DB.prepare("INSERT INTO reminders (id, account_id, event_kind, event_id, fire_at, created_at) VALUES (?1, ?2, 'earnings', ?1, ?3, 'x')").bind(event, account, fireAt).run();
const reminders = async (): Promise<unknown[]> => (await DB.prepare("SELECT title, body FROM notifications WHERE kind = 'reminder' ORDER BY created_at, title").all()).results.map(r => Object.values(r));
test('a reminder is told when its time comes, once; one whose event has moved says so; one half a day late says nothing', async () => {
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('AAA', 'v', 'AAA', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01'), ('BBB', 'v', 'BBB', 'Beta Inc.', 'us_equity', 'us', 2, '1', '2026-01-01')").run();
  await DB.prepare("INSERT INTO earnings_events (id, symbol, event_date, hour, raw_id, fetched_at) VALUES ('e1', 'AAA', '2026-12-29', 'amc', 'r', '2026-12-28T21:20:00.000Z'), ('e2', 'BBB', '2027-01-14', 'amc', 'r', '2026-12-28T21:20:00.000Z')").run();
  await remind('earnings:AAA:2026-12-29', '2026-12-29T08:00:00.000Z'); await remind('earnings:BBB:2026-12-29', '2026-12-29T08:00:00.000Z'); await remind('earnings:AAA:2026-12-28', '2026-12-28T08:00:00.000Z');
  const round = (t: string): Promise<void> => noticesRound(env, Date.parse(t), { transport: service().transport });
  await round('2026-12-29T07:55:00Z'); expect(await reminders()).toEqual([]);
  await round('2026-12-29T08:00:00Z'); await round('2026-12-29T08:05:00Z');
  expect(await reminders()).toEqual([['Alpha Inc.: earnings', 'Today. Earnings, after the US market closes'], ['Beta Inc.: the date has moved', 'The calendar no longer shows it on 29 Dec.']]);
  expect((await DB.prepare('SELECT status, COUNT(*) AS n FROM reminders GROUP BY status ORDER BY status').all()).results).toEqual([{ status: 'missed', n: 1 }, { status: 'told', n: 2 }]);
});
test('"the date has moved" is said only when a newer answer names another day; a provider that is silent leaves it unconfirmed', async () => {
  const heard = (id: string, symbol: string, date: string, when: string): Promise<unknown> => DB.prepare("INSERT INTO earnings_events (id, symbol, event_date, hour, raw_id, fetched_at) VALUES (?, ?, ?, 'amc', 'r', ?)").bind(id, symbol, date, when).run();
  await heard('s1', 'SIL', '2026-12-29', '2026-12-19T21:20:00.000Z'); // ten days ago, and nothing since
  await heard('m1', 'MOV', '2026-12-29', '2026-12-19T21:20:00.000Z'); await heard('m2', 'MOV', '2027-01-14', '2026-12-28T21:20:00.000Z');
  for (const s of ['SIL', 'MOV', 'NIL']) await remind(`earnings:${s}:2026-12-29`, '2026-12-29T08:00:00.000Z');
  await noticesRound(env, Date.parse('2026-12-29T08:00:00Z'), { transport: service().transport });
  const open = ['It was planned for 29 Dec. Nothing newer has been heard.'];
  expect(await reminders()).toEqual([['An event: the date could not be confirmed', ...open], ['An event: the date could not be confirmed', ...open], ['An event: the date has moved', 'The calendar no longer shows it on 29 Dec.']]);
});
test('in summer the notice has the UK time and says "Today"; one that is set again after it was told, tells again', async () => {
  await DB.prepare("INSERT INTO economic_events (id, event_key, title, event_date, time_london, source, fetched_at) VALUES ('cpi', 'us_cpi', 'US inflation', '2027-07-13', '13:30', 'fred', '2027-07-12T20:30:00.000Z')").run();
  const id = 'economy:us_cpi:2027-07-13', round = (t: string): Promise<void> => noticesRound(env, Date.parse(t), { transport: service().transport });
  expect(await setReminder(DB, account, id, true, '2027-07-12T21:00:00.000Z', 'r1')).toBe('done');
  await round('2027-07-13T11:55:00Z'); expect(await reminders()).toEqual([]);
  await round('2027-07-13T12:00:00Z');
  expect(await reminders()).toEqual([['US inflation', 'Today, 13:30 UK']]);
  expect(await setReminder(DB, account, id, true, '2027-07-13T12:01:00.000Z', 'r2')).toBe('late');
  // Missed, because nothing ran for a day: set again for the same day it is told when its time comes.
  await DB.batch([DB.prepare("UPDATE reminders SET status = 'missed'"), DB.prepare('DELETE FROM notifications')]);
  expect(await setReminder(DB, account, id, true, '2027-07-13T06:00:00.000Z', 'r3')).toBe('done');
  await round('2027-07-13T12:00:00Z');
  expect(await reminders()).toHaveLength(1);
});
test('a reminder told after midnight names its day; one of an event we took out of our own list says that it has moved; one cleared while it is looked up tells nothing', async () => {
  await DB.prepare("INSERT INTO economic_events (id, event_key, title, event_date, time_london, source, fetched_at) VALUES ('gdp', 'us_gdp', 'US growth', '2026-12-29', '19:00', 'fred', '2026-12-28T20:30:00.000Z')").run();
  await remind('economy:us_gdp:2026-12-29', '2026-12-29T18:30:00.000Z'); await remind('economy:fed_decision:2026-12-29', '2026-12-29T18:30:00.000Z');
  const now = '2026-12-30T05:00:00.000Z', clearing = new Proxy(DB, { get: (t, k) => {
    const own = (Reflect.get(t, k) as (...a: unknown[]) => unknown).bind(t);
    return k !== 'batch' ? own : async (all: D1PreparedStatement[]) => { await t.prepare('DELETE FROM reminders').run(); return own(all); };
  } });
  const kept = (await DB.prepare('SELECT * FROM reminders').all()).results;
  expect([await tellReminders(clearing, '2026-12-30', now), await reminders()]).toEqual([0, []]);
  await DB.batch(kept.map(r => DB.prepare(`INSERT INTO reminders (${Object.keys(r).join(', ')}) VALUES (${Object.keys(r).map(() => '?').join(', ')})`).bind(...Object.values(r))));
  expect(await tellReminders(DB, '2026-12-30', now)).toBe(2);
  expect(await reminders()).toEqual([['An event: the date has moved', 'The calendar no longer shows it on 29 Dec.'], ['US growth', '29 Dec, 19:00 UK']]);
});
test('in the minute that asks for prices, what waits goes to the phone first', async () => {
  await device(PHONE); await alert('NOVA/USD', 'above', '100', 'once', '90'); await tell('safety', 'Trading stopped', at(-1));
  const order: string[] = [], s = service(), now = at(0);
  await noticesRound(env, Date.parse(now), {
    options: { transport: async () => { order.push('price'); return new Response('', { status: 403 }); }, clock: { now: () => Date.parse(now), sleep: async () => undefined } },
    transport: (async (url: string, init: RequestInit) => { order.push('push'); return s.transport(url, init); }) as typeof fetch,
  });
  expect(order).toEqual(['push', 'price']);
});

// ---- the drill of the missed run (OPS-030, gates/phase-8.yaml) ----
const ALLOWED = Number(/"missed_run_alert_minutes": (\d+)/.exec(phase8)?.[1]);
/** Everything Cloudflare would start in this half hour, minute by minute and through the Worker's own door. The minute the phone rang, or null. */
async function untilThePhoneRings(from: string, daily: Workflow<{ londonDate: string }>): Promise<{ minute: number | null; sent: [string, string][] }> {
  await DB.prepare('DELETE FROM signals').run();
  await device(PHONE, { at: at(-60, from) });
  const heard = service(), live: Env = { ...env, DATA_SOURCE: 'live', DAILY_RUN: daily };
  vi.mocked(fetch).mockImplementation(heard.transport);
  for (let minute = 0; minute <= 60; minute++) {
    const scheduledTime = Date.parse(at(minute, from)), clock = new Date(scheduledTime);
    vi.useFakeTimers({ now: scheduledTime, toFake: ['Date'] });
    const crons = [...(clock.getUTCMinutes() === 15 && [20, 21].includes(clock.getUTCHours()) ? [`15 ${clock.getUTCHours()} * * *`] : []), ...(minute % 5 === 0 ? ['*/5 * * * *'] : []), '* * * * *'];
    // A cron that fails is Cloudflare's to write down, and stops no other.
    for (const cron of crons) await worker.scheduled({ cron, scheduledTime, noRetry: () => undefined }, live).catch(() => undefined);
    if (heard.sent.length) return { minute, sent: heard.sent };
  }
  return { minute: null, sent: [] };
}
const flow = (create: () => Promise<unknown>): Workflow<{ londonDate: string }> => ({ create, get: async () => { throw new Error('no such run'); } }) as unknown as Workflow<{ londonDate: string }>;
// Cloudflare takes the order and nothing ever comes of it; and Cloudflare refuses it.
const NEVER = { 'never starts': async () => ({}), 'is refused': async () => { throw new Error('refused'); } };
for (const [season, from] of [['winter', '2027-01-05T21:15:00.000Z'], ['summer', '2027-07-05T20:15:00.000Z']] as const) for (const [what, create] of Object.entries(NEVER)) {
  test(`drill: the evening's run ${what}, in ${season}, and the phone rings in time`, async () => {
    await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from, valid_to) SELECT 'drill', 'drill', 'DRIL', 'x', 'us_equity', 'us', 1, '1', '2026-01-01', NULL WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = 'drill')").run();
    await DB.batch(['notifications', 'push_subscriptions', 'push_deliveries'].map(t => DB.prepare(`DELETE FROM ${t}`)));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(ALLOWED).toBeGreaterThan(0);
    const { minute, sent } = await untilThePhoneRings(from, flow(create));
    expect(sent).toEqual([[PHONE, 'Daily run incomplete']]);
    expect(minute).toBeLessThanOrEqual(ALLOWED);
    expect(await unheardSince(DB, at(minute!, from))).toBeNull();
    vi.useRealTimers();
  });
}

test('APP-242: what waited in the quiet hours comes once and says from when it is; what comes at once does not, nor does a safety notice', async () => {
  await device(PHONE);
  await DB.prepare("INSERT INTO intel_quiet_hours (account_id, begins, ends, updated_at) SELECT account_id, '22:00', '07:00', 'x' FROM push_subscriptions LIMIT 1").run();
  try {
    const s = service(), bodies: string[] = [], spy = (async (url: string, init: RequestInit) => { bodies.push((JSON.parse(await opened(init.body as Uint8Array<ArrayBuffer>)) as { body: string }).body); return s.transport(url, init); }) as typeof fetch;
    await tell('proposal_ready', 'night', '2026-12-28T22:10:00.000Z'); await tell('safety', 'stop', '2026-12-28T22:10:00.000Z');
    await sendPushes(env, '2026-12-28T22:40:00.000Z', spy);
    await DB.prepare("UPDATE notifications SET seen_at = 'x' WHERE kind = 'safety'").run();
    await sendPushes(env, '2026-12-29T06:59:00.000Z', spy); await sendPushes(env, '2026-12-29T07:00:00.000Z', spy); await sendPushes(env, '2026-12-29T07:01:00.000Z', spy);
    await tell('proposal_ready', 'day', '2026-12-29T09:00:00.000Z'); await sendPushes(env, '2026-12-29T09:01:00.000Z', spy);
    expect([s.sent.map(x => x[1]), bodies.map(b => b.startsWith('From '))]).toEqual([['stop', 'night', 'day'], [false, true, false]]);
    expect(bodies[1]).toMatch(/^From 22:10 UK\. /);
  } finally { await DB.prepare('DELETE FROM intel_quiet_hours').run(); }
});
