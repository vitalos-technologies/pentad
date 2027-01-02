// Official records as Market news has them (INT-084), all invented, and none about a real firm: no office ever wrote a word of them.
import type { IntelSources, News, OfficialRecord } from './schemas/index.ts';

const record = (id: string, office: string, title: string, host: string, at: string, more: Partial<Pick<OfficialRecord, 'names' | 'refused' | 'changed' | 'untitled'>> = {}): OfficialRecord => ({ id, office, title, url: `https://${host}/`, at, changed: false, names: [], untitled: false, refused: null, ...more });
const RECORDS: readonly OfficialRecord[] = [
  record('fda-1', 'Food and Drug Administration', 'FDA Approves First Tablet of Alder Therapeutics for Chronic Migraine', 'www.fda.gov', '2026-12-28T15:05:00Z'),
  record('cftc-1', 'Commodity Futures Trading Commission', 'CFTC Extends Comment Period on Position Limits for Digital Assets', 'www.cftc.gov', '2026-12-28T13:30:00Z', { refused: 'No article. The fact editor: misleading.' }),
  record('kite', 'Competition and Markets Authority', 'Kite Energy / Ember Grid merger inquiry', 'www.gov.uk', '2026-12-28T12:10:00Z', { names: ['KITE'], changed: true }),
  record('ec-1', 'European Commission', 'Commission opens in-depth investigation into state aid for battery plant', 'ec.europa.eu', '2026-12-28T11:00:00Z'),
  record('fed-1', 'Federal Reserve', 'Federal Reserve Board publishes results of payments study', 'www.federalreserve.gov', '2026-12-27T16:00:00Z', { refused: 'No article. The chief editor: it is not worth telling.' }),
  record('cftc-day', 'Commodity Futures Trading Commission', 'The Commodity Futures Trading Commission has published 2 notices that Pentad doesn\u2019t show.', 'www.cftc.gov', '2026-12-26T18:20:00Z', { untitled: true }),
  record('sec-1', 'Securities and Exchange Commission', 'SEC Adopts Rule on Daily Reserve Reports of Stablecoin Issuers', 'www.sec.gov', '2026-12-24T15:00:00Z', { refused: 'No article. The standards editor said no to \u201cit is fair\u201d.' }),
  record('us_gdp', 'Bureau of Economic Analysis', 'US growth, annual rate: 2.3% in the third quarter of 2026 (third estimate), 3.0% the quarter before', 'www.bea.gov', '2026-12-23T13:37:00Z'),
];
/** What some offices ask to stand beside what is theirs. */
const CREDITS: News['official']['credits'] = [
  { text: 'Contains public sector information licensed under the Open Government Licence v3.0.', url: 'https://www.gov.uk/help/reuse-govuk-content' },
  { text: '\u00a9 European Union, CC BY 4.0.', url: 'https://commission.europa.eu/legal-notice_en' },
];
/** Those of which the sample's newsroom made an article: on the front page that stands for them. */
const WITH_ARTICLE = ['kite', 'us_gdp'], WEEK = { articles: 4, refused: ['The fact editor', 'The standards editor', 'The chief editor'].map(by => ({ by, count: 1 })) };
export const demoOfficial = (tab: string): News['official'] => (tab === 'official' ? { records: [...RECORDS], credits: CREDITS, kept_out: 112, week: WEEK } : tab === 'all' ? { records: RECORDS.filter(r => !WITH_ARTICLE.includes(r.id) && !r.untitled).slice(0, 4).map(r => ({ ...r, refused: null })), credits: CREDITS, kept_out: null, week: null } : { records: [], credits: [], kept_out: null, week: null });

/** How the offices of the sample answered the last time. */
export const demoOffices = (at: string): IntelSources['headlines'] => RECORDS.slice(0, 4).map(({ id, office }, k) => ({ id: `office-${id}`, name: office, state: k === 1 ? 'silent' as const : 'ok' as const, at }));
