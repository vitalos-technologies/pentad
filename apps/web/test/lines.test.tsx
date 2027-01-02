// The lines of the day (APP-303) and the whole list on Discover (APP-304): what is drawn, what moves, and what never looks newer than it is.
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, within as inside } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Bars, Discover, DiscoverName, Lines } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { curve, type Point } from '../src/components/curve.ts';
import { DayLine } from '../src/components/day-line.tsx';
import { Spark } from '../src/components/parts.tsx';
import { evenFigures } from '../src/components/scale.ts';
import { endOf, innerEnd, innerLine, isLive, lineOf, together, type Priced } from '../src/lines.ts';
import { start } from '../src/now.ts';
import { openMore } from './open-more.ts';

vi.unmock('../src/now.ts');
const MINUTE = 60_000;

/** The height of a cubic piece at many places. */
const heights = (y0: number, a: number, b: number, y: number): number[] => Array.from({ length: 21 }, (_, k) => { const t = k / 20, s = 1 - t; return s ** 3 * y0 + 3 * s * s * t * a + 3 * s * t * t * b + t ** 3 * y; });
const pieces = (path: string): number[][] => path.split(/(?=[MLC])/).map(p => p.slice(1).trim().split(/[ ,]+/).map(Number));
test('APP-303: the curve goes through every point, and between two of them never higher or lower than both', () => {
  let seed = 5; const roll = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 200; round++) {
    let x = 0; const points: Point[] = Array.from({ length: 3 + Math.floor(roll() * 40) }, () => { x += 1 + roll() * 30; return [x, roll() < 0.2 ? 50 : roll() * 100]; }), drawn = pieces(curve(points));
    expect(drawn.map(p => p.slice(-2))).toEqual(points.map(p => p.map(n => Number(n.toFixed(1)))));
    for (let k = 1; k < drawn.length; k++) {
      const [, a, , b, , y] = drawn[k]!, y0 = drawn[k - 1]!.at(-1)!;
      for (const h of heights(y0, a!, b!, y!)) { expect(h).toBeGreaterThanOrEqual(Math.min(y0, y!) - 0.051); expect(h).toBeLessThanOrEqual(Math.max(y0, y!) + 0.051); }
    }
  }
  expect([curve([]), curve([[0, 1]]), curve([[0, 1], [10, 5]])]).toEqual(['', 'M0.0 1.0', 'M0.0 1.0 L10.0 5.0']);
});

const svg = (el: React.ReactElement): SVGSVGElement => { cleanup(); render(el); return document.querySelector<SVGSVGElement>('svg.spark')!; };
test('APP-303: without a price the place stays empty and as large; one price is a dot, two are a stroke, and a flat line is level in the middle', () => {
  const none = svg(<Spark prices={[]} up />);
  expect([none.getAttribute('width'), none.getAttribute('height'), none.childElementCount]).toEqual(['68', '22', 0]);
  const one = svg(<Spark prices={['5']} up />);
  expect([one.querySelectorAll('path').length, one.querySelector('.ln-dot')!.getAttribute('cy')]).toEqual([0, '11']);
  expect(svg(<Spark prices={['5', '7']} up={false} />).querySelector('.ln-way')!.getAttribute('d')).toBe('M0.0 19.5 L65.5 2.5');
  expect(new Set(pieces(svg(<Spark prices={['5', '5', '5', '5']} up />).querySelector('.ln-way')!.getAttribute('d')!).flatMap(p => p.filter((_, k) => k % 2)))).toEqual(new Set([11]));
});
test('APP-303: where less movement is asked for, every part of a line is still', () => {
  const css = fs.readFileSync(path.join(import.meta.dirname, '../src/styles/parts.css'), 'utf8'), parts = ['ln-way', 'ln-under', 'ln-late', 'ln-dot', 'ln-breath'], [, still] = /@media \(prefers-reduced-motion: reduce\) \{ :is\(([^)]*)\) \{ animation: none; transition: none; \} \}/.exec(css)!;
  expect(still!.split(', ')).toEqual(parts.map(p => `.${p}`));
  for (const moving of ['.ln-way { animation: ln-way ', '.ln-under { animation: ln-under ', 'animation: ln-breath ', ':is(.ln-way, .ln-under, .ln-late, .ln-dot, .ln-breath) { transition: ']) expect(css).toContain(moving);
});

/** A session of New York so far: 14:30 to 15:00 in London, in steps of ten minutes. AAA was not traded in the second of them. */
const share: NonNullable<Lines['shares']> = { day: '2026-12-29', from: '2026-12-29T14:30:00.000Z', to: '2026-12-29T21:00:00.000Z', step: 10, names: { AAA: ['100', '101', null, '103'], BBB: ['50', '49', '48', '47'] } };
const coin: NonNullable<Lines['coins']> = { day: null, from: '2026-12-28T15:00:00.000Z', to: '2026-12-29T15:00:00.000Z', step: 480, names: { 'XA/USD': ['10', '11', '12', '13'] } };
const both = { shares: share, coins: coin } as Lines;
const row = (over: Partial<Priced> = {}): Priced => ({ symbol: 'AAA', price: '104', change_bps: 400, priced_on: '2026-12-29', priced_at: '2026-12-29T15:16:00.000Z', ...over });
test('APP-303: the line ends at the price beside it. What lies between it and the last step is not drawn as known', () => {
  const line = lineOf(both, row())!;
  expect(line.points.map(([x, y]) => [Math.round(x * 390), y])).toEqual([[0, 100], [10, 101], [30, 103]]); // the step without a trade is left out
  expect([Math.round(line.now![0] * 390), line.now![1], line.before]).toEqual([46, 104, 100]);
  // A price that is older than the line's end adds nothing, and the close is the end of the session.
  expect(lineOf(both, row({ priced_at: '2026-12-29T14:50:00.000Z' }))!.now).toBeNull();
  expect(lineOf(both, row({ priced_at: null }))!.now).toEqual([1, 104]);
  const whole = { ...both, shares: { ...share, to: '2026-12-29T15:00:00.000Z' } } as Lines;
  expect(lineOf(whole, row({ priced_at: null }))).toMatchObject({ points: [[0, 100], [10 / 30, 101], [1, 104]], now: null });
});
test('APP-303: no line of another day stands beside a price. A day that has just begun is its price alone', () => {
  expect(lineOf(both, row({ priced_on: '2026-12-28', priced_at: null }))).toBeNull();
  expect(lineOf(both, row({ priced_on: '2026-12-30', priced_at: null }))).toBeNull();
  expect(lineOf(both, row({ priced_on: '2026-12-30', priced_at: '2026-12-30T14:50:00.000Z' }))).toEqual({ points: [], before: 100, now: [20 / 390, 104] });
  expect(lineOf(both, row({ priced_on: '2026-12-30', priced_at: '2026-12-30T13:50:00.000Z' }))!.now![0]).toBe(0);
  expect([lineOf(null, row()), lineOf(both, row({ symbol: 'ZZZ' })), lineOf(both, row({ price: null })), lineOf(both, { symbol: 'AAA', price: '1', change_bps: 1 })]).toEqual([null, null, null, null]);
});
test('APP-303: a coin\u2019s line goes on to its newest price, and has no dashed line while its move is not known', () => {
  const line = lineOf(both, row({ symbol: 'XA/USD', price: '14', change_bps: null, priced_at: '2026-12-29T17:00:00.000Z' }))!;
  expect([line.points.map(p => Math.round(p[0] * 26)), line.now, line.before]).toEqual([[0, 8, 16, 24], [1, 14], null]);
});
test('APP-303: a screen says up to when the lines go where a price is later, and for a list the earliest', () => {
  expect(endOf(both, [row(), row({ symbol: 'BBB' })])).toEqual({ at: '2026-12-29T15:00:00.000Z', coins: false });
  const friday = { ...both, shares: { ...share, to: '2026-12-29T15:00:00.000Z' } } as Lines, xa = row({ symbol: 'XA/USD' });
  expect(endOf(friday, [row({ priced_at: null })])).toBeNull();
  expect([endOf(friday, [row({ priced_at: null }), xa]), endOf(friday, [xa])].map(e => e?.coins)).toEqual([true, false]);
});
test('APP-303: the dot moves only for a price of the last quarter of an hour, while its market is open', () => {
  const at = (now: string, symbol = 'AAA', priced: string | null = now): boolean => isLive(row({ symbol, priced_at: priced }), Date.parse(now));
  expect([at('2026-12-29T15:16:00Z'), at('2026-12-29T15:16:00Z', 'AAA', '2026-12-29T15:00:00Z'), at('2026-12-29T15:16:00Z', 'AAA', null)]).toEqual([true, false, false]);
  expect([at('2026-12-29T21:01:00Z'), at('2027-01-02T15:16:00Z'), at('2027-01-02T15:16:00Z', 'XA/USD')]).toEqual([false, false, true]);
});
test('APP-303: a sector\u2019s line is of its shares, each weighing the same, from their closes before', () => {
  const line = together(both, [row(), row({ symbol: 'BBB', price: '45', change_bps: -1000 })])!;
  expect([line.before, line.points.map(p => p[1]), line.now![1]]).toEqual([1, [1, (1.01 + 0.98) / 2, (1.01 + 0.96) / 2, (1.03 + 0.94) / 2], (1.04 + 0.9) / 2]);
  expect(together(both, [row({ symbol: 'ZZZ' })])).toBeNull();
});

const bars = (over: Partial<Bars>): Bars => ({ ...demo.demoBars('paper', 'NOVA', '1D')!, ...over });
test('APP-303: a chart of a day keeps the room for the rest of it, and ends at the newest price', () => {
  const day = demo.demoBars('paper', 'NOVA', '1D')!, half = bars({ bars: day.bars.slice(0, 39), price: '500', priced_at: '2026-12-28T17:58:30.000Z' }), line = innerLine(half);
  expect([day.step, line.points.length, line.points.at(-1)![0], line.now![1], innerEnd(half)]).toEqual([5, 40, 0.5, 500, '2026-12-28T17:45:00.000Z']);
  expect([innerLine(day).now, innerLine(day).points.at(-1), innerEnd(day)]).toEqual([null, [1, 412.6], null]);
  // Before the first bar of the next day the session before stands as it ended.
  const next = innerLine(bars({ price: '500', priced_on: '2026-12-29', priced_at: '2026-12-29T14:35:00.000Z' }));
  expect([next.points.length, next.now, next.points.at(-1)]).toEqual([79, undefined, [1, 412.6]]);
  const week = innerLine({ ...demo.demoBars('paper', 'NOVA', '1W')!, price: '500', priced_at: '2026-12-29T15:00:00.000Z' });
  expect([week.points.at(-1)![0] < 1, week.now]).toEqual([true, [1, 500]]);
});
test('APP-303: wherever a fainter piece leads on to a later price, the screen says up to when the line goes, also once the evening has stored the close', () => {
  const week = demo.demoBars('paper', 'NOVA', '1W')!, cut = { ...week, bars: week.bars.slice(0, -3), priced_at: null }, last = cut.bars.at(-1)!, on = last.at.slice(0, 10), end = new Date(Date.parse(last.at) + cut.step! * MINUTE).toISOString();
  const said = (over: Partial<Bars>): [boolean, string | null] => { const of = { ...cut, ...over }; return [Boolean(innerLine(of).now), innerEnd(of)]; };
  // The close of that day, the same price, and a close of an earlier day: no piece leads on to that one.
  expect([said({ price: '500', priced_on: on }), said({ price: last.close, priced_on: on }), said({ price: '500', priced_on: '2026-12-01' })]).toEqual([[true, end], [false, null], [false, null]]);
  const day = demo.demoBars('paper', 'NOVA', '1D')!, half = { ...day, bars: day.bars.slice(0, 39), price: '500', priced_at: null };
  expect([innerLine(half).now, innerEnd(half)]).toEqual([[1, 500], '2026-12-28T17:45:00.000Z']);
});

// From here on the whole app, with its timer.
type Json = Record<string, unknown>;
let answers: Record<string, Json | number>, asked: string[], tests = 0, shift = 0;
const count = (path: string): number => asked.filter(p => p === path).length;
const pass = (ms: number): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const open = async (path: string): Promise<void> => { window.history.replaceState(null, '', path); render(<App />); for (let k = 0; k < 6; k++) await pass(1); };
const front = async (): Promise<void> => { fireEvent(document, new Event('visibilitychange')); await pass(0); };
const tap = async (name: string | RegExp): Promise<void> => { fireEvent.click(screen.getByRole('button', { name })); await pass(0); };
const rows = (): string[] => [...document.querySelectorAll('.list .tk')].map(e => e.textContent);
const LINE: Priced = row();
const today = (lines: Lines): Json => { const go = (t: string): string => new Date(Date.parse(t) + shift).toISOString(), part = (p: Lines['shares']): Lines['shares'] => p && { ...p, day: p.day && go(p.day).slice(0, 10), from: go(p.from), to: go(p.to) }; return { as_of: '', mode: 'paper', sample: false, shares: part(lines.shares), coins: part(lines.coins) }; };
const priced = (secondsAgo = 20): { priced_on: string; priced_at: string } => ({ priced_on: new Date().toISOString().slice(0, 10), priced_at: new Date(Date.now() - secondsAgo * 1000).toISOString() });
beforeEach(() => {
  // Each test is on a weekday of its own in November or December: the app keeps its lines for some minutes, as on a phone.
  shift = (tests % 5 + 7 * Math.floor(tests / 5) - 50) * 24 * 60 * MINUTE; tests++;
  vi.useFakeTimers({ now: Date.parse('2026-12-29T15:16:30Z') + shift });
  asked = []; answers = { '/api/lines': today(both), '/api/now': { mode: 'paper', sample: false, unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false, safety: { why: null, buys_stopped: false, no_stop: [] }, mark: 'a', refresh: true } };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = url.split('?')[0]!, body = answers[path] ?? 404; asked.push(path);
    return typeof body === 'number' ? new Response('{}', { status: body }) : Response.json({ ...body, as_of: new Date().toISOString() });
  }));
});
afterEach(() => { vi.restoreAllMocks(); });

test('APP-303: many lines are one request for the whole app, made again after five minutes and never without need; one that fails stops nothing', async () => {
  render(<>{Array.from({ length: 20 }, (_, k) => <DayLine key={k} of={{ ...LINE, ...priced() }} />)}</>); await pass(0);
  expect([count('/api/lines'), document.querySelectorAll('svg.spark .ln-way').length]).toEqual([1, 20]);
  const stop = start(); await pass(0);
  expect(count('/api/lines')).toBe(1);
  answers['/api/lines'] = 503;
  await pass(6 * MINUTE);
  expect([count('/api/lines'), document.querySelectorAll('svg.spark .ln-way').length]).toEqual([2, 20]);
  await front(); await pass(0);
  expect(count('/api/lines')).toBeGreaterThan(2);
  stop();
});
test('APP-303: signed out there is none, and its place stays', async () => {
  answers['/api/lines'] = 401;
  render(<DayLine of={{ ...LINE, ...priced() }} width={90} height={30} />); await pass(0);
  const empty = document.querySelector('svg.spark')!;
  expect([empty.childElementCount, empty.getAttribute('width'), empty.getAttribute('height')]).toEqual([0, '90', '30']);
});
test('APP-303: the dot breathes with a price of now, and not once the exchange has closed or the price is old', async () => {
  const breathes = async (of: Priced): Promise<boolean> => { cleanup(); render(<DayLine of={of} />); await pass(0); expect(document.querySelector('.ln-dot')).toBeTruthy(); return document.querySelector('.ln-breath') !== null; };
  expect([await breathes({ ...LINE, ...priced() }), await breathes({ ...LINE, ...priced(16 * 60) }), await breathes({ ...LINE, ...priced(), priced_at: null })]).toEqual([true, false, false]);
  const last = { ...LINE, priced_on: new Date().toISOString().slice(0, 10) };
  vi.setSystemTime(Date.parse(`${last.priced_on}T21:03:00Z`));
  expect(await breathes({ ...last, priced_at: `${last.priced_on}T20:59:50.000Z` })).toBe(false);
});

const name = (symbol: string, price: string, change_bps: number, over: Partial<DiscoverName> = {}): DiscoverName => ({ symbol, sub: '', logo: null, name: `${symbol} Works`, price, change_bps, ...priced(), group: 'us', sector: 'Energy', trend: ['1', price], call: null, held: false, pinned: false, ...over });
const list = (names: DiscoverName[]): Json => ({ mode: 'paper', sample: false, period: 'today', most: 50, sectors: [{ name: 'Energy', change_bps: 100, trend: ['100', '101'] }], names, movers: [...names].sort((a, b) => Math.abs(b.change_bps) - Math.abs(a.change_bps)).slice(0, 2).map(n => n.symbol), credit: null, ranked_by: 'market_value' } satisfies Omit<Discover, 'as_of'>);
const SIX = (): DiscoverName[] => [name('AAA', '104', 400), name('BBB', '45', -1000), name('CCC', '10', 100, { group: 'global' }), name('DDD', '10', 50, { group: 'global' }), name('XA/USD', '14', 300, { group: 'crypto', sector: null }), name('XB/USD', '3', 20, { group: 'crypto', sector: null })];
const shown = (): [string, string, string, string][] => [...document.querySelectorAll('.row.mover')].map(r => [r.querySelector('.tk')!.textContent, r.querySelector('.num')!.textContent, r.querySelector('.chg')!.textContent, r.querySelector('.spark .ln-dot')?.getAttribute('cy') ?? '']);
test('APP-303: on the open screen price, move and the end of the line go on together every minute, and no row moves from under the finger', async () => {
  answers['/api/discover'] = list(SIX()); await open('/discover');
  expect(shown().map(r => r.slice(0, 3))).toEqual([['BBB', '$45.00', '\u221210.0%'], ['AAA', '$104.00', '+4.0%']]);
  screen.getByText('Lines to 15:00 UK'); expect(document.querySelectorAll('.mover .ln-breath')).toHaveLength(2);
  const was = shown();
  answers['/api/discover'] = list([name('AAA', '110', 1000), name('BBB', '49.5', -100), ...SIX().slice(2)]); await pass(70_000);
  expect(shown().map(r => r.slice(0, 3))).toEqual([['BBB', '$49.50', '\u22121.0%'], ['AAA', '$110.00', '+10.0%']]);
  expect(shown()[0]![3]).not.toBe(was[0]![3]); // and the line ends at the new price
  expect(screen.queryByText('This has changed.')).toBeNull();
  // Back from another app, he sees the newest order.
  await front();
  expect(rows()).toEqual(['AAA', 'XA/USD']);
});
test('APP-303: lines that end on another day say which', async () => {
  const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/London' });
  // Nobody answered overnight: the coins’ lines are yesterday’s, and their prices of this morning.
  vi.setSystemTime(Date.now() + 17 * 60 * MINUTE);
  answers['/api/discover'] = list(SIX().slice(4)); await open('/discover');
  screen.getByText(`Lines to ${day}, 15:00 UK`);
});
test('APP-303: a call that changes is offered, not swapped in, and after Load it the rows are of the newest order', async () => {
  answers['/api/discover'] = list(SIX()); await open('/discover');
  answers['/api/discover'] = list([name('AAA', '150', 5000, { call: 'buy' }), ...SIX().slice(1)]); await pass(70_000);
  expect(shown()[1]![1]).toBe('$104.00');
  await tap('Load it');
  expect(shown().map(r => r[1])).toEqual(['$45.00', '$150.00']);
  await tap('US'); expect(rows()).toEqual(['AAA', 'BBB']);
});
test('APP-304: each group is whole, All stocks opens the whole list with its coins, and the way back stands over it', async () => {
  answers['/api/discover'] = list(SIX()); await open('/discover');
  const heading = (): string => document.querySelector('.h2row h2')!.textContent;
  expect([heading(), rows().length]).toEqual(['Market movers', 2]);
  const seen: [string, string, string[]][] = [];
  for (const group of ['US', 'Global', 'Crypto']) { await tap(group); seen.push([group, heading(), rows()]); }
  expect(seen).toEqual([['US', '2 stocks', ['BBB', 'AAA']], ['Global', '2 stocks', ['CCC', 'DDD']], ['Crypto', '2 coins', ['XA/USD', 'XB/USD']]]);
  await tap('All'); await tap('All stocks');
  expect([heading(), rows()]).toEqual(['6 stocks and coins', ['BBB', 'AAA', 'XA/USD', 'CCC', 'DDD', 'XB/USD']]);
  await tap('Market movers only'); expect([heading(), rows().length]).toEqual(['Market movers', 2]);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'ccc' } }); expect([heading(), rows()]).toEqual(['1 stock', ['CCC']]);
});
test('APP-303: a sector\u2019s tile has the line of its shares, and its name is whole', async () => {
  answers['/api/discover'] = { ...list(SIX().map(n => (n.sector ? { ...n, sector: 'Cars and home goods' } : n))), sectors: [{ name: 'Cars and home goods', change_bps: 100, trend: ['100', '101'] }] }; await open('/discover');
  const tile = screen.getByRole('button', { name: 'Cars and home goods, +1.0%' });
  inside(tile).getByText('Cars and home goods');
  expect(tile.querySelectorAll('.spark :is(.ln-way, .ln-late, .ln-dot)')).toHaveLength(3);
});

test('APP-303: the page of a stock draws a day and a week from finer bars, says up to when they go, and ends at its own price', async () => {
  const asset = { ...demo.demoAsset('paper', 'NOVA')!, sample: false, price: '415', priced_on: '2026-12-28', priced_at: '2026-12-28T18:00:10.000Z' }, day = demo.demoBars('paper', 'NOVA', '1D')!;
  vi.setSystemTime(Date.parse('2026-12-28T18:00:30Z'));
  answers['/api/assets/NOVA'] = asset; answers['/api/assets/NOVA/bars'] = { ...day, sample: false, bars: day.bars.slice(0, 39), average: day.average.slice(0, 39), price: '400' };
  await open('/asset/NOVA'); await tap('1D');
  const chart = (): Element => document.querySelector('.price-pic svg')!;
  expect([document.querySelector('.chart-ends')!.textContent, chart().getAttribute('aria-label'), chart().querySelectorAll('.ln-late').length, chart().querySelectorAll('.ln-breath').length]).toEqual(['14:30Line to 17:45 UK21:00 UK', 'Novaline Systems, 1D: last price $415.00.', 1, 1]);
  openMore(); screen.getByText(/The dashed line is where it ended the day before/); screen.getByText(/15 minutes late/);
  await tap('Show candles');
  expect([document.querySelector('.chart-ends')!.textContent, chart().querySelectorAll('g > rect').length > 39, chart().textContent]).toEqual(['Candles to 17:45 UK', true, expect.stringContaining('16:0018:0020:00')]);
  screen.getByText(/^Each candle is 5 minutes\./);
  cleanup();
  answers['/api/assets/NOVA/bars'] = { ...demo.demoBars('paper', 'NOVA', '1W')!, sample: false };
  await open('/asset/NOVA'); await tap('1W');
  expect(document.querySelector('.chart-ends')!.textContent).toMatch(/^21 Dec.*28 Dec$/);
});
test('APP-303: the advanced chart says how long a candle is, and turns to the days again where there are no finer bars', async () => {
  const first = demo.demoBars('paper', 'NOVA', '3M')!; answers['/api/assets/NOVA/bars'] = { ...first };
  await open('/asset/NOVA/chart'); screen.getByRole('combobox', { name: 'Each candle' });
  answers['/api/assets/NOVA/bars'] = { ...demo.demoBars('paper', 'NOVA', '1D')! }; await tap('1D');
  expect([document.querySelector('.toolbar')!.textContent.startsWith('5 minutes'), screen.queryByText('200-day average')]).toEqual([true, null]);
  answers['/api/assets/NOVA/bars'] = { ...first, range: '1W', bars: first.bars.slice(-5), average: first.average.slice(-5) }; await tap('1W');
  screen.getByRole('combobox', { name: 'Each candle' }); screen.getByText('200-day average');
});

const finger = (): HTMLInputElement => screen.getByRole('slider', { name: 'Prices of the chart' });
const tag = (): string | null => document.querySelector('.fg-tag')?.textContent ?? null;
/** The price a finger, or an arrow key, stands on. */
const point = (k: number): string | null => { fireEvent.change(finger(), { target: { value: String(k) } }); return tag(); };
const said = (v: string): string => `$${Number(v).toFixed(2)}`;
test('APP-303: a finger on a stock\u2019s line reads the closes with their days, and when it is gone the chart is as it was', async () => {
  const asset = demo.demoAsset('paper', 'NOVA')!, { days, prices } = asset.series; answers['/api/assets/NOVA'] = asset;
  await open('/asset/NOVA');
  const before = document.querySelector('.price-pic svg')!.outerHTML;
  expect([tag(), finger().max, finger().getAttribute('aria-valuetext')]).toEqual([null, String(prices.length - 1), '28 Dec: $412.60']);
  expect([days[0], point(0)]).toEqual(['2026-06-29', `${said(prices[0]!)}29 Jun`]);
  expect(point(prices.length - 1)).toBe('$412.6028 Dec');
  fireEvent.blur(finger());
  expect([tag(), document.querySelector('.price-pic svg')!.outerHTML]).toEqual([null, before]);
  cleanup();
  // An answer that the version before this one saved has no days: the line is there, and nothing says a day.
  answers['/api/assets/NOVA'] = { ...asset, series: { ...asset.series, days: undefined } };
  await open('/asset/NOVA');
  expect([document.querySelectorAll('.price-pic .ln-way').length, screen.queryByRole('slider')]).toEqual([1, null]);
});
test('APP-303: within a day a finger reads the end of each bar with its time, and last the newest price with its own', async () => {
  const day = demo.demoBars('paper', 'NOVA', '1D')!, bars = day.bars.slice(0, 39);
  vi.setSystemTime(Date.parse('2026-12-28T18:00:30Z'));
  answers['/api/assets/NOVA'] = { ...demo.demoAsset('paper', 'NOVA')!, sample: false, price: '415', priced_on: '2026-12-28', priced_at: '2026-12-28T18:00:10.000Z' };
  answers['/api/assets/NOVA/bars'] = { ...day, sample: false, bars, average: day.average.slice(0, 39), price: '400' };
  await open('/asset/NOVA'); await tap('1D');
  expect([finger().max, point(0), point(1), point(39), point(40)]).toEqual(['40', `${said(bars[0]!.open)}14:30`, `${said(bars[0]!.close)}14:35`, `${said(bars[38]!.close)}17:45`, '$415.0018:00']);
  await tap('Show candles');
  expect([finger().max, point(0), point(38)]).toEqual(['38', `${said(bars[0]!.close)}14:35`, `${said(bars[38]!.close)}17:45`]);
});
test('APP-303: while a line is being placed on the advanced chart, a tap places it and no finger reads', async () => {
  const bars = demo.demoBars('paper', 'NOVA', '3M')!; answers['/api/assets/NOVA/bars'] = bars;
  await open('/asset/NOVA/chart');
  expect(point(0)).toMatch(new RegExp(`^\\${said(bars.bars[0]!.close)}\\d+ Nov$`));
  await tap('Draw a line');
  expect(screen.queryByRole('slider')).toBeNull();
});
test('APP-303: on Today and Scorecard a finger reads what it was all worth on a day, and nothing while the amounts are hidden', async () => {
  const today = demo.demoToday('paper'), card = demo.demoScorecard('paper', 'all');
  answers['/api/today'] = today; await open('/');
  const chart = (): HTMLElement => document.querySelector<HTMLElement>('.finger')!;
  // On Today the chart is a link, so only a finger reads it; the arrow keys have Scorecard's.
  const touch = (x: number): string | null => { chart().getBoundingClientRect = () => ({ left: 0, width: 362, top: 0, height: 90 }) as DOMRect; chart().setPointerCapture = () => undefined; fireEvent.pointerDown(chart(), { clientX: 10, buttons: 1 }); fireEvent.pointerMove(chart(), { clientX: x, buttons: 1 }); return tag(); };
  expect([screen.queryByRole('slider'), touch(362)]).toEqual([null, '$102,420.0028 Dec']);
  await tap('Hide amounts');
  expect(touch(362)).toBe('\u2022\u2022\u2022\u202228 Dec');
  await tap('Hide amounts'); cleanup();
  answers['/api/scorecard'] = card; await open('/scorecard');
  const { days, pentad_cents: worth } = card.equity;
  expect([days.length, finger().max]).toEqual([worth.length, String(worth.length - 1)]);
  expect(point(0)).toMatch(/^\$[\d,]+\.\d\d\d+ [A-Z][a-z]{2}$/);
});
test('APP-303: a price far below a cent is read like any other, on every chart a finger reads', async () => {
  const tiny = (k: number): string => `0.00000${String(91 + k).padStart(3, '0')}`, asset = demo.demoAsset('paper', 'NOVA')!, day = demo.demoBars('paper', 'NOVA', '1D')!, long = demo.demoBars('paper', 'NOVA', '3M')!, held = demo.demoPosition('paper', 'MERI', '3M')!;
  const small = <B extends { open: string; high: string; low: string; close: string }>(bars: readonly B[]): B[] => bars.map((b, k) => ({ ...b, open: tiny(k % 9), high: tiny(8), low: tiny(0), close: tiny(k % 9) }));
  const none = (average: readonly (string | null)[]): null[] => average.map(() => null);
  answers['/api/assets/NOVA'] = { ...asset, price: tiny(5), series: { ...asset.series, prices: asset.series.prices.map((_, k) => tiny(k % 9)), average: none(asset.series.average) } };
  await open('/asset/NOVA');
  expect([point(0), point(1)]).toEqual([`$${tiny(0)}29 Jun`, expect.stringContaining(`$${tiny(1)}`)]);
  answers['/api/assets/NOVA/bars'] = { ...day, bars: small(day.bars), average: none(day.average), price: tiny(5) }; await tap('1D');
  expect(point(1)).toContain(`$${tiny(0)}`);
  await tap('Show candles'); expect(point(2)).toContain(`$${tiny(2)}`);
  cleanup(); answers['/api/assets/NOVA/bars'] = { ...long, bars: small(long.bars), average: none(long.average), price: tiny(5) };
  await open('/asset/NOVA/chart'); expect(point(3)).toContain(`$${tiny(3)}`);
  cleanup(); answers['/api/positions/MERI'] = { ...held, series: { ...held.series, prices: held.series.prices.map((_, k) => tiny(k % 9)) } };
  await open('/portfolio/MERI'); expect(document.querySelectorAll('.finger .ln-way')).toHaveLength(1);
});
test('APP-303: after a finger has moved across a chart that is a link, Enter opens it', async () => {
  answers['/api/today'] = demo.demoToday('paper'); await open('/');
  const chart = document.querySelector<HTMLElement>('.finger')!, link = chart.querySelector('a')!, at = window.location.pathname; chart.setPointerCapture = () => undefined;
  fireEvent.pointerDown(link, { clientX: 10, buttons: 1 }); fireEvent.pointerMove(link, { clientX: 120, buttons: 1 }); fireEvent.pointerUp(link, { clientX: 120 });
  fireEvent.click(link); expect(window.location.pathname, 'the click that a move across ends with').toBe(at);
  fireEvent.keyDown(link, { key: 'Enter' }); fireEvent.click(link);
  expect(window.location.pathname).toBe(link.getAttribute('href'));
});

test('APP-316: the figures at a chart\u2019s side are even, two to five of them, inside what is drawn, at any size of price', () => {
  expect(evenFigures(317, 412.6)).toEqual([[325, '325'], [350, '350'], [375, '375'], [400, '400']]);
  expect(evenFigures(405.3, 414.2)).toEqual([[407.5, '407.50'], [410, '410.00'], [412.5, '412.50']]);
  expect(evenFigures(70_200, 79_900).map(f => f[1])).toEqual(['72,500', '75,000', '77,500']);
  expect(evenFigures(0.0112, 0.0161).map(f => f[1])).toEqual(['0.012', '0.014', '0.016']);
  expect([evenFigures(5, 5), evenFigures(1, 1.00000001)]).toEqual([[], []]); // a level line has no scale, nor has one that moves by less than a price can
  let seed = 11; const roll = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let round = 0; round < 2_000; round++) {
    const low = 10 ** (roll() * 9 - 4), high = low * (1 + 10 ** (roll() * 4 - 3)), got = evenFigures(low, high), near = (high - low) * 1e-5;
    expect([got.length >= 2, got.length <= 5, got[0]![0] >= low - near, got.at(-1)![0] <= high + near]).toEqual([true, true, true, true]);
    // No two read the same, each says exactly where it stands, and all have as many places.
    expect([new Set(got.map(f => f[1])).size, new Set(got.map(f => f[1].split('.')[1]?.length ?? 0)).size]).toEqual([got.length, 1]);
    for (const [v, words] of got) expect(Number(words.replaceAll(',', ''))).toBe(v);
  }
});
const sideOf = (): (string | null)[] => [...document.querySelectorAll('.price-pic .side text')].map(t => t.textContent);
test('APP-316: a stock\u2019s chart has prices at its side as a line and as candles, apart from the line; the advanced chart and the other charts have none', async () => {
  answers['/api/assets/NOVA'] = demo.demoAsset('paper', 'NOVA')!; answers['/api/assets/NOVA/bars'] = demo.demoBars('paper', 'NOVA', '3M')!;
  await open('/asset/NOVA');
  expect(sideOf()).toEqual(['325', '350', '375', '400']);
  const line = Number(document.querySelector('.price-pic .side line')!.getAttribute('x2')), figure = Number(document.querySelector('.price-pic .side text')!.getAttribute('x')), way = pieces(document.querySelector('.price-pic .ln-way')!.getAttribute('d')!);
  expect(Math.max(...way.map(p => p.at(-2)!))).toBeCloseTo(line, 0);
  expect(figure - line).toBeGreaterThan(4 * 6);
  expect(document.querySelector('.price-pic .side')!.getAttribute('aria-hidden')).toBe('true'); // the chart's own name says the price
  await tap('Show candles');
  // A figure that a tag would lie over is left out.
  expect(sideOf().length).toBeGreaterThanOrEqual(2);
  expect(sideOf().every(t => /^\d+$/.test(t!))).toBe(true);
  cleanup(); await open('/asset/NOVA/chart');
  expect(document.querySelectorAll('.side text')).toHaveLength(0);
});
