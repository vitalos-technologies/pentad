// Screen 21 (APP-125), what is new since the last visit on Today (APP-126), and the list both stand on (APP-253).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { Activity, type ActivityFilter } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { refresh } from '../src/api.ts';

type Item = Activity['items'][number];
const item = (n: number, over: Partial<Item> = {}): Item => ({ id: `i${n}`, kind: 'system', at: `2026-12-${String(28 - Math.floor(n / 10)).padStart(2, '0')}T${String(20 - (n % 10)).padStart(2, '0')}:00:00.000Z`, text: `Line ${n}.`, amount_cents: null, name: null, link: '/agents', ...over });
const page = (items: Item[], next: string | null = null): Activity => Activity.parse({ as_of: '2026-12-28T21:42:00.000Z', mode: 'paper', sample: false, items, next });
let asked: string[] = [];
type Answer = object | number | 'offline';
/** `list` answers for Activity; everything else is the sample's, or not there. */
const serve = (list: (url: URL) => Answer): void => {
  asked = [];
  vi.mocked(fetch).mockImplementation(async input => {
    const url = new URL(input as string, 'http://x');
    if (url.pathname === '/api/today') return new Response(JSON.stringify(demo.demoToday('paper')));
    if (url.pathname !== '/api/activity') return new Response('{}', { status: 404 });
    asked.push(url.search);
    const got = list(url);
    if (got === 'offline') throw new TypeError('offline');
    return typeof got === 'number' ? new Response('{}', { status: got }) : new Response(JSON.stringify(got));
  });
};
const sample = (url: URL): Answer => demo.demoActivity('paper', url.searchParams.get('filter') as ActivityFilter, url.searchParams.get('before') ?? undefined);
const open = (path = '/activity'): void => { window.history.replaceState(null, '', path); render(<App />); };
const lines = (): string[] => [...document.querySelectorAll('.act-text')].map(e => e.textContent);
const tap = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
const scrolled = (y: number): void => { Object.defineProperty(window, 'scrollY', { value: y, configurable: true }); };
beforeEach(() => scrolled(0));
afterEach(() => { vi.restoreAllMocks(); });

test('the sample passes the schema, and stands by day with its times, amounts and links', async () => {
  Activity.parse(demo.demoActivity('paper'));
  serve(sample); open();
  await screen.findByText('The daily run finished.');
  expect(screen.getByText('Sample data')).toBeTruthy();
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['28 Dec', '23 Dec', '18 Dec']);
  const run = screen.getByText('The daily run finished.').closest('a')!;
  expect([run.getAttribute('href'), run.textContent]).toEqual(['/runs/latest', 'The daily run finished.21:42 UK']);
  expect(screen.getByText('$2,510.00').closest('a')!.textContent).toContain('KITE sold');
});

test('each filter asks for its own list, stays chosen, and says when there is nothing', async () => {
  serve(sample); open();
  await screen.findByText('The daily run finished.');
  tap('Orders');
  expect([lines(), document.querySelector('[aria-busy]') !== null]).toEqual([[], true]); // no other filter's lines under this one
  await vi.waitFor(() => expect(lines().length).toBeGreaterThan(3));
  expect(screen.queryByText('The daily run finished.')).toBeNull();
  tap('System');
  await screen.findByText('Nothing yet.');
  expect(asked).toEqual(['?filter=all', '?filter=orders', '?filter=system']);
  cleanup(); render(<App />); // loaded again
  await screen.findByText('Nothing yet.');
  expect(screen.getByRole('button', { name: 'System' }).getAttribute('aria-pressed')).toBe('true');
});

test('older pages come below, each line once, until there are no more', async () => {
  const pages: Record<string, Activity> = { '': page([item(1), item(2)], '2026-12-28T18:00:00Z~i2'), '2026-12-28T18:00:00Z~i2': page([item(2), item(3)], '2026-12-28T17:00:00Z~i3'), '2026-12-28T17:00:00Z~i3': page([item(14)]) };
  serve(url => pages[url.searchParams.get('before') ?? '']!); open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Line 3.');
  expect(lines()).toEqual(['Line 1.', 'Line 2.', 'Line 3.']);
  tap('Show older');
  await screen.findByText('Line 14.');
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
  expect(asked[1]).toBe('?filter=all&before=2026-12-28T18%3A00%3A00Z~i2');
});

test('an older page that does not come says so, keeps what is there, and can be tried again', async () => {
  let down = true;
  serve(url => (!url.searchParams.has('before') ? page([item(1)], '2026-12-28T19:00:00Z~i1') : down ? 500 : page([item(2)]))); open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Older rows could not load. Tap again.');
  expect(lines()).toEqual(['Line 1.']);
  down = false;
  tap('Show older');
  await screen.findByText('Line 2.');
  expect(screen.queryByText('Older rows could not load. Tap again.')).toBeNull();
});

test('what comes while somebody reads further down waits for their word; at the top it is there at once', async () => {
  let items = [item(2), item(3)];
  serve(url => (url.searchParams.has('before') ? page([item(4)]) : page(items, '2026-12-28T17:00:00Z~i3'))); open();
  await screen.findByText('Line 2.');
  tap('Show older');
  await screen.findByText('Line 4.');
  scrolled(400);
  items = [item(1), item(2)];
  refresh();
  await screen.findByText('This has changed.');
  expect(lines()).toEqual(['Line 2.', 'Line 3.', 'Line 4.']);
  tap('Load it');
  expect(lines()).toEqual(['Line 1.', 'Line 2.']);
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
  scrolled(0);
  items = [item(0), item(1)];
  refresh();
  await screen.findByText('Line 0.');
  expect(screen.queryByText('This has changed.')).toBeNull();
});

test('the same answer again leaves the older pages where they are', async () => {
  serve(url => (url.searchParams.has('before') ? page([item(2)]) : page([item(1)], '2026-12-28T19:00:00Z~i1'))); open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Line 2.');
  const before = asked.length;
  refresh();
  await vi.waitFor(() => expect(asked.length).toBe(before + 1));
  await new Promise(done => { setTimeout(done); });
  expect(lines()).toEqual(['Line 1.', 'Line 2.']);
});

test('offline the saved list stands, and older pages need a connection', async () => {
  let down = false;
  serve(() => (down ? 'offline' : page([item(1)], '2026-12-28T19:00:00Z~i1'))); open();
  await screen.findByText('Line 1.');
  down = true;
  refresh();
  await screen.findByText(/^No answer from Pentad\. Saved today/); // the phone has a connection
  expect(lines()).toEqual(['Line 1.']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Show older' }).disabled).toBe(true);
  expect(screen.getByText('Needs a connection.')).toBeTruthy();
});

test('amounts follow the eye, and a line about no screen of the app is no link', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  serve(() => page([item(1, { amount_cents: 251_000, link: '/orders/a' }), item(2, { link: '/nowhere' })])); open();
  await screen.findByText('Line 2.');
  expect(document.body.textContent).not.toContain('2,510');
  expect(screen.getByText('Line 1.').closest('a')!.getAttribute('href')).toBe('/orders/a');
  expect(screen.getByText('Line 2.').closest('a')).toBeNull();
});

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
const was = (last: string, since: string | null = null): void => localStorage.setItem('pentad:visit', JSON.stringify({ last, since }));

test('Today: at most three lines from after the last visit, and the way to all of it', async () => {
  was(ago(60));
  serve(() => page([1, 5, 10, 20].map(m => item(m, { at: ago(m) })).concat(item(90, { at: ago(90) })))); open('/');
  await screen.findByText('Since your last visit');
  expect(lines()).toEqual(['Line 1.', 'Line 5.', 'Line 10.']);
  expect(screen.getByRole('link', { name: 'All activity' }).getAttribute('href')).toBe('/activity');
});

test.each([
  ['nothing is new', (): void => was(ago(60)), 90, 1], ['it is the first visit', (): void => undefined, 1, 0], ['they were away for nine minutes', (): void => was(ago(9)), 1, 0], ['what is kept is no visit', (): void => localStorage.setItem('pentad:visit', '{"last":7}'), 1, 0],
] as const)('Today: no block when %s', async (_, before, minutes, reads) => {
  before();
  serve(() => page([item(1, { at: ago(minutes) })])); open('/');
  await screen.findByText('$102,420');
  await vi.waitFor(() => expect(asked).toHaveLength(reads));
  await new Promise(done => { setTimeout(done); });
  expect(screen.queryByText('Since your last visit')).toBeNull();
});

test('within one visit the time it began to count from stays, also after the app is loaded again', async () => {
  was(ago(60));
  serve(() => page([item(1, { at: ago(30) })])); open('/');
  await screen.findByText('Line 1.');
  cleanup(); render(<App />);
  await screen.findByText('Line 1.');
});

test('Today stands without the block when Activity does not answer', async () => {
  was(ago(60));
  serve(() => 500); open('/');
  await screen.findByText('$102,420');
  await vi.waitFor(() => expect(asked).toHaveLength(1));
  expect(screen.queryByText('Since your last visit')).toBeNull();
  expect(screen.queryByText(/could not load/i)).toBeNull();
});
