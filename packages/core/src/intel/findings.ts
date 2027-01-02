// Risks and opportunities (docs/36-intelligence.md section 4): written triggers with written points, a level from a table, what speaks against
// it, what would end it, and a reason when it closes (INT-033). Points are ours, chosen and not proven. Nothing here says what to do.
import { signedPct, ukDay } from '../format.ts';
import { clamp, directionOf, freshnessOf, hoursBetween, listed, newestOf, noReading, plural, signed, whole, wordsOf, daysBetween, type Before, type DayBar, type Evidence, type IntelRules, type MoodRow, type Reading, type StoryRow } from './rows.ts';
import { moodWord } from './releases.ts';
import { contradiction, moveBps, pricesOf, pushOf, recentStories, usualDay, type Happening } from './readings.ts';

export type Level = 'low' | 'moderate' | 'elevated' | 'high' | 'critical';
export const LEVELS: readonly Level[] = ['low', 'moderate', 'elevated', 'high', 'critical'];
/** `words` never hold a figure: a finding changed when its triggers did, not when a count did. */
export interface Trigger { key: string; words: string; points: number; matters: string; evidence: Evidence[] }
/** intel_findings.body */
export interface FindingBody { changed: string; matters: string; triggers: string[]; evidence: Evidence[]; against: string[]; ahead: string[]; risks: string[]; ends: string }
export interface Found { reading: Reading; triggers: Trigger[]; level: string; strength: number; body: Omit<FindingBody, 'changed'> | null }

/** From these points on. One slight trigger alone is still low. */
const TABLE: readonly (readonly [number, Level])[] = [[9, 'critical'], [6, 'high'], [4, 'elevated'], [2, 'moderate'], [0, 'low']];
export const levelOf = (points: number): Level => TABLE.find(([from]) => points >= from)![1];
/** From this strength on an opportunity is opened. */
export const OPENS_FROM = 30;

const add = (all: Trigger[], on: boolean, t: Trigger): void => { if (on) all.push(t); };
const most = (all: readonly Trigger[]): Trigger[] => [...all].sort((a, b) => b.points - a.points || (a.key < b.key ? -1 : 1));
const evidenceFrom = (all: readonly Trigger[]): Evidence[] => [...new Map(all.flatMap(t => t.evidence).map(e => [`${e.kind} ${e.id}`, e])).values()].slice(0, 12);

/** What a bad event of each kind is worth when a filing or many sites say so. Half when it is only reported, rounded down when fewer than five sites do. */
const GRAVE: Readonly<Record<string, readonly [key: string, points: number]>> = {
  investigation: ['regulator', 3], lawsuit: ['regulator', 2], recall: ['regulator', 3], approval: ['regulator', 3], bankruptcy: ['distress', 9], dividend_cut: ['distress', 3], share_issue: ['distress', 2], restructuring: ['distress', 2],
  accounting: ['accounting', 6], delisting: ['accounting', 6], earnings: ['earnings', 3], guidance_down: ['earnings', 3], profit_warning: ['earnings', 4], cyber: ['operations', 3], hack: ['operations', 5], supply: ['operations', 2], layoffs: ['operations', 1], unlock: ['operations', 1],
};
const GROUPS: Readonly<Record<string, readonly [words: string, matters: string]>> = {
  regulator: ['A regulator or a court is involved', 'Such cases can last for months and end in costs or limits.'],
  distress: ['Signs of trouble with money', 'A company short of money may sell shares, cut its dividend or fail.'],
  accounting: ['Its accounts or its listing are in question', 'Figures that cannot be relied on make every other reading weaker.'],
  earnings: ['Results or the outlook got worse', 'The price may rest on figures the company no longer expects.'],
  operations: ['Its business was disrupted', 'Lost sales and repairs often show only in later results.'],
};

export interface RiskInput {
  overall: Reading; before: Before; insiders: Reading; stories: readonly StoryRow[]; usual: number | null; happened: readonly Happening[]; bars: readonly DayBar[]; reaction: Reading;
  /** The median move of all shares, or of all coins, on the last day. */ marketBps: number | null; ahead: readonly string[];
}
/** What a whole market fell in a day, for shares and for coins, to be a shock: moderate, elevated, high, critical. */
const SHOCK = { us_equity: [200, 300, 500, 800], crypto: [500, 800, 1500, 2500] } as const;
export function shockPoints(moveBps: number | null, kind: keyof typeof SHOCK): number { const fell = -(moveBps ?? 0), k = SHOCK[kind].filter(b => fell >= b).length; return [0, 2, 4, 6, 9][k]!; }

export function riskOf(i: RiskInput, kind: keyof typeof SHOCK, asOf: string, r: IntelRules, before: Before = {}): Found {
  const on: Trigger[] = [], { overall, stories, happened, bars } = i, v = overall.value, was = i.before.day3 ?? null;
  add(on, v !== null && was !== null && v <= was - 25, { key: 'worsening', words: 'The overall reading is falling', points: 2, matters: 'What is said and filed about it got worse within three days.', evidence: overall.evidence.slice(0, 5) });
  const recent = recentStories(stories, asOf, r), isToday = (s: StoryRow): boolean => hoursBetween(s.firstSeen, asOf) <= 24, bad = recent.filter(s => (pushOf(s, i.usual) ?? 0) < -0.1), today = bad.filter(isToday), yesterday = bad.filter(s => { const h = hoursBetween(s.firstSeen, asOf); return h > 24 && h <= 48; });
  // Three stories of one site each are no news that spreads: ten sites have to have it. A name with a hundred stories a day has three bad ones on most days: they have to be a fifth of the day's reports.
  const reports = (all: readonly StoryRow[]): number => all.reduce((n, s) => n + s.sites, 0);
  add(on, today.length >= 3 && today.length >= 2 * yesterday.length && reports(today) >= 10 && 5 * reports(today) >= reports(recent.filter(isToday)), { key: 'coverage', words: 'More bad coverage than the day before', points: 2, matters: 'Bad news that spreads can be the first sign of more to come.', evidence: today.slice(0, 5).map(s => ({ kind: 'story', id: s.id })) });
  add(on, i.insiders.level === 'several sold' && (i.insiders.value ?? 0) < 0, { key: 'insiders', words: 'Several insiders sold within 30 days', points: 2, matters: 'Several people who know the company sold at about the same time. They may have had other reasons.', evidence: i.insiders.evidence.slice(0, 5) });
  const groups = new Map<string, { points: number; evidence: Evidence[] }>();
  for (const h of happened) {
    const g = h.direction < 0 ? GRAVE[h.type] : undefined;
    if (!g) continue;
    const points = h.sure || h.sites >= 10 ? g[1] : Math.max(1, h.sites >= 5 ? Math.ceil(g[1] / 2) : Math.floor(g[1] / 2)), had = groups.get(g[0]);
    groups.set(g[0], { points: Math.max(points, had?.points ?? 0), evidence: [...had?.evidence ?? [], h.evidence] });
  }
  for (const [key, g] of groups) on.push({ key, words: GROUPS[key]![0], matters: GROUPS[key]![1], ...g });
  const left = happened.filter(h => h.type === 'departure');
  add(on, left.length >= 2 || left.some(h => h.weight === 3), { key: 'management', words: 'Leaders are leaving', points: 2, matters: 'Leaders who go at once or unplanned can point to a dispute or a change of course.', evidence: left.map(h => h.evidence) });
  const both = contradiction(recentStories(stories, asOf, r));
  add(on, both !== null || overall.direction === 'mixed', { key: 'conflict', words: 'The evidence contradicts itself', points: 1, matters: 'Until it clears up, no reading of it is worth much.', evidence: overall.evidence.slice(0, 5) });
  const week = usualDay(bars, 5), usual = usualDay(bars), last = bars.at(-1);
  add(on, week !== null && usual !== null && usual > 0 && week >= 2 * usual, { key: 'uncertainty', words: 'The price swings twice as much as usual', points: 2, matters: 'The market itself is less sure what it is worth.', evidence: last ? [{ kind: 'bar', id: last.day }] : [] });
  add(on, (i.reaction.value ?? 0) <= -75, { key: 'price', words: 'The price fell far more than its sector', points: 1, matters: 'Others may know or fear more than the news says.', evidence: i.reaction.evidence });
  // A market that falls moves every name: it makes an own risk larger and opens none by itself. The market has a finding of its own.
  add(on, on.length > 0 && shockPoints(i.marketBps, kind) >= 4, { key: 'market', words: 'The whole market fell sharply', points: 2, matters: 'In a falling market bad news weighs more.', evidence: [pricesOf(asOf)] });

  const nothing = !on.length && overall.value === null && !happened.length && !recentStories(stories, asOf, r).length;
  if (nothing) return { reading: noReading('risk', 'No news, filing or insider trade to judge by.'), triggers: [], level: 'low', strength: 0, body: null };
  const against: string[] = [];
  if (v !== null && v >= 20) against.push(`The overall reading is still ${signed(v)}.`);
  if (happened.some(h => h.direction < 0) && !happened.some(h => h.direction < 0 && h.sure)) against.push('No filing confirms it. It is only reported.');
  if ((i.reaction.value ?? 0) >= 0 && i.reaction.value !== null && happened.some(h => h.direction < 0)) against.push('The price has not fallen against its sector since.');
  if (happened.some(h => h.direction > 0)) against.push(`There is good news as well: ${listed([...new Set(happened.filter(h => h.direction > 0).map(h => wordsOf(h.type).toLowerCase()))].slice(0, 3))}.`);
  return risk(on, against, i.ahead, [...happened.map(h => h.at), ...stories.map(s => s.lastSeen)], asOf, r, before);
}
/** The reading and the text of a risk, from the triggers that are on. */
function risk(on: readonly Trigger[], against: string[], ahead: readonly string[], times: readonly string[], asOf: string, r: IntelRules, before: Before): Found {
  const triggers = most(on), points = triggers.reduce((n, t) => n + t.points, 0), level = levelOf(points), strength = Math.min(100, points * 10);
  const reading: Reading = {
    reading: 'risk', value: strength, level, direction: directionOf(strength, before, r, 'worse'), freshness: freshnessOf(newestOf(times), asOf, r), why: null,
    parts: triggers.length ? triggers.map(t => ({ label: t.words, value: plural(t.points, 'point') })) : [{ label: 'Triggers', value: 'none is on' }], evidence: evidenceFrom(triggers),
  };
  const body = level === 'low' ? null : {
    matters: triggers.slice(0, 2).map(t => t.matters).join(' '), triggers: triggers.map(t => t.words), evidence: evidenceFrom(triggers), against: against.length ? against : ['Nothing in our sources speaks against it, which is not the same as nothing.'], ahead: [...ahead],
    risks: triggers.slice(2).map(t => t.matters), ends: `It ends when none of these has been so for a day. Company events count for up to ${r.events.days} days.`,
  };
  return { reading, triggers, level, strength, body };
}

export interface MarketRiskInput { kind: keyof typeof SHOCK; /** Of all its names, on the last day. */ moveBps: number | null; /** Names with a risk that is elevated or more, and all with a risk reading. */ carrying: readonly string[]; covered: number; mood: MoodRow | null; ahead: readonly string[]; newest: string | null }
/** The risk of the whole market, or of crypto as a whole. The mood stands here and at no single coin. */
export function marketRisk(i: MarketRiskInput, asOf: string, r: IntelRules, before: Before = {}): Found {
  const on: Trigger[] = [], shock = shockPoints(i.moveBps, i.kind), what = i.kind === 'crypto' ? 'coins' : 'shares';
  if (i.moveBps === null && !i.covered && !i.mood) return { reading: noReading('risk', 'Nothing to judge by yet.'), triggers: [], level: 'low', strength: 0, body: null };
  add(on, shock > 0, { key: 'shock', words: `Most ${what} fell sharply in one day`, points: shock, matters: 'What moves everything at once says little about a single name.', evidence: [pricesOf(asOf)] });
  add(on, i.covered >= 10 && i.carrying.length * 5 >= i.covered, { key: 'many', words: `One in five ${what} or more carries a risk`, points: 2, matters: 'Risks that come together are seldom apart from each other.', evidence: i.carrying.slice(0, 8).map(s => ({ kind: 'reading', id: `${s}:risk` })) });
  add(on, i.kind === 'crypto' && i.mood !== null && i.mood.value <= 20, { key: 'mood', words: 'The mood of crypto as a whole is extreme fear', points: 2, matters: 'It follows falling prices as much as it leads them.', evidence: i.mood ? [{ kind: 'mood', id: i.mood.id }] : [] });
  add(on, i.kind === 'crypto' && i.mood !== null && i.mood.value >= 85, { key: 'greed', words: 'The mood of crypto as a whole is extreme greed', points: 2, matters: 'Prices that rest on mood can turn with it.', evidence: i.mood ? [{ kind: 'mood', id: i.mood.id }] : [] });
  const found = risk(on, i.covered && i.carrying.length * 5 < i.covered ? [`Only ${i.carrying.length} of ${i.covered} ${what} carry a risk of their own.`] : [], i.ahead, i.newest ? [i.newest] : [], asOf, r, before);
  if (i.moveBps !== null) {
    found.reading.parts.push({ label: `Median move of all ${what}, last day`, value: signedPct(BigInt(whole(i.moveBps)), 1) });
    if (!shock) found.reading.evidence.push(pricesOf(asOf));
  }
  if (i.kind === 'crypto' && i.mood) found.reading.parts.push({ label: 'Fear and Greed, crypto as a whole', value: [`${i.mood.value} of 100`, moodWord(i.mood.label)].filter(Boolean).join(', ') });
  return found;
}

const GOOD_EVENTS = ['contract', 'deal', 'launch', 'approval', 'buyback', 'guidance_up', 'upgrade'];
export interface OpportunityInput extends RiskInput { sector: Reading; risk: Found; confidence: Reading; /** The day of its next results, when one is known. */ nextResults: string | null }
export function opportunityOf(i: OpportunityInput, asOf: string, r: IntelRules, before: Before = {}): Found {
  const on: Trigger[] = [], { overall, happened, bars, insiders, sector, reaction } = i, v = overall.value, was = i.before.day3 ?? null;
  if (i.risk.reading.value === null) return { reading: noReading('opportunity', 'No news, filing or insider trade to judge by.'), triggers: [], level: 'opportunity', strength: 0, body: null };
  const improved = v !== null && was !== null && v >= was + 25 && v >= 15;
  add(on, improved, { key: 'improving', words: 'The overall reading is rising', points: 25, matters: 'What is said and filed about it got better within three days.', evidence: overall.evidence.slice(0, 5) });
  add(on, (insiders.value ?? 0) >= 30, { key: 'insiders', words: 'Insiders bought with their own money', points: insiders.level === 'several bought' ? 35 : 25, matters: 'People who know the company well put their own money in.', evidence: insiders.evidence.slice(0, 5) });
  const far = bars.at(-61), long = moveBps(far, bars.at(-1));
  add(on, long !== null && long <= -1500 && v !== null && v >= 15 && was !== null && v >= was + 15, { key: 'recovery', words: 'Better after a long weakness', points: 20, matters: 'The price has fallen for months and what is said about it now improves.', evidence: bars.length ? [{ kind: 'bar', id: bars.at(-1)!.day }] : [] });
  add(on, (sector.value ?? 0) >= 25 && sector.direction !== 'deteriorating', { key: 'sector', words: 'Its sector is doing well', points: 10, matters: 'News about others of its kind is good as well.', evidence: sector.evidence.slice(0, 3) });
  const newest = happened[0], grave = happened.some(h => h.direction < 0 && ['accounting', 'distress'].includes(GRAVE[h.type]?.[0] ?? ''));
  add(on, (reaction.value ?? 0) <= -60 && !grave && newest !== undefined && newest.weight <= 2, { key: 'harsh', words: 'The price may have fallen more than the news says', points: 15, matters: 'A fall far beyond the usual after news of moderate weight is sometimes too much, and sometimes right.', evidence: reaction.evidence });
  const good = happened.filter(h => h.direction > 0 && GOOD_EVENTS.includes(h.type) && daysBetween(h.at, asOf) <= 14), quiet = good.filter(h => h.weight >= 2 && h.sites <= 3 || (h.sure && h.evidence.kind === 'event' && h.weight >= 2 && !i.stories.some(s => s.eventType === h.type)));
  add(on, good.length > 0, { key: 'development', words: `New for the company: ${listed([...new Set(good.map(h => wordsOf(h.type).toLowerCase()))].slice(0, 2))}`, points: Math.min(25, 5 + 10 * Math.max(0, ...good.map(h => h.weight - 1)) + (good.some(h => h.sure) ? 5 : 0)), matters: 'It may add to what the company earns. How much is not known here.', evidence: good.slice(0, 5).map(h => h.evidence) });
  add(on, quiet.length > 0, { key: 'unnoticed', words: 'Few have reported its good news yet', points: 10, matters: 'News that few have read may not be in the price yet.', evidence: quiet.slice(0, 3).map(h => h.evidence) });

  const grown = reaction.value !== null && reaction.value >= 40, atRisk = LEVELS.indexOf(i.risk.level as Level) >= 3, triggers = most(on);
  // Beside a high risk nothing is called an opportunity, whatever speaks for it.
  const added = clamp(triggers.reduce((n, t) => n + t.points, 0), 100), strength = atRisk ? Math.min(OPENS_FROM - 1, whole(added / 2)) : added, against: string[] = [];
  if (i.risk.level !== 'low') against.push(`There is a risk as well, ${i.risk.level}: ${listed(i.risk.triggers.slice(0, 3).map(t => t.words.charAt(0).toLowerCase() + t.words.slice(1)))}.`);
  if (grown) against.push('The price has already risen on it, so part of it may be paid for.');
  if (good.length && !good.some(h => h.sure)) against.push('No filing confirms it. It is only reported.');
  if ((i.confidence.value ?? 0) < 50) against.push('There is little evidence to go by.');
  if (long !== null && long <= -1500) against.push(`The price is ${signedPct(BigInt(long), 1)} over 60 sessions. Those who sold may have been right.`);
  if (sector.value !== null && sector.value <= -15) against.push(`Its sector reads ${signed(sector.value)}.`);
  if (happened.some(h => h.direction < 0)) against.push(`There is bad news as well: ${listed([...new Set(happened.filter(h => h.direction < 0).map(h => wordsOf(h.type).toLowerCase()))].slice(0, 3))}.`);
  if (!against.length) against.push('Nothing in our sources speaks against it, which is not the same as nothing.');
  const ahead = [...(i.nextResults ? [`Results, ${ukDay(`${i.nextResults}T12:00:00Z`, asOf)}`] : []), ...i.ahead];
  const reading: Reading = {
    reading: 'opportunity', value: strength, level: null, direction: directionOf(strength, before, r), freshness: freshnessOf(newestOf([...happened.map(h => h.at), ...i.stories.map(s => s.lastSeen)]), asOf, r), why: null,
    parts: triggers.length ? [...triggers.map(t => ({ label: t.words, value: plural(t.points, 'point') })), ...(atRisk ? [{ label: 'Held down', value: `its risk is ${i.risk.level}` }] : [])] : [{ label: 'Triggers', value: 'none is on' }], evidence: evidenceFrom(triggers),
  };
  const body = strength < OPENS_FROM ? null : {
    matters: triggers.slice(0, 2).map(t => t.matters).join(' '), triggers: triggers.map(t => t.words), evidence: evidenceFrom(triggers), against, ahead, risks: i.risk.triggers.slice(0, 4).map(t => t.words),
    ends: 'It ends when less than this has been so for a day, or when its risk becomes high.',
  };
  return { reading, triggers, level: 'opportunity', strength, body };
}

export interface OpenFinding { id: string; kind: 'risk' | 'opportunity'; subject: string; level: string; strength: number; body: FindingBody; openedAt: string; changedAt: string }
export type Step =
  | { do: 'open' | 'change'; row: OpenFinding }
  | { do: 'close'; id: string; why: string };
/**
 * What becomes of a subject's finding. It opens and changes at once. It closes only when it is off now, was off a day ago as well, and nothing
 * changed in it for a day: one that comes and goes within hours is one finding and one word to the Owner. `changedAt` is when its level, its
 * triggers or its strength (by 15) last changed. `dayAgo`: its reading a day before.
 */
export function follow(kind: OpenFinding['kind'], subject: string, open: OpenFinding | null, now: Found, dayAgo: number | null | undefined, asOf: string): Step | null {
  const { body, level, strength } = now, low = (n: string): string => n.charAt(0).toLowerCase() + n.slice(1);
  if (!open) return body ? { do: 'open', row: { id: `${kind}:${subject}:${asOf}`, kind, subject, level, strength, body: { changed: `New: ${listed(body.triggers.map(low))}.`, ...body }, openedAt: asOf, changedAt: asOf } } : null;
  if (!body) {
    const off = kind === 'risk' ? levelOf((dayAgo ?? 0) / 10) === 'low' : (dayAgo ?? 0) < OPENS_FROM;
    return off && hoursBetween(open.changedAt, asOf) >= 24 ? { do: 'close', id: open.id, why: whyClosed(kind, open, now) } : null;
  }
  const fresh = body.triggers.filter(t => !open.body.triggers.includes(t)), gone = open.body.triggers.filter(t => !body.triggers.includes(t));
  // Its text can go on changing, a day ahead or one more counterargument: the row follows, and that is no change to tell of.
  if (level === open.level && !fresh.length && !gone.length && Math.abs(strength - open.strength) < 15) return textOf(body) === textOf(open.body) ? null : { do: 'change', row: { ...open, body: { changed: open.body.changed, ...body } } };
  const words = [level !== open.level ? `Went from ${open.level} to ${level}.` : null, fresh.length ? `New: ${listed(fresh.map(low))}.` : null, gone.length ? `No longer so: ${listed(gone.map(low))}.` : null].filter(w => w !== null);
  return { do: 'change', row: { ...open, level, strength, body: { changed: words.join(' ') || `Its strength went from ${open.strength} to ${strength}.`, ...body }, changedAt: asOf } };
}
const textOf = (b: Omit<FindingBody, 'changed'>): string => JSON.stringify([b.matters, b.triggers, b.evidence.map(e => `${e.kind} ${e.id}`), b.against, b.ahead, b.risks, b.ends]);
function whyClosed(kind: OpenFinding['kind'], open: OpenFinding, now: Found): string {
  const still = now.triggers.map(t => t.words), gone = open.body.triggers.filter(t => !still.includes(t));
  if (now.reading.value === null) return 'There is no more news, filing or trade to judge it by.';
  return gone.length ? `No longer so for a day: ${listed(gone.map(t => t.charAt(0).toLowerCase() + t.slice(1)))}.` : kind === 'risk' ? 'Its level has been low for a day.' : 'It has been too weak for a day.';
}
