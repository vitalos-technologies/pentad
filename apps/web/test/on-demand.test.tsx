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
