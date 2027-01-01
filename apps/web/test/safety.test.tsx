// The line under the top bar (APP-262): what is wrong, why, and the way to where it is put right, on every main screen.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { Now } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { CAUSES } from '../src/words.ts';
import { SCREENS } from './screens.ts';

// The app's own timer, which the setup puts to rest in the other tests: it asks once when the app opens.
vi.unmock('../src/now.ts');

type Safety = Now['safety'];
const quiet: Safety = { why: null, buys_stopped: false, no_stop: [] };
/** What `/api/now` answers, or null for no answer. */
let now: Now | null;
const say = (safety: Partial<Safety>, over: Partial<Now> = {}): void => { now = { ...demo.demoNow('paper', true), sample: false, stopped: false, safety: { ...quiet, ...safety }, ...over }; };
const connected = (yes: boolean): void => { vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(yes); };
const MAIN = ['01-today', '02-menu', '03-portfolio', '04-position', '07-market-news', '15-proposals', '20-scorecard'];
const open = async (id: string, change: object = {}): Promise<void> => {
  cleanup();
  const s = SCREENS.find(x => x.id === id)!;
  let told = false;
  vi.mocked(fetch).mockImplementation(async url => { if (url === '/api/now') { setTimeout(() => { told = true; }); return now ? new Response(JSON.stringify(now)) : new Response('{}', { status: 500 }); } return url === s.api ? new Response(JSON.stringify({ ...s.answer, ...change, sample: false })) : new Response('{}', { status: 404 }); });
  window.history.replaceState(null, '', s.path);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); expect(told || !navigator.onLine).toBe(true); });
  await act(async () => { await new Promise(done => { setTimeout(done, 5); }); });
};
const line = (): [text: string, to: string, look: string] | null => { const p = document.querySelector('.topbar .safe'); return p && [p.textContent.trim(), p.querySelector('a')!.getAttribute('href')!, p.className.replace('safe ', '')]; };
beforeEach(() => { say({}); connected(true); });
afterEach(() => { vi.restoreAllMocks(); });

test('every main screen says it under the bar, and no other: Agents has the cards for it', async () => {
  say({ why: 'owner' }, { stopped: true });
  for (const s of SCREENS) { await open(s.id); expect(line()?.[0], s.id).toBe(MAIN.includes(s.id) ? 'Trading is stopped \u00b7 You stopped it' : undefined); }
});

test('when all is well there is no line, and none while the first answer is on its way', async () => {
  await open('01-today');
  expect(line()).toBeNull();
  cleanup();
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/now' ? new Promise(() => undefined) : new Response(JSON.stringify(demo.demoToday('paper')))));
  render(<App />);
  await screen.findByText('$102,420');
  expect(line()).toBeNull();
});

test('each cause of a stop in the words that Agents has for it', async () => {
  for (const [why, words] of Object.entries(CAUSES)) { say({ why: why as Safety['why'] }, { stopped: true }); await open('01-today'); expect(line()).toEqual([`Trading is stopped \u00b7 ${words}`, '/agents', 'c-coral']); }
  say({}, { stopped: true }); // no cause is made up
  await open('01-today');
  expect(line()![0]).toBe('Trading is stopped');
});

const bare = (...all: [symbol: string, placing?: boolean][]): Partial<Safety> => ({ no_stop: all.map(([symbol, placing = false]) => ({ symbol, placing })) });
test.each([
  ['a holding without one', bare(['NOVA']), 'No working stop-loss: NOVA', '/portfolio/NOVA', 'c-coral'],
  ['three of them', bare(['NOVA'], ['MERI'], ['BTC/USD']), 'No working stop-loss: NOVA and 2 more', '/portfolio', 'c-coral'],
  ['a new one on its way', bare(['BTC/USD', true]), 'Stop-loss is being placed: BTC/USD', '/portfolio/BTC~USD', 'c-amber'],
  ['one on its way and one not', bare(['MERI', true], ['NOVA']), 'No working stop-loss: NOVA', '/portfolio', 'c-coral'],
  ['not known', { no_stop: null }, 'Not known whether your stop-losses work', '/agents', 'c-amber'],
  ['buys stopped', { buys_stopped: true }, 'Buys are stopped \u00b7 Daily loss limit reached', '/agents', 'c-amber'],
] as const)('%s', async (_, safety, text, to, look) => {
  say(safety);
  await open('01-today');
  expect(line()).toEqual([text, to, look]);
});

test('of several the worst is the one in sight, and how many more there are', async () => {
  const order: [Partial<Safety>, boolean, string][] = [
    [{ why: 'no_stop', ...bare(['NOVA']), buys_stopped: true }, true, 'Trading is stopped \u00b7 A position had no working stop-loss, and 2 more'],
    [{ ...bare(['NOVA']), buys_stopped: true }, false, 'No working stop-loss: NOVA, and 1 more'],
    [{ no_stop: null, buys_stopped: true }, false, 'Not known whether your stop-losses work, and 1 more'],
    [{ why: 'owner', no_stop: null }, true, 'Trading is stopped \u00b7 You stopped it, and 1 more'],
  ];
  for (const [safety, stopped, text] of order) { say(safety, { stopped }); await open('01-today'); expect(line()![0]).toBe(text); }
});

test('without a new answer the last line stays, with its time; with none at all it says that nobody knows', async () => {
  vi.useFakeTimers({ now: Date.parse('2026-12-29T14:02:00Z'), toFake: ['Date'] });
  say({ why: 'broker' }, { stopped: true });
  await open('01-today');
  vi.setSystemTime(Date.parse('2026-12-29T14:30:00Z'));
  connected(false);
  act(() => { window.dispatchEvent(new Event('offline')); });
  expect(line()![0]).toBe('Trading is stopped \u00b7 Alpaca rejected two orders in a row \u00b7 at 14:02 UK');
  now = null;
  for (const yes of [false, true]) { connected(yes); await open('01-today'); expect(line()).toEqual(['Not known whether trading is stopped', '/agents', 'c-amber']); }
  // The timer is switched off: its one answer is as good as the screen's own, and has no age to tell.
  say({ why: 'owner' }, { stopped: true, refresh: false });
  await open('01-today');
  expect(line()![0]).toBe('Trading is stopped \u00b7 You stopped it');
});

test('a Worker that does not know the field yet: not known, never fine, and nothing breaks', async () => {
  now = { ...demo.demoNow('paper', true), sample: false, stopped: false, safety: undefined } as unknown as Now;
  for (const id of ['01-today', '03-portfolio', '04-position']) { await open(id); expect(line()![0]).toBe('Not known whether your stop-losses work'); }
});

test('a tap never leads to the screen that is open', async () => {
  say(bare(['MERI']));
  await open('04-position');
  expect(line()![1]).toBe('/agents');
  say(bare(['MERI'], ['NOVA']));
  await open('03-portfolio');
  expect(line()![1]).toBe('/agents');
});

test('Proposals: while something is wrong it names no next run, and says a stop once', async () => {
  const none = { waiting: [], switch_on: false };
  await open('15-proposals', none);
  screen.getByText(/^Nothing to review\. Next run /);
  say({ buys_stopped: true });
  await open('15-proposals', none);
  screen.getByText('Nothing to review.');
  say({ why: 'owner' }, { stopped: true });
  await open('15-proposals', { ...none, switch_on: true });
  expect(screen.getAllByText(/Trading is stopped/)).toHaveLength(1);
  // The screen's own answer knows of the stop before the timer does: then the screen says it, whatever else the line has to say.
  for (const safety of [{}, bare(['NOVA']), { buys_stopped: true }, { no_stop: null }]) {
    say(safety);
    await open('15-proposals', { ...none, switch_on: true });
    screen.getByText(/^Trading is stopped\./);
  }
});

test('Position says that a new one is being placed only while it is, and Portfolio marks the name', async () => {
  const placing = 'No stop-loss is working. Pentad is placing a new one.';
  for (const [safety, there] of [[bare(['MERI', true]), true], [bare(['MERI']), false], [bare(['NOVA', true]), false]] as const) {
    say(safety);
    await open('04-position', { stop_loss: null });
    screen.getByText('Not working');
    expect(screen.queryByText(placing) !== null).toBe(there);
  }
  say(bare(['MERI']));
  await open('03-portfolio');
  const marked = [...document.querySelectorAll('.hold')].filter(r => r.textContent.includes('No working stop-loss')).map(r => r.querySelector('.tk')!.textContent);
  expect(marked).toEqual(['MERI']);
});
