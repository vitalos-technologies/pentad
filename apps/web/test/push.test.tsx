// Asking for notifications (ALR-002): only from a tap, only when something can be sent, and this phone alone.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { PushDevice } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const KEY = `B${'A'.repeat(86)}`, OTHER = `B${'B'.repeat(86)}`;
const bytes = (key: string): ArrayBuffer => Uint8Array.from(atob(key), c => c.charCodeAt(0)).buffer;
const keys = { p256dh: `B${'C'.repeat(86)}`, auth: 'D'.repeat(22) };
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });

let steps: string[], sent: { path: string; method: string; body: unknown }[], allowed: NotificationPermission, held: { key: string } | null;
/** A phone with a service worker. `steps` is what was asked of it, in order. */
const phone = (): void => {
  const subscription = (key: string): object => ({ options: { applicationServerKey: bytes(key) }, unsubscribe: async () => { steps.push('unsubscribe'); held = null; return true; }, toJSON: () => ({ endpoint: 'https://push.example.invalid/1', expirationTime: null, keys }) });
  const registration = { pushManager: {
    getSubscription: async () => (held ? subscription(held.key) : null),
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
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on here' }));
  await vi.waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on here' })).toBeNull());
  expect(steps).toEqual(['ask', 'unsubscribe', 'subscribe true']);
  expect([held?.key, sent.length]).toEqual([KEY, 1]);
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
