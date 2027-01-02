// Pentad Learn: the lessons, and when it asks somebody back (APP-291 to 293).
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoPasskeys } from '@pentad/shared/demo';
import type { Now } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { suggested } from '../src/learn/ask.tsx';
import { doneOnes, markDone } from '../src/learn/done.ts';
import { LESSONS, PATHS } from '../src/learn/paths.ts';
import { asked, due, learning, reminds, setReminds } from '../src/learn/remind.ts';
import { articlePath, find } from '../src/help/articles.ts';

const DAY = 86_400_000, NOON = Date.parse('2026-12-20T12:00:00Z');
const timer = vi.hoisted(() => ({ now: null as Now | null }));
vi.mock('../src/now.ts', async load => ({ ...(await load<object>()), start: () => undefined, useTimer: () => ({ works: true, since: null, now: timer.now }) }));
const quiet: Now = { as_of: '2026-12-20T12:00:00Z', mode: 'paper', sample: true, refresh: true, unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false, safety: { why: null, buys_stopped: false, no_stop: [] }, mark: 'a' };
const pop = (): HTMLElement | null => document.querySelector('.pop');
beforeEach(() => { timer.now = quiet; });

test('every lesson is written, short, and answers what it asks', () => {
  expect(PATHS.map(p => p.lessons.length)).toEqual([4, 4, 4, 4, 4]);
  expect(new Set(LESSONS.map(([, l]) => l.id)).size).toBe(20);
  const words = (s: string): number => s.split(/\s+/).length, long: string[] = [];
  for (const [, l] of LESSONS) {
    const { cards } = l;
    if (cards.length < 5 || cards.length > 6 || cards.at(-1)?.kind !== 'ask' || !cards.some(c => c.title === 'In Pentad')) long.push(`${l.id}: its cards`);
    if (words(l.keep) > 14) long.push(`${l.id}: keep`);
    const more = l.more.split('/')[1] ?? '';
    if (!find(more) || articlePath(more) !== `/help/${l.more}`) long.push(`${l.id}: no article ${l.more}`);
    for (const c of cards) {
      if (c.kind === 'ask' ? words(c.why) > 25 || c.answers.some(a => words(a) > 7) : words(c.text) > 25 || words(c.title) > 6) long.push(`${l.id}: ${c.title}`);
    }
  }
  expect(long).toEqual([]);
  const right = LESSONS.flatMap(([, l]) => l.cards.flatMap(c => (c.kind === 'ask' ? [c.right] : [])));
  for (const k of [0, 1, 2]) expect(right.filter(r => r === k).length).toBeGreaterThan(right.length / 6);
});

test('it finds the next lesson: where a path was begun, otherwise the first, and nothing for whoever has done them all', () => {
  const next = (...done: string[]): string | undefined => suggested(new Set(done))?.[1].id, ids = LESSONS.map(([, l]) => l.id);
  expect(next()).toBe(ids[0]);
  expect(next('candles')).toBe('the-line');
  expect(next(...PATHS[0]!.lessons.map(l => l.id))).toBe(PATHS[1]!.lessons[0]!.id);
  expect(next(...ids)).toBeUndefined();
});

test('it asks a day after the first look, then after 3, 7 and 14 days, sooner again once a lesson is opened, and never when it is off', () => {
  const days = (from: number): number => { let d = 0; while (!due(from + d * DAY)) d++; return d; };
  expect(days(NOON)).toBe(1);
  let at = NOON + DAY;
  for (const wait of [7, 14, 14]) { asked(at); expect(days(at)).toBe(wait); at += wait * DAY; }
  learning(at);
  expect(days(at)).toBe(3);
  setReminds(false, at);
  expect([due(at + 400 * DAY), reminds()]).toEqual([false, false]);
  setReminds(true, at);
  expect(days(at)).toBe(3);
});

const open = async (path: string, more: object = {}): Promise<void> => {
  cleanup();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/passkeys' ? new Response(JSON.stringify({ ...demoPasskeys('paper'), sample: false, notices: [], ...more })) : new Response('{}', { status: 404 })));
  window.history.replaceState(null, '', path);
  render(<App />);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
  // First the passkeys' answer, then the four seconds in which somebody settles.
  for (const ms of [500, 5000, 500]) await act(() => vi.advanceTimersByTimeAsync(ms));
};
const wants = (): void => localStorage.setItem('pentad:learn-ask', JSON.stringify({ at: Date.now() - 5 * DAY, ignored: 0, off: false }));

test('it comes over a calm screen, leads to the lesson, and then rests', async () => {
  wants();
  await open('/watchlist');
  await vi.waitFor(() => expect(pop()?.textContent).toContain(LESSONS[0]![1].title));
  expect(due()).toBe(false);
  fireEvent.click(pop()!.querySelector('a')!);
  expect([window.location.pathname, pop()]).toEqual([`/learn/${LESSONS[0]![1].id}`, null]);
  await screen.findByRole('heading', { level: 1, name: LESSONS[0]![1].title });
  expect(JSON.parse(localStorage.getItem('pentad:learn-ask')!)).toMatchObject({ ignored: 0, off: false });
});

test('it never comes where money or safety is open', async () => {
  const none = async (path: string, now: Partial<Now>, keys: object = {}): Promise<void> => { wants(); timer.now = { ...quiet, ...now }; await open(path, keys); expect(pop(), JSON.stringify([path, now, keys])).toBeNull(); };
  for (const path of ['/proposals', '/agents', '/settings/limits', '/learn']) await none(path, {});
  await none('/', { stopped: true });
  await none('/', { safety: { ...quiet.safety, buys_stopped: true } });
  await none('/news', { safety: { ...quiet.safety, no_stop: [{ symbol: 'NVDA', placing: false }] } });
  await none('/', { safety: { ...quiet.safety, no_stop: null } });
  await none('/', { waiting: 1 });
  await none('/', { open_orders: 1 });
  await none('/', { run: { status: 'running', done: 1, total: 150 } });
  const at = (h: number): string => new Date(Date.now() + h * 3_600_000).toISOString();
  await none('/', {}, { reset: { asked_at: at(-1), opens_at: at(23), closes_at: at(47) } });
});

test('a finished lesson lights its blade, on this phone only', () => {
  markDone('candles');
  markDone('no-such-lesson');
  expect([...doneOnes()]).toEqual(['candles']);
});
