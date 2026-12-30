// Who is asking (API-001, SEC-001, ADR-014). Cloudflare Access stands in front of the Worker; this checks its signed
// token again, on every request, static files included. Anything missing, unset or unverifiable means no.
import { createRemoteJWKSet, errors, jwtVerify, type JWTPayload } from 'jose';
import type { Env } from './env.ts';
import { logError } from './log.ts';

const TEAM = /^[a-z0-9-]+\.cloudflareaccess\.com$/;
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();
const keysFor = (team: string): ReturnType<typeof createRemoteJWKSet> => {
  let keys = keySets.get(team);
  if (!keys) keySets.set(team, (keys = createRemoteJWKSet(new URL(`https://${team}/cdn-cgi/access/certs`))));
  return keys;
};

const same = (a: unknown, b: string): boolean => typeof a === 'string' && a.trim().toLowerCase() === b.trim().toLowerCase();

/** `wrangler dev` on this machine has no Access in front of it. A deployed Worker is never asked for by these names. */
const isLocal = (url: URL, env: Env): boolean => env.APP_ENV === 'local' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

/**
 * Who asked. `tokenIssuedAt` is when Access signed this token. It is NOT proof of a recent sign-in, and no route may use
 * it as one: while the Owner's Cloudflare session lasts, Access signs a new token without asking him for a code.
 */
export type Caller = { kind: 'owner'; tokenIssuedAt: Date } | { kind: 'health' };

export async function callerOf(request: Request, env: Env): Promise<Caller | null> {
  const url = new URL(request.url);
  if (isLocal(url, env)) return { kind: 'owner', tokenIssuedAt: new Date() };
  // Cloudflare sends http on to https before this, if it is set so. Here it does not depend on that.
  if (url.protocol !== 'https:') return null;

  const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud, ACCESS_HEALTH_AUD: healthAud, ACCESS_HEALTH_CLIENT_ID: healthClient, OWNER_EMAIL: owner } = env;
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!team || !TEAM.test(team) || !aud || !owner || !token) return null;

  const verified = async (audience: string): Promise<JWTPayload | null> => {
    try {
      const { payload } = await jwtVerify(token, keysFor(team), { issuer: `https://${team}`, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat'] });
      return payload.type === 'app' ? payload : null;
    } catch (error) {
      // A token that is not good is an everyday thing. Keys that could not be read lock the Owner out, and somebody has to hear of it.
      if (!(error instanceof errors.JOSEError) || error instanceof errors.JWKSTimeout || error.code === 'ERR_JOSE_GENERIC') logError('access', error);
      return null;
    }
  };

  // `iat` is there: the check above requires it.
  const asOwner = (p: JWTPayload): Caller | null => (same(p.email, owner) ? { kind: 'owner', tokenIssuedAt: new Date(p.iat! * 1000) } : null);

  const main = await verified(aud);
  if (main) return asOwner(main);
  if (!['GET', 'POST'].includes(request.method) || url.pathname !== '/api/health' || !healthAud) return null;
  const health = await verified(healthAud);
  if (!health) return null;
  if (health.email !== undefined) return request.method === 'GET' ? asOwner(health) : null;
  return healthClient && health.common_name === healthClient ? { kind: 'health' } : null;
}
