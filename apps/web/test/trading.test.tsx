// Screens 13 and 15 to 19: what each tap sends, how often, and what the Owner is told (APP-114, 115, 117 to 123).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { COINGECKO } from '@pentad/shared/credits';
import * as demo from '@pentad/shared/demo';
import type { Agents, CancelResult, Check, ConfirmResult, OrderStatus, Orders, ProposalDetail, Proposals } from '@pentad/shared/schemas';
import gate from '../../../packages/core/src/risk.ts?raw';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';
import { SCREENS } from './screens.ts';

const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const failure = (message: string, status: number): Response => answer({ error: { code: 'x', message } }, status);
interface Sent { path: string; method: string; key: string; body: unknown }
let sent: Sent[] = [];
/** Reads answer from the sample; `changes` says what each change answers. Every change is written down. */
const open = (path: string, reads: Record<string, object> = {}, changes: (s: Sent) => Response | Promise<Response> = () => failure('unexpected', 500)): void => {
  sent = [];
  const all: Record<string, object | null> = {
    '/api/today': demo.demoToday('paper'), '/api/proposals': demo.demoProposals('paper'), '/api/proposals/prop_demo_nova': demo.demoProposal('paper', 'prop_demo_nova'),
    '/api/orders/demo': demo.demoOrder('paper', 'demo'), '/api/orders': demo.demoOrders('paper'), '/api/agents': demo.demoAgents('paper'), ...reads,
  };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (!init?.method || init.method === 'GET') return answer(all[url as string] ?? {}, all[url as string] ? 200 : 404);
    const s = { path: url as string, method: init.method, key: new Headers(init.headers).get('idempotency-key')!, body: JSON.parse(init.body as string) as unknown };
    sent.push(s);
    return changes(s);
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const button = (name: string): HTMLButtonElement => screen.getByRole('button', { name });
const tap = (name: string): void => { fireEvent.click(button(name)); };
const href = (name: string | RegExp): string | null => screen.getAllByRole('link', { name })[0]!.getAttribute('href');
const at = (): string => window.location.pathname;
const failing = (checks: readonly Check[]): Check[] => checks.map(c => (c.key === 'daily_loss' ? { ...c, ok: false, title: 'Daily loss limit reached', text: 'The portfolio is down 2.1% today. The limit is 2%.' } : c));

const broken = { passed: 4, of: 5 as const, checks: failing(demo.demoConfirm('paper', 'prop_demo_nova')!.risk!.checks) };

test('Proposals: every tap goes where the mockup goes', async () => {
  open('/proposals');
  await screen.findByText('$379.60 · \u22128%');
  expect([href(/Novaline Systems/), href(/Revenue up 31%/), href(/12% above/), href(/Risk checks/)]).toEqual(['/asset/NOVA', '/news', '/asset/NOVA/chart', '/agents']);
  expect(screen.getByText('1 waiting · Today, 21:42')).toBeTruthy();
});

test('Approve sends one approval with a key, then opens Review order; Confirm sends once, then opens the order', async () => {
  open('/proposals', {}, s => answer(s.path.endsWith('approve') ? demo.demoApprove('paper', 'prop_demo_nova') : demo.demoConfirm('paper', 'prop_demo_nova')));
  await screen.findByText('$414.00');
  tap('Approve paper trade');
  fireEvent.click(button('Approve paper trade'));
  await screen.findByText('$80,345.67');
  expect(at()).toBe('/proposals/prop_demo_nova/review');
  tap('Confirm paper order');
  fireEvent.click(button('Confirm paper order'));
  await screen.findByText('0 of 9.895');
  expect(at()).toBe('/orders/demo');
  expect(sent.map(s => s.path)).toEqual(['/api/proposals/prop_demo_nova/approve', '/api/proposals/prop_demo_nova/confirm']);
  expect(sent[1]!.body).toEqual({ qty: '9.895', limit_price: '414.00', stop_price: '379.60', max_cost_cents: 409_653, proof: null }); // what the screen showed; the sample asks for no passkey
  for (const s of sent) expect(s.key).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
  expect(sent[0]!.key).not.toBe(sent[1]!.key);
});

test('Confirm with no answer: the next tap carries the same key, so it cannot become a second order', async () => {
  let n = 0;
  open('/proposals/prop_demo_nova/review', {}, () => { if (n++ === 0) throw new TypeError('lost'); return answer(demo.demoConfirm('paper', 'prop_demo_nova')); });
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  const said = await screen.findByText(/^No answer came back/);
  expect(said.textContent).not.toMatch(/nothing was sent/i); // it may have been
  tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(sent[0]!.key).toBe(sent[1]!.key);
});

test('Confirm refused by the Worker shows its words, and a new tap is a new change', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => failure('Expired: a newer run replaced it.', 422));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText('Expired: a newer run replaced it.');
  tap('Confirm paper order');
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[0]!.key).not.toBe(sent[1]!.key);
});

test('Confirm when a check now fails: which one, that nothing was sent, and no button to try again', async () => {
  const refused: ConfirmResult = { ...demo.demoConfirm('paper', 'prop_demo_nova')!, order_id: null, outcome: 'blocked', message: 'Nothing was sent.', reasons: ['The price has moved more than 2%.'] };
  open('/proposals/prop_demo_nova/review', {}, () => answer({ ...refused, risk: broken }));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText('Nothing was sent.');
  expect(screen.getByText('Daily loss limit reached')).toBeTruthy();
  expect(screen.getByText('The price has moved more than 2%.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
  expect(at()).toBe('/proposals/prop_demo_nova/review');
});

test('signed out in the middle: says nothing was sent', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => ({ type: 'opaqueredirect', status: 0, ok: false }) as Response);
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText(/^You are signed out\. Nothing was sent\./);
});

test.each([['newer_run', 'Expired: a newer run replaced it'], ['stopped', 'Expired: trading was stopped'], ['daily_loss', 'Expired: the daily loss limit was reached'], ['too_old', 'Expired: the next evening run was due'], [null, 'Expired']] as const)('Review order: expired because %s reads "%s", and cannot be confirmed', async (expired_because, words) => {
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, proposal: { ...nova.proposal, status: 'expired', expired_because } } satisfies ProposalDetail });
  await screen.findByText(words);
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
});

test('Review order: only an approved proposal whose checks all pass can be confirmed', async () => {
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  for (const [status, words] of [['awaiting_approval', 'An approval lasts 10 minutes.'], ['skipped', 'Skipped by you'], ['confirmed', 'This order was already sent. It is in Order history.'], ['closed', 'This proposal is closed.'], ['blocked', 'Blocked by the risk gate. Nothing was sent.']] as const) {
    open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, proposal: { ...nova.proposal, status } } satisfies ProposalDetail });
    await screen.findByText(words);
    expect(screen.queryByRole('button', { name: 'Confirm paper order' }), status).toBeNull();
    document.body.innerHTML = '';
  }
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, proposal: { ...nova.proposal, status: 'failed_recheck', checks: failing(nova.proposal.checks) } } satisfies ProposalDetail });
  await screen.findByText('Nothing was sent.');
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
});

test('Review order: a coin says Limit and has no queue note; a sale has no stop and names no maximum cost', async () => {
  const orbt = demo.demoProposal('paper', 'prop_demo_orbt')!;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...orbt, proposal: { ...orbt.proposal, status: 'approved', checks: orbt.proposal.checks.map(c => ({ ...c, ok: true })) } } satisfies ProposalDetail });
  await screen.findByText('Limit buy');
  expect(screen.getByText('A fill is not guaranteed.')).toBeTruthy();
  expect(screen.queryByText(/US session/)).toBeNull();
  document.body.innerHTML = '';
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, cash_after_cents: null, proposal: { ...nova.proposal, side: 'sell', order_type: 'market', limit_price: null, stop_loss: null, stop_below_bps: null, max_cost_cents: null } } satisfies ProposalDetail });
  await screen.findByText('Market sell');
  expect(screen.queryByText('Maximum cost')).toBeNull();
  expect(screen.getByText('9.895 shares at the market price')).toBeTruthy();
});

test('Review order: cash and market hours that are not known are said to be, and are never zero', async () => {
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, market: null, cash_before_cents: null, cash_after_cents: null } satisfies ProposalDetail });
  await screen.findByText('Market hours not known');
  expect(screen.getAllByText('—')).toHaveLength(2);
  expect(screen.queryByText(/\$0/)).toBeNull();
  screen.getByText('A fill is not guaranteed.');
});

test('Agents: an old answer from Alpaca says how old it is, a fresh one does not', async () => {
  const a = demo.demoAgents('paper'), broker = { state: 'ok' as const, set_up: true, connected: true, reason: null };
  open('/agents', { '/api/agents': { ...a, as_of: '2026-12-28T22:00:00Z', broker: { ...broker, answered_at: '2026-12-28T14:05:00Z' } } satisfies Agents });
  await screen.findByText('Last answered today, 14:05 UK');
  document.body.innerHTML = '';
  open('/agents', { '/api/agents': { ...a, as_of: '2026-12-28T22:00:00Z', broker: { ...broker, answered_at: '2026-12-28T21:59:00Z' } } satisfies Agents });
  await screen.findByText('Connected');
  expect(screen.queryByText(/Last answered/)).toBeNull();
});

test('Order status of a stop-loss that sold: its stop price, and nothing to cancel', async () => {
  const o = demo.demoOrder('paper', 'demo')!;
  open('/orders/stop', { '/api/orders/stop': { ...o, order: { ...o.order, id: 'stop', side: 'sell', order_type: 'stop', status: 'filled' }, limit_price: null, stop_price: '380', cash_reserved_cents: 0, can_cancel: false } satisfies OrderStatus });
  await screen.findByText('Stop price');
  screen.getByText('$380.00'); screen.getByText('Stop-loss order · Alpaca paper');
  expect(screen.queryByRole('button', { name: /Cancel/ })).toBeNull();
});

test('Skip goes to Today, can be undone, and is sent only when the 5 seconds end', async () => {
  open('/proposals', {}, () => answer(demo.demoSkip('paper', 'prop_demo_nova')));
  await screen.findByText('$414.00');
  vi.useFakeTimers();
  tap('Skip');
  expect(at()).toBe('/');
  act(() => { vi.advanceTimersByTime(4900); });
  expect(sent).toEqual([]);
  tap('Undo');
  act(() => { vi.advanceTimersByTime(60_000); });
  expect(sent).toEqual([]);
  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('Skip: after 5 seconds it is sent once; leaving the app sends it at once', async () => {
  open('/proposals', {}, () => answer(demo.demoSkip('paper', 'prop_demo_nova')));
  await screen.findByText('$414.00');
  vi.useFakeTimers();
  tap('Skip');
  await act(() => vi.advanceTimersByTimeAsync(5000));
  expect(sent.map(s => s.path)).toEqual(['/api/proposals/prop_demo_nova/skip']);
  window.dispatchEvent(new Event('pagehide'));
  expect(sent).toHaveLength(1);
  vi.useRealTimers();
  document.body.innerHTML = '';
  open('/proposals', {}, () => failure('down', 500));
  await screen.findByText('$414.00');
  tap('Skip');
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(sent).toHaveLength(1);
  await screen.findByText('NOVA was not skipped. Try again from Proposals.');
  tap('Close');
});

test('Proposals: nothing waiting, one blocked, and trading stopped', async () => {
  const all = demo.demoProposals('paper');
  const orbt = demo.demoProposal('paper', 'prop_demo_orbt')!.proposal;
  open('/proposals', { '/api/proposals': { ...all, waiting: [], blocked: [orbt] } satisfies Proposals });
  await screen.findByText('Nothing to review. Next run tomorrow at 21:15 UK.');
  expect(href(/Buy ORBT/)).toBe('/proposals/prop_demo_orbt/risk');
  document.body.innerHTML = '';
  open('/proposals', { '/api/proposals': { ...all, switch_on: true } satisfies Proposals });
  await screen.findByText(/^Trading is stopped\./);
  expect(screen.queryByRole('button', { name: 'Approve paper trade' })).toBeNull();
});

test.each([['daily_loss', 'Daily loss limit reached', 'Daily loss not known'], ['new_trades', 'Daily trade limit reached', 'Daily trades not known']] as const)('Proposals: %s says from when it can pass only where its limit was reached, in the words of the risk gate', async (key, reached, unknown) => {
  const all = demo.demoProposals('paper'), when = /^(Can pass again|No buys until)/;
  for (const title of [reached, unknown]) {
    expect(gate).toContain(`'${title}'`);
    document.body.innerHTML = '';
    open('/proposals', { '/api/proposals': { ...all, waiting: [{ ...all.waiting[0]!, status: 'failed_recheck', checks: all.waiting[0]!.checks.map(c => (c.key === key ? { ...c, ok: false, title } : c)) }] } satisfies Proposals });
    await screen.findByText(title);
    expect([title, screen.queryAllByText(when).length]).toEqual([title, title === reached ? 1 : 0]);
  }
});

test.each([
  ['2026-12-28T21:42:00Z', 'Can pass again from 00:00 UK.'], ['2026-12-28T23:59:00Z', 'Can pass again from 00:00 UK.'], // the evening it was made
  ['2026-12-29T00:01:00Z', 'It ends at 21:15 UK, before the limit resets.'], ['2026-12-29T10:00:00Z', 'It ends at 21:15 UK, before the limit resets.'],
  ['2026-07-01T20:14:00Z', 'It ends at 21:15 UK, before the limit resets.'], ['2026-07-01T20:15:00Z', 'Can pass again from 00:00 UK.'], // by the clock of London, in summer too
])('Proposals: at %s a day whose trades are used up says "%s"', async (as_of, says) => {
  const all = demo.demoProposals('paper'), p = all.waiting[0]!;
  open('/proposals', { '/api/proposals': { ...all, as_of, waiting: [{ ...p, checks: p.checks.map(c => (c.key === 'new_trades' ? { ...c, ok: false, title: 'Daily trade limit reached' } : c)) }] } satisfies Proposals });
  await screen.findByText(says);
  expect(screen.queryAllByText(/^(Can pass again|It ends at)/)).toHaveLength(1);
});

test('Proposals: while a check fails no button is lit; it says what failed, from when it can pass, and can be tried again, and Skip stays', async () => {
  const all = demo.demoProposals('paper');
  open('/proposals', { '/api/proposals': { ...all, waiting: [{ ...all.waiting[0]!, status: 'failed_recheck', checks: failing(all.waiting[0]!.checks) }] } satisfies Proposals });
  expect((await screen.findByText('Daily loss limit reached')).parentElement!.className).toContain('c-coral');
  expect(screen.getByText('4 of 5 passed')).toBeTruthy();
  screen.getByText("No buys until the next day's run ends.");
  const unlit = (): void => { expect(screen.queryByRole('button', { name: /^Approve/ })).toBeNull(); expect([button('Try to approve again').className, button('Try to approve again').disabled, button('Skip').disabled]).toEqual(['btn outline', false, false]); expect(document.querySelector('main .btn.primary')).toBeNull(); };
  unlit();
  // The checks run anew, and it goes on as with the first try.
  fireEvent.click(button('Try to approve again'));
  await vi.waitFor(() => expect(vi.mocked(fetch).mock.calls.some(([url, init]) => url === '/api/proposals/prop_demo_nova/approve' && init?.method === 'POST')).toBe(true));
  for (const change of [
    { checks: all.waiting[0]!.checks.map(c => (c.key === 'new_trades' ? { ...c, ok: false, title: 'Daily trade limit reached' } : c)) }, // it waits, and a check has turned since
    { status: 'failed_recheck' as const, reasons: ['Not enough cash for the maximum cost.'] }, // its five checks are green
  ]) {
    document.body.innerHTML = '';
    open('/proposals', { '/api/proposals': { ...all, waiting: [{ ...all.waiting[0]!, ...change }] } satisfies Proposals });
    await screen.findByText(change.checks ? 'Can pass again from 00:00 UK.' : change.reasons[0]!);
    unlit();
  }
});

test('with no connection nothing can be sent, and the screen says why', async () => {
  for (const [path, api, body, names] of [
    ['/proposals', '/api/proposals', demo.demoProposals('paper'), ['Approve paper trade', 'Skip']],
    ['/proposals/prop_demo_nova/review', '/api/proposals/prop_demo_nova', demo.demoProposal('paper', 'prop_demo_nova'), ['Confirm paper order']],
    ['/orders/demo', '/api/orders/demo', demo.demoOrder('paper', 'demo'), ['Cancel paper order']],
    ['/agents', '/api/agents', demo.demoAgents('paper'), ['Stop all trading']],
  ] as const) {
    localStorage.setItem(`pentad:saved:${api}`, JSON.stringify({ at: new Date().toISOString(), data: body }));
    vi.mocked(fetch).mockRejectedValue(new TypeError('offline'));
    window.history.replaceState(null, '', path);
    render(<App />);
    await screen.findByText('Needs a connection.');
    for (const n of names) expect(button(n).disabled, n).toBe(true);
    document.body.innerHTML = '';
  }
});

test('Risk review: what was proposed, the limit, why, and that no order was sent', async () => {
  open('/proposals/prop_demo_orbt/risk', { '/api/proposals/prop_demo_orbt': demo.demoProposal('paper', 'prop_demo_orbt')! });
  await screen.findByText('Position too large');
  for (const t of ['12%', '10%', '21 Dec · Orbit · Crypto', '4 of 5 passed', 'No order was sent.']) expect(screen.getByText(t), t).toBeTruthy();
  openMore();
  for (const t of ['This purchase would exceed the limit by 2 percentage points.', 'Agents cannot override the limit.']) screen.getByText(t);
  expect([href(/Risk checks/), href('View risk limits')]).toEqual(['/agents', '/agents']);
});

test.each([
  ['over Christmas and a weekend', '2026-12-28T14:30:00Z', '14:30'], ['with only New York in summer time', '2027-03-15T13:30:00Z', '13:30'], ['with both in summer time', '2027-07-06T13:30:00Z', '14:30'], ['with only London back in winter time', '2027-11-01T13:30:00Z', '13:30'],
])('DAT-015: Order status says when the next US session opens in UK time, %s', async (_, opens_at, uk) => {
  const sample = demo.demoOrder('paper', 'demo')!;
  open('/orders/demo', { '/api/orders/demo': { ...sample, as_of: new Date(Date.parse(opens_at) - 86_400_000).toISOString(), timeline: sample.timeline.map(s => (s.opens_at ? { ...s, opens_at } : s)) } });
  await screen.findByText(`Next US session · ${uk} UK`);
});

test('Order status on a Friday evening: the next US session is on Monday, and says so', async () => {
  const sample = demo.demoOrder('paper', 'demo')!;
  open('/orders/demo', { '/api/orders/demo': { ...sample, as_of: '2027-01-08T21:46:00Z', timeline: sample.timeline.map(s => (s.opens_at ? { ...s, opens_at: '2027-01-11T14:30:00Z' } : s)) } });
  await screen.findByText('Next US session · Mon 14:30 UK');
});

test('Order status: Cancel asks once more, keeps the order when told to, and shows what the broker said', async () => {
  let said: CancelResult = demo.demoCancel('paper', 'demo')!;
  open('/orders/demo', {}, () => answer(said));
  await screen.findByText('Next US session · 14:30 UK');
  tap('Cancel paper order');
  const ask = screen.getByRole('alertdialog', { name: 'Cancel this paper order?' });
  expect(within(ask).getByText('Buy NOVA, 9.895 shares at $414.00.')).toBeTruthy();
  tap('Keep order');
  expect(sent).toEqual([]);
  tap('Cancel paper order');
  tap('Cancel order');
  await screen.findByText(/^Cancelled in the sample/);
  expect(sent.map(s => s.path)).toEqual(['/api/orders/demo/cancel']);
  expect(screen.queryByRole('button', { name: 'Cancel paper order' })).toBeNull();
  document.body.innerHTML = '';

  said = { ...said, outcome: 'too_late', message: 'Too late: already filled', filled_qty: '9.895' };
  open('/orders/demo', {}, () => answer(said));
  await screen.findByText('Next US session · 14:30 UK');
  tap('Cancel paper order');
  tap('Cancel order');
  await screen.findByText('Too late: already filled');
});

test('Order status after a fill: the stop that protects it', async () => {
  open('/orders/demo-meri', { '/api/orders/demo-meri': demo.demoOrder('paper', 'demo-meri')! });
  await screen.findByText('Stop-loss resting at $170.20');
  expect(screen.queryByRole('button', { name: 'Cancel paper order' })).toBeNull();
});

test('Confirm that the broker has not answered never says nothing was sent', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => answer({ ...demo.demoConfirm('paper', 'prop_demo_nova')!, order_id: null, outcome: 'checking', message: 'Alpaca has not answered. Pentad is checking.' } satisfies ConfirmResult));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText('Alpaca has not answered. Pentad is checking.');
  expect(document.body.textContent).not.toMatch(/nothing was sent/i);
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
});

test('Confirm of an order that changed: the new figures are drawn, and the next tap sends those', async () => {
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  const reads = { '/api/proposals/prop_demo_nova': nova };
  open('/proposals/prop_demo_nova/review', reads, () => answer({ error: { code: 'screen_differs', message: 'The order on your screen is not the one proposed. Nothing was sent.' } }, 409));
  await screen.findByText('$80,345.67');
  const now = { ...nova, as_of: '2026-12-28T21:50:00Z', proposal: { ...nova.proposal, qty: '9.5', max_cost_cents: 393_300 } };
  const first = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? first(url, init) : answer(now)));
  tap('Confirm paper order');
  await screen.findByText('$3,933.00');
  expect(screen.getByText(/not the one proposed/)).toBeTruthy();
  tap('Confirm paper order');
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]!.body).toMatchObject({ qty: '9.5', max_cost_cents: 393_300 });
  expect(sent[1]!.key).not.toBe(sent[0]!.key);
});

test('an approval that ran out offers one thing: to approve once more', async () => {
  open('/proposals/prop_demo_nova/review', {}, s => (s.path.endsWith('approve') ? answer(demo.demoApprove('paper', 'prop_demo_nova')) : answer({ error: { code: 'approval_lapsed', message: 'The approval has run out.' } }, 409)));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByRole('button', { name: 'Approve again' });
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
  tap('Approve again');
  await screen.findByRole('button', { name: 'Confirm paper order' });
  expect(sent.map(s => s.path.split('/').at(-1))).toEqual(['confirm', 'approve']);
});

test('an approval that ran out and now fails a check says which, and offers no Confirm', async () => {
  const a = demo.demoApprove('paper', 'prop_demo_nova')!;
  const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, proposal: { ...nova.proposal, status: 'awaiting_approval' } } satisfies ProposalDetail }, () => answer({ ...a, approved: false, order: null, risk: broken }));
  await screen.findByText('An approval lasts 10 minutes.');
  tap('Approve again');
  await screen.findByText('Not approved. Nothing was sent.');
  expect(screen.getByText('Daily loss limit reached')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
});

test('Approve that fails a check stays here and says why', async () => {
  const a = demo.demoApprove('paper', 'prop_demo_nova')!;
  open('/proposals', {}, () => answer({ ...a, approved: false, order: null, risk: broken, reasons: ['The price has moved more than 2%.'] }));
  await screen.findByText('$414.00');
  tap('Approve paper trade');
  await screen.findByText('Not approved. The portfolio is down 2.1% today. The limit is 2%. The price has moved more than 2%. Nothing was sent.');
  expect(at()).toBe('/proposals');
});

test('an unanswered Confirm keeps its key when the app is put away and brought back', async () => {
  let n = 0;
  open('/proposals/prop_demo_nova/review', {}, () => { if (n++ === 0) throw new TypeError('lost'); return answer(demo.demoConfirm('paper', 'prop_demo_nova')); });
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText(/^No answer came back/);
  const first = vi.mocked(fetch).getMockImplementation()!;
  let read = 0;
  vi.mocked(fetch).mockImplementation(async (url, init) => { if (init?.method) return first(url, init); if (url !== '/api/passkeys') read++; return answer({ ...(url === '/api/orders/demo' ? demo.demoOrder('paper', 'demo') : demo.demoProposal('paper', 'prop_demo_nova')), as_of: '2026-12-28T21:55:00Z' }); });
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  await vi.waitFor(() => expect(read).toBe(1));
  tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(sent[1]!.key).toBe(sent[0]!.key);
});

test('Confirm still running when the app comes back, or the screen is left and opened again: it is not sent twice', async () => {
  let finish: (r: Response) => void = () => {};
  open('/proposals/prop_demo_nova/review', {}, () => new Promise<Response>(r => { finish = r; }));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  const first = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? first(url, init) : answer({ ...(url === '/api/orders/demo' ? demo.demoOrder('paper', 'demo') : url === '/api/proposals' ? demo.demoProposals('paper') : demo.demoProposal('paper', 'prop_demo_nova')), as_of: '2026-12-28T21:55:00Z' })));
  await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
  expect(button('Confirm paper order').disabled).toBe(true);
  fireEvent.click(screen.getAllByRole('link', { name: 'Proposals' })[0]!);
  await screen.findByRole('button', { name: 'Approve paper trade' });
  act(() => { window.history.pushState(null, '', '/proposals/prop_demo_nova/review'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await screen.findByRole('button', { name: 'Confirm paper order' });
  tap('Confirm paper order');
  await screen.findByText('The first tap is still being sent. Wait for its answer.');
  expect(sent).toHaveLength(1);
  await act(async () => finish(answer(demo.demoConfirm('paper', 'prop_demo_nova'))));
  await screen.findByText('0 of 9.895');
  expect(sent).toHaveLength(1);
});

test('an unanswered Confirm keeps its key when the screen is left and opened again', async () => {
  let n = 0;
  open('/proposals/prop_demo_nova/review', {}, () => { if (n++ === 0) throw new TypeError('lost'); return answer(demo.demoConfirm('paper', 'prop_demo_nova')); });
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText(/^No answer came back/);
  fireEvent.click(screen.getAllByRole('link', { name: 'Proposals' })[0]!);
  await screen.findByRole('button', { name: 'Approve paper trade' });
  act(() => { window.history.pushState(null, '', '/proposals/prop_demo_nova/review'); window.dispatchEvent(new PopStateEvent('popstate')); });
  fireEvent.click(await screen.findByRole('button', { name: 'Confirm paper order' }));
  await screen.findByText('0 of 9.895');
  expect(sent[1]!.key).toBe(sent[0]!.key);
});

test('while a skip waits, the proposal can be neither approved nor confirmed; Undo brings both back', async () => {
  open('/proposals');
  await screen.findByText('$414.00');
  tap('Skip');
  fireEvent.click(screen.getByRole('link', { name: 'Proposals' }));
  await screen.findByText('Skipping NOVA');
  expect(screen.queryByRole('button', { name: 'Approve paper trade' })).toBeNull();
  act(() => { window.history.pushState(null, '', '/proposals/prop_demo_nova/review'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await screen.findByText('$80,345.67');
  expect(screen.queryByRole('button', { name: 'Confirm paper order' })).toBeNull();
  tap('Undo');
  expect(button('Confirm paper order').disabled).toBe(false);
  expect(sent).toEqual([]);
});

test('Confirm blocked after an earlier try: the reason shows, with a way to that order', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => answer({ ...demo.demoConfirm('paper', 'prop_demo_nova')!, outcome: 'blocked', message: 'A check now fails, so it was not sent again.', risk: broken }));
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText('A check now fails, so it was not sent again.');
  expect(screen.getByText('Daily loss limit reached')).toBeTruthy();
  expect(href('Open Order status')).toBe('/orders/demo');
});

test('the eye hides the Owner\'s cash on the order screens, never what an order costs', async () => {
  localStorage.setItem('pentad:hide-amounts', '1');
  open('/proposals/prop_demo_nova/review');
  await screen.findByText('$4,096.53');
  expect(document.body.textContent).not.toMatch(/84,442|80,345/);
  document.body.innerHTML = '';
  open('/orders/demo');
  await screen.findByText('0 of 9.895');
  expect(screen.getByText('Cash reserved').parentElement!.textContent).toBe('Cash reserved••••');
});

/** A Worker with the real rule for keys: a key it has seen gets its first answer again, and nothing is done. */
const keyed = (act: (s: Sent) => object): ((s: Sent) => Response) => {
  const seen = new Map<string, object>();
  return s => { if (!seen.has(s.key)) seen.set(s.key, act(s)); return answer(seen.get(s.key)); };
};

test('Stop, its answer lost; Resume; Stop again: the last Stop really stops', async () => {
  let on = false, lose = true;
  const worker = keyed(s => { on = (s.body as { state: string }).state === 'on'; return demo.demoSwitch('paper', on); });
  open('/agents', {}, s => { const r = worker(s); if (lose) { lose = false; throw new TypeError('lost'); } return r; });
  // Every read says what is true then.
  const change = vi.mocked(fetch).getMockImplementation()!;
  let reads = 0;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? change(url, init) : answer({ ...demo.demoAgents('paper'), as_of: `2026-12-28T21:5${reads++}:00Z`, switch: demo.demoSwitch('paper', on).switch })));
  await screen.findByText('$2/day');
  tap('Stop all trading'); tap('Stop trading');
  await screen.findByRole('heading', { name: 'Trading is stopped' }); // from the fresh read
  tap('Resume trading'); tap('Resume');
  await screen.findByRole('button', { name: 'Stop all trading' });
  expect(on).toBe(false);
  tap('Stop all trading'); tap('Stop trading');
  await screen.findByRole('heading', { name: 'Trading is stopped' });
  expect(on).toBe(true);
  expect(new Set(sent.map(s => s.key)).size).toBe(3);
});

test('Proposal alerts on, its answer lost; off; on again: the last one is really stored', async () => {
  let on = false, lose = true;
  const worker = keyed(s => { on = s.method === 'POST'; return demo.demoPush('paper', on); });
  const off = demo.demoAgents('paper');
  open('/agents', { '/api/agents': { ...off, device: { ...off.device, proposal_alerts: false } } satisfies Agents }, s => { const r = worker(s); if (lose) { lose = false; throw new TypeError('lost'); } return r; });
  const toggle = await screen.findByRole('switch', { name: 'Proposal alerts' });
  fireEvent.click(toggle);
  await screen.findByText(/^No answer came back/);
  // A fresh read shows that it was stored after all.
  const change = vi.mocked(fetch).getMockImplementation()!;
  let reads = 0;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? change(url, init) : answer({ ...off, as_of: `2026-12-28T21:5${reads++}:00Z`, device: { ...off.device, proposal_alerts: on } })));
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  const shows = (state: 'true' | 'false'): Promise<void> => vi.waitFor(() => { expect(toggle.getAttribute('aria-checked')).toBe(state); });
  await shows('true');
  fireEvent.click(toggle);
  await shows('false');
  await vi.waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(toggle);
  await shows('true');
  expect(on).toBe(true);
  expect(sent.map(s => s.method)).toEqual(['POST', 'DELETE', 'POST']);
  expect(sent[2]!.key).not.toBe(sent[0]!.key);
});

test('Agents says when news is not in use (ADR-023)', async () => {
  open('/agents', { '/api/agents': { ...demo.demoAgents('paper'), x_on: false, news_on: false } satisfies Agents });
  expect((await screen.findByText('Not in use')).closest('a')!.textContent).toContain('Sentiment');
  openMore();
  screen.getByText('Not in use: no news source on your list');
  expect(screen.queryByText('News, bull and bear cases')).toBeNull();
});

test('Resume that came after a newer Stop: trading is still stopped, and the next Resume names that stop', async () => {
  const stopped = demo.demoSwitch('paper', true);
  const a = demo.demoAgents('paper');
  open('/agents', { '/api/agents': { ...a, switch: { ...stopped.switch, event: 'stop_1' } } satisfies Agents }, () => answer({ ...stopped, done: false, switch: { ...stopped.switch, event: 'stop_2' } }));
  await screen.findByRole('heading', { name: 'Trading is stopped' });
  tap('Resume trading'); tap('Resume');
  await screen.findByText('There is a newer stop, so trading is still stopped.');
  expect(screen.getByRole('heading', { name: 'Trading is stopped' })).toBeTruthy();
  tap('Resume trading'); tap('Resume');
  await vi.waitFor(() => expect(sent.map(s => s.body)).toEqual([{ state: 'off', ends: 'stop_1', proof: null }, { state: 'off', ends: 'stop_2', proof: null }]));
});

test('an answer that starts and then hangs is no answer after 15 seconds', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => new Response(new ReadableStream({ start: c => c.enqueue(new TextEncoder().encode('{"half":')) })));
  await screen.findByText('$80,345.67');
  vi.useFakeTimers();
  tap('Confirm paper order');
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(screen.getByText(/^No answer came back/)).toBeTruthy();
  expect(button('Confirm paper order').disabled).toBe(false);
});

test.each(['/', '/menu', '/proposals', '/agents'])('a Worker set up wrongly says why on %s, and trading can still be stopped, once', async path => {
  open(path, {}, () => answer(demo.demoSwitch('paper', true)));
  const change = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? change(url, init) : answer({ error: { code: 'not_configured', message: 'Pentad is not set up correctly: BROKER is not one of fake, alpaca.' } }, 503)));
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await screen.findByText('Pentad is not set up correctly: BROKER is not one of fake, alpaca.');
  expect(screen.getAllByRole('button', { name: 'Stop all trading' })).toHaveLength(1);
  tap('Stop all trading'); tap('Stop trading');
  await screen.findByText('Trading is stopped');
});

test('Stop that hangs: a second Stop goes at once, and only the last tap\'s answer counts', async () => {
  const answers: ((r: Response) => void)[] = [];
  open('/agents', {}, () => new Promise<Response>(r => { answers.push(r); }));
  await screen.findByText('$2/day');
  tap('Stop all trading'); tap('Stop trading');
  await screen.findByText('Sending. You can tap again.');
  expect(screen.queryByRole('heading', { name: 'Trading is stopped' })).toBeNull(); // a tap is not an answer
  tap('Stop all trading'); tap('Stop trading');
  expect(sent).toHaveLength(2);
  await act(async () => answers[1]!(answer(demo.demoSwitch('paper', true))));
  await screen.findByRole('heading', { name: 'Trading is stopped' });
  await act(async () => answers[0]!(answer(demo.demoSwitch('paper', false))));
  expect(screen.getByRole('heading', { name: 'Trading is stopped' })).toBeTruthy();
});

test('Stop with no answer in 15 seconds and no read either: says it could not confirm, never "stopped"', async () => {
  open('/agents', {}, () => new Promise<Response>(() => {}));
  const change = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? change(url, init) : failure('down', 500)));
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await screen.findByText('Could not load. Try again.');
  vi.useFakeTimers();
  tap('Stop all trading'); tap('Stop trading');
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(screen.getByText("We couldn't confirm it. Tap again.")).toBeTruthy();
  expect(screen.queryByText('Trading is stopped')).toBeNull();
});

test('an old approve key never brings back an approval that ran out', async () => {
  let approvals = 0, lose = true;
  const worker = keyed(s => (s.path.endsWith('approve') ? (approvals++, demo.demoApprove('paper', 'prop_demo_nova')!) : demo.demoConfirm('paper', 'prop_demo_nova')!));
  let lapsed = false;
  open('/proposals', {}, s => {
    if (s.path.endsWith('confirm') && lapsed) return answer({ error: { code: 'approval_lapsed', message: 'The approval has run out.' } }, 409);
    const r = worker(s);
    if (lose) { lose = false; throw new TypeError('lost'); }
    return r;
  });
  await screen.findByText('$414.00');
  tap('Approve paper trade');
  await screen.findByText(/^No answer came back/);
  expect(approvals).toBe(1);
  act(() => { window.history.pushState(null, '', '/proposals/prop_demo_nova/review'); window.dispatchEvent(new PopStateEvent('popstate')); });
  await screen.findByText('$80,345.67');
  lapsed = true;
  tap('Confirm paper order');
  await screen.findByRole('button', { name: 'Approve again' });
  tap('Approve again');
  await screen.findByRole('button', { name: 'Confirm paper order' });
  expect(approvals).toBe(2); // a new approval, not the first one's answer again
});

test('a waiting key lives two minutes; a hanging Confirm frees its button after 15 seconds and keeps its key', async () => {
  open('/proposals/prop_demo_nova/review', {}, () => new Promise<Response>(() => {}));
  await screen.findByText('$80,345.67');
  vi.useFakeTimers();
  tap('Confirm paper order');
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  expect(screen.getByText(/^No answer came back/)).toBeTruthy();
  tap('Confirm paper order');
  expect(sent[1]!.key).toBe(sent[0]!.key);
  await act(() => vi.advanceTimersByTimeAsync(15_000));
  await act(() => vi.advanceTimersByTimeAsync(120_000));
  tap('Confirm paper order');
  expect(sent[2]!.key).not.toBe(sent[0]!.key);
  await act(() => vi.advanceTimersByTimeAsync(15_000));
});

test('refused in front of the route: each has its plain sentence, and too many changes may ask again with the same key', async () => {
  let n = 0;
  open('/proposals/prop_demo_nova/review', {}, () => [answer({ error: { code: 'wrong_origin', message: 'x' } }, 403), answer({ error: { code: 'too_many_changes', message: 'x' } }, 429), answer(demo.demoConfirm('paper', 'prop_demo_nova'))][n++]!);
  await screen.findByText('$80,345.67');
  tap('Confirm paper order');
  await screen.findByText(/^Pentad did not accept this from here\. Nothing was changed\./);
  tap('Confirm paper order');
  await screen.findByText(/^Too many changes in a minute\. Nothing was changed\./);
  tap('Confirm paper order');
  await screen.findByText('0 of 9.895');
  expect(sent[1]!.key).not.toBe(sent[0]!.key);
  expect(sent[2]!.key).toBe(sent[1]!.key);
});

test('a skip with no answer is not called "not skipped"', async () => {
  open('/proposals', {}, () => { throw new TypeError('lost'); });
  await screen.findByText('$414.00');
  tap('Skip');
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  await screen.findByText("We couldn't confirm that NOVA was skipped. Look at Proposals.");
  tap('Close');
});

test('Stop all trading is there when the Agents answer fails, and Resume never is', async () => {
  open('/agents', {}, s => answer(demo.demoSwitch('paper', (s.body as { state: string }).state === 'on')));
  const first = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method ? first(url, init) : failure('down', 500)));
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  await screen.findByText('Could not load. Try again.');
  expect(screen.queryByText(/resume/i)).toBeNull();
  tap('Stop all trading');
  tap('Stop trading');
  await screen.findByText('Trading is stopped');
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/switch', { state: 'on' }]]);
  expect(screen.queryByText(/resume/i)).toBeNull();
});

const outside = (): Orders => ({ ...demo.demoOrders('paper'), questions: [{ id: 'q1', kind: 'order', symbol: 'KITE', amount_cents: 47_500, at: '2026-12-28T18:05:00Z', text: 'An order to buy 20 shares of KITE was placed in Alpaca\'s own app.' }] });
const told = (mine: boolean): object => ({ ...demo.demoSwitch('paper', !mine), done: undefined, id: 'q1', mine });

test('Was this you: Yes is sent at once and says so', async () => {
  open('/orders', { '/api/orders': outside() }, () => answer(told(true)));
  await screen.findByText(/^An order to buy 20 shares of KITE/);
  tap('Yes, it was me');
  await screen.findByText('Thank you.');
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/outside/q1/answer', { mine: true }]]);
});

test('Was this you: No asks once more, then says trading is stopped only from the answer', async () => {
  let finish: (r: Response) => void = () => {};
  const list = outside();
  open('/orders', { '/api/orders': list }, () => new Promise<Response>(r => { finish = r; }));
  await screen.findByText(/^An order to buy 20 shares of KITE/);
  tap('No');
  tap('Go back');
  expect(sent).toEqual([]);
  tap('No');
  tap('Not me: stop trading');
  expect(screen.queryByText(/Trading is stopped/)).toBeNull();
  expect(button('No').disabled).toBe(false); // a second tap goes at once
  Object.assign(list, { questions: [], switch_on: true }); // answered, it leaves the list
  await act(async () => finish(answer(told(false))));
  await vi.waitFor(() => expect(screen.queryByText('Was this you?')).toBeNull());
  expect(screen.getAllByText('Trading is stopped.')).toHaveLength(1);
  expect(href('Open Agents')).toBe('/agents');
  expect(sent.map(s => s.body)).toEqual([{ mine: false }]);
});

test('Order history: search, filters, days, taps and the export', async () => {
  open('/orders');
  await screen.findByText('$5,400.00');
  const shown = (): string[] => [...document.querySelectorAll('.ord .tk')].map(e => e.textContent);
  expect([...document.querySelectorAll('.ord-date')].map(e => e.textContent)).toEqual(['28 Dec', '23 Dec', '18 Dec']);
  expect([href(/Buy NOVA/), href(/Buy ORBT/), href(/Sell KITE/), href(/Buy HELX/)]).toEqual(['/orders/demo', '/portfolio/ORBT', '/orders/demo-kite', '/orders/demo-helx']);
  expect(screen.getByText('100 units · Limit')).toBeTruthy();
  for (const [chip, names] of [['Pending', ['Buy NOVA']], ['Filled', ['Sell KITE', 'Buy MERI', 'Buy ORBT']], ['Cancelled', ['Buy HELX']], ['All', ['Buy NOVA', 'Sell KITE', 'Buy HELX', 'Buy MERI', 'Buy ORBT']]] as const) { tap(chip); expect(shown(), chip).toEqual(names); }
  tap('Date and side');
  tap('Sells');
  expect(shown()).toEqual(['Sell KITE']);
  tap('Buys and sells');
  tap('7 days');
  expect(shown()).toEqual(['Buy NOVA', 'Sell KITE', 'Buy HELX']);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zz' } });
  expect(screen.getByText('No order matches.')).toBeTruthy();
  expect(href(/Export activity/)).toBe('/api/orders/export.csv');
});

test('Order history: an order in any state is under All and under one other filter', async () => {
  const all = demo.demoOrders('paper'), one = all.orders[0]!;
  const under = { checking: 'Pending', queued: 'Pending', cancelling: 'Pending', partly_filled: 'Pending', filled: 'Filled', cancelled: 'Cancelled', expired: 'Cancelled', rejected: 'Cancelled' } as const satisfies Record<Orders['orders'][number]['status'], string>;
  open('/orders', { '/api/orders': { ...all, orders: Object.keys(under).map(status => ({ ...one, id: status, status: status as keyof typeof under })) } satisfies Orders });
  await vi.waitFor(() => expect(document.querySelectorAll('.ord')).toHaveLength(8));
  for (const chip of ['Pending', 'Filled', 'Cancelled'] as const) { tap(chip); expect(document.querySelectorAll('.ord'), chip).toHaveLength(Object.values(under).filter(u => u === chip).length); }
});

test('Order history opened from a position shows that name, and an order from Alpaca\'s own app says so', async () => {
  const all = demo.demoOrders('paper');
  open('/orders?q=MERI', { '/api/orders': { ...all, orders: all.orders.map(o => ({ ...o, outside: true })) } satisfies Orders });
  await screen.findByText('$7,400.00');
  expect(document.querySelectorAll('.ord')).toHaveLength(1);
  expect(screen.getByText('40 shares · Outside Pentad')).toBeTruthy();
});

test('Agents: every tap goes where the mockup goes, and the wording follows the source', async () => {
  open('/agents');
  await screen.findByText('$2/day');
  expect(screen.queryByText('Earnings, analyst changes and news')).toBeNull();
  openMore(); // the sample keeps the mockup's words, behind the "i" (ADR-029)
  for (const t of ['Earnings, analyst changes and news', 'Caps, stops and kill switch', 'US stocks and crypto. Live trading needs your approval after the paper trial.']) screen.getByText(t);
  expect(['Fundamentals', 'Sentiment', 'Technicals', 'Portfolio manager', 'Risk gate', 'Alpaca'].map(n => href(new RegExp(n)))).toEqual(['/news', '/runs/latest', '/asset/NOVA/chart', '/proposals', '/proposals/prop_demo_orbt/risk', '/portfolio']);
  // Who is a model and who is code, the broker, the modes, the limits, this phone, and the way to stop (APP-114).
  expect(['Fundamentals', 'Sentiment', 'Technicals', 'Portfolio manager', 'Risk gate'].map(n => /(AI|Code)$/.exec(screen.getByRole('link', { name: new RegExp(`^${n}`) }).textContent)?.[1])).toEqual(['AI', 'AI', 'Code', 'AI', 'Code']);
  for (const t of ['Connected', 'Live locked', 'Home screen', 'Installed', 'Proposal alerts']) screen.getByText(t);
  button('Stop all trading');
  document.body.innerHTML = '';
  const a = demo.demoAgents('paper');
  open('/agents', { '/api/agents': { ...a, x_on: false, filings_only: true, limits: { ...a.limits, daily_budget_cents: 600 }, broker: { state: 'no_answer', set_up: true, connected: false, reason: 'Alpaca did not answer', answered_at: null }, device: { installed: null, proposal_alerts: false }, chart_symbol: null, blocked_id: null } satisfies Agents });
  await screen.findByText('AI budget');
  openMore();
  for (const t of ['News, bull and bear cases', 'Earnings and company filings', 'AI budget', '$6/day', 'Not connected', 'Alpaca did not answer']) expect(screen.getByText(t), t).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/\bX\b/);
  expect([href(/Technicals/), href(/Risk gate/)]).toEqual(['/discover', '/proposals']);
  screen.getByRole('button', { name: 'Try again' });
  document.body.innerHTML = '';
  open('/agents', { '/api/agents': { ...a, broker: { state: 'not_set_up', set_up: false, connected: false, reason: 'Not set up yet', answered_at: null }, device: { installed: null, proposal_alerts: false } } satisfies Agents });
  await screen.findByText('Not set up yet');
  expect(screen.queryByText(/Last answered/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull(); // asking again would not help
  tap('How to install');
  expect(screen.getByText(/Add to Home Screen/)).toBeTruthy();
});

test('Stop all trading asks first; the switch then shows it is on, and how to turn it off', async () => {
  open('/agents', {}, s => answer(demo.demoSwitch('paper', (s.body as { state: string }).state === 'on')));
  await screen.findByText('$2/day');
  tap('Stop all trading');
  screen.getByText('Open orders are cancelled and no new trade is made. Stop-losses stay in place and can still sell.');
  tap('Keep trading');
  expect(sent).toEqual([]);
  tap('Stop all trading');
  tap('Stop trading');
  await screen.findByRole('heading', { name: 'Trading is stopped' });
  expect(screen.getByText('You stopped it at 21:42')).toBeTruthy();
  tap('Resume trading');
  tap('Resume');
  await screen.findByRole('button', { name: 'Stop all trading' });
  expect(sent.map(s => [s.path, s.body])).toEqual([['/api/switch', { state: 'on' }], ['/api/switch', { state: 'off', ends: 'stop_demo', proof: null }]]);
});

test('Stop all trading that did not get through says so and keeps the button', async () => {
  open('/agents', {}, () => failure('This is not built yet. Nothing was changed.', 503));
  await screen.findByText('$2/day');
  tap('Stop all trading');
  tap('Stop trading');
  await screen.findByText('This is not built yet. Nothing was changed.');
  expect(button('Stop all trading').disabled).toBe(false);
  expect(screen.queryByText('Trading is stopped')).toBeNull();
});

test('Proposal alerts: the switch shows what was stored, not what was tapped', async () => {
  let up = false;
  open('/agents', {}, s => (up ? answer(demo.demoPush('paper', s.method === 'POST')) : failure('Something went wrong.', 500)));
  const toggle = await screen.findByRole('switch', { name: 'Proposal alerts' });
  fireEvent.click(toggle);
  await screen.findByText('Something went wrong.');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  up = true;
  fireEvent.click(toggle);
  await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
  expect(sent.map(s => s.method)).toEqual(['DELETE', 'DELETE']);
});

test('Agents: one line says what is not normal, the worst first, the rest behind its "i", and there is none when all is well (OPS-002)', async () => {
  const a = demo.demoAgents('paper'), line = (): string[] => screen.queryAllByRole('status').map(e => e.textContent).filter(x => x.startsWith('Not normal'));
  open('/agents', { '/api/agents': { ...a, not_normal: ['orders', 'backups', 'live_version', 'money', 'watchdog'] } satisfies Agents });
  await screen.findByText('X data budget');
  expect(line()).toEqual(['Not normal: an order without an answer, and 4 more']);
  openMore();
  expect([...document.querySelectorAll('.short.c-amber li')].map(e => e.textContent)).toEqual(['An order without an answer', 'The amounts on the screens', 'Pentad is not watching itself', 'The check of the app from outside', 'The daily copy of the database']);
  document.body.innerHTML = '';
  open('/agents', { '/api/agents': { ...a, not_normal: ['spend', 'backups', 'run', 'stops'] } satisfies Agents });
  await screen.findByText('X data budget');
  expect(line()).toEqual(['Not normal: a stop-loss, and 3 more']);
  document.body.innerHTML = '';
  open('/agents', { '/api/agents': { ...a, not_normal: ['backups'] } satisfies Agents });
  await screen.findByText('X data budget');
  expect(line()).toEqual(['Not normal: the daily copy of the database']);
  document.body.innerHTML = '';
  open('/agents', { '/api/agents': { ...a, not_normal: [] } satisfies Agents });
  await screen.findByText('X data budget');
  expect(line()).toEqual([]);
});

test('Agents: a stop-loss, a difference with Alpaca and an order without an answer always come before anything else that is not normal', async () => {
  const a = demo.demoAgents('paper'), all = ['spend', 'backups', 'providers', 'watchdog', 'live_version', 'run', 'quality', 'round', 'journal', 'money'] as const;
  for (const [worst, words] of [['stops', 'a stop-loss'], ['reconciliation', 'the comparison with Alpaca'], ['orders', 'an order without an answer']] as const) {
    open('/agents', { '/api/agents': { ...a, not_normal: [...all, worst] } satisfies Agents });
    await screen.findByText(`Not normal: ${words}, and 10 more`);
    openMore();
    expect(document.querySelectorAll('.short.c-amber li')).toHaveLength(11); // every one of them is in the list
    document.body.innerHTML = '';
  }
});

test('Agents: buys stopped after a loss day says why and until when, with no button', async () => {
  const a = demo.demoAgents('paper');
  for (const [day, until] of [['2026-12-28', "tomorrow's"], ['2026-12-27', "tonight's"]] as const) {
    open('/agents', { '/api/agents': { ...a, buys_stopped: day } satisfies Agents });
    const card = (await screen.findByRole('heading', { name: 'Buys are stopped' })).closest('section')!;
    expect(within(card).getByRole('status').textContent).toBe('Daily loss limit reached');
    openMore();
    expect(card.textContent).toContain(`The 2% daily loss limit was reached. You can still sell. Buying starts again when ${until} evening run has finished.`);
    expect(card.querySelector('button:not(.why-i)')).toBeNull();
    document.body.innerHTML = '';
  }
});

test('Order history: an order with a part filled says how much, stands under Filled, and one being cancelled is pending', async () => {
  const all = demo.demoOrders('paper'), [nova] = all.orders;
  open('/orders', { '/api/orders': { ...all, orders: [{ ...nova!, id: 'part', status: 'cancelled', filled_qty: '4', amount_cents: 165_200 }, { ...nova!, id: 'c', symbol: 'KITE', status: 'cancelling' }] } satisfies Orders });
  await screen.findByText('4 of 9.895 shares · Limit');
  screen.getByText('Rest cancelled'); screen.getByText('Cancelling');
  tap('Filled');
  screen.getByText('Rest cancelled'); expect(screen.queryByText('Cancelling')).toBeNull();
  tap('Pending');
  screen.getByText('Cancelling'); expect(screen.queryByText('Rest cancelled')).toBeNull();
});

test.each([['shares', '0', 'Not filled by the close'], ['units', '0', 'Not filled: the order ran out'], ['units', '4', 'The rest was not filled']] as const)('Order status: an order for %s that ended with %s filled reads "%s"', async (unit, filled_qty, words) => {
  const o = demo.demoOrder('paper', 'demo')!;
  open('/orders/demo', { '/api/orders/demo': { ...o, can_cancel: false, order: { ...o.order, unit, status: 'expired', filled_qty }, timeline: [{ step: 'expired', state: 'done', at: '2026-12-29T21:00:00Z', opens_at: null }] } satisfies OrderStatus });
  await screen.findByText(words);
});

test('the stop question says that a stop-loss can still sell', async () => {
  open('/agents');
  await screen.findByText('Stop all trading');
  tap('Stop all trading');
  await screen.findByText('Open orders are cancelled and no new trade is made. Stop-losses stay in place and can still sell.');
});

test('Order status: a part filled and the rest over is never "not filled", and one being cancelled cannot be cancelled again', async () => {
  const o = demo.demoOrder('paper', 'demo')!;
  open('/orders/demo', { '/api/orders/demo': { ...o, can_cancel: false, order: { ...o.order, status: 'expired', filled_qty: '4' }, timeline: [{ step: 'expired', state: 'done', at: '2026-12-29T21:00:00Z', opens_at: null }] } satisfies OrderStatus });
  await screen.findByText('The rest was not filled by the close');
  screen.getByText('4 of 9.895'); screen.getByText('Rest expired');
  document.body.innerHTML = '';
  open('/orders/demo', { '/api/orders/demo': { ...o, can_cancel: false, order: { ...o.order, status: 'cancelling' } } satisfies OrderStatus });
  await screen.findByText('Cancelling. It can still fill.');
  openMore();
  screen.getByText(/^You cancelled this order\. Alpaca has not confirmed it yet/);
  expect(screen.queryByRole('button', { name: /^Cancel/ })).toBeNull();
});

test('a proposal that failed at approval still says why when the Owner comes back, on both screens, with its five checks green', async () => {
  const all = demo.demoProposals('paper'), nova = demo.demoProposal('paper', 'prop_demo_nova')!, reasons = ['Not enough cash for the maximum cost.'];
  open('/proposals', { '/api/proposals': { ...all, waiting: [{ ...all.waiting[0]!, status: 'failed_recheck', reasons }] } satisfies Proposals });
  await screen.findByText(reasons[0]!);
  screen.getByText('Not approved. Nothing was sent.');
  document.body.innerHTML = '';
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...nova, proposal: { ...nova.proposal, status: 'failed_recheck', reasons } } satisfies ProposalDetail });
  await screen.findByText(reasons[0]!);
  screen.getByText('Nothing was sent.');
  expect(screen.queryByRole('button', { name: /Confirm/ })).toBeNull();
});

test('CoinGecko is credited at the foot of every screen whose answer says so, and on none only because it names a coin (DAT-043)', async () => {
  const coin = (body: object): object => JSON.parse(JSON.stringify(body).replaceAll('"NOVA"', '"BTC/USD"').replaceAll('"ORBT"', '"ETH/USD"').replaceAll('"MERI"', '"SOL/USD"')) as object;
  for (const id of ['04-position', '09-asset', '14-daily-run', '15-proposals', '16-risk-review', '17-review-order']) {
    const { path, api, answer: body } = SCREENS.find(s => s.id === id)!;
    for (const [shown, count] of [[body, 0], [coin(body), 0], [{ ...coin(body), credit: COINGECKO }, 1], [{ ...coin(body), credit: { ...COINGECKO, url: 'http://www.coingecko.com' } }, 0]] as const) {
      document.body.innerHTML = '';
      open(path, { [api]: shown });
      await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
      const links = screen.queryAllByRole('link', { name: 'Powered by CoinGecko API' });
      expect([id, links.map(a => a.getAttribute('href'))]).toEqual([id, Array(count).fill('https://www.coingecko.com')]);
    }
  }
});

test('a proposal about a coin, whose id has a slash, can be approved, reviewed and skipped', async () => {
  const id = 'daily-a-2026-12-28:BTC/USD:proposal', all = demo.demoProposals('paper'), nova = demo.demoProposal('paper', 'prop_demo_nova')!, api = `/api/proposals/${encodeURIComponent(id)}`;
  const p = { ...all.waiting[0]!, id, symbol: 'BTC/USD' };
  const asked: string[] = [];
  open('/proposals', { '/api/proposals': { ...all, waiting: [p] } satisfies Proposals, [api]: { ...nova, proposal: { ...nova.proposal, id, symbol: 'BTC/USD' } } satisfies ProposalDetail }, s => { asked.push(s.path); return answer({ ...demo.demoApprove('paper', 'prop_demo_nova')!, proposal_id: id }); });
  await screen.findByText('Buy BTC/USD');
  tap('Approve paper trade');
  await screen.findByRole('button', { name: 'Confirm paper order' });
  expect(asked).toEqual([`${api}/approve`]);
  expect(at()).toBe('/proposals/daily-a-2026-12-28%3ABTC~USD%3Aproposal/review');
});

test('Order history: a trade made outside Pentad is marked, and opens its position only while it is held', async () => {
  const all = demo.demoOrders('paper'), one = { ...all.orders[0]!, order_type: null, status: 'filled', filled_qty: '9.895', outside: true } as const;
  open('/orders', { '/api/orders': { ...all, orders: [{ ...one, id: 'a', symbol: 'WHOL', held: true }, { ...one, id: 'b', symbol: 'GONE', held: false }, { ...one, id: 'c', symbol: 'SOLD', side: 'sell', held: true }] } satisfies Orders });
  expect(await screen.findAllByText('9.895 shares · Outside Pentad')).toHaveLength(3);
  expect(href(/Buy WHOL/)).toBe('/portfolio/WHOL');
  for (const name of [/Buy GONE/, /Sell SOLD/]) expect(screen.queryByRole('link', { name })).toBeNull();
});

test('Agents: "Home screen" says "Installed" when the app was opened from there, and otherwise how to put it there on an iPhone and on Android (ALR-011)', async () => {
  const agents = { ...demo.demoAgents('paper'), device: { installed: null, proposal_alerts: false } } satisfies Agents; // the Worker cannot know it
  const row = (): string => screen.getByText('Home screen').parentElement!.textContent;
  for (const standalone of [true, false]) {
    document.body.innerHTML = '';
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: standalone && q === '(display-mode: standalone)' }));
    open('/agents', { '/api/agents': agents });
    await screen.findByText('Home screen');
    expect(row()).toContain(standalone ? 'Installed' : 'How to install');
    expect(row()).not.toContain(standalone ? 'How to install' : 'Installed');
  }
  tap('How to install');
  screen.getByText('On an iPhone: Share, then Add to Home Screen. On Android: the browser menu, Install and create shortcut, then Install.');
});

test('Review order of an order by hand says so, never leads to the proposals, can be let go, and is not approved again when its ten minutes are over (ADR-036)', async () => {
  const d = demo.demoProposal('paper', 'prop_demo_nova')!, own = { ...d, sample: false, proposal: { ...d.proposal, origin: 'owner', status: 'approved', lapses_at: '2026-12-28T21:56:00Z', run_id: null } } as const;
  open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': own }, () => answer({ ok: true }));
  await screen.findByText('Your own order');
  expect([href('NOVA'), screen.queryByText('Open Proposals')]).toEqual(['/asset/NOVA', null]);
  tap('Don\u2019t send');
  await vi.waitFor(() => expect(at()).toBe('/asset/NOVA'));
  expect(sent.map(s => s.path)).toEqual(['/api/proposals/prop_demo_nova/skip']);
  for (const status of ['expired', 'awaiting_approval'] as const) {
    cleanup();
    open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...own, proposal: { ...own.proposal, status } } });
    await screen.findByText('Not confirmed in time. Nothing was sent.');
    expect([href('Start again'), screen.queryByText('Approve again'), screen.queryByText('Confirm paper order')]).toEqual(['/asset/NOVA/order', null, null]);
  }
  // It says what ended it: the ten minutes, the evening run, or a stop.
  for (const [expired_because, words] of [['own_lapsed', 'Not confirmed in time.'], ['newer_run', 'The evening run began.'], ['stopped', 'Trading was stopped.'], ['daily_loss', 'The daily loss limit was reached.']] as const) {
    cleanup();
    open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...own, proposal: { ...own.proposal, status: 'expired', expired_because } } });
    await screen.findByText(`${words} Nothing was sent.`);
  }
  // As the Worker answers once a sale was sent: no hours, no value, and nothing to begin again.
  for (const status of ['confirmed', 'closed'] as const) {
    cleanup();
    open('/proposals/prop_demo_nova/review', { '/api/proposals/prop_demo_nova': { ...own, market: null, sale: null, proposal: { ...own.proposal, side: 'sell', order_type: 'market', limit_price: null, max_cost_cents: null, notional_cents: null, status } } });
    await screen.findByText('This order was already sent.');
    expect([href('Open Order history'), ...['Start again', 'Confirm paper order', 'Market hours not known', 'Estimated value', '\u2014'].map(t => screen.queryByText(t))]).toEqual(['/orders', null, null, null, null, null]);
  }
});

test('a proposal to buy what the Owner sold by hand says on which day, and any other says nothing (APP-268)', async () => {
  const data = demo.demoProposals('paper'), with_ = (sold_by_you_at: string | null): object => ({ ...data, waiting: data.waiting.map(p => ({ ...p, sold_by_you_at })) });
  open('/proposals', { '/api/proposals': with_('2026-12-20T15:00:00Z') });
  await screen.findByText('You sold NOVA on 20 Dec.');
  cleanup();
  open('/proposals', { '/api/proposals': with_(null) });
  await screen.findByText('Why this trade');
  expect(screen.queryByText(/^You sold/)).toBeNull();
});

test('a holding that the Owner bought by hand says so, in place of the manager\u2019s view (ADR-036, rule 19)', async () => {
  const data = demo.demoPosition('paper', 'MERI', 'All')!;
  open('/portfolio/MERI', { '/api/positions/MERI?range=All': { ...data, manager: null, bought_by_you: true } });
  await screen.findByText('You bought this yourself');
  expect(screen.queryByText('Manager view')).toBeNull();
  cleanup();
  open('/portfolio/MERI', { '/api/positions/MERI?range=All': data });
  await screen.findByText('Manager view');
  expect(screen.queryByText('You bought this yourself')).toBeNull();
});
