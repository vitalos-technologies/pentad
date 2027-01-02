// ADR-029: a screen shows names, figures, states and buttons, and a sentence only where somebody would do something wrong without it.
// So that it stays that way, the words of each screen are counted, in the sample and in the states that real data brings, against a
// limit of its own. A screen that needs more words gets a higher limit here, in a change that somebody reads.
import { act, render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { demoAgents, demoPasskeys, demoToday } from '@pentad/shared/demo';
import { Differences, WaitingList } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { ALL, type ScreenCase } from './screens.ts';

/** For each screen: the most words as it usually looks, the most in any of its other states, and the most in one text. What the screens had on 30 Dec 2026, after the cut. */
const MOST: Record<string, readonly [ready: number, any: number, one: number]> = {
  '01-today': [15, 22, 7],
  '02-menu': [83, 86, 4], // the names of five more screens, and "Risk limits"
  '03-portfolio': [17, 24, 6],
  '04-position': [18, 24, 6], // and the button that sells the holding (APP-290)
  '05-discover': [12, 12, 2], // with "All stocks" (APP-304)
  '06-watchlist': [15, 25, 5],
  // By the Owner's wishes of 1 and 2 January 2027 (ADR-040) an edition laid out by subject, each with its name and the way to all of it, and the official records by themselves (ADR-045), and "From Pentad" (ADR-042). In another state it says how old it is.
  '07-market-news': [27, 34, 8],
  '08-calendar': [21, 21, 4],
  // The page to trade from, by the Owner's wish of 31 December 2026 (ADR-034): a headline of the news is somebody else's sentence.
  '09-asset': [29, 37, 9], // and the figure that speaks against the trade (APP-266)
  '10-advanced-chart': [12, 18, 4],
  '11-price-alert': [16, 24, 9],
  '12-notifications': [10, 7, 3],
  '13-agents': [35, 44, 6],
  '14-daily-run': [24, 34, 10],
  // With until when the proposal is good and what its stop-loss can cost (APP-265).
  '15-proposals': [47, 79, 8],
  '16-risk-review': [34, 0, 4],
  // The second with until when to confirm, and what a sale brings (APP-265).
  // And an order by hand says that it is one, and can be let go (APP-290).
  '17-review-order': [37, 45, 11],
  '18-order-status': [36, 38, 5],
  '19-order-history': [10, 40, 15],
  '20-scorecard': [28, 36, 7],
  '21-activity': [5, 7, 2],
  '22-search': [9, 9, 7],
  '23-shortcuts': [122, 0, 5], // the name of each screen of the menu, and its "Pin"
  '24-cash-ledger': [14, 19, 6],
  '25-allocation': [10, 23, 9],
  '26-profit-loss': [14, 30, 10],
  '27-portfolio-history': [11, 15, 7],
  '28-lists': [9, 15, 8],
  '29-market-movers': [9, 22, 6],
  '30-trades': [4, 8, 6],
  '31-closed-positions': [7, 18, 6],
  '32-research-centre': [11, 59, 10],
  '33-agent-report': [19, 33, 5],
  '34-decision-journal': [17, 58, 6],
  '35-research-schedule': [17, 28, 10],
  '37-risk-dashboard': [10, 14, 4],
  '38-position-protection': [24, 34, 8],
  '39-reconciliation': [5, 19, 6],
  '40-incident': [15, 19, 6],
  '41-alert-centre': [10, 11, 5], // "New alert" counts, where the longer row to Discover it took the place of did not
  '42-notification-preferences': [31, 38, 7],
  '43-analytics': [23, 29, 6],
  '45-security': [21, 26, 7],
  '46-display': [14, 0, 4],
  '47-system': [14, 24, 5],
  '48-ai-usage': [17, 30, 6],
  '49-audit': [5, 10, 2], // a day more in its sample of every kind
  '50-help': [43, 0, 7],
  '51-help-topic': [72, 0, 10],
  // An article explains: that is what it is for. How long one may be stands in help.test.tsx.
  '52-help-article': [142, 0, 29],
  '53-start': [41, 40, 8],
  '63-settings': [49, 49, 5],
  '44-broker-and-account': [13, 29, 13],
  '64-order': [26, 26, 8],
  '65-risk-limits': [17, 24, 8],
  '66-learn': [88, 88, 10],
  '67-lesson': [19, 19, 14],
  // 68 to 75: names of readings and parts, their states and times. What an answer says itself is `.said`, which an agent or our code wrote.
  // One text says who chose and who wrote, as it has to (ADR-044).
  '68-intelligence': [88, 88, 6],
  '69-name-intelligence': [114, 122, 7],
  '70-intel-sectors': [33, 61, 7],
  '71-intel-crypto': [31, 27, 8],
  '72-intel-findings': [6, 5, 3],
  '73-intel-sources': [50, 50, 5],
  '74-intel-scorecard': [50, 43, 7],
  '75-intel-report': [58, 60, 5],
  '77-article': [17, 18, 12],
};

/** What is no wording of ours: names, tickers, figures, days, what an agent or a provider wrote, and the way to another screen. */
const DATA = '.said, .arthead, .artlead, .arttext, .artrevised, .artnote p, .artnote span, .artfrom li, .artrow, .artcredit, .jump, .tk, .ident-name, .prop-title, .call-title, .act-text, .logo, .sigs, .call, .ev-title, .nt-title, .nt-row .sub, .why, .rs p, .research p, .cta-sub, .feature, .news-row, .news-line, .news-block, .news-outlets, .had, .linkrow, .credit, select, option, svg, nav, .hdr, .unseen, .grid2, .aglist b, .row .sub, .day, .chips, .ranges, .seg3, .seg2, .acc-label, .kv-row dt, .kv-row dd, dt, .differ, h1';
/** The joiner in "stop-loss" (help/draw.tsx) is not seen, so it makes no second word. */
const words = (text: string): number => text.replaceAll('\u2060', '').match(/[A-Za-z][A-Za-z'\u2019-]*/g)?.length ?? 0;
/** The texts that are on the screen without a tap, each block of words as one. */
const texts = (): string[] => {
  const found = new Map<Element, string>(), walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement!;
    if (e.closest(DATA)) continue;
    const block = e.closest('p, li, h2, h3, button, a, tr, figcaption, div, section')!;
    found.set(block, `${found.get(block) ?? ''}${n.nodeValue!}`);
  }
  return [...found.values()].filter(t => words(t) > 0);
};
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
const show = async ({ path, api, kept = {} }: ScreenCase, body: object, others: Record<string, object> = {}): Promise<string[]> => {
  document.body.innerHTML = '';
  for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
  vi.mocked(fetch).mockImplementation(async url => (url === api ? answer(body) : others[url as string] ? answer(others[url as string]) : url === '/api/passkeys' ? answer(demoPasskeys('paper')) : answer({}, 404)));
  window.history.replaceState(null, '', path);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  for (const at of Object.keys(others)) await vi.waitFor(() => { expect(vi.mocked(fetch).mock.calls.some(([url]) => url === at)).toBe(true); });
  await act(async () => { await new Promise(done => { setTimeout(done); }); });
  return texts();
};
const sum = (all: readonly string[]): number => all.reduce((n, t) => n + words(t), 0);
/** What is over the limit, with the words themselves, so that the failure says what to shorten. */
const over = (name: string, all: readonly string[], most: number, one: number): string[] => [
  ...(sum(all) > most ? [`${name}: ${sum(all)} words, at most ${most}: ${all.join(' | ')}`] : []), ...all.filter(t => words(t) > one).map(t => `${name}: ${words(t)} words in one text, at most ${one}: ${t}`),
];

test.each(ALL)('$id says no more than it has to, in each of its states', async s => {
  const most = MOST[s.id];
  if (!most) throw new Error(`${s.id} has no limit yet: count its words, make them fewer, and write the limit into MOST`);
  const [ready, any, one] = most, found = over('ready', await show(s, s.answer), ready, one);
  for (const [name, body] of Object.entries(s.states)) found.push(...over(name, await show(s, body), any, one));
  expect(found).toEqual([]);
});

const NOW = '2026-12-31T21:50:00Z', head = { as_of: NOW, mode: 'paper', sample: false } as const;
const names = (n: number): { symbol: string; name: string; group: string }[] => Array.from({ length: n }, (_, k) => ({ symbol: `N${k}`, name: 'A name', group: k < 100 ? 'us' : k < 130 ? 'global' : 'crypto' }));
const waiting = (over: object): Record<string, object> => ({ '/api/universe/waiting': WaitingList.parse({ ...head, in_force: null, building: false, progress: null, builds_left: 2, failed: null, waiting: { name: '2026-12-30-0a1b2c3d4e5f6071', built_on: '2026-12-30', first: false, counts: { us: 100, global: 30, crypto: 20 }, comes_in: names(9), goes_out: [{ symbol: 'MERI', name: 'Meridian Cloud', held: true }], left_out: [{ reason: 'no address at SEC', symbols: ['QRS'] }], can_use: true, ...over } }) });
const differs = { '/api/differences': Differences.parse({ ...head, compared_at: NOW, can_accept: true, settled: false, orders: [{ id: 'o', symbol: 'KITE', open_at: 'pentad' }], differences: [{ kind: 'cash', alpaca_cents: 1, pentad_cents: 2 }, { kind: 'holding', symbol: 'NOVA', alpaca_qty: '11', pentad_qty: '10' }] }) };
const agents = demoAgents('paper'), today = demoToday('paper'), none = { portfolio: { value_cents: null, since_start_bps: null, benchmark_bps: null }, equity: { pentad_cents: [], benchmark_cents: [] } };
const news = { ...demoPasskeys('paper'), sample: false, code: false, notices: ['Phone', 'Computer', 'Tablet'].map((name, k) => ({ id: name, kind: 'added', text: `A passkey was added: ${name}.`, at: `2026-12-31T1${k}:00:00Z` })) };
/** The evenings before a broker is connected, and the days on which something needs the Owner: that is where the words had gathered. */
const REAL: readonly (readonly [what: string, id: string, body: object, others: Record<string, object>, most: number, one: number])[] = [
  ['a list waits', '13-agents', agents, waiting({}), 57, 6],
  ['the first list waits', '13-agents', agents, waiting({ first: true, comes_in: names(150), goes_out: [] }), 51, 6],
  ['trading stopped by a difference', '13-agents', { ...agents, switch: { on: true, event: 's', cause: 'reconciliation', at: NOW } }, differs, 60, 7],
  ['no broker, and all that can be not normal', '13-agents', { ...agents, broker: { set_up: false, connected: false, reason: 'Not set up yet', answered_at: null }, not_normal: ['run', 'quality', 'stops', 'providers', 'backups'], device: { installed: null, proposal_alerts: false } }, waiting({ can_use: false }), 74, 6],
  ['a practice evening', '01-today', { ...today, ...none, run: { ...today.run!, practice: true }, proposals: { waiting: 0, first: null } }, {}, 15, 5],
  ['the first day', '01-today', { ...today, ...none, run: null, watchlist: [], proposals: { waiting: 0, first: null } }, {}, 20, 7],
  ['new passkeys and no recovery code', '01-today', today, { '/api/passkeys': news }, 31, 13],
];
test.each(REAL)('real data, %s: %s says no more than it has to', async (what, id, body, others, most, one) => {
  expect(over(what, await show(ALL.find(s => s.id === id)!, { ...body, sample: false }, others), most, one)).toEqual([]);
});
