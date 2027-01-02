// ALR-001, 003, 007, 008, 010: what holds for every notice, whichever part of Pentad writes it. Companies and figures are invented.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { parseDecimal } from '@pentad/core/decimal';
import { Agents, Menu, Notifications } from '@pentad/shared/schemas';
import * as broker from '../src/broker/notify.ts';
import { turnOn } from '../src/broker/switch.ts';
import { sendPushes } from '../src/run/notices.ts';
import { ensureAccount } from '../src/storage/account.ts';
import { checkAlerts, waiting } from '../src/storage/alerts.ts';
import { notify } from '../src/storage/notify.ts';
import { setReminder, tellReminders } from '../src/storage/read-calendar.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import phase7 from '../../../gates/phase-7.yaml';
import sw from '../../../apps/web/src/sw.js?raw';

const DB = bindings.DB, NOW = '2026-12-29T12:00:00.000Z', REPLAYS = Number(/"duplicate_replays": (\d+)/.exec(phase7)?.[1]);
const env = makeEnv({ DATA_SOURCE: 'recorded' });
let account = '';
beforeEach(async () => {
  serveKeys();
  await DB.batch(['notifications', 'push_subscriptions', 'push_deliveries', 'price_alerts', 'reminders', 'earnings_events', 'universe_members', 'idempotency_keys'].map(t => DB.prepare(`DELETE FROM ${t}`)));
  account = await ensureAccount(env);
  await DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES ('AAA', 'v', 'AAA', 'Alpha Inc.', 'us_equity', 'us', 1, '1', '2026-01-01')").run();
});
const told = async (): Promise<unknown[]> => (await DB.prepare('SELECT title FROM notifications ORDER BY rowid').all<{ title: string }>()).results.map(r => r.title);
const sources = (): [string, string][] => Object.entries(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true })).map(([name, text]) => [name, text.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, '')]);

test('a notice is written in two places, each with the key of its event; what is sent is read from there, but for the last word to a removed device', () => {
  const having = (what: RegExp): string[] => sources().filter(([, text]) => what.test(text)).map(([name]) => name.slice(7)).sort();
  expect(having(/INTO\s+notifications\b/i)).toEqual(['broker/notify.ts', 'storage/notify.ts']);
  expect(having(/\bsend\b[^;]*from '[^']*providers\/push\.ts'/)).toEqual(['run/notices.ts']);
  const [, notices] = sources().find(([name]) => name.endsWith('run/notices.ts'))!;
  expect([...notices.matchAll(/await send\((\w+), \{ text(: textOf\(d, now\))?/g)].map(m => [m[1], m[2] !== undefined])).toEqual([['d', true], ['device', false]]);
});

test('one event told again and again, as often as the gate asks, is one notice: a price alert, a reminder, and each way to write one', { timeout: 60_000 }, async () => {
  expect(REPLAYS).toBeGreaterThanOrEqual(1000);
  await DB.prepare("INSERT INTO earnings_events (id, symbol, event_date, hour, raw_id, fetched_at) VALUES ('e', 'AAA', '2026-12-29', 'amc', 'r', '2026-12-28T21:20:00.000Z')").run();
  await DB.prepare("INSERT INTO price_alerts (id, account_id, symbol, direction, target, frequency, push, created_at) VALUES ('p', ?, 'NOVA/USD', 'above', '100', 'always', 1, '2026-12-29T10:00:00.000Z')").bind(account).run();
  const prices = new Map([['NOVA/USD', { price: parseDecimal('105'), at: '2026-12-29T11:59:59.000Z' }]]);
  for (let k = 0; k < REPLAYS; k++) {
    const now = new Date(Date.parse(NOW) + k * 1000).toISOString(); // later each time, as a real retry is
    // As if what was noted beside the notice had been lost each time: only the notice's own key is left to stop a second one.
    await DB.batch([
      DB.prepare("UPDATE price_alerts SET last_price = '90', last_price_at = '2026-12-29T11:55:00.000Z', last_fired_at = NULL, status = 'active'"),
      DB.prepare("INSERT INTO reminders (id, account_id, event_kind, event_id, fire_at, created_at) VALUES ('r', ?, 'earnings', 'earnings:AAA:2026-12-29', '2026-12-29T08:00:00.000Z', 'x') ON CONFLICT DO UPDATE SET status = 'set'").bind(account),
    ]);
    await Promise.all([
      waiting(DB, true).then(all => checkAlerts(DB, all, prices, at => at.slice(0, 10), now)),
      tellReminders(DB, '2026-12-29', now),
      notify(DB, { accountId: account, kind: 'proposal_ready', category: 'trades', title: 'Proposal ready', body: 'Buy AAA', link: '/proposals', dedupeKey: 'proposal:1' }, now),
      broker.notify(DB, account, { kind: 'order_filled', category: 'trades', title: 'AAA order filled', body: '1 share bought at $25.10', symbol: 'AAA', link: '/orders/1', key: 'order:1:ended' }, now),
    ]);
  }
  expect((await told()).sort()).toEqual(['AAA order filled', 'Alpha Inc.: earnings', 'NOVA/USD crossed $100.00', 'Proposal ready']);
});

test('no words of a notice are built from anything named after a balance, an account number, an address or a secret', () => {
  const PRIVATE = /equity|cash|balance|buying_?power|portfolio_?value|account_?(?:number|no\b)|owner_?email|\bemail|endpoint|p256dh|secret/i;
  const inText = (code: string): string[] => [...code.matchAll(/`(?:[^`\\]|\\.)*`/g)].flatMap(([t]) => (/\b(?:SELECT|INSERT|UPDATE|DELETE)\b/.test(t) ? [] : [...t.matchAll(/\$\{([^}]*)\}/g)].map(m => m[1]!))).filter(e => PRIVATE.test(e));
  const files = sources().filter(([, text]) => /\b(?:notify|notice|turnOn)\(/.test(text));
  expect(files.length).toBeGreaterThan(10);
  expect(files.flatMap(([name, text]) => inText(text).map(e => `${name}: ${e}`))).toEqual([]);
  expect(inText('const body = `You have ${account.equity} left`;')).toEqual(['account.equity']); // and it would be seen
});

test('when the last phone is gone, the Agents screen shows alerts as off', async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const text = (b: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const pub = text(await crypto.subtle.exportKey('raw', pair.publicKey) as ArrayBuffer), priv = (await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey).d!;
  const live = makeEnv({ DATA_SOURCE: 'recorded', VAPID_PUBLIC_KEY: pub, VAPID_PRIVATE_KEY: priv, VAPID_SUBJECT: 'https://pentad.example' });
  await DB.prepare("INSERT INTO push_subscriptions (id, account_id, endpoint, p256dh, auth, proposal_alerts, created_at) VALUES ('d', ?1, 'https://web.push.apple.com/phone', ?2, 'BTBZMqHH6r4Tts7J_aSIgg', 1, '2026-12-29T11:00:00.000Z')").bind(account, pub).run();
  await notify(DB, { accountId: account, kind: 'order_filled', category: 'trades', title: 'one', body: 'b', link: '/orders', dedupeKey: 'one' }, NOW);
  const isOn = async (): Promise<boolean> => Agents.parse(await (await ask('/api/agents', { env: live })).json()).device.proposal_alerts;
  expect(await isOn()).toBe(true);
  await sendPushes(live, '2026-12-29T12:01:00.000Z', async () => new Response(null, { status: 410 }));
  expect(await isOn()).toBe(false);
});

test('"Mark all read" clears the count in Notifications and in the menu', async () => {
  for (const k of ['a', 'b']) await notify(DB, { accountId: account, kind: 'order_filled', category: 'trades', title: k, body: 'b', link: '/orders', dedupeKey: k }, NOW);
  const counts = async (): Promise<number[]> => [Notifications.parse(await (await ask('/api/notifications', { env })).json()).unread, Menu.parse(await (await ask('/api/menu', { env })).json()).unread];
  expect(await counts()).toEqual([2, 2]);
  expect((await ask('/api/notifications/read', { env, method: 'POST', headers: { origin: 'https://pentad-preview.example.workers.dev', 'idempotency-key': crypto.randomUUID() } })).status).toBe(200);
  expect(await counts()).toEqual([0, 0]);
});

test('for an event with only a day the reminder comes at eight in London, in summer too', async () => {
  await DB.prepare("INSERT INTO earnings_events (id, symbol, event_date, hour, raw_id, fetched_at) VALUES ('s', 'AAA', '2027-07-01', 'amc', 'r', '2027-06-30T21:20:00.000Z')").run();
  expect(await setReminder(DB, account, 'earnings:AAA:2027-07-01', true, '2027-06-30T22:00:00.000Z', 'x')).toBe('done');
  expect(await DB.prepare('SELECT fire_at FROM reminders').first('fire_at')).toBe('2027-07-01T07:00:00.000Z');
});

test('the phone shows a message without a button', () => {
  const shown = /showNotification\(([\s\S]*?)\n {2}\}\)\);/.exec(sw)![1]!;
  expect([...shown.matchAll(/said\.(\w+)/g)].map(m => m[1]).filter((k, at, all) => all.indexOf(k) === at).sort()).toEqual(['body', 'id', 'link', 'title']);
  expect(sw.replace(/\/\/.*$/gm, '')).not.toMatch(/\bactions?\b|\.\.\.said/);
});

test.each(['reconciliation', 'no_stop', 'journal', 'broker', 'overspend'] as const)('trading that stops by itself because of %s is a safety notice', async cause => {
  const own = `${account}-${cause}`; // the switch's rows stay, so each cause has an account of its own
  expect(await turnOn(DB, own, cause, 'Why.', NOW)).toBe(true);
  expect(await DB.prepare('SELECT kind, title, body, link FROM notifications').first()).toEqual({ kind: 'safety', title: 'Trading stopped', body: 'Why.', link: '/agents' });
});
