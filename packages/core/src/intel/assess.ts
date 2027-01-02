// All readings of all names at one moment, from the rows as they are stored (docs/36-intelligence.md section 4). The hourly job and the
// replay over past days call the same function, so that what is measured is what runs.
import { asKnown, median, newestOf, noReading, plural, whole, type Before, type IntelRules, type MacroRow, type MoodRow, type NameFacts, type Reading, type ReadingName } from './rows.ts';
import { eventsOf, happenings, insidersOf, momentumOf, newsOf, overallOf, priceMove, reactionOf, scoreOf, sectorOf, usualTone, type Happening, type Member } from './readings.ts';
import { moodWord } from './releases.ts';
import { aheadOf, exposureOf, moodNow, touches, type SectorSettings } from './macro.ts';
import { LEVELS, marketRisk, opportunityOf, riskOf, type Found, type Level } from './findings.ts';

export interface World { names: readonly NameFacts[]; macro: readonly MacroRow[]; moods: readonly MoodRow[]; /** The next day of results of a share, where one is known. */ nextResults: ReadonlyMap<string, string> }
/** What a subject's reading was a day and three days ago. */
export type Earlier = (subject: string, reading: ReadingName) => Before;
export interface Assessed { subject: string; readings: Reading[]; /** For intel_findings; null where there is nothing of the kind to follow. */ risk: Found | null; opportunity: Found | null; happened: Happening[] }

const CRYPTO = 'Crypto';
export const sectorSubject = (sector: string): string => `sector:${sector}`;

export function assess(world: World, settings: SectorSettings, asOf: string, r: IntelRules, earlier: Earlier): Assessed[] {
  const names = world.names.map(n => asKnown(n, asOf)), touched = touches(world.macro, world.moods, settings, asOf), mood = moodNow(world.moods, asOf);
  const first = names.map(n => {
    const usual = usualTone(n.counts, asOf, r), news = newsOf(n.stories, usual, asOf, r, earlier(n.symbol, 'news')), events = eventsOf(n.events, asOf, r, earlier(n.symbol, 'events'));
    const member: Member = { symbol: n.symbol, score: scoreOf(news.reading.value, events.value), bars: n.bars, newest: newestOf([...n.stories.map(s => s.lastSeen), ...n.events.map(e => e.announcedAt)]) };
    return { n, usual, news, events, member, momentum: momentumOf(n.stories, n.counts, asOf, r), happened: happenings(n.stories, n.events, asOf, r) };
  });
  const isCoin = (x: { n: NameFacts }): boolean => x.n.assetClass === 'crypto', shares = first.filter(x => !isCoin(x)).map(x => x.member), coins = first.filter(isCoin).map(x => x.member);
  const sectors = new Map<string, Member[]>();
  for (const x of first) { const s = isCoin(x) ? CRYPTO : x.n.sector; sectors.set(s, [...sectors.get(s) ?? [], x.member]); }
  const lastDay = { us_equity: priceMove(shares, 1), crypto: priceMove(coins, 1) } as const;

  const out = first.map((x): Assessed => {
    const { n, usual, news, events, happened } = x, coin = isCoin(x), kind = n.assetClass, sector = coin ? CRYPTO : n.sector, peers = sectors.get(sector)!, was = (reading: ReadingName): Before => earlier(n.symbol, reading);
    // Coins have nobody who must report a trade.
    const insiders = coin ? noReading('insiders', 'Nobody has to report trades in a coin.') : insidersOf(n.insiders, asOf, r, was('insiders'));
    const own = sectorOf(sector, peers, coin ? coins : shares, asOf, r, was('sector'), n.symbol), { overall, confidence } = overallOf({ stories: n.stories, events: n.events, usual, insiders, sector: own }, asOf, r, was('overall'));
    const reaction = reactionOf(happened, n.bars, peers.filter(p => p.symbol !== n.symbol).map(p => p.bars), asOf, r), ahead = aheadOf(sector, touched, settings, asOf);
    const about = { overall, before: was('overall'), insiders, stories: n.stories, usual, happened, bars: n.bars, reaction, marketBps: lastDay[kind], ahead };
    const risk = riskOf(about, kind, asOf, r, was('risk')), opportunity = opportunityOf({ ...about, sector: own, risk, confidence, nextResults: world.nextResults.get(n.symbol) ?? null }, asOf, r, was('opportunity'));
    const readings = [news.reading, x.momentum, ...(coin ? [] : [insiders]), events, reaction, own, exposureOf(sector, touched, settings, asOf, r), risk.reading, opportunity.reading, overall, confidence];
    return { subject: n.symbol, readings, risk, opportunity, happened };
  });

  for (const [sector, members] of sectors) {
    if (sector === CRYPTO) continue; // that is the subject 'crypto'
    const subject = sectorSubject(sector);
    out.push({ subject, readings: [sectorOf(sector, members, shares, asOf, r, earlier(subject, 'sector')), exposureOf(sector, touched, settings, asOf, r)], risk: null, opportunity: null, happened: [] });
  }
  for (const [subject, kind, members, name] of [['market', 'us_equity', shares, 'All shares'], ['crypto', 'crypto', coins, 'All coins']] as const) {
    if (!members.length) continue;
    const its = out.filter(a => members.some(m => m.symbol === a.subject)), level = (a: Assessed): number => LEVELS.indexOf((a.risk?.level ?? 'low') as Level), covered = its.filter(a => a.risk?.reading.value !== null);
    const risk = marketRisk({ kind, moveBps: lastDay[kind], carrying: covered.filter(a => level(a) >= 2).map(a => a.subject), covered: covered.length, mood: kind === 'crypto' ? mood : null, ahead: kind === 'crypto' ? aheadOf(CRYPTO, touched, settings, asOf) : [...new Set(touched.filter(t => t.state === 'due').map(t => t.title))].slice(0, 4), newest: newestOf(members.flatMap(m => (m.newest === null ? [] : [m.newest]))) }, asOf, r, earlier(subject, 'risk'));
    // The mood of all coins stands beside the reading: it is made from prices, and no price is part of a reading (INT-032).
    const all = sectorOf(name, members, members, asOf, r, earlier(subject, 'overall')), beside = kind === 'crypto' && mood ? [{ label: 'Fear and Greed, beside it', value: [`${mood.value} of 100`, moodWord(mood.label)].filter(Boolean).join(', ') }] : [];
    const exposure = kind === 'crypto' ? [exposureOf(CRYPTO, touched, settings, asOf, r, 'market')] : [];
    out.push({ subject, readings: [{ ...all, reading: 'overall', parts: [...all.parts, ...beside], evidence: [...all.evidence, ...(beside.length ? [{ kind: 'mood' as const, id: mood!.id }] : [])] }, loudness(its), ...exposure, risk.reading], risk, opportunity: null, happened: [] });
  }
  return out;
}

/** How loud it is around a whole market: the median of its names' own momentum. */
function loudness(its: readonly Assessed[]): Reading {
  const known = its.flatMap(a => { const m = a.readings.find(x => x.reading === 'momentum'); return m && m.value !== null ? [{ subject: a.subject, m, value: m.value }] : []; });
  if (known.length < 3) return noReading('momentum', `${plural(known.length, 'name')} with a reading. 3 are needed.`);
  const value = Math.round(10 * median(known.map(k => k.value))!) / 10, loud = known.filter(k => k.m.level === 'unusual').sort((a, b) => b.value - a.value);
  return { reading: 'momentum', value, level: value >= 1.5 ? 'busy' : value <= 0.5 ? 'quiet' : 'usual', direction: null, freshness: known[0]!.m.freshness, why: null, parts: [{ label: 'Names with unusual news', value: loud.length ? `${whole(loud.length)}: ${loud.slice(0, 5).map(k => k.subject).join(', ')}` : 'none' }], evidence: loud.slice(0, 5).map(k => ({ kind: 'reading', id: `${k.subject}:momentum` })) };
}
