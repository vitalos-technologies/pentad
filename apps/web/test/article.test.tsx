// Screen 77, an article of Pentad's own (APP-309).
import { render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { demoArticle, demoArticles } from '@pentad/shared/demo';
import { NewsArticle } from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { Cover } from '../src/components/cover.tsx';

const CPI = 'economy-us-cpi-2026-12-16', of = (id: string): NewsArticle => demoArticle('paper', id)!;
const open = async (a: object, id: string): Promise<HTMLElement> => {
  vi.mocked(fetch).mockImplementation(async url => (url === `/api/articles/${id}` ? new Response(JSON.stringify(a)) : new Response('{}', { status: 404 })));
  window.history.replaceState(null, '', `/news/${id}`);
  render(<App />);
  await screen.findByRole('heading', { level: 1 });
  return screen.getByRole('article');
};
beforeEach(() => { document.body.innerHTML = ''; });

test('APP-309: every article of the sample is one the app can show, and says that it is a sample', async () => {
  for (const { id } of demoArticles()) expect(NewsArticle.safeParse(of(id)).error).toBeUndefined();
  expect(within(await open(of(CPI), CPI)).getByText('Sample data')).toBeDefined();
});
test('APP-309: the text, the figures of its graphics as text, its sources with links, and how it was made', async () => {
  const a = of(CPI), page = within(await open(a, CPI));
  for (const p of a.paragraphs) expect(page.getByText(p)).toBeDefined();
  const [big, bars] = page.getAllByRole('figure');
  expect(big!.textContent).toContain('2.9%November 2026, over 12 months');
  expect(within(bars!).getAllByRole('listitem').map(l => l.textContent)).toEqual((a.graphics[1] as Extract<NewsArticle['graphics'][number], { is: 'bars' }>).rows.map(r => `${r.label}${r.text}`));
  expect(page.getByRole('link', { name: 'US inflation' }).getAttribute('href')).toBe('https://www.bls.gov/');
  expect(page.getByText('Written by AI from 2 sources. Checked by code and two AI editors.')).toBeDefined();
  expect(page.getAllByRole('link').filter(l => l.getAttribute('href')!.startsWith('/news/')).length).toBe(5);
});
test('APP-309: a table says which way each figure went, and a name leads to its page', async () => {
  expect(within(await open(of('briefing-morning-2026-12-28'), 'briefing-morning-2026-12-28')).getAllByRole('row')[1]!.textContent?.replace(/\s/g, '')).toBe('2-year3.96%4.00%up');
  document.body.innerHTML = '';
  expect(within(await open(of('notice-kite-2026-12-28'), 'notice-kite-2026-12-28')).getByRole('link', { name: /KITE/ }).getAttribute('href')).toBe('/asset/KITE');
});
test('APP-309: a figure revised since stands right under the headline, and the text stays', async () => {
  const text = 'Since revised: inflation in November 2026 from 2.9% to 2.8%, 14 January', page = within(await open({ ...of(CPI), revised: [{ text, at: '2027-01-14T05:37:00Z' }] }, CPI));
  expect(screen.getByRole('heading', { level: 1 }).nextElementSibling).toBe(page.getByText(text));
  expect([page.getByText(of(CPI).standfirst), page.getByText(of(CPI).paragraphs[0]!)]).toHaveLength(2);
  expect(page.queryByText('Correction')).toBeNull();
});
test('APP-309: a withdrawn article has the reason in place of its text, and keeps its sources', async () => {
  const why = 'The Bureau of Labor Statistics has changed its figure.', page = within(await open({ ...of(CPI), standfirst: '', paragraphs: [], graphics: [], withdrawn: { text: why, at: '2026-12-22T14:10:00Z' } }, CPI));
  expect([page.getByText('Withdrawn'), page.getByText(why), page.getByRole('link', { name: 'US inflation' })].length).toBe(3);
  expect([page.queryByRole('figure'), page.queryByText(of(CPI).standfirst)]).toEqual([null, null]);
});
test('APP-309: a stranger\'s words stay text, and a link that is not https is none', async () => {
  const a = of(CPI), page = within(await open({ ...a, paragraphs: ['<b>Bold</b> [a link](https://x.test)'], graphics: [], sources: [{ ...a.sources[0]!, url: 'javascript:alert(1)' }] }, CPI));
  expect(page.getByText('<b>Bold</b> [a link](https://x.test)')).toBeDefined();
  expect(page.queryByRole('link', { name: 'US inflation' })).toBeNull();
});
test('APP-309: the cover is the same wherever the article stands, another for another one, and in none of the colours that say plus, minus or tap', () => {
  const drawn = (kind: NewsArticle['kind'], seed: string): string => render(<Cover cover={{ kind, seed }} />).container.innerHTML;
  for (const kind of ['economy', 'ahead', 'briefing', 'week', 'notice', 'press'] as const) {
    expect(drawn(kind, 'a')).toBe(drawn(kind, 'a'));
    expect(drawn(kind, 'a')).not.toBe(drawn(kind, 'b'));
    expect(drawn(kind, 'a')).not.toMatch(/lime|mint|coral|NaN/);
  }
});
