// SCR-010 to SCR-012 and SCR-014 on the local database. The rule itself is tested in packages/core.
import { env } from 'cloudflare:workers';
import { beforeEach, expect, test } from 'vitest';
import { gradeStep } from '../../src/pipeline/grading.ts';
import type { Run } from '../../src/pipeline/run.ts';
import { NEWS_NOT_USED } from '../../src/agents/outlets.ts';
import { sayYes } from '../passkeys.ts';

// Monday 7 December 2026 is the evening of the decision. The next five sessions are the 8th to the 11th and the 14th.
const NEXT = ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-14'];
let accounts = 0;
let account = '';
const on = (londonDate: string, change: Partial<Run> = {}): Run => ({
  runId: `${account}:${londonDate}`, accountId: account, londonDate, asOf: `${londonDate}T21:20:00.000Z`, usSession: londonDate,
  coinSession: new Date(Date.parse(londonDate) - 86_400_000).toISOString().slice(0, 10), universeVersion: 'v1', ...change,
});
const evening = (londonDate: string, usSession: string | null = londonDate): Promise<unknown> =>
  env.DB.prepare("INSERT INTO runs (id, account_id, london_date, us_session_date, universe_version, rules_hash, prompt_version, created_at) VALUES (?, ?, ?, ?, 'v1', 'h', '1', 't')").bind(`${account}:${londonDate}`, account, londonDate, usSession).run();
const call = async (symbol: string, action: string, opened = 1, date = '2026-12-07'): Promise<string> => {
  const id = `${account}:${date}:${symbol}`;
  await env.DB.prepare("INSERT INTO calls (id, run_id, account_id, symbol, action, reason, held, opened, created_at) VALUES (?, ?, ?, ?, ?, 'r', 0, ?, 't')").bind(id, `${account}:${date}`, account, symbol, action, opened).run();
  return id;
};
const check = (symbol: string, name: string, signal: string, date = '2026-12-07'): Promise<unknown> =>
  env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, created_at) VALUES (?1 || ?2 || ?3, ?1, ?2, ?3, ?4, 'x', 't')").bind(`${account}:${date}`, symbol, name, signal).run();
const member = (symbol: string, assetClass = 'us_equity'): Promise<unknown> =>
  env.DB.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, ?2, ?3, 1, '0.001', '2026-01-01')").bind(symbol, assetClass, assetClass === 'crypto' ? 'crypto' : 'us').run();
const bar = (symbol: string, date: string, open: string, close: string, fetchedAt = `${date}T21:16:00.000Z`): Promise<unknown> =>
  env.DB.prepare("INSERT INTO bars_daily (symbol, session_date, open, high, low, close, volume, price_source, fetched_at) VALUES (?1, ?2, ?3, ?3, ?4, ?4, '1', IIF(instr(?1, '/'), 'alpaca_us', 'sip'), ?5)").bind(symbol, date, open, close, fetchedAt).run();
/** The first open is 100, and these are the closes from the 8th on. */
const closes = (symbol: string, ...given: (number | null)[]): Promise<unknown> => Promise.all(given.flatMap((c, k) => (c === null ? [] : [bar(symbol, NEXT[k]!, '100', String(c))])));
const filled = async (callId: string, symbol: string, side: string, status: string, price: string | null): Promise<void> => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1 || ':p', (SELECT run_id FROM calls WHERE id = ?1), ?2, ?1, ?3, ?4, '1', 'limit', '1', 'awaiting_approval', 'paper', 't')").bind(callId, account, symbol, side),
    env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ':a', ?1 || ':p', 'approved', 't')").bind(callId),
  ]);
  await sayYes(env.DB, `${callId}:p`, 't');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ':c', ?1 || ':p', 'confirmed', 't')").bind(callId),
    env.DB.prepare("INSERT INTO orders (id, account_id, proposal_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1 || ':o', ?2, ?1 || ':p', ?1, 'fake', 'paper', ?3, ?4, ?5, 'limit', 'day', '1', 't')").bind(callId, account, symbol, side, side === 'buy' ? 'entry' : 'exit'),
    env.DB.prepare("INSERT INTO order_events (id, order_id, status, filled_qty, avg_fill_price, created_at) VALUES (?1 || ':e', ?1 || ':o', ?2, ?3, ?4, 't')").bind(callId, status, price && '1', price),
  ]);
};
const grades = async (): Promise<Record<string, unknown>[]> =>
  (await env.DB.prepare('SELECT subject_kind AS kind, g.symbol, g.action, reference_price AS ref, mark_price AS mark, move_bps AS move, band_bps AS band, days_elapsed AS days, grade, final FROM grades g WHERE subject_id LIKE ? ORDER BY g.symbol, kind, subject_id, days').bind(`${account}:%`).all()).results;
const short = async (): Promise<string[]> => (await grades()).map(g => `${String(g.symbol)} ${String(g.days)} ${String(g.move)} ${String(g.grade)}${g.final ? ' final' : ''}`);

beforeEach(async () => {
  account = `g${++accounts}`;
  await env.DB.batch([env.DB.prepare('DELETE FROM universe_members'), env.DB.prepare('DELETE FROM bars_daily')]);
  await evening('2026-12-07');
});

test('a call is graded each day from the next open, and once more at its horizon', async () => {
  await member('A'); await call('A', 'sell');
  await bar('A', '2026-12-07', '500', '500'); // the evening of the call itself: not counted
  await closes('A', 101, 94.6, 98, 99, 97);
  expect(await gradeStep(env, on('2026-12-07'))).toEqual({ items: 0, dropped: 0, costMicroUsd: 0, note: null });
  for (const day of NEXT) expect((await gradeStep(env, on(day))).items).toBe(1);
  expect(await short()).toEqual(['A 1 100 wrong', 'A 2 -540 right', 'A 3 -200 right', 'A 4 -100 wrong', 'A 5 -300 right final']);
  expect((await grades())[0]).toEqual({ kind: 'call', symbol: 'A', action: 'sell', ref: '100', mark: '101', move: 100, band: 200, days: 1, grade: 'wrong', final: 0 });
});

test('a final grade never changes, and a second try adds nothing', async () => {
  await member('A'); await call('A', 'buy');
  await closes('A', 100, 100, 100, 100, 102);
  await gradeStep(env, on('2026-12-14'));
  expect(await short()).toEqual(['A 5 200 right final']); // four evenings were missed: only the last is stored
  await bar('A', '2026-12-14', '100', '50', '2026-12-15T10:00:00.000Z'); // corrected later
  await bar('A', '2026-12-15', '50', '50');
  for (const day of ['2026-12-14', '2026-12-15']) expect((await gradeStep(env, on(day))).items).toBe(0);
  expect(await short()).toEqual(['A 5 200 right final']);
});

test('only calls that opened, on this account, from an earlier evening', async () => {
  await member('A'); await member('B'); await evening('2026-12-08');
  await call('A', 'hold', 0); await call('B', 'hold', 1, '2026-12-08');
  await closes('A', 100); await closes('B', 100);
  expect((await gradeStep(env, on('2026-12-08'))).items).toBe(0);
  const mine = account;
  await closes('B', null, 100);
  account = 'someone-else';
  expect((await gradeStep(env, on('2026-12-09'))).items).toBe(0);
  account = mine;
  expect((await gradeStep(env, on('2026-12-09'))).items).toBe(1);
});

test('each check is graded once, at the horizon, as the call its signal stands for (SCR-011)', async () => {
  await member('A');
  await check('A', 'fundamentals', '+'); await check('A', 'sentiment', '='); await check('A', 'technicals', '-');
  await closes('A', 103, 103, 103, 103, 103);
  expect((await gradeStep(env, on('2026-12-14', { accountId: 'someone-else' }))).items).toBe(0);
  for (const day of NEXT) expect((await gradeStep(env, on(day))).items).toBe(day === '2026-12-14' ? 3 : 0);
  expect((await gradeStep(env, on('2026-12-15'))).items).toBe(0);
  expect((await grades()).map(g => [g.kind, g.action, g.grade, g.final])).toEqual([['check', 'buy', 'right', 1], ['check', 'hold', 'wrong', 1], ['check', 'sell', 'wrong', 1]]);
});

test('a check with no signal is not graded, nor a share\'s from a day the US market was closed; a coin\'s is', async () => {
  await member('A'); await member('N'); await member('C/USD', 'crypto');
  await evening('2026-12-06', null);
  await check('N', 'fundamentals', 'none'); await check('A', 'technicals', '+', '2026-12-06'); await check('C/USD', 'technicals', '+', '2026-12-06');
  await bar('A', '2026-12-07', '100', '103'); // so that A has a price for every session since
  await closes('A', 103, 103, 103, 103, 103); await closes('N', 1, 1, 1, 1, 1);
  await Promise.all(['07', '08', '09', '10', '11'].map(d => bar('C/USD', `2026-12-${d}`, '100', '104', '2026-12-12T00:10:00.000Z')));
  await gradeStep(env, on('2026-12-14'));
  expect(await short()).toEqual(['C/USD 5 400 right final']);
});

test('SCR-011: a check that had nothing to judge is not graded, carried or not; too little news is an answer and is', async () => {
  for (const symbol of ['A', 'N', 'K']) { await member(symbol); await closes(symbol, 103, 103, 103, 103, 103); }
  const say = (symbol: string, name: string, label: string, text: string | null, from: string | null = null): Promise<unknown> => env.DB.prepare("INSERT INTO verdicts (id, run_id, symbol, check_name, signal, label, text, reused_from, created_at) VALUES (?1, ?2, ?3, ?4, '=', ?5, ?6, ?7, 't')")
    .bind(`${account}:2026-12-07${symbol}${name}`, `${account}:2026-12-07`, symbol, name, label, text, from).run();
  await say('A', 'sentiment', 'No data', NEWS_NOT_USED); await say('A', 'fundamentals', 'No data', null); await say('N', 'fundamentals', 'No data', null, 'an earlier one'); await say('K', 'sentiment', 'Not enough news', 'x');
  expect((await gradeStep(env, on('2026-12-14'))).items).toBe(1);
  expect((await grades()).map(g => [g.symbol, g.kind, g.action])).toEqual([['K', 'check', 'hold']]);
});

test('a call on a share made on a day the US market was closed is graded from the next open', async () => {
  await member('A'); await evening('2026-12-06', null); await call('A', 'hold', 1, '2026-12-06');
  await bar('A', '2026-12-07', '100', '101');
  await gradeStep(env, on('2026-12-07'));
  expect(await short()).toEqual(['A 1 100 right']);
});

test('a coin has a session every day, a band of 4%, and no grade from a day still running', async () => {
  await member('C/USD', 'crypto'); await call('C/USD', 'buy');
  await bar('C/USD', '2026-12-08', '100', '103.99', '2026-12-09T00:10:00.000Z');
  await bar('C/USD', '2026-12-09', '104', '200', '2026-12-09T21:16:00.000Z');
  expect((await gradeStep(env, on('2026-12-08'))).items).toBe(0);
  await gradeStep(env, on('2026-12-09'));
  await gradeStep(env, on('2026-12-10')); // the 9th was only ever stored half way
  expect(await short()).toEqual(['C/USD 1 399 wrong']);
  await bar('C/USD', '2026-12-09', '104', '104', '2026-12-10T00:10:00.000Z');
  await gradeStep(env, on('2026-12-10'));
  expect(await short()).toEqual(['C/USD 1 399 wrong', 'C/USD 2 400 right']);
});

test('nothing dated or fetched after the run is read', async () => {
  await member('A'); await call('A', 'buy');
  await bar('A', '2026-12-08', '100', '100'); await bar('A', '2026-12-08', '100', '500', '2026-12-08T21:20:00.001Z'); await bar('A', '2026-12-09', '100', '500', '2026-12-08T21:16:00.000Z');
  await gradeStep(env, on('2026-12-08'));
  expect(await short()).toEqual(['A 1 0 wrong']);
});

test('a missing day is noted, and no later day stands in for it', async () => {
  await member('A'); await member('B'); await call('A', 'buy'); await call('B', 'buy');
  await closes('A', 101, null, 103, 104, 105); await closes('B', 100, 100, 100, 100, 100);
  expect(await gradeStep(env, on('2026-12-14'))).toMatchObject({ items: 2, dropped: 1, note: 'prices missing or unreadable: A' });
  expect(await short()).toEqual(['A 1 100 wrong', 'B 5 0 wrong final']);
  await bar('A', '2026-12-09', '100', '102', '2026-12-15T09:00:00.000Z'); // it came later
  expect(await gradeStep(env, on('2026-12-15'))).toMatchObject({ items: 1, dropped: 0 });
  expect(await short()).toEqual(['A 1 100 wrong', 'A 5 500 right final', 'B 5 0 wrong final']);
});

test('a hole shows when only one name is due, and when every due name has it', async () => {
  await member('A'); await member('B'); await member('QUIET'); await closes('QUIET', 1, 1, 1, 1, 1); // a member with nothing due
  await call('A', 'buy'); await closes('A', 101, 102, null, 104, 105);
  expect(await gradeStep(env, on('2026-12-14'))).toMatchObject({ items: 1, note: 'prices missing or unreadable: A' });
  await call('B', 'buy'); await check('B', 'technicals', '+'); await closes('B', 101, 102, null, 104, 105);
  await bar('A', '2026-12-15', '100', '106'); await bar('B', '2026-12-15', '100', '106');
  expect(await gradeStep(env, on('2026-12-15'))).toMatchObject({ dropped: 2 });
  expect(await short()).toEqual(['A 2 200 right', 'B 2 200 right']); // the sixth day never becomes the fifth
});

test('an evening on which no price came at all is a hole too: the run\'s own calendar knows the session', async () => {
  await member('A'); await call('A', 'buy'); await closes('A', 101, null, 103);
  await evening('2026-12-09');
  expect(await gradeStep(env, on('2026-12-10'))).toMatchObject({ note: 'prices missing or unreadable: A' });
  expect(await short()).toEqual(['A 1 100 wrong']);
  expect(await gradeStep(env, on('2026-12-11'))).toMatchObject({ dropped: 1 }); // nor did one come tonight
});

test('a coin\'s hole is any UTC day without a price', async () => {
  await member('C/USD', 'crypto'); await call('C/USD', 'buy');
  for (const day of ['08', '10', '11', '12', '13']) await bar('C/USD', `2026-12-${day}`, '100', '104', '2026-12-14T00:10:00.000Z');
  expect(await gradeStep(env, on('2026-12-14'))).toMatchObject({ items: 1, note: 'prices missing or unreadable: C/USD' });
  expect(await short()).toEqual(['C/USD 1 400 right']);
});

test('a price that cannot be read, or a name that was never in the universe, costs that name its grade and no other', async () => {
  await member('A'); await member('BAD');
  await call('A', 'buy'); await call('BAD', 'buy'); await call('GHOST', 'hold');
  await closes('A', 102); await bar('BAD', '2026-12-08', 'n/a', '1');
  expect(await gradeStep(env, on('2026-12-08'))).toMatchObject({ items: 1, dropped: 2, note: 'prices missing or unreadable: BAD, GHOST' });
});

test('a call that became an order is graded from what was paid; one that did not, from the open (SCR-014)', async () => {
  const orders = [['FILLED', 'filled', '101'], ['PART', 'expired', '101'], ['NONE', 'expired', null], ['OPEN', 'partially_filled', '101']] as const;
  for (const [s, status, price] of orders) { await member(s); await filled(await call(s, 'buy'), s, 'buy', status, price); await closes(s, 102.5); }
  await member('SKIPPED'); await call('SKIPPED', 'buy'); await closes('SKIPPED', 102.5);
  await gradeStep(env, on('2026-12-08'));
  expect((await grades()).map(g => [g.symbol, g.ref, g.grade])).toEqual([['FILLED', '101', 'wrong'], ['NONE', '100', 'right'], ['OPEN', '100', 'right'], ['PART', '101', 'wrong'], ['SKIPPED', '100', 'right']]);
});

test('skipped, expired and blocked ones are graded as if nothing had been proposed: from the open, to the same day and by the same rule (SCR-014)', async () => {
  for (const [s, status] of [['NONE', null], ['SKIP', 'skipped'], ['LAPSE', 'expired'], ['BLOCK', 'blocked']] as const) {
    await member(s); const id = await call(s, 'buy'); await closes(s, 101, 102, 103, 97, 104);
    if (status === null) continue;
    await env.DB.prepare("INSERT INTO proposals (id, run_id, account_id, call_id, symbol, side, qty, order_type, reference_price, initial_status, mode, created_at) VALUES (?1 || ':p', (SELECT run_id FROM calls WHERE id = ?1), ?2, ?1, ?3, 'buy', '1', 'limit', '90', ?4, 'paper', 't')").bind(id, account, s, status === 'blocked' ? 'blocked' : 'awaiting_approval').run();
    if (status !== 'blocked') await env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?1 || ':e', ?1 || ':p', ?2, 't')").bind(id, status).run();
  }
  for (const day of NEXT) expect((await gradeStep(env, on(day))).items).toBe(4);
  const all = await grades(), of = (s: string): unknown[] => all.filter(g => g.symbol === s).map(g => ({ ...g, symbol: '' }));
  expect(of('NONE').map(g => [(g as { days: number }).days, (g as { grade: string }).grade, (g as { final: number }).final])).toEqual([[1, 'wrong', 0], [2, 'right', 0], [3, 'right', 0], [4, 'wrong', 0], [5, 'right', 1]]);
  for (const s of ['SKIP', 'LAPSE', 'BLOCK']) expect(of(s), s).toEqual(of('NONE'));
});

test('a split since the fill moves the fill with the prices', async () => {
  await member('A'); await filled(await call('A', 'buy'), 'A', 'buy', 'filled', '101');
  await bar('A', '2026-12-08', '100', '102');
  await bar('A', '2026-12-08', '50', '51', '2026-12-09T21:15:00.000Z'); await bar('A', '2026-12-09', '51', '52'); // two for one on the 9th
  await gradeStep(env, on('2026-12-09'));
  expect((await grades()).map(g => [g.ref, g.mark, g.move, g.grade])).toEqual([['50.5', '52', 297, 'right']]);
});

test('a listed split in the middle of a holding gives the grade there would have been without it; a real fall of half stays a fall', async () => {
  const path = [101, 102, 103, 104, 105], fetched = '2026-12-10T21:15:00.000Z';
  for (const s of ['NONE', 'SPLIT', 'FALL']) { await member(s); await filled(await call(s, 'buy'), s, 'buy', 'filled', '100.5'); await check(s, 'technicals', '+'); }
  await closes('NONE', ...path);
  // Two for one on the 10th. The first two days are fetched again, at half the price, as the run does for a listed split.
  await closes('SPLIT', 101, 102);
  for (const [k, c] of path.entries()) await bar('SPLIT', NEXT[k]!, '50', String(c / 2), k < 2 ? fetched : undefined);
  await closes('FALL', 101, 102, 51.5, 52, 52.5); // the same prices, and no split to explain them
  for (const day of NEXT) await gradeStep(env, on(day));
  const of = async (symbol: string) => (await grades()).filter(g => g.symbol === symbol).map(g => [g.kind, g.days, g.move, g.grade, g.final]);
  expect(await of('SPLIT')).toEqual(await of('NONE'));
  expect((await of('SPLIT')).filter(g => g[4])).toEqual([['call', 5, 448, 'right', 1], ['check', 5, 500, 'right', 1]]);
  expect((await of('FALL')).filter(g => g[4])).toEqual([['call', 5, -4776, 'wrong', 1], ['check', 5, -4750, 'wrong', 1]]);
});

const LAST = '2027-01-06', LATE = '2027-01-07'; // thirty days after the call, and one more
test('bought, 40% down the next day, then no more prices: let go after thirty days, and counted as wrong', async () => {
  await member('A'); await filled(await call('A', 'buy'), 'A', 'buy', 'filled', '100'); await check('A', 'technicals', '-'); await closes('A', 60);
  await gradeStep(env, on('2026-12-08'));
  expect((await gradeStep(env, on(LAST))).note).toBe('prices missing or unreadable: A');
  expect(await short()).toEqual(['A 1 -4000 wrong']);
  expect(await gradeStep(env, on(LATE))).toEqual({ items: 2, dropped: 0, costMicroUsd: 0, note: 'let go without all their prices: 2' });
  expect(await short()).toEqual(['A 1 -4000 wrong', 'A 1 -4000 wrong final', 'A 1 -4000 right final']); // the check said it would fall
  expect(await gradeStep(env, on('2027-01-08'))).toMatchObject({ items: 0, note: null });
});

test('what never had a price is wrong, whatever it said; the last grade stands also when its prices can no longer be read', async () => {
  for (const [s, action] of [['NONE', 'hold'], ['GOOD', 'buy']] as const) { await member(s); await call(s, action); }
  await check('NONE', 'sentiment', '='); await closes('GOOD', 105); await call('GHOST', 'hold'); // GHOST was never in the universe
  await gradeStep(env, on('2026-12-08'));
  await bar('GOOD', '2026-12-09', '105', '106'); await gradeStep(env, on('2026-12-09'));
  await bar('GOOD', '2026-12-08', 'n/a', '1', '2026-12-20T00:00:00.000Z');
  expect((await gradeStep(env, on(LATE))).note).toBe('let go without all their prices: 3'); // and GHOST is named no more
  expect(await short()).toEqual(['GOOD 1 500 right', 'GOOD 2 600 right', 'GOOD 2 600 right final', 'NONE 0 0 wrong final', 'NONE 0 0 wrong final']);
});

test('a run that comes late still lets go, and a call with all its prices is graded as ever', async () => {
  await member('A'); await member('B'); await call('A', 'buy'); await call('B', 'buy');
  await closes('B', 100, 100, 100, 100, 103);
  expect((await gradeStep(env, on('2027-02-15'))).note).toBe('let go without all their prices: 1');
  expect(await short()).toEqual(['A 0 0 wrong final', 'B 5 300 right final']);
});

test('the price for the day of the fill is stored a day late, and the call is graded all the same', async () => {
  await member('A'); await filled(await call('A', 'buy'), 'A', 'buy', 'filled', '101');
  await closes('A', null, 100, 100, 100, 103);
  await bar('A', '2026-12-08', '100', '100', '2026-12-09T21:16:00.000Z');
  await gradeStep(env, on('2026-12-14'));
  expect((await grades()).map(g => [g.ref, g.move, g.final])).toEqual([['101', 198, 1]]);
});

test('the first price comes an evening late, with a split in it: the fill has the same split; a listed one that does not fit is not graded', async () => {
  const late = '2026-12-09T21:16:00.000Z';
  for (const s of ['LATE', 'ODD']) { await member(s); await filled(await call(s, 'buy'), s, 'buy', 'filled', '100'); }
  // Two for one on the 9th: both names' prices are half from the first row on.
  for (const s of ['LATE', 'ODD']) { await bar(s, '2026-12-08', '50', '51', late); for (const day of NEXT.slice(1)) await bar(s, day, '51', '52'); }
  await env.DB.prepare("INSERT INTO listed_splits (id, symbol, kind, ex_date, new_rate, old_rate, fetched_at) VALUES ('late', 'LATE', 'forward_split', '2026-12-09', '2', '1', '2026-12-09T21:10:00.000Z')").run();
  expect((await gradeStep(env, on('2026-12-14'))).note).toBe('prices missing or unreadable: ODD'); // nothing lists its split
  expect((await grades()).map(g => [g.symbol, g.ref, g.mark, g.move, g.final])).toEqual([['LATE', '50', '52', 400, 1]]);
});

test('only a split after the day of the fill, and in the prices when they were first heard, moves the fill; what is within a tenth of the day fits', async () => {
  const split = (symbol: string, day: string, at: string): Promise<unknown> => env.DB.prepare("INSERT INTO listed_splits (id, symbol, kind, ex_date, new_rate, old_rate, fetched_at) VALUES (?1, ?1, 'forward_split', ?2, '2', '1', ?3)").bind(symbol, day, at).run();
  const late = '2026-12-09T21:16:00.000Z';
  // On the day of the fill itself, the fill was already at the new price. After the price was heard, the split is not in that price.
  for (const [s, paid] of [['SAME', '50'], ['AFTER', '50'], ['LOW', '45'], ['TOO', '44.9']] as const) {
    await member(s); await filled(await call(s, 'buy'), s, 'buy', 'filled', paid);
    await bar(s, '2026-12-08', '50', '50', late); for (const day of NEXT.slice(1)) await bar(s, day, '50', '52');
  }
  await split('SAME', '2026-12-08', '2026-12-08T21:10:00.000Z');
  // The day is fetched again at half the price once the split of the 10th is there.
  await split('AFTER', '2026-12-10', '2026-12-10T21:10:00.000Z');
  for (const day of NEXT) await bar('AFTER', day, '25', '26', '2026-12-14T21:17:00.000Z');
  expect((await gradeStep(env, on('2026-12-14'))).note).toBe('prices missing or unreadable: TOO');
  expect((await grades()).map(g => [g.symbol, g.ref, g.mark, g.move, g.final])).toEqual([['AFTER', '25', '26', 400, 1], ['LOW', '45', '52', 1556, 1], ['SAME', '50', '52', 400, 1]]);
});
