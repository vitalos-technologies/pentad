// Live prices: the way in, what reaches Alpaca, what reaches the page, and every way it ends (DAT-064, ADR-046).
import { env as bindings } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Hono } from 'hono';
import { Health } from '@pentad/shared/schemas';
import intelligence from '../../../config/intelligence.json';
import type { App, Env } from '../src/env.ts';
import { OPENING, alpaca } from '../src/live/dial.ts';
import { live } from '../src/live/route.ts';
import { ask, makeEnv, serveKeys } from './helpers.ts';
import { usageOf } from '../src/storage/raw.ts';
import { ENDS, LONGEST_MS, MOST, SILENT_MS, askedFor, relay, type Dial, type LivePrice, type Market, type Settings, type ToPage } from '../src/live/relay.ts';

const { DB } = bindings as unknown as Env;
const KEYS = { key: 'a-key', secret: 'a-secret' }, AT = Date.parse('2032-01-14T15:00:00.000Z'), on = (s: number): string => new Date(AT + s * 1000).toISOString();
/** What one end of a connection hears, and how it was ended. */
const ear = (ws: WebSocket): { said: unknown[]; ended: number | null } => {
  const heard: { said: unknown[]; ended: number | null } = { said: [], ended: null };
  ws.addEventListener('message', e => { heard.said.push(JSON.parse(e.data as string)); });
  ws.addEventListener('close', e => { heard.ended = e.code; });
  ws.accept();
  return heard;
};
const soon = (): Promise<void> => new Promise(done => { setTimeout(done, 15); });

interface Side { ws: WebSocket; said: unknown[]; ended: number | null }
/** A page, a relay and an Alpaca that does what it is told. The seconds are ours. */
function play(over: Partial<Settings> = {}) {
  const { 0: phone, 1: mine } = new WebSocketPair(), alpaca: Partial<Record<Market, Side>> = {}, dialled: Market[] = [], log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let at = AT, tick = (): void => undefined;
  const spy = vi.spyOn(globalThis, 'setInterval').mockImplementation(((f: () => void) => { tick = f; return 0; }) as never);
  const dial: Dial = async market => {
    dialled.push(market);
    const { 0: theirs, 1: ours } = new WebSocketPair(), heard = ear(theirs);
    alpaca[market] = Object.assign(heard, { ws: theirs });
    return ours;
  };
  mine.accept();
  relay({ page: mine, dial, keys: KEYS, covered: async s => new Set(s.filter(n => n !== 'NOTOURS')), mustWait: async () => false, signedInUntil: Infinity, now: () => at, ...over });
  spy.mockRestore();
  const page = ear(phone);
  return {
    page, alpaca, dialled, noted: () => (JSON.parse(String(log.mock.lastCall?.[0] ?? '{}')) as { note?: string }).note,
    ask: async (...symbols: string[]) => { phone.send(JSON.stringify({ symbols })); await soon(); await soon(); },
    raw: async (text: string) => { phone.send(text); await soon(); },
    tell: async (market: Market, ...messages: object[]) => { alpaca[market]!.ws.send(JSON.stringify(messages)); await soon(); },
    second: async (n = 1) => { for (let k = 0; k < n; k++) { at += 1000; tick(); } await soon(); },
    leave: async () => { phone.close(1000); await soon(); },
  };
}
const ready = { T: 'success', msg: 'authenticated' };
const trade = (S: string, p: number, t: string): object => ({ T: 't', S, p, t, s: 10, x: 'V' });
afterEach(() => { vi.restoreAllMocks(); });

describe('what reaches Alpaca', () => {
  it('DAT-064: nothing but names of Pentad\'s list, of each market its own, 30 at most, and only once the keys were taken', async () => {
    const p = play(), many = Array.from({ length: 40 }, (_, k) => `S${k}`);
    await p.ask('NOVA', 'NOTOURS', ...many, 'QRY/USD');
    expect(p.dialled.sort()).toEqual(['coins', 'shares']);
    expect(p.alpaca.shares!.said).toEqual([{ action: 'auth', ...KEYS }]);
    await p.tell('shares', { T: 'success', msg: 'connected' }, ready);
    await p.tell('coins', ready);
    expect(p.alpaca.shares!.said.slice(1)).toEqual([{ action: 'subscribe', trades: ['NOVA', ...many.slice(0, MOST - 1)] }]);
    expect(p.alpaca.coins!.said.slice(1)).toEqual([{ action: 'subscribe', trades: ['QRY/USD'], bars: ['QRY/USD'] }]);
  });
  it('another screen: what is no longer shown is given back first, the same question asks for nothing, and a market nobody looks at is closed', async () => {
    const p = play();
    await p.ask('NOVA', 'MERI');
    await p.tell('shares', ready);
    await p.ask('NOVA', 'MERI');
    await p.ask('MERI', 'ORBT');
    expect(p.alpaca.shares!.said.slice(2)).toEqual([{ action: 'unsubscribe', trades: ['NOVA'] }, { action: 'subscribe', trades: ['ORBT'] }]);
    await p.ask('QRY/USD');
    expect([p.alpaca.shares!.ended, p.dialled]).toEqual([1000, ['shares', 'coins']]);
    expect(p.page.ended).toBeNull();
  });
  it('a page that says anything else, too much or too often is let go', async () => {
    for (const bad of ['no JSON', '{"symbols":"NOVA"}', '{"symbols":["nova; action"]}', JSON.stringify({ symbols: Array.from({ length: 101 }, (_, k) => `S${k}`) }), 'x'.repeat(2001)]) {
      expect(askedFor(bad), bad.slice(0, 30)).toBeNull();
      const p = play();
      await p.raw(bad);
      expect([p.page.ended, p.dialled]).toEqual([ENDS.never, []]);
    }
    const p = play();
    for (let k = 0; k < 41; k++) void p.raw('{"symbols":["NOVA"]}');
    await soon(); await soon();
    expect(p.page.ended).toBe(ENDS.never);
    expect(askedFor(new ArrayBuffer(2))).toBeNull();
  });
});

describe('what reaches the page', () => {
  const prices = (said: unknown[]): Record<string, LivePrice | null>[] => (said as ToPage[]).flatMap(m => (m.prices ? [m.prices] : []));
  it('DAT-064: the newest price of each, once a second, with the time it was made, and which names come by themselves', async () => {
    const p = play();
    await p.ask('NOVA', 'MERI');
    await p.tell('shares', ready, { T: 'subscription', trades: ['NOVA', 'MERI'], bars: [] });
    await p.tell('shares', trade('NOVA', 101.5, on(1)), trade('NOVA', 101.75, '2032-01-14T15:00:01.400123456Z'));
    expect(p.page.said).toEqual([{ live: ['NOVA', 'MERI'] }]);
    await p.second(2);
    expect(prices(p.page.said)).toEqual([{ NOVA: { price: '101.75', at: on(1.4) } }]);
    await p.second();
    expect(p.page.said).toHaveLength(2); // nothing new, nothing said
  });
  it('a price that is none, of a name nobody asked for, older than the last, or of a time to come does not get there', async () => {
    const p = play();
    await p.ask('NOVA');
    await p.tell('shares', ready);
    await p.tell('shares', trade('NOVA', 100, on(0)), trade('NOVA', 99, on(-1)), trade('NOVA', 0, on(0)), trade('NOVA', 98, 'soon'), trade('NOVA', 97, on(60)), trade('ORBT', 5, on(0)), { T: 't', S: 'NOVA' }, { T: 'n', msg: 'a headline' });
    p.alpaca.shares!.ws.send('no JSON');
    await p.second();
    expect(prices(p.page.said)).toEqual([{ NOVA: { price: '100', at: on(0) } }]);
    expect(JSON.stringify(p.page.said)).not.toMatch(/headline/);
  });
  it('a coin\'s minute speaks where there was no trade since', async () => {
    const p = play();
    await p.ask('QRY/USD');
    await p.tell('coins', ready);
    await p.tell('coins', trade('QRY/USD', 2, on(-30)), { T: 'b', S: 'QRY/USD', o: 1, c: 3, t: on(-60) });
    await p.second();
    await p.tell('coins', { T: 'b', S: 'QRY/USD', o: 1, c: 4, t: on(0) });
    await p.second();
    expect(prices(p.page.said).map(x => x['QRY/USD']!.price)).toEqual(['2', '4']);
  });
});

describe('how it ends', () => {
  it('the page left: both connections to Alpaca are closed', async () => {
    const p = play();
    await p.ask('NOVA', 'QRY/USD');
    await p.leave();
    expect([p.alpaca.shares!.ended, p.alpaca.coins!.ended]).toEqual([1000, 1000]);
  });
  it('a page that says nothing for 50 seconds, a quarter of an hour, and the end of the sign-in', async () => {
    const quiet = play();
    await quiet.second(SILENT_MS / 1000 - 1);
    expect(quiet.page.ended).toBeNull();
    await quiet.second();
    expect(quiet.page.ended).toBe(ENDS.again);
    const long = play();
    await long.ask('NOVA'); await long.tell('shares', ready);
    for (let k = 0; k < LONGEST_MS / 20_000; k++) { await long.raw('{"symbols":["NOVA"]}'); await long.second(20); }
    expect([long.page.ended, long.alpaca.shares!.ended]).toEqual([ENDS.again, 1000]);
    const out = play({ signedInUntil: AT + 3000 });
    await out.second(3);
    expect(out.page.ended).toBe(ENDS.again);
  });
  it('the evening\'s analysis has Alpaca to itself', async () => {
    let evening = false;
    const p = play({ mustWait: async () => evening });
    await p.ask('NOVA');
    await p.tell('shares', ready);
    evening = true;
    for (let k = 0; k < 4; k++) { await p.ask('NOVA'); await p.second(15); }
    expect([p.page.ended, p.alpaca.shares!.ended]).toEqual([ENDS.evening, 1000]);
  });
  it('only trades at the price of the moment count: no average, none told late or agreed earlier, whatever else is said of them; less than a hundred shares is a trade like any other', async () => {
    const p = play(), told = async (c: unknown, price: number, z = 'A'): Promise<unknown> => { p.page.said.length = 0; await p.tell('shares', { ...trade('NOVA', price, on(0)), c, z }); await p.second(); return (p.page.said[0] as { prices?: Record<string, LivePrice> } | undefined)?.prices?.NOVA?.price; };
    await p.ask('NOVA'); await p.tell('shares', ready);
    let price = 100;
    for (const signs of [['@'], ['@', 'I'], [' ', 'F', 'T'], ['O'], [], undefined]) { price++; expect(await told(signs, price), String(signs)).toBe(String(price)); }
    for (const sign of 'WZUPCNRHV47QM9') expect(await told(['@', sign, 'I'], 50), sign).toBeUndefined();
    expect([await told(['B'], 50), await told(['B'], 51, 'B'), await told(['B'], 120, 'C')]).toEqual([undefined, undefined, '120']);
  });
  it('a trade that is taken back goes from the screen, and one that is put right changes there; only the last one, by its exchange and number', async () => {
    const p = play(), numbered = (i: number, price: number, x = 'V'): object => ({ ...trade('NOVA', price, on(i)), i, x }), said = async (...m: object[]): Promise<unknown> => { p.page.said.length = 0; await p.tell('shares', ...m); await p.second(); return p.page.said; };
    await p.ask('NOVA'); await p.tell('shares', ready);
    await said(numbered(1, 100), numbered(2, 130));
    expect(await said({ T: 'x', S: 'NOVA', i: 1, x: 'V' }, { T: 'x', S: 'NOVA', i: 2, x: 'Q' }, { T: 'c', S: 'NOVA', oi: 1, x: 'V', ci: 3, cp: 90 }, { T: 'x', S: 'ORBT', i: 2, x: 'V' }, { T: 'x', i: 2, x: 'V' })).toEqual([]);
    expect(await said({ T: 'c', S: 'NOVA', oi: 2, x: 'V', ci: 3, cp: 103 })).toEqual([{ prices: { NOVA: { price: '103', at: on(2) } } }]);
    expect(await said({ T: 'x', S: 'NOVA', i: 3, x: 'V' })).toEqual([{ prices: { NOVA: null } }]);
    await said(numbered(5, 104));
    expect(await said({ T: 'c', S: 'NOVA', oi: 5, x: 'V', ci: 6, cp: 99, cc: ['W'] })).toEqual([{ prices: { NOVA: null } }]); // put right into an average
  });
  it('a line that hangs is no line: no sign-in within ten seconds, or nothing of a coin for three minutes; a share may be silent', async () => {
    const late = play(); await late.ask('NOVA'); await late.second(9); expect(late.page.ended).toBeNull(); await late.second(); expect(late.page.ended).toBe(ENDS.again);
    const of = async (symbol: string, market: Market): Promise<number | null> => { const p = play(); await p.ask(symbol); await p.tell(market, ready); for (let k = 0; k < 4; k++) { await p.ask(symbol); await p.second(45); } return p.page.ended; };
    expect([await of('NOVA', 'shares'), await of('BTC/USD', 'coins')]).toEqual([null, ENDS.again]);
  });
  it('Alpaca says no: another page has the connection, our keys or plan, its own trouble, or one name too many', async () => {
    for (const [code, ended, note] of [[406, ENDS.busy, 'another page has the one connection there is'], [402, ENDS.never, 'the keys or the plan were refused'], [404, ENDS.again, 'refused'], [409, ENDS.never, 'the keys or the plan were refused'], [500, ENDS.again, 'refused'], [405, null, 'too many names']] as const) {
      const p = play();
      await p.ask('NOVA');
      await p.tell('shares', { T: 'error', code, msg: 'words of theirs' });
      expect([p.page.ended, p.noted()], String(code)).toEqual([ended, note]);
      expect(JSON.stringify(p.page.said)).not.toMatch(/theirs/);
    }
    const gone = play();
    await gone.ask('NOVA');
    gone.alpaca.shares!.ws.close(1011);
    await soon();
    expect(gone.page.ended).toBe(ENDS.again);
    for (const [why, note] of [['again', 'no connection'], ['enough', 'no more connections today'], ['busy', 'no room in this minute'], ['evening', 'nothing new']] as const) {
      if (why === 'evening') console.error(JSON.stringify({ note: 'nothing new' })); // the evening is no fault
      const none = play({ dial: async () => why });
      await none.ask('NOVA');
      expect([none.page.ended, none.noted()], why).toEqual([ENDS[why], note]);
    }
  });
});

describe('the way in', () => {
  const env = (over: Partial<Env> = {}): Env => ({ DATA_SOURCE: 'live', ALPACA_KEY_ID: 'a', ALPACA_SECRET_KEY: 'b', DB: { prepare: () => { throw new Error('asked'); } }, ...over }) as unknown as Env;
  const call = (headers: Record<string, string>, e = env(), dial: Dial = async () => 'again'): Response | Promise<Response> => new Hono<App>().get('/api/live', live(() => dial)).request('https://pentad.example/api/live', { headers }, e);
  it('DAT-064: only a connection, only from Pentad\'s own page', async () => {
    expect((await call({ origin: 'https://pentad.example' })).status).toBe(400);
    for (const origin of ['https://elsewhere.example', 'null', '']) expect((await call({ upgrade: 'websocket', ...(origin && { origin }) })).status).toBe(403);
  });
  it('without live data or keys there is no connection to Alpaca, and the page doesn\'t ask again', async () => {
    for (const e of [env({ DATA_SOURCE: 'demo' }), env({ ALPACA_KEY_ID: '' })]) {
      const res = await call({ upgrade: 'websocket', origin: 'https://pentad.example' }, e, async () => { throw new Error('dialled'); });
      expect(res.status).toBe(101);
      const heard = ear(res.webSocket!);
      await soon();
      expect(heard.ended).toBe(ENDS.never);
    }
  });
});

describe('each opening is counted like a call (DAT-004, ADR-046)', () => {
  const MOST_A_DAY = intelligence.live.openings_per_day, DAY = Date.parse('2032-02-03T00:00:00.000Z'), MINUTE = 60_000;
  interface Row { endpoint: string; status: number; bytes: number; r2_key: string | null; hash: string; at: string }
  const rows = async (): Promise<Row[]> => (await DB.prepare("SELECT endpoint, status, bytes, r2_key, params_hash AS hash, fetched_at AS at FROM raw_fetches WHERE provider = 'alpaca' ORDER BY fetched_at").all<Row>()).results;
  /** The way out with an Alpaca of ours behind it, and a clock of ours. */
  function out(from: number, answer: (market: Market) => Promise<Pick<Response, 'status' | 'webSocket'> | null> = async () => ({ status: 101, webSocket: new WebSocketPair()[1] })) {
    const clock = { at: from, now: (): number => clock.at, sleep: async (ms: number): Promise<void> => { clock.at += ms; } }, reached: Market[] = [];
    vi.spyOn(Date, 'now').mockImplementation(() => clock.at);
    return { clock, reached, dial: alpaca(makeEnv({ DATA_SOURCE: 'live' }), { clock, to: market => { reached.push(market); return answer(market); } }) };
  }
  beforeEach(async () => { await DB.prepare("DELETE FROM raw_fetches WHERE provider = 'alpaca'").run(); });

  it('ten openings are ten rows: what was opened and that it was, and no price, no answer and no key; the same round of the minute and the evening count them', async () => {
    const { dial, clock } = out(DAY + 600 * MINUTE);
    for (let k = 0; k < 5; k++) { const both = await Promise.all([dial('shares'), dial('coins')]); expect(both.every(s => typeof s !== 'string')).toBe(true); clock.at += MINUTE; }
    const all = await rows();
    expect(all.map(r => [r.endpoint, r.status, r.bytes, r.r2_key])).toEqual(Array.from({ length: 10 }, () => [OPENING, 101, 0, null]));
    expect(new Set(all.map(r => r.hash)).size).toBe(2);
    expect((await usageOf(DB, 'alpaca', clock.at)).today).toBe(10);
  });
  it('one that failed is a row too, by what was said or 0, and never as a good answer', async () => {
    const { dial, clock } = out(DAY + 600 * MINUTE, async () => answers.shift()!()), answers = [async () => ({ status: 429, webSocket: null }), async () => ({ status: 503, webSocket: null }), async () => ({ status: 200, webSocket: null }), async () => null, async () => { throw new Error('the address'); }];
    while (answers.length) { expect(await dial('shares')).toBe('again'); clock.at += MINUTE; }
    expect((await rows()).map(r => r.status)).toEqual([429, 503, 0, 0, 0]);
  });
  it('a line that Alpaca ends at once, knocked at every minute of a day, stays at the day\'s most, and the next day begins anew', async () => {
    const { dial, clock, reached } = out(DAY), said = new Set<unknown>();
    for (; clock.at < DAY + 20 * 60 * MINUTE; clock.at += MINUTE) { const got = await dial('shares'); said.add(typeof got === 'string' ? got : 'open'); }
    expect([reached.length, (await rows()).length, [...said]]).toEqual([MOST_A_DAY, MOST_A_DAY, ['open', 'enough']]);
    clock.at = DAY + 24 * 60 * MINUTE;
    expect(typeof await dial('coins')).not.toBe('string');
  }, 30_000);
  it('with the day\'s calls used up, or a third of the minute\'s, nothing is opened and nothing is written', async () => {
    const now = DAY + 600 * MINUTE, used = (n: number, at: number): Promise<unknown> => DB.prepare("WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c WHERE x < ?1) INSERT INTO raw_fetches (id, provider, endpoint, params_hash, status, bytes, fetched_at) SELECT ?2 || x, 'alpaca', 'x', 'x', 200, 1, ?3 FROM c").bind(n, `u${at}-`, new Date(at).toISOString()).run();
    const { dial, reached } = out(now);
    await used(50, now - 1000);
    expect(await dial('shares')).toBe('busy');
    await used(5000, now - 2 * MINUTE);
    expect([await dial('shares'), reached, (await rows()).filter(r => r.endpoint === OPENING)]).toEqual(['enough', [], []]);
  });
  it('the evening comes before the count: nothing is opened from 20:45, and an opening that the evening overtakes leaves no row', async () => {
    const { dial, clock, reached } = out(DAY + (20 * 60 + 45) * MINUTE);
    expect([await dial('shares'), reached]).toEqual(['evening', []]);
    const slow = out(DAY + (20 * 60 + 45) * MINUTE - 5000, async () => { slow.clock.at += 6000; return { status: 101, webSocket: new WebSocketPair()[1] }; });
    expect([await slow.dial('shares'), slow.reached, await rows()]).toEqual(['evening', ['shares'], []]);
    expect(clock.at).toBe(DAY + (20 * 60 + 45) * MINUTE);
  });
  it('an open line is no good answer: /health still says since when no price came', async () => {
    const { dial } = out(DAY + 600 * MINUTE);
    await dial('shares');
    expect((await rows()).map(r => r.status)).toEqual([101]);
    vi.restoreAllMocks(); serveKeys(); // the sign-in goes by the real clock
    expect(Health.parse(await (await ask('/api/health')).json()).providers.alpaca).toBeNull();
  });
});

it('ADR-046: the evening\'s analysis has Alpaca to itself, by the real clock and the real rows: from 20:45, as long as it goes on, after a failure from 23:00, and also by day when it was started by hand', async () => {
  const opens = async (at: string): Promise<boolean> => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse(at));
    let dialled = false;
    const res = await new Hono<App>().get('/api/live', live(() => async () => { dialled = true; return 'again'; })).request('https://pentad.example/api/live', { headers: { upgrade: 'websocket', origin: 'https://pentad.example' } }, { DATA_SOURCE: 'live', ALPACA_KEY_ID: 'a', ALPACA_SECRET_KEY: 'b', DB: DB });
    const heard = ear(res.webSocket!);
    res.webSocket!.send(JSON.stringify({ symbols: ['NOVA'] }));
    await soon(); await soon();
    expect([ENDS.evening, null]).toContain(heard.ended);
    if (heard.ended === null) res.webSocket!.close(1000);
    expect(dialled).toBe(false); // no stock of ours is in this database, so nothing is asked of Alpaca either way
    return heard.ended === null;
  };
  const run = (id: string, began: string): Promise<unknown> => DB.batch([DB.prepare("INSERT INTO runs (id, account_id, london_date, us_session_date, universe_version, rules_hash, prompt_version, created_at) VALUES (?1, 'n', ?2, ?2, 'v1', 'h', 'p', ?3)").bind(id, began.slice(0, 10), began), says(`${id}-1`, id, 'running', began)]);
  const says = (key: string, id: string, status: string, when: string): D1PreparedStatement => DB.prepare('INSERT INTO run_events (id, run_id, status, created_at) VALUES (?, ?, ?, ?)').bind(key, id, status, when);
  await DB.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('n', 'owner@example.com', 't')").run();
  expect([await opens('2032-01-13T20:44:00Z'), await opens('2032-01-13T20:45:00Z'), await opens('2032-01-13T22:59:00Z'), await opens('2032-01-13T23:00:00Z')]).toEqual([true, false, false, true]);
  await run('daily-n-2032-01-14', '2032-01-14T21:15:00.000Z');
  expect([await opens('2032-01-14T23:30:00Z'), await opens('2032-01-15T02:00:00Z')]).toEqual([false, false]);
  await says('daily-n-2032-01-14-2', 'daily-n-2032-01-14', 'failed', '2032-01-15T02:10:00.000Z').run();
  expect(await opens('2032-01-15T02:11:00Z')).toBe(true);
  await run('daily-n-2032-01-15', '2032-01-15T14:00:00.000Z');
  expect([await opens('2032-01-15T14:05:00Z'), await opens('2032-01-15T20:01:00Z')]).toEqual([false, true]); // six hours later it holds nothing back any more
});

it('DAT-064: in the whole Worker the way in has the check before every route: signed in it opens, without a sign-in it does not, and the answer is not touched on its way', async () => {
  serveKeys();
  const origin = 'https://pentad-preview.example.workers.dev', headers = { upgrade: 'websocket', origin };
  const res = await ask('/api/live', { headers });
  expect([res.status, res.webSocket !== null]).toEqual([101, true]);
  expect(await new Promise(done => { res.webSocket!.addEventListener('close', e => { done(e.code); }); res.webSocket!.accept(); })).toBe(ENDS.never); // a sample has none
  for (const [with_, status] of [[{ headers, jwt: null }, 401], [{ headers: { ...headers, origin: 'https://elsewhere.example' } }, 403], [{ headers: { origin } }, 400]] as const) { const no = await ask('/api/live', with_); expect([no.status, no.webSocket]).toEqual([status, null]); }
});

it('nothing but the way in knows of these prices, and they know of nothing that decides, orders or keeps', () => {
  const files = import.meta.glob<string>('../src/**/*.ts', { query: '?raw', import: 'default', eager: true }), from = (text: string): string[] => [...text.matchAll(/from '([^']+)'/g)].map(m => m[1]!);
  expect(Object.entries(files).filter(([name, text]) => !name.startsWith('../src/live/') && from(text).some(f => /(?:^|\/)live\//.test(f))).map(([name]) => name)).toEqual(['../src/index.ts']);
  expect(Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith('../src/live/')).map(([name, text]) => [name.replace('../src/live/', ''), from(text).sort()]))).toEqual({
    // It counts an opening as the client counts a call, and reads no row of a price.
    'dial.ts': ['../../../../config/intelligence.json', '../env.ts', '../intel/run.ts', '../providers/allowances.ts', '../providers/budget.ts', '../providers/client.ts', '../routes/quotes.ts', '../storage/ids.ts', '../storage/raw.ts', './relay.ts'],
    'relay.ts': ['../log.ts', '../providers/check.ts', '@pentad/core/decimal'],
    'route.ts': ['../env.ts', '../intel/run.ts', '../respond.ts', '../storage/names.ts', './dial.ts', './relay.ts', 'hono', 'jose'], // of the engine only its look at the clock (`mustWait`)
  });
  expect(files['../src/live/dial.ts']).toMatch(/redirect: 'manual'/);
});
