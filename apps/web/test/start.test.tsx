// The first minutes with Pentad: the list of what is set up (screen 53), the welcome that comes once, and the picture while the app opens.
import fs from 'node:fs';
import path from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { demoAgents, demoPasskeys, demoWatchlist } from '@pentad/shared/demo';
import type { Agents, Now, Passkeys, WaitingList } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { endSplash } from '../src/splash.ts';

const timer = vi.hoisted((): { now: unknown } => ({ now: null }));
vi.mock('../src/now.ts', async load => ({ ...(await load<object>()), start: () => undefined, useTimer: () => ({ works: true, since: null, now: timer.now }) }));

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const AT = '2027-01-02T10:00:00.000Z', agents: Agents = { ...demoAgents('paper'), sample: false }, keys: Passkeys = { ...demoPasskeys('paper'), sample: false };
const [key] = keys.passkeys;
const list = { as_of: AT, mode: 'paper', sample: false, waiting: null, in_force: { version: 'v', built_on: '2026-12-31' }, building: false, progress: null, builds_left: 3, failed: null } as unknown as WaitingList;
const serve = (over: Record<string, unknown>): void => {
  const all: Record<string, unknown> = { '/api/agents': agents, '/api/passkeys': keys, '/api/universe/waiting': list, '/api/watchlist': { ...demoWatchlist('paper'), sample: false }, ...over };
  vi.mocked(fetch).mockImplementation(async url => (all[url as string] ? answer(all[url as string]) : answer({ error: { code: 'x', message: 'x' } }, 404)));
};
const open = (at: string): void => { cleanup(); window.history.replaceState(null, '', at); render(<App />); };
beforeEach(() => { timer.now = null; });

describe('Get started', () => {
  const rows = (): string[] => [...document.querySelectorAll('ol li')].map(li => `${li.querySelector('b')!.textContent}: ${li.querySelector('[aria-label=Done]') ? 'done' : (li.querySelector('.help-count')?.textContent ?? '')}`);
  test('shows what is really done, and leads to where the rest is', async () => {
    serve({ '/api/agents': { ...agents, device: { installed: true, proposal_alerts: false } }, '/api/passkeys': { ...keys, passkeys: [key], code: true } });
    open('/start');
    await screen.findByText('4 of 6 done');
    expect(rows()).toEqual(['Open Pentad from your Home Screen: done', 'Make a passkey on two devices: 1 of 2', 'Save your recovery code: done', 'Turn on messages: Not known', 'Say yes to the list of stocks: done', 'Fill your watchlist: done']);
    expect([...document.querySelectorAll('ol a')].map(a => a.getAttribute('href'))).toEqual(['/help/start/install', '/agents#passkeys', '/agents#passkeys', '/agents#alerts', '/agents', '/watchlist']);
    expect(document.querySelector('.help-no.on')!.textContent).toBe('2'); // the next one
  });
  test('what could not be read is not known, and never ticked', async () => {
    serve({ '/api/passkeys': null, '/api/universe/waiting': null, '/api/watchlist': null });
    open('/start');
    await waitFor(() => { expect(rows().filter(r => r.endsWith('Not known'))).toHaveLength(5); });
    expect(screen.queryAllByLabelText('Done')).toHaveLength(1);
  });
  test('passkeys that do not count after a restore are none', async () => {
    serve({ '/api/passkeys': { ...keys, standing: 'restored' } });
    open('/start');
    await screen.findByText(/of 6 done/);
    expect(rows()[1]).toBe('Make a passkey on two devices: ');
  });
  test('it changes nothing: every request is a read', async () => {
    serve({});
    open('/start');
    await screen.findByText(/of 6 done/);
    expect(vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method && init.method !== 'GET')).toEqual([]);
  });
  test('leads to its anchors on Agents', async () => {
    serve({});
    open('/agents');
    await screen.findByText('Passkeys');
    for (const id of ['passkeys', 'alerts', 'stop']) expect(document.getElementById(id), id).not.toBeNull();
  });
});

describe('the welcome', () => {
  const NOW: Now = { as_of: AT, mode: 'paper', sample: false, refresh: true, unread: 0, run: null, waiting: 0, open_orders: 0, stopped: false, safety: { why: null, buys_stopped: false, no_stop: [] }, mark: 'm' };
  const dialog = (): HTMLElement | null => screen.queryByRole('dialog', { name: 'Welcome to Pentad' });
  const settle = (): Promise<void> => act(async () => { await new Promise(done => { setTimeout(done, 30); }); });
  test('comes once by itself, says three things, and leads to Get started', async () => {
    timer.now = NOW;
    serve({});
    open('/');
    await screen.findByRole('dialog', { name: 'Welcome to Pentad' });
    screen.getByText('Five agents do the research');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    screen.getByText('You decide');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    screen.getByText('You can stop it at any time');
    fireEvent.click(screen.getByRole('button', { name: 'Get started' }));
    await screen.findByText(/of 6 done/);
    expect([window.location.pathname, dialog()]).toEqual(['/start', null]);
    open('/');
    await settle();
    expect(dialog()).toBeNull();
    // And again whenever it is wanted.
    open('/start');
    fireEvent.click(await screen.findByRole('button', { name: 'Show the welcome' }));
    expect(dialog()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(dialog()).toBeNull();
  });
  test.each([
    ['somebody comes for something else', '/proposals', {}, {}], ['trading is stopped', '/', { stopped: true }, {}], ['it is the sample', '/', { sample: true }, {}],
    ['a passkey reset is running', '/', {}, { reset: { asked_at: AT, opens_at: '2099-01-01T00:00:00.000Z', closes_at: '2099-01-02T00:00:00.000Z' } }],
  ])('does not come when %s', async (_, at, now, passkeys) => {
    timer.now = { ...NOW, ...now };
    serve({ '/api/passkeys': { ...keys, ...passkeys } });
    open(at);
    await settle();
    expect(dialog()).toBeNull();
    expect(localStorage.getItem('pentad:welcomed')).toBeNull(); // it still comes later
  });
  test.each([
    ['trading is stopped', { stopped: true }, {}], ['a passkey reset begins', {}, { reset: { asked_at: AT, opens_at: '2099-01-01T00:00:00.000Z', closes_at: '2099-01-02T00:00:00.000Z' } }],
  ])('gives way when %s while it is open, and does not count as seen', async (_, now, passkeys) => {
    timer.now = NOW;
    serve({});
    open('/');
    await screen.findByRole('dialog', { name: 'Welcome to Pentad' });
    timer.now = { ...NOW, ...now, mark: 'n' };
    serve({ '/api/passkeys': { ...keys, ...passkeys } });
    act(() => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => { expect(dialog()).toBeNull(); });
    expect(localStorage.getItem('pentad:welcomed')).toBeNull();
  });
  test('Skip is remembered', async () => {
    timer.now = NOW;
    serve({});
    open('/');
    fireEvent.click(await screen.findByRole('button', { name: 'Skip' }));
    expect([dialog(), localStorage.getItem('pentad:welcomed')]).toEqual([null, '1']);
  });
});

describe('the splash', () => {
  const page = fs.readFileSync(path.join(import.meta.dirname, '../index.html'), 'utf8');
  const show = (type: string, at = '/', since = 0): void => {
    document.body.innerHTML = '<div id="splash"></div>';
    window.history.replaceState(null, '', at);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type } as unknown as PerformanceEntry]);
    vi.spyOn(performance, 'now').mockReturnValue(since);
    endSplash();
  };
  const splash = (): HTMLElement | null => document.getElementById('splash');
  test('is in the page itself, with the mark of the app and nothing that the Content Security Policy refuses', () => {
    expect(page).toContain('<div id="splash" aria-hidden="true">');
    const logo = fs.readFileSync(path.join(import.meta.dirname, '../../../design/reference/icons/logo.svg'), 'utf8');
    expect([...page.matchAll(/ d="([^"]+)"/g)].map(m => m[1])).toEqual([...logo.matchAll(/ d="([^"]+)"/g)].map(m => m[1]));
    expect(page).not.toMatch(/<style|\sstyle=|<script(?![^>]*\ssrc=)|\son\w+=/);
  });
  test('stays 0.7 seconds from the start of the page, not longer, and goes', () => {
    vi.useFakeTimers();
    show('navigate', '/', 500);
    vi.advanceTimersByTime(199);
    expect(splash()!.className).toBe('');
    vi.advanceTimersByTime(1);
    expect(splash()!.className).toBe('gone');
    vi.advanceTimersByTime(250);
    expect(splash()).toBeNull();
  });
  test('holds nobody up who reloads, goes back or comes for a screen of its own', () => {
    for (const [type, at] of [['reload', '/'], ['back_forward', '/'], ['navigate', '/proposals']] as const) { show(type, at); expect(splash(), `${type} ${at}`).toBeNull(); }
  });
});
