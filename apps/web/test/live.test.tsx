// Prices that come by themselves (APP-311, ADR-046): what stands over what was read, whom the app asks for, and when it stops and tries again.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Discover, Today } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { forgetLive, newest, want } from '../src/live.ts';

/** A Wednesday afternoon on which New York trades, and a Saturday. */
const TRADES = Date.parse('2026-12-30T18:43:12Z'), SATURDAY = Date.parse('2027-01-02T12:00:00Z');
class Line {
  static all: Line[] = [];
  static get last(): Line { return Line.all.at(-1)!; }
  readyState = 0; sent: string[][] = []; closed = false;
  onopen: (() => void) | null = null; onmessage: ((e: { data: string }) => void) | null = null; onclose: ((e: { code: number }) => void) | null = null;
  readonly url: string;
  constructor(url: string) { this.url = url; Line.all.push(this); }
  send(data: string): void { this.sent.push((JSON.parse(data) as { symbols: string[] }).symbols); }
  close(): void { this.readyState = 3; this.closed = true; }
  opens(): void { act(() => { this.readyState = 1; this.onopen?.(); }); }
  tells(what: object): void { act(() => { this.onmessage?.({ data: JSON.stringify(what) }); }); }
  ends(code: number): void { act(() => { this.readyState = 3; this.onclose?.({ code }); }); }
}
const wait = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms); }); };
const look = (state: 'visible' | 'hidden'): void => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state); document.dispatchEvent(new Event('visibilitychange')); };
const row = (over: object = {}): object => ({ symbol: 'NOVA', price: '100', change_bps: 100, priced_on: '2026-12-30', priced_at: '2026-12-30T18:42:00Z', ...over });
const me = {};
beforeEach(() => { vi.useFakeTimers({ now: TRADES }); vi.stubGlobal('WebSocket', Line); Line.all = []; });
afterEach(() => { cleanup(); forgetLive(); vi.restoreAllMocks(); });
/** A line that is open for these, with what it has told. */
const opened = (names: string[], prices: Record<string, { price: string; at: string }> = {}): Line => { want(me, names); wait(250); Line.last.opens(); Line.last.tells({ live: names }); if (Object.keys(prices).length) Line.last.tells({ prices }); return Line.last; };

test('a newer price stands over the one that was read, with the move since the same close, at any depth', () => {
  const data = { list: [row(), row({ symbol: 'KITE' })], of: { one: row({ change_bps: null }) }, words: ['a'], none: null };
  expect(newest(data)).toBe(data); // nothing came
  opened(['NOVA'], { NOVA: { price: '101', at: '2026-12-30T18:43:12.500Z' } });
  const now = newest<typeof data>(data);
  expect(now.list[0]).toEqual(row({ price: '101', change_bps: 201, priced_at: '2026-12-30T18:43:12.500Z' })); // 100 is 1% over 99.01
  expect(now.of.one).toMatchObject({ price: '101', change_bps: null });
  expect([now.list[1] === data.list[1], now.words === data.words]).toEqual([true, true]);
});
test('not over a newer one, a close, or a price of another day, which only the Worker can count from', () => {
  opened(['NOVA', 'BTC/USD'], { NOVA: { price: '101', at: '2026-12-30T18:43:12Z' }, 'BTC/USD': { price: '9', at: '2026-12-31T00:00:01Z' } });
  for (const same of [row({ priced_at: '2026-12-30T18:43:13Z' }), row({ priced_at: null }), row({ priced_on: '2026-12-29', priced_at: '2026-12-29T20:59:00Z' }), row({ symbol: 'BTC/USD', priced_at: '2026-12-30T23:59:00Z' })]) expect(newest(same)).toBe(same);
  // New York's day, not London's.
  Line.last.tells({ prices: { NOVA: { price: '102', at: '2026-12-31T00:30:00Z' } } });
  expect(newest(row())).toMatchObject({ price: '102' });
});
test('one line for the whole app: shares while New York trades, at most 30, coins always, and a list that was opened before the screen under it', () => {
  const many = Array.from({ length: 40 }, (_, k) => `S${k}`), list = {};
  want(me, ['NOVA', 'BTC/USD']); want(list, [...many, 'ETH/USD']);
  wait(249); expect(Line.all).toHaveLength(0); // a walk through the app asks once
  wait(1); Line.last.opens();
  expect([Line.all.length, Line.last.url, Line.last.sent]).toEqual([1, 'ws://localhost:3000/api/live', [[...many.slice(0, 30), 'ETH/USD', 'BTC/USD']]]);
  want(list, null); wait(250);
  expect([Line.all.length, Line.last.sent.at(-1)]).toEqual([1, ['NOVA', 'BTC/USD']]);
  wait(20_000); expect(Line.last.sent).toHaveLength(3); // so that the Worker knows that somebody is there
  vi.setSystemTime(SATURDAY); wait(20_000);
  expect(Line.last.sent.at(-1)).toEqual(['BTC/USD']);
  want(me, null); wait(250);
  expect(Line.last.closed).toBe(true);
});
test('on a Saturday shares alone ask for nothing', () => { vi.setSystemTime(SATURDAY); want(me, ['NOVA']); wait(1000); expect(Line.all).toHaveLength(0); });
test('hidden or offline it ends, and comes back with the screen', () => {
  const first = opened(['NOVA']);
  look('hidden'); expect(first.closed).toBe(true); // at once: a phone may hold the page still from here on
  wait(600_000); expect(Line.all).toHaveLength(1);
  look('visible'); wait(250); expect(Line.all).toHaveLength(2);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false); window.dispatchEvent(new Event('offline'));
  expect(Line.last.closed).toBe(true);
});
test.each([[4000, 2000], [4002, 70_000], [4003, 300_000], [4004, 1_800_000], [1006, 2000]])('after %i it tries again in %i ms, and not before, whatever is opened meanwhile', (code, ms) => {
  opened(['NOVA']).ends(code);
  want({}, ['KITE']); wait(ms - 1); expect(Line.all).toHaveLength(1);
  wait(1); expect(Line.all).toHaveLength(2);
});
test.each([4000, 1006])('a line that lasted a minute is opened again a second after %i; one that ends at once is not knocked at without end, whatever it said first', code => {
  const first = opened(['NOVA']); wait(61_000); first.ends(code);
  wait(999); expect(Line.all).toHaveLength(1);
  wait(1); expect(Line.all).toHaveLength(2);
  const until = Date.now() + 600_000;
  while (Date.now() < until) { if (!Line.last.closed && Line.last.readyState !== 3) { Line.last.opens(); Line.last.tells({ live: ['NOVA'] }); Line.last.ends(code); } wait(1000); }
  expect(Line.all.length).toBeGreaterThan(7);
  expect(Line.all.length).toBeLessThanOrEqual(11);
});
test('only what shows a price asks for it: no order, no alert and no proposal does', () => {
  const files = import.meta.glob<string>('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  expect(Object.entries(files).filter(([, text]) => /\blive=\{\w+ => |\blive=\{\(\) => |\blive: (?:\w+|\(\)) => /.test(text)).map(([name]) => name.replace('../src/', '')).sort())
    .toEqual(['components/today-lists.tsx', 'screens/advanced-chart.tsx', 'screens/asset.tsx', 'screens/discover.tsx', 'screens/today.tsx']);
  expect(Object.entries(files).filter(([, text]) => /from '[./]+live\.ts'/.test(text)).map(([name]) => name.replace('../src/', '')).sort()).toEqual(['api.ts', 'components/last-price.tsx']);
});
test('where there are none it never asks again, and after faults in a row it waits longer, a quarter of an hour at most', () => {
  opened(['NOVA']).ends(4001); wait(3_600_000); expect(Line.all).toHaveLength(1);
  forgetLive(); want(me, ['BTC/USD']); wait(250);
  const again = (code: number, s: number): void => { const n = Line.all.length; Line.last.ends(code); wait(s * 1000 - 1); expect(Line.all).toHaveLength(n); wait(1); expect(Line.all).toHaveLength(n + 1); };
  for (const s of [2, 4, 8, 16, 32, 64, 128, 256, 512, 900, 900]) again(1006, s);
  // Another page has it: from 70 seconds on, and from there again after one that lasted, also when that one ended because nobody looked.
  Line.last.opens(); wait(60_000); again(4000, 1);
  for (const s of [70, 140, 280, 560, 900, 900]) again(4002, s);
  Line.last.opens(); wait(60_000); look('hidden'); look('visible'); wait(250); again(4002, 70);
});
test('two pages that stay open for a whole day stay far inside its 300 openings, and one of them always has the connection', async () => {
  vi.setSystemTime(Date.parse('2026-12-30T00:00:00Z'));
  let held = false, openings = 0, without = 0, longest = 0;
  /** Alpaca as it is for two: each market a line opens is counted, the second line is told no after its sign-in, and the Worker ends the first after 15 minutes. */
  class Both extends Line {
    markets = new Set<boolean>();
    constructor(url: string) { super(url); setTimeout(() => { if (this.closed) return; this.readyState = 1; this.onopen?.(); }, 100); }
    override send(data: string): void {
      const before = this.markets.size;
      for (const s of (JSON.parse(data) as { symbols: string[] }).symbols) this.markets.add(s.includes('/'));
      openings += this.markets.size - before;
      if (before) return;
      if (held) setTimeout(() => { this.goes(4002); }, 300); else { held = true; setTimeout(() => { held = false; this.goes(4000); }, 900_000); }
    }
    goes(code: number): void { this.readyState = 3; this.onclose?.({ code }); }
  }
  vi.stubGlobal('WebSocket', Both);
  vi.resetModules();
  const second = await import('../src/live.ts');
  expect(second.want).not.toBe(want); // a page of its own
  want(me, ['NOVA', 'BTC/USD']); wait(5000); second.want(me, ['NOVA', 'BTC/USD']);
  for (let s = 0; s < 86_400; s += 30) { wait(30_000); without = held ? 0 : without + 1; longest = Math.max(longest, without); }
  second.forgetLive();
  expect([openings > 200, openings < 260, longest <= 1]).toEqual([true, true, true]);
});

const real = <T extends object>(data: T): T => ({ ...data, sample: false, as_of: '2026-12-30T18:43:00Z' }), priced = { priced_on: '2026-12-30', priced_at: '2026-12-30T18:42:00Z' };
const serve = (reads: Record<string, object>): void => { vi.stubGlobal('fetch', vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(reads[url] ?? {}), { status: reads[url] ? 200 : 404, headers: { 'content-type': 'application/json' } })))); };
const open = async (path: string, reads: Record<string, object>): Promise<void> => { window.history.replaceState(null, '', path); serve(reads); render(<App />); await act(async () => { await vi.advanceTimersByTimeAsync(300); }); wait(300); };
const line = (): string => document.querySelector('.priceline')!.textContent;
test('the stock page: the price, its move and its time to the second change by themselves, green when it rose and red when it fell; when it stops, the time is without seconds', async () => {
  const asset = real({ ...demo.demoAsset('paper', 'NOVA')!, price: '412.60', change_bps: 180, ...priced });
  await open('/asset/NOVA', { '/api/assets/NOVA': asset });
  expect(line()).toBe('$412.60+1.8% at 18:42 UK');
  Line.last.opens(); Line.last.tells({ live: ['NOVA'] }); Line.last.tells({ prices: { NOVA: { price: '413.10', at: '2026-12-30T18:43:12.100Z' } } });
  expect([Line.last.sent[0], line(), document.querySelector('.rose, .fell')]).toEqual([['NOVA'], '$413.10+1.9% at 18:43:12', null]);
  Line.last.tells({ prices: { NOVA: { price: '414.20', at: '2026-12-30T18:43:13.100Z' } } });
  expect([line(), document.querySelector('.rose')?.textContent]).toEqual(['$414.20+2.2% at 18:43:13', '$414.20']);
  Line.last.tells({ prices: { NOVA: { price: '413.00', at: '2026-12-30T18:43:14.100Z' } } });
  expect(document.querySelector('.fell')?.textContent).toBe('$413.00');
  Line.last.ends(4002);
  expect([line(), document.querySelector('.rose, .fell')]).toEqual(['$413.00+1.9% at 18:43 UK', null]); // the newest that is known stands
});
test('a price lights up for what changed while it stands on the screen, in place, and not because the line was opened anew or another screen was', async () => {
  const asset = real({ ...demo.demoAsset('paper', 'NOVA')!, price: '412.60', change_bps: 180, ...priced }), tells = (p: string, s: number): void => { Line.last.tells({ prices: { NOVA: { price: p, at: `2026-12-30T18:43:${s}.100Z` } } }); };
  await open('/asset/NOVA', { '/api/assets/NOVA': asset });
  const number = (): Element | null => document.querySelector('.priceline .ticks');
  expect(number()).toBeNull();
  Line.last.opens(); Line.last.tells({ live: ['NOVA'] }); tells('413.10', 13);
  const own = number()!; expect(own.className).toBe('ticks');
  tells('414.00', 14); expect(own.className).toBe('ticks lit rose again');
  tells('415.00', 15); expect(own.className).toBe('ticks lit rose');
  tells('415.00', 16); expect(own.className).toBe('ticks lit rose'); // the same price: nothing starts anew
  Line.last.tells({ prices: { NOVA: null } }); expect([line(), own.className]).toEqual(['$412.60+1.8% at 18:42:00', 'ticks']); // that trade was taken back
  tells('415.00', 16);
  tells('414.00', 17); expect([own.className, own.isConnected]).toEqual(['ticks lit fell again', true]);
  act(() => { look('hidden'); }); expect(line()).toBe('$414.00+2.2% at 18:43 UK');
  act(() => { look('visible'); }); wait(250); Line.last.opens(); Line.last.tells({ live: ['NOVA'] });
  expect([line(), number()!.className]).toEqual(['$414.00+2.2% at 18:43:17', 'ticks']);
  tells('414.00', 18); expect(number()!.className).toBe('ticks');
  tells('413.00', 19); expect(number()!.className).toBe('ticks lit fell');
});
test('Today asks for the watchlist, the list of all stocks for its own first, and Discover for what moves most; a sample asks for none', async () => {
  const today = real<Today>(demo.demoToday('paper')), discover = real<Discover>(demo.demoDiscover('paper', 'today')), first = (): string[] => { Line.last.opens(); return Line.last.sent[0]!; };
  await open('/', { '/api/today': today, '/api/discover?period=today': discover });
  expect(first()).toEqual([...today.watchlist.map(w => w.symbol).filter(s => !s.includes('/')), ...today.watchlist.map(w => w.symbol).filter(s => s.includes('/'))]);
  cleanup(); forgetLive();
  await open('/discover', { '/api/discover?period=today': discover });
  expect(first().slice(0, 3)).toEqual(discover.movers.filter(s => !s.includes('/')).slice(0, 3));
  cleanup(); forgetLive(); Line.all = [];
  await open('/discover', { '/api/discover?period=today': demo.demoDiscover('paper', 'today') });
  expect([Line.all.length, screen.getAllByText('NOVA').length > 0]).toEqual([0, true]);
});
test('a screen that asks for an order or an alert at a price opens no line', async () => {
  const all = import.meta.glob<string>('../src/**/*.tsx', { query: '?raw', import: 'default', eager: true });
  expect(Object.entries(all).filter(([, t]) => /\blive[=:] ?\{?(?:d|\(\)) =>|live: (?:d|\(\)) =>/.test(t)).map(([f]) => f.replace(/^.*\//, '')).sort()).toEqual(['advanced-chart.tsx', 'asset.tsx', 'discover.tsx', 'today-lists.tsx', 'today.tsx']);
  await Promise.resolve();
});
