// Asking for notifications (ALR-002): only from a tap, only when something can be sent, and this phone alone.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { PushDevice } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const KEY = `B${'A'.repeat(86)}`, OTHER = `B${'B'.repeat(86)}`;
const bytes = (key: string): ArrayBuffer => Uint8Array.from(atob(key), c => c.charCodeAt(0)).buffer;
const ENDPOINT = 'https://push.example.invalid/1';
const keys = { p256dh: `B${'C'.repeat(86)}`, auth: 'D'.repeat(22) };
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

/** From the phone's answer to the screen there are only promises, and all of those have run when the next task begins. */
const everyPromise = (): Promise<void> => act(async () => { await new Promise(done => { setTimeout(done); }); });
/** How often the app has looked at what this phone holds. */
let looks = 0;
let steps: string[], sent: { path: string; method: string; body: unknown }[], allowed: NotificationPermission, held: { key: string } | null;
/** A phone with a service worker. `steps` is what was asked of it, in order. */
const phone = (): void => {
  const subscription = (key: string): object => ({ options: { applicationServerKey: bytes(key) }, unsubscribe: async () => { steps.push('unsubscribe'); held = null; return true; }, endpoint: ENDPOINT, toJSON: () => ({ endpoint: ENDPOINT, expirationTime: null, keys }) });
  const registration = { pushManager: {
    getSubscription: async () => { looks++; return held ? subscription(held.key) : null; },
    subscribe: async (o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => { steps.push(`subscribe ${o.userVisibleOnly}`); held = { key: btoa(String.fromCharCode(...o.applicationServerKey)).replace('=', '') }; return subscription(held.key); },
  } };
  vi.stubGlobal('PushManager', vi.fn());
  vi.stubGlobal('Notification', { get permission() { return allowed; }, requestPermission: async () => { steps.push('ask'); return allowed; } });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration, ready: Promise.resolve(registration) } });
};
beforeEach(() => { steps = []; sent = []; allowed = 'granted'; held = null; Reflect.deleteProperty(navigator, 'serviceWorker'); });

const real = { ...demo.demoAgents('paper'), sample: false };
const agents = (on: boolean): object => ({ ...real, device: { ...real.device, proposal_alerts: on } });
const open = (path: string, reads: Record<string, object>, key: string | null = KEY, change = (path_: string): Response => answer(path_ === '/api/push/subscribe' ? { ...demo.demoPush('paper', true), sample: false } : {})): void => {
  const all: Record<string, object> = { ...reads, ...(key !== 'no route' && { '/api/push/key': { as_of: real.as_of, mode: 'paper', sample: false, key } }) };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (!init?.method) return answer(all[url as string] ?? {}, all[url as string] ? 200 : 404);
    sent.push({ path: url as string, method: init.method, body: JSON.parse(init.body as string) as unknown });
    return change(url as string);
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const toggle = async (): Promise<HTMLButtonElement> => { const t = await screen.findByRole<HTMLButtonElement>('switch', { name: 'Proposal alerts' }); await vi.waitFor(() => expect(t.disabled).toBe(false)); return t; };

test('nothing is asked when a screen opens; the switch asks, then stores this phone and nothing more', async () => {
  phone();
  open('/agents', { '/api/agents': agents(false) });
  const t = await toggle();
  expect(steps).toEqual([]);
  fireEvent.click(t);
  await vi.waitFor(() => expect(t.getAttribute('aria-checked')).toBe('true'));
  expect(steps).toEqual(['ask', 'subscribe true']);
  expect(sent).toEqual([{ path: '/api/push/subscribe', method: 'POST', body: { endpoint: 'https://push.example.invalid/1', keys } }]);
  expect(PushDevice.safeParse(sent[0]!.body).success).toBe(true);
});

test('off is off for proposals, and the phone keeps what it agreed to: a safety notice still has to reach it', async () => {
  phone(); held = { key: KEY };
  open('/agents', { '/api/agents': agents(true) }, KEY, () => answer({ ...demo.demoPush('paper', false), sample: false }));
  const t = await toggle();
  fireEvent.click(t);
  await vi.waitFor(() => expect(t.getAttribute('aria-checked')).toBe('false'));
  expect([steps, sent.map(s => s.method)]).toEqual([[], ['DELETE']]);
});

test('no permission, no key, no way to show one: each says why, and nothing is stored', async () => {
  for (const [make, key, says, asks] of [
    [() => { phone(); allowed = 'denied'; }, KEY, /^Notifications are off for Pentad on this phone\./, ['ask']],
    [phone, null, 'Pentad cannot send notifications yet.', []],
    [phone, 'no route', 'Pentad cannot send notifications yet.', []], // a Worker that does not have the route yet
    [() => { /* a browser without them */ }, KEY, /add Pentad to the Home Screen first/, []],
  ] as const) {
    make();
    steps = []; sent = [];
    open('/agents', { '/api/agents': agents(false) }, key);
    const t = await toggle();
    fireEvent.click(t);
    await screen.findByText(says);
    expect([t.getAttribute('aria-checked'), steps, sent]).toEqual(['false', asks, []]);
    cleanup();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
});

test('a phone that agreed with an older key is told, and agrees again with the new one', async () => {
  phone(); held = { key: OTHER };
  open('/agents', { '/api/agents': agents(true) });
  await screen.findByText('Not on this phone');
  fireEvent.click(screen.getByRole('button', { name: 'Turn on here' }));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull());
  expect(steps).toEqual(['ask', 'unsubscribe', 'subscribe true']);
  expect([held?.key, sent.length]).toEqual([KEY, 1]);
});

test('after a sign-out the browser still has what it agreed to, so the phone is not said to be off, only not checked', async () => {
  phone(); held = { key: KEY };
  open('/agents', { '/api/agents': agents(true) });
  await screen.findByText('Not checked on this phone');
  cleanup(); held = null;
  open('/agents', { '/api/agents': agents(true) });
  await screen.findByText('Not on this phone');
});

test('only the Worker\'s yes makes a phone one that gets them: when storing it fails, it says so, and still does the next time', async () => {
  phone();
  let up = false;
  const start = (): void => open('/agents', { '/api/agents': agents(true) }, KEY, () => (up ? answer({ ...demo.demoPush('paper', true), sample: false }) : answer({ error: { code: 'x', message: 'Something went wrong.' } }, 500)));
  const row = (): Promise<HTMLElement> => screen.findByRole('button', { name: 'Turn on here' });
  start();
  fireEvent.click(await row());
  await screen.findByText('Something went wrong.');
  expect([held?.key, await row()].every(Boolean)).toBe(true); // the browser agreed, the row stays
  cleanup(); start();
  up = true;
  fireEvent.click(await row());
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull());
  const before = looks;
  cleanup(); start();
  await toggle();
  await vi.waitFor(() => expect(looks).toBeGreaterThan(before));
  await everyPromise();
  expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull();
  // A tap that fails later does not make a phone that is stored look lost.
  up = false;
  cleanup(); start();
  fireEvent.click(await toggle());
  await screen.findByText('Something went wrong.');
  expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull();
});

test('a key that could not be read is not called a key that does not exist, and the next tap has a new one', async () => {
  phone();
  let up = false;
  open('/agents', { '/api/agents': agents(false) });
  const real_ = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/api/push/key' && !up ? answer({ error: { code: 'x', message: 'x' } }, 500) : real_(url, init)));
  const t = await toggle();
  fireEvent.click(t);
  await screen.findByText('Notifications could not be checked. Try again.');
  expect([steps, sent]).toEqual([[], []]);
  up = true;
  // This tap reads the key again and still says that it could not; the one after it has the key.
  const before = looks;
  fireEvent.click(t);
  await vi.waitFor(() => expect(looks).toBeGreaterThan(before));
  await everyPromise();
  fireEvent.click(t);
  await vi.waitFor(() => expect(t.getAttribute('aria-checked')).toBe('true'));
  expect(steps[0]).toBe('ask');
});

test('on the sample nothing is asked of the phone', async () => {
  phone();
  const sample = demo.demoAgents('paper');
  open('/agents', { '/api/agents': { ...sample, device: { ...sample.device, proposal_alerts: false } } });
  fireEvent.click(await toggle());
  await vi.waitFor(() => expect(sent).toEqual([{ path: '/api/push/subscribe', method: 'POST', body: {} }]));
  expect(steps).toEqual([]);
});

test('a price alert with a push makes sure of the phone first and leaves "Proposal alerts" alone; without one it does not ask', async () => {
  phone();
  const alerts = { ...demo.demoAlerts('paper', 'NOVA')!, sample: false };
  const start = async (): Promise<void> => { steps = []; sent = []; open('/asset/NOVA/alert', { [`/api/alerts?symbol=NOVA`]: alerts }); await vi.waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Create alert' }).disabled).toBe(false)); };
  await start();
  fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
  await vi.waitFor(() => expect(window.location.pathname).toBe('/notifications'));
  expect(steps).toEqual(['ask', 'subscribe true']);
  expect(sent.map(s => s.path)).toEqual(['/api/push/subscribe', '/api/alerts']);
  expect(sent[0]!.body).toEqual({ endpoint: 'https://push.example.invalid/1', keys, alerts_only: true });

  cleanup();
  allowed = 'denied';
  await start();
  fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
  await screen.findByText(/^Notifications are off .* The alert was not created\./);
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByRole('switch', { name: 'Push notification' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create alert' }));
  await vi.waitFor(() => expect(window.location.pathname).toBe('/notifications'));
  expect([steps, sent.map(s => s.path)]).toEqual([['ask'], ['/api/alerts']]);
});

const notes = { '/api/notifications': { ...demo.demoNotifications('paper'), sample: false } };
const devices = (...all: [string, string, string][]): object => ({ as_of: real.as_of, mode: 'paper', sample: false, devices: all.map(([id, name, mark]) => ({ id, name, added_at: '2026-12-20T10:00:00.000Z', reached_at: null, mark })) });
const markOf = async (address: string): Promise<string> => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(address))), b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);

test('the devices stand at the end of Notifications; this one is called so, and one is removed after a question', async () => {
  localStorage.setItem('pentad:push-stored', ENDPOINT);
  open('/notifications', { ...notes, '/api/push/devices': devices(['d1', 'iPhone', await markOf(ENDPOINT)], ['d2', 'Windows computer', 'f'.repeat(16)]) }, KEY, () => answer(devices(['d1', 'iPhone', 'a'.repeat(16)])));
  expect(await screen.findByText('This device')).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Devices' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Remove Windows computer, added 20 Dec$/ }));
  expect(sent).toEqual([]);
  screen.getByText(/It is told, and so are your other devices\./);
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await vi.waitFor(() => expect(sent.map(s => [s.method, s.path])).toEqual([['DELETE', '/api/push/devices/d2']]));
});
test('after a sign-out this device is still called so: what the browser holds tells it when nothing is stored', async () => {
  phone();
  held = { key: KEY };
  localStorage.clear(); // as a sign-out leaves it
  const list = { ...notes, '/api/push/devices': devices(['d1', 'iPhone', await markOf(ENDPOINT)], ['d2', 'iPhone', 'f'.repeat(16)]) };
  open('/notifications', list);
  await screen.findByText('This device');
  expect(screen.getAllByText('iPhone')).toHaveLength(1);
  // Nothing held either: then no row says so, and none is taken for it.
  cleanup();
  held = null;
  open('/notifications', list);
  expect(await screen.findAllByText('iPhone')).toHaveLength(2);
  await everyPromise();
  expect(screen.queryByText('This device')).toBeNull();
});
test('before the only device goes, the screen says what that means', async () => {
  open('/notifications', { ...notes, '/api/push/devices': devices(['d1', 'iPhone', 'a'.repeat(16)]) });
  fireEvent.click(await screen.findByRole('button', { name: /^Remove iPhone/ }));
  screen.getByText(/It is told\. No device will get safety notices then\./);
});
test('a phone that gets no messages says so and leads to the switch; one that does, and the sample, say nothing', async () => {
  const off = 'Phone messages are off here';
  open('/notifications', { ...notes, '/api/push/devices': devices() });
  expect((await screen.findByText(off)).closest('a')!.getAttribute('href')).toBe('/agents#alerts');
  expect(screen.queryByText('Devices')).toBeNull();
  // Another phone gets them, this one does not.
  cleanup();
  open('/notifications', { ...notes, '/api/push/devices': devices(['d1', 'iPhone', 'a'.repeat(16)]) });
  await screen.findByText(off);
  screen.getByText('iPhone');
  cleanup();
  localStorage.setItem('pentad:push-stored', ENDPOINT);
  open('/notifications', { ...notes, '/api/push/devices': devices(['d1', 'iPhone', await markOf(ENDPOINT)]) });
  await screen.findByText('This device');
  expect(screen.queryByText(off)).toBeNull();
  cleanup();
  localStorage.clear();
  open('/notifications', { ...notes, '/api/push/devices': { ...devices(), sample: true } });
  await screen.findByText('Alert settings');
  await everyPromise();
  expect(screen.queryByText(off)).toBeNull();
});
test('every read says whether somebody can see the page', async () => {
  const said = (): string[] => vi.mocked(fetch).mock.calls.filter(c => c[0] === '/api/notifications').map(c => new Headers(c[1]!.headers).get('pentad-visible')!);
  open('/notifications', notes); await screen.findByText('Alert settings'); expect(said()).toEqual(['1']); cleanup(); vi.mocked(fetch).mockClear();
  const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  try { open('/notifications', notes); await screen.findByText('Alert settings'); expect(said()).toEqual(['0']); } finally { state.mockRestore(); }
});
