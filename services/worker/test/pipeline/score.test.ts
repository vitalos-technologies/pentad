// SCR-011, SCR-013, SCR-014: how the calls and checks are counted, on the local database.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { NEWS_NOT_USED } from '../../src/agents/outlets.ts';
import { scoreOf, sharePct, unsaid } from '../../src/pipeline/score.ts';
import { sayYes } from '../passkeys.ts';

const db = env.DB;
let n = 0, account = '';
const insert = (table: string, row: Record<string, string | number | null>): Promise<unknown> =>
  db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).bind(...Object.values(row)).run();
const evening = (day: string, over: Record<string, string> = {}): Promise<unknown> => insert('runs', { id: `${account}:${day}`, account_id: account, london_date: day, us_session_date: day, universe_version: 'v1', rules_hash: 'h', prompt_version: '1', created_at: 't', ...over });
const grade = (kind: 'call' | 'check', id: string, symbol: string, says: string, days = 5, final = 1): Promise<unknown> =>
  insert('grades', { id: `${kind}:${id}:${days}:${final}`, subject_kind: kind, subject_id: id, symbol, action: 'buy', reference_price: '1', mark_price: '1', move_bps: 0, band_bps: 200, horizon_days: 5, days_elapsed: days, grade: says, final, created_at: 't' });
/** A call, and what became of it. */
const call = async (day: string, symbol: string, says: string | null, status: string | null = null, { days = 5, opened = 1 } = {}): Promise<string> => {
  const id = `${account}:${day}:${symbol}`;
  await insert('calls', { id, run_id: `${account}:${day}`, account_id: account, symbol, action: 'buy', reason: 'r', held: 0, opened, created_at: 't' });
  if (says) await grade('call', id, symbol, says, days);
  if (status) {
    await insert('proposals', { id: `${id}:p`, run_id: `${account}:${day}`, account_id: account, call_id: id, symbol, side: 'buy', qty: '1', order_type: 'limit', limit_price: '1', stop_price: '1', max_cost_cents: 1, reference_price: '1', initial_status: status === 'blocked' ? 'blocked' : 'awaiting_approval', mode: 'paper', created_at: 't' });
    for (const s of status === 'filled' ? ['approved', 'confirmed'] : ['skipped', 'expired', 'approved'].includes(status) ? [status] : []) { if (s === 'confirmed') await sayYes(db, `${id}:p`, 't'); await insert('proposal_events', { id: `${id}:${s}`, proposal_id: `${id}:p`, status: s, created_at: 't' }); }
  }
  return id;
};
beforeEach(async () => {
  account = `S${++n}`;
  await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) SELECT 'GONE', 'v0', 'GONE', 'GONE', 'us_equity', 'us', 1, '1', '2026-01-01' WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = 'GONE')").run();
  for (const symbol of ['A', 'B', 'C', 'D', 'E', 'F']) await db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) SELECT ?1, 'v1', ?1, ?1, 'us_equity', 'us', 1, '1', '2026-01-01' WHERE NOT EXISTS (SELECT 1 FROM universe_members WHERE id = ?1)").bind(symbol).run();
  for (const day of ['2027-01-04', '2027-01-05', '2027-01-06']) await evening(day);
});

test('calls: final ones are right or not, those let go are counted among them, open and never graded ones stand beside', async () => {
  await call('2027-01-04', 'A', 'right'); await call('2027-01-04', 'B', 'wrong'); await call('2027-01-04', 'C', 'wrong', null, { days: 0 }); await call('2027-01-05', 'D', 'right', null, { days: 2 });
  const open = await call('2027-01-05', 'E', null);
  await grade('call', open, 'E', 'right', 1, 0); // how it stands so far is no final grade
  await call('2027-01-06', 'GONE', null); // left the universe while it was held: still graded
  await call('2027-01-05', 'ZZZ', null); await call('2027-01-06', 'ZZZ', null); // never in the universe
  await call('2027-01-05', 'A', null, null, { opened: 0 }); // the same as the day before opens nothing
  const { calls } = await scoreOf(db, account, '2027-01-04', null);
  expect(calls).toEqual({ final: 4, right: 2, letGo: 2, open: 2, notGraded: 2, names: ['ZZZ'] });
});

test('by what became of them: carried out, skipped, expired, blocked, and none proposed (SCR-014)', async () => {
  const bought = await call('2027-01-04', 'A', 'right', 'filled');
  await insert('orders', { id: `${bought}:o`, account_id: account, proposal_id: `${bought}:p`, client_order_id: bought, broker: 'fake', mode: 'paper', symbol: 'A', side: 'buy', purpose: 'entry', order_type: 'limit', time_in_force: 'day', qty: '1', limit_price: '1', stop_price: '1', max_cost_cents: 1, created_at: 't' });
  await insert('fills', { id: `${bought}:f`, order_id: `${bought}:o`, broker_fill_id: bought, qty: '1', price: '1', amount_cents: 100, filled_at: 't', created_at: 't' });
  await call('2027-01-04', 'B', 'wrong', 'skipped'); await call('2027-01-04', 'C', 'right', 'expired'); await call('2027-01-04', 'D', 'right', 'blocked'); await call('2027-01-04', 'E', null, 'approved'); await call('2027-01-04', 'F', 'wrong');
  const { outcomes, calls } = await scoreOf(db, account, '2027-01-04', null);
  const t = (final: number, right: number) => ({ calls: 1, final, right, letGo: 0 });
  expect(outcomes).toEqual({ done: t(1, 1), skipped: t(1, 0), expired: t(1, 1), blocked: t(1, 1), other: t(0, 0), none: t(1, 0) });
  expect([calls.final, calls.open]).toEqual([5, 1]);
});

test('checks count by their own name, and the evenings asked for are the only ones', async () => {
  for (const [day, name, says, days] of [['2027-01-04', 'technicals', 'right', 5], ['2027-01-05', 'technicals', 'wrong', 5], ['2027-01-05', 'sentiment', 'wrong', 3], ['2027-01-06', 'technicals', 'right', 5]] as const) {
    const id = `${account}:${day}:${name}`;
    await insert('verdicts', { id, run_id: `${account}:${day}`, symbol: 'A', check_name: name, signal: '+', label: 'x', created_at: 't' });
    await grade('check', id, 'A', says, days);
  }
  for (const day of ['2027-01-04', '2027-01-05', '2027-01-06']) await call(day, 'A', 'right');
  const none = { final: 0, right: 0, letGo: 0, noOpinion: 0, says: null };
  expect((await scoreOf(db, account, '2027-01-04', null)).checks).toEqual({ fundamentals: none, sentiment: { ...none, final: 1, letGo: 1 }, technicals: { ...none, final: 3, right: 2 } });
  const middle = await scoreOf(db, account, '2027-01-05', '2027-01-06'); // a segment ends before the evening the next one begins with
  expect([middle.checks.technicals, middle.calls.final]).toEqual([{ ...none, final: 1 }, 1]);
  expect((await scoreOf(db, 'nobody', '2027-01-04', null)).calls.final).toBe(0);
});

test('the share is whole percent, half up, and there is none without a grade', () => {
  expect([[24, 42], [1, 8], [0, 3], [3, 3], [0, 0]].map(([right, final]) => sharePct({ right: right!, final: final!, letGo: 0 }))).toEqual([57, 13, 0, 100, null]);
});

test('what the line could not say: each name once with its first day, or with its days', () => {
  const mark = (date: string, symbol: string, kind: 'not_explained' | 'not_comparable' | 'paid_in') => ({ date, symbol, kind });
  expect(unsaid({ marks: [mark('2027-01-04', 'A', 'not_comparable'), mark('2027-01-05', 'A', 'not_comparable'), mark('2027-01-05', 'B', 'not_explained'), mark('2027-01-05', 'B', 'not_explained'), mark('2027-01-06', 'B', 'not_explained'), mark('2027-01-06', 'USD', 'paid_in')] }))
    .toEqual({ notComparable: [{ symbol: 'A', since: '2027-01-04' }], notExplained: [{ symbol: 'B', days: ['2027-01-05', '2027-01-06'] }] });
});

test('SCR-011: what had nothing to judge is counted beside the share, never in it, and the calls do not move', async () => {
  const verdict = async (day: string, symbol: string, name: string, label: string, text: string | null, says: string | null = null): Promise<void> => {
    const id = `${account}:${day}:${symbol}:${name}`;
    await insert('verdicts', { id, run_id: `${account}:${day}`, symbol, check_name: name, signal: '=', label, text, created_at: 't' });
    if (says) await grade('check', id, symbol, says, 5);
  };
  await call('2027-01-04', 'A', 'right'); await call('2027-01-04', 'B', 'wrong');
  const before = (await scoreOf(db, account, '2027-01-04', null)).calls;
  await verdict('2027-01-04', 'A', 'fundamentals', 'Neutral \u00b7 5/10', 'x', 'right'); await verdict('2027-01-04', 'BTC/USD', 'fundamentals', 'No data', null);
  await verdict('2027-01-04', 'BTC/USD', 'technicals', 'No data', null);
  await verdict('2027-01-04', 'A', 'sentiment', 'No data', NEWS_NOT_USED); await verdict('2027-01-05', 'A', 'sentiment', 'No data', NEWS_NOT_USED);
  const got = await scoreOf(db, account, '2027-01-04', null);
  expect(got.checks).toEqual({
    fundamentals: { final: 1, right: 1, letGo: 0, noOpinion: 1, says: null }, sentiment: { final: 0, right: 0, letGo: 0, noOpinion: 2, says: 'Not used' }, technicals: { final: 0, right: 0, letGo: 0, noOpinion: 1, says: 'No data' },
  });
  expect(got.calls).toEqual(before);
  // An opinion whose days are not over yet is no "No data": the share is only still to come. Nor is too little news.
  await verdict('2027-01-06', 'A', 'technicals', 'Pass', 'x'); await verdict('2027-01-06', 'A', 'sentiment', 'Not enough news', 'x');
  const later = (await scoreOf(db, account, '2027-01-04', null)).checks;
  expect([later.technicals, later.sentiment].map(c => [c.noOpinion, c.says])).toEqual([[1, null], [2, null]]);
  // On a day the US market was closed a share's checks are those of the session before, and are not counted again. A coin has every day.
  await insert('runs', { id: `${account}:2027-01-07`, account_id: account, kind: 'daily', london_date: '2027-01-07', us_session_date: null, universe_version: 'v1', rules_hash: 'h', prompt_version: 'v3', created_at: 't' });
  await verdict('2027-01-07', 'A', 'fundamentals', 'No data', null); await verdict('2027-01-07', 'BTC/USD', 'fundamentals', 'No data', null);
  expect((await scoreOf(db, account, '2027-01-04', null)).checks.fundamentals.noOpinion).toBe(2);
});
