// Audit trail (APP-249, APP-255): one fixed sentence for each kind of record, the filters, and the page after.
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoAudit } from '@pentad/shared/demo';
import { AUDIT, type Audit, type AuditRow } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';

const base = demoAudit('paper'), blank: AuditRow = { id: 'a:1', at: base.as_of, kind: 'pin', name: null, side: null, order_id: null, device: null, cause: null, alert: null, names: null };
const asked: string[] = [];
const open = async (answer: (url: string) => Audit): Promise<void> => {
  asked.length = 0;
  vi.mocked(fetch).mockImplementation(async input => { const url = input as string; if (!url.startsWith('/api/audit')) return new Response('{}', { status: 404 }); asked.push(url); return new Response(JSON.stringify(answer(url))); });
  window.history.replaceState(null, '', '/audit');
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('.dayrow, .plain')).not.toBeNull(); });
};
const lines = (): string[] => [...document.querySelectorAll('.act-text')].map(e => e.textContent);

test('every kind has a sentence of its own, and one that is not known is another event that leads nowhere', async () => {
  const kinds = [...Object.values(AUDIT).flat(), 'other' as const];
  await open(() => ({ ...base, items: kinds.map((kind, k) => ({ ...blank, id: `a:${k}`, kind })) }));
  expect([lines().length, new Set(lines()).size]).toEqual([kinds.length, kinds.length]);
  expect(lines().at(-1)).toBe('Another event');
  expect([...document.querySelectorAll('.dayrow')].at(-1)!.querySelector('a')).toBeNull();
});
test('it names what it is about, and leads there', async () => {
  const nova = base.items[0]!.name;
  await open(() => ({ ...base, items: [
    { ...blank, id: 'a:1', kind: 'confirm', name: nova, side: 'buy', order_id: 'o1' }, { ...blank, id: 'a:2', kind: 'skip', name: nova, side: 'sell' }, { ...blank, id: 'a:3', kind: 'alert_added', name: nova, alert: { direction: 'below', target: '380.00' } },
    { ...blank, id: 's:4', kind: 'stopped', cause: 'no_stop' }, { ...blank, id: 'a:5', kind: 'universe_let_in', names: { in: 3, out: 2 } }, { ...blank, id: 'k:6', kind: 'passkey_added', device: 'Phone' }, { ...blank, id: 'a:7', kind: 'notices_set' },
  ] }));
  expect(lines()).toEqual(['You sent an order: Buy NOVA', 'You skipped a proposal: Sell NOVA', 'You set a price alert: NOVA below $380.00', 'Pentad stopped trading: a position had no working stop-loss', 'You let in a new list of stocks: 3 in, 2 out', 'A passkey was added: Phone', 'You changed which messages reach your phone']);
  expect([...document.querySelectorAll('.dayrow')].map(e => e.querySelector('a')?.getAttribute('href') ?? null)).toEqual(['/orders/o1', null, '/asset/NOVA/alert', '/agents', '/agents', '/security', '/notification-settings']);
});
test('the filter and the next page go to the Worker', async () => {
  await open(url => (url.includes('before=') ? { ...base, items: [{ ...blank, id: 'a:9', kind: 'all_read', at: '2026-12-01T09:00:00.000Z' }] } : { ...base, next: '2026-12-02T09:00:00.000Z~a:3' }));
  fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
  await screen.findByText('You marked all notifications as read');
  fireEvent.click(screen.getByRole('button', { name: 'By Pentad' }));
  await vi.waitFor(() => expect(asked.at(-1)).toBe('/api/audit?filter=system'));
  expect(asked.slice(0, 2)).toEqual(['/api/audit?filter=all', '/api/audit?filter=all&before=2026-12-02T09%3A00%3A00.000Z~a%3A3']);
});
