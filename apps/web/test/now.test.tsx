// The timer that keeps an open screen current (APP-018), and what it must never do (APP-019).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import type { Now } from '@pentad/shared/schemas';
import { SCREENS } from './screens.ts';

vi.unmock('../src/now.ts');

const MINUTE = 60_000, HOUR = 60 * MINUTE;
type Json = Record<string, unknown>;
const ID = SCREENS.find(s => s.id === '17-review-order')!.api.split('/').at(-1)!;
const sample = (path: string): Json => structuredClone(SCREENS.find(s => s.api.split('?')[0] === path)!.answer);
const quiet: Now = { mode: 'paper', sample: false, as_of: '', unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false, safety: { why: null, buys_stopped: false, no_stop: [] }, mark: 'a', refresh: true };
/** What the Worker answers now: an object, a status, or an answer that never comes. Every request is written down. */
let now: Partial<Now> | number | 'hangs' | 'signed-out', answers: Record<string, Json | number>, asked: { path: string; seen: string | null; method: string }[];
const paths = (path: string): number => asked.filter(a => a.path === path).length;
const pass = (ms: number): Promise<void> => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const page = (state: 'visible' | 'hidden'): void => { vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state); fireEvent(document, new Event('visibilitychange')); };
const net = (on: boolean): void => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(on); fireEvent(window, new Event(on ? 'online' : 'offline')); };
const open = async (path: string): Promise<void> => { window.history.replaceState(null, '', path); render(<App />); await pass(0); };

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2026-12-30T14:00:00Z') });
  now = {}; asked = []; answers = {};
  for (const s of SCREENS) answers[s.api.split('?')[0]!] ??= sample(s.api.split('?')[0]!);
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = url.split('?')[0]!;
    asked.push({ path, seen: new Headers(init.headers).get('pentad-visible'), method: init.method ?? 'GET' });
    const at = new Date().toISOString(), body = path === '/api/now' ? now : answers[path] ?? 404;
    if (body === 'hangs') return new Promise<Response>(() => undefined);
    if (body === 'signed-out') return new Response(null, { status: 401 });
    if (typeof body === 'number') return new Response('{}', { status: body });
    return Response.json(path === '/api/now' ? { ...quiet, as_of: at, ...body } : { ...body, as_of: at });
  }));
});
afterEach(() => { vi.restoreAllMocks(); });

describe('what it asks, and when', () => {
  test('every 30 seconds, every 15 while a run or an order is open, and the screen only when something changed', async () => {
    await open('/notifications');
    expect([paths('/api/now'), paths('/api/notifications')]).toEqual([1, 1]);
    await pass(10 * MINUTE);
    expect([paths('/api/now'), paths('/api/notifications')]).toEqual([21, 1]);
    now = { mark: 'b' }; await pass(30_000);
    expect(paths('/api/notifications')).toBe(2);
    await pass(5 * MINUTE);
    expect(paths('/api/notifications')).toBe(2);
    for (const busy of [{ open_orders: 1 }, { run: { status: 'running' as const, done: 1, total: 9 } }]) {
      now = { mark: 'b', ...busy }; await pass(30_000); asked = [];
      await pass(MINUTE);
      expect(paths('/api/now')).toBe(4);
    }
  });

  /** The answer with these names alone, so that a screen has shares, coins, or both. */
  const pinned = (...symbols: string[]): Json => { const t = sample('/api/today') as { watchlist: Json[] }; return { ...t, watchlist: symbols.map((symbol, k) => ({ ...t.watchlist[k], symbol })) }; };
  test.each([
    [['AAA'], 'shares: by the minute while New York trades, else not', [0, 60, 0]],
    [['BTC/USD'], 'coins: every five minutes, day and night', [12, 12, 12]],
    [['AAA', 'BTC/USD'], 'both: each where it moves', [12, 60, 12]],
  ] as const)('prices of %s, %s', async (symbols, _, want) => {
    answers['/api/today'] = pinned(...symbols);
    const hour = async (at: string): Promise<number> => { vi.setSystemTime(Date.parse(at)); await open('/'); await pass(10_000); asked = []; await pass(HOUR); const n = paths('/api/today'); cleanup(); return n; };
    // The hour before it opens (09:30 in New York), one in the middle, and one on a Saturday. A tick can fall just outside the hour.
    const got = [await hour('2026-12-30T13:15:00Z'), await hour('2026-12-30T16:00:00Z'), await hour('2027-01-02T16:00:00Z')];
    got.forEach((n, k) => { expect(Math.abs(n - want[k]!), got.join()).toBeLessThanOrEqual(1); });
  });

  test('when New York opens or closes, every screen is read once', async () => {
    vi.setSystemTime(Date.parse('2026-12-30T14:20:00Z')); await open('/notifications'); asked = [];
    await pass(9 * MINUTE); expect(paths('/api/notifications')).toBe(0);
    await pass(3 * MINUTE); expect(paths('/api/notifications')).toBe(1);
  });

  test('an approval that lapses while the screen is open: it is read then, and Confirm is not swapped under the finger', async () => {
    const at = (iso: string | undefined, status: string): Json => { const d = sample('/api/proposals/' + ID) as { proposal: Json }; return { ...d, proposal: { ...d.proposal, status, ...(iso && { lapses_at: iso }) } }; };
    answers['/api/proposals/' + ID] = at('2026-12-30T14:07:10.000Z', 'approved'); await open(`/proposals/${ID}/review`); asked = [];
    await pass(7 * MINUTE); expect(paths('/api/proposals/' + ID)).toBe(0);
    answers['/api/proposals/' + ID] = at(undefined, 'awaiting_approval'); await pass(30_000);
    screen.getByText('This has changed.'); screen.getByRole('button', { name: 'Confirm paper order' });
    fireEvent.click(screen.getByRole('button', { name: 'Load it' })); await pass(0);
    screen.getByRole('button', { name: 'Review it again' });
  });

  test('Agents is read every five minutes, for a check that is overdue by the clock alone', async () => {
    await open('/agents'); asked = [];
    await pass(4 * MINUTE + 30_000); expect(paths('/api/agents')).toBe(0);
    await pass(MINUTE); expect(paths('/api/agents')).toBe(1);
    await pass(5 * MINUTE); expect(paths('/api/agents')).toBe(2);
  });

  test('when no newer price may be asked for, the screen says so', async () => {
    answers['/api/today'] = { ...sample('/api/today'), no_newer_prices: true }; await open('/');
    screen.getByText('No newer prices for now');
    openMore();
    screen.getByText('Pentad may ask Alpaca for prices only so often, and that is used up for the moment. The prices you see are the last ones it got.');
  });

  test('nothing while the page is hidden or the phone is offline, and at once when it is back', async () => {
    await open('/notifications');
    page('hidden'); asked = []; await pass(HOUR);
    expect(asked).toEqual([]);
    page('visible'); await pass(0);
    expect([paths('/api/now'), paths('/api/notifications')]).toEqual([1, 1]);
    net(false); asked = []; await pass(HOUR);
    expect(asked).toEqual([]);
    screen.getByText('Not updating since today, 15:00 UK.');
    net(true); await pass(0);
    expect([paths('/api/now'), paths('/api/notifications')]).toEqual([1, 1]);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });
});

describe('when it cannot', () => {
  test('the screen says so and since when, the waits grow to five minutes, and it finds its way back', async () => {
    await open('/notifications'); await pass(2 * MINUTE);
    now = 500; await pass(30_000);
    screen.getByText('Not updating since today, 14:02 UK.');
    asked = []; await pass(59_000); expect(paths('/api/now')).toBe(0);
    await pass(1000); expect(paths('/api/now')).toBe(1);
    await pass(2 * MINUTE); expect(paths('/api/now')).toBe(2);
    asked = []; await pass(HOUR);
    expect(paths('/api/now')).toBeLessThanOrEqual(13);
    now = {}; await pass(5 * MINUTE);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });

  test('a question that never gets an answer counts as an error after 15 seconds', async () => {
    now = 'hangs'; await open('/notifications');
    await pass(14_000); expect(screen.queryByText(/Not updating/)).toBeNull();
    await pass(1000); screen.getByText(/^Not updating since/);
    now = {}; await pass(MINUTE);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });

  test('a screen that could not be read again keeps its figures, says so, and is read until it could', async () => {
    await open('/notifications');
    const before = document.querySelector('.content')?.textContent ?? document.body.textContent;
    answers['/api/notifications'] = 500; now = { mark: 'b' }; await pass(30_000);
    expect(document.body.textContent).toContain('Not updating since');
    expect(screen.queryByText(/Could not load/)).toBeNull();
    expect(before.length).toBeGreaterThan(50);
    answers['/api/notifications'] = sample('/api/notifications'); asked = []; await pass(MINUTE);
    expect(paths('/api/notifications')).toBe(1);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });

  test('switched off it stops on a page that is open, says so, and looks again when the Owner comes back', async () => {
    await open('/notifications');
    now = { refresh: false }; await pass(30_000); asked = [];
    await pass(HOUR);
    expect(asked).toEqual([]);
    screen.getByText(/^Not updating since/);
    now = {}; page('hidden'); page('visible'); await pass(0);
    expect(screen.queryByText(/Not updating/)).toBeNull();
  });

  test('a Worker that does not know the question yet is one that cannot be asked', async () => {
    now = 404; await open('/notifications');
    screen.getByText(/^Not updating since/);
  });

  test('once the sign-in has ended the screen says so, and nothing is asked any more', async () => {
    await open('/proposals');
    now = 'signed-out'; for (const p of Object.keys(answers)) answers[p] = 401;
    await pass(30_000);
    screen.getByText('You are signed out.');
    asked = []; await pass(2 * HOUR); fireEvent.click(document.body); await pass(MINUTE);
    expect(asked).toEqual([]);
    page('hidden'); page('visible'); await pass(MINUTE);
    expect(paths('/api/now')).toBe(0);
  });
});

describe('nobody is looking', () => {
  test('a whole night on an open page is nobody looking in any request, whatever happens meanwhile, and one tap says that somebody is there', async () => {
    await open('/portfolio');
    expect(asked.filter(a => a.path === '/api/portfolio').map(a => a.seen)).toEqual(['1']);
    asked = [];
    for (let k = 0; k < 120; k++) {
      now = k % 5 === 3 ? 500 : { mark: `m${k}` }; answers['/api/portfolio'] = k % 7 === 2 ? 500 : sample('/api/portfolio');
      if (k === 10) net(false); if (k === 11) net(true);
      await pass(5 * MINUTE);
    }
    expect(asked.length).toBeGreaterThan(100);
    expect(asked.filter(a => a.seen !== '0' || a.method !== 'GET')).toEqual([]);
    now = {}; answers['/api/portfolio'] = sample('/api/portfolio'); await pass(5 * MINUTE); asked = [];
    fireEvent.click(document.body); await pass(0);
    expect(asked.some(a => a.path === '/api/portfolio' && a.seen === '1')).toBe(true);
    asked = []; fireEvent.click(document.body); await pass(0);
    expect(asked).toEqual([]); // told just now
  });

  test('the timer\'s own question never says so, not even beside a tap', async () => {
    await open('/portfolio'); await pass(5 * MINUTE); fireEvent.keyDown(document.body, { key: 'a' }); page('hidden'); page('visible'); await pass(MINUTE);
    expect(new Set(asked.filter(a => a.path === '/api/now').map(a => a.seen))).toEqual(new Set(['0']));
  });
});

describe('a card that comes by itself', () => {
  const live = { sample: false, not_normal: [] as string[] };
  test.each([
    ['a difference with Alpaca that stopped trading', '/api/differences', { compared_at: '2026-12-30T14:20:00.000Z', differences: [{ kind: 'cash', alpaca_cents: 100, pentad_cents: 200 }], orders: [], settled: false, can_accept: true }, 'What does not match'],
    ['a new list of names', '/api/universe/waiting', { waiting: { name: '2026-12-30-0123456789abcdef', built_on: '2026-12-30', first: false, counts: { us: 100, global: 30, crypto: 20 }, comes_in: [], goes_out: [], left_out: [], can_use: true }, in_force: { version: 'v', comes_in: 0, goes_out: 0 }, building: false, progress: null, builds_left: 3, failed: null }, 'A list of names is ready'],
  ])('%s: it is drawn, and no request says that somebody looks', async (_, path, answer, label) => {
    const agents = sample('/api/agents') as { switch: Json };
    answers['/api/agents'] = { ...agents, ...live, switch: { on: false, cause: null, at: null, event: null } };
    answers['/api/universe/waiting'] = { mode: 'paper', sample: false, waiting: null, in_force: { version: 'v', comes_in: 0, goes_out: 0 }, building: false, progress: null, builds_left: 3, failed: null };
    await open('/agents'); await pass(20 * MINUTE); asked = [];
    if (path === '/api/differences') answers['/api/agents'] = { ...agents, ...live, switch: { on: true, cause: 'reconciliation', at: '2026-12-30T14:20:00.000Z', event: 'e1' } };
    answers[path] = { mode: 'paper', sample: false, ...answer }; now = { mark: 'b' };
    await pass(MINUTE);
    screen.getByRole('region', { name: label });
    expect(paths(path)).toBeGreaterThan(0);
    expect(asked.filter(a => a.seen !== '0')).toEqual([]);
  });

  test('one that could not be read when it came says so, and does not wait for ever', async () => {
    answers['/api/agents'] = { ...sample('/api/agents'), ...live }; answers['/api/universe/waiting'] = 500;
    await open('/agents');
    screen.getByText('The list of names could not be read.');
  });
});

describe('what a button is about', () => {
  test('no figure of Review order changes by itself, the cash and the market among them', async () => {
    const path = '/api/proposals/' + ID, was = sample(path);
    for (const change of [{ cash_after_cents: 1_234_567_00 }, { cash_before_cents: 1_234_567_00 }, { market: 'open' }]) {
      now = {}; answers[path] = was; await open(`/proposals/${ID}/review`);
      const drawn = document.querySelector('.ordercard')!.textContent;
      answers[path] = { ...was, ...change }; now = { mark: 'b' }; await pass(30_000);
      expect(document.querySelector('.ordercard')!.textContent).toBe(drawn);
      screen.getByText('This has changed.'); cleanup();
    }
  });


  const proposal = (change: Json): Json => { const p = sample('/api/proposals') as { waiting: Json[] }; return { ...p, waiting: [{ ...p.waiting[0], ...change }, ...p.waiting.slice(1)] }; };

  test('stays under the finger: the screen says that it has changed, and loads it when it is asked to', async () => {
    await open('/proposals');
    const name = document.querySelector('article')!.getAttribute('aria-label');
    answers['/api/proposals'] = proposal({ symbol: 'OTHER', id: 'p-other' }); now = { mark: 'b' };
    await pass(30_000);
    expect(document.querySelector('article')!.getAttribute('aria-label')).toBe(name);
    screen.getByText('This has changed.');
    // A tap elsewhere after a while reads the screen again, and swaps nothing either.
    await pass(5 * MINUTE); fireEvent.click(document.body); await pass(0);
    expect(document.querySelector('article')!.getAttribute('aria-label')).toBe(name);
    fireEvent.click(screen.getByRole('button', { name: 'Load it' })); await pass(0);
    expect(document.querySelector('article')!.getAttribute('aria-label')).toContain('OTHER');
    expect(screen.queryByText('This has changed.')).toBeNull();
  });

  test.each([['/discover', '/api/discover', 'names'], ['/calendar', '/api/calendar', 'days'], ['/news', '/api/news', 'edition']])('%s: rows with a button keep their order until the Owner loads the new one', async (path, api, rows) => {
    await open(path);
    const marks = (): (string | null)[] => [...document.querySelectorAll('button')].filter(b => !b.closest('.toast')).map(b => b.getAttribute('aria-label'));
    const drawn = marks(), was = answers[api] as Json; expect(drawn.length).toBeGreaterThan(1);
    // The news page has its rows in several lists, one below the other.
    const turned = (v: unknown): unknown => (Array.isArray(v) ? [...v].reverse() : Object.fromEntries(Object.entries(v as Json).map(([k, x]) => [k, Array.isArray(x) ? turned(x) : x])));
    expect(JSON.stringify(turned(was[rows])), rows).not.toBe(JSON.stringify(was[rows]));
    answers[api] = { ...was, [rows]: turned(was[rows]) }; now = { mark: 'b' }; await pass(30_000);
    expect(marks()).toEqual(drawn);
    screen.getByText('This has changed.');
  });

  test('"This has changed" stays when an older answer comes in after the newer one', async () => {
    await open('/proposals');
    const was = answers['/api/proposals']!, plain = vi.mocked(fetch).getMockImplementation()!; let late: ((r: Response) => void) | null = null;
    vi.mocked(fetch).mockImplementation((url, init) => ((url as string) === '/api/proposals' && !late ? new Promise(done => { late = done; }) : plain(url, init)));
    now = { mark: 'b' }; await pass(30_000); // this read hangs; after fifteen seconds the timer goes on without it
    answers['/api/proposals'] = proposal({ qty: '99' }); await pass(90_000);
    screen.getByText('This has changed.');
    await act(async () => { late!(Response.json({ ...(was as Json), as_of: '2026-12-30T14:00:00.000Z' })); await vi.advanceTimersByTimeAsync(0); });
    screen.getByText('This has changed.');
  });

  test('when it is as it was again, nothing is said', async () => {
    await open('/proposals');
    const was = answers['/api/proposals']!;
    answers['/api/proposals'] = proposal({ qty: '99' }); now = { mark: 'b' }; await pass(30_000); screen.getByText('This has changed.');
    answers['/api/proposals'] = was; now = { mark: 'c' }; await pass(30_000); expect(screen.queryByText('This has changed.')).toBeNull();
  });

  const agents = (on: boolean, event = 'e1'): Json => { const a = sample('/api/agents') as { switch: Json }; return { ...a, sample: true, switch: { ...a.switch, on, event: on ? event : null, cause: on ? 'no_stop' : null, at: on ? '2026-12-30T14:00:00.000Z' : null } }; };

  test('a stop that comes by itself shows at once, and never turns an open "Stop" into "Resume"', async () => {
    answers['/api/agents'] = agents(false); await open('/agents');
    fireEvent.click(screen.getByRole('button', { name: 'Stop all trading' }));
    const question = document.querySelector('dialog')!.textContent;
    answers['/api/agents'] = agents(true); now = { mark: 'b' }; await pass(30_000);
    screen.getByRole('heading', { name: 'Trading is stopped', hidden: true });
    expect(document.querySelector('dialog')!.textContent).toBe(question);
  });

  test('when trading goes on, Stop is there at once', async () => {
    answers['/api/agents'] = agents(true); await open('/agents');
    answers['/api/agents'] = agents(false); now = { mark: 'b' }; await pass(30_000);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Stop all trading' }).disabled).toBe(false);
    cleanup();
    answers['/api/agents'] = agents(true); now = {}; await open('/agents');
    answers['/api/agents'] = agents(true, 'e2'); now = { mark: 'c' }; await pass(30_000);
    screen.getByText('This has changed.'); // Resume would end another stop than the one that is shown
  });
});

test('an older answer never takes the place of a newer one', async () => {
  const late: ((r: Response) => void)[] = [], plain = vi.mocked(fetch).getMockImplementation()!;
  const value = (cents: number): Json => ({ ...sample('/api/portfolio'), value_cents: cents, as_of: '2026-12-30T14:00:00.000Z' });
  await open('/portfolio');
  vi.mocked(fetch).mockImplementation((url, init) => ((url as string) === '/api/portfolio' ? new Promise(done => { late.push(done); }) : plain(url, init)));
  page('hidden'); page('visible'); await pass(0);
  page('hidden'); page('visible'); await pass(0);
  expect(late).toHaveLength(2);
  await act(async () => { late[1]!(Response.json(value(222_222_00))); await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { late[0]!(Response.json(value(111_111_00))); await vi.advanceTimersByTimeAsync(0); });
  expect(document.body.textContent).toContain('222,222');
  expect(document.body.textContent).not.toContain('111,111');
});
