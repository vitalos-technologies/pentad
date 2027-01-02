// `GET /api/now` (APP-018): whether anything has changed, for a page that stays open. It is asked up to 5,760 times a day, so it reads
// few rows, however full the database is, and asks no provider anything.
import type { Context } from 'hono';
import { demoNow } from '@pentad/shared/demo';
import type { Now } from '@pentad/shared/schemas';
import { bareNow, readBare, readLastBuy } from '../broker/bare.ts';
import { ENDED, WAITING } from '../broker/ledger.ts';
import { readBuysStopped } from '../broker/state.ts';
import type { SwitchCause } from '../broker/switch.ts';
import type { Env } from '../env.ts';
import { notNormal, readSignals } from '../ops/watchdog.ts';
import { ulid } from '../storage/ids.ts';
import { countOf } from '../storage/members.ts';
import { LATE_MS } from './agents.ts';
import { DONE, WAITS, accountOf, statusNow, stillOpen, type RunStatus } from './rows.ts';

/** Any new row in one of these can change a screen. What the Owner changes writes its row of `owner_actions` in the same batch. */
export const MARKED = [
  'accounts', 'universe_members', 'bars_daily', 'news_items', 'news_symbols', 'sec_filings', 'company_facts', 'earnings_events', 'analyst_recs', 'economic_events', 'coin_stats', 'listed_splits', 'listed_events',
  'runs', 'run_events', 'job_runs', 'verdicts', 'candidates', 'calls', 'proposals', 'proposal_events', 'risk_reviews', 'publications', 'grades', 'trial_segments',
  'owner_actions', 'orders', 'order_events', 'fills', 'external_events', 'equity_snapshots', 'value_lines', 'value_corrections', 'loss_days', 'switch_events', 'incidents', 'incident_ends', 'notifications', 'price_alerts', 'move_watches',
  'passkeys', 'passkey_removals', 'passkey_uses', 'passkey_codes', 'passkey_codes_typed', 'passkey_resets', 'passkey_reset_cancels',
  'intel_readings', 'intel_reports', 'intel_shadow_days', 'intel_news_decisions', 'intel_news_notes',
] as const;
/** Written over in place, and by Pentad itself: how each watched thing stands, and who gets notifications. A handful of rows each. */
export const WRITTEN_OVER = {
  signals: "SELECT group_concat(name || ' ' || state || ' ' || since) FROM signals",
  push_subscriptions: "SELECT group_concat(id || ' ' || proposal_alerts || ' ' || COALESCE(last_ok_at, '')) FROM push_subscriptions",
} as const;
/** Everything else, and why no screen misses it. A test holds that each table is in one of the three. */
export const NOT_MARKED: Record<string, string> = {
  watchlist_items: 'changed by the Owner alone', followed_names: 'changed by the Owner alone', saved_lists: 'changed by the Owner alone', limit_changes: 'changed by the Owner alone', saved_news: 'changed by the Owner alone', notification_settings: 'changed by the Owner alone', reminders: 'changed by the Owner, or told by a notification',
  raw_fetches: 'no screen shows it', ai_spend: 'written before its verdicts', journal_manifests: 'no screen shows it', push_deliveries: 'no screen shows it', rejected_actions: 'written with its calls',
  list_reads: 'no screen shows it', fact_sheets: 'written before its verdicts', agent_calls: 'written before its verdicts', idempotency_keys: 'no screen shows it', passkey_challenges: 'no screen shows it', passkey_questions: 'no screen shows it',
  // Of the Intelligence Engine: what it collects is shown from the next hour's readings on, and those are in the mark.
  intel_fetches: 'told by the next readings', intel_articles: 'told by the next readings', intel_mentions: 'told by the next readings', intel_counts: 'told by the next readings', intel_insiders: 'told by the next readings',
  intel_notices: 'shown when Market news is opened', intel_events: 'told by the next readings', intel_macro: 'told by the next readings', intel_moods: 'told by the next readings', intel_stories: 'told by the next readings', intel_findings: 'opened and closed with the readings',
  intel_shadow_trades: 'written with its day', intel_alert_prefs: 'changed by the Owner alone', intel_quiet_hours: 'changed by the Owner alone',
  intel_news_sheets: 'no screen shows it', intel_news_articles: 'shown once decided', intel_news_drops: 'its reasons are shown when Market news is opened',
  broker_rounds: 'written every minute; whether the last good one is too old is in the mark',
};
const MARK = `SELECT ${[...MARKED.map(t => `(SELECT MAX(rowid) FROM ${t})`), ...Object.values(WRITTEN_OVER).map(q => `(${q})`)].map((q, i) => `${q} AS m${i}`).join(', ')}`;

/** No order that waits for its end is older: one for shares is good for a session, one for a coin until the next evening. */
const LONGEST_MS = 7 * 86_400_000;
const UNREAD_MOST = 100;

async function wordFor(row: unknown): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(row)));
  return Array.from(new Uint8Array(hash).slice(0, 12), b => b.toString(16).padStart(2, '0')).join('');
}

export async function now(c: Context<{ Bindings: Env }>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, refresh = c.env.SCREEN_REFRESH !== 'off';
  if (DATA_SOURCE === 'demo') return c.json(demoNow(mode, refresh));
  const at = new Date().toISOString(), account = await accountOf(db), prefix = `daily-${account}-`;
  // One batch is one moment: the mark is never newer than the counts beside it.
  const [marks, signals, round, unread, run, waiting, orders, last, loss, bare, buy] = await db.batch([
    db.prepare(MARK), readSignals(db),
    db.prepare('SELECT good_at IS NOT NULL AND good_at >= ?2 AS inTime FROM broker_rounds WHERE account_id = ?1').bind(account, new Date(Date.parse(at) - LATE_MS).toISOString()),
    db.prepare(`SELECT COUNT(*) AS n FROM (SELECT read_at FROM notifications WHERE account_id = ? ORDER BY created_at DESC LIMIT ${UNREAD_MOST}) WHERE read_at IS NULL`).bind(account),
    db.prepare("SELECT run_id AS id, status FROM v_run_status WHERE run_id > ?1 AND run_id < ?1 || '~' ORDER BY run_id DESC LIMIT 1").bind(prefix),
    db.prepare(`SELECT p.initial_status AS initial, p.created_at AS madeAt, s.status, s.since FROM proposals p JOIN v_proposal_status s ON s.proposal_id = p.id WHERE p.origin IS NULL AND p.account_id = ?1 AND p.mode = ?2 AND p.created_at >= ?3 AND s.status IN ${WAITS}`).bind(account, mode, stillOpen(at)),
    db.prepare(`SELECT COUNT(*) AS n, MIN(o.created_at) AS since FROM orders o WHERE o.id >= ?3 AND o.account_id = ?1 AND o.mode = ?2 AND o.purpose <> 'stop'
      AND NOT EXISTS (SELECT 1 FROM order_events e WHERE e.order_id = o.id AND e.status IN (${ENDED.map(s => `'${s}'`).join(', ')}))`).bind(account, mode, ulid(Date.parse(at) - LONGEST_MS).slice(0, 10)),
    db.prepare('SELECT state, cause FROM switch_events WHERE account_id = ? ORDER BY rowid DESC LIMIT 1').bind(account),
    readBuysStopped(db, account), readBare(db, account), readLastBuy(db, account),
  ]);
  const newest = run!.results[0] as { id: string; status: RunStatus } | undefined;
  // Two warnings on Agents begin and end by how old a look is, which no new row says: the watch over Pentad itself, and the one over the orders.
  const looks = [notNormal(signals!.results as unknown as Parameters<typeof notNormal>[0], Date.parse(at)), round!.results[0] ?? null];
  // How far it has got costs some thousand rows, so it is counted only while it moves.
  const far = newest?.status === 'running' ? await db.prepare(`SELECT ${countOf('r.universe_version')} AS total, ${DONE} AS done FROM runs r JOIN (SELECT ?1 AS run_id) e ON r.id = e.run_id`).bind(newest.id).first<{ total: number; done: number }>() : null;
  const stop = last!.results[0] as { state: string; cause: SwitchCause } | undefined, stopped = stop?.state === 'on', open = orders!.results[0] as { n: number; since: string | null };
  return c.json({
    as_of: at, mode, sample: false, refresh, unread: (unread!.results[0] as { n: number }).n,
    run: newest ? { status: newest.status, done: far && Math.min(far.done, far.total), total: far && far.total } : null,
    waiting: (waiting!.results as unknown as Parameters<typeof statusNow>[0][]).filter(p => WAITING.includes(statusNow(p, at))).length,
    open_orders: open.n, stopped,
    safety: { why: stopped ? stop.cause : null, buys_stopped: (loss!.results[0] as { stopped: number }).stopped === 1, no_stop: bareNow(bare!.results[0] as Parameters<typeof bareNow>[0], { openSince: open.since, boughtAt: (buy!.results[0] as { at: string } | undefined)?.at ?? null }, at, LATE_MS) }, mark: await wordFor([marks!.results[0], looks]),
  } satisfies Now);
}
