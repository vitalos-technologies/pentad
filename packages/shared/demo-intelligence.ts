// Screens 68 to 75 on the mockup's sample data (docs/36-intelligence.md). All of it is invented: the sample's own names, and stories, filings and
// people that do not exist. Links lead to a source's own front page, never to something that is said to stand there.
import demo from './fixtures/demo.json' with { type: 'json' };
import type { AssetIntelligence, DueDay, FeedItem, Finding, IntelAlertChange, IntelAlerts, IntelCrypto, IntelFeed, IntelFindings, IntelReport, IntelScorecard, IntelSectors, IntelSources, Intelligence, Reading, Report, SectorRow, Statement } from './schemas/index.ts';
import { assetOf, bps, demoOutlets, envelope, named, type Mode } from './demo-common.ts';
import { demoOffices } from './demo-official.ts';
import { signed } from './intel-words.ts';

const NOW = demo.meta.as_of, TODAY = NOW.slice(0, 10);
const known = (symbol: string): boolean => Object.hasOwn(demo.assets, symbol);
const holdings = new Map(demo.portfolio.holdings.map(h => [h.symbol, h]));
/** So many hours before the sample's evening. */
const ago = (hours: number): string => new Date(Date.parse(NOW) - Math.round(hours * 60) * 60_000).toISOString();
const dayBefore = (days: number): string => ago(days * 24).slice(0, 10);

const SEC = 'https://www.sec.gov/search-filings', FED = 'https://www.federalreserve.gov/newsevents/calendar.htm', BLS = 'https://www.bls.gov/schedule/', CENSUS = 'https://www.census.gov/economic-indicators/';
const MOOD = { text: 'Crypto Fear and Greed Index by Alternative.me', url: 'https://alternative.me/crypto/fear-and-greed-index/' };
export const GDELT = { text: 'News figures from the GDELT Project', url: 'https://www.gdeltproject.org' };
const engine = (mode: Mode, credits: Intelligence['credits'] = [GDELT]): Pick<Intelligence, 'as_of' | 'mode' | 'sample' | 'credits'> => ({ ...envelope(mode), credits });

type Part = Reading['parts'][number];
const parts = (all: Record<string, string>): Part[] => Object.entries(all).map(([label, value]) => ({ label, value }));
/** One reading, worked out twelve minutes before the sample's evening ended. `value` null: `why` says what is missing. */
const reading = (name: Reading['reading'], value: number | null, over: Partial<Omit<Reading, 'parts'>> & { parts?: Record<string, string> } = {}): Reading => ({
  reading: name, value, level: null, direction: value === null ? null : 'stable', freshness: value === null ? 'unavailable' : 'recent', why: null, at: ago(0.2), ...over, parts: parts(over.parts ?? {}),
});

const FEED: readonly FeedItem[] = ([
  ['nova-guidance', 'event', 'NOVA', 'Forecast raised, on 14 sites', 'Its results are due to show whether orders hold.', 'good', '14 sites', null, 2],
  ['meri-regions', 'story', 'MERI', 'Two new cloud regions, on 6 sites', null, 'good', '6 sites', null, 3],
  ['kite-risk', 'risk', 'KITE', 'Risk now high: a forecast was cut and stories doubled', null, 'bad', 'Pentad', null, 4],
  ['helx-date', 'event', 'HELX', 'Trial results dated for 12 January', 'The price tends to move most on such a day.', 'neither', '5 sites', null, 5],
  ['kite-oil', 'story', 'KITE', 'Oil prices weigh on energy, on 9 sites', null, 'bad', '9 sites', null, 7],
  ['luma-contract', 'event', 'LUMA', 'Contract won with a phone company', null, 'good', 'SEC, 8-K', SEC, 8],
  ['nova-insider', 'insider', 'NOVA', 'Finance director bought 1,200 shares', null, 'good', 'SEC, Form 4', SEC, 26],
  ['orbt-unlock', 'event', 'ORBT', 'Token unlock due on 4 January', null, 'bad', '3 sites', null, 30],
  ['cpi-due', 'macro', null, 'US inflation is due on 12 January', 'Cloud stocks react most to it.', 'neither', 'BLS', BLS, 33],
  ['helx-insider', 'insider', 'HELX', 'A director sold 9,000 shares, not planned', null, 'bad', 'SEC, Form 4', SEC, 50],
  ['cloud-turn', 'reading', null, 'Cloud sentiment rose by 17 in three days', null, 'good', 'Pentad', null, 52],
  ['kite-cut', 'event', 'KITE', 'Forecast cut for the winter quarter', null, 'bad', 'SEC, 8-K', SEC, 74],
  ['meri-rival', 'story', 'MERI', 'A competitor raised its forecast', null, 'good', '14 sites', null, 75],
] as const).map(([id, kind, symbol, line, more, tone, source, url, hours]) => ({ id: `sample-${id}`, kind, symbol, line, more, tone, source, url, at: ago(hours), inferred: id === 'meri-rival' || id === 'cpi-due' }));
const item = (id: string): FeedItem => FEED.find(f => f.id === `sample-${id}`)!;
const about = (symbol: string): FeedItem[] => FEED.filter(f => f.symbol === symbol);
const PAGE = 6;
const place = (f: FeedItem): string => `${f.at}~${f.id}`;
/** One page, newest first. A cursor is the time and the id of the last row before it, as in Activity. */
const page = (before?: string): Pick<IntelFeed, 'items' | 'next'> => {
  const rest = FEED.filter(f => before === undefined || place(f) < before), items = rest.slice(0, PAGE);
  return { items, next: rest.length > PAGE ? place(items.at(-1)!) : null };
};

/** A statement: its kind, its text, and the rows it rests on. */
type Rests = Statement['items'][number];
const say = (kind: Statement['kind'], text: string, ...on: (string | Rests)[]): Statement => ({ kind, text, items: on.map(id => { if (typeof id !== 'string') return id; const f = item(id); return { label: f.line, source: f.source, url: f.url }; }) });
const ours = (label: string): Rests => ({ label, source: 'Pentad', url: null }), filed = (label: string): Rests => ({ label, source: 'SEC EDGAR', url: SEC });
// The sentences are those that code writes of such rows (services/worker/src/intel/analyst/sheet.ts).
const short = (what: string): string => what.replace(/^The o/, 'O');
const stands = (what: string, value: number): Statement => say('worked_out', `${what} is ${signed(value)}, which is ${value > 0 ? 'positive' : 'negative'}.`, ours(`${short(what)}: ${signed(value)}`));
const moved = (what: string, was: number, now: number): Statement => say('worked_out', `${what} ${now > was ? 'rose' : 'fell'} from ${signed(was)} to ${signed(now)} in 3 days.`, ours(`${short(what)}: ${signed(now)}`));
const linked = (who: string, value: number, it: string): Statement => say('worked_out', `${who} has an overall reading of ${signed(value)}. What that means for ${it} is inferred.`, ours(`${who.replace(/ \(.*$/, '')}, overall reading: ${signed(value)}`));
const missing = (what: string, why: string): Statement => say('gap', `There is no reading of ${what}. ${why}.`, ours(`${what.charAt(0).toUpperCase()}${what.slice(1)}: no reading`));
/** How large a part of the whole, in a word, as services/worker/src/intel/analyst/rows.ts has it. */
const sizeOf = (symbol: string): string => { const pct = holdings.get(symbol)!.weight_pct; return pct < 2 ? 'small' : pct > 5 ? 'large' : 'medium'; };
const owned = (symbol: string): Rests => ({ label: `Held, a ${sizeOf(symbol)} part`, source: 'Your portfolio', url: null }), holds = (symbol: string): Statement => say('fact', `You hold ${symbol}. It is a ${sizeOf(symbol)} part of your portfolio.`, owned(symbol));
const report = (hours: number, over: Partial<Report>): Report => ({ at: ago(hours), dropped: 0, summary: [], changed: [], matters: [], bull: [], bear: [], risks: [], ahead: [], reaction: [], against: [], portfolio: [], watch: [], gaps: [], ...over });

interface Known { readings: Reading[]; report: Report; insiders?: AssetIntelligence['insiders']; events: AssetIntelligence['events']; connected?: AssetIntelligence['connected']; line: string; was: number; stories: number; usual: number }
const event = (id: string, type: AssetIntelligence['events'][number]['type'], tone: FeedItem['tone'], hours: number, move: number | null, sector: number | null, detail: string | null = null, over: Partial<AssetIntelligence['events'][number]> = {}): AssetIntelligence['events'][number] => ({
  id: `sample-event-${id}`, type, tone, weight: 2, standing: 'confirmed', confidence: 90, detail, source: 'SEC, 8-K', url: SEC, at: ago(hours), move_bps: move, sector_move_bps: sector, ...over,
});
const trade = (id: string, role: string, person: string, kind: AssetIntelligence['insiders'][number]['kind'], qty: string, value: number | null, share: number | null, days: number, planned: boolean | null = false): AssetIntelligence['insiders'][number] => ({
  id: `sample-trade-${id}`, role, person, kind, planned, qty, value_cents: value === null ? null : value * 100, share_of_held_bps: share, traded_on: dayBefore(days + 2), filed_at: ago(days * 24), url: SEC,
});
const NO_TRADES = 'Nobody traded on the open market in 90 days';

const NAMES: Record<string, Known> = {
  NOVA: {
    line: 'Raised its forecast', was: 18, stories: 17, usual: 5,
    readings: [
      reading('overall', 55, { direction: 'improving', freshness: 'recent' }), reading('confidence', 78, { parts: { 'Sources that speak': '4', 'Newest evidence': '2 hours old', 'Point the same way': '3 of 4' } }),
      reading('news', 64, { direction: 'improving', parts: { 'Stories': '17', 'Good, bad, neither': '12, 2, 3', 'Independent sites': '31' } }), reading('momentum', 3.4, { direction: 'improving', parts: { 'Last hour': '1', '24 hours': '17', 'Usual day': '5' } }),
      reading('insiders', 38, { freshness: 'ageing', parts: { 'Bought': '2 people', 'Sold': '1 person, planned' } }), reading('events', 70, { direction: 'improving', parts: { 'Good': '2', 'Bad': '0' } }),
      reading('reaction', 44, { parts: { 'Since the news': '+1.8%', 'Its sector': '+0.6%', 'Volume': '1.7\u00d7 usual' } }), reading('sector', 42, { direction: 'improving', parts: { 'Cloud stocks read': '13 of 14' } }),
      reading('macro', 2, { level: 'moderate', parts: { 'US inflation': '12 Jan' } }), reading('risk', 2, { level: 'moderate', parts: { 'Triggers': 'A high price after a rise' } }), reading('opportunity', 72, { parts: { 'Triggers': '4 of 6' } }),
    ],
    report: report(0.1, {
      dropped: 1,
      summary: [stands('The overall reading', 55), stands('News sentiment', 64)],
      changed: [say('fact', 'Forecast raised. From an official page (SEC EDGAR) of 28 December 2026.', filed('Forecast raised, 28 December 2026')), moved('The overall reading', 18, 55)],
      matters: [say('reading', 'The raised forecast of 28 December 2026 may support sales.', filed('Forecast raised, 28 December 2026'))],
      bull: [say('worked_out', 'An open opportunity. Signs: Forecast raised; Insiders bought; News over three times the usual; Move smaller than usual for such news.', ours('Opportunity')), say('fact', 'Forecast raised, 28 December 2026.', filed('Forecast raised, 28 December 2026')), stands('Insider confidence', 38)],
      bear: [say('unconfirmed', 'Reported, not confirmed: a lawsuit, on 1 independent site, last seen 28 December 2026.', { label: 'Story about a lawsuit, 1 site', source: '1 site', url: null })],
      risks: [say('worked_out', 'Risks to the opportunity: Good news may be in the price.', ours('Opportunity'))],
      ahead: [say('fact', 'Due on 12 January 2027: US inflation.', 'cpi-due')],
      reaction: [say('worked_out', 'The market reaction is +44, which is positive. Since the news: +1.8%. Its sector: +0.6%. Volume: 1.7\u00d7 usual.', ours('Market reaction: +44'))],
      against: [say('worked_out', 'Against the opportunity: The price is already 12% above its 200-day average; US inflation is due on 12 January.', ours('Opportunity'))],
      watch: [say('worked_out', 'What would end the opportunity: When the price has risen 8%, or in ten days.', ours('Opportunity'))],
    }),
    insiders: [trade('nova-1', 'Finance director', 'R. Hale', 'buy', '1200', 495_120, 640, 1), trade('nova-2', 'Director', 'M. Osei', 'buy', '500', 203_000, 210, 19), trade('nova-3', 'Chief executive', 'T. Lind', 'sale', '4000', 1_592_000, 90, 34, true), trade('nova-4', 'Chief executive', 'T. Lind', 'award', '9000', null, null, 47, null)],
    events: [event('nova-1', 'guidance_up', 'good', 2, 180, 60, 'For the whole year', { weight: 3 }), event('nova-2', 'contract', 'good', 24 * 11, 240, 90, 'Three years, with a bank'), event('nova-3', 'appointment', 'neither', 24 * 20, -30, 10, 'New head of sales')],
    connected: [{ symbol: 'MERI', how: 'competitor', line: 'Good news here has often been good for it too.' }, { symbol: 'LUMA', how: 'supplier', line: 'It supplies the networks Novaline rents out.' }],
  },
  MERI: {
    line: 'Adds two cloud regions', was: 22, stories: 8, usual: 5,
    readings: [
      reading('overall', 30), reading('confidence', 61, { parts: { 'Sources that speak': '3', 'Newest evidence': '3 hours old', 'Point the same way': '3 of 3' } }), reading('news', 31, { parts: { 'Stories': '8', 'Good, bad, neither': '5, 1, 2' } }),
      reading('momentum', 1.6, { parts: { '24 hours': '8', 'Usual day': '5' } }), reading('insiders', null, { why: NO_TRADES }), reading('events', 24, { parts: { 'Good': '1', 'Bad': '0' } }), reading('reaction', 12, { parts: { 'Since the news': '+0.9%', 'Its sector': '+0.6%' } }),
      reading('sector', 42, { direction: 'improving', parts: { 'Cloud stocks read': '13 of 14' } }), reading('macro', 2, { level: 'moderate', parts: { 'US inflation': '12 Jan' } }), reading('risk', 1, { level: 'low', parts: { 'Triggers': 'None' } }), reading('opportunity', 55, { parts: { 'Triggers': '3 of 6' } }),
    ],
    report: report(0.4, {
      summary: [stands('The overall reading', 30), say('unconfirmed', 'Reported, not confirmed: a launch, on 6 independent sites, last seen 28 December 2026.', 'meri-regions')],
      changed: [moved('The overall reading', 22, 30)], matters: [say('unconfirmed', 'Reported, not confirmed: a launch. If it is so, it may support demand.', 'meri-regions'), linked('NOVA (Novaline Systems), a competitor,', 55, 'MERI')],
      bull: [say('worked_out', 'An open opportunity. Signs: Sector improving; Competitor raised its forecast; Good news.', ours('Opportunity')), stands('News sentiment', 31)], risks: [say('worked_out', 'Risks to the opportunity: It is already your largest holding.', ours('Opportunity'))],
      ahead: [say('fact', 'Due on 12 January 2027: US inflation.', 'cpi-due')], portfolio: [holds('MERI')], watch: [say('unconfirmed', 'Reported, not confirmed: a launch, on 6 independent sites, last seen 28 December 2026. No official page confirms it yet.', 'meri-regions')],
      against: [say('worked_out', 'Against the opportunity: The cost of the regions is not known.', ours('Opportunity'))], gaps: [missing('insider confidence', NO_TRADES)],
    }),
    events: [event('meri-1', 'launch', 'good', 3, 90, 60, 'Two cloud regions', { standing: 'reported', source: '6 sites', url: 'https://www.gdeltproject.org' }), event('meri-2', 'earnings', 'good', 24 * 61, 410, 120, 'Third quarter', { weight: 3 })],
    connected: [{ symbol: 'NOVA', how: 'competitor', line: 'It raised its forecast today.' }],
  },
  LUMA: {
    line: 'Won a contract', was: 20, stories: 6, usual: 2,
    readings: [
      reading('overall', 48, { direction: 'improving' }), reading('confidence', 58, { parts: { 'Sources that speak': '3', 'Newest evidence': '8 hours old' } }), reading('news', 47, { direction: 'improving', parts: { 'Stories': '6', 'Good, bad, neither': '4, 0, 2' } }), reading('momentum', 3, { direction: 'improving', parts: { '24 hours': '6', 'Usual day': '2' } }),
      reading('insiders', null, { why: NO_TRADES }), reading('events', 52, { direction: 'improving', parts: { 'Good': '1', 'Bad': '0' } }), reading('reaction', 81, { parts: { 'Since the news': '+4.2%', 'Its sector': '+0.6%' } }), reading('sector', 42, { direction: 'improving' }),
      reading('macro', 2, { level: 'moderate' }), reading('risk', 2, { level: 'moderate', parts: { 'Triggers': 'A sharp rise in a day' } }), reading('opportunity', 61, { parts: { 'Triggers': '3 of 6' } }),
    ],
    report: report(0.6, {
      summary: [stands('The overall reading', 48), say('worked_out', 'News momentum is 3 times the usual.', ours('News momentum: 3 times the usual'))], changed: [say('fact', 'A contract. From an official page (SEC EDGAR) of 28 December 2026.', filed('A contract, 28 December 2026')), moved('The overall reading', 20, 48)],
      matters: [say('reading', 'The contract of 28 December 2026 may support sales.', filed('A contract, 28 December 2026'))], bull: [say('fact', 'A contract, 28 December 2026.', filed('A contract, 28 December 2026')), stands('News sentiment', 47)], gaps: [missing('insider confidence', NO_TRADES)],
      reaction: [say('worked_out', 'The market reaction is +81, which is positive. Since the news: +4.2%. Its sector: +0.6%.', ours('Market reaction: +81'))], against: [say('worked_out', 'Against the opportunity: It rose 4.2% in a day.', ours('Opportunity'))],
    }),
    events: [event('luma-1', 'contract', 'good', 8, 420, 60, 'With a phone company')], connected: [{ symbol: 'NOVA', how: 'customer', line: null }],
  },
  KITE: {
    line: 'Forecast cut, oil lower', was: -21, stories: 14, usual: 5,
    readings: [
      reading('overall', -47, { direction: 'deteriorating' }), reading('confidence', 66, { parts: { 'Sources that speak': '3', 'Newest evidence': '7 hours old' } }), reading('news', -52, { direction: 'deteriorating', parts: { 'Stories': '14', 'Good, bad, neither': '1, 10, 3' } }), reading('momentum', 2.8, { direction: 'improving', parts: { '24 hours': '14', 'Usual day': '5' } }),
      reading('insiders', null, { why: NO_TRADES }), reading('events', -48, { direction: 'deteriorating', parts: { 'Good': '0', 'Bad': '1' } }), reading('reaction', -58, { parts: { 'Since the news': '\u22122.9%', 'Its sector': '\u22121.1%' } }), reading('sector', -37, { direction: 'deteriorating', parts: { 'Energy stocks read': '10 of 11' } }),
      reading('macro', 3, { level: 'high', parts: { 'Oil price': 'Falling' } }), reading('risk', 4, { level: 'high', direction: 'deteriorating', parts: { 'Triggers': 'Forecast cut, news doubled' } }), reading('opportunity', null, { why: 'No trigger is on' }),
    ],
    report: report(0.7, {
      summary: [stands('The overall reading', -47), say('worked_out', 'An open risk, high.', ours('Risk, high'))], changed: [say('fact', 'Forecast cut. From an official page (SEC EDGAR) of 25 December 2026.', filed('Forecast cut, 25 December 2026')), moved('The overall reading', -21, -47)],
      matters: [say('reading', 'The forecast cut of 25 December 2026 may weigh on sales.', filed('Forecast cut, 25 December 2026'))], bear: [say('worked_out', 'An open risk, high. Signs: Forecast cut; News over twice the usual; Worse than its sector.', ours('Risk, high')), say('fact', 'Forecast cut, 25 December 2026.', filed('Forecast cut, 25 December 2026')), stands('News sentiment', -52)],
      risks: [say('worked_out', 'An open risk, high.', ours('Risk, high')), say('worked_out', 'Exposure to the economy is high, which is inferred.', ours('Macro exposure: high'))], against: [say('worked_out', 'Against the risk: The cut came early in the quarter.', ours('Risk, high'))],
      watch: [say('worked_out', 'What would end the risk: Five days without a bad event.', ours('Risk, high'))], gaps: [missing('insider confidence', NO_TRADES)],
    }),
    events: [event('kite-1', 'guidance_down', 'bad', 74, -290, -110, 'For the winter quarter', { weight: 3 })], connected: [{ symbol: 'VOLT', how: 'same_sector', line: null }],
  },
  HELX: {
    line: 'Trial results have a date', was: -6, stories: 6, usual: 3,
    readings: [
      reading('overall', -10, { direction: 'mixed' }), reading('confidence', 57, { parts: { 'Sources that speak': '3', 'Point the same way': '1 of 3' } }), reading('news', -18, { direction: 'mixed', parts: { 'Stories': '6', 'Good, bad, neither': '1, 3, 2' } }), reading('momentum', 2.1, { parts: { '24 hours': '6', 'Usual day': '3' } }),
      reading('insiders', -22, { direction: 'deteriorating', freshness: 'ageing', parts: { 'Bought': 'Nobody', 'Sold': '1 person, not planned' } }), reading('events', 8, { parts: { 'Good': '1', 'Bad': '1' } }), reading('reaction', -14, { parts: { 'Since the news': '\u22120.6%', 'Its sector': '\u22120.2%' } }), reading('sector', -6, { direction: 'mixed' }),
      reading('macro', 1, { level: 'low' }), reading('risk', 3, { level: 'elevated', parts: { 'Triggers': 'Results near, a director sold' } }), reading('opportunity', null, { why: 'Too few triggers are on' }),
    ],
    report: report(0.5, {
      summary: [stands('The overall reading', -10), say('worked_out', 'An open risk, elevated.', ours('Risk, elevated'))], changed: [say('fact', 'A director sold 9,000 shares for $795,600 on the open market. It was outside any trading plan.', 'helx-insider'), moved('The overall reading', -6, -10)],
      bear: [say('worked_out', 'An open risk, elevated. Signs: Results near; Unplanned sale by a director.', ours('Risk, elevated')), stands('Insider confidence', -22)], risks: [say('worked_out', 'An open risk, elevated.', ours('Risk, elevated'))], ahead: [say('fact', 'Due on 12 January 2027: US inflation.', 'cpi-due')],
      against: [say('worked_out', 'Against the risk: The sale was small beside what the board holds.', ours('Risk, elevated'))], portfolio: [holds('HELX')], watch: [say('worked_out', 'What would end the risk: When the results are out.', ours('Risk, elevated'))],
    }),
    insiders: [trade('helx-1', 'Director', 'P. Varga', 'sale', '9000', 795_600, 1800, 2)],
    events: [event('helx-1', 'other', 'neither', 5, -60, -20, 'Trial results dated', { standing: 'reported', source: '5 sites', url: 'https://www.gdeltproject.org' }), event('helx-2', 'approval', 'good', 24 * 25, 520, 40, 'A device, in Europe')],
  },
  ORBT: {
    line: 'Tokens unlock on 4 January', was: 12, stories: 4, usual: 3,
    readings: [
      reading('overall', 5, { direction: 'mixed', freshness: 'ageing' }), reading('confidence', 41, { parts: { 'Sources that speak': '2' } }), reading('news', 22, { parts: { 'Stories': '4' } }), reading('momentum', 1.3, { parts: { '24 hours': '4', 'Usual day': '3' } }), reading('insiders', null, { why: 'A coin has no insiders who file' }),
      reading('events', -12, { direction: 'deteriorating', freshness: 'ageing', parts: { 'Good': '0', 'Bad': '1' } }), reading('reaction', 6, { parts: { 'Since the news': '+0.4%' } }), reading('sector', null, { why: 'Coins have no sector' }), reading('macro', 2, { level: 'moderate' }), reading('risk', 3, { level: 'elevated', parts: { 'Triggers': 'Token unlock near' } }), reading('opportunity', null, { why: 'No trigger is on' }),
    ],
    report: report(0.9, {
      summary: [stands('The overall reading', 5), say('unconfirmed', 'Reported, not confirmed: a token unlock, on 3 independent sites, last seen 27 December 2026.', 'orbt-unlock')], changed: [moved('The overall reading', 12, 5)],
      bear: [say('worked_out', 'An open risk, elevated. Signs: Token unlock near.', ours('Risk, elevated')), say('unconfirmed', 'Reported, not confirmed: a token unlock, on 3 independent sites, last seen 27 December 2026.', 'orbt-unlock')], portfolio: [holds('ORBT')],
      against: [say('worked_out', 'Against the risk: Only three sites give the date.', ours('Risk, elevated'))], gaps: [say('worked_out', 'There is little evidence: 41 of 100.', ours('Confidence: 41 of 100')), missing('insider confidence', 'A coin has no insiders who file')],
    }),
    events: [event('orbt-1', 'unlock', 'bad', 30, 40, null, 'On 4 January', { standing: 'reported', source: '3 sites', url: 'https://www.gdeltproject.org', confidence: 60 })],
  },
};
const FEW = 'Two stories, and three are needed';
/** What a name has before there is enough about it. */
const nothing = (): Reading[] => (['overall', 'confidence', 'news', 'momentum', 'insiders', 'events', 'reaction', 'sector', 'macro', 'risk', 'opportunity'] as const).map(r => (
  r === 'sector' ? reading(r, -37, { direction: 'deteriorating', parts: { 'Energy stocks read': '10 of 11' } }) : r === 'momentum' ? reading(r, 1, { parts: { '24 hours': '2', 'Usual day': '2' } }) : r === 'macro' ? reading(r, 3, { level: 'high' }) : reading(r, null, { why: r === 'insiders' ? NO_TRADES : r === 'overall' || r === 'news' || r === 'confidence' ? FEW : r === 'risk' || r === 'opportunity' ? 'No trigger is on' : 'No company event in 30 days' })
));
const readingOf = (symbol: string, name: Reading['reading']): Reading | undefined => NAMES[symbol]?.readings.find(r => r.reading === name);
/** What the news page says beside a story about this stock. */
export const demoReading = (symbol: string): { value: number; at: string } | null => { const r = readingOf(symbol, 'overall'); return r && r.value !== null && r.at !== null ? { value: r.value, at: r.at } : null; };
const overall = (symbol: string): { overall: number | null; direction: Reading['direction'] } => { const r = readingOf(symbol, 'overall'); return { overall: r?.value ?? null, direction: r?.direction ?? null }; };

const DAYS = 30;
/** Thirty days that end at what the readings say now. The first days have none, and one in between: too few stories. */
function history(symbol: string): AssetIntelligence['history'] {
  const n = NAMES[symbol];
  if (!n) return [];
  const now = overall(symbol).overall!, news = readingOf(symbol, 'news')!.value!;
  return Array.from({ length: DAYS }, (_, k) => {
    const left = DAYS - 1 - k, share = k / (DAYS - 1), bend = (by: number): number => Math.round(by * Math.sin(k * 1.3 + n.was) * (left === 0 ? 0 : 1)), late = share ** 3;
    const some = k > 3 && k !== 13, quiet = [0, 6].includes(new Date(`${dayBefore(left)}T12:00:00Z`).getUTCDay());
    return {
      day: dayBefore(left), overall: some ? Math.round(n.was + (now - n.was) * late) + bend(5) : null, news: some ? Math.round(n.was + (news - n.was) * late) + bend(9) : null,
      stories: k === 0 ? null : left === 0 ? n.stories : Math.max(0, Math.round(n.usual * (quiet ? 0.4 : 1) + bend(n.usual * 0.35) + (left < 3 ? n.usual * (3 - left) * 0.3 : 0))), usual: k < 9 ? null : n.usual,
    };
  });
}

const finding = (id: string, kind: Finding['kind'], symbol: string | null, sub: string, level: Finding['level'], strength: number, hours: number, text: Pick<Finding, 'changed' | 'matters' | 'triggers' | 'ends'> & Partial<Finding>): Finding => ({
  id: `sample-${id}`, kind, symbol, sub, held: symbol !== null && holdings.has(symbol), level, strength, evidence: [], against: [], ahead: [], risks: [], opened_at: ago(hours + 20), changed_at: ago(hours), ...text,
});
const RISKS: readonly Finding[] = [
  finding('risk-kite', 'risk', 'KITE', 'Kite Energy', 'high', 78, 4, { changed: 'Forecast cut and stories doubled', matters: 'Two bad signs within four days, from a filing and from the news.', triggers: ['Forecast cut', 'News over twice the usual', 'Worse than its sector'], evidence: [item('kite-cut'), item('kite-oil')], against: ['The cut came early in the quarter'], ahead: ['Operations report, 13 January'], ends: 'Five days without a bad event' }),
  finding('risk-helx', 'risk', 'HELX', 'Helix Biologics', 'elevated', 61, 5, { changed: 'Trial results in 15 days, and a director sold', matters: 'One result can move the price past your stop-loss.', triggers: ['Results near', 'Unplanned sale by a director'], evidence: [item('helx-date'), item('helx-insider')], against: ['The sale was small beside what the board holds'], ahead: ['Trial results, 12 January'], ends: 'When the results are out' }),
  finding('risk-orbt', 'risk', 'ORBT', 'Orbit', 'elevated', 52, 30, { changed: 'Tokens unlock on 4 January', matters: 'More tokens can press on the price.', triggers: ['Token unlock near'], evidence: [item('orbt-unlock')], against: ['Only three sites give the date'], ahead: ['Unlock, 4 January'], ends: 'A week after the unlock' }),
  finding('risk-energy', 'risk', null, 'Energy', 'moderate', 40, 7, { changed: 'Sector sentiment fell by 19', matters: 'Seven of ten energy stocks read lower than three days ago.', triggers: ['Sector turned'], evidence: [item('kite-oil')], against: [], ahead: [], ends: 'When the sector is back above \u221220' }),
];
const OPPORTUNITIES: readonly Finding[] = [
  finding('opp-nova', 'opportunity', 'NOVA', 'Novaline Systems', null, 72, 2, { changed: 'Forecast raised, and the price moved little', matters: 'The news is stronger than the move so far.', triggers: ['Forecast raised', 'Insiders bought', 'News over three times the usual', 'Move smaller than usual for such news'], evidence: [item('nova-guidance'), item('nova-insider')], against: ['The price is already 12% above its 200-day average', 'US inflation is due on 12 January'], ahead: ['Investor call, 13 January'], risks: ['Good news may be in the price'], ends: 'When the price has risen 8%, or in ten days' }),
  finding('opp-luma', 'opportunity', 'LUMA', 'Luma Networks', null, 61, 8, { changed: 'Contract won', matters: 'The contract is confirmed by a filing.', triggers: ['Contract', 'News three times the usual', 'Sector improving'], evidence: [item('luma-contract')], against: ['It rose 4.2% in a day'], ahead: [], risks: ['No value is given'], ends: 'In ten days' }),
  finding('opp-meri', 'opportunity', 'MERI', 'Meridian Cloud', null, 55, 3, { changed: 'New regions while its sector improves', matters: 'A competitor\u2019s raised forecast speaks for demand.', triggers: ['Sector improving', 'Competitor raised its forecast', 'Good news'], evidence: [item('meri-regions'), item('meri-rival')], against: ['The cost of the regions is not known'], ahead: ['Results, 12 January'], risks: ['It is already your largest holding'], ends: 'When the results are out' }),
  finding('opp-cloud', 'opportunity', null, 'Cloud', null, 44, 52, { changed: 'Sector sentiment rose by 17', matters: 'Nine of 13 cloud stocks read higher than three days ago.', triggers: ['Sector turned'], evidence: [item('cloud-turn')], against: ['US inflation is due on 12 January'], ahead: [], ends: 'When the sector is back under +20' }),
];

const SECTORS: IntelSectors['sectors'] = ([
  ['Cloud', 42, 'improving', 14, 13, 230, 41, ['NOVA', 'LUMA'], ['MERI'], 0, ['NOVA', 'LUMA', 'MERI']], ['Health care', -6, 'mixed', 12, 9, -40, 18, [], ['HELX'], 1, ['HELX']],
  ['Energy', -37, 'deteriorating', 11, 10, -205, 33, [], ['KITE'], 2, ['KITE', 'VOLT']], ['Utilities', null, null, 8, 2, 10, 2, [], [], 0, []],
] as const).map(([sector, value, direction, members, covered, performance_bps, stories_24h, leaders, laggards, risks, names]) => ({
  sector, value, direction, members, covered, performance_bps, stories_24h, leaders: [...leaders], laggards: [...laggards], risks, names: names.map(symbol => ({ symbol, ...overall(symbol) })),
  feed: FEED.filter(f => (f.symbol !== null && (names as readonly string[]).includes(f.symbol)) || f.line.startsWith(sector)).slice(0, 3),
}));
const rows = (): SectorRow[] => SECTORS.map(s => ({ sector: s.sector, value: s.value, direction: s.direction, members: s.members, covered: s.covered, performance_bps: s.performance_bps, stories_24h: s.stories_24h, leaders: s.leaders, laggards: s.laggards, risks: s.risks }));

const DUE: readonly DueDay[] = [
  { id: 'sample-fed', title: 'Federal Reserve minutes', at: '2027-01-06T19:00:00Z', state: 'due', value: null, before: null, source: 'Federal Reserve', url: FED, touches: ['Cloud', 'Utilities'] },
  { id: 'sample-cpi', title: 'US inflation', at: '2027-01-12T13:30:00Z', state: 'due', value: null, before: '2.7%', source: 'BLS', url: BLS, touches: ['Cloud'] },
  { id: 'sample-retail', title: 'US retail sales', at: '2027-01-14T13:30:00Z', state: 'due', value: null, before: '0.3%', source: 'Census Bureau', url: CENSUS, touches: ['Cloud', 'Energy'] },
];
const MARKET: readonly Reading[] = [
  reading('overall', 18, { direction: 'improving', freshness: 'live', parts: { 'Stocks read': '131 of 150' } }), reading('confidence', 71, { parts: { 'Sources that speak': '7' } }), reading('news', 21, { direction: 'improving', freshness: 'live', parts: { 'Stories': '412', 'Stocks above zero': '78' } }),
  reading('momentum', 1.2, { freshness: 'live', parts: { '24 hours': '412', 'Usual day': '344' } }), reading('macro', 2, { level: 'moderate', parts: { 'Due in 7 days': 'None', 'Next': 'Federal Reserve minutes' } }), reading('risk', 2, { level: 'moderate', parts: { 'Stocks at high risk': '1' } }),
];
const BRIEF: Report = report(0.1, {
  summary: [say('worked_out', 'The whole market: the overall reading is +18, which is positive.', ours('The whole market, overall reading: +18')), say('worked_out', 'KITE (Kite Energy): an open risk, high.', ours('KITE: risk, high'))],
  changed: [say('fact', 'NOVA (Novaline Systems): forecast raised. From an official page (SEC EDGAR) of 28 December 2026.', filed('NOVA: forecast raised, 28 December 2026')), say('worked_out', 'Cloud: sector sentiment rose from +25 to +42 in 3 days.', 'cloud-turn')],
  matters: [say('reading', 'NOVA (Novaline Systems): the raised forecast of 28 December 2026 may support sales.', filed('NOVA: forecast raised, 28 December 2026'))], bull: [say('worked_out', 'Cloud: sector sentiment is +42, which is positive.', ours('Cloud, sector sentiment: +42'))],
  bear: [say('worked_out', 'KITE (Kite Energy): an open risk, high. Signs: Forecast cut; News over twice the usual; Worse than its sector.', ours('KITE: risk, high')), say('worked_out', 'Energy: sector sentiment is \u221237, which is negative.', ours('Energy, sector sentiment: \u221237'))], ahead: [say('fact', 'Due on 12 January 2027: US inflation.', 'cpi-due')],
  portfolio: [say('fact', 'You hold HELX (Helix Biologics). It is a medium part of your portfolio.', owned('HELX')), say('fact', 'You hold ORBT (Orbit). It is a large part of your portfolio.', owned('ORBT'))], gaps: [say('gap', 'There is no reading of Utilities, sector sentiment. Two stories, and three are needed.', ours('Utilities, sector sentiment: no reading'))],
});

/** Screen 68. */
export function demoIntelligence(mode: Mode): Intelligence {
  const { items: feed, next } = page();
  return {
    ...engine(mode), state: { sources_ok: 7, sources: 7, sources_off: 0, last_at: ago(0.2), looked_at: ago(0.5), covered: 131, names: 150, stories_24h: 412 }, market: [...MARKET], brief: BRIEF,
    moved: ['NOVA', 'LUMA', 'KITE', 'HELX'].map(symbol => ({ ...named(symbol), held: holdings.has(symbol), ...overall(symbol), line: NAMES[symbol]!.line })),
    risks: [...RISKS], opportunities: [...OPPORTUNITIES], sectors: rows(), ahead: [...DUE], feed, next,
  };
}
/** Further down the feed. */
export const demoIntelFeed = (mode: Mode, before?: string): IntelFeed => ({ ...engine(mode), ...page(before) });

/** Articles in 24 hours, in three days and on a usual day, how many hours old the newest is, and what the headlines told. A name that isn't here had no news stored. */
const ARTICLES: Record<string, readonly [number, number, number | null, number, AssetIntelligence['articles']['events']]> = { NOVA: [2, 4, 1, 3, ['guidance_up', 'contract']], MERI: [1, 3, 1, 4, ['launch']], LUMA: [1, 1, 0, 9, ['contract']], KITE: [2, 5, 2, 6, []], HELX: [1, 2, 1, 7, []], ORBT: [0, 1, null, 31, ['unlock']] };
const articles = (symbol: string): AssetIntelligence['articles'] => {
  const [day, three_days, usual, hours, events] = ARTICLES[symbol] ?? [null, null, null, null, []];
  return { day, three_days, since: null, until: day === null ? null : ago(0.2), usual, newest_at: hours === null ? null : ago(hours), events };
};

const reportId = (symbol: string, days: number): string => `sample-${symbol}-${dayBefore(days)}`;
/** The two evenings before this one, for a name that has a report. */
const earlier = (symbol: string): AssetIntelligence['earlier'] => (NAMES[symbol] ? [1, 4].map(days => ({ id: reportId(symbol, days), at: ago(days * 24), line: `Overall reading ${signed(history(symbol).at(-1 - days)!.overall!)}` })) : []);

/** Screen 69, or null for a name that is not in the sample. */
export function demoAssetIntelligence(mode: Mode, symbol: string): AssetIntelligence | null {
  if (!known(symbol)) return null;
  const n = NAMES[symbol];
  return {
    ...engine(mode), ...named(symbol), name: assetOf(symbol).name, held: holdings.has(symbol), readings: n?.readings ?? nothing(), report: n?.report ?? null, analyst: true, history: history(symbol), articles: articles(symbol), insiders: n?.insiders ?? [], events: n?.events ?? [],
    findings: [...RISKS, ...OPPORTUNITIES].filter(f => f.symbol === symbol), connected: n?.connected ?? [], feed: about(symbol), earlier: earlier(symbol),
  };
}
/** Screen 75, or null when there is no such report. An earlier one of the sample says what the newest says, less what is new since. */
export function demoIntelReport(mode: Mode, id: string): IntelReport | null {
  const symbol = Object.keys(NAMES).find(s => earlier(s).some(e => e.id === id));
  if (!symbol) return null;
  const { report: now } = NAMES[symbol]!;
  return { ...engine(mode), id, name: { ...named(symbol), name: assetOf(symbol).name }, report: { ...now, at: earlier(symbol).find(e => e.id === id)!.at, dropped: 0, changed: now.changed.slice(-1), reaction: [], against: [] } };
}

/** Screen 70. */
export const demoIntelSectors = (mode: Mode): IntelSectors => ({ ...engine(mode), sectors: SECTORS });
/** Screen 71. The mood is one figure for all coins together. */
export const demoIntelCrypto = (mode: Mode): IntelCrypto => ({
  ...engine(mode, [MOOD, GDELT]), mood: { value: 63, label: 'Greed', day: TODAY, before: 58, history: Array.from({ length: DAYS }, (_, k) => ({ day: dayBefore(DAYS - 1 - k), value: k === DAYS - 1 ? 63 : k === DAYS - 2 ? 58 : Math.round(38 + k * 0.7 + 7 * Math.sin(k * 0.8)) })) },
  market: [reading('news', 14, { parts: { 'Stories': '37' } }), reading('momentum', 1.1, { parts: { '24 hours': '37', 'Usual day': '34' } }), reading('risk', 2, { level: 'moderate', parts: { 'Coins at high risk': 'None' } })],
  coins: [{ ...named('ORBT'), ...overall('ORBT'), line: NAMES.ORBT!.line, risk: 'elevated' }], feed: about('ORBT'),
});
/** Screen 72. */
export const demoIntelFindings = (mode: Mode): IntelFindings => ({
  ...engine(mode), looked_at: ago(0.5), risks: [...RISKS], opportunities: [...OPPORTUNITIES],
  exposure: demo.portfolio.holdings.map(h => ({ symbol: h.symbol, weight_bps: bps(h.weight_pct), lines: [...about(h.symbol).slice(0, 2), ...(h.symbol === 'MERI' ? [item('cpi-due')] : [])] })),
});

const source = (id: string, name: string, url: string, uses: string, ai: IntelSources['sources'][number]['ai'], kept: string, items: number, over: Partial<IntelSources['sources'][number]> = {}): IntelSources['sources'][number] => ({ id, name, url, state: 'ok', uses, stored: 'Yes', ai, kept, credit: null, last_ok_at: ago(0.2), good_share_pct: 100, items_24h: items, ...over });
/** Screen 73. */
export const demoIntelSources = (mode: Mode): IntelSources => ({
  ...engine(mode, [GDELT, MOOD]),
  sources: [
    source('gdelt', 'GDELT', GDELT.url, 'News: tone, themes and sites', 'figures', '90 days', 1240, { stored: 'Figures and links, no headlines', credit: GDELT.text, good_share_pct: 99 }), source('sec-ownership', 'SEC, insider trades', SEC, 'Form 4 filings', 'yes', 'For good', 58, { last_ok_at: ago(2) }),
    source('sec-events', 'SEC, company events', SEC, '8-K and 6-K filings', 'yes', 'For good', 31, { last_ok_at: ago(2) }), source('fed', 'Federal Reserve', FED, 'Rates and meeting days', 'yes', 'For good', 0, { last_ok_at: ago(6) }), source('treasury', 'US Treasury', 'https://home.treasury.gov', 'Yields', 'yes', 'For good', 1, { last_ok_at: ago(6) }),
    source('bls', 'Bureau of Labor Statistics', BLS, 'Inflation and jobs', 'yes', 'For good', 0, { last_ok_at: ago(6) }), source('mood', 'Fear and Greed Index', MOOD.url, 'Mood of the crypto market', 'figures', 'For good', 1, { credit: MOOD.text, last_ok_at: ago(6), good_share_pct: 97 }), source('alpaca', 'Alpaca', 'https://alpaca.markets', 'Prices, for the market\u2019s reaction', 'no', '2 years', 0, { state: 'evening', last_ok_at: null, good_share_pct: null }),
  ],
  matching: { precision_pct: 97.2, recall_pct: 84.5, sample: 400, marked_on: '2026-12-21', aside_24h: 63, names_aside: 0 }, headlines: [{ id: 'alpaca', name: 'Alpaca', state: 'ok', at: demoOutlets[0]!.at }, ...demoOutlets.map(({ id, name, at }, k) => (k === 3 ? { id, name, state: 'refused' as const, at: null } : { id, name, state: 'ok' as const, at })), ...demoOffices(ago(1))], spend: { today_micro_usd: 640_000, month_micro_usd: 14_300_000, limit_micro_usd: 2_000_000 },
});

const WEEKS = 15;
/** Screen 74: two portfolios that differ in one thing, over fifteen days. That is too few to say anything. */
export const demoIntelScorecard = (mode: Mode): IntelScorecard => {
  const line = Array.from({ length: WEEKS }, (_, k) => ({ day: dayBefore(WEEKS - 1 - k), a_cents: 10_000_000 + Math.round(k * 5_900 + 21_000 * Math.sin(k * 0.9)), b_cents: 10_000_000 + Math.round(k * 7_600 + 26_000 * Math.sin(k * 0.8 + 0.4)) - 10_100, benchmark_cents: 10_000_000 + k * 3_200 }));
  line[0] = { ...line[0]!, a_cents: 10_000_000, b_cents: 10_000_000 };
  const measured = (key: 'a_cents' | 'b_cents', trades: number): IntelScorecard['a'] => {
    const values = line.map(l => l[key]), last = values.at(-1)!;
    let top = 0, fall = 0;
    for (const v of values) { top = Math.max(top, v); fall = Math.min(fall, Math.round(((v - top) / top) * 10_000)); }
    return { value_cents: last, return_bps: Math.round((last - 10_000_000) / 1000), deepest_fall_bps: fall, swing_bps: key === 'a_cents' ? 14 : 17, trades, winners_pct: null };
  };
  return {
    ...engine(mode), runs: true, kept_back: false, days: WEEKS, began_on: line[0].day, a: measured('a_cents', 4), b: measured('b_cents', 5), line,
    differ: [{ symbol: 'KITE', day: dayBefore(5), a: 'No trade', b: 'Sell', why: 'Overall reading \u221238' }, { symbol: 'LUMA', day: dayBefore(0), a: 'No trade', b: 'Buy', why: 'Overall reading +48' }],
    readings: [{ reading: 'news', judged: 31, right_pct: 52 }, { reading: 'events', judged: 12, right_pct: null }, { reading: 'insiders', judged: 4, right_pct: null }],
  };
};

const ALERTS: IntelAlerts['kinds'] = ([
  ['portfolio_risk', true, 'elevated', 'held'], ['thesis', true, 'moderate', 'held'], ['events', true, 'elevated', 'held'], ['regulation', true, 'elevated', 'held'], ['earnings', true, 'low', 'held'], ['insiders', true, 'elevated', 'pinned'],
  ['news', true, 'high', 'pinned'], ['sentiment', false, 'elevated', 'pinned'], ['opportunity', false, 'high', 'all'], ['disagreement', false, 'elevated', 'held'], ['sector', false, 'high', 'all'], ['source', true, 'elevated', 'all'],
] as const).map(([kind, on, level, names]) => ({ kind, on, level, names }));
export const demoIntelAlerts = (mode: Mode): IntelAlerts => ({ ...envelope(mode), sending: true, kinds: ALERTS, quiet: { begins: '22:00', ends: '07:00' } });
/** What a change would give. Nothing is kept of it. */
export const demoSaveIntelAlerts = (mode: Mode, change: IntelAlertChange): IntelAlerts => {
  const now = demoIntelAlerts(mode);
  return 'quiet' in change ? { ...now, quiet: change.quiet } : { ...now, kinds: now.kinds.map(k => (k.kind === change.kind ? change : k)) };
};
