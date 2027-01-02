// Screens 07, 08, 12, 14 and 20 (APP-108, 109, 113, 116, 124).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import * as demo from '@pentad/shared/demo';
import { FRED } from '@pentad/shared/credits';
import { OfficialRecord } from '@pentad/shared/schemas';
import type { Calendar, News, NewsTab, Notifications, Run, Scorecard, ScoreRange } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { routeFor } from '../src/routes.ts';
import { openMore } from './open-more.ts';

const NO_RECORDS: News['official'] = { records: [], credits: [], kept_out: null, week: null };
const answer = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status });
let sent: string[] = [];
let asked: string[] = [];
const open = (path: string, reads: Record<string, object> = {}, changed: (method: string, path: string) => Response = () => answer({ error: { code: 'x', message: 'unexpected' } }, 500)): void => {
  sent = [];
  asked = [];
  vi.mocked(fetch).mockImplementation(async (input, init) => {
    const url = new URL(input as string, 'http://x');
    if (init?.method) { sent.push(`${init.method} ${url.pathname}`); return changed(init.method, url.pathname); }
    if (input !== '/api/passkeys') asked.push(input as string); // every screen reads that one
    const [, , kind, id] = url.pathname.split('/');
    const body = reads[url.pathname] ?? (kind === 'runs' ? demo.demoRun('paper', id!) : kind === 'scorecard' ? demo.demoScorecard('paper', url.searchParams.get('range') as ScoreRange)
      : kind === 'news' ? demo.demoNews('paper', url.searchParams.get('tab') as NewsTab) : kind === 'calendar' ? demo.demoCalendar('paper', url.searchParams.get('week') ?? undefined)
      : kind === 'notifications' ? demo.demoNotifications('paper') : null);
    return answer(body, body ? 200 : 404);
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const mark = (method: string, path: string): Response => answer(demo.demoMark(method === 'POST')('paper', path.split('/')[3]!));
const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const tap = (name: string | RegExp): void => { fireEvent.click(button(name)); };
const link = (name: string | RegExp): HTMLAnchorElement => screen.getAllByRole('link', { name })[0] as HTMLAnchorElement;
const href = (name: string | RegExp): string | null => link(name).getAttribute('href');
const has = (...words: string[]): void => { for (const w of words) expect(screen.getAllByText(w).length, w).toBeGreaterThan(0); };

test('Daily run: every tap goes where the mockup goes', async () => {
  open('/runs/latest');
  await screen.findByText('27 min');
  expect([href(/^Fundamentals/), href(/^Technicals/), href(/^Portfolio manager/), href(/^Risk gate/), href(/Awaiting approval/), href('Agents')]).toEqual(['/news', '/asset/NOVA/chart', '/proposals', '/agents', '/proposals', '/agents']);
  expect([...document.querySelectorAll('.timeline li')].map(li => [li.querySelector('.tl-title')!.textContent, /^\d\d:\d\d$/.test(li.querySelector('.tl-time')!.textContent)])).toEqual(['Fundamentals', 'Sentiment', 'Technicals', 'Portfolio manager', 'Risk gate'].map(n => [n, true]));
  has('28 Dec · 21:15–21:42 UK', '5/5', 'Tomorrow, 21:15 UK', '4% of portfolio · Awaiting approval');
});

const run = demo.demoRun('paper', 'latest')!;
const showRun = (change: Partial<NonNullable<Run['run']>>, next = run.next_run_at): void => open('/runs/latest', { '/api/runs/latest': { ...run, next_run_at: next, run: { ...run.run!, ...change } } satisfies Run });

test.each([['scheduled', 'Run scheduled'], ['running', 'Run in progress'], ['degraded', 'Run incomplete'], ['failed', 'Run failed']] as const)('Daily run: %s reads "%s"', async (status, words) => {
  showRun({ status, finished_at: status === 'running' || status === 'scheduled' ? null : run.as_of, proposals: [], missing: ['A step was missing.'] });
  await screen.findByText(words);
  has('A step was missing.', status === 'running' || status === 'scheduled' ? 'Not decided yet' : 'No trade today');
});

test('Daily run: of several things that were missing the worst is said without a tap, and every other one behind the "i"', async () => {
  const news = 'Some news could not be collected.', held = 'What you hold at Alpaca could not be read.', names = 'Some stocks or coins were not researched.';
  showRun({ status: 'degraded', missing: [news, names, held] });
  await screen.findByText(`${held} And 2 more.`);
  expect(screen.queryByText(news)).toBeNull();
  openMore();
  expect([...document.querySelectorAll('.short.c-amber li')].map(e => e.textContent)).toEqual([names, news]);
});

test('Daily run: what waits for the Owner is in sight beside the worst thing that was missing, never behind the "i"', async () => {
  const deaf = 'A safety message of 28 Dec, 21:40 UK has reached no phone. Turn "Proposal alerts" on again on the Agents screen.', key = 'Nothing was researched: the AI has no key yet.';
  showRun({ status: 'degraded', missing: [deaf, 'Some news could not be collected.', key, 'What you hold at Alpaca could not be read.'] });
  for (const words of [deaf, key, 'What you hold at Alpaca could not be read. And 1 more.']) await screen.findByText(words);
});

test('Daily run: a step that did not go as it should says so in its row, and one that did says nothing there', async () => {
  const [first, ...rest] = run.run!.timeline;
  showRun({ timeline: [{ ...first!, note: 'Not finished', well: false }, ...rest] });
  await screen.findByText('27 min');
  expect([...document.querySelectorAll('.timeline li .sub')].map(e => e.textContent)).toEqual(['Not finished']);
  expect(document.querySelector('.timeline li')!.textContent).toContain('FundamentalsNot finished');
});

test('Daily run: a failed one links to the last good one, by its own address', async () => {
  showRun({ status: 'failed', last_good_id: 'demo' });
  fireEvent.click(await screen.findByRole('link', { name: 'Open the last good run' }));
  await screen.findByText('Run complete');
  expect([window.location.pathname, asked.at(-1)]).toEqual(['/runs/demo', '/api/runs/demo']);
});

test('Daily run: several proposals, coins only, no trade with its reason, and the next run near and far', async () => {
  const [p] = run.run!.proposals;
  showRun({ proposals: [p!, { ...p!, id: 'x', symbol: 'KITE', side: 'sell' }], coins_only: true }, '2026-12-28T23:15:00Z');
  await screen.findByText('2 proposals');
  has('Buy NOVA, Sell KITE', 'US market closed: coins only', 'Today, 23:15 UK');
  cleanup();
  showRun({ proposals: [], no_trade: 'No stock or coin passed two checks.' }, '2027-01-04T21:15:00Z');
  await screen.findByText('No trade today');
  openMore();
  has('No stock or coin passed two checks.');
  has('4 Jan 2027, 21:15 UK');
});

test.each([['newer_run', 'Expired: a newer run replaced it'], ['stopped', 'Expired: trading was stopped'], ['daily_loss', 'Expired: the daily loss limit was reached'], ['too_old', 'Expired: the next evening run was due'], [null, 'Expired']] as const)('Daily run: a proposal expired because %s ends with "%s"', async (expired_because, words) => {
  const [p] = run.run!.proposals;
  showRun({ proposals: [{ ...p!, weight_bps: null, status: 'expired', expired_because }] });
  await screen.findByText(words);
});

test('Scorecard: taps, figures and the range', async () => {
  open('/scorecard');
  await screen.findByText('24 of 42 calls correct');
  expect([href(/^Pentad \+2\.42%/), href(/^Fundamentals/), href(/Buy NOVA/), href(/Sell KITE/)]).toEqual(['/portfolio', '/runs/latest', '/proposals', '/orders']);
  has('Paper run · Week 6', '+1.32 pts', '57%', '\u22124.1%', '6 weeks', 'Paper trial', '61%');
  openMore();
  has('A test by rules that were fixed beforehand. It lasts 8 to 12 weeks.');
  expect(link(/Sell KITE/).textContent).toContain('Right \u00a0·\u00a0 fell 5.4%');
  expect(link(/Hold HELX/).textContent).toContain('Wrong \u00a0·\u00a0 rose 2.0%');
  for (const [name, range] of [['30 days', '30'], ['90 days', '90'], ['All', 'all']] as const) {
    tap(name);
    await vi.waitFor(() => expect(asked.at(-1)).toBe(`/api/scorecard?range=${range}`));
    expect(['30 days', '90 days', 'All'].filter(n => button(n).getAttribute('aria-pressed') === 'true')).toEqual([name]);
  }
});

test('Scorecard: behind is said as plainly as ahead, and a few calls prove nothing', async () => {
  const s = demo.demoScorecard('paper', 'all');
  const show = (change: Partial<Scorecard>): void => open('/scorecard', { '/api/scorecard': { ...s, ...change } satisfies Scorecard });
  show({ pentad_bps: -150, benchmark_bps: 110, calls: { right: 5, total: 9, let_go: 0 } });
  await screen.findByText('\u22122.60 pts');
  has('Behind buy & hold', 'Not enough calls yet');
  expect(screen.queryByText('56%')).toBeNull();
  expect(screen.getByText('\u22122.60 pts').className).toBe('neg');
  cleanup();
  show({ calls: { right: 5, total: 10, let_go: 0 } });
  await screen.findByText('50%');
  cleanup();
  show({ trial: null });
  await screen.findByText('The paper trial has not started.');
  expect(screen.getByRole('link', { name: 'Performance breakdown' }).getAttribute('href')).toBe('/analytics'); // the menu leaves it to this screen
});

test('Scorecard: a check without an opinion shows that in place of a share, and how often stands under it (SCR-011)', async () => {
  const s = demo.demoScorecard('paper', 'all'), [first, second, third] = s.accuracy as [Scorecard['accuracy'][number], Scorecard['accuracy'][number], Scorecard['accuracy'][number]];
  const accuracy = [{ ...first, pct: 60, says: null, no_opinion: 1 }, { ...second, pct: null, says: 'Not used' as const, no_opinion: 40 }, { ...third, pct: null, says: null, no_opinion: 0 }];
  open('/scorecard', { '/api/scorecard': { ...s, accuracy } satisfies Scorecard });
  await screen.findByText('Not used');
  expect(screen.getAllByText(/had nothing to judge/).map(e => e.textContent)).toEqual([expect.stringMatching(/ 1 time\. That isn't graded\.$/), expect.stringMatching(/ 40 times\. That isn't graded\.$/)]);
});

test('Scorecard: what needs a word about the line is said once under it, the worst without a tap, and what is not known is not zero', async () => {
  const s = demo.demoScorecard('paper', 'all');
  const show = (change: Partial<Scorecard>): void => open('/scorecard', { '/api/scorecard': { ...s, ...change } satisfies Scorecard });
  const notes = /paid in or taken out|no record of|Can’t be compared|goes without|Dividends are|without a final grade/;
  show({});
  await screen.findByText('Check accuracy');
  expect(screen.queryByText(notes)).toBeNull();
  cleanup();
  show({
    marks: [{ date: '2026-12-02', at: 1, symbol: 'USD', kind: 'paid_in' }, { date: '2026-12-09', at: 2, symbol: 'KITE', kind: 'not_explained' }, { date: '2026-12-10', at: 3, symbol: 'KITE', kind: 'not_explained' }, { date: '2026-12-15', at: 4, symbol: 'HELX', kind: 'not_comparable' }],
    left_out: ['LUMA'], dividends_added_cents: 2_050, calls: { right: 5, total: 10, let_go: 3 },
  });
  await screen.findByText('Check accuracy');
  expect(screen.getByText('KITE, 9 Dec: not explained').parentElement!.className).toContain('c-amber');
  openMore();
  expect(screen.getAllByText(notes).map(e => e.textContent)).toEqual([
    'Something changed that Pentad has no record of: KITE on 9 Dec. The figures stay as they are.', 'Can’t be compared with the time before: HELX since 15 Dec.', 'Money was paid in or taken out on 2 Dec. That is neither a gain nor a loss.', 'Buy & hold, the dashed line, goes without LUMA: there was no price on the first day.',
    'Dividends are money that companies pay to those who hold their shares. Pentad includes $20.50 of them that Alpaca has not paid. Alpaca\'s own figure leaves them out.', '3 without a final grade',
  ]);
  // It names the first, and how many more; the cash is no ticker. Without one, the first name that cannot be compared.
  const mark = (symbol: string, kind: 'not_explained' | 'not_comparable', day: number): Scorecard['marks'][number] => ({ date: `2026-12-0${day}`, at: day, symbol, kind });
  for (const [marks, line] of [
    [[mark('USD', 'not_explained', 2), mark('KITE', 'not_explained', 3), mark('NOVA', 'not_explained', 4)], 'Cash, 2 Dec: not explained, and 2 more'],
    [[mark('HELX', 'not_comparable', 2), mark('NOVA', 'not_comparable', 3)], 'HELX, since 2 Dec: not comparable, and 1 more'],
  ] as const) { cleanup(); show({ marks: [...marks] }); expect((await screen.findByText(line)).parentElement!.className).toContain('c-amber'); }
  cleanup();
  show({ pentad_bps: -512 });
  expect((await screen.findByText('\u22125.12%')).className).toBe('c-coral'); // a loss, beside a key and a line that stay lime
  expect(document.querySelector('.legend.sc .lg')!.className).toBe('lg c-lime');
  cleanup();
  show({ pentad_bps: null, benchmark_bps: null, max_drawdown_bps: null, equity: { days: [], pentad_cents: [], benchmark_cents: [] } });
  await screen.findByText('No line before the second US close.');
  has('Pentad —', 'Buy & hold —', 'Against buy & hold');
  expect(document.body.textContent).not.toContain('0.00');
});

test('Market news: taps, lists and ages', async () => {
  open('/news');
  await screen.findByText('Meridian adds two cloud regions');
  // A place of the bottom bar, lit here and on Calendar, which goes back to it (APP-294).
  const bar = () => [...document.querySelectorAll('nav a')].map(e => [e.textContent.trim(), new URL((e as HTMLAnchorElement).href).pathname, e.getAttribute('aria-current')]);
  expect(bar()).toEqual([['Today', '/', null], ['Proposals', '/proposals', null], ['News', '/news', 'page'], ['Scorecard', '/scorecard', null], ['Agents', '/agents', null]]);
  expect(routeFor('/calendar')?.tab).toBe('news');
  expect([href(/as revenue climbs/), href(/Used by Fundamentals/), href(/Meridian adds/), href(/Market calendar/)]).toEqual(['/asset/NOVA', '/runs/latest', '/portfolio/MERI', '/calendar']);
  expect(link(/Meridian adds/).textContent).toContain('MERI +0.9% · 3h');
  // Every story, and every record of an office, says who tells it or whom it is about, and how old it is (APP-108, APP-305).
  const stories = [...document.querySelectorAll('.feature, .news-row, .news-line, .block-first, .block-next')], e = demo.demoNews('paper').edition!;
  expect(stories).toHaveLength(1 + e.yours.length + e.subjects.reduce((n, s) => n + 1 + s.next.length, 0) + 4);
  for (const s of stories) expect(s.textContent).toMatch(/\d+[mh]|^\d\d? Dec/);
  expect([...document.querySelectorAll('h2')].map(h => h.textContent)).toEqual(['Your stocks', 'From Pentad', 'Official news', 'Markets', 'Economy', 'Companies', 'Technology', 'Crypto', 'By outlet']);
  // Pentad's reading is said once for each stock, as the stock's, and leads to its page in Intelligence.
  expect([...document.querySelectorAll('.news-reading')].map(a => [a.textContent, a.getAttribute('href')])).toEqual([['Pentad’s reading of NOVA: +55, 12\u00a0min\u00a0ago', '/intelligence/NOVA'], ['Pentad’s reading of MERI: +30, 12\u00a0min\u00a0ago', '/intelligence/MERI'], ['Pentad’s reading of HELX: −10, 12\u00a0min\u00a0ago', '/intelligence/HELX'], ['Pentad’s reading of KITE: −47, 12\u00a0min\u00a0ago', '/intelligence/KITE'], ['Pentad’s reading of ORBT: +5, 12\u00a0min\u00a0ago', '/intelligence/ORBT']]);
  // One thing that three tell stands once.
  expect(link(/Norland holds rates/).textContent).toMatch(/Quayside Times and 2 others · 13h/);
  expect(screen.getAllByText(/Norland.*holds rates/)).toHaveLength(1);
  const pressed = (): string => screen.getByRole('group', { name: 'Section' }).querySelector('[aria-pressed=true]')!.textContent;
  expect([pressed(), screen.getByRole('group', { name: 'Section' }).textContent]).toEqual(['All', 'AllYour stocksPentadOfficialMarketsEconomyCompaniesTechnologyCryptoSaved']);
  // A subject has its own list, and leads there where it has more than stands here.
  const all = e.subjects.find(s => s.id === 'companies')!.total;
  fireEvent.click(button(`View all ${all} of Companies`));
  await vi.waitFor(() => expect(document.querySelectorAll('.news-row')).toHaveLength(all));
  expect([asked.at(-1), pressed()]).toEqual(['/api/news?tab=companies', 'Companies']);
  tap('All'); await screen.findByText('By outlet');
  // Every newspaper is in one place, with how many stories it has. Its list says all of them, also what belongs in no subject.
  expect([...document.querySelectorAll('.news-outlets b')].map(b => b.textContent)).toEqual(demo.demoNews('paper').outlets.map(o => o.name));
  fireEvent.click(button(/Tidewater Post/));
  await screen.findByText('Tidewater Post, as of 21:38');
  expect([asked.at(-1), pressed(), document.querySelectorAll('.news-line').length]).toEqual(['/api/news?tab=tidewater', 'Tidewater Post', 7]);
  expect(pressed()).toBe('Tidewater Post'); expect(screen.getByText('Coffee growers plan for another dry spring')).toBeTruthy();
  tap('Saved');
  await screen.findByText('Nothing saved yet.');
  expect(asked.at(-1)).toBe('/api/news?tab=saved');
});

test('Market news: what an office published stands under its own title with the office beside it, leads to the office, and the rest is one tap away with what became of the week (INT-084, INT-085, INT-086)', async () => {
  open('/news');
  const first = demo.demoNews('paper').official, all = demo.demoNews('paper', 'official').official;
  await screen.findByText(first.records[0]!.title);
  const shown = (): (string | null)[][] => [...document.querySelectorAll('a.news-line[href^="https://www."], a.news-line[href^="https://ec."]')].map(a => [a.querySelector('.news-title')!.textContent, ...[...a.querySelectorAll('.news-meta')].map(m => m.textContent), a.getAttribute('href'), a.getAttribute('rel')]);
  const asTold = (of: News['official']): string[][] => of.records.map(r => [r.title, [...r.names, r.office, ...(r.changed ? ['page changed'] : [])].join(' \u00b7 '), ...(r.refused ? [r.refused] : []), r.url, 'noopener noreferrer']);
  expect(shown().filter(([t]) => first.records.some(r => r.title === t))).toEqual(asTold(first));
  expect([...document.querySelectorAll('.credit')].map(c => c.textContent)).toEqual(expect.arrayContaining(first.credits.map(c => expect.stringContaining(c.text) as string)));
  fireEvent.click(button('View all of Official news'));
  await screen.findByText(all.records.at(-1)!.title);
  expect([asked.at(-1), shown()]).toEqual(['/api/news?tab=official', asTold(all)]);
  expect(document.querySelector('.news-note')!.textContent)
    .toBe('The last 7 days: 8 records, 4 articles, 3 refused (fact editor 1, standards editor 1, chief editor 1). Some titles aren’t shown: they may point at a person. 112 more notices aren’t here: minor, off topic, not in English, withdrawn, or worded for an AI.');
  cleanup(); open('/news', { '/api/news': { ...demo.demoNews('paper', 'official'), official: { ...all, week: null } } satisfies News }); // the newsroom is off
  await screen.findByText('Market calendar'); tap('Official');
  expect((await screen.findByText(/more notices aren’t here/)).textContent).toBe('Some titles aren’t shown: they may point at a person. 112 more notices aren’t here: minor, off topic, not in English, withdrawn, or worded for an AI.');
  expect(document.querySelectorAll('h2, .news-row, .feature')).toHaveLength(0);
});

test('Market news: with nothing left out it says nothing of it, a record without a safe address is no link, and there is none without its office', async () => {
  const n = demo.demoNews('paper'), [one] = n.official.records, odd = { ...one!, id: 'x', title: 'A record with an odd address', url: 'javascript:alert(1)' };
  open('/news', { '/api/news': { ...n, official: { ...n.official, records: [one!, odd] } } satisfies News });
  expect((await screen.findByText('A record with an odd address')).closest('a')).toBeNull();
  expect(screen.getByText(one!.title).closest('a')!.href).toBe(one!.url);
  expect(document.querySelector('.news-note')).toBeNull();
  expect(OfficialRecord.safeParse({ ...one!, office: '' }).success).toBe(false);
});

test('Market news: a line in place of a title looks like any other such line, whatever it is about, and says why once; with nothing but a number the section says that (INT-085)', async () => {
  const n = demo.demoNews('paper', 'official'), line = (id: string, names: string[]): OfficialRecord => ({ ...n.official.records.find(r => r.untitled)!, id, title: `The European Commission has published a notice ${id}.`, office: 'European Commission', url: 'https://ec.europa.eu/some-words-of-the-title', names });
  open('/news', { '/api/news': { ...n, official: { ...n.official, records: [line('a', []), line('b', ['KITE'])], kept_out: 1, week: null } } satisfies News }); await screen.findByText('Market calendar'); tap('Official');
  const a = (await screen.findByText(/a notice a\./)).closest('a')!, b = screen.getByText(/a notice b\./).closest('a')!;
  expect([a.className, a.getAttribute('style'), a.getAttribute('title'), a.getAttribute('aria-label')]).toEqual(['news-line', null, null, null]);
  expect(b.outerHTML.replace('notice b.', 'notice a.').replace(/<b class="[^"]*">KITE<\/b> \u00b7 /, '')).toBe(a.outerHTML);
  expect(document.body.textContent).not.toMatch(/some-words|important/i);
  expect(document.querySelector('.news-note')!.textContent).toBe('Some titles aren’t shown: they may point at a person. 1 more notice isn’t here: minor, off topic, not in English, withdrawn, or worded for an AI.');
  cleanup(); open('/news', { '/api/news': { ...n, official: { records: [], credits: [], kept_out: 3, week: null } } satisfies News }); await screen.findByText('Market calendar'); tap('Official');
  expect((await screen.findByText(/notices aren’t here/)).textContent).toMatch(/^3 notices aren’t here:/);
});

test("Market news: an outlet's place has its initials on a colour and no picture of it; a name's story without one has the name's mark, and the economy a sign for news", async () => {
  const n = demo.demoNews('paper'), e = n.edition!, [first, second] = e.yours;
  open('/news', { '/api/news': { ...n, edition: { lead: { ...e.lead!, image: null }, yours: [{ ...first!, kind: 'economy', image: null }, second!], subjects: [{ ...e.subjects.find(s => s.id === 'economy')!, next: [] }] }, outlets: n.outlets } satisfies News });
  await screen.findByText(first!.headline);
  const drawn = (): string[] => [...document.querySelectorAll('.picture:not(.news-outlets *)')].map(p => (p.querySelector('img') ? 'picture' : p.querySelector('.logo') ? 'mark' : p.querySelector('svg') ? 'news' : p.textContent || 'nothing'));
  expect(drawn()).toEqual(['mark', 'news', 'picture', 'QT']);
  fireEvent.error(document.querySelector('.picture img')!);
  expect(drawn()).toEqual(['mark', 'news', 'mark', 'QT']);
});

test('Market news: it says how old what it shows is, and nothing when all is of just now or somebody sent nothing', async () => {
  const n = demo.demoNews('paper'), yours = { lead: null, yours: n.edition!.yours, subjects: [] }, old = { at: '2026-12-28T18:12:00Z', state: 'old' } as const, outlets = (many: number): News['outlets'] => n.outlets.map((o, k) => (k < many ? { ...o, ...old } : o));
  const says = async (over: Partial<News>): Promise<string | null> => { cleanup(); open('/news', { '/api/news': { ...n, ...over, edition: yours } satisfies News }); await screen.findByText('Meridian adds two cloud regions'); return document.querySelector('.news-note')?.textContent ?? null; };
  const silent = { at: null, state: 'silent' } as const;
  for (const over of [{}, { outlets: [] }, { alpaca: silent }, { outlets: n.outlets.slice(3) }]) expect(await says(over)).toBeNull();
  expect(await says({ outlets: outlets(1) })).toBe('Tidewater Post: as of 18:12.');
  expect(await says({ outlets: outlets(1), alpaca: old })).toBe('Tidewater Post and Alpaca: as of 18:12.');
  expect(await says({ outlets: outlets(3) })).toBe('3 sources: as of 18:12.');
  expect(await says({ outlets: [], alpaca: silent })).toBe('These came with the evening run.');
  expect(await says({ outlets: [], alpaca: null })).toBe('These came with the evening run.');
  expect(await says({ waits: true })).toBe('As of 21:38: the evening run comes first.');
  expect(await says({ waits: true, outlets: outlets(1) })).toBe('As of 18:12: the evening run comes first.'); // the oldest speaks
  expect(await says({ waits: true, alpaca: null, outlets: [] })).toBe('These are from before: the evening run comes first.');
});

test('APP-305: a stock whose move of today is not known, and a story with no reading, say nothing of it; a reading of yesterday says how old it is', async () => {
  const n = demo.demoNews('paper'), [one, two] = n.edition!.yours, bare = (s: News['list'][number], over: object): News['list'][number] => ({ ...s, names: s.names.map(x => ({ ...x, change_bps: null })), ...over });
  const edition: News['edition'] = { lead: null, yours: [bare(one!, { reading: null }), bare(two!, { reading: { value: 11.6, at: '2026-12-27T20:00:00Z' } })], subjects: [{ id: 'tech', first: bare(one!, { id: 'again', source: null, outlet: null, published_at: null }), next: [], total: 1 }] };
  open('/news', { '/api/news': { ...n, edition, official: NO_RECORDS, credit: null } satisfies News });
  await screen.findByText(two!.headline);
  expect([...document.querySelectorAll('.news-row .news-words')].map(w => w.textContent)).toEqual([`MERI · 3h${one!.headline}`, `HELX · 5h${two!.headline}Pentad’s reading of HELX: +12, 1\u00a0day\u00a0ago`]);
  // And no mark with nothing after it.
  expect(document.querySelector('.block-first .news-meta')!.textContent).toBe('MERI');
  expect([document.querySelectorAll('.news-move').length, document.querySelector('.credit')]).toEqual([0, null]);
});

test('Market news: an article of our own opens inside the app, and what cannot be saved has no bookmark', async () => {
  const n = demo.demoNews('paper'), list = demo.demoNews('paper', 'names').list, own = { ...list[0]!, id: 'own', kind: 'article', source: 'Pentad', headline: 'What the filings say', url: null, page: '/asset/NOVA', saved: null } as const;
  open('/news', { '/api/news': { ...n, edition: { lead: null, yours: [own], subjects: [] } } satisfies News });
  expect((await screen.findByText('What the filings say')).closest('a')!.getAttribute('href')).toBe('/asset/NOVA');
  cleanup(); open('/news', { '/api/news': { ...n, tab: 'names', edition: null, list: [own, list[1]!] } satisfies News });
  fireEvent.click(await screen.findByRole('button', { name: 'Your stocks' })); await screen.findByText('What the filings say');
  expect(screen.getAllByRole('button', { name: /^Save: / })).toHaveLength(1);
});

test('APP-309: "From Pentad" has one article or three, each with its cover, what it is and when it came, and opens in the app; with none there is no block, no section and no word of it', async () => {
  const n = demo.demoNews('paper'), rows = (): (string | null)[][] => [...document.querySelectorAll('.artrow')].map(a => [a.querySelector('.artmeta')!.textContent, a.querySelector('b')!.textContent, a.getAttribute('href')]), heads = (): (string | null)[] => [...document.querySelectorAll('h2')].map(h => h.textContent).slice(0, 3);
  open('/news');
  await screen.findByText('From Pentad');
  expect(rows()).toEqual([['Official notice · Today, 14:38', 'CMA looks into the purchase of Ember Grid by Kite Energy', '/news/notice-kite-2026-12-28'], ['Morning briefing · Today, 07:41', expect.any(String), '/news/briefing-morning-2026-12-28'], ['The week · 26 Dec, 08:42', expect.any(String), '/news/week-2026-12-26']]);
  expect(document.querySelectorAll('.artrow svg.artcover')).toHaveLength(3);
  fireEvent.click(button('View all of Pentad'));
  await vi.waitFor(() => expect(rows()).toHaveLength(demo.demoArticles().length));
  expect([asked.at(-1), screen.getByRole('button', { name: 'Pentad' }).getAttribute('aria-pressed'), document.querySelector('h2')]).toEqual(['/api/news?tab=pentad', 'true', null]);
  cleanup(); open('/news', { '/api/news': { ...n, pentad: n.pentad.slice(0, 1), edition: { ...n.edition!, yours: [] } } satisfies News });
  await screen.findByText('From Pentad');
  expect([rows().length, heads()]).toEqual([1, ['From Pentad', 'Official news', 'Markets']]);
  cleanup(); open('/news', { '/api/news': { ...n, pentad: [], official: { records: [], credits: [], kept_out: null, week: null }, sections: ['names', 'crypto'] } satisfies News });
  await screen.findByText('By outlet');
  expect([rows(), heads(), screen.getByRole('group', { name: 'Section' }).textContent]).toEqual([[], ['Your stocks', 'Markets', 'Economy'], 'AllYour stocksCryptoSaved']);
  expect([...document.querySelectorAll('button, h2, a, p')].filter(e => !e.closest('.topbar, header') && /pentad(?!’s reading)|article/i.test(e.textContent))).toEqual([]);
});

test('APP-309: a stock that an article names has it in its news, marked and opened in the app', async () => {
  open('/asset/KITE', { '/api/assets/KITE': demo.demoAsset('paper', 'KITE')! });
  const row = (await screen.findByText('CMA looks into the purchase of Ember Grid by Kite Energy')).closest('a')!;
  expect([row.getAttribute('href'), row.textContent]).toEqual(['/news/notice-kite-2026-12-28', 'CMA looks into the purchase of Ember Grid by Kite Energy28 Dec · Pentad']);
});

test('Market news: the bookmark saves and unsaves, and shows what was stored', async () => {
  let up = false;
  open('/news', {}, (m, p) => (up ? mark(m, p) : answer({ error: { code: 'x', message: 'Not saved.' } }, 500)));
  await screen.findByText('Meridian adds two cloud regions');
  const save = button(/^Save: /);
  fireEvent.click(save);
  await screen.findByText('Not saved.');
  expect(save.getAttribute('aria-pressed')).toBe('false');
  up = true;
  fireEvent.click(save);
  await vi.waitFor(() => expect(save.getAttribute('aria-pressed')).toBe('true'));
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  fireEvent.click(save);
  await vi.waitFor(() => expect(save.getAttribute('aria-pressed')).toBe('false'));
  expect(sent).toEqual(['POST /api/news/news_demo_0/save', 'POST /api/news/news_demo_0/save', 'DELETE /api/news/news_demo_0/save']);
});

test('Market news: only an https address ever becomes a link out, whatever the answer says', async () => {
  const n = demo.demoNews('paper'), none = { lead: null, yours: [] };
  const urls = ['https://example.com/a', 'http://example.com/a', 'javascript:alert(1)', 'data:text/html,x', '//example.com', 'HTTPS://example.com/b'];
  open('/news', { '/api/news': { ...n, official: NO_RECORDS, edition: { ...none, subjects: urls.map((url, k) => ({ id: 'markets' as const, first: { ...n.edition!.yours[0]!, id: `u${k}`, headline: `story ${k}`, url }, next: [], total: 1 })).slice(0, 1).map(s => ({ ...s, next: urls.slice(1).map((url, k) => ({ ...s.first, id: `n${k}`, headline: `story ${k + 1}`, url })) })) } } satisfies News });
  await screen.findByText('story 0');
  const out = [...document.querySelectorAll<HTMLAnchorElement>('.news-block > a')].map(a => [a.target, a.rel, a.getAttribute('href')]);
  const inside = ['', '', '/portfolio/MERI'];
  expect(out).toEqual([['_blank', 'noopener noreferrer', urls[0]], inside, inside, inside, inside, ['_blank', 'noopener noreferrer', urls[5]]]);
});

test('Calendar: the day chosen and the next with events, the filters, the weeks and the months', async () => {
  open('/calendar');
  await screen.findByText('US inflation');
  const days = (): string[] => [...document.querySelectorAll('section h2')].map(h => h.textContent);
  expect(days()).toEqual(['Tuesday, 12 Jan', 'Wednesday, 13 Jan']);
  expect(screen.getAllByText('UK time')).toHaveLength(1); // over the first day, for all of them
  expect([href(/Meridian Cloud/), href(/Novaline Systems/), href(/1 reminder set/), href('Market news')]).toEqual(['/portfolio/MERI', '/asset/NOVA', '/notifications', '/news']);
  tap(/^Thu 14 Jan, 1 event$/);
  expect(days()).toEqual(['Thursday, 14 Jan']);
  has('US retail sales');
  tap(/^Fri 15 Jan$/);
  has('Nothing scheduled.');
  tap(/^Tue 12 Jan/);
  tap('Earnings');
  expect(document.querySelectorAll('.ev-row')).toHaveLength(1);
  tap('All events');
  tap('Week after');
  await screen.findByText('Nothing scheduled this week.');
  expect(asked.at(-1)).toBe('/api/calendar?week=2027-01-18');
  tap('Week before');
  await screen.findByText('US inflation');
  fireEvent.change(screen.getByRole('combobox', { name: 'Month' }), { target: { value: '2027-03' } });
  await vi.waitFor(() => expect(asked.at(-1)).toBe('/api/calendar?week=2027-03-01'));
});

test('Calendar: an event is at its London time, in summer too', async () => {
  const c = demo.demoCalendar('paper');
  open('/calendar', { '/api/calendar': { ...c, selected: '2026-07-01', days: c.days.map((d, k) => ({ date: `2026-${k < 2 ? '06' : '07'}-${k < 2 ? 29 + k : `0${k - 1}`}`, events: k === 2 ? [{ ...c.days[1]!.events[0]!, at: '2026-07-01T12:30:00Z' }, { ...c.days[1]!.events[1]!, at: null }] : [] })) } satisfies Calendar });
  await screen.findByText('13:30');
  has('Wednesday, 1 Jul', 'July 2026', 'Day');
});

test('Calendar: FRED\u2019s notice is at the foot when the answer brings it, and only then (DAT-042)', async () => {
  const c = demo.demoCalendar('paper');
  for (const [credit, shown] of [[FRED, 1], [null, 0]] as const) {
    open('/calendar', { '/api/calendar': { ...c, credit } satisfies Calendar });
    await screen.findByText('US inflation');
    expect(screen.queryAllByRole('link', { name: FRED.text })).toHaveLength(shown);
    cleanup();
  }
});

test('Calendar: a bell sets and clears its reminder, and the count follows', async () => {
  open('/calendar', {}, mark);
  await screen.findByText('1 reminder set');
  const set = (name: string): string | null => button(`Remind me: ${name}`).getAttribute('aria-pressed');
  expect([set('US inflation'), set('Meridian Cloud')]).toEqual(['false', 'true']);
  tap('Remind me: US inflation');
  await screen.findByText('2 reminders set');
  expect(set('US inflation')).toBe('true');
  await vi.waitFor(() => expect(button('Remind me: Meridian Cloud').disabled).toBe(false));
  tap('Remind me: Meridian Cloud');
  await screen.findByText('1 reminder set');
  await vi.waitFor(() => expect(button('Remind me: US inflation').disabled).toBe(false));
  tap('Remind me: US inflation');
  await screen.findByText('No reminders set');
  expect([set('US inflation'), set('Meridian Cloud')]).toEqual(['false', 'false']);
  expect(sent.map(s => s.split(' ')[0])).toEqual(['POST', 'DELETE', 'DELETE']);
});

test('Notifications: each row opens what it is about, grouped by London day, and filtered', async () => {
  open('/notifications');
  await screen.findByText('NOVA crossed $410');
  expect([/Proposal ready/, /Research complete/, /NOVA crossed/, /KITE order filled/, /ORBT proposal blocked/, 'Alert settings'].map(href)).toEqual(['/proposals', '/runs/latest', '/asset/NOVA', '/orders', '/proposals/prop_demo_orbt/risk', '/agents#alerts']);
  has('Today', 'Earlier', '19:16', '23 Dec', 'Buy NOVA · 4% of portfolio');
  expect(screen.getAllByRole('img', { name: 'Unread' })).toHaveLength(2);
  for (const [chip, titles] of [['Trades', ['Proposal ready', 'KITE order filled', 'ORBT proposal blocked']], ['Research', ['Research complete']], ['Alerts', ['NOVA crossed $410']]] as const) {
    tap(chip);
    expect([...document.querySelectorAll('.nt-title')].map(e => e.textContent), chip).toEqual(titles);
  }
  expect(screen.queryByText('Earlier')).toBeNull();
  tap('All');
  expect(document.querySelectorAll('.nt-title')).toHaveLength(5);
});

test('Notifications: a day is London\'s, not UTC\'s', async () => {
  const n = demo.demoNotifications('paper');
  open('/notifications', { '/api/notifications': { ...n, as_of: '2026-07-01T23:30:00Z', items: [{ ...n.items[0]!, at: '2026-07-01T23:05:00Z' }, { ...n.items[1]!, at: '2026-07-01T22:55:00Z' }] } satisfies Notifications });
  await screen.findByText('00:05');
  has('Earlier', '1 Jul');
});

test('Notifications: Mark all read clears the dots only when it was stored', async () => {
  let up = false;
  open('/notifications', {}, () => (up ? answer(demo.demoReadAll('paper')) : answer({ error: { code: 'x', message: 'Not marked.' } }, 500)));
  await screen.findByText('NOVA crossed $410');
  tap('Mark all read');
  await screen.findByText('Not marked.');
  expect(screen.getAllByRole('img', { name: 'Unread' })).toHaveLength(2);
  up = true;
  tap('Mark all read');
  await vi.waitFor(() => expect(screen.queryByRole('img', { name: 'Unread' })).toBeNull());
  expect(screen.queryByRole('button', { name: 'Mark all read' })).toBeNull();
  expect(sent).toEqual(['POST /api/notifications/read', 'POST /api/notifications/read']);
});
