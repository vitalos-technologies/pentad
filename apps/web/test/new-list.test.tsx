// The card on Agents while a new list of names waits for the Owner's word (ENG-006).
import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoAgents } from '@pentad/shared/demo';
import { WaitingList } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

type Waiting = NonNullable<WaitingList['waiting']>;
const n = (...symbols: string[]): { symbol: string; name: string }[] => symbols.map(symbol => ({ symbol, name: `${symbol} Inc` }));
const LIST: Waiting = {
  name: '2027-01-02-0a1b2c3d4e5f6071', built_on: '2027-01-02', first: false, counts: { us: 100, global: 29, crypto: 20 }, comes_in: n('LUMA', 'VOLT'),
  goes_out: [{ ...n('MERI')[0]!, held: true }, { ...n('KITE')[0]!, held: false }, { ...n('ZED')[0]!, held: false }],
  left_out: [{ reason: 'no address at SEC', symbols: ['QRS', 'TUV'] }], can_use: true, building: false, builds_left: 2,
};
const list = (waiting: Waiting | null): WaitingList => WaitingList.parse({ as_of: '2027-01-02T12:00:00Z', mode: 'paper', sample: false, waiting, in_force: null, building: false, builds_left: 3, failed: null });
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const refusal = (code: string, message: string): Response => answer({ error: { code, message } }, 409);

let sent: { path: string; body: unknown }[] = [], asked: string[] = [], now: WaitingList;
const open = async (waiting: Waiting | null, reply: () => Response | Promise<Response> = () => answer(now), sample = false): Promise<void> => {
  document.body.innerHTML = '';
  [sent, asked, now] = [[], [], list(waiting)];
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    const path = url as string;
    if (init?.method === 'POST') { sent.push({ path, body: JSON.parse(init.body as string) }); return reply(); }
    asked.push(path);
    return path === '/api/agents' ? answer({ ...demoAgents('paper'), sample }) : path === '/api/universe/waiting' ? answer(now) : answer({}, 404);
  });
  window.history.replaceState(null, '', '/agents');
  render(<App />);
  await screen.findByText('Fundamentals');
};
const card = async (): Promise<HTMLElement> => screen.findByRole('region', { name: 'A list of names is ready' });
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });

test('how many, who comes in, who goes out, and the held ones above all stand there before anything can be confirmed', async () => {
  await open(LIST);
  const c = await card();
  for (const t of ['149 names: 100 from the US, 29 from other countries, 20 coins. Built on 2 Jan.', '2 names come in, 3 names go out.', 'Out: MERI, KITE, ZED', 'In: LUMA, VOLT', 'Until you use it, the old list stays in force.',
    'You hold MERI, which goes out. It stays in your portfolio with its stop-loss and can still be sold. Pentad buys no more of it.']) within(c).getByText(t);
  expect(within(c).queryByText(/QRS/)).toBeNull();
  fireEvent.click(button('Who was left out, and why'));
  expect(c.textContent).toContain('No address at SEC: QRS, TUV');
  expect(sent).toEqual([]);
});

test('"Use this list" asks once more, names the held ones again, and sends back exactly the list that was looked at', async () => {
  await open(LIST, () => { now = list(null); return answer(now); });
  await card();
  fireEvent.click(button('Use this list'));
  let ask = screen.getByRole('alertdialog', { name: 'Use this list?' });
  expect(ask.textContent).toContain('149 names. 2 names come in, 3 names go out. You hold MERI');
  fireEvent.click(within(ask).getByRole('button', { name: 'Not now' }));
  expect(sent).toEqual([]);
  fireEvent.click(button('Use this list'));
  // A newer list arrives while the question stands.
  now = list({ ...LIST, name: '2027-01-03-0a1b2c3d4e5f6071', goes_out: [], comes_in: n('NEW') });
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('In: NEW');
  ask = screen.getByRole('alertdialog', { name: 'Use this list?' });
  expect(ask.textContent).toContain('3 names go out');
  fireEvent.click(within(ask).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('The new list is in force.');
  expect(sent).toEqual([{ path: '/api/universe/let-in', body: { name: LIST.name } }]);
  expect(screen.queryByText('A list of names is ready')).toBeNull();
});

test('a refusal shows the Worker\'s words and reads the list again; an answer in which it still waits is no yes', async () => {
  await open(LIST, () => { now = list({ ...LIST, comes_in: n('NEW') }); return refusal('list_moved', 'There is a newer list. Nothing was changed.'); });
  await card();
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('There is a newer list. Nothing was changed.');
  await screen.findByText('In: NEW');
  await open(LIST);
  await card();
  fireEvent.click(button('Use this list'));
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Use this list' }));
  await screen.findByText('Pentad could not confirm that. Look at it again.');
  expect(screen.queryByText('The new list is in force.')).toBeNull();
});

test('"Build it again": sent once, then neither button while it is built; none left today is said', async () => {
  await open(LIST, () => { now = list({ ...LIST, building: true, builds_left: 1 }); return answer(now); });
  await card();
  fireEvent.click(button('Build it again'));
  await screen.findByText('A new list is being built. It shows here when it is ready.');
  expect(sent).toEqual([{ path: '/api/universe/build', body: {} }]);
  for (const name of ['Use this list', 'Build it again']) expect(screen.queryByRole('button', { name })).toBeNull();
  now = list(LIST);
  fireEvent.click(button('Look again'));
  await screen.findByRole('button', { name: 'Use this list' });
  await open({ ...LIST, builds_left: 0 });
  await screen.findByText('All three builds of today are used.');
  expect(screen.queryByRole('button', { name: 'Build it again' })).toBeNull();
});

test('too old: it can only be built again. The first one: there is no old list, and nothing to compare with', async () => {
  await open({ ...LIST, can_use: false });
  await screen.findByText('This list has waited more than three days, so it is too old to use. Build it again.');
  expect(screen.queryByRole('button', { name: 'Use this list' })).toBeNull();
  await open({ ...LIST, first: true, goes_out: [], counts: { us: 1, global: 0, crypto: 1 } });
  const c = await card();
  within(c).getByText('2 names: 1 from the US, 0 from other countries, 1 coin. Built on 2 Jan.');
  within(c).getByText('Until you use it, Pentad has no names to research.');
  expect(c.textContent).not.toMatch(/old list|come in|go out/);
  fireEvent.click(button('All names, and who was left out'));
  expect(c.textContent).toContain('LUMA, VOLT');
});

test('nothing waits: no card. The sample never asks. A list that cannot be read is said, and Agents stays', async () => {
  await open(null);
  await vi.waitFor(() => expect(asked).toContain('/api/universe/waiting'));
  expect(screen.queryByText('A list of names is ready')).toBeNull();
  await open(LIST, undefined, true);
  expect(asked).not.toContain('/api/universe/waiting');
  await open(LIST);
  vi.mocked(fetch).mockImplementation(async url => (url === '/api/agents' ? answer({ ...demoAgents('paper'), sample: false }) : answer({}, 500)));
  document.dispatchEvent(new Event('visibilitychange'));
  await screen.findByText('Whether a new list of names waits for you could not be read.');
  button('Stop all trading');
});

test('with no connection the saved list is there to read, and nothing can be sent', async () => {
  await open(LIST);
  await card();
  vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
  document.dispatchEvent(new Event('visibilitychange'));
  await vi.waitFor(() => expect(button('Use this list').disabled).toBe(true));
  expect(button('Build it again').disabled).toBe(true);
});
