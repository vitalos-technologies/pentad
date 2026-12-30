// The list of rows by day that every such screen is made of (APP-253), on a screen that exists only here.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { refresh } from '../src/api.ts';
import { DayList, ListRow, ListSearch, type Page } from '../src/components/day-list.tsx';
import { Chips } from '../src/components/parts.tsx';
import { Screen } from '../src/components/screen.tsx';
import { isText, oneOf, useKept } from '../src/router.tsx';

interface Row { id: string; at: string; text: string; to?: string }
const row = (n: number, day = 28, over: Partial<Row> = {}): Row => ({ id: `r${n}`, at: `2026-12-${day}T${20 - n}:00:00.000Z`, text: `Line ${n}.`, ...over });
type Answer = Page<Row> & { sample: boolean };
const page = (items: Row[], next: string | null = null): Answer => ({ mode: 'paper', sample: false, as_of: '2026-12-28T21:42:00.000Z', items, next });

const KINDS = ['All', 'Some'] as const;
const List = () => {
  const [kind, choose] = useKept<(typeof KINDS)[number]>('kind', 'All', oneOf(KINDS)), [q, search] = useKept('q', '', isText);
  const address = (before?: string): string => `/api/list?${new URLSearchParams({ kind, ...(q && { q }), ...(before !== undefined && { before }) }).toString()}`;
  return (
    <Screen<Answer> id="19-order-history" path={address()} title={{ text: 'List' }} loading={<div aria-busy="true" />} chooses={<><ListSearch label="Search the list" value={q} onChange={search} /><Chips label="Kind" chips={[...KINDS]} value={kind} onChange={choose} /></>}>
      {(data, offline) => <DayList key={`${kind} ${q}`} first={data} older={address} offline={offline} empty={q ? 'Nothing found.' : 'Nothing yet.'} row={i => <ListRow mark={null} text={i.text} sub="x" to={i.to ?? null} />} />}
    </Screen>
  );
};

let asked: string[] = [];
const serve = (answer: (q: URLSearchParams) => Answer | number | 'offline' | Promise<Answer>): void => {
  asked = [];
  vi.mocked(fetch).mockImplementation(async input => {
    const url = new URL(input as string, 'http://x');
    if (url.pathname !== '/api/list') return new Response('{}', { status: 404 });
    asked.push(url.search);
    const got = await answer(url.searchParams);
    if (got === 'offline') throw new TypeError('offline');
    return typeof got === 'number' ? new Response('{}', { status: got }) : new Response(JSON.stringify(got));
  });
};
const open = (): void => { window.history.replaceState(null, '', '/orders'); render(<List />); };
const lines = (): string[] => [...document.querySelectorAll('.act-text')].map(e => e.textContent);
const tap = (name: string): void => { fireEvent.click(screen.getByRole('button', { name })); };
const scrolled = (y: number): void => { Object.defineProperty(window, 'scrollY', { value: y, configurable: true }); };
beforeEach(() => scrolled(0));
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

test('rows stand by day, and older pages come below, each row once, until there are no more', async () => {
  const pages: Record<string, Answer> = { '': page([row(1), row(2)], 'a'), a: page([row(2), row(3, 27)], 'b'), b: page([row(4, 27)]) };
  serve(q => pages[q.get('before') ?? '']!); open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Line 3.');
  tap('Show older');
  await screen.findByText('Line 4.');
  expect(lines()).toEqual(['Line 1.', 'Line 2.', 'Line 3.', 'Line 4.']);
  expect(screen.getAllByRole('heading', { level: 2 }).map(h => h.textContent)).toEqual(['28 Dec', '27 Dec']);
  expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
});

test('an older page that does not come says so, keeps the rows, and can be tried again', async () => {
  let down = true;
  serve(q => (!q.has('before') ? page([row(1)], 'a') : down ? 500 : page([row(2)]))); open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Could not load. Try again.');
  expect(lines()).toEqual(['Line 1.']);
  down = false;
  tap('Show older');
  await screen.findByText('Line 2.');
});

test('an older page that only the phone still has is no fresh one: it is not shown as if it were', async () => {
  let down = false;
  serve(q => (down ? 'offline' : q.has('before') ? page([row(2)]) : page([row(1)], 'a')));
  open();
  await screen.findByText('Line 1.');
  tap('Show older');
  await screen.findByText('Line 2.'); // now the phone has a copy of that page
  cleanup(); open();
  await screen.findByText('Line 1.');
  down = true;
  tap('Show older');
  await screen.findByText('Could not load. Try again.');
  expect(lines()).toEqual(['Line 1.']);
});

test('the sign-in has ended when an older page is asked for: the screen says so', async () => {
  let ended = false;
  serve(() => (ended ? 401 : page([row(1)], 'a'))); open();
  await screen.findByText('Line 1.');
  ended = true;
  tap('Show older');
  await screen.findByText('You are signed out.');
  expect(lines()).toEqual([]);
});

test('an older page that comes after the list began anew does not get into it', async () => {
  let late: ((a: Answer) => void) | null = null, first = page([row(3)], 'a');
  serve(q => (q.has('before') ? new Promise(done => { late = done; }) : first)); open();
  await screen.findByText('Line 3.');
  tap('Show older');
  first = page([row(1)], 'b');
  refresh();
  await screen.findByText('Line 1.');
  late!(page([row(4)]));
  await new Promise(done => { setTimeout(done); });
  expect(lines()).toEqual(['Line 1.']);
});

test('new rows never move what is being read: they wait for a tap, and at the top they are there at once', async () => {
  let items = [row(2), row(3)];
  serve(() => page(items)); open();
  await screen.findByText('Line 2.');
  scrolled(400);
  items = [row(1), row(2)];
  refresh();
  await screen.findByText('This has changed.');
  expect(lines()).toEqual(['Line 2.', 'Line 3.']);
  tap('Load it');
  expect(lines()).toEqual(['Line 1.', 'Line 2.']);
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, 0);
  scrolled(0);
  items = [row(0), row(1)];
  refresh();
  await screen.findByText('Line 0.');
  expect(screen.queryByText('This has changed.')).toBeNull();
});

test('another filter begins with the blocks and never with the rows before it, and a late answer to the old one changes nothing', async () => {
  let late: ((a: Answer) => void) | null = null;
  serve(q => (q.get('kind') === 'Some' ? page([]) : late === null ? new Promise(done => { late = done; }) : page([row(1)]))); open();
  await vi.waitFor(() => expect(late).not.toBeNull());
  tap('Some');
  await screen.findByText('Nothing yet.');
  late!(page([row(9)]));
  await new Promise(done => { setTimeout(done); });
  expect(lines()).toEqual([]);
  tap('All');
  expect([lines(), screen.queryByText('Nothing yet.'), document.querySelector('[aria-busy]') !== null]).toEqual([[], null, true]);
  await screen.findByText('Line 1.');
});

test('the search asks the Worker once after a pause, at once at Enter, and goes into the older pages too', async () => {
  serve(q => (q.get('q') === 'none' ? page([]) : page([row(1)], q.has('before') ? null : 'a'))); open();
  await screen.findByText('Line 1.');
  const field = screen.getByRole('searchbox', { name: 'Search the list' });
  for (const value of ['n', 'no', 'nova ']) fireEvent.change(field, { target: { value } });
  await new Promise(done => { setTimeout(done, 100); });
  expect(asked).toEqual(['?kind=All']);
  await vi.waitFor(() => expect(asked).toEqual(['?kind=All', '?kind=All&q=nova']));
  fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
  await vi.waitFor(() => expect(asked.at(-1)).toBe('?kind=All&q=nova&before=a'));
  fireEvent.change(field, { target: { value: 'none' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(asked.at(-1)).toBe('?kind=All&q=none');
  await screen.findByText('Nothing found.');
  expect((field as HTMLInputElement).value).toBe('none');
});

test('offline the saved rows stand, and older ones need a connection', async () => {
  let down = false;
  serve(() => (down ? 'offline' : page([row(1)], 'a'))); open();
  await screen.findByText('Line 1.');
  down = true;
  refresh();
  await screen.findByText(/^Offline\. Saved today/);
  expect(lines()).toEqual(['Line 1.']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Show older' }).disabled).toBe(true);
});

test('only an address of the app is a link', async () => {
  const to = ['/orders/1', '/agents#stop', 'https://example.com', '//example.com', '//orders', '/nowhere', 'javascript:void 0'];
  serve(() => page(to.map((t, k) => row(k, 28, { to: t })))); open();
  await screen.findByText('Line 1.');
  expect([...document.querySelectorAll('.dayrow a')].map(a => a.getAttribute('href'))).toEqual(['/orders/1', '/agents#stop']);
});
