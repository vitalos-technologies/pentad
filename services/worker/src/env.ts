// Every value the Worker is given, in one place (ARC-007). Checked on every request, after the sign-in check.

export interface Env {
  APP_ENV: 'local' | 'preview' | 'production';
  DATA_SOURCE: 'demo' | 'recorded' | 'live';
  BROKER: 'fake' | 'alpaca';
  TRADING_MODE: 'paper' | 'live';
  /** The models that write: a small one for each name's research, a larger one for the manager (docs/31-agents.md). */
  AI_MODEL_RESEARCH: string;
  AI_MODEL_MANAGER: string;
  /** The commit this was built from. */
  BUILD: string;
  LIVE_UNLOCK?: string;
  /** `off` stops every open page from asking by itself (APP-018). Anything else lets it. */
  SCREEN_REFRESH?: string;

  DB: D1Database;
  RAW: R2Bucket;
  ASSETS: Fetcher;
  /** The evening run. Not there on a deploy without the Workflow. */
  DAILY_RUN?: Workflow<{ londonDate: string; settings?: string }>;
  BUILD_UNIVERSE?: Workflow<{ londonDate: string }>;
  /** The practice runs, started by hand only, and the Intelligence Engine's turns (intel/workflow.ts). */
  REPLAY?: Workflow;
  EXPORT_DATABASE?: Workflow<{ londonDate: string }>;

  OWNER_EMAIL?: string;
  SEC_CONTACT_EMAIL?: string;
  ACCESS_TEAM_DOMAIN?: string;
  /** The audience of the Access application that covers everything. */
  ACCESS_AUD?: string;
  /** The audience of the Access application that covers /api/health alone, and the one service token it lets in (ADR-014). */
  ACCESS_HEALTH_AUD?: string;
  ACCESS_HEALTH_CLIENT_ID?: string;
  ANTHROPIC_API_KEY?: string;
  ALPACA_KEY_ID?: string;
  ALPACA_SECRET_KEY?: string;
  FINNHUB_API_KEY?: string;
  FRED_API_KEY?: string;
  COINGECKO_API_KEY?: string;
  /** Not among SECRET_NAMES, because health turns red for one of them that is missing: without this key the BLS is asked all the same (docs/36-intelligence.md section 2). */
  BLS_API_KEY?: string;
  /** The pair that signs notifications, made by the provision script, and the app's own address (ALR-002). */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  VAPID_SUBJECT?: string;
}

/** What a route's context holds. `tokenIssuedAt` is unset only for CI's health check. It is NOT proof of a recent sign-in (access.ts). */
export interface App { Bindings: Env; Variables: { tokenIssuedAt: Date } }

export const SECRET_NAMES = [
  'OWNER_EMAIL', 'SEC_CONTACT_EMAIL', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD', 'ACCESS_HEALTH_AUD', 'ACCESS_HEALTH_CLIENT_ID',
  'ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY', 'FINNHUB_API_KEY', 'FRED_API_KEY', 'COINGECKO_API_KEY',
  'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT',
] as const satisfies readonly (keyof Env)[];

/** Keys that can place an order or spend money. Production alone has them; preview runs on the fake broker (ADR-013). */
const PRODUCTION_ONLY: readonly string[] = ['ANTHROPIC_API_KEY', 'ALPACA_KEY_ID', 'ALPACA_SECRET_KEY'];
export const secretNamesFor = (env: Pick<Env, 'APP_ENV'>): readonly (typeof SECRET_NAMES)[number][] => (env.APP_ENV === 'preview' ? SECRET_NAMES.filter(n => !PRODUCTION_ONLY.includes(n)) : SECRET_NAMES);

/** The SHA-256 of the Owner's unlock value, committed in Phase 10 (ADR-006). While it is null, live is always refused. */
const LIVE_UNLOCK_SHA256: string | null = null;

const ALLOWED = {
  APP_ENV: ['local', 'preview', 'production'],
  DATA_SOURCE: ['demo', 'recorded', 'live'],
  BROKER: ['fake', 'alpaca'],
  TRADING_MODE: ['paper', 'live'],
} as const;

const sha256 = async (text: string): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), b => b.toString(16).padStart(2, '0')).join('');

/** What makes these settings unusable, by name and never by value. Anything here stops every API route but the health check and turning the kill switch on. */
export async function configProblems(env: Env, unlock: string | null = LIVE_UNLOCK_SHA256): Promise<string[]> {
  const problems: string[] = [];
  for (const [name, values] of Object.entries(ALLOWED)) {
    if (!(values as readonly string[]).includes(env[name as keyof typeof ALLOWED])) problems.push(`${name} is not one of ${values.join(', ')}`);
  }
  if (env.TRADING_MODE === 'live' && (unlock === null || !env.LIVE_UNLOCK || (await sha256(env.LIVE_UNLOCK)) !== unlock)) problems.push('TRADING_MODE is live without the unlock');
  for (const name of ['AI_MODEL_RESEARCH', 'AI_MODEL_MANAGER'] as const) if (!env[name]) problems.push(`${name} is not set`);
  if (env.BROKER === 'alpaca' && env.DATA_SOURCE !== 'live') problems.push('BROKER is alpaca without live data');
  if (env.APP_ENV === 'preview' && env.BROKER !== 'fake') problems.push('BROKER must be fake in preview');
  if (env.APP_ENV === 'preview') for (const n of PRODUCTION_ONLY) if (env[n as keyof Env]) problems.push(`${n} does not belong in preview`);
  return problems;
}

/**
 * Why no buy may be proposed or placed with these settings, or null. A scheduled job makes no request, so it asks here
 * before anything that can lead to a buy, and records the answer in `job_runs`. Protective stops do not ask.
 */
export async function whyNoBuys(env: Env): Promise<string | null> {
  const problems = await configProblems(env);
  return problems.length ? `Settings: ${problems.join('; ')}` : null;
}
