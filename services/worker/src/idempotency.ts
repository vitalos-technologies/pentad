// Every change carries an Idempotency-Key, and repeating a key returns the first answer (API-002). The key is claimed
// before the work starts, so of two taps at once only one does the work.
import type { MiddlewareHandler } from 'hono';
import type { Env } from './env.ts';
import { fail } from './respond.ts';

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
type Stored = { route: string; body_hash: string; status: number | null; response: string | null };

export const idempotent: MiddlewareHandler<{ Bindings: Env }> = async (c, next) => {
  if (c.req.method === 'GET' || c.req.method === 'HEAD') return next();
  const key = c.req.header('idempotency-key');
  if (!key || !KEY.test(key)) return fail(c, 400, 'no_idempotency_key', 'This change was sent without its key. Nothing was changed.');

  const route = `${c.req.method} ${c.req.path}`;
  const digest = await crypto.subtle.digest('SHA-256', await c.req.raw.clone().arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const claim = await c.env.DB.prepare('INSERT INTO idempotency_keys (key, route, body_hash, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO NOTHING')
    .bind(key, route, hash, new Date().toISOString()).run();

  if (claim.meta.changes === 0) {
    const first = await c.env.DB.prepare('SELECT route, body_hash, status, response FROM idempotency_keys WHERE key = ?').bind(key).first<Stored>();
    if (first?.route !== route || first.body_hash !== hash) return fail(c, 422, 'key_reused', 'This key belongs to a different change. Nothing was changed.');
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
