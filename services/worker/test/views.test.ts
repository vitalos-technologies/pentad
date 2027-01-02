// Migration 0004 on D1: the newest event decides, and a corrected news item is a new row.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { appendOnce } from '../src/storage/journal.ts';
import { cameFrom } from './helpers.ts';
import { sayYes, willing } from './passkeys.ts';

const T = (minute: number): string => `2026-12-29T10:0${minute}:00Z`;

const event = (table: string, id: string, owner: string, status: string, minute: number): Promise<boolean> =>
  appendOnce(env.DB, table, { id, [table === 'order_events' ? 'order_id' : 'proposal_id']: owner, status, created_at: T(minute) });

const propose = async (id: string, over: Partial<{ account_id: string; symbol: string; initial_status: string; side: string; qty: string }> = {}): Promise<boolean> => {
  const its = { account: over.account_id ?? 'a', symbol: over.symbol ?? 'NOVA', action: over.side ?? 'buy' };
  await cameFrom(env.DB, `run-${id}`, its.account, { id: `call-${id}`, ...its });
  return appendOnce(env.DB, 'proposals', { id, run_id: `run-${id}`, account_id: 'a', call_id: `call-${id}`, symbol: 'NOVA', side: 'buy', qty: '1', order_type: 'limit', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', created_at: T(0), ...over });
};

test('a proposal: its first status, then the event written last; an end stands, and only `closed` follows it', async () => {
  await propose('p1');
  const status = (): Promise<unknown> => env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'p1'").first('status');
  expect(await status()).toBe('awaiting_approval');
  await event('proposal_events', 'pe1', 'p1', 'approved', 3);
  await event('proposal_events', 'pe2', 'p1', 'failed_recheck', 1); // written later, with an earlier time
  expect(await status()).toBe('failed_recheck');
  await event('proposal_events', 'pe2b', 'p1', 'approved', 3);
  await sayYes(env.DB, 'p1', T(4));
  await event('proposal_events', 'pe3', 'p1', 'confirmed', 4);
  await event('proposal_events', 'pe4', 'p1', 'approved', 5);
  await event('proposal_events', 'other', 'p2', 'skipped', 6);
  expect(await status()).toBe('confirmed');
  await event('proposal_events', 'pe5', 'p1', 'closed', 7);
  expect(await status()).toBe('closed');
});

test('a proposal ends once: confirmed, skipped and expired shut each other out', async () => {
  await propose('p9');
  await event('proposal_events', 'e1', 'p9', 'skipped', 1);
  for (const status of ['confirmed', 'skipped', 'expired']) await expect(event('proposal_events', `e-${status}`, 'p9', status, 2)).rejects.toThrow('journal is immutable: proposal_events');
  expect(await event('proposal_events', 'e1', 'p9', 'skipped', 3)).toBe(false);
});

const approved = async (id: string, over: Parameters<typeof propose>[1] = {}): Promise<void> => { await propose(id, over); await event('proposal_events', `ok-${id}`, id, 'approved', 1); await sayYes(env.DB, id, T(1)); await event('proposal_events', `yes-${id}`, id, 'confirmed', 1); };
const order = (id: string, purpose: string, proposal_id: string | null, over: { account_id?: string; symbol?: string; side?: string; qty?: string } = {}): Promise<boolean> =>
  appendOnce(env.DB, 'orders', { id, account_id: 'a', proposal_id, client_order_id: `c-${id}`, broker: 'fake', mode: 'paper', symbol: 'NOVA', side: purpose === 'entry' ? 'buy' : 'sell', purpose, order_type: 'limit', time_in_force: 'day', qty: '1', created_at: T(0), ...over });

test('a proposal sends one order; stops and orders from elsewhere are not counted', async () => {
  await approved('p5');
  await order('one', 'entry', 'p5');
  await expect(order('two', 'entry', 'p5')).rejects.toThrow('journal is immutable: orders');
  expect([await order('s1', 'stop', 'p5'), await order('s2', 'stop', 'p5'), await order('x1', 'external', null), await order('x2', 'stop', null)]).toEqual([true, true, true, true]);
});

const REFUSED = 'order refused: no confirmed proposal', NO_YES = 'confirmation refused';

test('RSK-002: the database refuses an order nobody approved', async () => {
  for (const [purpose, side] of [['entry', 'buy'], ['exit', 'sell']] as const) {
    const named = (id: string): string => `${purpose}-${id}`;
    await approved(named('ok'), { side });
    await propose(named('unconfirmed'), { side });
    await propose(named('blocked'), { side, initial_status: 'blocked' });
    await approved(named('ended'), { side });
    await event('proposal_events', named('closed'), named('ended'), 'closed', 2);
    for (const [n, proposal, over] of [[1, null], [2, null], [3, 'unconfirmed'], [4, 'blocked'], [5, 'missing'], [6, 'ended'], [7, 'ok', { account_id: 'b' }], [8, 'ok', { symbol: 'MERI' }]] as [number, string | null, { account_id?: string; symbol?: string }?][]) {
      await expect(order(`bad-${purpose}-${n}`, purpose, proposal && named(proposal), over), `${purpose} ${n}`).rejects.toThrow(REFUSED);
    }
    expect(await order(named('good'), purpose, named('ok'))).toBe(true);
  }
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE id LIKE 'bad-%'").first('n')).toBe(0);
});

test('RSK-002: the side fits the purpose and the proposal; an order from Alpaca\'s own app can be either', async () => {
  await approved('to-buy');
  await approved('to-sell', { side: 'sell' });
  const SIDE = 'order refused';
  await expect(order('w1', 'entry', 'to-buy', { side: 'sell' })).rejects.toThrow(SIDE);
  await expect(order('w2', 'entry', 'to-sell')).rejects.toThrow(SIDE);
  await expect(order('w3', 'entry', 'to-sell', { side: 'sell' })).rejects.toThrow(SIDE);
  await expect(order('w4', 'exit', 'to-sell', { side: 'buy' })).rejects.toThrow(SIDE);
  await expect(order('w5', 'exit', 'to-buy')).rejects.toThrow(SIDE);
  await expect(order('w6', 'exit', 'to-buy', { side: 'buy' })).rejects.toThrow(SIDE);
  await expect(order('w7', 'stop', null, { side: 'buy' })).rejects.toThrow(SIDE);
  expect([await order('r1', 'entry', 'to-buy'), await order('r2', 'exit', 'to-sell'), await order('r3', 'stop', 'to-buy'), await order('r4', 'external', null, { side: 'buy' }), await order('r5', 'external', null)]).toEqual([true, true, true, true, true]);
});

test('RSK-002: an order is for exactly the quantity that was proposed, to the letter', async () => {
  for (const [n, proposed, asked, fits] of [[1, '9.895', '9.895', true], [2, '9.895', '9.896', false], [3, '9.895', '10', false], [4, '10', '9.895', false], [5, '100', '20', false], [6, '20', '100', false], [7, '9.895', '9.8950', false], [8, '10', '1e1', false], [9, '5', '-5', false], [10, '10', 'abc', false], [11, '10', '10.0', false]] as const) {
    await approved(`q${n}`, { qty: proposed });
    const sent = order(`q-${n}`, 'entry', `q${n}`, { qty: asked });
    if (fits) expect(await sent, asked).toBe(true);
    // What is no quantity at all is refused by migration 0008 too, and SQLite does not promise which of the two speaks.
    else await expect(sent, asked).rejects.toThrow(['1e1', '-5', 'abc'].includes(asked) ? /order refused|quantity refused: orders/ : 'order refused');
  }
});

test('RSK-002: after a failed check a proposal needs a new approval before it can be confirmed', async () => {
  for (const last of ['failed_recheck', 'blocked']) {
    await propose(`again-${last}`);
    await event('proposal_events', `1-${last}`, `again-${last}`, 'approved', 1);
    await event('proposal_events', `2-${last}`, `again-${last}`, last, 2);
    await expect(event('proposal_events', `3-${last}`, `again-${last}`, 'confirmed', 3)).rejects.toThrow(NO_YES);
    await event('proposal_events', `4-${last}`, `again-${last}`, 'approved', 4);
    await sayYes(env.DB, `again-${last}`, T(5));
    expect(await event('proposal_events', `5-${last}`, `again-${last}`, 'confirmed', 5)).toBe(true);
  }
});

test('what was filled is never lost: `filled` stands above a later end, and a part fill keeps its quantity', async () => {
  const say = (id: string, owner: string, status: string, filled_qty: string | null = null, avg_fill_price: string | null = null): Promise<boolean> => appendOnce(env.DB, 'order_events', { id, order_id: owner, status, filled_qty, avg_fill_price, created_at: T(1) });
  const now = (id: string): Promise<unknown> => env.DB.prepare('SELECT status, filled_qty, avg_fill_price FROM v_order_status WHERE order_id = ?').bind(id).first();
  for (const id of ['full', 'part', 'none']) { await approved(`f-${id}`); await order(id, 'entry', `f-${id}`); }
  await say('f1', 'full', 'filled', '10', '414');
  for (const end of ['cancelled', 'rejected', 'expired']) { await say(`f-${end}`, 'full', end); expect(await now('full')).toEqual({ status: 'filled', filled_qty: '10', avg_fill_price: '414' }); }
  await say('p1', 'part', 'partially_filled', '3', '413');
  await say('p2', 'part', 'partially_filled', '4', '413.5');
  await say('p3', 'part', 'cancelled');
  expect(await now('part')).toEqual({ status: 'cancelled', filled_qty: '4', avg_fill_price: '413.5' });
  await say('n1', 'none', 'cancelled');
  expect(await now('none')).toEqual({ status: 'cancelled', filled_qty: null, avg_fill_price: null });
});

test('RSK-002: a proposal that is blocked, closed or missing cannot be confirmed', async () => {
  await propose('b1', { initial_status: 'blocked' });
  await propose('c1');
  await event('proposal_events', 'c1-closed', 'c1', 'closed', 1);
  for (const id of ['b1', 'c1', 'nowhere']) await expect(event('proposal_events', `yes-${id}`, id, 'confirmed', 2), id).rejects.toThrow(NO_YES);
});

test('a yes and its order go in together, in one batch; without the yes the whole batch is refused', async () => {
  const yes = (id: string): D1PreparedStatement => env.DB.prepare("INSERT INTO proposal_events (id, proposal_id, status, created_at) VALUES (?, ?, 'confirmed', ?)").bind(`yes-${id}`, id, T(1));
  const buy = (id: string): D1PreparedStatement => env.DB.prepare("INSERT INTO orders (id, account_id, proposal_id, client_order_id, broker, mode, symbol, side, purpose, order_type, time_in_force, qty, created_at) VALUES (?1, 'a', ?1, ?1, 'fake', 'paper', 'NOVA', 'buy', 'entry', 'limit', 'day', '1', ?2)").bind(id, T(1));
  for (const id of ['both', 'backwards']) { await propose(id); await event('proposal_events', `ok-${id}`, id, 'approved', 1); await sayYes(env.DB, id, T(1)); }
  await env.DB.batch([yes('both'), buy('both')]);
  expect(await env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'both'").first('status')).toBe('confirmed');
  await expect(env.DB.batch([buy('backwards'), yes('backwards')])).rejects.toThrow(REFUSED);
  expect(await env.DB.prepare("SELECT status FROM v_proposal_status WHERE proposal_id = 'backwards'").first('status')).toBe('approved');
});

test('an order has no status until the broker is heard from; then the event written last, and an end stands', async () => {
  await approved('p6');
  await order('o1', 'entry', 'p6');
  const status = (): Promise<unknown> => env.DB.prepare("SELECT status FROM v_order_status WHERE order_id = 'o1'").first('status');
  expect(await status()).toBeNull();
  await event('order_events', 'z', 'o1', 'accepted', 1);
  await event('order_events', 'b', 'o1', 'queued', 1);
  expect(await status()).toBe('queued');
  await event('order_events', 'c', 'o1', 'filled', 2);
  await event('order_events', 'd', 'o1', 'queued', 3);
  expect(await status()).toBe('filled');
});

test('RSK-002: past the code: an order on any other terms than its proposal\'s is refused', async () => {
  const terms = { qty: '9.895', limit_price: '414', stop_price: '379.6', max_cost_cents: 409_653, mode: 'paper' };
  const others = [{ limit_price: '415' }, { limit_price: '414.0' }, { limit_price: null }, { stop_price: '1' }, { stop_price: null }, { max_cost_cents: 409_654 }, { max_cost_cents: null }, { mode: 'live' }, { order_type: 'market' }];
  const sent = (id: string, over: object): Promise<boolean> => order(id, 'entry', 'terms', { ...terms, ...over });
  await approved('terms', terms);
  for (const over of others) await expect(sent(`t-${JSON.stringify(over)}`, over), JSON.stringify(over)).rejects.toThrow('order refused: not on the terms of its proposal');
  expect(await sent('t-right', {})).toBe(true);
});

test('RSK-002: past the code: a proposal nobody approved, or whose approval is not the last word, cannot be confirmed', async () => {
  await propose('n1');
  await expect(event('proposal_events', 'n1-yes', 'n1', 'confirmed', 1)).rejects.toThrow(NO_YES);
  await event('proposal_events', 'n1-ok', 'n1', 'approved', 1);
  await event('proposal_events', 'n1-back', 'n1', 'awaiting_approval', 2);
  await expect(event('proposal_events', 'n1-yes', 'n1', 'confirmed', 3)).rejects.toThrow(NO_YES);
});

/** The rows a passkey's proof leaves behind. */
const proof = async (account: string, about: Parameters<ReturnType<typeof willing>>[1], at = T(1)): Promise<string> => {
  const given = await willing(env.DB)(account, about, at);
  if ('refused' in given) throw new Error(given.refused);
  const use = given.use(at);
  await appendOnce(env.DB, 'passkey_uses', use);
  return use.challenge_id;
};
const turn = (id: string, account_id: string, state: string, minute: number): Promise<boolean> => appendOnce(env.DB, 'switch_events', { id, account_id, state, cause: 'owner', created_at: T(minute) });

test('RSK-023: past the code: trading resumes only with a used proof for the stop in force', async () => {
  const NO = 'resume refused';
  await expect(turn('r0', 'r', 'off', 1)).rejects.toThrow(NO);
  await turn('r1', 'r', 'on', 1);
  await expect(turn('r2', 'r', 'off', 2)).rejects.toThrow(NO);
  await proof('r', { purpose: 'confirm', subject: 'r1', termsHash: 'h' });
  await proof('q', { purpose: 'resume', subject: 'r1' });
  await appendOnce(env.DB, 'passkey_challenges', { id: 'not-used', account_id: 'r', purpose: 'resume', subject_id: 'r1', terms_hash: null, mode: 'paper', host: 'h', generation: 1, expires_at: T(9), created_at: T(1) });
  await expect(turn('r2', 'r', 'off', 2)).rejects.toThrow(NO);
  await proof('r', { purpose: 'resume', subject: 'r1' });
  await turn('r3', 'r', 'on', 3); // a newer stop
  await expect(turn('r4', 'r', 'off', 4)).rejects.toThrow(NO);
  await proof('r', { purpose: 'resume', subject: 'r3' });
  expect(await turn('r5', 'r', 'off', 5)).toBe(true);
  await expect(turn('r6', 'r', 'off', 6)).rejects.toThrow(NO); // once: the newest event is no stop any more
});

test('SEC-015: past the code: a use of a passkey is only ever a true one', async () => {
  const key = (id: string, over: object = {}): Promise<boolean> => appendOnce(env.DB, 'passkeys', { id, account_id: `u-${id}`, host: 'h', public_key: 'k', name: 'n', generation: 1, created_at: T(1), ...over });
  const asked = (id: string, over: object = {}): Promise<boolean> => appendOnce(env.DB, 'passkey_challenges', { id, account_id: 'u-k1', purpose: 'add', mode: 'paper', host: 'h', generation: 1, expires_at: T(5), created_at: T(1), ...over });
  const use = (challenge_id: string, passkey_id = 'k1', minute = 5): Promise<boolean> => appendOnce(env.DB, 'passkey_uses', { id: `u-${challenge_id}`, challenge_id, passkey_id, sign_count: 0, created_at: T(minute) });
  await key('k1');
  await key('gone', { account_id: 'u-gone' });
  await asked('for-gone', { account_id: 'u-gone' });
  await appendOnce(env.DB, 'passkey_removals', { id: 'x', passkey_id: 'gone', created_at: T(2) });
  await asked('ok');
  await asked('other-account', { account_id: 'u-else' });
  await asked('other-host', { host: 'g' });
  await asked('older', { generation: 2 });
  await asked('later');
  const NO = 'proof refused';
  for (const [challenge, passkey, minute] of [['never-asked', 'k1', 2], ['ok', 'nobody', 2], ['ok', 'gone', 2], ['for-gone', 'gone', 2], ['other-account', 'k1', 2], ['other-host', 'k1', 2], ['older', 'k1', 2], ['later', 'k1', 6]] as const) {
    await expect(use(challenge, passkey, minute), `${challenge} ${passkey}`).rejects.toThrow(NO);
  }
  expect(await use('ok')).toBe(true); // to the last moment
  // The questions that came later than the table of 0007 are held the same way.
  await appendOnce(env.DB, 'passkey_questions', { id: 'accept', account_id: 'u-k1', purpose: 'accept', terms_hash: 'h', mode: 'paper', host: 'h', generation: 1, expires_at: T(5), created_at: T(1) });
  await expect(use('accept', 'k1', 6)).rejects.toThrow(NO);
  expect(await use('accept')).toBe(true);
});

test('SEC-014: past the code: a second passkey only with a proof for adding one, in the same write', async () => {
  const about = { add: await proof('two', { purpose: 'add' }, T(2)), resume: await proof('two', { purpose: 'resume', subject: 's' }, T(2)), other: await proof('three', { purpose: 'add' }, T(2)) };
  const second = (via: string | null, over: object = {}): Promise<boolean> => appendOnce(env.DB, 'passkeys', { id: `second-${via}`, account_id: 'two', host: 'h', public_key: 'k', name: 'n', via, generation: 1, created_at: T(2), ...over });
  await expect(second(null)).rejects.toThrow('has had one');
  for (const via of ['made-up', about.resume, about.other]) await expect(second(via), via).rejects.toThrow('no proof for adding one');
  for (const over of [{ host: 'g' }, { generation: 2 }, { created_at: T(3) }]) await expect(second(about.add, over), JSON.stringify(over)).rejects.toThrow('no proof for adding one');
  expect(await second(about.add)).toBe(true);
  await expect(second(about.add, { id: 'third' })).rejects.toThrow('journal is immutable: passkeys');
});

test('SEC-015: past the code: a reset takes the code in force, and lets one passkey in between 24 and 48 hours later', async () => {
  const add = (table: string, row: Parameters<typeof appendOnce>[2]): Promise<boolean> => appendOnce(env.DB, table, row);
  const START = Date.parse('2026-12-29T10:00:00Z'), at = (seconds: number): string => new Date(START + seconds * 1_000).toISOString(), DAY = 86_400, NO = 'no proof for adding one', NOT_IN_FORCE = 'not the recovery code in force';
  const code = async (id: string, account_id: string, typed = true, generation = 1): Promise<void> => { await add('passkey_codes', { id, account_id, code_hash: `h-${id}`, generation, created_at: at(0) }); if (typed) await add('passkey_codes_typed', { id: `t-${id}`, code_id: id, created_at: at(0) }); };
  const reset = (id: string, code_id: string, account_id = 'rs', generation = 1): Promise<boolean> => add('passkey_resets', { id, account_id, code_id, generation, created_at: at(0) });
  const key = (via: string, seconds: number, over: object = {}): Promise<boolean> => add('passkeys', { id: `by-${via}-${seconds}`, account_id: 'rs', host: 'h', public_key: 'k', name: 'n', via, generation: 1, created_at: at(seconds), ...over });
  await add('passkeys', { id: 'lost', account_id: 'rs', host: 'h', public_key: 'k', name: 'n', generation: 1, created_at: at(0) });
  await code('first', 'rs');
  await code('second', 'rs');
  await code('never-typed', 'rs', false);
  await code('theirs', 'someone');
  for (const id of ['first', 'never-typed', 'theirs', 'made-up']) await expect(reset(`x-${id}`, id), id).rejects.toThrow(NOT_IN_FORCE);
  await expect(reset('x-old', 'second', 'rs', 2)).rejects.toThrow(NOT_IN_FORCE);
  await reset('cancelled', 'second');
  await add('passkey_reset_cancels', { id: 'c', reset_id: 'cancelled', created_at: at(60) });
  await reset('open', 'second'); // the same code, after a cancelled one
  await expect(key('cancelled', DAY)).rejects.toThrow(NO);
  for (const seconds of [0, DAY - 1, 2 * DAY + 1]) await expect(key('open', seconds), String(seconds)).rejects.toThrow(NO);
  for (const over of [{ account_id: 'someone' }, { generation: 2 }]) await expect(key('open', DAY, over), JSON.stringify(over)).rejects.toThrow(NO);
  // Started with the paper that counted then, and never cancelled: a newer code typed back since shuts it.
  await add('passkeys', { id: 'lost-2', account_id: 'rs2', host: 'h', public_key: 'k', name: 'n', generation: 1, created_at: at(0) });
  await code('old-paper', 'rs2');
  await reset('with-old', 'old-paper', 'rs2');
  await code('waiting', 'rs2', false);
  await code('new-paper', 'rs2');
  await expect(key('with-old', DAY, { account_id: 'rs2' })).rejects.toThrow(NO);
  await reset('with-new', 'new-paper', 'rs2');
  await code('only-shown', 'rs2', false); // made and not typed back: the one before it still counts
  expect(await key('with-new', DAY, { account_id: 'rs2' })).toBe(true);
  await reset('late', 'second');
  expect([await key('late', 2 * DAY), await reset('x', 'second').catch((e: unknown) => String(e))]).toEqual([true, expect.stringContaining(NOT_IN_FORCE)]); // used up now
  await expect(key('open', DAY)).rejects.toThrow(NO); // asked for before that, with the same code
});

test('RSK-003: past the code: a yes to an order takes a used proof for that very proposal, in the same write', async () => {
  const NO = 'no passkey proof for this proposal';
  for (const id of ['y1', 'y2']) { await propose(id); await event('proposal_events', `ok-${id}`, id, 'approved', 1); }
  const yes = (id: string, minute = 2): Promise<boolean> => event('proposal_events', `yes-${id}`, id, 'confirmed', minute);
  await expect(yes('y1')).rejects.toThrow(NO);
  await sayYes(env.DB, 'y2', T(2));
  await proof('a', { purpose: 'resume', subject: 'y1' }, T(2));
  await proof('somebody', { purpose: 'confirm', subject: 'y1', termsHash: 'h' }, T(2));
  await sayYes(env.DB, 'y1', T(1)); // used up by an earlier decision, which a check may have blocked
  await expect(yes('y1')).rejects.toThrow(NO);
  await sayYes(env.DB, 'y1', T(2));
  expect(await yes('y1')).toBe(true);
});

test('DBS-005: a run: the event written last, whatever its time; it began with its first event; one without events has no row', async () => {
  const at = (id: string, run: string, status: string, minute: number): Promise<boolean> => appendOnce(env.DB, 'run_events', { id, run_id: run, status, note: id, created_at: T(minute) });
  const now = (run: string): Promise<unknown> => env.DB.prepare('SELECT status, note, started, since FROM v_run_status WHERE run_id = ?').bind(run).first();
  expect(await now('view-1')).toBeNull();
  await at('vr1', 'view-1', 'scheduled', 1);
  await at('vr2', 'view-1', 'running', 2);
  expect(await now('view-1')).toEqual({ status: 'running', note: 'vr2', started: T(1), since: T(2) });
  await at('vr3', 'view-1', 'complete', 0); // written later, with an earlier time
  expect(await now('view-1')).toEqual({ status: 'complete', note: 'vr3', started: T(0), since: T(0) });
  await at('vr4', 'view-2', 'running', 3);
  expect(await now('view-1')).toMatchObject({ status: 'complete' });
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM v_run_status WHERE run_id LIKE 'view-%'").first('n')).toBe(2); // one row a run
});

test('DBS-005: only what writes the events of a run, and what seals them, reads them itself', () => {
  const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
  expect(Object.keys(files).length).toBeGreaterThan(50);
  expect(Object.entries(files).filter(([, code]) => /\b(?:FROM|JOIN)\s+run_events\b/.test(code)).map(([name]) => name.replace('../src/', '')).sort()).toEqual(['run/end.ts', 'storage/manifest.ts']);
});

test('the switch is read for each account by itself, and an account that never used it has no row', async () => {
  await turn('v1', 'x', 'on', 1);
  await proof('x', { purpose: 'resume', subject: 'v1' });
  await turn('v2', 'x', 'off', 2);
  await turn('v3', 'y', 'on', 1);
  const { results } = await env.DB.prepare("SELECT account_id, state FROM v_switch_state WHERE account_id IN ('x', 'y', 'z') ORDER BY account_id").all();
  expect(results).toEqual([{ account_id: 'x', state: 'off' }, { account_id: 'y', state: 'on' }]);
});

test('a loss day is written once for an account and day', async () => {
  const day = { id: 'l1', account_id: 'a', london_date: '2026-12-29', breached_at: T(1), baseline_cents: 100, net_flows_cents: 0, value_cents: 98 };
  expect([await appendOnce(env.DB, 'loss_days', day), await appendOnce(env.DB, 'loss_days', day)]).toEqual([true, false]);
  await expect(appendOnce(env.DB, 'loss_days', { ...day, id: 'l2' })).rejects.toThrow('journal is immutable: loss_days');
});

test('a corrected news item is a second row; the same fetch twice is not', async () => {
  const add = (id: string, at: string): Promise<unknown> => env.DB.prepare("INSERT INTO news_items (id, provider, provider_id, headline, url, published_at, headline_key, fetched_at) VALUES (?, 'alpaca', '7', 'h', 'u', 't', 'k', ?)").bind(id, at).run();
  await add('n1', T(1));
  await add('n2', T(2));
  await expect(add('n3', T(2))).rejects.toThrow('UNIQUE');
});

test('a quantity is plain decimal text above zero, in a proposal, an order and a fill', async () => {
  const fill = (id: string, qty: string): Promise<boolean> => appendOnce(env.DB, 'fills', { id, order_id: 'o', broker_fill_id: `b-${id}`, qty, price: '1', amount_cents: 1, filled_at: T(0), created_at: T(0) });
  let n = 0;
  const all = (qty: string): (() => Promise<boolean>)[] => { n++; return [() => propose(`size-${n}`, { qty }), () => order(`size-${n}`, 'stop', null, { qty }), () => fill(`size-${n}`, qty)]; };
  for (const qty of ['1', '0.000000001', '9.895', '212.379', '100000', '10', '0.1']) for (const write of all(qty)) expect(await write(), qty).toBe(true);
  for (const qty of ['0', '0.0', '0.000000000', '-1', '+1', 'abc', '', ' ', ' 1', '1 ', '1e3', '1,5', '.5', '5.', '1.2.3', '0x1', 'NaN', '1.0000000001', '1a']) for (const [k, write] of all(qty).entries()) {
    await expect(write(), `"${qty}"`).rejects.toThrow(`quantity refused: ${['proposals', 'orders', 'fills'][k]}`);
  }
});

test('ADR-031: the database takes an order of the Owner\'s own only with its mark, for one thing that the Owner did, once, for that name and side, on paper; and one from a run only when that run and its call are there', async () => {
  const NO = 'where it comes from does not hold';
  const did = (id: string, over: Record<string, string> = {}): Promise<boolean> => appendOnce(env.DB, 'owner_actions', { id, account_id: 'own', action: 'sell_by_hand', subject_kind: 'asset', subject_id: 'NOVA', shown_json: null, created_at: T(0), ...over });
  let n = 0;
  const put = (from: string, over: Record<string, string | null> = {}): Promise<boolean> =>
    appendOnce(env.DB, 'proposals', { id: `own-${++n}`, run_id: from, account_id: 'own', call_id: from, symbol: 'NOVA', side: 'sell', qty: '1', order_type: 'market', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', origin: 'owner', created_at: T(0), ...over });
  await did('a1'); await did('a2', { subject_id: 'MERI' }); await did('a3', { account_id: 'you' }); await did('a4', { action: 'approve' }); await did('a5'); await cameFrom(env.DB, 'own-run', 'own', { id: 'own-call', symbol: 'NOVA', action: 'sell' });
  expect(await put('owner:a1')).toBe(true);
  expect(await put('owner:a1', { id: 'own-1' })).toBe(false); // the same row once more is there already, and no fault
  const run = { run_id: 'own-run', call_id: 'own-call' };
  for (const [what, over] of Object.entries({
    'used once': { run_id: 'owner:a1', call_id: 'owner:a1' }, 'another name': { run_id: 'owner:a2', call_id: 'owner:a2' }, 'another account': { run_id: 'owner:a3', call_id: 'owner:a3' }, 'another action': { run_id: 'owner:a4', call_id: 'owner:a4' }, 'nothing the Owner did': { run_id: 'owner:zz', call_id: 'owner:zz' },
    'a buy on the word of a sale': { side: 'buy' }, 'live': { mode: 'live' }, 'a practice': { mode: 'dry' }, 'another moment': { created_at: T(1) }, 'no mark': { origin: null }, 'another mark': { origin: 'Owner' }, 'capitals without a mark': { run_id: 'OWNER:a5', call_id: 'x', origin: null }, 'another call': { call_id: 'owner:a1' }, 'the mark on a run': run,
    'a run that is not there': { run_id: 'none', call_id: 'own-call', origin: null }, 'a run of another account': { ...run, account_id: 'you', origin: null }, 'the mark in the call alone': { ...run, call_id: 'owner:a5', origin: null },
  } satisfies Record<string, Record<string, string | null>>)) await expect(put('owner:a5', over), what).rejects.toThrow(NO);
  expect(await put('owner:a5')).toBe(true);
  await did('b1', { action: 'buy_by_hand' }); await did('b2', { action: 'buy_by_hand' });
  const purchase = { side: 'buy', order_type: 'limit', limit_price: '1', stop_price: '0.92' };
  await expect(put('owner:b1')).rejects.toThrow(NO); // a sale on the word of a buy
  expect(await put('owner:b1', purchase)).toBe(true);

  // An evening writes the proposal before its call; at the Owner's yes the call has to be there and say the same.
  const yes = async (over: Record<string, string>): Promise<boolean> => { await put('', { ...run, origin: null, ...over }); const id = `own-${n}`; await event('proposal_events', `${id}-a`, id, 'approved', 1); await sayYes(env.DB, id, T(2)); return event('proposal_events', `${id}-c`, id, 'confirmed', 2); };
  await cameFrom(env.DB, 'own-run', 'own', { id: 'call-buy', symbol: 'MERI' });
  await cameFrom(env.DB, 'other-run', 'own', { id: 'other-call', symbol: 'NOVA', action: 'sell' });
  for (const over of [{ call_id: 'none' }, { call_id: 'other-call' }, { call_id: 'call-buy' }, { call_id: 'call-buy', symbol: 'MERI' }]) await expect(yes(over), JSON.stringify(over)).rejects.toThrow('no call behind this proposal');
  expect(await yes({})).toBe(true);
  expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM proposals WHERE account_id = 'own' AND origin = 'owner'").first('n')).toBe(3);
});

test('ADR-036: an own order is approved and confirmed within ten minutes of being made, and every other lock holds for it as for one from a run', async () => {
  let n = 0;
  const own = async (made = T(0)): Promise<string> => {
    const id = `time-${++n}`;
    await appendOnce(env.DB, 'owner_actions', { id: `t${n}`, account_id: 'timed', action: 'sell_by_hand', subject_kind: 'asset', subject_id: 'NOVA', shown_json: null, created_at: made });
    await appendOnce(env.DB, 'proposals', { id, run_id: `owner:t${n}`, account_id: 'timed', call_id: `owner:t${n}`, symbol: 'NOVA', side: 'sell', qty: '1', order_type: 'market', reference_price: '1', initial_status: 'awaiting_approval', mode: 'paper', origin: 'owner', created_at: made });
    return id;
  };
  const at = (seconds: number): string => new Date(Date.parse(T(0)) + seconds * 1000).toISOString();
  const say = (id: string, status: string, seconds: number): Promise<boolean> => appendOnce(env.DB, 'proposal_events', { id: `${id}-${status}-${seconds}`, proposal_id: id, status, note: null, created_at: at(seconds) });
  const one = await own();
  expect(await say(one, 'approved', 0)).toBe(true);
  await expect(say(one, 'confirmed', 30)).rejects.toThrow('no passkey proof');
  await sayYes(env.DB, one, at(599));
  expect(await say(one, 'confirmed', 599)).toBe(true);
  const late = await own();
  for (const seconds of [601, 86_400, -60]) await expect(say(late, 'approved', seconds)).rejects.toThrow('lasts ten minutes');
  expect(await say(late, 'approved', 590)).toBe(true); // approving again gives no new ten minutes
  await sayYes(env.DB, late, at(700));
  await expect(say(late, 'confirmed', 700)).rejects.toThrow('lasts ten minutes');
  expect(await say(late, 'expired', 700)).toBe(true);
  // A time that can't be read is no time: neither the row's own nor the yes's.
  await expect(say(await own('2026-12-29Tlate'), 'approved', 1)).rejects.toThrow('lasts ten minutes');
  const unread = await own();
  await expect(appendOnce(env.DB, 'proposal_events', { id: `${unread}-later`, proposal_id: unread, status: 'approved', note: null, created_at: 'later' })).rejects.toThrow('lasts ten minutes');
});
