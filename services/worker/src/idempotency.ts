// Every change carries an Idempotency-Key, and repeating a key returns the first answer (API-002). The key is claimed
// before the work starts, so of two taps at once only one does the work. The routes in `alwaysRuns` are the exception.
// At most ten changes a minute; the star of a name has limits of its own (API-005).
import type { MiddlewareHandler } from 'hono';
import type { App } from './env.ts';
import { fail } from './respond.ts';
import { logError } from './log.ts';

const KEY = /^[A-Za-z0-9_-]{16,128}$/;
/**
 * Each change is one of three kinds, and a kind uses up nothing of another. The star of one name is set quickly for many, so it never holds back an
 * approval; it has a limit for the day as well, because each one leaves a row in the journal. A question for the passkey changes nothing yet.
 */
const KIND = (of: string): string => `CASE WHEN ${of} GLOB 'POST */challenge' THEN 'question' WHEN (${of} GLOB 'PUT /api/watchlist/?*' OR ${of} GLOB 'DELETE /api/watchlist/?*') AND ${of} NOT GLOB '* /api/watchlist/*/*' THEN 'star' ELSE 'change' END`;
const PER_MINUTE = 10, STARS_PER_MINUTE = 60, STARS_PER_DAY = 500;
const LATELY = (since: string): string => `(SELECT COUNT(*) FROM idempotency_keys WHERE created_at > ${since} AND ${KIND('route')} = ${KIND('?2')})`;
const ROOM = `${LATELY('?6')} < IIF(${KIND('?2')} = 'star', ${STARS_PER_MINUTE}, ${PER_MINUTE}) AND (${KIND('?2')} <> 'star' OR ${LATELY('?7')} < ${STARS_PER_DAY})`;

/**
 * Turning the kill switch on: POST /api/switch with { "state": "on" }. It is never refused for being one change too many,
 * nor because a setting is wrong (index.ts): it needs only the sign-in and the database.
 */
export const stopsTrading = (route: string, body: string): boolean => {
  if (route !== 'POST /api/switch') return false;
  try { return (JSON.parse(body) as { state?: unknown } | null)?.state === 'on'; } catch { return false; }
};

/**
 * Changes that run every time they are sent, a key seen before included, and are never answered from a stored answer.
 * Their own code is safe to run twice: the database allows one order and one end for a proposal, and stopping twice does
 * no harm. A stored answer is not safe: "nothing was sent" or "stopped" can be out of date by the time it is repeated,
 * and a Worker that died half way would answer "in progress" for that key for ever.
 * Turning the switch off is not one of them: a late repeat could undo a newer "on".
 */
const alwaysRuns = (route: string, body: string): boolean => /^POST \/api\/proposals\/[^/]+\/(?:approve|confirm|skip)$/.test(route) || stopsTrading(route, body);

/** Their answer holds a recovery code, which nothing may keep (ADR-018, section 2). A repeat is told that the change was made. */
const givesCode = (route: string): boolean => route === 'POST /api/passkeys' || route === 'POST /api/passkeys/code';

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
  const always = alwaysRuns(route, body), stops = stopsTrading(route, body);
  // Counted under a name of its own each time, which no key can have, so that a repeat is a new change to the limit too.
  const claimed = always ? `${key}:${crypto.randomUUID()}` : key;
  // Counted and claimed in one statement, so taps at the same moment cannot slip past the limit together.
  const ago = (ms: number): string => new Date(now - ms).toISOString(), minute = ago(60_000);
  const claim = await c.env.DB.prepare(`INSERT INTO idempotency_keys (key, route, body_hash, created_at) SELECT ?1, ?2, ?3, ?4 WHERE ?5 OR (${ROOM}) ON CONFLICT (key) DO NOTHING`)
    .bind(claimed, route, hash, new Date(now).toISOString(), stops ? 1 : 0, minute, ago(86_400_000)).run();

  if (claim.meta.changes === 0) {
    const first = await c.env.DB.prepare('SELECT route, body_hash, status, response FROM idempotency_keys WHERE key = ?').bind(key).first<Stored>();
    if (!first) {
      const day = await c.env.DB.prepare(`SELECT ${KIND('?2')} = 'star' AND ${LATELY('?1')} < ${STARS_PER_MINUTE} AS full`).bind(minute, route).first<number>('full');
      return day === 1 ? fail(c, 429, 'too_many_today', `Your watchlist was changed ${STARS_PER_DAY} times in a day. Nothing was changed now. Try again tomorrow.`)
        : fail(c, 429, 'too_many_changes', 'Too many changes in a minute. Nothing was changed. Try again shortly.');
    }
    if (first.route !== route || first.body_hash !== hash) return fail(c, 422, 'key_reused', 'This key belongs to a different change. Nothing was changed.');
    if (first.status === null || first.response === null) return fail(c, 409, 'in_progress', 'This change was already sent. Check its result before sending it again.');
    return c.body(first.response, first.status as 200, { 'content-type': 'application/json' });
  }

  await next();
  // No answer is kept for these, nor for the switch: a repeated "off" is refused above, and never told it worked.
  if (always || route === 'POST /api/switch' || (givesCode(route) && c.res.ok)) return;
  // The change is made by now. If its answer cannot be kept, still give it: a repeat is refused, never run again.
  try {
    await c.env.DB.prepare('UPDATE idempotency_keys SET status = ?, response = ? WHERE key = ?').bind(c.res.status, await c.res.clone().text(), key).run();
  } catch (error) {
    logError('idempotency', error);
  }
};
