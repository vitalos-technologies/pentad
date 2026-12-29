// Pentad Worker: placeholder entry point. Phase 0 replaces this with the Hono app, the scheduled handler and the
// DailyRun Workflow class (docs/20-architecture.md). It exists so the layout, the bindings and the health shape are
// fixed before any code is written.

export interface Env {
  APP_ENV: 'local' | 'preview' | 'production';
  DATA_SOURCE: 'demo' | 'recorded' | 'live';
  BROKER: 'fake' | 'alpaca';
  TRADING_MODE: 'paper' | 'live';
  LIVE_UNLOCK?: string;
  // Bindings (types come from @cloudflare/workers-types in Phase 0): DB (D1), RAW (R2), DAILY_RUN (Workflow), ASSETS.
  // Secrets, present by name only in any output: ALPACA_KEY_ID, ALPACA_SECRET_KEY, ANTHROPIC_API_KEY, FINNHUB_API_KEY,
  // FRED_API_KEY, COINGECKO_API_KEY, VAPID_PRIVATE_KEY, ACCESS_AUD, ACCESS_TEAM_DOMAIN, OWNER_EMAIL, SEC_CONTACT_EMAIL.
  [key: string]: unknown;
}

const SECRET_NAMES = ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'ANTHROPIC_API_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY', 'ACCESS_AUD', 'ACCESS_TEAM_DOMAIN', 'OWNER_EMAIL', 'SEC_CONTACT_EMAIL'];

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/health') {
      // FND-005: presence by name, never a value.
      const secrets = Object.fromEntries(SECRET_NAMES.map(n => [n, typeof env[n] === 'string' && (env[n] as string).length > 0]));
      const live = env.TRADING_MODE === 'live';
      return Response.json({
        ok: !live || Boolean(env.LIVE_UNLOCK), // ARC-009: live is refused without the Owner's unlock
        app_env: env.APP_ENV, data_source: env.DATA_SOURCE, broker: env.BROKER, mode: env.TRADING_MODE,
        secrets, note: 'placeholder Worker: Phase 0 replaces this',
      });
    }
    return new Response('Not found', { status: 404 });
  },
};
