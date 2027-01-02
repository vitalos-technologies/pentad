// Screens 68 to 75 and what leads to them: the Intelligence Engine in the app (docs/36-intelligence.md, APP-296 to APP-302).
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import type { AssetIntelligence, IntelAlerts, IntelFindings, Intelligence, IntelScorecard, IntelSources } from '@pentad/shared/schemas';
import * as demo from '@pentad/shared/demo';
import { grouped } from '@pentad/core/format';
import { App } from '../src/app.tsx';
import { intelPath, intelReportPath, partOf, routeFor } from '../src/routes.ts';
import { LATER, SCREENS } from './screens.ts';

const name = demo.demoAssetIntelligence('paper', 'NOVA')!, front = demo.demoIntelligence('paper');
let sent: [string, string | undefined][] = [];
/** Opens an address with the sample behind every route, or with other answers for some. */
const open = (path: string, over: Record<string, object> = {}): void => {
  sent = [];
  const all: Record<string, object | undefined> = { ...Object.fromEntries([...SCREENS, ...LATER].map(s => [s.api, s.answer])), ...over };
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    sent.push([url as string, init?.body as string | undefined]);
    const body = all[url as string];
    return new Response(JSON.stringify(body ?? { error: { code: 'not_found', message: 'x' } }), { status: body ? 200 : 404 });
  });
  window.history.replaceState(null, '', path);
  render(<App />);
};
const tap = (label: string | RegExp): void => { fireEvent.click(screen.getByRole('button', { name: label })); };
const texts = (selector: string, within_: ParentNode = document): string[] => [...within_.querySelectorAll(selector)].map(e => e.textContent);
beforeEach(() => { sent = []; });

test('the addresses: a coin stands whole in one, and the engine\'s own pages are no names', () => {
  expect([routeFor('/intelligence/NOVA')?.id, routeFor('/intelligence/sectors')?.id, routeFor('/intelligence/crypto')?.id, routeFor(intelReportPath('a-1'))?.id]).toEqual(['69-name-intelligence', '70-intel-sectors', '71-intel-crypto', '75-intel-report']);
  for (const path of [intelPath('BTC/USD'), '/intelligence/BTC/USD']) expect([partOf(path), routeFor(path)?.id]).toEqual(['BTC/USD', '69-name-intelligence']);
});

test('a reading without enough evidence says so and why, and is never a zero (INT-031)', async () => {
  const volt = demo.demoAssetIntelligence('paper', 'VOLT')!;
  open('/intelligence/VOLT', { '/api/intelligence/assets/VOLT': volt });
  await screen.findByText('Overall reading');
  const missing = volt.readings.filter(r => r.reading !== 'overall' && r.reading !== 'confidence' && r.value === null && r.level === null);
  expect(missing.length).toBeGreaterThan(2);
  for (const r of missing) expect(document.querySelector('main')!.textContent).toContain(r.why);
  expect(texts('.rds .none').length).toBe(missing.length);
  for (const row of document.querySelectorAll('.rds li:has(.none)')) expect(row.textContent).not.toMatch(/\b0\b|Neutral|Stable/);
  expect(screen.getByText('No report yet.')).toBeTruthy();
});

test('a statement says its kind, and opens what it rests on', async () => {
  open('/intelligence/NOVA');
  const said = await screen.findByText(name.report!.changed[0]!.text), row = said.closest('button')!;
  expect(row.textContent).toContain('Fact');
  expect(row.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText(name.report!.changed[0]!.items[0]!.source)).toBeNull();
  fireEvent.click(row);
  expect(texts('.rests li .sub')).toEqual(name.report!.changed[0]!.items.map(i => i.source));
  // Every part that was written can be reached, and none that wasn't has a heading.
  tap(/more parts of the report$/);
  expect(texts('.folds .fold-t')).toHaveLength(['changed', 'bull', 'bear', 'risks', 'ahead', 'portfolio', 'matters', 'reaction', 'against', 'watch', 'gaps'].filter(k => name.report![k as 'bull'].length > 0).length);
});

test('a reading opens to its parts, how it moved and how old its evidence is', async () => {
  open('/intelligence/NOVA');
  await screen.findByText('Overall reading');
  const news = name.readings.find(r => r.reading === 'news')!, row = [...document.querySelectorAll('.rds li')].find(li => li.textContent.includes('News sentiment'))!;
  fireEvent.click(row.querySelector('button')!);
  expect(texts('dt', row)).toEqual(['In three days', ...news.parts.map(p => p.label)]);
  expect(row.textContent).toContain('Newest evidence:');
});

test('a chart says any day in words, and a day without a value is not known (APP-296)', async () => {
  const gap = { ...name, history: name.history.map((h, k) => (k === 15 ? { ...h, overall: null, news: null, stories: null } : h)) } satisfies AssetIntelligence;
  open('/intelligence/NOVA', { '/api/intelligence/assets/NOVA': gap });
  const [readings, stories] = await screen.findAllByRole('slider', { name: 'Day' });
  expect(readings!.getAttribute('aria-valuetext')).toMatch(/^28 Dec: Overall \+55, News \+64$/);
  fireEvent.change(readings!, { target: { value: '15' } });
  expect(readings!.getAttribute('aria-valuetext')).toMatch(/: Overall No reading, News No reading$/);
  fireEvent.change(stories!, { target: { value: '15' } });
  expect(stories!.getAttribute('aria-valuetext')).toMatch(/: Not known stories, usually \d+$/);
  // The line stops at the gap and goes on after it.
  expect(readings!.closest('figure')!.querySelectorAll('.se.lime > path')).toHaveLength(2);
});

test('Benzinga\'s articles are counted, with what is usual, what the headlines tell and up to when they were read (INT-062)', async () => {
  const section = async (articles: AssetIntelligence['articles']): Promise<string[]> => {
    cleanup();
    open('/intelligence/NOVA', { '/api/intelligence/assets/NOVA': { ...name, articles } });
    const heading = (await screen.findByRole('heading', { name: 'Benzinga, through Alpaca' })).parentElement!, body = heading.nextElementSibling!;
    expect(body.nextElementSibling!.textContent.trim()).toBe('No AI reads them');
    return body.matches('dl') ? [...body.children].map(r => texts('dt, dd', r).join(': ')) : [body.textContent];
  };
  const known = { day: 2, three_days: 4, since: null, until: '2026-12-28T21:16:00.000Z', usual: 1, newest_at: '2026-12-28T18:42:00.000Z', events: ['guidance_up', 'contract'] } satisfies AssetIntelligence['articles'];
  expect(await section(known)).toEqual(['Articles, 24 hours: 2', 'Articles, 3 days: 4', 'Usual day: 1', 'Newest: Today, 18:42', 'In the headlines: Forecast raised, Contract', 'Read up to: Today, 21:16']);
  tap('About: No AI reads them');
  expect(screen.getByText(/No reading counts them, and this count changes nothing that Pentad decides/)).toBeTruthy();
  // A quiet day is a 0. What isn't known is said in words, and how far back it reaches where that is less than three days.
  expect(await section({ ...known, day: 0, three_days: 0, usual: 0, newest_at: null, events: [] })).toEqual(['Articles, 24 hours: 0', 'Articles, 3 days: 0', 'Usual day: 0', 'Read up to: Today, 21:16']);
  expect(await section({ ...known, day: null, three_days: 1, since: '2026-12-27T20:16:00.000Z', usual: null, events: [] })).toEqual(['Articles, 24 hours: Not known', 'Since 27 Dec, 20:16: 1', 'Usual day: Not known yet', 'Newest: Today, 18:42', 'Read up to: Today, 21:16']);
  const none = { day: null, three_days: null, since: null, usual: null, newest_at: null, events: [] };
  expect(await section({ ...none, until: '2026-12-26T21:16:00.000Z' })).toEqual(['No news stored since 26 Dec, 21:16.']);
  expect(await section({ ...none, until: null })).toEqual(['No news stored yet.']);
});

test('connected names are marked as inferred, and insider trades that a plan set as planned', async () => {
  open('/intelligence/NOVA');
  await screen.findByText('Connected stocks');
  expect(screen.getByText('Inferred')).toBeTruthy();
  expect(name.insiders.some(i => i.planned)).toBe(true);
  expect(texts('main .row').filter(t => t.includes('Planned'))).toHaveLength(name.insiders.filter(i => i.planned).length);
});

test('the front page: the brief opens and closes, and three findings stand there with the way to all', async () => {
  open('/intelligence');
  await screen.findByText('Today\u2019s brief');
  expect(screen.queryByText('Bull case')).toBeNull();
  tap('More');
  expect(screen.getByText('What changed')).toBeTruthy();
  tap('Less');
  expect(screen.queryByText('What changed')).toBeNull();
  expect(texts('.fnd')).toHaveLength(6);
  expect(screen.getByRole('link', { name: 'All 4 opportunities' }).getAttribute('href')).toBe('/intelligence/findings?show=opportunities');
});

test('the feed goes on a page at a time, from where the last one ended', async () => {
  const more = `/api/intelligence/feed?before=${encodeURIComponent(front.next!)}`, page = demo.demoIntelFeed('paper', front.next!);
  open('/intelligence', { [more]: page });
  await screen.findByText('Feed');
  expect(texts('.fd')).toHaveLength(front.feed.length);
  tap('Show older');
  await waitFor(() => expect(texts('.fd')).toHaveLength(front.feed.length + page.items.length));
  expect(sent.map(s => s[0])).toContain(more);
  expect(new Set([...front.feed, ...page.items].map(f => f.id)).size).toBe(front.feed.length + page.items.length);
});

test('an engine that is off says so; one whose sources are all down says that, and one that is down or off is counted', async () => {
  const states = [
    [{ sources_ok: 0, sources: 8, sources_off: 8, last_at: null }, 'Off. Nothing is being read.', 'dot '], [{ sources_ok: 0, sources: 8, sources_off: 1, last_at: null }, 'No source answers.', 'dot none'],
    [{ sources_ok: 7, sources: 8, sources_off: 1 }, /^7 of 8 sources working/, 'dot some'], [{ sources_ok: 8, sources: 8, sources_off: 0 }, /^8 of 8 sources working/, 'dot ok'],
  ] as const;
  for (const [state, text, dot] of states) {
    open('/intelligence', { '/api/intelligence': { ...front, state: { ...front.state, ...state } } satisfies Intelligence });
    const line = await screen.findByText(text);
    expect([line.previousElementSibling!.className, line.closest('a')!.getAttribute('href')]).toEqual([dot, '/intelligence/sources']);
    cleanup();
  }
});

test('that nothing is open, or held, is said only when somebody looked and knows', async () => {
  const none = { risks: [], opportunities: [] }, found = demo.demoIntelFindings('paper'), said = (): string[] => texts('main .plain').filter(t => /^No open|^Not known|^You hold/.test(t));
  for (const [looked_at, words] of [[front.state.looked_at, ['No open risk.', 'No open opportunity.']], [null, ['Not known yet.', 'Not known yet.']]] as const) {
    open('/intelligence', { '/api/intelligence': { ...front, ...none, state: { ...front.state, looked_at } } satisfies Intelligence });
    await screen.findByText('Feed');
    expect(said()).toEqual(words);
    cleanup();
    open('/intelligence/findings', { '/api/intelligence/findings': { ...found, ...none, looked_at, exposure: looked_at === null ? null : [] } satisfies IntelFindings });
    await screen.findByText(words[0]);
    tap('Opportunities');
    expect(said()).toEqual([words[1]]);
    tap('Your holdings');
    expect(said()).toEqual([looked_at === null ? 'Not known yet.' : 'You hold nothing.']);
    cleanup();
  }
});

test('a part that is off says so: the analyst, the comparison of two portfolios, and a source of the evening run', async () => {
  for (const [analyst, text] of [[true, 'No report yet.'], [false, 'No report: the AI analyst is off.']] as const) {
    open('/intelligence/NOVA', { '/api/intelligence/assets/NOVA': { ...name, analyst, report: null } satisfies AssetIntelligence });
    expect(await screen.findByText(text)).toBeTruthy();
    cleanup();
  }
  open('/intelligence/scorecard', { '/api/intelligence/scorecard': { ...demo.demoIntelScorecard('paper'), runs: false, days: 0, began_on: null, a: null, b: null, line: [], differ: [] } satisfies IntelScorecard });
  expect(await screen.findByText('No comparison is running.')).toBeTruthy();
  expect(document.querySelector('main')!.textContent).not.toMatch(/same portfolio|same money|Phase 4/);
  expect(screen.getByText('How often each was right')).toBeTruthy();
  cleanup();
  open('/intelligence/sources');
  fireEvent.click(await screen.findByRole('button', { name: /^Alpaca/ }));
  expect(texts('.fold-in .src').join()).toMatch(/Read by.*The evening run/);
  expect(texts('.fold-in .src').join()).not.toMatch(/None yet|Good answers/);
});

test('APP-299: Sources says of each of the News page\'s own sources when it last answered, or what it did instead', async () => {
  const s = demo.demoIntelSources('paper'), [one, two, three, four, five] = s.headlines as [typeof s.headlines[0], typeof s.headlines[0], typeof s.headlines[0], typeof s.headlines[0], typeof s.headlines[0]];
  // One that answered before and was asked again in vain says what it did the last time.
  open('/intelligence/sources', { '/api/intelligence/sources': { ...s, headlines: [one, { ...two, state: 'refused' }, { ...three, state: 'unreadable', at: null }, { ...four, state: 'silent' }, { ...five, state: 'not_asked', at: null }] } satisfies IntelSources });
  await screen.findByText('On the News page');
  expect(texts('.kv .kv-row').slice(0, 5)).toEqual(['Alpaca21:38 UK', 'Tidewater PostRefused', 'Lantern BusinessSent no news', 'Quayside TimesNo answer', 'Northfold NewsNot asked yet']);
  cleanup();
  open('/intelligence/sources', { '/api/intelligence/sources': { ...s, headlines: [] } satisfies IntelSources });
  await screen.findByText('AI today');
  expect(screen.queryByText('On the News page')).toBeNull();
});

test('risks, opportunities and holdings are three tabs; the address names the first; a finding opens to what speaks against it and what ends it (INT-033)', async () => {
  const all = demo.demoIntelFindings('paper'), o = all.opportunities[0]!;
  open('/intelligence/findings?show=opportunities');
  const card = await screen.findByRole('article', { name: `Opportunity: ${o.symbol!}` });
  expect(screen.getByRole('button', { name: 'Opportunities' }).getAttribute('aria-pressed')).toBe('true');
  expect(card.textContent).not.toContain(o.ends);
  fireEvent.click(within(card).getAllByRole('button')[0]!);
  for (const t of [...o.triggers, ...o.against, o.ends]) expect(card.textContent).toContain(t);
  tap('Your holdings');
  expect(all.exposure!.map(h => screen.getByRole('region', { name: h.symbol }).querySelector('a')!.getAttribute('href'))).toEqual(all.exposure!.map(h => intelPath(h.symbol)));
  tap('Risks');
  expect(screen.getAllByRole('article')).toHaveLength(all.risks.length);
});

test('the mood is one figure for all coins together, with its maker right under it (INT-012)', async () => {
  const { mood, credits } = demo.demoIntelCrypto('paper');
  open('/intelligence/crypto');
  const heading = await screen.findByText('Mood of the whole market'), main = document.querySelector('main')!.textContent;
  expect(heading.closest('.card')!.textContent).toContain(String(mood!.value));
  expect(main.indexOf(credits[0]!.text)).toBeGreaterThan(main.indexOf('Mood of the whole market'));
  expect(main.indexOf(credits[0]!.text)).toBeLessThan(main.indexOf('All coins'));
});

test('two portfolios over few days say that so few prove nothing; over enough days they don\'t (INT-051)', async () => {
  const s = demo.demoIntelScorecard('paper');
  open('/intelligence/scorecard');
  expect(await screen.findByText(`${s.days} days: too few to say anything.`)).toBeTruthy();
  expect(screen.getAllByText('Too few').length).toBeGreaterThan(0);
  cleanup();
  open('/intelligence/scorecard', { '/api/intelligence/scorecard': { ...s, days: 60 } satisfies IntelScorecard });
  await screen.findByText('Winners');
  expect(screen.queryByText(/too few to say/)).toBeNull();
});

test('an earlier report has everything open; one that isn\'t there says so', async () => {
  const id = name.earlier[0]!.id;
  open(intelReportPath(id));
  await screen.findByText('What changed');
  expect(texts('.fold')).toHaveLength(texts('.fold-in').length);
  cleanup();
  open(intelReportPath('no-such-report'));
  expect(await screen.findByText(/^There is no such report/)).toBeTruthy();
});

test('Settings opens its alerts in place and asks for them only then; each change is one kind, whole (INT-061)', async () => {
  const alerts = demo.demoIntelAlerts('paper'), first = alerts.kinds[0]!;
  open('/settings', { '/api/intelligence/alerts': alerts });
  const row = await screen.findByRole('button', { name: /Intelligence alerts/ });
  expect(sent.map(s => s[0])).not.toContain('/api/intelligence/alerts');
  fireEvent.click(row);
  const all = await waitFor(() => { const s = [...document.querySelectorAll('.ia [role=switch]')]; expect(s).toHaveLength(alerts.kinds.length); return s; });
  fireEvent.click(all[0]!);
  await waitFor(() => expect(sent.at(-1)![1]).toBeDefined());
  expect(JSON.parse(sent.at(-1)![1]!)).toEqual({ ...first, on: !first.on });
});

test('while no alert is sent, the settings say so and can still be made (INT-061)', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  for (const sending of [true, false]) {
    open('/settings#intelligence', { '/api/intelligence/alerts': { ...demo.demoIntelAlerts('paper'), sending } satisfies IntelAlerts });
    expect((await screen.findByRole('switch', { name: 'Quiet hours' })).hasAttribute('disabled')).toBe(false);
    expect(screen.queryByText('None is sent yet. Your choices are kept.') === null).toBe(sending);
    cleanup();
  }
});

test('the front page leads straight to its alerts, and they can be turned to quiet hours', async () => {
  const alerts = { ...demo.demoIntelAlerts('paper'), quiet: null } satisfies IntelAlerts;
  const scrolled = Element.prototype.scrollIntoView = vi.fn();
  open('/settings#intelligence', { '/api/intelligence/alerts': alerts });
  fireEvent.click(await screen.findByRole('switch', { name: 'Quiet hours' }));
  expect(scrolled).toHaveBeenCalled();
  await waitFor(() => expect(sent.at(-1)![1]).toBe(JSON.stringify({ quiet: { begins: '22:00', ends: '07:00' } })));
});

test('the stock page and a proposal lead to the name\'s intelligence', async () => {
  open('/asset/NOVA');
  await screen.findByText('$412.60');
  expect([...document.querySelectorAll('a[href="/intelligence/NOVA"]')].map(a => a.textContent.trim()).at(-1)).toBe('Intelligence');
  cleanup();
  open('/proposals');
  await screen.findByText('$414.00');
  expect(document.querySelector('a[href="/intelligence/NOVA"]')).toBeTruthy();
});

test('large counts are read in groups of three', () => {
  expect(['0', '999', '1481', '1234567.891', '-12000'].map(grouped)).toEqual(['0', '999', '1,481', '1,234,567.891', '-12,000']);
});
