// Pentad's Worker: the sign-in check, the API and the app's files (docs/20-architecture.md, docs/47-api.md).
import { Hono } from 'hono';
import { callerOf } from './access.ts';
import { configProblems, type App, type Env } from './env.ts';
import { idempotent, stopsTrading } from './idempotency.ts';
import { EVERY_FIVE, EVERY_MINUTE, everyMinute } from './broker/cron.ts';
import { watchTheWatchdog, watchdog } from './ops/watchdog.ts';
import { together } from './together.ts';
import { deskFor } from './broker/desk.ts';
import { logError, nameOf } from './log.ts';
import { fail } from './respond.ts';
import { agents } from './routes/agents.ts';
import { audit } from './routes/audit.ts';
import { aiUsage } from './routes/ai-usage.ts';
import { demoChanges } from './routes/demo-changes.ts';
import { differences } from './routes/differences.ts';
import { health, looked } from './routes/health.ts';
import { asset, bars } from './routes/assets.ts';
import { limits } from './routes/limits.ts';
import { lines } from './routes/lines.ts';
import { live } from './live/route.ts';
import { discover, movers } from './routes/markets.ts';
import { article } from './routes/articles.ts';
import { saveWatchlist, setStar, watchlist } from './routes/watchlist.ts';
import { intelligence } from './routes/intelligence.ts';
import { allocation, performance, portfolioHistory, profitLoss } from './routes/money.ts';
import { savedLists } from './routes/lists.ts';
import { menu } from './routes/menu.ts';
import { names } from './routes/names.ts';
import { settings } from './routes/notice-settings.ts';
import { orderChanges } from './routes/order-changes.ts';
import { exportOrders, order, orders } from './routes/orders.ts';
import { passkeys } from './routes/passkeys.ts';
import { paperBalance } from './routes/paper-balance.ts';
import { portfolio } from './routes/portfolio.ts';
import { position } from './routes/position.ts';
import { ownOrders, ticket } from './routes/own-order.ts';
import { proposalChanges } from './routes/proposal-changes.ts';
import { proposal, proposals } from './routes/proposals.ts';
import { activity } from './routes/activity.ts';
import { now } from './routes/now.ts';
import { notices } from './routes/notices.ts';
import { agentReport, decisions, researchCentre } from './routes/research.ts';
import { brokerPage } from './routes/broker.ts';
import { cash } from './routes/cash.ts';
import { incident } from './routes/incident.ts';
import { protection } from './routes/protection.ts';
import { reconciliation } from './routes/reconciliation.ts';
import { risk } from './routes/risk.ts';
import { run } from './routes/run.ts';
import { push } from './routes/push.ts';
import { safety } from './routes/safety.ts';
import { schedule } from './routes/schedule.ts';
import { scorecard } from './routes/scorecard.ts';
import { search } from './routes/search.ts';
import { security } from './routes/security.ts';
import { closedPositions } from './routes/closed-positions.ts';
import { exportTrades, trades } from './routes/trade-ledger.ts';
import { system } from './routes/system.ts';
import { today } from './routes/today.ts';
import { universe } from './routes/universe.ts';
import { EVERY_QUARTER, startIntel } from './intel/workflow.ts';
import { onSchedule } from './run/workflow.ts';
import { noticesRound } from './run/notices.ts';
import { seen } from './storage/push.ts';
import { clearScreenFiles } from './storage/screen-files.ts';

/** SEC-007: this site only. No inline script or style, nothing from anywhere else, and nobody may frame it. */
const HEADERS = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'x-robots-tag': 'noindex',
  // Says the Worker answered, so the access gate can tell its refusals from Cloudflare Access's own.
  'pentad-worker': '1',
};

export const app = new Hono<App>();

app.use('*', async (c, next) => {
  // Before anything else, for every method and path: no verified sign-in, no answer.
  const caller = await callerOf(c.req.raw, c.env);
  if (caller) {
    if (caller.kind === 'owner') c.set('tokenIssuedAt', caller.tokenIssuedAt);
    await next();
  } else c.res = fail(c, 401, 'signed_out', 'Sign in to use Pentad.');
  if (c.res.status === 101) return; // an open connection has no page to put a header on, and a copy of the answer would lose it
  const res = new Response(c.res.body, c.res);
  for (const [name, value] of Object.entries(HEADERS)) res.headers.set(name, value);
  // A news picture alone may stay on the phone for a day: it says nothing of the Owner.
  const picture = res.ok && c.req.path.startsWith('/api/pictures/');
  if (!res.headers.has('cache-control') || (c.req.path.startsWith('/api/') && !picture)) res.headers.set('cache-control', 'no-store');
  // Cloudflare can write into a page on its way, a script of its own for one, and leaves one alone that says this. Pages only: it
  // would also stop the app's files from being compressed.
  if (res.headers.get('content-type')?.startsWith('text/html')) res.headers.set('cache-control', 'no-store, no-transform');
  c.res = undefined; // or Hono writes the old headers over the new ones
  c.res = res;
});

app.get('/api/health', health);
app.post('/api/health', looked); // before the rules for the app's own changes: it comes from no page, and twice is as good as once
// The app's own files are not stopped by this: the page has to open to say which setting is wrong and to offer the switch.
app.use('/api/*', async (c, next) => {
  const problems = await configProblems(c.env);
  if (problems.length && !stopsTrading(`${c.req.method} ${c.req.path}`, await c.req.raw.clone().text())) return fail(c, 503, 'not_configured', `Pentad is not set up correctly: ${problems.join('; ')}.`);
  await next();
});
app.use('/api/*', idempotent);
// The Owner looks at the app, so a safety notice need not be repeated (ALR-009). A page in the background says that it is not seen. It never holds up or spoils the answer.
app.use('/api/*', async (c, next) => {
  await next();
  // What an open page asks by itself is no visit, whatever it says of itself (APP-019).
  if (c.req.method === 'GET' && c.req.path !== '/api/now' && c.req.header('pentad-visible') === '1' && 'tokenIssuedAt' in c.var && c.env.DATA_SOURCE !== 'demo') c.executionCtx.waitUntil(seen(c.env.DB, new Date().toISOString()).catch(() => undefined));
});
app.route('/api', notices); // screens 07, 08, 11 and 12
app.route('/api', push);
app.route('/api', settings);
app.get('/api/now', now);
app.get('/api/activity', activity);
app.get('/api/today', today);
app.get('/api/paper-balance', paperBalance());
app.route('/api/proposals', proposalChanges(deskFor));
app.route('/api/orders', orderChanges(deskFor));
app.route('/api', safety(deskFor));
app.route('/api/differences', differences);
app.route('/api/lists', savedLists);
app.route('/api/limits', limits); // screen 65
app.get('/api/menu', menu);
app.get('/api/search', search);
app.get('/api/security', security);
app.get('/api/names', names);
app.get('/api/lines', lines);
app.get('/api/live', live());
app.get('/api/portfolio', portfolio(deskFor));
app.get('/api/allocation', allocation(deskFor)); // screens 25 and 26
app.get('/api/profit-loss', profitLoss);
app.get('/api/portfolio-history', portfolioHistory); // screens 27 and 43
app.get('/api/performance', performance);
app.get('/api/positions/:symbol', position(deskFor));
app.get('/api/agents', agents);
app.route('/api/universe', universe);
app.route('/api/passkeys', passkeys);
app.get('/api/proposals', proposals(deskFor));
app.get('/api/proposals/:id', proposal(deskFor));
app.get('/api/orders', orders);
app.get('/api/orders/export.csv', exportOrders);
app.get('/api/orders/:id', order(deskFor));
app.get('/api/discover', discover);
app.get('/api/movers', movers);
app.get('/api/watchlist', watchlist);
app.put('/api/watchlist', saveWatchlist);
app.put('/api/watchlist/:symbol', setStar);
app.delete('/api/watchlist/:symbol', setStar);
app.get('/api/assets/:symbol', asset(deskFor));
app.get('/api/assets/:symbol/bars', bars);
app.get('/api/assets/:symbol/ticket', ticket(deskFor));
app.route('/api/assets', ownOrders(deskFor));
app.get('/api/runs/:id', run);
app.get('/api/schedule', schedule);
app.get('/api/research', researchCentre);
app.get('/api/research/:symbol', agentReport);
app.get('/api/decisions', decisions);
app.get('/api/ai-usage', aiUsage);
app.get('/api/system', system);
app.get('/api/audit', audit);
app.get('/api/broker', brokerPage(deskFor));
app.get('/api/cash', cash(deskFor));
app.get('/api/risk', risk(deskFor));
app.get('/api/incidents/:id', incident);
app.get('/api/protection', protection(deskFor));
app.get('/api/reconciliation', reconciliation(deskFor));
app.get('/api/closed-positions', closedPositions);
app.get('/api/trades', trades);
app.get('/api/trades/export.csv', exportTrades);
app.get('/api/scorecard', scorecard);
app.route('/api/intelligence', intelligence); // screens 68 to 75
app.get('/api/articles/:id', article);
app.route('/api', demoChanges);
app.all('/api/*', c => fail(c, 404, 'not_found', 'There is nothing here.'));

app.get('*', async c => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  // Built files carry a hash of their content in their name, so a phone may keep them for good.
  if (res.ok && c.req.path.startsWith('/assets/') && !res.headers.get('content-type')?.startsWith('text/html')) {
    const kept = new Response(res.body, res);
    kept.headers.set('cache-control', 'private, max-age=31536000, immutable');
    return kept;
  }
  return res;
});
app.all('*', c => fail(c, 404, 'not_found', 'There is nothing here.'));

app.onError((error, c) => {
  logError('request', error, { path: c.req.path });
  return fail(c, 500, 'failed', c.req.method === 'GET' ? 'Something went wrong. Try again.' : 'Something went wrong. Check what happened before trying again.');
});

export { Replay } from './intel/workflow.ts';
export { BuildUniverse, DailyRun, ExportDatabase } from './run/workflow.ts';

export default {
  fetch: app.fetch,
  async scheduled(event, env) {
    try {
      const now = new Date(event.scheduledTime).toISOString();
      // Side by side, so that a round that fails or hangs never keeps the other look, or a word to the phone, from being made.
      if (event.cron === EVERY_MINUTE) await together(everyMinute(env, deskFor(env)), watchTheWatchdog(env.DB, now), noticesRound(env, event.scheduledTime));
      else if (event.cron === EVERY_FIVE) await watchdog(env, now);
      else if (event.cron === EVERY_QUARTER) await together(startIntel(env, event.scheduledTime), clearScreenFiles(env.RAW, event.scheduledTime));
      else await onSchedule(event.cron, event.scheduledTime, env);
    } catch (error) {
      logError('cron', error, { cron: event.cron });
      // It has to be thrown, or the cron counts as done. Cloudflare writes down what is thrown, so it says no more than the line above.
      // eslint-disable-next-line preserve-caught-error -- as its cause, the first error would be written down with its message
      throw new Error(`the cron ${event.cron} failed: ${nameOf(error)}`);
    }
  },
} satisfies ExportedHandler<Env>;
