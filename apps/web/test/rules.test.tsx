// What holds on all 20 screens, in each of their states: the header (APP-005), one formatter (APP-008), colour never alone
// (APP-009), and the wording of paper and live (APP-012).
import { cleanup, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import taps from '../../../design/navigation.md?raw';
import spec from '../../../docs/10-product-spec.md?raw';
import { App } from '../src/app.tsx';
import { TOPICS } from '../src/help/articles.ts';
import { ROUTES, routeFor } from '../src/routes.ts';
import { ALL, OWN, SCREENS, type ScreenCase } from './screens.ts';

const show = async (path: string, body: object): Promise<HTMLElement> => {
  cleanup();
  vi.mocked(fetch).mockImplementation(async () => new Response(JSON.stringify(body)));
  // A screen of what the phone keeps has the mode of the answer before it.
  const own = OWN.find(s => s.path === path);
  for (const [k, v] of Object.entries(own ? { ...own.kept, 'pentad:mode': (body as { mode: string }).mode } : {})) localStorage.setItem(k, v);
  window.history.replaceState(null, '', path);
  render(<App />);
  await vi.waitFor(() => { expect(document.querySelector('[aria-busy]')).toBeNull(); });
  return document.body;
};
/** The screen as it is, and each of its other states. */
const all = (s: ScreenCase): [name: string, body: object][] => [['ready', s.answer], ...Object.entries(s.states)];
const idAt = (a: HTMLElement): string | undefined => routeFor(new URL((a as HTMLAnchorElement).href).pathname)?.id;

describe('the header is the tap map\'s (APP-005)', () => {
  const back = new Map([...taps.matchAll(/^## (\d\d) [^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)].map(([, n, rows]) => [n!, /\| Header: back link \| (\d\d) /.exec(rows!)?.[1] ?? null]));
  /** The screens after the mockup's go back to the first that leads to them in docs/10. */
  const later = new Map([...spec.matchAll(/^\| (\d\d) \| [^|]+ \| `\/[^|]*\| ([^|,]+?)(?:,[^|]*)? \| \w+ \|$/gm)].map(([, n, from]) => [n!, ROUTES.find(r => r.name === from)?.id.slice(0, 2) ?? '02']));
  test('the map has all 20, and six of them are tabs', () => {
    expect(back.size).toBe(20);
    expect([...back].filter(([, to]) => to === null).map(([n]) => n)).toEqual(['01', '03', '07', '13', '15', '20']);
  });
  test.each(ALL)('$id', async ({ id, path, answer }) => {
    await show(path, { ...answer, sample: false });
    const head = document.querySelector('header')!, links = [...head.querySelectorAll('a')], parent = back.has(id.slice(0, 2)) ? back.get(id.slice(0, 2))! : later.get(id.slice(0, 2))!;
    expect(idAt(screen.getByRole('link', { name: 'Paper mode' }))).toBe('13-agents');
    if (parent === null) { expect(links.map(idAt)).toEqual(['01-today', '13-agents', '12-notifications']); expect(head.firstElementChild).toBe(screen.getByRole('button', { name: 'Menu' })); return; }
    const route = ROUTES.find(r => r.id.startsWith(parent))!, link = head.querySelector<HTMLElement>('.back')!;
    expect(idAt(link)).toBe(route.id);
    // The screens of one name go back to that name, as the mockup has it: "NOVA". An article goes back to its topic.
    expect(link.textContent.trim()).toBe(parent === '09' ? decodeURIComponent(path.split('/')[2]!) : parent === '51' ? TOPICS.find(t => t.id === path.split('/')[2])!.title : route.name);
  });
});

describe('numbers and dates (APP-008)', () => {
  const code = import.meta.glob<string>('../src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true });
  test('only packages/core/format writes them: nothing in the app formats a number or a date by itself', () => {
    expect(Object.keys(code).length).toBeGreaterThan(40);
    const own = /\.toLocale\w*\(|\bIntl\.|\.get(?:UTC)?(?:Hours|Minutes|Date|Day|Month|FullYear)\(|`\$\$\{|['"`]\$['"`]\s*\+/;
    expect(Object.entries(code).filter(([, text]) => text.split('\n').some(l => own.test(l) && !l.includes('.setUTCDate('))) // counting days back to a Monday writes nothing
      .map(([f]) => f)).toEqual([]);
    // Cut to a number of places only for the points of a drawing, or for the formatter, which takes text.
    for (const [f, text] of Object.entries(code)) for (const line of text.split('\n').filter(l => l.includes('.toFixed('))) expect(line, f).toMatch(/'[ML]'|`M[\d$]|price\(/);
  });
  test.each(ALL)('$id: a true minus, separators and two decimals', async s => {
    for (const [name, body] of all(s)) {
      const text = (await show(s.path, body)).textContent;
      expect(text, name).not.toMatch(/(?<![\w–-])-\$?\d/);
      for (const [amount] of text.matchAll(/\$\d[\d,]*(?:\.\d+)?/g)) expect(amount, name).toMatch(/^\$\d{1,3}(,\d{3})*(\.\d{2,})?$/);
      expect(text, name).not.toMatch(/\d{4}-\d\d-\d\d|\d\d:\d\d:\d\d|\b(?:NaN|undefined|null|Invalid Date)\b/);
    }
  });
});

test.each(ALL)('$id: up is mint with a plus, down is coral with a minus, and nothing else is either (APP-009)', async s => {
  for (const [name, body] of all(s)) {
    await show(s.path, body);
    for (const e of document.querySelectorAll('.pos')) expect(e.textContent, name).toMatch(/^\+|ahead|••••/);
    for (const e of document.querySelectorAll('.neg')) expect(e.textContent, name).toMatch(/^−|behind|••••/);
    // A legend's colour names its line, and a check's figure is a limit: neither went up or down. Both carry their sign.
    for (const e of [...document.querySelectorAll('main *')].filter(x => !x.children.length && /^[+−]\$?\d/.test(x.textContent) && !x.closest('svg, .legend, .checks'))) {
      const zero = /^[+−]\$?0(\.0+)?%?$/.test(e.textContent);
      expect([name, e.textContent, e.closest('.pos, .c-mint') !== null, e.closest('.neg, .c-coral') !== null]).toEqual([name, e.textContent, !zero && e.textContent.startsWith('+'), !zero && e.textContent.startsWith('−')]);
    }
  }
});

describe('paper and live (APP-012)', () => {
  /** Lines that are about the other mode, and say so; the last is the name of a lesson. */
  const ABOUT = /Live locked|Live trading needs your approval after the paper trial\.|No real money moves\.?|\bon paper\b|Paper money first/g;
  test.each(ALL)('$id: no state of it says paper in live mode, or live in paper mode', async s => {
    for (const [name, body] of all(s)) {
      const unlocked = 'live_locked' in body ? { live_locked: false } : {};
      await show(s.path, { ...body, mode: 'live', ...unlocked });
      expect(screen.getByRole('link', { name: 'Live' }).className, name).toContain('live');
      document.querySelector('.seg2')?.remove(); // Agents names both modes there, side by side
      expect(document.body.textContent.replace(ABOUT, ''), name).not.toMatch(/paper/i);
      await show(s.path, { ...body, mode: 'paper' });
      expect(document.body.textContent, `${name}: a code in the place of its character`).not.toMatch(/\\u[0-9a-f]{4}/i);
      document.querySelector('.seg2')?.remove();
      expect(document.body.textContent.replace(ABOUT, ''), name).not.toMatch(/\bLive\b|real money/);
    }
  });
  test.each([
    ['02-menu', 'Paper portfolio', 'Portfolio'], ['15-proposals', 'Approve paper trade', 'Approve trade'], ['15-proposals', 'Alpaca paper', 'Alpaca'], ['15-proposals', 'Paper mode · No real money moves', 'Live · Real money'],
    ['17-review-order', 'Confirm paper order', 'Confirm order'], ['17-review-order', 'No real money moves.', 'This uses real money.'], ['18-order-status', 'Cancel paper order', 'Cancel order'],
  ])('%s: "%s" becomes "%s"', async (id, paper, live) => {
    const s = SCREENS.find(x => x.id === id)!;
    const but = { ignore: '.more h3, nav *' }; // a group of the menu and a place in the bottom bar are called "Portfolio" in either mode
    await show(s.path, s.answer); screen.getByText(paper); expect(screen.queryByText(live, but)).toBeNull();
    await show(s.path, { ...s.answer, mode: 'live' }); screen.getByText(live, but); expect(screen.queryByText(paper)).toBeNull();
  });
});

test.each([
  ['15-proposals', ['Alpaca paper', 'Paper mode \u00b7 No real money moves']], ['17-review-order', ['Alpaca paper', 'No real money moves.']], ['18-order-status', ['Alpaca paper']],
] as const)('%s: wherever an order can be approved, sent or followed, it says what the mockup says about paper (CMP-003)', async (id, words) => {
  const s = SCREENS.find(x => x.id === id)!;
  for (const [name, body] of all(s)) {
    await show(s.path, { ...body, mode: 'paper' });
    // A state with no order on it has nothing to say this about.
    if (id === '18-order-status' || screen.queryAllByRole('button', { name: /^(Approve|Confirm) paper / }).length) for (const w of words) expect(document.body.textContent, `${name}: ${w}`).toContain(w);
  }
  await show(s.path, s.answer);
  for (const w of words) expect(document.body.textContent).toContain(w);
});
