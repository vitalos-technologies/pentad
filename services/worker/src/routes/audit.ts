// Screen 49: what the Owner did and what Pentad changed, newest first, a page at a time (APP-249). It reads the journal and changes nothing. A stored
// text never leaves here as it is: each kind has a closed list of fields (APP-255), and a record nobody has taught this file has only its time.
import { AUDIT, type Audit, type AuditFilter, type AuditKind, type AuditRow } from '@pentad/shared/schemas';
import { demoAudit } from '@pentad/shared/demo';
import type { Context } from 'hono';
import type { App } from '../env.ts';
import { fail } from '../respond.ts';
import { nameOf } from '../storage/members.ts';
import { DEVICES } from '../storage/push.ts';
import { accountOf, named } from './rows.ts';

const PAGE = 40;
const FILTERS = Object.keys(AUDIT) as AuditFilter[];
const KNOWN = new Set<string>(Object.values(AUDIT).flat());
const CAUSES = ['reconciliation', 'broker', 'overspend', 'no_stop', 'journal'] as const;

/** The columns a record may show, and nothing where a table has none of them. */
const COLUMNS = { symbol: 'NULL', side: 'NULL', orderId: 'NULL', device: 'NULL', cause: 'NULL', direction: 'NULL', target: 'NULL', namesIn: 'NULL', namesOut: 'NULL' };
const plain = (letter: string, kind: AuditKind, from: string, over: Partial<typeof COLUMNS> = {}, at = 'x.created_at'): string =>
  `SELECT '${letter}:' || x.rowid AS id, ${at} AS at, '${kind}' AS kind, ${Object.entries({ ...COLUMNS, ...over }).map(([name, value]) => `${value} AS ${name}`).join(', ')} FROM ${from}`;
/**
 * Every record that belongs here, with the few of its columns that may be shown. An id is the table's letter and the row's number, so that the id
 * of a passkey, a device or a code goes nowhere. The recovery code's own rows hold a hash: only their times are read. A statement for each, because
 * D1 joins no more than a few with UNION.
 */
const RECORDS = [
  `SELECT 'a:' || a.rowid AS id, a.created_at AS at, a.action AS kind, COALESCE(p.symbol, o.symbol, r.symbol, x.symbol, CASE WHEN a.subject_kind = 'asset' THEN a.subject_id END) AS symbol, COALESCE(p.side, o.side) AS side,
    COALESCE(o.id, (SELECT e.id FROM orders e WHERE e.proposal_id = p.id AND e.purpose IN ('entry', 'exit') ORDER BY e.rowid LIMIT 1)) AS orderId,
    CASE WHEN a.subject_kind = 'device' THEN a.shown_json ->> 'device' END AS device, NULL AS cause, r.direction, r.target,
    CASE WHEN a.action = 'universe_let_in' THEN json_array_length(a.shown_json, '$.comes_in') END AS namesIn, CASE WHEN a.action = 'universe_let_in' THEN json_array_length(a.shown_json, '$.goes_out') END AS namesOut
  FROM owner_actions a
    LEFT JOIN proposals p ON a.subject_kind = 'proposal' AND p.id = a.subject_id LEFT JOIN orders o ON a.subject_kind = 'order' AND o.id = a.subject_id
    LEFT JOIN price_alerts r ON a.subject_kind = 'alert' AND r.id = a.subject_id LEFT JOIN external_events x ON a.subject_kind = 'external_event' AND x.id = a.subject_id
  WHERE a.account_id = ?1`,
  plain('k', 'passkey_added', 'passkeys x WHERE x.account_id = ?1', { device: 'x.name' }),
  plain('r', 'passkey_removed', 'passkey_removals x JOIN passkeys k ON k.id = x.passkey_id WHERE k.account_id = ?1', { device: 'k.name' }),
  plain('c', 'code_made', 'passkey_codes x WHERE x.account_id = ?1'),
  plain('t', 'code_kept', 'passkey_codes_typed x JOIN passkey_codes c ON c.id = x.code_id WHERE c.account_id = ?1'),
  plain('b', 'reset_begun', 'passkey_resets x WHERE x.account_id = ?1'),
  plain('e', 'reset_ended', 'passkey_reset_cancels x JOIN passkey_resets r ON r.id = x.reset_id WHERE r.account_id = ?1'),
  plain('s', 'stopped', "switch_events x WHERE x.account_id = ?1 AND x.state = 'on' AND x.cause <> 'owner'", { cause: 'x.cause' }),
  plain('l', 'buys_stopped', 'loss_days x WHERE x.account_id = ?1', {}, 'x.breached_at'),
  plain('g', 'trial_began', 'trial_segments x WHERE x.account_id = ?1'),
];

interface Row {
  id: string; at: string; kind: string; symbol: string | null; name: string | null; side: 'buy' | 'sell' | null; orderId: string | null; device: string | null; cause: string | null;
  direction: 'above' | 'below' | null; target: string | null; namesIn: number | null; namesOut: number | null;
}

function rowOf(r: Row): AuditRow {
  const kind = KNOWN.has(r.kind) ? r.kind as AuditKind : 'other', only = <T,>(value: T | null): T | null => (kind === 'other' ? null : value);
  return {
    id: r.id, at: r.at, kind, name: r.symbol === null ? null : only(named(r.symbol, r.name)), side: only(r.side), order_id: only(r.orderId),
    // A passkey's name is the Owner's own word. A device's is one of ours, whatever a browser has said of itself.
    device: only(kind.startsWith('passkey_') || DEVICES.includes(r.device ?? '') ? r.device : null),
    cause: CAUSES.find(c => c === r.cause) ?? null, alert: r.direction === null || r.target === null ? null : only({ direction: r.direction, target: r.target }),
    names: r.namesIn === null || r.namesOut === null ? null : { in: r.namesIn, out: r.namesOut },
  };
}

export async function audit(c: Context<App>): Promise<Response> {
  const { DB: db, TRADING_MODE: mode, DATA_SOURCE } = c.env, asked = c.req.query('filter') ?? 'all', before = c.req.query('before') ?? null;
  const filter = FILTERS.find(f => f === asked);
  if (!filter && asked !== 'all') return fail(c, 400, 'bad_request', 'There is no such filter.');
  if (DATA_SOURCE === 'demo') return c.json(demoAudit(mode, filter));
  const now = new Date().toISOString(), account = await accountOf(db);
  // By time and then by id, so that of two in the same moment neither is lost between two pages nor stands on both.
  const [, at = null, id = null] = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)~([a-z]:\d+)$/.exec(before ?? '') ?? [];
  if (before !== null && at === null) return fail(c, 400, 'bad_request', 'There is no such page.');
  const rows = account === null ? [] : (await db.batch<Row>(RECORDS.map(of => db.prepare(`SELECT q.*, ${nameOf('q.symbol')} AS name FROM (${of}) q
    WHERE (?2 IS NULL OR q.at < ?2 OR (q.at = ?2 AND q.id < ?3)) AND (?4 IS NULL OR q.kind IN (SELECT value FROM json_each(?4))) ORDER BY q.at DESC, q.id DESC LIMIT ${PAGE + 1}`)
    .bind(account, at, id, filter ? JSON.stringify(AUDIT[filter]) : null)))).flatMap(r => r.results).sort((x, y) => (x.at === y.at ? (x.id < y.id ? 1 : -1) : x.at < y.at ? 1 : -1));
  const page = rows.slice(0, PAGE), last = page.at(-1);
  return c.json({ as_of: now, mode, sample: false, items: page.map(rowOf), next: rows.length > PAGE && last ? `${last.at}~${last.id}` : null } satisfies Audit);
}
