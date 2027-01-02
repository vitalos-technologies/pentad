// `GET /api/activity` (APP-125): what happened, from the records that are kept anyway. It writes nothing and asks nobody.
// Each source gives lines of its own, newest first, and one more than fits, so that the newest of all of them make the page.
// What the journal says itself is told by the journal: the notification about the same thing is left out.
import type { Context } from 'hono';
import { formatDecimal, parseDecimal } from '@pentad/core/decimal';
import { price } from '@pentad/core/format';
import { roundPrice, singleStep } from '@pentad/core/sizing';
import { demoActivity } from '@pentad/shared/demo';
import { ActivityCursor, ActivityFilter, place, type Activity } from '@pentad/shared/schemas';
import { ENDED, EXPIRED, TAKEN_OFF } from '../broker/ledger.ts';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { named, shownNames } from '../storage/names.ts';
import { ABOUT_ORDERS, ANOTHER, sentenceOf } from './activity-words.ts';
import { accountOf } from './rows.ts';

type Item = Activity['items'][number];
type Kind = Item['kind'];
/** A line before its name is looked up. `id` stays the same between two reads, and never holds an id of the broker's. */
type Line = Omit<Item, 'name'> & { symbol: string | null };
interface Source { kinds: readonly Kind[]; /** Gives `id`, `at` and what `line` needs. Expects the account at ?1 and the mode at ?2. */ sql: string; line: (row: never) => Line }

const PAGE = 30;
const CENT_STEP = singleStep(10_000_000n);
/** What moved, once every fill is written down; null until then. */
function moved(fills: string, qty: bigint): number | null {
  const all = JSON.parse(fills) as [string, number][];
  return all.reduce((sum, [q]) => sum + parseDecimal(q), 0n) === qty ? Math.abs(all.reduce((sum, [, cents]) => sum + cents, 0)) : null;
}
const pagePart = (id: string): string => encodeURIComponent(id).replace(/%2F/g, '~').replace(/%3A/g, ':'); // as the app writes an id into an address (apps/web/src/routes.ts)

interface OrderRow { origin: 'owner' | null; id: string; at: string; orderId: string; symbol: string; side: 'buy' | 'sell'; purpose: string; status: string; qty: string; filled: string | null; average: string | null; fills: string }
const ENDS = ENDED.map(s => `'${s}'`).join(', '), filledIn = (e: string): string => `CAST(COALESCE(${e}.filled_qty, '0') AS REAL)`;
/**
 * When the broker took an order, and how it ended: one line, from the end that knows of the most fills, because a fill can be heard of after
 * the end (returned.ts). A stop-loss is told only when it sold: a new one rests for every session. An order that the Owner took off the records
 * with nothing filled is part of ACCEPTED.
 */
const ORDERS: Source = {
  kinds: ['orders'],
  sql: `SELECT 'order:' || e.rowid AS id, e.created_at AS at, o.id AS orderId, (SELECT p.origin FROM proposals p WHERE p.id = o.proposal_id) AS origin, o.symbol, o.side, o.purpose, e.status, o.qty, e.filled_qty AS filled, e.avg_fill_price AS average,
      (SELECT json_group_array(json_array(f.qty, f.amount_cents)) FROM fills f WHERE f.order_id = o.id) AS fills
    FROM order_events e JOIN orders o ON o.id = e.order_id
    WHERE o.account_id = ?1 AND o.mode = ?2 AND (
      (e.status = 'accepted' AND o.purpose <> 'stop' AND NOT EXISTS (SELECT 1 FROM order_events x WHERE x.order_id = e.order_id AND x.status = 'accepted' AND x.rowid < e.rowid))
      OR (e.status IN (${ENDS}) AND (${filledIn('e')} > 0 OR (o.purpose <> 'stop' AND e.note IS NOT '${TAKEN_OFF}'))
        AND NOT EXISTS (SELECT 1 FROM order_events x WHERE x.order_id = e.order_id AND x.status IN (${ENDS}) AND (${filledIn('x')} > ${filledIn('e')} OR (${filledIn('x')} = ${filledIn('e')} AND x.rowid < e.rowid)))))`,
  line: (r: OrderRow): Line => {
    const filled = r.filled === null ? 0n : parseDecimal(r.filled), all = parseDecimal(r.qty), sold = r.side === 'sell', what = `${sold ? 'sell' : 'buy'} ${r.symbol}`;
    const average = r.average === null ? null : parseDecimal(r.average), at = average === null ? '' : ` at ${price(formatDecimal(average >= 1_000_000_000n ? roundPrice(average, CENT_STEP) : average))}`;
    const some = `${filled < all ? `${formatDecimal(filled)} of ${formatDecimal(all)}` : formatDecimal(all)} ${r.symbol} ${sold ? 'sold' : 'bought'}${r.purpose === 'stop' ? ' by the stop-loss' : r.origin === 'owner' ? ' by you' : ''}${at}.`;
    const text = r.status === 'accepted' ? `Alpaca took the order to ${what}.` : filled > 0n ? some
      : r.status === 'rejected' ? `Alpaca turned down the order to ${what}.` : r.status === 'cancelled' ? `The order to ${what} was cancelled.` : r.status === 'filled' ? `The order to ${what} was filled.` : `The order to ${what} was not filled.`;
    return { id: r.id, kind: 'orders', at: r.at, text, amount_cents: r.status !== 'accepted' && filled > 0n ? moved(r.fills, filled) : null, symbol: r.symbol, link: `/orders/${pagePart(r.orderId)}` };
  },
};

interface ProposalRow { id: string; at: string; proposalId: string; symbol: string; side: 'buy' | 'sell'; status: 'approved' | 'skipped' | 'expired' | 'failed_recheck'; note: string | null; origin: 'owner' | null }
/** What became of a proposal. That one was made belongs to the run, and one that was confirmed goes on as an order. */
const PROPOSALS: Source = {
  kinds: ['orders'],
  sql: `SELECT 'proposal:' || e.id AS id, e.created_at AS at, p.id AS proposalId, p.symbol, p.side, p.origin, e.status, e.note FROM proposal_events e JOIN proposals p ON p.id = e.proposal_id
    WHERE p.account_id = ?1 AND p.mode = ?2 AND e.status IN ('approved', 'skipped', 'expired', 'failed_recheck')`,
  line: (r: ProposalRow): Line => {
    const own = r.origin === 'owner', what = own ? `your own order to ${r.side} ${r.symbol}` : `the proposal to ${r.side} ${r.symbol}`, What = what[0]!.toUpperCase() + what.slice(1), why = Object.values(EXPIRED).find(text => text === r.note);
    const text = { approved: own ? `You asked to ${r.side} ${r.symbol}.` : `You approved ${what}.`, skipped: `You skipped ${what}.`, expired: `${What} expired${why ? `: ${why}` : ''}.`, failed_recheck: `${What} did not pass the checks again.` }[r.status];
    return { id: r.id, kind: 'orders', at: r.at, text, amount_cents: null, symbol: r.symbol, link: `/proposals/${pagePart(r.proposalId)}/risk` };
  },
};

const RUN = { running: 'The daily run began.', complete: 'The daily run finished.', degraded: 'The daily run finished, and something was missing.', failed: 'The daily run did not finish.' };
/** One line for a run, however many names it read. */
const RUNS: Source = {
  kinds: ['research'],
  sql: "SELECT 'run:' || run_id || ':' || status AS id, CASE status WHEN 'running' THEN started ELSE since END AS at, run_id AS runId, status FROM v_run_status WHERE run_id > 'daily-' || ?1 || '-' AND run_id < 'daily-' || ?1 || '-~' AND status <> 'scheduled' AND ?2 = ?2",
  line: (r: { id: string; at: string; runId: string; status: keyof typeof RUN }): Line => ({ id: r.id, kind: 'research', at: r.at, text: RUN[r.status], amount_cents: null, symbol: null, link: `/runs/${pagePart(r.runId)}` }),
};

const STOPPED: Record<string, string> = {
  owner: 'You stopped all trading.', reconciliation: "Trading stopped: the account does not match Pentad's records.", broker: 'Trading stopped: Alpaca turned down orders.', overspend: 'Trading stopped: an order cost more than you approved.',
  no_stop: 'Trading stopped: a stop-loss was missing for 10 minutes.', journal: "Trading stopped: Pentad's records have a fault.",
};
const SWITCH: Source = {
  kinds: ['system'],
  sql: "SELECT 'switch:' || id AS id, created_at AS at, state, cause FROM switch_events WHERE account_id = ?1 AND ?2 = ?2",
  line: (r: { id: string; at: string; state: string; cause: string }): Line => ({ id: r.id, kind: 'system', at: r.at, text: r.state === 'off' ? 'You resumed trading.' : STOPPED[r.cause] ?? 'Trading stopped.', amount_cents: null, symbol: null, link: '/agents' }),
};

interface OutsideRow { id: string; at: string; kind: string; symbol: string | null; cents: number | null; side: string | null; change: string | null }
/** What moved in the account without an order of Pentad's: a trade or a transfer made elsewhere, a dividend, a fee, a split. */
const OUTSIDE: Source = {
  kinds: ['orders'],
  sql: "SELECT 'outside:' || rowid AS id, COALESCE(broker_time, created_at) AS at, kind, symbol, amount_cents AS cents, detail_json ->> 'side' AS side, detail_json ->> 'change' AS change FROM external_events WHERE account_id = ?1 AND ?2 = ?2 AND kind <> 'accepted'",
  line: (r: OutsideRow): Line => {
    const of = r.symbol === null ? '' : ` of ${r.symbol}`, back = r.cents !== null && r.cents < 0, change = r.change === null ? null : BigInt(r.change);
    const traded = r.symbol !== null && change !== null && r.side !== null ? `${formatDecimal(change < 0n ? -change : change)} ${r.symbol} ${r.side === 'sell' ? 'sold' : 'bought'} outside Pentad.` : 'A trade was made outside Pentad.';
    const text = {
      trade: traded, order: `An order${r.symbol === null ? '' : ` in ${r.symbol}`} was made outside Pentad.`, transfer: r.cents === null ? 'A transfer was made outside Pentad.' : back ? 'Money went out of the account.' : 'Money came into the account.',
      dividend: back ? `A dividend${of} was taken back.` : `A dividend${of} came in.`, fee: back || r.cents === null ? 'A fee was charged.' : 'A fee was paid back.', split: `The shares${of} were split.`,
      other: 'Something in the account changed outside Pentad.',
    }[r.kind] ?? ANOTHER;
    return { id: r.id, kind: 'orders', at: r.at, text, amount_cents: r.cents === null || r.cents === 0 ? null : Math.abs(r.cents), symbol: r.symbol, link: '/orders' };
  },
};

/** The Owner took Alpaca's figures over: one line for the whole act, however many differences and orders it settled. */
const ACCEPTED: Source = {
  kinds: ['system'],
  sql: "SELECT 'accepted:' || id AS id, created_at AS at FROM owner_actions WHERE account_id = ?1 AND ?2 = ?2 AND action = 'accept_account'",
  line: (r: { id: string; at: string }): Line => ({ ...r, kind: 'system', text: "You accepted Alpaca's figures.", amount_cents: null, symbol: null, link: '/agents' }),
};

/** What only a notification says. The rest of them are told above, by the record itself. */
const NOTICES: Source = {
  kinds: ['orders', 'research', 'alerts', 'system'],
  sql: `SELECT id, at, symbol, link, told, its, kind, CASE WHEN told = 'price_alert' THEN (SELECT target FROM price_alerts p WHERE p.account_id = ?1 AND p.id = substr(its, 7, instr(substr(its, 7) || ':', ':') - 1)) END AS target FROM (SELECT *, CASE WHEN category <> 'trades' THEN category WHEN start IN (${ABOUT_ORDERS.map(k => `'${k}'`).join(', ')}) THEN 'orders' ELSE 'system' END AS kind
      FROM (SELECT *, substr(its, 1, instr(its || ':', ':') - 1) AS start FROM (SELECT 'notice:' || id AS id, created_at AS at, account_id, category, kind AS told, symbol, link,
        CASE WHEN substr(dedupe_key, 1, length(?1) + 1) = ?1 || ':' THEN substr(dedupe_key, length(?1) + 2) ELSE dedupe_key END AS its FROM notifications WHERE account_id = ?1 AND ?2 = ?2)))
    WHERE (?3 = 'all' OR kind = ?3) AND told NOT IN ('proposal_ready', 'proposal_blocked', 'research_complete') AND start NOT IN ('order', 'outside', 'resumed', 'back-filled')
      AND NOT (told = 'run_problem' AND its NOT LIKE '%:missed' AND its NOT LIKE '%:late') AND NOT (start = 'switch' AND EXISTS (SELECT 1 FROM switch_events e WHERE e.account_id = ?1 AND e.created_at = at))`,
  line: (r: { id: string; at: string; symbol: string | null; link: string; told: string; its: string; kind: Kind; target: string | null }): Line => {
    const text = sentenceOf(r.told, r.its, r.symbol, r.target === null ? null : price(r.target));
    return { id: r.id, kind: r.kind, at: r.at, text, amount_cents: null, symbol: r.symbol, link: text !== ANOTHER && place.safeParse(r.link).success ? r.link : '/notifications' };
  },
};
const SOURCES = [ORDERS, PROPOSALS, RUNS, SWITCH, OUTSIDE, ACCEPTED, NOTICES];

const newestFirst = (a: Line, b: Line): number => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1);

/** Screen 21. Three trips to the database. */
export async function activity(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, given = c.req.query('before');
  const filter = ActivityFilter.safeParse(c.req.query('filter') ?? 'all'), from = given === undefined ? null : ActivityCursor.safeParse(given);
  if (!filter.success) return fail(c, 400, 'bad_filter', 'There is no such list.');
  if (from && !from.success) return fail(c, 400, 'bad_page', 'There is no such page.');
  if (DATA_SOURCE === 'demo') return c.json(demoActivity(mode, filter.data, given));
  const account = await accountOf(db), only = filter.data;
  const [at, id] = from ? [from.data.slice(0, from.data.indexOf('~')), from.data.slice(from.data.indexOf('~') + 1)] : ['~', ''];
  const asked = account === null ? [] : SOURCES.filter(s => only === 'all' || s.kinds.includes(only));
  const [names, got] = await Promise.all([shownNames(db), asked.length ? db.batch(asked.map(s => {
    const own = s === NOTICES ? [account, mode, only] : [account, mode], n = own.length;
    return db.prepare(`SELECT * FROM (${s.sql}) WHERE at < ?${n + 1} OR (at = ?${n + 1} AND id < ?${n + 2}) ORDER BY at DESC, id DESC LIMIT ${PAGE + 1}`).bind(...own, at, id);
  })) : []]);
  const lines = got.flatMap((r, k) => r.results.map(row => asked[k]!.line(row as never))).sort(newestFirst), shown = lines.slice(0, PAGE), last = shown.at(-1);
  return c.json({
    as_of: new Date().toISOString(), mode, sample: false, next: last && lines.length > PAGE ? `${last.at}~${last.id}` : null,
    items: shown.map(({ symbol, ...l }) => ({ ...l, name: symbol === null ? null : named(names, symbol) })),
  } satisfies Activity);
}
