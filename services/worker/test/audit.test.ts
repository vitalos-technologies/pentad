// Audit trail (APP-249, APP-255): what the Owner did and what Pentad changed, each kind with its own few fields and nothing else.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { AUDIT, Audit, type AuditRow } from '@pentad/shared/schemas';
import { ask, makeEnv, serveKeys } from './helpers.ts';

let me = '', made = 0, n = 0;
const db = bindings.DB, live = makeEnv({ DATA_SOURCE: 'live' }), SECRET = 'sentinel-of-what-stays-inside';
const at = (minute: number): string => new Date(Date.UTC(2026, 11, 30, 12, minute)).toISOString();
const add = (table: string, row: Record<string, unknown>): Promise<unknown> => db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const did = (minute: number, action: string, kind: string | null, id: string | null, shown: object | null = null): Promise<unknown> => add('owner_actions', { id: `x${n++}`, account_id: me, action, subject_kind: kind, subject_id: id, shown_json: shown && JSON.stringify({ note: SECRET, ...shown }), created_at: at(minute) });
const trail = async (query = ''): Promise<Audit> => Audit.parse(await (await ask(`/api/audit${query}`, { env: live })).json());
const kinds = (a: Audit): string[] => a.items.map(r => r.kind);
const NONE = { name: null, side: null, order_id: null, device: null, cause: null, alert: null, names: null };
const fields = (r: AuditRow): object => Object.fromEntries(Object.entries(r).filter(([k]) => !['id', 'at', 'kind'].includes(k)));

beforeEach(async () => {
  await db.prepare('DELETE FROM accounts').run(); vi.restoreAllMocks(); serveKeys();
  me = `aud${++made}`; await add('accounts', { id: me, owner_email: 'owner@example.invalid', created_at: at(0) });
});

test('each kind has its own fields, and nothing that was stored beside them', async () => {
  await add('price_alerts', { id: `${me}al`, account_id: me, symbol: 'NOVA', direction: 'above', target: '410.00', frequency: 'once', created_at: at(0) });
  await add('external_events', { id: `${me}ex`, account_id: me, kind: 'order', symbol: 'KITE', amount_cents: 47_500, detail_json: `{"note":"${SECRET}"}`, created_at: at(0) });
  await did(1, 'alert_added', 'alert', `${me}al`, { symbol: 'NOVA' });
  await did(2, 'outside_not_mine', 'external_event', `${me}ex`, { text: SECRET });
  await did(3, 'device_added', 'device', 'device-id', { device: 'iPhone' });
  await did(4, 'device_removed', 'device', 'device-id', { device: `Mozilla ${SECRET}` });
  await did(5, 'universe_let_in', 'universe', 'v2', { version: SECRET, comes_in: ['A', 'B'], goes_out: ['C'], held: [SECRET] });
  await did(6, 'pin', 'watchlist', null, { before: [SECRET], after: ['NOVA'] });
  await add('switch_events', { id: `${me}s`, account_id: me, state: 'on', cause: 'no_stop', detail: SECRET, created_at: at(7) });
  await add('loss_days', { id: `${me}l`, account_id: me, london_date: '2026-12-30', breached_at: at(8), baseline_cents: 1, net_flows_cents: 2, value_cents: 3 });
  const got = await trail();
  expect(kinds(got)).toEqual(['buys_stopped', 'stopped', 'pin', 'universe_let_in', 'device_removed', 'device_added', 'outside_not_mine', 'alert_added']);
  expect(got.items.map(fields)).toEqual([
    NONE, { ...NONE, cause: 'no_stop' }, NONE, { ...NONE, names: { in: 2, out: 1 } }, NONE, { ...NONE, device: 'iPhone' },
    { ...NONE, name: { symbol: 'KITE', sub: 'KITE', logo: null } }, { ...NONE, name: { symbol: 'NOVA', sub: 'NOVA', logo: null }, alert: { direction: 'above', target: '410.00' } },
  ]);
  expect(JSON.stringify(got)).not.toMatch(new RegExp(`${SECRET}|Mozilla|device-id|47500|${me}`));
});

test('a passkey shows its name, a recovery code only its time: no id, no key, no hash', async () => {
  const key = { account_id: me, host: 'h', public_key: `public-${SECRET}`, generation: 1 };
  await add('passkeys', { id: `${me}-credential`, ...key, name: 'Phone', created_at: at(1) });
  await add('passkey_removals', { id: `${me}r`, passkey_id: `${me}-credential`, created_at: at(4) });
  await add('passkey_codes', { id: `${me}c`, account_id: me, code_hash: `${me}${SECRET}`, generation: 1, created_at: at(2) });
  await add('passkey_codes_typed', { id: `${me}t`, code_id: `${me}c`, created_at: at(3) });
  const got = await trail('?filter=security');
  expect(got.items.map(r => [r.kind, r.device])).toEqual([['passkey_removed', 'Phone'], ['code_kept', null], ['code_made', null], ['passkey_added', 'Phone']]);
  expect(JSON.stringify(got)).not.toMatch(new RegExp(`${SECRET}|credential|${me}`));
});

test('a record that nobody has taught it is another event with its time, and stands under no filter', async () => {
  await did(1, 'something_new', 'device', 'd', { device: 'iPhone' });
  const got = await trail();
  expect(got.items).toMatchObject([{ kind: 'other', at: at(1), ...NONE }]);
  for (const f of Object.keys(AUDIT)) expect((await trail(`?filter=${f}`)).items).toEqual([]);
});

test('the Owner\'s own stop is told once, and another account\'s records never', async () => {
  await did(1, 'switch_on', 'switch', 's');
  await add('switch_events', { id: `${me}s`, account_id: me, state: 'on', cause: 'owner', detail: null, created_at: at(1) });
  await add('owner_actions', { id: `x${n++}`, account_id: 'somebody', action: 'pin', subject_kind: null, subject_id: null, shown_json: null, created_at: at(2) });
  expect(kinds(await trail())).toEqual(['switch_on']);
});

test('page by page, each record once, also where many are of the same moment', async () => {
  for (let k = 0; k < 95; k++) await did(k < 60 ? 5 : k, k % 2 ? 'news_saved' : 'pin', null, null);
  const seen: string[] = [];
  let next: string | null = '';
  for (let pages = 0; next !== null; pages++) {
    expect(pages).toBeLessThan(4);
    const got: Audit = await trail(next && `?before=${encodeURIComponent(next)}`);
    seen.push(...got.items.map(r => r.id)); next = got.next;
  }
  expect([seen.length, new Set(seen).size]).toEqual([95, 95]);
  // With a filter the page is full of what was asked for, not of what is left of a page.
  await did(99, 'switch_on', 'switch', 's');
  const only = await trail('?filter=settings');
  expect([only.items.length, only.next !== null, kinds(only).includes('switch_on')]).toEqual([40, true, false]);
});

test('a filter or a page that is not there is refused, and nobody but the Owner may ask', async () => {
  const status = async (q: string, jwt?: null): Promise<number> => (await ask(`/api/audit${q}`, { env: live, ...(jwt === null && { jwt }) })).status;
  expect([await status('?filter=x'), await status('?before=a:9'), await status("?before=' OR 1=1"), await status('', null)]).toEqual([400, 400, 400, 401]);
});

test('every action that the code writes down has its kind here', () => {
  const code = Object.values(import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true })).join('\n');
  const written = [
    ...code.matchAll(/ownerDid(?:IfChanged|Once)?\(\w+(?:\.env\.DB|\.DB)?, \w+, (?:known \? '(\w+)' : )?'(\w+)'/g), ...code.matchAll(/'owner_actions', \{[^}]*action: (?:mine \? '(\w+)' : )?'(\w+)'/g),
    ...code.matchAll(/ownerAction\(p, '(\w+)'/g), ...code.matchAll(/(?:BUILD|LET_IN) = '(\w+)'/g),
  ].flatMap(m => m.slice(1).filter(Boolean));
  expect(new Set(written).size).toBeGreaterThan(20);
  const known: readonly string[] = Object.values(AUDIT).flat();
  expect([...new Set(written)].filter(a => !known.includes(a))).toEqual([]);
});
