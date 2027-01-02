// APP-242: what the Owner may mute, and the quiet hours. Whatever is not on the closed list is safety and goes out at any hour.
import { env as bindings } from 'cloudflare:workers';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { ErrorBody, NoticeSettings, type NoticeChange } from '@pentad/shared/schemas';
import type { Env } from '../src/env.ts';
import worker from '../src/index.ts';
import { base64url, type Keys } from '../src/providers/push.ts';
import { sendPushes } from '../src/run/notices.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { MAY_WAIT } from '../src/storage/notice-groups.ts';
import { saveNoticeSettings } from '../src/storage/notice-settings.ts';
import { isQuiet, quietHours } from '../src/storage/quiet-hours.ts';
import { readAlerts, saveAlerts } from '../src/intel/alerts.ts';
import { notify } from '../src/storage/notify.ts';
import { ukClock } from '@pentad/core/format';
import { duePushes } from '../src/storage/push.ts';
import { ask, cameFrom, makeEnv, serveKeys } from './helpers.ts';

const DB = bindings.DB, ALL = ['proposals', 'evening', 'names', 'alerts', 'reminders'] as const;
/** All that is about safety, the account or something that did not work. `brand_new` is one that nobody has sorted. */
const NEVER = ['safety', 'device', 'passkey', 'journal_broken', 'export_broken', 'look_late', 'list_let_in', 'order_filled', 'order_ended', 'stop_sold', 'stops_back', 'run_problem', 'run_goes_without', 'universe_refused', 'big_move', 'name_gone', 'money_differs', 'brand_new'];
let env: Env, keys: Keys, account = '';
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  keys = { publicKey: base64url(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), privateKey: (await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey).d!, subject: 'https://pentad.example' };
});
beforeEach(async () => {
  vi.restoreAllMocks(); serveKeys();
  env = makeEnv({ DATA_SOURCE: 'live', VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, VAPID_SUBJECT: keys.subject });
  await DB.batch(['notifications', 'push_subscriptions', 'push_deliveries', 'notification_settings', 'intel_quiet_hours', 'idempotency_keys'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account = await ensureAccount(env);
  await phone();
});
const phone = (alerts = 1): Promise<unknown> => DB.prepare("INSERT INTO push_subscriptions (id, account_id, endpoint, p256dh, auth, proposal_alerts, created_at) VALUES ('p', ?1, 'https://web.push.apple.com/p', 'k', 'a', ?2, '2026-01-01T00:00:00Z') ON CONFLICT (id) DO UPDATE SET proposal_alerts = ?2").bind(account, alerts).run();
const tell = (kind: string, at: string, title = kind): Promise<void> => notify(DB, { accountId: account, kind, category: 'trades', title, body: 'b', link: '/agents', dedupeKey: `${kind}:${title}` }, at);
const due = async (now: string): Promise<string[]> => (await duePushes(DB, now)).map(d => d.title).sort();
const set = (over: Partial<NoticeChange>): Promise<void> => saveNoticeSettings(DB, account, { muted: [], quiet: null, ...over }, '2026-12-28T00:00:00Z');
const insert = (table: string, row: Record<string, string>): Promise<unknown> => DB.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const NOON = '2026-12-28T12:00:00.000Z', LATER = '2026-12-28T12:01:00.000Z';

test('APP-242: with everything muted and all day quiet, every kind that is not on the list still goes out, a new one too', async () => {
  await set({ muted: [...ALL], quiet: { from: '00:00', to: '23:59' } });
  for (const kind of [...NEVER, ...Object.keys(MAY_WAIT)]) await tell(kind, NOON);
  expect(await due(LATER)).toEqual([...NEVER].sort());
});

test('APP-242: the closed list is this one, and each kind on it is one that the Worker writes', () => {
  expect(MAY_WAIT).toEqual({
    proposal_ready: 'proposals', proposal_blocked: 'proposals', proposal_ending: 'proposals', research_complete: 'evening', weekly_report: 'evening',
    universe_first: 'names', list_renewed: 'names', price_alert: 'alerts', reminder: 'reminders',
  });
  expect(Object.keys(MAY_WAIT).filter(k => NEVER.includes(k))).toEqual([]);
  const code = Object.entries(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true })).filter(([f]) => !f.endsWith('notice-groups.ts')).map(([, t]) => t).join('\n');
  expect(Object.keys(MAY_WAIT).filter(k => !code.includes(`'${k}'`))).toEqual([]);
});

test('APP-242: one group muted stays in the app and off the phone, for good; the others come', async () => {
  await set({ muted: ['proposals'] });
  for (const kind of ['proposal_ready', 'proposal_blocked', 'research_complete', 'price_alert', 'reminder', 'list_renewed']) await tell(kind, NOON);
  expect(await due(LATER)).toEqual(['list_renewed', 'price_alert', 'reminder', 'research_complete']);
  expect(await DB.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind LIKE 'proposal%' AND read_at IS NULL").first('n')).toBe(2);
});

test('APP-242: in the quiet hours the list waits, over midnight and on the UK\'s clock in summer too; then it comes, unless it was read', async () => {
  await set({ quiet: { from: '22:00', to: '07:00' } });
  await tell('proposal_ready', '2026-12-28T21:30:00.000Z', 'before');
  expect(await due('2026-12-28T21:59:00.000Z')).toEqual(['before']);
  await tell('proposal_ready', '2026-12-28T22:10:00.000Z', 'night'); await tell('reminder', '2026-12-28T22:10:00.000Z', 'read'); await tell('safety', '2026-12-28T22:10:00.000Z', 'stop');
  for (const now of ['2026-12-28T22:11:00.000Z', '2026-12-29T00:00:00.000Z', '2026-12-29T06:59:00.000Z']) expect(await due(now), now).toEqual(['stop']);
  await DB.prepare("UPDATE notifications SET read_at = 'x' WHERE title = 'read'").run();
  expect(await due('2026-12-29T07:00:00.000Z')).toEqual(['before', 'night', 'stop']);
  // In June 21:30 UTC is 22:30 in the UK.
  await tell('proposal_ready', '2026-06-28T21:30:00.000Z', 'june');
  expect(await due('2026-06-28T21:31:00.000Z')).not.toContain('june');
  expect(await due('2026-06-29T06:00:00.000Z')).toContain('june');
});

test('APP-242: any part of the Worker can ask whether it is quiet now, by the same hours: over midnight, in summer, within a day, and never without any', async () => {
  const at = async (...times: string[]): Promise<boolean[]> => Promise.all(times.map(async t => isQuiet((await quietHours(DB, account)) ?? null, ukClock(`${t}:00.000Z`))));
  expect(await at('2026-12-28T23:00')).toEqual([false]); // nothing was ever set
  await set({ quiet: { from: '22:00', to: '07:00' } });
  expect(await at('2026-12-28T21:59', '2026-12-28T22:00', '2026-12-29T00:00', '2026-12-29T06:59', '2026-12-29T07:00', '2026-06-28T21:00')).toEqual([false, true, true, true, false, true]);
  await set({ quiet: { from: '09:00', to: '13:00' } });
  expect(await at('2026-12-28T08:59', '2026-12-28T09:00', '2026-12-28T13:00')).toEqual([false, true, false]);
  await set({});
  expect(await at('2026-12-28T23:00')).toEqual([false]);
});

test('APP-242: quiet hours within one day; none set holds nothing back', async () => {
  await set({ quiet: { from: '09:00', to: '13:00' } });
  await tell('proposal_ready', '2026-12-28T08:00:00.000Z');
  expect([await due('2026-12-28T08:59:00.000Z'), await due(NOON), await due('2026-12-28T13:00:00.000Z')]).toEqual([['proposal_ready'], [], ['proposal_ready']]);
  await set({});
  expect(await due(NOON)).toEqual(['proposal_ready']);
});

/** With "Proposal alerts" off. By its kind, one line for each that the Worker writes: whether it reaches the phone. */
const OFF: Record<string, boolean> = {
  proposal_ready: false, proposal_blocked: false, proposal_ending: false, order_filled: false, research_complete: false, weekly_report: false, universe_first: false, list_renewed: false,
  price_alert: true, reminder: true, safety: true, device: true, passkey: true, journal_broken: true, export_broken: true, look_late: true, list_let_in: true,
  run_problem: true, run_goes_without: true, universe_refused: true, order_ended: true, stop_sold: true, stops_back: true, big_move: true, name_gone: true, money_differs: true, intel_events: false, brand_new: true,
};
test.each(Object.entries(OFF))('ALR-009: "Proposal alerts" off, %s reaches the phone: %s; with it on, it does', async (kind, comes) => {
  await phone(0); await set({}); await tell(kind, NOON);
  expect(await due(LATER)).toEqual(comes ? [kind] : []);
  await phone(1);
  expect(await due(LATER)).toEqual([kind]);
});
test('ALR-009: every kind that is about safety, and every one that may wait, has its line above, and so has what Intelligence tells', () => {
  expect(Object.keys(OFF).sort()).toEqual([...NEVER, ...Object.keys(MAY_WAIT), 'intel_events'].sort());
});

test('APP-242: the round itself sends by it', async () => {
  await DB.prepare("UPDATE push_subscriptions SET p256dh = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth = 'BTBZMqHH6r4Tts7J_aSIgg'").run();
  await set({ muted: ['proposals'] });
  await tell('proposal_ready', NOON); await tell('safety', NOON);
  const transport = vi.fn(async () => new Response(null, { status: 201 }));
  expect(await sendPushes(env, LATER, transport)).toEqual({ sent: 1, failed: 0 });
});

const put = (body: unknown, over: Partial<Env> = {}): Promise<Response> => ask('/api/notification-settings', { app: worker, method: 'PUT', body: JSON.stringify(body), headers: { origin: 'https://pentad.example', 'idempotency-key': crypto.randomUUID() }, origin: 'https://pentad.example', env: { ...env, ...over } });
const get = async (): Promise<NoticeSettings> => NoticeSettings.parse(await (await ask('/api/notification-settings', { env })).json());

test('APP-242: the screen reads and changes it; the journal has what was set; what is not on the list is refused whole', async () => {
  expect(await get()).toMatchObject({ sample: false, muted: [], quiet: null, proposal_alerts: true, devices: 1 });
  expect(NoticeSettings.parse(await (await put({ muted: ['reminders', 'proposals', 'proposals'], quiet: { from: '23:00', to: '06:30' } })).json())).toMatchObject({ muted: ['proposals', 'reminders'], quiet: { from: '23:00', to: '06:30' } });
  expect(JSON.parse((await DB.prepare("SELECT shown_json AS s FROM owner_actions WHERE action = 'notices_set' ORDER BY rowid DESC LIMIT 1").first<string>('s'))!)).toEqual({ muted: ['proposals', 'reminders'], quiet: { from: '23:00', to: '06:30' } });
  for (const bad of [{ muted: ['safety'], quiet: null }, { muted: ['order_filled'], quiet: null }, { muted: [], quiet: { from: '22:00', to: '22:00' } }, { muted: [], quiet: { from: '24:00', to: '07:00' } }, { muted: [], quiet: null, safety: false }, {}, null]) {
    const res = await put(bad);
    expect([res.status, ErrorBody.parse(await res.json()).error.code], JSON.stringify(bad)).toEqual([400, 'bad_change']);
  }
  expect((await get()).muted).toEqual(['proposals', 'reminders']);
});

test('APP-242: a word in the row that the code does not know mutes nothing', async () => {
  await DB.prepare("INSERT INTO notification_settings (account_id, muted, updated_at) VALUES (?, '[\"safety\",\"everything\",7]', 'x')").bind(account).run();
  await tell('safety', NOON); await tell('proposal_ready', NOON);
  expect([await due(LATER), (await get()).muted]).toEqual([['proposal_ready', 'safety'], []]);
});

test('APP-242: the quiet hours are one set: what is changed here Intelligence keeps to, and the other way round; until something is chosen each keeps to its own', async () => {
  const [before, evening] = [await get(), '2026-12-28T21:40:00.000Z'];
  expect([before.quiet, before.quiet_chosen, (await readAlerts(env, account)).quiet]).toEqual([null, false, { begins: '22:30', ends: '07:00' }]);
  await put({ muted: ['reminders'] }); // muting a group chooses no hours
  expect([(await get()).quiet_chosen, (await readAlerts(env, account)).quiet]).toEqual([false, { begins: '22:30', ends: '07:00' }]);
  await put({ quiet: { from: '23:00', to: '06:00' } });
  expect([(await get()).muted, (await readAlerts(env, account)).quiet]).toEqual([['reminders'], { begins: '23:00', ends: '06:00' }]);
  await tell('proposal_ready', evening);
  expect(await due('2026-12-28T21:41:00.000Z')).toEqual(['proposal_ready']);
  await saveAlerts(env, account, { quiet: { begins: '21:00', ends: '08:00' } });
  expect([(await get()).quiet, await due('2026-12-28T21:41:00.000Z')]).toEqual([{ from: '21:00', to: '08:00' }, []]);
  await put({ quiet: null });
  expect([(await get()).quiet_chosen, (await readAlerts(env, account)).quiet, await due('2026-12-28T21:41:00.000Z')]).toEqual([true, null, ['proposal_ready']]);
});

/** A proposal of this evening, as it stands at the end. */
const proposed = async (id: string, at: string, ...became: string[]): Promise<void> => {
  await cameFrom(DB, 'r', account);
  await insert('proposals', { id, run_id: 'r', account_id: account, call_id: id, symbol: 'NOVA', side: 'sell', qty: '1', order_type: 'market', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: at });
  for (const status of became) await insert('proposal_events', { id: `${id}-${status}`, proposal_id: id, status, created_at: at });
  await notify(DB, { accountId: account, kind: 'proposal_ready', category: 'trades', title: id, body: 'b', link: '/proposals', dedupeKey: `proposal:${id}` }, at);
};
const ends = (date: string, at: string): Promise<void> => notify(DB, { accountId: account, kind: 'proposal_ending', category: 'trades', title: `ends ${date}`, body: 'b', link: '/proposals', dedupeKey: `ending:${date}` }, at);
test('APP-242: what waited comes only while it is still so: a proposal that was decided in the night is not "ready" in the morning', async () => {
  await set({ quiet: { from: '21:00', to: '07:00' } });
  for (const [id, ...became] of [['waits'], ['approved', 'approved'], ['skipped', 'skipped'], ['over', 'expired']] as const) await proposed(id, '2026-12-28T21:50:00.000Z', ...became);
  expect(await due('2026-12-29T06:59:00.000Z')).toEqual([]);
  expect(await due('2026-12-29T07:00:00.000Z')).toEqual(['approved', 'waits']);
});
test('APP-242: "ends at 21:15" that waited past the end never comes, nor when nothing waits any more; before the end it does', async () => {
  await set({ quiet: { from: '18:00', to: '20:30' } });
  await ends('2026-12-30', '2026-12-30T19:15:00.000Z');
  expect(await due('2026-12-30T20:30:00.000Z')).toEqual([]); // nothing waits
  // An order of the Owner's own that waits for the passkey is none of the agents' (ADR-036).
  await insert('owner_actions', { id: 'own', account_id: account, action: 'sell_by_hand', subject_kind: 'asset', subject_id: 'NOVA', created_at: '2026-12-30T20:25:00.000Z' });
  await insert('proposals', { id: 'own', run_id: 'owner:own', account_id: account, call_id: 'owner:own', symbol: 'NOVA', side: 'sell', qty: '1', order_type: 'market', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', origin: 'owner', created_at: '2026-12-30T20:25:00.000Z' });
  expect(await due('2026-12-30T20:30:00.000Z')).toEqual([]);
  await proposed('waits-long', '2026-12-29T21:50:00.000Z'); await DB.prepare("UPDATE notifications SET read_at = 'x' WHERE kind = 'proposal_ready'").run();
  expect([await due('2026-12-30T20:29:00.000Z'), await due('2026-12-30T20:30:00.000Z'), await due('2026-12-30T21:14:00.000Z'), await due('2026-12-30T21:15:00.000Z'), await due('2026-12-31T00:10:00.000Z')]).toEqual([[], ['ends 2026-12-30'], ['ends 2026-12-30'], [], []]);
});

test('APP-242: nothing but the closed list is ever left out for being over, and a proposal whose state cannot be read lets its message out', async () => {
  await proposed('done', NOON, 'skipped');
  const keys = ['proposal:done', 'ending:2026-12-01', 'reminder:old:x'];
  await insert('reminders', { id: 'old', account_id: account, event_kind: 'earnings', event_id: 'earnings:AAA:2026-12-01', fire_at: 'x', status: 'told', created_at: 'x' });
  const told = async (kind: string, key: string): Promise<boolean> => {
    await DB.batch([DB.prepare('DELETE FROM push_deliveries'), DB.prepare('DELETE FROM notifications')]);
    await notify(DB, { accountId: account, kind, category: 'trades', title: kind, body: 'b', link: '/agents', dedupeKey: key }, NOON);
    return (await due(LATER)).length === 1;
  };
  const left: string[] = [];
  for (const kind of [...NEVER, ...Object.keys(MAY_WAIT)]) for (const key of keys) if (!(await told(kind, key))) left.push(`${kind} ${key}`);
  expect(left).toEqual(['proposal_ready proposal:done', 'proposal_ending ending:2026-12-01', 'reminder reminder:old:x']);
  expect(await told('proposal_ready', 'proposal:unknown')).toBe(true);
  const view = (await DB.prepare("SELECT sql FROM sqlite_master WHERE name = 'v_proposal_status'").first<string>('sql'))!;
  await DB.prepare('DROP VIEW v_proposal_status').run();
  try { expect(await told('proposal_ready', 'proposal:done')).toBe(true); } finally { await DB.prepare(view).run(); }
});
test('APP-242: a reminder that waited comes on the day of its event, and not on the day after', async () => {
  await set({ quiet: { from: '18:00', to: '07:00' } });
  for (const [id, day] of [['a', '2026-12-28'], ['b', '2026-12-29']] as const) {
    await insert('reminders', { id, account_id: account, event_kind: 'earnings', event_id: `earnings:AAA:${day}`, fire_at: '2026-12-28T18:30:00.000Z', status: 'told', created_at: 'x' });
    await notify(DB, { accountId: account, kind: 'reminder', category: 'alerts', title: day, body: 'b', link: '/calendar', dedupeKey: `reminder:${id}:2026-12-28T18:30:00.000Z` }, '2026-12-28T18:30:00.000Z');
  }
  expect([await due('2026-12-28T23:59:00.000Z'), await due('2026-12-29T07:00:00.000Z')]).toEqual([[], ['2026-12-29']]);
  await set({ quiet: null });
  expect(await due('2026-12-28T18:31:00.000Z')).toEqual(['2026-12-28', '2026-12-29']);
});

/** Every kind that the Worker writes a notice under, as its code names them: `kind: …, category: …`. */
const written = (): string[] => [...new Set(Object.values(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }))
  .flatMap(t => [...t.matchAll(/\bkind: ([^,;{}]+),\s*category:/g)].flatMap(m => [...m[1]!.matchAll(/'([a-z_]+)'(?!\s*\?)/g)].map(k => k[1]!))))].filter(k => !['stop', 'complete'].includes(k)).sort();
test('APP-242: each kind that the Worker writes is named here as one that always goes out, or is on the closed list: a new one fails this until somebody has decided', () => {
  const all = written();
  expect(all.length).toBeGreaterThan(20);
  expect(all.filter(k => !NEVER.includes(k) && !(k in MAY_WAIT))).toEqual([]);
});

test('APP-242: settings that cannot be read silence nothing: all of it goes out at once', async () => {
  await set({ muted: [...ALL], quiet: { from: '00:00', to: '23:59' } });
  await tell('proposal_ready', NOON); await tell('safety', NOON);
  expect(await due(LATER)).toEqual(['safety']);
  await DB.exec('ALTER TABLE notification_settings RENAME TO gone_settings');
  try { expect(await due(LATER)).toEqual(['proposal_ready', 'safety']); await sendPushes(env, LATER, vi.fn(async () => new Response(null, { status: 201 }))); } finally { await DB.exec('ALTER TABLE gone_settings RENAME TO notification_settings'); }
  expect(await DB.prepare("SELECT ok, note FROM job_runs WHERE step = 'push settings'").first()).toEqual({ ok: 0, note: 'the notice settings could not be read, so everything went out' });
});
test('ALR-008: a note that cannot be written holds no alarm back either', async () => {
  vi.spyOn(console, 'error').mockReturnValue(undefined);
  await tell('safety', NOON);
  await DB.exec('ALTER TABLE notification_settings RENAME TO gone_settings');
  try { expect((await duePushes(DB, LATER, () => Promise.reject(new Error('full')))).map(d => d.title)).toEqual(['safety']); } finally { await DB.exec('ALTER TABLE gone_settings RENAME TO notification_settings'); }
});
