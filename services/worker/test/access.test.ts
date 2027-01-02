// API-001, SEC-001, FND-004: nothing is reachable without a verified sign-in.
import { env as bindings } from 'cloudflare:workers';
import { beforeEach, expect, test, vi } from 'vitest';
import { callerOf } from '../src/access.ts';
import type { Env } from '../src/env.ts';
import { CLIENT, HEALTH, OWNER, ask, makeEnv, serveKeys, token, type TokenOptions } from './helpers.ts';

beforeEach(() => { vi.restoreAllMocks(); serveKeys(); });

const PATHS = ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/assets/app-1.js', '/agents', '/api/health', '/api/today', '/api/system', '/api/nothing', '//api/today', '/api/%74oday'];
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'DELETE', 'OPTIONS'];

test('without a token every path and method is refused, static files included', async () => {
  const env = makeEnv();
  const files = vi.spyOn(env.ASSETS, 'fetch'), database = vi.spyOn(env.DB, 'prepare');
  for (const path of PATHS) for (const method of METHODS) {
    const res = await ask(path, { method, jwt: null, env });
    expect(res.status, `${method} ${path}`).toBe(401);
    expect(await res.text()).not.toContain('file');
  }
  expect(files).not.toHaveBeenCalled();
  expect(database).not.toHaveBeenCalled();
});

test('the Owner gets in, whatever the capitals in the address', async () => {
  expect((await ask('/')).status).toBe(200);
  expect((await ask('/api/today', { jwt: await token({ claims: { type: 'app', email: OWNER.toUpperCase() } }) })).status).toBe(200);
});

test('SEC-010: a route can read when the Owner signed in, and the health token is not the Owner', async () => {
  const asked = async (jwt: string): Promise<unknown> => callerOf(new Request('https://x.example/api/health', { headers: { 'cf-access-jwt-assertion': jwt } }), makeEnv());
  const jwt = await token();
  const { iat } = JSON.parse(atob(jwt.split('.')[1]!.replaceAll('-', '+').replaceAll('_', '/'))) as { iat: number };
  expect(await asked(jwt)).toEqual({ kind: 'owner', tokenIssuedAt: new Date(iat * 1000) });
  expect(await asked(await ci())).toEqual({ kind: 'health' });
});

const BAD: [string, TokenOptions][] = [
  ['someone else', { claims: { type: 'app', email: 'other@example.invalid' } }],
  ['an address that only starts the same', { claims: { type: 'app', email: `${OWNER}.evil` } }],
  ['no email', { claims: { type: 'app' } }],
  ['a list of emails', { claims: { type: 'app', email: [OWNER] } }],
  ['another application', { aud: 'aud-other' }],
  ['another team', { iss: 'https://other.cloudflareaccess.com' }],
  ['expired', { exp: -60 }],
  ['no expiry', { exp: null }],
  ['signed by someone else', { wrongKey: true }],
  ['not an application token', { claims: { type: 'org', email: OWNER } }],
  ['a service token', { claims: { type: 'app', common_name: CLIENT } }],
];
test.each(BAD)('refused: %s', async (_, options) => {
  for (const path of ['/', '/api/today']) expect((await ask(path, { jwt: await token(options) })).status).toBe(401);
});

test('refused: not a token at all, and an unsigned one', async () => {
  const part = (o: object): string => btoa(JSON.stringify(o)).replace(/=+$/, '');
  const unsigned = `${part({ alg: 'none' })}.${part({ iss: 'https://team.cloudflareaccess.com', aud: 'aud-main', email: OWNER, type: 'app', iat: 1, exp: 9e9 })}.`;
  for (const jwt of ['forged', unsigned]) expect((await ask('/', { jwt })).status).toBe(401);
});

test('fails closed: any missing Access setting refuses even the Owner', async () => {
  for (const name of ['ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'OWNER_EMAIL'] as const) for (const value of [undefined, '']) {
    const env = { ...makeEnv(), [name]: value };
    for (const path of ['/', '/api/today', '/api/health']) expect((await ask(path, { env })).status, `${name} ${path}`).toBe(401);
  }
});

test('fails closed: a team address that is not Cloudflare Access is never asked for keys', async () => {
  for (const team of ['evil.example', 'team.cloudflareaccess.com.evil.example', 'evil.example/team.cloudflareaccess.com']) {
    expect((await ask('/', { env: makeEnv({ ACCESS_TEAM_DOMAIN: team }) })).status).toBe(401);
  }
  expect(fetch).not.toHaveBeenCalled();
});

test('fails closed: the keys cannot be fetched', async () => {
  vi.mocked(fetch).mockRejectedValue(new Error('down'));
  expect((await ask('/', { env: makeEnv({ ACCESS_TEAM_DOMAIN: 'other-team.cloudflareaccess.com' }) })).status).toBe(401);
});

test('keys that cannot be read are said in the log, by name alone; a bad token is not', async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let n = 0;
  const env = (): Env => makeEnv({ ACCESS_TEAM_DOMAIN: `log${++n}.cloudflareaccess.com` }); // each with keys that nobody has read yet
  await ask('/api/today', { jwt: await token({ wrongKey: true }) });
  await ask('/api/today', { jwt: 'not-a-token' });
  expect(said).not.toHaveBeenCalled();
  for (const answer of [async () => { throw new TypeError('secret words'); }, async () => new Response('secret words', { status: 503 })]) {
    vi.mocked(fetch).mockImplementation(answer);
    expect((await ask('/api/today', { jwt: await token(), env: env() })).status).toBe(401);
  }
  const lines = said.mock.calls.map(([line]) => JSON.parse(String(line)) as { at: string; error: string });
  expect(new Set(lines.map(l => l.at))).toEqual(new Set(['access']));
  expect(lines.length).toBeGreaterThanOrEqual(2);
  expect(JSON.stringify(lines)).not.toContain('secret words');
});

test('fails closed: the Owner is refused over http, for every path', async () => {
  for (const path of ['/', '/api/today', '/api/health']) {
    expect((await ask(path, { origin: 'http://pentad-preview.example.workers.dev' })).status).toBe(401);
    expect((await ask(path)).status).not.toBe(401);
  }
});

test('no sign-in is needed only for wrangler dev on this machine', async () => {
  const local = makeEnv({ APP_ENV: 'local' });
  expect((await ask('/', { env: local, jwt: null, origin: 'http://localhost:8787' })).status).toBe(200);
  expect((await ask('/', { env: local, jwt: null })).status).toBe(401); // the local settings, deployed by mistake
  expect((await ask('/', { jwt: null, origin: 'http://localhost:8787' })).status).toBe(401);
  expect((await ask('/', { env: { ...makeEnv(), APP_ENV: undefined } as unknown as Env, jwt: null, origin: 'http://localhost' })).status).toBe(401);
});

// ADR-014: the service token CI uses reaches the health check, to read it and to report a good look, and nothing else.
const ci = (options: TokenOptions = {}): Promise<string> => token({ aud: HEALTH, claims: { type: 'app', common_name: CLIENT, sub: '' }, ...options });
test('the health token opens GET /api/health', async () => expect((await ask('/api/health', { jwt: await ci() })).status).toBe(200));
test('the health token opens nothing else', async () => {
  for (const path of PATHS.filter(p => p !== '/api/health').concat('/api/health/', '/api/health/x', '/API/health')) expect((await ask(path, { jwt: await ci() })).status, path).toBe(401);
  for (const method of METHODS.filter(m => m !== 'GET' && m !== 'POST')) expect((await ask('/api/health', { jwt: await ci(), method })).status, method).toBe(401);
  for (const path of PATHS.filter(p => p !== '/api/health')) expect((await ask(path, { jwt: await ci(), method: 'POST' })).status, path).toBe(401);
});
test('with POST the health token says that the look was made, and nobody else can: not the Owner, by either application, and no other token', async () => {
  const kept = async (): Promise<unknown> => (await bindings.DB.prepare("SELECT name, state, about FROM signals WHERE name = 'live_look'").all()).results;
  await bindings.DB.prepare('DELETE FROM signals').run();
  const post = async (jwt: string | null): Promise<number> => (await ask('/api/health', { method: 'POST', jwt, body: '{"state":"bad","about":"x"}' })).status;
  expect([await post(await token()), await post(await token({ aud: HEALTH })), await post(await ci({ claims: { type: 'app', common_name: 'other.access' } })), await post(null)]).toEqual([403, 401, 401, 401]);
  expect(await kept()).toEqual([]);
  // It touches that one row and no other table.
  const { results: tables } = await bindings.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite%' AND name <> 'signals'").all<{ name: string }>();
  const count = (): Promise<unknown[]> => Promise.all(tables.map(async t => [t.name, await bindings.DB.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).first('n')]));
  const before = await count();
  expect([await post(await ci()), await post(await ci())]).toEqual([204, 204]);
  expect(await count()).toEqual(before);
  expect(await kept()).toEqual([{ name: 'live_look', state: 'ok', about: null }]); // nothing the request held
});
test('another service token does not open the health check', async () => {
  expect((await ask('/api/health', { jwt: await ci({ claims: { type: 'app', common_name: 'other.access' } }) })).status).toBe(401);
  expect((await ask('/api/health', { jwt: await ci({ claims: { type: 'app' } }), env: { ...makeEnv(), ACCESS_HEALTH_CLIENT_ID: undefined } as unknown as Env })).status).toBe(401);
});
test('the Owner can open the health check through either application', async () => {
  expect((await ask('/api/health')).status).toBe(200);
  expect((await ask('/api/health', { jwt: await token({ aud: HEALTH }) })).status).toBe(200);
  expect((await ask('/api/health', { jwt: await token({ aud: HEALTH, claims: { type: 'app', email: 'other@example.invalid' } }) })).status).toBe(401);
});
