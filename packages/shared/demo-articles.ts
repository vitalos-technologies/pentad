// The newsroom's sample articles (APP-309). Every figure, firm and notice in them is invented.
import { envelope, named, type Mode } from './demo-common.ts';
import type { ArticleCard, ArticleKind, NewsArticle } from './schemas/index.ts';

type Made = Omit<NewsArticle, 'as_of' | 'mode' | 'sample' | 'more' | 'path' | 'cover' | 'source' | 'names' | 'withdrawn' | 'revised' | 'notes' | 'credits'> & { names: string[]; notes?: NewsArticle['notes'] };
const from = (name: string, what: string, host: string, at: string): NewsArticle['sources'][number] => ({ name, what, url: `https://${host}/`, at });
const BLS = (what: string, at: string): NewsArticle['sources'][number] => from('Bureau of Labor Statistics', what, 'www.bls.gov', at), TREASURY = (at: string): NewsArticle['sources'][number] => from('US Treasury', 'Treasury yields by day', 'home.treasury.gov', at);
const FED = from('Federal Reserve', 'Its calendar', 'www.federalreserve.gov', '2026-12-28T05:05:00Z'), LATE = '2026-12-28T05:10:00Z';
const month = (label: string, value: number): { label: string; value: number; text: string } => ({ label, value, text: `${value.toFixed(1)}%` });

const ARTICLES: readonly Made[] = [
  {
    id: 'briefing-morning-2026-12-28', kind: 'briefing', names: [], published_at: '2026-12-28T07:41:00Z',
    title: 'US 10-year yield rises to 4.42% as the last week of the year begins', standfirst: 'The next interest rate decision of the Federal Reserve is due on 27 January.',
    paragraphs: [
      'The 10-year Treasury yield was 4.42% on Thursday 24 December, up from 4.37% the day before and 4.33% a week earlier. The yield is what the US government pays a year to borrow for that time.',
      'The 2-year yield rose by 0.04 percentage points to 4.00%, and the 30-year yield rose from 4.83% to 4.87%. The gap between the 2-year and the 10-year yield was 0.42 percentage points.',
      'US inflation was 2.9% in November 2026, and unemployment was 4.2% in the same month.',
      "The Federal Reserve's next interest rate decision is due on Wednesday 27 January 2027 at 19:00 UK time.",
    ],
    graphics: [{ is: 'pair', after: 1, title: 'Treasury yields', source: 'US Treasury', before: '23 Dec', now: '24 Dec', rows: [{ label: '2-year', before: '3.96%', now: '4.00%', way: 'up' }, { label: '10-year', before: '4.37%', now: '4.42%', way: 'up' }, { label: '30-year', before: '4.83%', now: '4.87%', way: 'up' }] }],
    sources: [TREASURY(LATE), BLS('US inflation and unemployment', '2026-12-16T05:07:00Z'), FED],
  },
  {
    id: 'notice-kite-2026-12-28', kind: 'notice', names: ['KITE'], published_at: '2026-12-28T14:38:00Z',
    title: 'CMA looks into the purchase of Ember Grid by Kite Energy', standfirst: 'The Competition and Markets Authority asks who has a view on it by 15 January.',
    paragraphs: [
      'The Competition and Markets Authority said that it is investigating the planned purchase of Ember Grid by Kite Energy.',
      'The CMA invited comments until 15 January 2027. It said that both firms sell batteries for power grids in the UK.',
    ],
    graphics: [], sources: [from('Competition and Markets Authority', 'Kite Energy / Ember Grid merger inquiry', 'www.gov.uk', '2026-12-28T12:10:00Z')],
  },
  {
    id: 'week-2026-12-26', kind: 'week', names: [], published_at: '2026-12-26T08:42:00Z',
    title: 'Ten-year Treasury yield ends the week higher at 4.42%', standfirst: 'It rose by 0.09 percentage points, in a week in which the US economy was shown to grow at an annual rate of 2.3%.',
    paragraphs: [
      'The 10-year Treasury yield was 4.42% on Thursday 24 December 2026, compared with 4.33% a week earlier. A yield is what the US government pays a year to borrow for that time.',
      'The US economy grew at an annual rate of 2.3% in the third quarter of 2026, the Bureau of Economic Analysis said.',
      "The Federal Reserve's next interest rate decision is due on Wednesday 27 January 2027 at 19:00 UK time.",
    ],
    graphics: [
      { is: 'bars', after: 0, title: '10-year Treasury yield', source: 'US Treasury', rows: [['17 Dec', 4.33], ['18 Dec', 4.35], ['21 Dec', 4.34], ['22 Dec', 4.36], ['23 Dec', 4.37], ['24 Dec', 4.42]].map(([label, value]) => ({ label: label as string, value: value as number, text: `${(value as number).toFixed(2)}%` })) },
      { is: 'days', after: 2, title: 'What is due', source: 'Federal Reserve', rows: [{ at: '2027-01-27T19:00:00Z', what: 'US interest rate decision', source: 'Federal Reserve' }] },
    ],
    sources: [TREASURY('2026-12-25T05:10:00Z'), from('Bureau of Economic Analysis', 'US growth', 'www.bea.gov', '2026-12-23T05:07:00Z'), FED],
  },
  {
    id: 'economy-us-gdp-2026-12-23', kind: 'economy', names: [], published_at: '2026-12-23T14:40:00Z',
    title: 'US economy grew at an annual rate of 2.3% in the third quarter', standfirst: 'In the second quarter of 2026 the rate was 3.0%.',
    paragraphs: [
      'The US economy grew at an annual rate of 2.3% in the third quarter of 2026, the Bureau of Economic Analysis said. It is the third estimate of the Bureau. In the second quarter the rate was 3.0%.',
      'The figure measures how much more goods and services the economy made than in the quarter before, as if it went on so for a whole year.',
    ],
    graphics: [{ is: 'big', after: 0, title: 'US growth', source: 'Bureau of Economic Analysis', figure: '2.3%', label: 'third quarter of 2026, annual rate', than: [{ label: 'second quarter of 2026', text: '3.0%' }, { label: 'first quarter of 2026', text: '1.8%' }] }],
    sources: [from('Bureau of Economic Analysis', 'US growth', 'www.bea.gov', '2026-12-23T13:37:00Z')],
    notes: [{ text: 'The Bureau of Economic Analysis has changed its figure for growth in the first quarter of 2026: from 1.7% to 1.8%.', at: '2026-12-24T05:37:00Z' }],
  },
  {
    id: 'economy-us-cpi-2026-12-16', kind: 'economy', names: [], published_at: '2026-12-16T07:41:00Z',
    title: 'US inflation rises to 2.9% in November', standfirst: 'The rate was 2.6% in October and 3.4% in November 2025.',
    paragraphs: [
      'US inflation was 2.9% in November 2026, the Bureau of Labor Statistics said. That is how much more households paid for goods and services than 12 months earlier.',
      'In October the rate stood at 2.6%, so it rose by 0.3 percentage points in a month. It was the highest since July 2026.',
      'Unemployment was 4.2% in the same month.',
    ],
    graphics: [
      { is: 'big', after: 0, title: 'US inflation', source: 'Bureau of Labor Statistics', figure: '2.9%', label: 'November 2026, over 12 months', than: [{ label: 'October 2026', text: '2.6%' }, { label: 'November 2025', text: '3.4%' }] },
      { is: 'bars', after: 1, title: 'US inflation, month by month', source: 'Bureau of Labor Statistics', rows: [month('Nov 2025', 3.4), month('Dec', 3.3), month('Jan 2026', 3.1), month('Feb', 3.0), month('Mar', 2.8), month('Apr', 2.7), month('May', 2.8), month('Jun', 2.9), month('Jul', 3.0), month('Aug', 2.7), month('Sep', 2.5), month('Oct', 2.6), month('Nov', 2.9)] },
    ],
    sources: [BLS('US inflation', '2026-12-16T05:07:00Z'), BLS('US unemployment', '2026-12-05T05:07:00Z')],
  },
  {
    id: 'ahead-fed-2026-12-15', kind: 'ahead', names: [], published_at: '2026-12-15T12:40:00Z',
    title: 'Federal Reserve decides on interest rates on Wednesday', standfirst: 'The announcement is due at 19:00 UK time, with unemployment at 4.2%.',
    paragraphs: [
      "The Federal Reserve's next interest rate decision is due on Wednesday 16 December 2026 at 19:00 UK time. It sets a range for the rate that banks pay each other for a loan of one night.",
      'Unemployment fell from 4.3% in October to 4.2% in November 2026. Employers added 214,000 jobs in November, 43,000 more than in October.',
    ],
    graphics: [{ is: 'days', after: 0, title: 'What is due', source: 'Federal Reserve', rows: [{ at: '2026-12-16T19:00:00Z', what: 'US interest rate decision', source: 'Federal Reserve' }] }],
    sources: [{ ...FED, at: '2026-12-14T05:05:00Z' }, BLS('US jobs and unemployment', '2026-12-05T05:07:00Z')],
  },
];
/** What those offices ask to stand with their figures or words. */
const CREDITS: Record<string, NewsArticle['credits'][number]> = {
  'Bureau of Labor Statistics': { text: 'Source: US Bureau of Labor Statistics. BLS.gov cannot vouch for the data or analyses derived from these data after the data have been retrieved from BLS.gov.', url: 'https://www.bls.gov/' }, 'US Treasury': { text: 'Source: US Department of the Treasury', url: 'https://home.treasury.gov/' },
  'Federal Reserve': { text: 'Source: Board of Governors of the Federal Reserve System', url: 'https://www.federalreserve.gov/' }, 'Bureau of Economic Analysis': { text: 'Source: U.S. Bureau of Economic Analysis', url: 'https://www.bea.gov/' },
  'Competition and Markets Authority': { text: 'Contains public sector information licensed under the Open Government Licence v3.0. Pentad changed the text.', url: 'https://www.gov.uk/help/reuse-govuk-content' },
};
const cardOf = ({ id, kind, names, published_at, title, standfirst }: Made): ArticleCard => ({ id, kind: kind satisfies ArticleKind, source: 'Pentad', names, published_at, title, standfirst, cover: { kind, seed: id }, path: `/news/${id}` });
/** As the News page lists them, the newest first. */
export const demoArticles = (): ArticleCard[] => ARTICLES.map(cardOf).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));
export function demoArticle(mode: Mode, id: string): NewsArticle | null {
  const one = ARTICLES.find(a => a.id === id);
  return one ? { ...envelope(mode), ...cardOf(one), names: one.names.map(named), paragraphs: one.paragraphs, graphics: one.graphics, sources: one.sources, credits: [...new Set(one.sources.map(x => x.name))].flatMap(n => CREDITS[n] ?? []), revised: [], notes: one.notes ?? [], withdrawn: null, more: demoArticles().filter(a => a.id !== id).slice(0, 5) } : null;
}
