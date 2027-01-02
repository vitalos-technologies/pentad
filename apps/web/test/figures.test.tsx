// The screens on which the Owner says yes to an order, and those that follow it: each figure stands beside its own label
// (APP-117, APP-119 to APP-123). Every number in these answers is another one, so that no figure can stand in for its neighbour.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { OrderStatus, Orders, ProposalDetail, Proposals } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { openMore } from './open-more.ts';

let sent: unknown[] = [];
const open = async (path: string, body: object, words: string): Promise<void> => {
  document.body.innerHTML = '';
  sent = [];
  vi.mocked(fetch).mockImplementation(async (_, init) => {
    if (init?.method === 'POST') { sent.push(JSON.parse(init.body as string)); return new Response(JSON.stringify({ error: { code: 'x', message: 'Not now.' } }), { status: 409 }); }
    return new Response(JSON.stringify(body));
  });
  window.history.replaceState(null, '', path);
  render(<App />);
  await screen.findByText(words);
};
const plain = (e: Element | null | undefined): string => (e?.textContent ?? 'nothing').replace(/\s+/g, ' ').trim();
/** What stands under or beside each label of a card, and in each row of a table. */
const beside = (): Record<string, string> => Object.fromEntries([
  ...[...document.querySelectorAll('.lbl')].map(l => [plain(l), plain(l.closest('div')!.querySelector('b'))]),
  ...[...document.querySelectorAll('.kv-row')].map(r => [plain(r.firstElementChild), plain(r.lastElementChild)]),
  ...[...document.querySelectorAll('.reserved')].map(r => [plain(r.firstElementChild), plain(r.lastElementChild)]),
]);
const checks = (): string[][] => [...document.querySelectorAll('.ck-row')].map(r => [plain(r.querySelector('.ck-label')), plain(r.querySelector('.ck-val')), r.querySelector('.ok') ? 'ok' : 'bad']);

const nova = demo.demoProposal('paper', 'prop_demo_nova')!;
const odd = nova.proposal.checks.map((c, k) => ({ ...c, value: `value ${k + 1}` }));
const buy = { ...nova.proposal, qty: '7.123', limit_price: '411.37', stop_loss: '377.91', stop_below_bps: 813, weight_bps: 287, notional_cents: 292_001, max_cost_cents: 293_019, checks: odd };

test('Proposals: position, limit, stop-loss, broker, the three reasons and the five checks, each in its place (APP-117)', async () => {
  const p = { ...buy, status: 'awaiting_approval' as const, loss_at_stop_cents: 31_746, loss_at_stop_bps: 37, why: { fundamentals: 'reason one', sentiment: 'reason two', technicals: 'reason three' } };
  await open('/proposals', Proposals.parse({ ...demo.demoProposals('paper'), waiting: [p], blocked: [] }), '$411.37');
  expect(beside()).toEqual({ Position: '2.87% · $2,920', 'Limit price': '$411.37', 'Stop-loss': '$377.91 · −8.13%', Broker: 'Alpaca paper' });
  expect(plain(document.querySelector('.atstop'))).toBe('−$317 (0.4%)');
  screen.getByText('Good until tomorrow, 21:15 UK');
  expect([...document.querySelectorAll('.why-row')].map(plain)).toEqual(['reason one', 'reason two', 'reason three']);
  expect(checks()).toEqual(odd.map(c => [c.label, c.value, 'ok']));
});

test('a reason leads to what it rests on, and one line says what speaks against the trade (APP-266)', async () => {
  const p = { ...buy, status: 'awaiting_approval' as const, run_id: 'daily-a-2026-12-28', why: { fundamentals: 'reason one', sentiment: 'reason two', technicals: 'reason three' } }, rows = (): (string | null)[][] => [...document.querySelectorAll('.why-row')].map(r => [plain(r), r.getAttribute('href')]);
  const list = (against: typeof p.against): object => Proposals.parse({ ...demo.demoProposals('paper'), waiting: [{ ...p, against }], blocked: [] }), report = '/research/daily-a-2026-12-28/NOVA';
  await open('/proposals', list(null), '$411.37');
  expect(rows().map(([, to]) => to)).toEqual(['/news', '/intelligence/NOVA', '/asset/NOVA/chart']); // the first and the last are the Owner's walkthrough
  await open('/proposals', list({ check: 'technicals', undecided: false, label: 'Fail', fact: null }), '$411.37');
  expect(rows()).toEqual([['reason one', '/news'], ['reason two', '/intelligence/NOVA'], ['Against it: reason three', `${report}#technicals`]]); // in its own row, and no figure twice
  await open('/proposals', list({ check: 'sentiment', undecided: true, label: '50% bullish', fact: null }), '$411.37');
  expect(rows()).toEqual([['reason one', '/news'], ['Undecided: reason two', `${report}#sentiment`], ['reason three', '/asset/NOVA/chart']]);
  await open('/proposals', list({ check: 'fundamentals', undecided: false, label: null, fact: 'free cash flow was \u2212$1.2 billion' }), '$411.37');
  expect(rows()).toHaveLength(4);
  expect(rows().at(-1)).toEqual(['Against it: free cash flow was \u2212$1.2 billion', `${report}#fundamentals`]);
  // Before the evening has finished there is no report, so nothing leads to one.
  await open('/proposals', Proposals.parse({ ...demo.demoProposals('paper'), waiting: [{ ...p, run_id: null, against: { check: 'sentiment', undecided: true, label: '50% bullish', fact: null } }], blocked: [] }), '$411.37');
  expect(rows()).toEqual([['reason one', '/news'], ['Undecided: reason two', null], ['reason three', '/asset/NOVA/chart']]);
  const asset = demo.demoAsset('paper', 'NOVA')!;
  await open('/asset/NOVA', { ...asset, against: { check: 'sentiment', undecided: true, label: '50% bullish', fact: null } }, 'Novaline Systems');
  expect(screen.getByText('Undecided: Sentiment, 50% bullish').closest('a')!.getAttribute('href')).toBe('/research/latest/NOVA#sentiment');
});

test('the report opens at the part that was asked for (APP-266)', async () => {
  const seen: string[] = [], was = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.id); };
  try {
    for (const part of ['fundamentals', 'sentiment', 'technicals', 'manager']) {
      await open(`/research/latest/NOVA#${part}`, demo.demoAgentReport('paper', 'NOVA')!, 'The three checks');
      await vi.waitFor(() => expect(seen.at(-1)).toBe(part)); // the page jumps just after it is drawn; the next `open` clears it
    }
    expect(seen).toEqual(['fundamentals', 'sentiment', 'technicals', 'manager']);
  } finally { Element.prototype.scrollIntoView = was; }
});

test('Review order: every figure beside its label, and Confirm sends exactly those (APP-120, APP-121)', async () => {
  await open('/proposals/prop_demo_nova/review', ProposalDetail.parse({ ...nova, market: 'closed', cash_before_cents: 8_123_457, cash_after_cents: 7_830_438, proposal: { ...buy, status: 'approved' } }), '$2,930.19');
  expect(beside()).toEqual({
    'Maximum cost': '$2,930.19', 'Available cash': '$81,234.57', 'After order': '$78,304.38',
    'Order type': 'Limit buy', 'Limit price': '$411.37', 'Stop-loss': '−$340 (0.3%)$377.91', 'Good for': 'One US session', Account: 'Alpaca paper',
  });
  expect(plain(document.querySelector('.cost .sub'))).toBe('7.123 shares × $411.37');
  screen.getByText('5 of 5 risk checks passed');
  screen.getByText('Queues for the next US session. A fill is not guaranteed.');
  expect(plain([...document.querySelectorAll('.kv-row')].find(r => plain(r.firstElementChild) === 'Stop-loss')!.querySelector('.atstop'))).toBe('−$340 (0.3%)');
  fireEvent.click(screen.getByRole('button', { name: 'About: the stop-loss' }));
  screen.getByText('If the stop-loss sells, you lose about $340, 0.3% of the portfolio. It can be more when the price jumps over it, as it can overnight.');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm paper order' }));
  await vi.waitFor(() => expect(sent).toEqual([{ qty: '7.123', limit_price: '411.37', stop_price: '377.91', max_cost_cents: 293_019, proof: null }]));
});

test('Review order of a sale: what it may bring in, at the market, with no stop-loss (APP-120)', async () => {
  const sale = { ...buy, side: 'sell' as const, order_type: 'market' as const, status: 'approved' as const, limit_price: null, stop_loss: null, stop_below_bps: null, max_cost_cents: null, time_in_force: 'gtc' as const };
  await open('/proposals/prop_demo_nova/review', ProposalDetail.parse({ ...nova, market: 'open', cash_before_cents: 8_123_457, cash_after_cents: null, proposal: sale }), '$2,920.01');
  expect(beside()).toEqual({
    'Estimated value': '$2,920.01', 'Order type': 'Market sell', 'Good until': 'Cancelled', Account: 'Alpaca paper',
  });
  expect(plain(document.querySelector('.cost .sub'))).toBe('7.123 shares at the market price');
});

test('APP-265: Review order of a sale says its value, its gain or loss and that its stop-loss goes, and leaves out what is not known', async () => {
  const sale = { ...buy, side: 'sell' as const, order_type: 'market' as const, status: 'approved' as const, notional_cents: null, limit_price: null, stop_loss: null, stop_below_bps: null, max_cost_cents: null, loss_at_stop_cents: null, loss_at_stop_bps: null, lapses_at: '2026-12-28T21:56:00Z' };
  const show = (its: ProposalDetail['sale'], first: string): Promise<unknown> => open('/proposals/prop_demo_nova/review', ProposalDetail.parse({ ...nova, cash_after_cents: null, proposal: sale, sale: its }), first);
  await show({ value_cents: 784_080, gain_cents: 44_080, gain_bps: 596, stop_cancelled: true }, '$7,840.80');
  expect(screen.getByText('Gain: about +$440.80 (+5.96%)')).toBeTruthy();
  expect(screen.getByText('Its stop-loss ends with the sale.')).toBeTruthy();
  expect(screen.getByText('Confirm by 21:56 UK \u00b7 No real money moves.')).toBeTruthy();
  cleanup();
  await show({ value_cents: 784_081, gain_cents: null, gain_bps: null, stop_cancelled: false }, '$7,840.81');
  expect(screen.queryByText(/Gain|Loss|stop-loss/)).toBeNull();
});

test('APP-265: Order status of what filled: average price, total, a gain or loss, and no cash reserved of zero', async () => {
  const base = demo.demoOrder('paper', demo.demoOrders('paper').orders[0]!.id)!;
  const sold = { ...base, can_cancel: false, cash_reserved_cents: 0, limit_price: null, stop_price: '379.6', average_price: '379.41', gain_cents: -33_238, gain_bps: -813, order: { ...base.order, side: 'sell' as const, order_type: 'stop' as const, status: 'filled' as const, filled_qty: base.order.qty, amount_cents: 375_426 } };
  await open(`/orders/${base.order.id}`, OrderStatus.parse(sold), '$379.41');
  expect(Object.fromEntries([...document.querySelectorAll('.reserved')].map(r => [plain(r.firstElementChild), plain(r.lastElementChild)]))).toEqual({ 'Average price': '$379.41', Total: '$3,754.26', Loss: '−$332.38 (−8.13%)' });
  expect(screen.getByText('Sold by your stop-loss.')).toBeTruthy();
});

test('Risk review: the weight, the limit and the five checks, the failed one marked (APP-119)', async () => {
  const orbt = demo.demoProposal('paper', 'prop_demo_orbt')!, five = orbt.proposal.checks.map((c, k) => ({ ...c, value: `value ${k + 1}` }));
  await open('/proposals/prop_demo_orbt/risk', ProposalDetail.parse({ ...orbt, position_limit_bps: 925, proposal: { ...orbt.proposal, weight_bps: 1_137, checks: five } }), '11.37%');
  expect([...document.querySelectorAll('.versus > div')].map(d => [plain(d.querySelector('span')), plain(d.querySelector('b'))])).toEqual([['Proposed weight', '11.37%'], ['Position limit', '9.25%']]);
  expect(checks()).toEqual(five.map(c => [c.label, c.value, c.ok ? 'ok' : 'bad']));
  expect(five.filter(c => !c.ok)).toHaveLength(1);
});

test('Order status: filled, limit, cash reserved, the stop-loss and the timeline, each in its place (APP-122)', async () => {
  const o = demo.demoOrder('paper', 'demo')!;
  const body = { ...o, limit_price: '411.37', stop_resting: '377.91', cash_reserved_cents: 190_176, order: { ...o.order, qty: '7.123', filled_qty: '2.5', status: 'partly_filled', amount_cents: 102_843 }, timeline: [
    { step: 'checks_passed', state: 'done', at: '2026-12-28T21:42:00Z', opens_at: null }, { step: 'approved', state: 'done', at: '2026-12-28T21:47:00Z', opens_at: null },
    { step: 'waiting_open', state: 'done', at: '2026-12-29T14:31:00Z', opens_at: null }, { step: 'partly_filled', state: 'waiting', at: '2026-12-29T14:53:00Z', opens_at: null },
  ] };
  await open('/orders/demo', OrderStatus.parse(body), '$411.37');
  expect(beside()).toEqual({ 'Filled shares': '2.5 of 7.123', 'Limit price': '$411.37', 'Cash reserved': '$1,901.76' });
  screen.getByText('Stop-loss resting at $377.91');
  openMore();
  screen.getByText('The order can only fill at $411.37 or lower. “Fill” means that it is carried out.');
  expect([...document.querySelectorAll('.tl-time')].map(plain)).toEqual(['21:42', '21:47', '14:31', '14:53']);
  expect(document.querySelector<HTMLElement>('.progress i')!.style.width).toMatch(/^35\.09/);
  fireEvent.click(screen.getByRole('button', { name: 'Cancel paper order' }));
  screen.getByText('Buy NOVA, 7.123 shares at $411.37.');
});

test('Order history: each order has its own quantity, amount and state (APP-123)', async () => {
  const all = demo.demoOrders('paper'), [first, second] = all.orders;
  await open('/orders', Orders.parse({ ...all, orders: [
    { ...first!, id: 'a', symbol: 'NOVA', side: 'buy', qty: '7.123', filled_qty: '7.123', status: 'filled', amount_cents: 293_019 },
    { ...second!, id: 'b', symbol: 'KITE', side: 'sell', qty: '31', filled_qty: '0', status: 'queued', amount_cents: 78_437 },
  ] }), 'Buy NOVA');
  const rows = [...document.querySelectorAll('main a')].filter(a => /^(Buy|Sell) /.test(plain(a.querySelector('.tk, .prop-title') ?? a))).map(plain);
  expect(rows).toHaveLength(2);
  for (const w of ['7.123 shares', '$2,930.19', 'Filled']) expect(rows[0]).toContain(w);
  for (const w of ['31 shares', '$784.37', 'Queued']) expect(rows[1]).toContain(w);
});

test('APP-265: an answer that the phone kept from before these figures is still drawn, without them', async () => {
  const without = (o: object, ...keys: string[]): object => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
  const old = without(nova.proposal, 'loss_at_stop_cents', 'loss_at_stop_bps', 'ends_at', 'lapses_at'), figures = ['average_price', 'gain_cents', 'gain_bps'];
  await open('/proposals/prop_demo_nova/review', { ...without(nova, 'sale'), proposal: old }, 'Review order');
  expect(plain(document.querySelector('main'))).not.toMatch(/Could not load|NaN|undefined/);
  cleanup();
  const list = demo.demoProposals('paper');
  await open('/proposals', { ...list, waiting: list.waiting.map(p => without(p, 'loss_at_stop_cents', 'loss_at_stop_bps', 'ends_at')) }, 'Why this trade');
  expect(plain(document.querySelector('main'))).not.toMatch(/Could not load|NaN|undefined/);
  cleanup();
  const order = demo.demoOrder('paper', demo.demoOrders('paper').orders[0]!.id)!;
  await open(`/orders/${order.order.id}`, without(order, ...figures), 'Order status');
  expect(plain(document.querySelector('main'))).not.toMatch(/Could not load|NaN|undefined/);
});
