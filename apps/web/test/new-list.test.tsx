// The card on Agents while a new list of names waits for the Owner's word (ENG-006).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoAgents } from '@pentad/shared/demo';
import { WaitingList } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';

type Waiting = NonNullable<WaitingList['waiting']>;
const n = (...symbols: string[]): { symbol: string; name: string }[] => symbols.map(symbol => ({ symbol, name: `${symbol} Inc` }));
const comes = (...symbols: string[]): Waiting['comes_in'] => symbols.map(symbol => ({ symbol, name: `${symbol} Inc`, group: symbol.includes('/') ? 'crypto' : 'us' }));
const LIST: Waiting = {
  name: '2027-01-02-0a1b2c3d4e5f6071', built_on: '2027-01-02', first: false, counts: { us: 100, global: 29, crypto: 20 }, comes_in: comes('LUMA', 'VOLT'),
  goes_out: [{ ...n('MERI')[0]!, held: true }, { ...n('KITE')[0]!, held: false }, { ...n('ZED')[0]!, held: false }],
  left_out: [{ reason: 'no address at SEC', symbols: ['QRS', 'TUV'] }], can_use: true,
};
type Rest = Partial<Omit<WaitingList, 'as_of' | 'mode' | 'sample' | 'waiting'>>;
const FORCE = { version: 'v1', comes_in: 4, goes_out: 3 };
let second = 0;
/** Each answer a second after the last, as from a clock. */
const list = (waiting: Waiting | null, rest: Rest = {}): WaitingList => WaitingList.parse({ as_of: new Date(Date.UTC(2027, 0, 2, 12, 0, second++)).toISOString(), mode: 'paper', sample: false, waiting, in_force: waiting?.first ? null : FORCE, building: false, progress: null, builds_left: 2, failed: null, ...rest });
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const refusal = (code: string, message: string): Response => answer({ error: { code, message } }, 409);

/** How many answers about the list have reached the app. */
let reads = 0;
/** Holds a read back until it is let go. Null: each is answered at once. */
let hold: (() => Promise<void>) | null = null;
let sent: { path: string; body: unknown }[] = [], asked: string[] = [], now: WaitingList;
const readOf = async (body: WaitingList): Promise<Response> => {
  const res = answer(body);
  await hold?.();
  res.json = async () => { reads++; return structuredClone(body); };
  return res;
};
const open = async (waiting: Waiting | null | WaitingList, reply: () => Response | Promise<Response> = () => answer(now), sample = false): Promise<void> => {
  cleanup();
  reads = 0; hold = null;
  [sent, asked, now] = [[], [], waiting && 'as_of' in waiting ? waiting : list(waiting)];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path = url as string;
    if (init?.method === 'POST') { sent.push({ path, body: JSON.parse(init.body as string) }); return reply(); }
    asked.push(path);
    return path === '/api/agents' ? answer({ ...demoAgents('paper'), sample }) : path === '/api/universe/waiting' ? readOf(now) : answer({}, 404);
  });
  window.history.replaceState(null, '', '/agents');
  render(<App />);
  await screen.findByText('Fundamentals');
};
/** One more answer has come and is drawn: from its body to the screen there are only promises, and all of those have run when the next task begins. */
const drawn = async (after = 0): Promise<void> => { await vi.waitFor(() => expect(reads).toBeGreaterThan(after)); await act(async () => { await new Promise(done => { setTimeout(done); }); }); };
const nothingShown = async (after = 0): Promise<void> => { await drawn(after); expect(document.querySelector('.newlist')).toBeNull(); };
const card = async (): Promise<HTMLElement> => screen.findByRole('region', { name: 'A list of stocks is ready' });
/** The card with everything open: its "i", and each group of names. */
const opened = async (): Promise<HTMLElement> => { const c = await card(); openMore(); groups(); return c; };
const groups = (): void => { for (const b of document.querySelectorAll<HTMLButtonElement>('.names-top[aria-expanded="false"]')) fireEvent.click(b); };
/** Each group with its names, as they stand there. */
const outlined = (): string[][] => [...document.querySelectorAll('.names')].map(g => [g.querySelector('.names-top')!.textContent, ...[...g.querySelectorAll('li')].map(li => [...li.children].slice(1).map(e => e.textContent).join(' '))]);
const comesIn = async (symbol: string): Promise<void> => { await vi.waitFor(() => { expect(outlined()[0]).toEqual(['Comes in1', `${symbol} ${symbol} Inc`]); }); };
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

test('how many, who comes in, who goes out, and the held ones above all stand there before anything can be confirmed', async () => {
  await open(LIST);
  const c = await card();
  // Without a tap: how many there are, and that one of them is held.
  within(c).getByRole('heading', { name: 'A list of 149 stocks is ready' });
  within(c).getByText('You hold MERI, which goes out.');
  button('Build it again'); // a button is never behind an "i"
  expect(c.textContent).not.toMatch(/LUMA|KITE|QRS/);
  openMore();
  for (const t of ['100 from the US, 29 from other countries, 20 coins. Built on 2 Jan.', '2 stocks come in, 3 go out.', 'Until you use it, Pentad goes on with the old list.',
    'It stays in your portfolio with its stop-loss and can still be sold. Pentad buys no more of it.']) within(c).getByText(t);
  expect(outlined()).toEqual([['Comes in2'], ['Goes out3'], ['Left out2']]); // closed until it is tapped
  groups();
  expect(outlined()).toEqual([['Comes in2', 'LUMA LUMA Inc', 'VOLT VOLT Inc'], ['Goes out3', 'MERI MERI Inc', 'KITE KITE Inc', 'ZED ZED Inc'], ['Left out2', 'QRS no address at SEC', 'TUV no address at SEC']]);
  expect(sent).toEqual([]);
});

test('"Use this list" asks once more, names the held ones again, and sends back exactly the list that was looked at', async () => {
  await open(LIST, () => { now = list(null); return answer(now); });
  await opened();
  fireEvent.click(button('Use this list'));
  let ask = screen.getByRole('alertdialog', { name: 'Use this list?' });
  expect(ask.textContent).toContain('149 stocks. 2 stocks come in, 3 go out. You hold MERI');
  fireEvent.click(within(ask).getByRole('button', { name: 'Not now' }));
  expect(sent).toEqual([]);
  fireEvent.click(button('Use this list'));
  // A newer list arrives while the question stands.
  now = list({ ...LIST, name: '2027-01-03-0a1b2c3d4e5f6071', goes_out: [{ ...n('HELX')[0]!, held: true }], comes_in: comes('NEW') });
  document.dispatchEvent(new Event('visibilitychange'));
  await comesIn('NEW');
  ask = screen.getByRole('alertdialog', { name: 'Use this list?' });
  expect(ask.textContent).toContain('3 go out. You hold MERI');
  expect(ask.textContent).not.toContain('HELX');
  fireEvent.click(within(ask).getByRole('button', { name: 'Use this list' }));
  expect(screen.queryByRole('alertdialog')).toBeNull();
  await screen.findByText('The new list is in force');
  openMore();
  screen.getByText('New on it: 4. No longer on it: 3.');
  expect(sent).toEqual([{ path: '/api/universe/let-in', body: { name: LIST.name } }]);
  expect(screen.queryByText(/^A list of .* is ready$/)).toBeNull();
});

test('a refusal shows the Worker\'s words and reads the list again; an answer in which it still waits is no yes', async () => {
  await open(LIST, () => { now = list({ ...LIST, comes_in: comes('NEW') }); return refusal('list_moved', 'There is a newer list. Nothing was changed.'); });
  await opened();
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('There is a newer list. Nothing was changed.');
  await comesIn('NEW');
  await open(LIST);
  await card();
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('Pentad could not confirm that. Look at it again.');
  expect(screen.queryByText(/The new list is in force/)).toBeNull();
  // Another try begins without the old doubt.
  fireEvent.click(button('Use this list'));
  expect(screen.queryByText(/could not confirm/)).toBeNull();
});

test('"Build it again": sent once, then neither button while it is built; none left today is said', async () => {
  await open(LIST, () => { now = list(LIST, { building: true, builds_left: 1 }); return answer(now); });
  await opened();
  fireEvent.click(button('Build it again'));
  await screen.findByText('A new list is being built');
  openMore();
  screen.getByText(/^It shows here when it is ready\./);
  expect(sent).toEqual([{ path: '/api/universe/build', body: {} }]);
  for (const name of ['Use this list', 'Build it again']) expect(screen.queryByRole('button', { name })).toBeNull();
  now = list(LIST);
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByRole('button', { name: 'Use this list' });
  await open(list(LIST, { builds_left: 0 }));
  await opened();
  await screen.findByText('All three builds of today are used.');
  expect(screen.queryByRole('button', { name: 'Build it again' })).toBeNull();
});

test('too old: it can only be built again. The first one: there is no old list, and nothing to compare with', async () => {
  await open({ ...LIST, can_use: false });
  await screen.findByText('It is too old to use');
  button('Build it again'); // without a tap: it is the only thing to do
  openMore();
  screen.getByText('It has waited more than three days, so what it says may no longer be right.');
  expect(screen.queryByRole('button', { name: 'Use this list' })).toBeNull();
  await open({ ...LIST, first: true, goes_out: [], comes_in: comes('LUMA', 'BTC/USD'), counts: { us: 1, global: 0, crypto: 1 } });
  const c = await opened();
  within(c).getByRole('heading', { name: 'A list of 2 stocks is ready' });
  within(c).getByText('1 from the US, 0 from other countries, 1 coin. Built on 2 Jan.');
  within(c).getByText('Until you use it, Pentad has nothing to research.');
  expect(c.textContent).not.toMatch(/old list|come in|go out/);
  expect(outlined()).toEqual([['US1', 'LUMA LUMA Inc'], ['Coins1', 'BTC/USD BTC/USD Inc'], ['Left out2', 'QRS no address at SEC', 'TUV no address at SEC']]);
});

test('nothing waits: no card. The sample never asks. A list that cannot be read is said, and Agents stays', async () => {
  await open(null);
  await nothingShown(); // no card at all, not even one that says that a list is in force
  await open(LIST, undefined, true);
  expect(asked).not.toContain('/api/universe/waiting');
  await open(LIST);
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/agents' ? answer({ ...demoAgents('paper'), sample: false }) : answer({}, 500)));
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('The list of stocks could not be read.');
  button('Stop all trading');
});

test('with no connection the saved list is there to read, and nothing can be sent', async () => {
  await open(LIST);
  await opened();
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(button('Use this list').disabled).toBe(true));
  expect(button('Build it again').disabled).toBe(true);
});

test('"Build it again" that is refused says why, in the Worker\'s words, and the list stays', async () => {
  await open(LIST, () => refusal('calls_kept', 'The calls to SEC that are left today are kept for the evening run. Try again tomorrow. Nothing was changed.'));
  await opened();
  fireEvent.click(button('Build it again'));
  await screen.findByText('The calls to SEC that are left today are kept for the evening run. Try again tomorrow. Nothing was changed.');
  button('Use this list');
});

test('a list that was built again and changes few names comes into force by itself: said once, also after leaving the screen', async () => {
  await open(LIST, () => { now = list(LIST, { building: true, builds_left: 1 }); return answer(now); });
  await opened();
  fireEvent.click(button('Build it again'));
  await screen.findByText(/^A new list is being built/);
  await open(list(null, { building: true }));
  await screen.findByText(/^A new list is being built/);
  await open(list(null, { in_force: { version: 'v2', comes_in: 1, goes_out: 2 } }));
  await screen.findByText('The new list is in force');
  openMore();
  screen.getByText('New on it: 1. No longer on it: 2.');
  await open(list(null, { in_force: { version: 'v2', comes_in: 1, goes_out: 2 } }));
  await nothingShown();
});

test('no list at all: the first one can be asked for here, once; while it is built the card says so, and then the list is there to read', async () => {
  const none = (rest: Rest = {}): WaitingList => list(null, { in_force: null, builds_left: 3, ...rest });
  await open(none(), () => { now = none({ building: true, builds_left: 2 }); return answer(now); });
  await screen.findByRole('heading', { name: 'There is no list of stocks yet' });
  fireEvent.click(button('Build the first list'));
  await screen.findByRole('heading', { name: 'The first list is being built' });
  openMore();
  screen.getByText('It shows here when it is ready. That takes a few minutes: you can leave this screen.');
  expect(sent).toEqual([{ path: '/api/universe/build', body: {} }]);
  expect(screen.queryByRole('button', { name: 'Build the first list' })).toBeNull();
  now = list({ ...LIST, first: true, goes_out: [] });
  document.dispatchEvent(new Event('visibilitychange'));
  await opened();
  screen.getByText('Until you use it, Pentad has nothing to research.');
});

test('while a list is built the card says how far it is and looks again by itself, until the list is there', async () => {
  const at = (read: number): WaitingList => list(null, { in_force: null, building: true, progress: { read, of: 286 } });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    await open(at(0));
    await screen.findByText('0 of 286 companies read');
    now = at(143);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await screen.findByText('143 of 286 companies read');
    expect(screen.getByRole('progressbar', { name: 'Companies read' }).getAttribute('aria-valuenow')).toBe('143');
    expect(document.querySelector<HTMLElement>('.built .bar i')!.style.width).toBe('50%');
    now = list({ ...LIST, first: true, goes_out: [] });
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    await card();
    const before = asked.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(asked.slice(before).filter(p => p === '/api/universe/waiting')).toEqual([]); // nothing is built any more
  } finally { vi.useRealTimers(); }
});

test('the first list failed, is refused, or has no build left: each says so and what can be done', async () => {
  const none = (rest: Rest = {}): WaitingList => list(null, { in_force: null, ...rest });
  await open(none({ failed: 'The last build gave no list: too few US companies.' }), () => refusal('run_time', 'The evening run needs the providers now. Nothing was changed.'));
  await screen.findByText('The last build gave no list: too few US companies.');
  fireEvent.click(button('Build it again'));
  await screen.findByText('The evening run needs the providers now. Nothing was changed.');
  await open(none({ builds_left: 0 }));
  await screen.findByText('All three builds of today are used.');
  expect(screen.queryByRole('button', { name: /^Build/ })).toBeNull();
});

test('an answer saved before the Worker told whether a list is in force offers no first list', async () => {
  const { as_of, mode, sample, waiting } = list(null);
  await open({ as_of, mode, sample, waiting } as WaitingList);
  await nothingShown();
});

/** Asks for a build on the list that waits, and leaves the screen while it runs. */
const askedForABuild = async (): Promise<void> => {
  await open(LIST, () => { now = list(LIST, { building: true, builds_left: 1 }); return answer(now); });
  await opened();
  fireEvent.click(button('Build it again'));
  await screen.findByText(/^A new list is being built/);
};

test('a build that ends and leaves the same list in force is not told as a new one', async () => {
  await askedForABuild();
  await open(list(null));
  await nothingShown();
});

test('a build that fails says why: with nothing waiting that the list in force stays, once, and beside a list that waits', async () => {
  const why = 'The last build gave no list: too few US companies.';
  await askedForABuild();
  await open(list(null, { failed: why }));
  await screen.findByText(why);
  openMore();
  screen.getByText('Nothing has changed: Pentad goes on with the list it has.');
  await open(list(null, { failed: why }));
  await nothingShown();
  await open(list(LIST, { failed: why }));
  within(await card()).getByText(why);
  button('Use this list');
  // Too old as well: both are said, or nobody knows why "Use this list" is gone.
  await open(list({ ...LIST, can_use: false }, { failed: why }));
  for (const words of [why, 'It is too old to use']) within(await card()).getByText(words);
});

test('a new tap takes the word about the last list away', async () => {
  await open(LIST, () => { now = list(null); return answer(now); });
  await card();
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('The new list is in force');
  // The next list waits; a build is asked for and leaves things as they are.
  now = list({ ...LIST, comes_in: comes('NEW') });
  document.dispatchEvent(new Event('visibilitychange'));
  await opened();
  await comesIn('NEW');
  fireEvent.click(button('Build it again'));
  await vi.waitFor(() => expect(document.querySelector('.newlist')).toBeNull());
});

test('on a slow connection the answer to a tap is drawn at once: the old card does not stand there with its buttons until the next read', async () => {
  const never = (): Promise<void> => new Promise(() => { /* the read is on its way for good */ });
  await open(LIST, () => { now = list(null); return answer(now); });
  await card();
  hold = never;
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('The new list is in force');
  expect(screen.queryByRole('button', { name: 'Use this list' })).toBeNull();
  await open(LIST, () => answer(list(LIST, { building: true, builds_left: 1 })));
  await opened();
  hold = never;
  fireEvent.click(button('Build it again'));
  await screen.findByText(/^A new list is being built/);
  expect(screen.queryByRole('button', { name: 'Build it again' })).toBeNull();
});

test('two reads that come back in the other order: the screen and the phone keep the newer one', async () => {
  await open(LIST);
  await opened();
  const go: (() => void)[] = [];
  hold = () => new Promise(done => { go.push(done); });
  now = list({ ...LIST, comes_in: comes('OLDER') });
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(go).toHaveLength(1));
  now = list({ ...LIST, comes_in: comes('NEWER') });
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(go).toHaveLength(2));
  go[1]!();
  await comesIn('NEWER');
  const before = reads;
  go[0]!();
  await drawn(before);
  await comesIn('NEWER');
  expect(localStorage.getItem('pentad:saved:/api/universe/waiting')).toContain('NEWER');
});

test('an answer to the tap that does not know of the build yet is not its outcome: that is told when it comes', async () => {
  await open(LIST, () => answer(list(LIST)));
  await opened();
  hold = () => new Promise(() => { /* no read comes before the screen is left */ });
  fireEvent.click(button('Build it again'));
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  await vi.waitFor(() => expect(button('Build it again').disabled).toBe(false));
  await open(list(null, { in_force: { version: 'v2', comes_in: 1, goes_out: 2 } }));
  await screen.findByText('The new list is in force');
  openMore();
  screen.getByText('New on it: 1. No longer on it: 2.');
});
