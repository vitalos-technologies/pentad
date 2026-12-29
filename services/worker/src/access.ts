// Who is asking (API-001, SEC-001, ADR-014). Cloudflare Access stands in front of the Worker; this checks its signed
// token again, on every request, static files included. Anything missing, unset or unverifiable means no.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { Env } from './env.ts';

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

export async function isAllowed(request: Request, env: Env): Promise<boolean> {
  const url = new URL(request.url);
  if (isLocal(url, env)) return true;

  const { ACCESS_TEAM_DOMAIN: team, ACCESS_AUD: aud, ACCESS_HEALTH_AUD: healthAud, ACCESS_HEALTH_CLIENT_ID: healthClient, OWNER_EMAIL: owner } = env;
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!team || !TEAM.test(team) || !aud || !owner || !token) return false;

  const verified = async (audience: string): Promise<Record<string, unknown> | null> => {
    try {
      const { payload } = await jwtVerify(token, keysFor(team), { issuer: `https://${team}`, audience, algorithms: ['RS256'], requiredClaims: ['exp', 'iat'] });
      return payload.type === 'app' ? payload : null;
    } catch {
      return null;
    }
  };

  const main = await verified(aud);
  if (main) return same(main.email, owner);
  if (request.method !== 'GET' || url.pathname !== '/api/health' || !healthAud) return false;
  const health = await verified(healthAud);
  if (!health) return false;
  return same(health.email, owner) || (health.email === undefined && Boolean(healthClient) && health.common_name === healthClient);
}
