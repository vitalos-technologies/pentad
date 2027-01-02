// API-005 over the whole app: every address that changes something is limited, and it is known where each change is written down.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import journal from '../../../config/journal-tables.json';
import { app } from '../src/index.ts';
import { ask, serveKeys } from './helpers.ts';

const DB = bindings.DB, ORIGIN = 'https://pentad-preview.example.workers.dev';
/** What each writes: its rows in `owner_actions`, or the journal's own table for it. A question for the passkey changes nothing yet; its use is in `passkey_uses`. */
const WRITES: Record<string, string> = {
  'POST /api/proposals/:id/approve': 'approve', 'POST /api/proposals/:id/confirm': 'confirm', 'POST /api/proposals/:id/skip': 'skip', 'POST /api/orders/:id/cancel': 'cancel',
  'POST /api/switch': 'switch_on, switch_off', 'POST /api/outside/:id/answer': 'outside_mine, outside_not_mine', 'POST /api/differences/accept': 'accept_account',
  'POST /api/lists': 'list_made', 'PUT /api/lists/:id': 'list_changed', 'DELETE /api/lists/:id': 'list_removed',
  'PUT /api/watchlist': 'pin, follow', 'PUT /api/watchlist/:symbol': 'pin, follow', 'DELETE /api/watchlist/:symbol': 'pin, follow', 'POST /api/universe/let-in': 'universe_let_in', 'POST /api/universe/build': 'universe_build', 'PUT /api/intelligence/alerts': 'intel_alerts',
  'POST /api/alerts': 'alert_added', 'DELETE /api/alerts/:id': 'alert_removed', 'POST /api/reminders/:id': 'reminder_set', 'DELETE /api/reminders/:id': 'reminder_removed',
  'POST /api/news/:id/save': 'news_saved', 'DELETE /api/news/:id/save': 'news_unsaved', 'POST /api/notifications/read': 'all_read',
  'POST /api/push/subscribe': 'device_added, alerts_on', 'DELETE /api/push/subscribe': 'alerts_off', 'DELETE /api/push/devices/:id': 'device_removed',
  'POST /api/passkeys': 'table passkeys', 'DELETE /api/passkeys/:id': 'table passkey_removals', 'POST /api/passkeys/code': 'table passkey_codes', 'POST /api/passkeys/code/confirm': 'table passkey_codes_typed',
  'POST /api/passkeys/reset': 'table passkey_resets', 'DELETE /api/passkeys/reset': 'table passkey_reset_cancels',
};
const QUESTIONS = ['proposals/:id', 'switch', 'differences', 'passkeys', 'passkeys/code'].map(of => `POST /api/${of}/challenge`);
/** Not the Owner's, and no page sends it: the look at the live version says that it was made (ADR-014). One row that is no journal's, at most once a minute: access.test.ts and watchdog.test.ts. */
const FROM_OUTSIDE = ['POST /api/health'];
const change = (route: string, body = '{}'): Promise<Response> => {
  const [method, path] = route.split(' ') as [string, string];
  return ask(path.replace(':id', 'demo'), { method, body, headers: { origin: ORIGIN, 'idempotency-key': crypto.randomUUID() } });
};
/** The minute is full: ten of one kind have just been sent. */
const full = async (route: string): Promise<void> => {
  await DB.prepare('DELETE FROM idempotency_keys').run();
  await DB.batch(Array.from({ length: 10 }, (_, n) => DB.prepare("INSERT INTO idempotency_keys (key, route, body_hash, created_at) VALUES (?, ?, 'h', ?)").bind(`full-${n}`, route, new Date().toISOString())));
};
beforeEach(() => { serveKeys(); });

test('API-005: every change is on this list with what it writes in the journal; a new one fails here until it is', () => {
  const routes = new Set(app.routes.filter(r => !['GET', 'ALL'].includes(r.method)).map(r => `${r.method} ${r.path}`));
  expect([...routes].sort()).toEqual([...Object.keys(WRITES), ...QUESTIONS, ...FROM_OUTSIDE].sort());
  const tables = Object.values(WRITES).flatMap(w => (w.startsWith('table ') ? [w.slice(6)] : []));
  expect(tables.filter(t => !journal.tables.includes(t))).toEqual([]);
});

test('API-005: after ten changes in a minute each of them is refused, but the stop; questions have ten of their own', async () => {
  await full('PUT /api/watchlist');
  for (const route of Object.keys(WRITES)) expect((await change(route)).status, route).toBe(429);
  for (const route of QUESTIONS) expect((await change(route)).status, route).not.toBe(429);
  expect((await change('POST /api/switch', '{"state":"on"}')).status).not.toBe(429);
  await full('POST /api/switch/challenge');
  for (const route of QUESTIONS) expect((await change(route)).status, route).toBe(429);
  expect((await change('POST /api/notifications/read')).status).not.toBe(429);
});
