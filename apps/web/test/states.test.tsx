// What every screen must do in every state (APP-005, APP-006, APP-007, APP-012, TST-006).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { clearOld, read } from '../src/api.ts';
import { App } from '../src/app.tsx';
import { ROUTES, routeFor } from '../src/routes.ts';
import { ALL, asks, OWN, SCREENS } from './screens.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const open = (path: string): void => { window.history.replaceState(null, '', path); render(<App />); };
const text = (): string => document.body.textContent;
const save = (key: string, body: unknown, hours = 1): void => localStorage.setItem(`pentad:saved:${key}`, JSON.stringify({ at: new Date(Date.now() - hours * 3_600_000).toISOString(), data: body }));

const STILL = 'Only this did not load. An order that already waits at Alpaca, such as a stop-loss, stays in place there.';

test('every screen of the app passes what stands here', () => {
  expect(ALL.map(s => s.id)).toEqual(ROUTES.map(r => r.id));
});

describe.each(ALL.filter(asks))('$id', ({ id, path, api, answer: body, figure, states, pill = true }) => {
  const { name } = ROUTES.find(r => r.id === id)!;
  const serve = (change: object = {}): void => { vi.mocked(fetch).mockImplementation(async url => { expect(url).toBe(api); return answer({ ...body, ...change }); }); };

  test('sample data says so once, and real data never does', async () => {
    serve();
    open(path);
    await screen.findAllByText(figure);
    expect(screen.getAllByText('Sample data')).toHaveLength(1);
  });
  test('real data has no "Sample data" on it', async () => {
    serve({ sample: false });
    open(path);
    await screen.findAllByText(figure);
    expect(screen.queryByText('Sample data')).toBeNull();
    expect(screen.getByRole('link', { name: 'Paper mode' })).toBeTruthy(); // always visible on real data, on every screen
  });
  test('the header says the mode the answer has, and live mode has no paper wording', async () => {
    serve({ mode: 'live', ...('live_locked' in body && { live_locked: false }) });
    open(path);
    await screen.findAllByText(figure);
    expect(screen.getByRole('link', { name: 'Live' }).getAttribute('href')).toBe('/agents');
    document.querySelector('.seg2')?.remove(); // Agents names both modes there, side by side
    expect(text()).not.toMatch(/paper/i);
  });
  test('its tab is lit, and every link goes to a screen that exists', async () => {
    serve();
    open(path);
    await screen.findAllByText(figure);
    expect(document.querySelector('nav [aria-current=page]')?.textContent.trim().toLowerCase()).toBe(ROUTES.find(r => r.id === id)!.tab);
    // A story opens where it was published, in a tab of its own.
    const links = [...document.querySelectorAll('a:not([download], [target])')].map(a => new URL((a as HTMLAnchorElement).href).pathname);
    expect(links.filter(l => !routeFor(l))).toEqual([]);
    if (pill) expect(screen.getByRole('link', { name: 'Paper mode' }).getAttribute('href')).toBe('/agents');
  });
  test('loading: blocks, no figures, and no guess at the mode', () => {
    vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
    open(path);
    expect(screen.getByLabelText('Loading')).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(text()).not.toMatch(/paper|live mode/i);
  });
  test('error: says so, never invents a figure, and trying again works', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ error: { code: 'x', message: 'x' } }, 503));
    open(path);
    const line = await screen.findByText(`${name} could not load`); // what is missing, and behind the "i" what holds all the same
    expect(screen.queryByText(STILL)).toBeNull();
    fireEvent.click(line.parentElement!.querySelector('.why-i')!);
    expect(screen.getByText(STILL)).toBeTruthy();
    expect(screen.getByText('Mode unknown')).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(localStorage.getItem(`pentad:saved:${api}`)).toBeNull();
    serve();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await screen.findAllByText(figure);
  });
  test('no real data yet: says so, with no figure and nothing to try again', async () => {
    vi.mocked(fetch).mockImplementation(async () => answer({ error: { code: 'no_data_yet', message: 'x' }, mode: 'paper' }, 503));
    open(path);
    await screen.findByText('There is no real data here yet.');
    expect(screen.getByText('Paper mode')).toBeTruthy();
    expect(screen.queryByText(figure)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
  test('offline: the saved figures, with the UK date and time they were saved', async () => {
    vi.useFakeTimers({ now: new Date('2026-07-02T19:42:00Z'), toFake: ['Date'] });
    save(api, body, 23);
    vi.stubGlobal('navigator', { onLine: false });
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    open(path);
    await screen.findByText('Offline. Saved 1 Jul, 21:42.');
    expect(screen.getAllByText(figure).length).toBeGreaterThan(0);
  });
  test('offline after more than a day: the old figures are deleted, not shown', async () => {
    save(api, body, 25);
    vi.stubGlobal('navigator', { onLine: false });
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    open(path);
    await screen.findByText('Offline. Nothing saved in the last day.');
    expect(screen.queryByText(figure)).toBeNull();
    expect(localStorage.getItem(`pentad:saved:${api}`)).toBeNull();
  });
  test('offline with nothing saved is an error, not an empty screen', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    open(path);
    await screen.findByText(`${name} could not load`);
  });
  test.each([401, 403, 'redirect'] as const)('signed out (%s): asks to sign in, and no screen\'s figures stay on the phone', async how => {
    save(api, body);
    save('/api/another', body);
    vi.mocked(fetch).mockImplementation(async () => (how === 'redirect' ? ({ type: 'opaqueredirect', status: 0, ok: false } as Response) : answer({}, how)));
    open(path);
    await screen.findByText('You are signed out.');
    // One page for all of them, and nothing of the screen's own beside it (APP-315).
    expect([screen.getAllByRole('heading').map(h => h.textContent), screen.getAllByRole('button', { name: 'Sign in' }).length, document.querySelectorAll('main .chips, main .title, main .notice').length]).toEqual([['You are signed out.'], 1, 0]);
    expect(screen.getByRole('alert').textContent).toContain('A code comes to your email. There is no password.');
    expect(screen.queryByText(figure)).toBeNull();
    expect(Object.keys(localStorage).filter(k => k.startsWith('pentad:saved:'))).toEqual([]);
  });
  test.each(Object.entries(states))('state "%s" draws without an error', async (_, body) => {
    vi.mocked(fetch).mockImplementation(async url => (url === api ? answer(body) : answer({ error: { code: 'x', message: 'x' } }, 404)));
    open(path);
    // The label is there on the sample and only there (TST-006).
    if ((body as { sample: boolean }).sample) await screen.findByText('Sample data');
    else { await screen.findByText(figure); expect(screen.queryByText('Sample data')).toBeNull(); }
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe.each(OWN)('$id, which only the phone keeps', ({ id, path, figure, kept = {} }) => {
  beforeEach(() => { for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v); });
  test('it asks the Worker nothing of its own, stands without a connection too, and is no sample', async () => {
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    localStorage.setItem('pentad:mode', 'live');
    open(path);
    await screen.findByText(figure);
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['/api/passkeys']); // a passkey that was added is told on every screen
    expect([screen.queryByText('Sample data'), screen.queryByRole('alert')]).toEqual([null, null]);
    expect(screen.getByRole('link', { name: 'Live' }).getAttribute('href')).toBe('/agents');
  });
  test('its tab is lit, and every link goes to a screen that exists', async () => {
    open(path);
    await screen.findByText(figure);
    expect(document.querySelector('nav [aria-current=page]')?.textContent.trim().toLowerCase()).toBe(ROUTES.find(r => r.id === id)!.tab);
    expect([...document.querySelectorAll('a')].map(a => new URL(a.href).pathname).filter(l => !routeFor(l))).toEqual([]);
  });
});

test('an answer this version cannot draw, saved by an older one, is an error and not a blank screen', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  localStorage.setItem('pentad:saved:/api/today', JSON.stringify({ at: new Date().toISOString(), data: { mode: 'paper', old: true } }));
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  open('/');
  await screen.findByText('Today could not load');
  expect(screen.getByRole('link', { name: 'Agents' })).toBeTruthy();
});

test('an app brought back from the background asks again', async () => {
  const { answer: body, figure } = SCREENS[0]!;
  vi.mocked(fetch).mockImplementation(async () => answer(body));
  open('/');
  await screen.findByText(figure);
  vi.mocked(fetch).mockImplementation(async () => answer({ ...body, portfolio: { value_cents: 5_000_000, since_start_bps: -5000, benchmark_bps: 0 } }));
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('$50,000');
});

test('at start-up every saved answer past its day is deleted, whichever screen it was for', () => {
  save('/api/old', {}, 25);
  save('/api/new', {}, 23);
  localStorage.setItem('pentad:saved:/api/broken', 'not json');
  localStorage.setItem('pentad:hide-amounts', '1');
  clearOld();
  expect(Object.keys(localStorage).sort()).toEqual(['pentad:hide-amounts', 'pentad:saved:/api/new']);
});

test('saved today says "today", and with a connection that it is Pentad that does not answer', async () => {
  const { api, answer: body } = SCREENS[0]!;
  localStorage.setItem(`pentad:saved:${api}`, JSON.stringify({ at: new Date().toISOString(), data: body }));
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  open('/');
  await screen.findByText(/^No answer from Pentad\. Saved today, \d\d:\d\d\.$/);
  cleanup();
  vi.stubGlobal('navigator', { onLine: false });
  open('/');
  await screen.findByText(/^Offline\. Saved today, \d\d:\d\d\.$/);
});

test('while a screen loads, the header keeps the mode of the last answer', async () => {
  localStorage.setItem('pentad:mode', 'live');
  vi.mocked(fetch).mockReturnValue(new Promise(() => {}));
  open('/');
  expect(screen.getByText('Live')).toBeTruthy();
});

test('a read that was on its way when the sign-in ended leaves nothing on the phone, and the first one after signing in is kept again', async () => {
  const late: ((r: Response) => void)[] = [];
  vi.mocked(fetch).mockImplementation(() => new Promise(done => { late.push(done); }));
  const slow = read('/api/today');
  vi.mocked(fetch).mockImplementation(async () => answer({}, 401));
  expect(await read('/api/portfolio')).toEqual({ state: 'signed-out' });
  late[0]!(answer(SCREENS[0]!.answer));
  expect((await slow).state).toBe('ready');
  expect(Object.keys(localStorage).filter(k => k.startsWith('pentad:saved:'))).toEqual([]);
  vi.mocked(fetch).mockImplementation(async () => answer(SCREENS[0]!.answer));
  await read('/api/today');
  expect(localStorage.getItem('pentad:saved:/api/today')).not.toBeNull();
});
