// Screen 42 (APP-242): a switch says what is so, and nothing about safety has one.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import type { NoticeChange, NoticeSettings } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';

let data: NoticeSettings, sent: unknown[], answer: (c: NoticeChange) => Response;
const open = async (): Promise<void> => { cleanup(); window.history.replaceState(null, '', '/notification-settings'); render(<App />); await screen.findByText('What may wait'); };
const on = (name: string): boolean => screen.getByRole('switch', { name }).getAttribute('aria-checked') === 'true';
const GROUPS = ['Proposals', 'The evening run', 'List of stocks', 'Price alerts', 'Reminders'];
beforeEach(() => {
  data = { ...demo.demoNoticeSettings('paper', { quiet: null }), quiet_chosen: false, sample: false }; sent = [];
  answer = c => { data = { ...data, ...c, ...(c.quiet !== undefined && { quiet_chosen: true }) } as NoticeSettings; return new Response(JSON.stringify(data)); };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method === 'PUT') { const c = JSON.parse(init.body as string) as NoticeChange; sent.push(c); return answer(c); }
    return url === '/api/notification-settings' ? new Response(JSON.stringify(data)) : new Response('{}', { status: 404 });
  });
});

test('"Proposal alerts" first, five groups that may wait, the quiet hours; what is always sent has no switch', async () => {
  await open();
  expect(screen.getAllByRole('switch').map(s => document.getElementById(s.getAttribute('aria-labelledby')!)!.textContent)).toEqual(['Proposal alerts', ...GROUPS, 'Quiet hours']);
  openMore();
  expect(screen.getByText('A holding without a working stop-loss').closest('li')!.querySelector('button')).toBeNull();
  expect(screen.getByText("These come at any hour, also in the quiet hours. They can’t be turned off.")).toBeTruthy();
});

test('a switch moves when the Worker has kept it, and not when it refused', async () => {
  await open();
  fireEvent.click(screen.getByRole('switch', { name: 'Reminders' }));
  expect(on('Reminders')).toBe(true);
  await vi.waitFor(() => expect(on('Reminders')).toBe(false));
  expect(sent).toEqual([{ muted: ['reminders'] }]);
  answer = () => new Response(JSON.stringify({ error: { code: 'x', message: 'Something went wrong. Nothing was changed.' } }), { status: 500 });
  fireEvent.click(screen.getByRole('switch', { name: 'Reminders' }));
  await screen.findByText('Something went wrong. Nothing was changed.');
  expect(on('Reminders')).toBe(false);
});

test('quiet hours begin with 22:00 until 07:00, can be moved, and never end when they begin', async () => {
  await open();
  expect(screen.getByText('Until you choose, only Intelligence is quiet: 22:30 to 07:00 UK.')).toBeTruthy();
  fireEvent.click(screen.getByRole('switch', { name: 'Quiet hours' }));
  const from = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Quiet from, UK time' });
  expect([from.value, screen.queryByText(/^Until you choose/)]).toEqual(['22:00', null]);
  fireEvent.change(from, { target: { value: '23:30' } });
  await vi.waitFor(() => expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Quiet from, UK time' }).value).toBe('23:30'));
  fireEvent.change(screen.getByRole('combobox', { name: 'Quiet from, UK time' }), { target: { value: '07:00' } });
  expect(sent).toEqual([{ quiet: { from: '22:00', to: '07:00' } }, { quiet: { from: '23:30', to: '07:00' } }]);
});

test('nothing reads as on that goes to no phone: "Proposal alerts" off, no device, and this phone refusing', async () => {
  data.proposal_alerts = false;
  await open();
  expect(GROUPS.map(on)).toEqual([false, false, false, true, true]);
  expect(screen.getByRole<HTMLButtonElement>('switch', { name: 'Proposals' }).disabled).toBe(true);
  openMore();
  expect(screen.getByText('“Proposal alerts” is off, so this stands in the app only:').nextElementSibling!.querySelectorAll('li').length).toBe(1);
  expect(screen.getByText('The first three stay off with it')).toBeTruthy();
  data = { ...data, devices: 0 };
  await open();
  expect(GROUPS.map(on)).toEqual([false, false, false, false, false]);
  expect(screen.getByText('No device gets them yet')).toBeTruthy();
  data = { ...data, devices: 1, proposal_alerts: true };
  const usual = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (url === '/api/push/key' ? new Response(JSON.stringify({ as_of: data.as_of, mode: 'paper', sample: false, key: `B${'A'.repeat(86)}` })) : usual(url, init)));
  await open();
  await screen.findByRole('button', { name: 'Turn on here' });
});
