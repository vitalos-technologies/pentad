// Every change carries an Idempotency-Key, and repeating a key returns the first answer (API-002). The key is claimed
// before the work starts, so of two taps at once only one does the work. At most ten new changes a minute (API-005).
import type { MiddlewareHandler } from 'hono';
import type { App } from './env.ts';
import { fail } from './respond.ts';

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const PER_MINUTE = 10;

/**
 * Turning the kill switch on: POST /api/switch with { "state": "on" }. It is never refused for being one change too many,
 * nor because a setting is wrong (index.ts): it needs only the sign-in and the database.
 */
export const stopsTrading = (route: string, body: string): boolean => {
  if (route !== 'POST /api/switch') return false;
  try { return (JSON.parse(body) as { state?: unknown } | null)?.state === 'on'; } catch { return false; }
};

type Stored = { route: string; body_hash: string; status: number | null; response: string | null };

export const idempotent: MiddlewareHandler<App> = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
  // Sent by our own page and no other: a browser always names the page's address on a change, and a page cannot fake it.
  if (c.req.header('origin') !== new URL(c.req.url).origin) return fail(c, 403, 'wrong_origin', 'This change did not come from Pentad. Nothing was changed.');
  const key = c.req.header('idempotency-key');
  if (!key || !KEY.test(key)) return fail(c, 400, 'no_idempotency_key', 'This change was sent without its key. Nothing was changed.');

  const route = `${c.req.method} ${c.req.path}`;
  const body = await c.req.raw.clone().text();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const now = Date.now();
  // Counted and claimed in one statement, so taps at the same moment cannot slip past the limit together.
  const claim = await c.env.DB.prepare('INSERT INTO idempotency_keys (key, route, body_hash, created_at) SELECT ?1, ?2, ?3, ?4 WHERE ?5 OR (SELECT COUNT(*) FROM idempotency_keys WHERE created_at > ?6) < ?7 ON CONFLICT (key) DO NOTHING')
    .bind(key, route, hash, new Date(now).toISOString(), stopsTrading(route, body) ? 1 : 0, new Date(now - 60_000).toISOString(), PER_MINUTE).run();

  if (claim.meta.changes === 0) {
    const first = await c.env.DB.prepare('SELECT route, body_hash, status, response FROM idempotency_keys WHERE key = ?').bind(key).first<Stored>();
    if (!first) return fail(c, 429, 'too_many_changes', 'Too many changes in a minute. Nothing was changed. Try again shortly.');
    if (first.route !== route || first.body_hash !== hash) return fail(c, 422, 'key_reused', 'This key belongs to a different change. Nothing was changed.');
    if (first.status === null || first.response === null) return fail(c, 409, 'in_progress', 'This change was already sent. Check its result before sending it again.');
    return c.body(first.response, first.status as 200, { 'content-type': 'application/json' });
  }

  await next();
  // The change is made by now. If its answer cannot be kept, still give it: a repeat is refused, never run again.
  try {
    await c.env.DB.prepare('UPDATE idempotency_keys SET status = ?, response = ? WHERE key = ?').bind(c.res.status, await c.res.clone().text(), key).run();
  } catch (error) {
    console.error(JSON.stringify({ at: 'idempotency', error: error instanceof Error ? error.name : 'unknown' }));
  }
};
