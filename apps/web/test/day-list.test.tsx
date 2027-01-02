// The list of rows by day that every such screen is made of (APP-253), on a screen that exists only here.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { refresh } from '../src/api.ts';
import { DayList, ListRow, ListSearch, type Page, inLine } from '../src/components/day-list.tsx';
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
  await screen.findByText('Older rows could not load. Tap again.');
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
  await screen.findByText('Older rows could not load. Tap again.');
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

const NAMES = [['NOVA', 'Novaline Systems'], ['NOV', 'Something'], ['MERI', 'Meridian Nova'], ['BTC/USD', 'Bitcoin · Crypto'], ...'ABCDEFG'.split('').map(x => [`Z${x}`, 'Zebra'])].map(([symbol, sub]) => ({ symbol, sub, logo: null }));
/** The list as before, and the names for the field. */
const withNames = (answer: (q: URLSearchParams) => Answer, names: () => number = () => 200): string[] => {
  serve(answer);
  const list = vi.mocked(fetch).getMockImplementation()!, all: string[] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => { all.push(url as string); return url === '/api/names' ? new Response(JSON.stringify({ mode: 'paper', sample: false, as_of: '2026-12-28T21:42:00.000Z', names: NAMES }), { status: names() }) : list(url, init); });
  return all;
};
const picks = (): string[] => [...(document.querySelector('[aria-label="Stocks and coins"]')?.children ?? [])].map(e => e.textContent);

test('what is typed finds names on the phone and is never sent; the picked ticker is, into the older pages too', async () => {
  const all = withNames(q => (q.get('q') === 'MERI' ? page([]) : page([row(1)], q.has('before') ? null : 'a'))); open();
  await screen.findByText('Line 1.');
  expect(all).not.toContain('/api/names'); // nobody has touched the field
  const field = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Search the list' });
  fireEvent.focus(field);
  for (const value of ['n', 'no', 'nov ']) fireEvent.change(field, { target: { value } });
  await vi.waitFor(() => expect(picks()).toEqual(['NOV', 'NOVA', 'MERI']));
  expect(asked).toEqual(['?kind=All']);
  fireEvent.click(screen.getByRole('button', { name: 'NOVA, Novaline Systems' }));
  expect([field.value, picks()]).toEqual(['NOVA', []]);
  fireEvent.click(await screen.findByRole('button', { name: 'Show older' }));
  await vi.waitFor(() => expect(asked).toEqual(['?kind=All', '?kind=All&q=NOVA', '?kind=All&q=NOVA&before=a']));
  fireEvent.change(field, { target: { value: 'meridian' } });
  expect(asked).toHaveLength(3); // the list stays until another is picked
  fireEvent.keyDown(field, { key: 'Enter' });
  await screen.findByText('Nothing found.');
  fireEvent.change(field, { target: { value: '' } });
  await screen.findByText('Line 1.');
  expect(asked.slice(3)).toEqual(['?kind=All&q=MERI', '?kind=All']);
  expect(all.filter(u => u === '/api/names')).toHaveLength(1);
  expect(all.join(' ')).not.toMatch(/nov |meridian/i);
});

test('six names at most to pick from, and it says when none fits', async () => {
  withNames(() => page([row(1)])); open();
  await screen.findByText('Line 1.');
  const field = screen.getByRole('searchbox');
  fireEvent.change(field, { target: { value: 'zeb' } });
  await vi.waitFor(() => expect(picks()).toEqual(['ZA', 'ZB', 'ZC', 'ZD', 'ZE', 'ZF']));
  fireEvent.change(field, { target: { value: 'btc/usd' } });
  expect(picks()).toEqual(['BTC/USD']);
  fireEvent.change(field, { target: { value: 'xx' } });
  expect(screen.getByRole('status').textContent).toBe('No stock or coin begins with that.');
  fireEvent.keyDown(field, { key: 'Enter' });
  expect(asked).toEqual(['?kind=All']);
});

test('names that do not come are said, and asked for again at the next letter', async () => {
  let status = 500;
  withNames(() => page([row(1)]), () => status); open();
  await screen.findByText('Line 1.');
  const field = screen.getByRole('searchbox');
  fireEvent.change(field, { target: { value: 'n' } });
  await screen.findByText('The list could not be loaded. Type again to try.');
  status = 200;
  fireEvent.change(field, { target: { value: 'no' } });
  await vi.waitFor(() => expect(picks()).toHaveLength(3));
  expect(screen.queryByText(/could not be loaded/)).toBeNull();
});

test('the sign-in has ended when the names are asked for: the screen says so', async () => {
  let status = 200;
  const list = (): Answer => page([row(1)]);
  withNames(list, () => status); open();
  await screen.findByText('Line 1.');
  status = 401;
  vi.mocked(fetch).mockImplementation(async () => new Response('{}', { status }));
  fireEvent.focus(screen.getByRole('searchbox'));
  await screen.findByText('You are signed out.');
  expect(lines()).toEqual([]);
});

test('offline the saved rows stand, and older ones need a connection', async () => {
  let down = false;
  serve(() => (down ? 'offline' : page([row(1)], 'a'))); open();
  await screen.findByText('Line 1.');
  down = true;
  refresh();
  await screen.findByText(/^No answer from Pentad\. Saved today/);
  expect(lines()).toEqual(['Line 1.']);
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Show older' }).disabled).toBe(true);
});

test('only an address of the app is a link', async () => {
  const to = ['/orders/1', '/agents#stop', 'https://example.com', '//example.com', '//orders', '/nowhere', 'javascript:void 0'];
  serve(() => page(to.map((t, k) => row(k, 28, { to: t })))); open();
  await screen.findByText('Line 1.');
  expect([...document.querySelectorAll('.dayrow a')].map(a => a.getAttribute('href'))).toEqual(['/orders/1', '/agents#stop']);
});

test('the line under a name can break between its parts and never leaves a dot, "UK" or "fills" alone', () => {
  expect(inLine(['Held 23 days, from 30 Nov', false, '\u22124.69%', '2 fills', '15:00 UK'])).toBe('Held 23 days, from 30 Nov\u00a0· \u22124.69%\u00a0· 2\u00a0fills\u00a0· 15:00\u00a0UK');
});
test('the field that finds a name begins empty again when it is drawn anew, as after each name that is added to a list', async () => {
  const added: string[] = [];
  const Adding = () => { const [n, count] = useState(0); return <ListSearch key={n} label="Add a name" value="" onChange={s => { if (s) { added.push(s); count(n + 1); } }} />; };
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify({ as_of: '2026-12-28T21:42:00Z', mode: 'paper', sample: true, names: [{ symbol: 'NOVA', sub: 'Novaline Systems', logo: null }] })));
  render(<Adding />);
  const field = (): HTMLInputElement => screen.getByRole('searchbox', { name: 'Add a name' });
  fireEvent.change(field(), { target: { value: 'nov' } });
  fireEvent.click(await screen.findByRole('button', { name: /^NOVA/ }));
  expect([added, field().value]).toEqual([['NOVA'], '']);
});
