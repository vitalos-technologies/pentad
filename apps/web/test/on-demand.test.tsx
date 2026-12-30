// A screen whose file is not here yet (APP-007, APP-011). The other tests start with every file here; these start with none.
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';

const FILE = '../src/screens/scorecard.tsx';
const real = await vi.importActual<object>(FILE);
beforeEach(() => {
  vi.resetModules();
  vi.mocked(fetch).mockImplementation(async url => new Response(JSON.stringify((url as string).startsWith('/api/scorecard') ? demo.demoScorecard('paper', 'all') : {}), { status: (url as string).startsWith('/api/scorecard') ? 200 : 500 }));
});
afterEach(() => { vi.doUnmock(FILE); vi.restoreAllMocks(); });
const open = async (path: string): Promise<void> => { const { App } = await import('../src/app.tsx'); window.history.replaceState(null, '', path); render(<App />); };

test('until its file is here: the bottom bar with its tab, and the mode; then the screen', async () => {
  let come = (): void => {};
  const file = new Promise<void>(done => { come = done; });
  vi.doMock(FILE, async () => { await file; return real; });
  localStorage.setItem('pentad:mode', 'paper');
  await open('/scorecard');
  expect(screen.getByLabelText('Loading')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Scorecard' }).getAttribute('aria-current')).toBe('page');
  expect(screen.getByText('Paper mode')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  come();
  await screen.findByText('24 of 42 calls correct');
});

test.each([[false, 'Offline. This screen is not on this phone yet.'], [true, 'Could not load. Try again.']])('a file that does not come, with a connection %s, says "%s", and one more try brings it', async (onLine, words) => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
  let down = true;
  vi.doMock(FILE, () => { if (down) throw new Error('no file'); return real; });
  await open('/scorecard');
  await screen.findByText(words);
  expect(screen.getByText('Mode unknown')).toBeTruthy();
  down = false;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('24 of 42 calls correct');
});

test('the file of Agents does not come: "Stop all trading" is there and stops', async () => {
  const AGENTS = '../src/screens/agents.tsx';
  vi.doMock(AGENTS, () => { throw new Error('no file'); });
  try {
    const reads = vi.mocked(fetch).getMockImplementation()!, sent: unknown[] = [];
    vi.mocked(fetch).mockImplementation(async (url, init) => { if (!init?.method) return reads(url, init); sent.push([url, JSON.parse(init.body as string)]); return new Response(JSON.stringify(demo.demoSwitch('paper', true))); });
    await open('/agents');
    fireEvent.click(await screen.findByRole('button', { name: 'Stop all trading' }));
    fireEvent.click(screen.getByRole('button', { name: 'Stop trading' }));
    await screen.findByText('Trading is stopped');
    expect(sent).toEqual([['/api/switch', { state: 'on' }]]);
  } finally { vi.doUnmock(AGENTS); }
});

test.each(['its file', 'its answer'])('Agents on a line that hangs, waiting for %s: after ten seconds trading can be stopped', async what => {
  const AGENTS = '../src/screens/agents.tsx', sent: unknown[] = [];
  if (what === 'its file') vi.doMock(AGENTS, () => new Promise(() => {}));
  vi.mocked(fetch).mockImplementation(async (url, init) => { if (!init?.method) return new Promise(() => {}); sent.push([url, JSON.parse(init.body as string)]); return new Response(JSON.stringify(demo.demoSwitch('paper', true))); });
  try {
    if (what === 'its answer') await (await import('../src/screens.tsx')).loadRest();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await open('/agents');
    act(() => { vi.advanceTimersByTime(9_900); });
    expect(screen.queryByRole('button', { name: 'Stop all trading' })).toBeNull();
    act(() => { vi.advanceTimersByTime(200); });
    fireEvent.click(screen.getByRole('button', { name: 'Stop all trading' }));
    vi.useRealTimers();
    fireEvent.click(screen.getByRole('button', { name: 'Stop trading' }));
    await screen.findByText('Trading is stopped');
    expect(sent).toEqual([['/api/switch', { state: 'on' }]]);
  } finally { vi.doUnmock(AGENTS); }
});

/** Agents on a line that hangs, with each answer let go by hand: its file, its reads in their order, and the stop. */
const hanging = async (file: boolean): Promise<{ file: () => void; reads: ((as_of: string, on: boolean) => void)[]; stops: ((r: Response) => void)[] }> => {
  const AGENTS = '../src/screens/agents.tsx', agents = await vi.importActual<object>(AGENTS);
  let come: (() => void) | null = null;
  const reads: ((as_of: string, on: boolean) => void)[] = [], stops: ((r: Response) => void)[] = [];
  vi.doMock(AGENTS, async () => { if (file) await new Promise<void>(done => { come = done; }); return agents; });
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method) return new Promise(done => { stops.push(done); });
    if (url !== '/api/agents') return new Response('{}', { status: 500 });
    return new Promise(done => { reads.push((as_of, on) => { const d = demo.demoAgents('paper'); done(new Response(JSON.stringify({ ...d, as_of, switch: on ? demo.demoSwitch('paper', true).switch : d.switch }))); }); });
  });
  if (!file) await (await import('../src/screens.tsx')).loadRest();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  await open('/agents');
  if (file) await vi.waitFor(() => expect(come).not.toBeNull()); // it is asked for
  act(() => { vi.advanceTimersByTime(10_000); });
  vi.useRealTimers();
  return { file: () => { come!(); }, reads, stops };
};
const OLD = '2026-12-28T21:42:00.000Z', DONE = '2026-12-28T21:43:00.000Z', NEW = '2026-12-28T21:43:01.000Z';
const stopped = (): Response => new Response(JSON.stringify({ ...demo.demoSwitch('paper', true), as_of: DONE }));
const button = (name: string): HTMLElement => screen.getByRole('button', { name });
const wait = async (): Promise<void> => act(async () => { await new Promise(done => { setTimeout(done, 20); }); });
const loaded = (): boolean => screen.queryByText('Fundamentals') !== null;
afterEach(() => { vi.doUnmock('../src/screens/agents.tsx'); });

test('the old answer of Agents comes while the stop is on its way: it waits, and what is shown then is from after the stop', async () => {
  const { reads, stops } = await hanging(false);
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  reads[0]!(OLD, false);
  await wait();
  expect([loaded(), screen.getByText('Sending. You can tap again.') !== null]).toEqual([false, true]);
  stops[0]!(stopped());
  await screen.findByText('Trading is stopped');
  expect([loaded(), reads.length]).toEqual([false, 2]); // the old one still does not stand there, and Agents is read again
  reads[1]!(NEW, true);
  await screen.findByText('Fundamentals');
  expect(screen.getAllByText('Trading is stopped').length).toBeGreaterThan(0);
  expect(screen.queryByRole('button', { name: 'Stop all trading' })).toBeNull();
});

test('the old answer comes, and the stop gets none: that is said, and the next tap stops', async () => {
  const { reads, stops } = await hanging(false);
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  reads[0]!(OLD, false);
  await wait();
  stops[0]!(new Response('', { status: 502 }));
  await screen.findByText("We couldn't confirm it. Tap again.");
  expect(loaded()).toBe(false);
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  stops[1]!(stopped());
  await screen.findByText('Trading is stopped');
});

test.each([['its answer', false], ['its file, and then its answer', true]] as const)('an open question is never taken away by %s; "Keep trading" lets Agents come', async (_, file) => {
  const line = await hanging(file);
  fireEvent.click(button('Stop all trading'));
  if (file) line.file();
  await wait();
  line.reads[0]?.(OLD, false);
  await wait();
  expect([screen.queryByText('Stop all trading?') !== null, loaded()]).toEqual([true, false]);
  fireEvent.click(button('Keep trading'));
  await wait();
  line.reads[0]!(OLD, false);
  await screen.findByText('Fundamentals');
  expect(line.stops).toHaveLength(0);
});

test('the file comes after the ten seconds and the answer still hangs: the button stays', async () => {
  const line = await hanging(true), real = Date.now;
  vi.spyOn(Date, 'now').mockImplementation(() => real() + 10_000); // the ten seconds were played, and the clock goes on from there
  button('Stop all trading');
  line.file();
  await vi.waitFor(() => expect(line.reads).toHaveLength(1));
  expect(button('Stop all trading')).toBeTruthy();
  expect(document.querySelector('.sk')).toBeTruthy(); // the screen's own blocks now
});

test('Agents has failed, the question is open, and the app reads it well by itself: the question stays, and so does what the stop says', async () => {
  const { again } = await import('../src/api.ts');
  let down = true, on = false, as_of = OLD;
  const stops: ((r: Response) => void)[] = [];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method) return new Promise(done => { stops.push(done); });
    return url === '/api/agents' && !down ? new Response(JSON.stringify({ ...demo.demoAgents('paper'), as_of, ...(on && { switch: demo.demoSwitch('paper', true).switch }) })) : new Response('{}', { status: 500 });
  });
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading'));
  down = false;
  await act(async () => { await again('self'); });
  expect([screen.queryByText('Stop all trading?') !== null, loaded()]).toEqual([true, false]);
  fireEvent.click(button('Stop trading'));
  await act(async () => { await again('self'); });
  expect([screen.queryByText('Sending. You can tap again.') !== null, loaded()]).toEqual([true, false]);
  down = true; // the read after the stop fails again: what the stop said stays
  stops[0]!(stopped());
  await screen.findByText('Trading is stopped');
  await wait();
  expect(screen.getByText('Trading is stopped')).toBeTruthy();
  down = false; on = true; as_of = NEW;
  await act(async () => { await again('self'); });
  await screen.findByText('Fundamentals');
  expect(screen.queryByRole('button', { name: 'Stop all trading' })).toBeNull();
});

test('the file of Agents fails while the question is open: the question stays', async () => {
  const AGENTS = '../src/screens/agents.tsx';
  let fail: (() => void) | null = null;
  vi.doMock(AGENTS, async () => { await new Promise<void>(done => { fail = done; }); throw new Error('no file'); });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  await open('/agents');
  await vi.waitFor(() => expect(fail).not.toBeNull());
  act(() => { vi.advanceTimersByTime(10_000); });
  vi.useRealTimers();
  fireEvent.click(button('Stop all trading'));
  fail!();
  await wait();
  expect(screen.getByText('Stop all trading?')).toBeTruthy();
  fireEvent.click(button('Keep trading'));
  await screen.findByText('Could not load. Try again.');
  expect(button('Stop all trading')).toBeTruthy();
});

/**
 * After "Stop trading" the screen says one of three things until the Owner has done something about it: it is on its way, it is stopped, or it was
 * not stopped and why. Each answer of the stop, with an old answer of Agents before it, after it and never, and one more old one that the app asked for by itself.
 */
const STOPS = {
  ok: [() => stopped(), 'Trading is stopped'],
  refused: [() => new Response(JSON.stringify({ error: { code: 'too_many_changes', message: 'x' } }), { status: 429 }), 'Too many changes in a minute. Nothing was changed. Wait a moment, then tap again.'],
  'signed out': [() => new Response('{}', { status: 401 }), 'You are signed out. Nothing was sent. Open Pentad again to sign in.'],
  'no answer': [() => new Response('', { status: 502 }), "We couldn't confirm it. Tap again."],
  never: [null, 'Sending. You can tap again.'],
} as const;
const ORDERS = (['before', 'after', 'never'] as const).flatMap(old => (['its answer', 'its file'] as const).flatMap(hangs => (Object.keys(STOPS) as (keyof typeof STOPS)[]).map(stop => [stop, old, hangs] as const)));
test.each(ORDERS)('the stop is answered: %s; an old answer of Agents: %s; what hung at the tap: %s', async (stop, old, hangs) => {
  const [answer, words] = STOPS[stop], line = await hanging(hangs === 'its file'), { again } = await import('../src/api.ts');
  const agents = async (): Promise<void> => { line.file(); await wait(); line.reads.forEach(r => { r(OLD, false); }); await wait(); };
  if (hangs === 'its answer') line.file = () => undefined;
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  if (old === 'before') await agents();
  if (answer) line.stops[0]!(answer());
  await screen.findByText(words);
  if (old === 'after') await agents();
  if (old !== 'never') { void again('self'); await agents(); }
  expect([screen.queryAllByText(words).length > 0, loaded()]).toEqual([true, false]);
  if (stop === 'signed out') expect(button('Sign in')).toBeTruthy();
  // What lets go: the next tap.
  if (stop === 'ok' || stop === 'never') return;
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Keep trading'));
  await agents();
  await screen.findByText('Fundamentals');
});

test('"Try again" lets go of a stop that was not done, and never of one on its way', async () => {
  const stops: ((r: Response) => void)[] = [];
  let status = 500;
  vi.mocked(fetch).mockImplementation(async (_, init) => (init?.method ? new Promise(done => { stops.push(done); }) : new Response('{}', { status })));
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  fireEvent.click(button('Try again'));
  await wait();
  expect(screen.getByText('Sending. You can tap again.')).toBeTruthy();
  stops[0]!(new Response('{}', { status: 401 }));
  await screen.findByText('You are signed out. Nothing was sent. Open Pentad again to sign in.');
  status = 401;
  fireEvent.click(button('Try again'));
  await screen.findByText('You are signed out.');
  expect(button('Sign in')).toBeTruthy();
});

test('a tap on "Try again" in the moment the reason is drawn lets go of it as well', async () => {
  const stops: ((r: Response) => void)[] = [], told = 'You are signed out. Nothing was sent. Open Pentad again to sign in.';
  let status = 500;
  vi.mocked(fetch).mockImplementation(async (_, init) => (init?.method ? new Promise(done => { stops.push(done); }) : new Response('{}', { status })));
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  status = 401;
  // Called as soon as the page has changed, before anything that React puts off until later.
  const tapped = new Promise<void>(done => {
    const eye = new MutationObserver(() => { if (screen.queryByText(told)) { eye.disconnect(); button('Try again').click(); done(); } });
    eye.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  stops[0]!(new Response('{}', { status: 401 }));
  await tapped;
  await screen.findByText('You are signed out.');
  await wait();
  expect([screen.queryByText(told), screen.getAllByRole('button', { name: 'Sign in' }).length]).toEqual([null, 1]);
});

test('the stop and Agents are both answered with "signed out": the reason stays, with one "Sign in"', async () => {
  const { again } = await import('../src/api.ts');
  let status = 500;
  vi.mocked(fetch).mockImplementation(async (_, init) => new Response('{}', { status: init?.method ? 401 : status }));
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  await screen.findByText('You are signed out. Nothing was sent. Open Pentad again to sign in.');
  status = 401;
  await act(async () => { await again('self'); });
  await wait();
  expect(screen.getByText('You are signed out. Nothing was sent. Open Pentad again to sign in.')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
});

test('the stop fails for another reason while Agents is signed out: there is a "Sign in" all the same', async () => {
  const { again } = await import('../src/api.ts');
  let status = 500;
  vi.mocked(fetch).mockImplementation(async (_, init) => new Response('{}', { status: init?.method ? 502 : status }));
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  await screen.findByText("We couldn't confirm it. Tap again.");
  status = 401;
  await act(async () => { await again('self'); });
  await screen.findByText('You are signed out.');
  expect(screen.getByText("We couldn't confirm it. Tap again.")).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Sign in' })).toHaveLength(1);
});

test('the sign-in ends right after the stop was done: both are said', async () => {
  const stops: ((r: Response) => void)[] = [];
  let status = 500;
  vi.mocked(fetch).mockImplementation(async (_, init) => (init?.method ? new Promise(done => { stops.push(done); }) : new Response('{}', { status })));
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  status = 401;
  stops[0]!(stopped());
  await screen.findByText('You are signed out.');
  expect(screen.getByText('Trading is stopped')).toBeTruthy();
});

test('a second question that is taken back does not take the first stop off the screen while it is on its way', async () => {
  const { reads, stops } = await hanging(false);
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Keep trading'));
  reads[0]!(OLD, false);
  await wait();
  expect([screen.queryByText('Sending. You can tap again.') !== null, loaded()]).toEqual([true, false]);
  stops[0]!(stopped());
  await screen.findByText('Trading is stopped');
});

test('the stop is done before the file of Agents comes: that stays said until Agents has its answer', async () => {
  const line = await hanging(true);
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  line.stops[0]!(stopped());
  await screen.findByText('Trading is stopped');
  line.file();
  await vi.waitFor(() => expect(line.reads).toHaveLength(1));
  expect(screen.getByText('Trading is stopped')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Stop all trading' })).toBeNull();
  line.reads[0]!(NEW, true);
  await screen.findByText('Fundamentals');
});

test('a copy that the phone saved says nothing about the time after the stop, however new it looks', async () => {
  const { again } = await import('../src/api.ts');
  const stops: ((r: Response) => void)[] = [];
  let line = true;
  vi.mocked(fetch).mockImplementation(async (_, init) => {
    if (init?.method) return new Promise(done => { stops.push(done); });
    if (!line) throw new TypeError('offline');
    return new Response('{}', { status: 500 });
  });
  await (await import('../src/screens.tsx')).loadRest();
  await open('/agents');
  await screen.findByText('Could not load. Try again.');
  fireEvent.click(button('Stop all trading')); fireEvent.click(button('Stop trading'));
  localStorage.setItem('pentad:saved:/api/agents', JSON.stringify({ at: new Date().toISOString(), data: { ...demo.demoAgents('paper'), as_of: NEW } }));
  line = false;
  stops[0]!(stopped());
  await screen.findByText('Trading is stopped');
  await act(async () => { await again('tap'); });
  expect([screen.queryByText('Trading is stopped') !== null, loaded()]).toEqual([true, false]);
});

test('a stop asked for on the way is of this visit: left and opened again, Agents loads as ever', async () => {
  const line = await hanging(false);
  fireEvent.click(button('Stop all trading'));
  act(() => { window.history.pushState(null, '', '/scorecard'); window.dispatchEvent(new PopStateEvent('popstate')); });
  act(() => { window.history.pushState(null, '', '/agents'); window.dispatchEvent(new PopStateEvent('popstate')); });
  expect(screen.queryByText('Stop all trading?')).toBeNull();
  line.reads.at(-1)!(OLD, false);
  await screen.findByText('Fundamentals');
});

test('one file that does not come does not keep the others away', async () => {
  const MENU = '../src/screens/menu.tsx';
  vi.doMock(MENU, () => { throw new Error('no file'); });
  try { await (await import('../src/screens.tsx')).loadRest(); } finally { vi.doUnmock(MENU); }
  await open('/scorecard');
  expect(document.querySelector('.sk')).toBeTruthy(); // the screen's own blocks, at once
});

test('Today comes with the app: nothing stands in its place', async () => {
  await open('/');
  expect(document.querySelector('.frame .title')).toBeNull();
  expect(document.querySelector('.sk.wide')).toBeTruthy();
});
