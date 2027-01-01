// What the stored rows say about one name (docs/36-intelligence.md section 4). Every weight here is ours: chosen by judgement, not proven.
// Each function gets rows that `asKnown` has already cut at the time asked about, and says "no reading" and why when there is too little.
import { changeBps } from '../discover.ts';
import { parseDecimal } from '../decimal.ts';
import { signedPct, ukDay } from '../format.ts';
import {
  DAY, FUNDAMENTALS_COUNTS, HOUR, clamp, daysBetween, directionOf, freshnessOf, hoursBetween, listed, matterOf, median, newestOf, noReading, plural, signed, sum, whole, wordsOf,
  type Before, type CountRow, type DayBar, type Evidence, type EventRow, type InsiderRow, type IntelRules, type Part, type Reading, type StoryRow,
} from './rows.ts';

/** As much as this many ordinary pieces of evidence that say nothing: one good story is not +100. */
const DOUBT = 2;
/** A story carried by many sites weighs more, but never more than this many times one that a single site has. */
const MOST_FOR_SITES = 4;
/** A tone this far from the name's own usual one says as much as a tone can, which is half of what a known kind of event says. */
const TONE_SPAN = 4, TONE_SAYS = 0.5;
/** One name in so many must have a reading before a sector or a market has one: a few loud ones are not all shares. */
const ONE_IN = 4;
const MOST_EVIDENCE = 20;
/** The prices of many names at once, as they were known that day: what rests on them has to say so, or nobody could hold them back from a model (ADR-037). */
export const pricesOf = (asOf: string): Evidence => ({ kind: 'bar', id: asOf.slice(0, 10) });
const evidenceOf = (kind: Evidence['kind'], ids: readonly string[]): Evidence[] => ids.slice(0, MOST_EVIDENCE).map(id => ({ kind, id }));
const pct = (share: number): string => `${Math.round(share * 100)}%`;

// ---------- news ----------

/** The name's usual tone, from the hours of the 30 days before. Null before enough days are known. */
export function usualTone(counts: readonly CountRow[], asOf: string, r: IntelRules): number | null {
  const own = counts.filter(c => daysBetween(c.hour, asOf) < r.momentum.baseline_days && c.articles > 0), articles = sum(own.map(c => c.articles));
  return knownDays(counts, asOf, r).length < r.momentum.min_days || articles === 0 ? null : sum(own.map(c => c.toneSum)) / articles;
}
/** Which way a story points, from -1 to 1: by its kind of event, or else by its tone against the usual one. Null when neither can say. */
export const pushOf = (s: StoryRow, usual: number | null): number | null =>
  (s.direction === 1 || s.direction === -1 ? s.direction : s.tone === null || usual === null ? null : clamp((s.tone - usual) / TONE_SPAN) * TONE_SAYS);
const weightOf = (s: StoryRow, r: IntelRules): number => (r.stories.standing_weight[s.bestStanding] ?? 0) * Math.min(Math.log2(1 + s.sites), MOST_FOR_SITES);
/** A story counts from when it was first seen: a copy of tomorrow makes nothing new of it. */
export const recentStories = (stories: readonly StoryRow[], asOf: string, r: IntelRules): StoryRow[] =>
  stories.filter(s => hoursBetween(s.firstSeen, asOf) <= r.stories.too_old_hours).sort((a, b) => (a.firstSeen < b.firstSeen ? 1 : a.firstSeen > b.firstSeen ? -1 : a.id < b.id ? -1 : 1));

/** The matter about which stories first seen within a day of each other point both ways, or null. */
export function contradiction(stories: readonly StoryRow[]): string | null {
  const sided = stories.filter(s => s.eventType !== null && s.eventType !== 'other' && (s.direction === 1 || s.direction === -1));
  const two = sided.find(a => a.direction === 1 && sided.some(b => b.direction === -1 && matterOf(b.eventType!) === matterOf(a.eventType!) && Math.abs(hoursBetween(a.firstSeen, b.firstSeen)) <= 24));
  return two ? matterOf(two.eventType!) : null;
}

export interface News { reading: Reading; /** From 0 to 1: how far the stories point one way. */ agree: number; sites: number }
export function newsOf(stories: readonly StoryRow[], usual: number | null, asOf: string, r: IntelRules, before: Before = {}): News {
  const recent = recentStories(stories, asOf, r), sided = recent.flatMap(s => { const push = pushOf(s, usual); return push === null ? [] : [{ s, push, base: weightOf(s, r) }]; });
  const evidence = evidenceOf('story', recent.map(s => s.id)), freshness = freshnessOf(newestOf(recent.map(s => s.lastSeen)), asOf, r), sites = sum(recent.map(s => Math.min(s.sites, 5)));
  const parts: Part[] = recent.length ? [{ label: 'Stories in 3 days', value: String(recent.length) }, { label: 'Reports by independent sites', value: String(sum(recent.map(s => s.sites))) }] : [];
  if (sided.length < r.stories.min_stories) {
    const why = !recent.length ? 'No stories in 3 days.' : `${plural(sided.length, 'story', 'stories')} in 3 days that point${sided.length === 1 ? 's' : ''} either way. ${r.stories.min_stories} are needed.`;
    return { reading: noReading('news', why, parts, evidence, freshness), agree: 0, sites };
  }
  // A few loud stories among many silent ones are no strong reading. By reports and not by `weightOf`, which stops at 15 sites: what 148 sites carry would drown in 80 small stories.
  const reports = sum(recent.map(s => s.sites)), saying = sum(sided.map(x => x.s.sites));
  if (2 * saying < reports) return { reading: noReading('news', `${saying} of ${reports} reports in 3 days point either way. Half are needed.${usual === null ? ' More of its usual news has to be known first.' : ''}`, parts, evidence, freshness), agree: 0, sites };
  const now = sided.map(x => ({ ...x, w: x.base * 0.5 ** (hoursBetween(x.s.firstSeen, asOf) / r.stories.half_life_hours) }));
  // The age weighs one story against another; how much there is to go by doesn't fade, or every hour would say something new.
  const all = sum(now.map(x => x.w)), solid = sum(now.map(x => x.base)), way = sum(now.map(x => x.w * x.push)), sure = sum(now.map(x => x.w * Math.abs(x.push)));
  const value = all > 0 ? whole(100 * (way / all) * (solid / (solid + DOUBT))) : 0, agree = sure > 0 ? Math.abs(way) / sure : 0;
  const good = sided.filter(x => x.push > 0.1).length, bad = sided.filter(x => x.push < -0.1).length, both = contradiction(recent);
  const tones = recent.flatMap(s => (s.tone === null ? [] : [s.tone])), off = usual === null || !tones.length ? null : sum(tones) / tones.length - usual;
  parts.push({ label: 'Which way', value: `${good} good, ${bad} bad, ${recent.length - good - bad} neither` }, { label: 'Strength', value: strengthOf(value) }, { label: 'How far they agree', value: pct(agree) });
  if (off !== null) parts.push({ label: 'Tone against its own 30 days', value: Math.abs(off) < 0.05 ? 'as usual' : `${Math.abs(off).toFixed(1)} ${off > 0 ? 'better' : 'worse'}` });
  if (before.day1 != null) parts.push({ label: 'Since yesterday', value: signed(value - before.day1) });
  const pace = paceOf(value, before);
  if (pace) parts.push({ label: 'Pace', value: pace });
  if (both) parts.push({ label: 'Contradiction', value: `Stories point both ways: ${wordsOf(both === 'outlook' ? 'guidance_up' : both).replace(' raised', '').toLowerCase()}` });
  return { reading: { reading: 'news', value, level: null, direction: both ? 'mixed' : directionOf(value, before, r), freshness, why: null, parts, evidence }, agree, sites };
}
/**
 * A name's news without a story, or with too few, once it is known how much was read: that nothing was written is only known of hours that were read
 * (INT-031). `files`: how many of GDELT's files of the last 72 whole hours. Four fifths of them are as good as all, as for a day of the news momentum.
 */
export function asRead(news: Reading, files: number, r: IntelRules): Reading {
  const hours = Math.round(files * 24 / FILES_A_DAY);
  if (news.value !== null || enoughRead(files, r)) return news;
  const of = `${hours} of the last ${r.stories.too_old_hours} hours`;
  return { ...news, why: hours === 0 ? 'The news of the last 3 days was not read.' : news.evidence.length ? `${news.why} Only ${of} were read.` : `No stories in the ${of} that were read.` };
}
export const enoughRead = (files: number, r: IntelRules): boolean => files >= r.stories.too_old_hours * FILES_A_DAY / 24 * KNOWN;
const strengthOf = (v: number): string => { const a = Math.abs(v); return a >= 60 ? 'strong' : a >= 25 ? 'clear' : a >= 10 ? 'slight' : 'faint'; };
/** Whether the last day moved it faster than the two days before did. */
export function paceOf(now: number, { day1, day3 }: Before): string | null {
  if (day1 == null || day3 == null) return null;
  const last = Math.abs(now - day1), earlier = Math.abs(day1 - day3) / 2;
  return last >= earlier + 5 ? 'gathering speed' : last + 5 <= earlier ? 'slowing' : 'steady';
}

// ---------- momentum ----------

/** A day is known when at least four fifths of its 96 files were read. */
const FILES_A_DAY = 96, KNOWN = 0.8;
interface DayBlock { stories: number; files: number; at: (from: number, to: number) => number }
/** The days before the last 24 hours, each 24 hours long and counted back from the last whole hour. */
function blocks(counts: readonly CountRow[], asOf: string, days: number): DayBlock[] {
  const end = Math.floor(Date.parse(asOf) / HOUR) * HOUR, out = Array.from({ length: days + 1 }, () => ({ stories: 0, files: 0, hours: new Map<number, number>() }));
  for (const c of counts) {
    const back = (end - Date.parse(c.hour)) / HOUR - 1, block = out[Math.floor(back / 24)];
    if (back < 0 || !block) continue;
    block.stories += c.stories; block.files += c.files; block.hours.set(back % 24, (block.hours.get(back % 24) ?? 0) + c.stories);
  }
  return out.map(b => ({ stories: b.stories, files: b.files, at: (from, to) => sum(Array.from({ length: to - from }, (_, k) => b.hours.get(from + k) ?? 0)) }));
}
const isKnown = (b: DayBlock): boolean => b.files >= FILES_A_DAY * KNOWN;
export const knownDays = (counts: readonly CountRow[], asOf: string, r: IntelRules): DayBlock[] => blocks(counts, asOf, r.momentum.baseline_days).slice(1).filter(isKnown);

const few = (n: number): string => (n === 0 ? 'none' : Number.isInteger(n) ? String(n) : n < 0.1 ? 'hardly any' : n.toFixed(1));
/** News volume in times the median day of the 30 before, never against less than one story a day. The day before counts in none of them. */
export function momentumOf(stories: readonly StoryRow[], counts: readonly CountRow[], asOf: string, r: IntelRules): Reading {
  const [today, ...earlier] = blocks(counts, asOf, r.momentum.baseline_days), known = earlier.filter(isKnown);
  if (!today || !isKnown(today)) return noReading('momentum', 'The last 24 hours of news were not read whole.');
  if (known.length < r.momentum.min_days) return noReading('momentum', `${plural(known.length, 'day')} of news known. ${r.momentum.min_days} are needed to say what is usual.`);
  const usual = median(known.map(b => b.stories))!, value = Math.round(10 * today.stories / Math.max(1, usual)) / 10;
  const mean = (hours: number): number => sum(known.map(b => b.at(0, hours))) / known.length;
  const line = (label: string, n: number, was: number): Part => ({ label, value: `${plural(n, 'story', 'stories')}, usually ${few(Math.round(was * 10) / 10)}` });
  const week = earlier.slice(0, 6), before = sum(week.filter(isKnown).map(b => b.stories)) / Math.max(1, week.filter(isKnown).length);
  const parts = [line('Last hour', today.at(0, 1), mean(1)), line('6 hours', today.at(0, 6), mean(6)), line('24 hours', today.stories, usual)];
  if (week.every(isKnown)) parts.push(line('7 days', today.stories + sum(week.map(b => b.stories)), usual * 7));
  parts.push({ label: 'Attention', value: today.stories >= 1.5 * before && today.stories - before >= 2 ? 'rising' : today.stories <= before / 2 && before - today.stories >= 2 ? 'falling' : 'steady' });
  const running = stories.filter(s => hoursBetween(s.lastSeen, asOf) <= 24), long = running.filter(s => hoursBetween(s.firstSeen, asOf) >= 48).length, fresh = running.filter(s => hoursBetween(s.firstSeen, asOf) <= 6 && s.sites >= 5).length;
  const widest = Math.max(0, ...running.map(s => s.sites));
  if (widest) parts.push({ label: 'Widest story', value: plural(widest, 'independent site') });
  if (fresh) parts.push({ label: 'Breaking', value: `${plural(fresh, 'new story', 'new stories')} on five sites or more within 6 hours` });
  if (long) parts.push({ label: 'Still running', value: `${plural(long, 'story', 'stories')} from two days ago or more` });
  const level = value >= r.momentum.unusual_times && today.stories >= r.momentum.min_stories ? 'unusual' : value >= 1.5 && today.stories >= 2 ? 'busy' : usual >= 2 && value <= 0.5 ? 'quiet' : 'usual';
  const last = counts.reduce((a, c) => (c.hour > a ? c.hour : a), '');
  return { reading: 'momentum', value, level, direction: null, freshness: freshnessOf(new Date(Date.parse(last) + HOUR).toISOString(), asOf, r), why: null, parts, evidence: evidenceOf('story', recentStories(running, asOf, r).map(s => s.id)) };
}

// ---------- insiders ----------

const ROLE: Readonly<Record<string, number>> = { ceo: 1.5, cfo: 1.5, officer: 1, director: 1, owner: 0.5, other: 0.5 };
/** Weights fall by half in this many days. */
const TRADE_HALF_LIFE = 45;
const CLUSTER = 3, CLUSTER_DAYS = 30;
/** A purchase says more than a sale, for which there are a hundred reasons. */
const SALE_SAYS = 0.5;
/** From this share of what a person held, a sale counts without others beside it. */
const LARGE_SALE = 0.25, LARGE_PURCHASE = 0.2;
const amount = (cents: number): string => { const usd = cents / 100; return usd >= 1e9 ? `$${(usd / 1e9).toFixed(1)} billion` : usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)} million` : usd >= 1e3 ? `$${Math.round(usd / 1e3)},000` : 'under $1,000'; };
const units = (text: string | null): bigint | null => { try { return text === null ? null : parseDecimal(text, 'round'); } catch { return null; } };
const people = (n: number): string => plural(n, 'person', 'people');

interface Side { key: string; role: string; cents: number; /** Of what was held before; null when the form doesn't say. */ share: number | null; last: string; ids: string[] }
/** The most people on one side within 30 days. */
function mostTogether(trades: readonly InsiderRow[]): number {
  return Math.max(0, ...trades.map(t => new Set(trades.filter(x => { const d = (Date.parse(x.tradedOn) - Date.parse(t.tradedOn)) / DAY; return d >= 0 && d < CLUSTER_DAYS; }).map(x => x.personKey)).size));
}
function sidesOf(trades: readonly InsiderRow[], bought: boolean): Side[] {
  return [...new Set(trades.map(t => t.personKey))].map(key => {
    const rows = trades.filter(t => t.personKey === key);
    return { key, role: rows[0]!.role, cents: sum(rows.map(t => t.valueCents ?? 0)), share: shareOf(rows, bought), last: rows.at(-1)!.tradedOn, ids: rows.map(t => t.id) };
  });
}
/**
 * How much of what a person held was bought or sold. Null when a form doesn't say, and when the lines don't follow from each other: what is held
 * directly and what a trust holds are counted apart, and both sales against the holding of one would say anything.
 */
function shareOf(rows: readonly InsiderRow[], bought: boolean): number | null {
  const steps = rows.flatMap(t => { const qty = units(t.qty), after = units(t.heldAfter); return qty === null || after === null ? [] : [{ qty: bought ? qty : -qty, after }]; }).sort((a, b) => (a.after === b.after ? 0 : (a.after < b.after) === bought ? -1 : 1));
  if (steps.length < rows.length || steps.some((s, k) => k > 0 && s.after !== steps[k - 1]!.after + s.qty)) return null;
  const moved = steps.reduce((n, s) => n + s.qty, 0n), held = steps.at(-1)!.after - moved, size = bought ? moved : -moved;
  return held < 0n ? null : held === 0n ? 1 : Number(size * 10_000n / held) / 10_000;
}
const inOrder = (a: InsiderRow, b: InsiderRow): number => { const [x, y] = [a, b].map(t => `${t.tradedOn} ${t.filedAt} ${t.id}`) as [string, string]; return x < y ? -1 : x > y ? 1 : 0; };
/**
 * What the people who run a company did with their own money: purchases and sales on the open market in 90 days that no plan had set.
 * Somebody who trades in the same month every year says nothing by it and is left out. Awards, options, tax and gifts count for nothing.
 */
export function insidersOf(given: readonly InsiderRow[], asOf: string, r: IntelRules, before: Before = {}): Reading {
  const rows = [...given].sort(inOrder), inTime = rows.filter(t => { const d = daysBetween(`${t.tradedOn}T00:00:00Z`, asOf); return d >= 0 && d <= r.insiders.days; }), open = rows.filter(t => t.kind === 'buy' || t.kind === 'sale');
  const month = (t: InsiderRow, back = 0): string => `${t.personKey} ${Number(t.tradedOn.slice(0, 4)) - back}-${t.tradedOn.slice(5, 7)}`, months = new Set(open.map(t => month(t)));
  const routine = new Set(inTime.filter(t => (t.kind === 'buy' || t.kind === 'sale') && Array.from({ length: r.insiders.routine_years }, (_, k) => month(t, k + 1)).every(m => months.has(m))).map(t => t.personKey));
  // One trade that two people report together, a fund and its owner, is one trade.
  const first = new Map<string, string>();
  const own = inTime.filter(t => {
    if (t.kind !== 'buy' && t.kind !== 'sale') return false;
    const key = [t.accession, t.kind, t.qty, t.price, t.tradedOn].join('|'), who = first.get(key);
    if (who === undefined) first.set(key, t.personKey);
    return who === undefined || who === t.personKey;
  });
  const used = own.filter(t => t.planned !== 1 && !routine.has(t.personKey)), buys = used.filter(t => t.kind === 'buy'), sales = used.filter(t => t.kind === 'sale');
  const buyers = sidesOf(buys, true), sellers = sidesOf(sales, false), buyCluster = mostTogether(buys), saleCluster = mostTogether(sales);
  const planned = own.filter(t => t.planned === 1).length, others = inTime.length - inTime.filter(t => t.kind === 'buy' || t.kind === 'sale').length;
  const parts: Part[] = [];
  if (buyers.length) parts.push({ label: 'Bought on the open market', value: `${people(buyers.length)}, ${amount(sum(buyers.map(b => b.cents)))}` });
  const heavy = sellers.filter(s => saleCluster >= CLUSTER || (s.share !== null && s.share >= LARGE_SALE));
  if (sellers.length) parts.push({ label: 'Sold on the open market', value: `${people(sellers.length)}, ${amount(sum(sellers.map(s => s.cents)))}${heavy.length ? '' : ', not counted: a sale alone is no bad news'}` });
  if (buyCluster >= CLUSTER) parts.push({ label: 'Together', value: `${buyCluster} bought within ${CLUSTER_DAYS} days` });
  if (saleCluster >= CLUSTER) parts.push({ label: 'Together', value: `${saleCluster} sold within ${CLUSTER_DAYS} days` });
  const known = rows.some(t => daysBetween(t.filedAt, asOf) >= 365), isFirst = (b: Side): boolean => known && !open.some(t => t.personKey === b.key && t.kind === 'buy' && !b.ids.includes(t.id));
  const firsts = buyers.filter(isFirst).length;
  if (firsts) parts.push({ label: 'First purchase', value: `by ${people(firsts)}, in the filings we looked at` });
  const most = Math.max(0, ...buyers.map(b => b.share ?? 0));
  if (most >= LARGE_PURCHASE) parts.push({ label: 'Largest purchase', value: most >= 1 ? 'at least doubled what the person held' : `${pct(most)} more than the person held` });
  const out = [...(routine.size ? [`${people(routine.size)} who trade in the same month every year`] : []), ...(planned ? [`${plural(planned, 'trade')} set by a plan`] : []), ...(others ? [plural(others, 'award, option, tax or gift entry', 'award, option, tax and gift entries')] : [])];
  if (out.length) parts.push({ label: 'Left out', value: listed(out) });

  const evidence = evidenceOf('insider', used.map(t => t.id)), freshness = freshnessOf(newestOf(used.map(t => t.filedAt)), asOf, r);
  if (!buyers.length && !heavy.length) return noReading('insiders', sellers.length ? 'Only sales, which say too little alone.' : `No trade by an insider in ${r.insiders.days} days that says anything.`, parts, evidence, freshness);
  const size = (cents: number): number => (cents >= r.insiders.large_value_usd * 100 ? 1.5 : cents >= 10_000_000 ? 1 : 0.5), fade = (s: Side): number => 0.5 ** (daysBetween(`${s.last}T00:00:00Z`, asOf) / TRADE_HALF_LIFE);
  const good = sum(buyers.map(b => (ROLE[b.role] ?? 0.5) * size(b.cents) * ((b.share ?? 0) >= LARGE_PURCHASE ? 1.5 : 1) * (isFirst(b) ? 1.25 : 1) * fade(b)));
  const bad = sum(heavy.map(s => SALE_SAYS * (ROLE[s.role] ?? 0.5) * size(s.cents) * ((s.share ?? 0) >= 2 * LARGE_SALE ? 1.5 : 1) * fade(s)));
  const value = whole(100 * (good - bad) / (good + bad + DOUBT));
  return { reading: 'insiders', value, level: buyCluster >= CLUSTER ? 'several bought' : saleCluster >= CLUSTER ? 'several sold' : null, direction: directionOf(value, before, r), freshness, why: null, parts, evidence };
}

// ---------- events ----------

/** One event that a filing and some stories tell, or two stories days apart, is one event: the surest row stands for all. */
export function onceEach(events: readonly EventRow[]): EventRow[] {
  const best = [...events].sort((a, b) => Number(b.standing === 'confirmed') - Number(a.standing === 'confirmed') || b.confidence - a.confidence || (a.announcedAt < b.announcedAt ? -1 : a.announcedAt > b.announcedAt ? 1 : a.id < b.id ? -1 : 1)), kept: EventRow[] = [];
  for (const e of best) if (!kept.some(k => matterOf(k.type) === matterOf(e.type) && k.direction === e.direction && Math.abs(hoursBetween(k.announcedAt, e.announcedAt)) <= 72)) kept.push(e);
  return kept.sort((a, b) => (a.announcedAt < b.announcedAt ? 1 : -1));
}
const standsFor = (e: EventRow, asOf: string): number => Math.max(0, 1 - daysBetween(e.announcedAt, asOf) / Math.max(1, e.lastsDays));
export const recentEvents = (events: readonly EventRow[], asOf: string, r: IntelRules): EventRow[] => onceEach(events.filter(e => daysBetween(e.announcedAt, asOf) < r.events.days && standsFor(e, asOf) > 0));

export function eventsOf(events: readonly EventRow[], asOf: string, r: IntelRules, before: Before = {}): Reading {
  const recent = recentEvents(events, asOf, r), sided = recent.filter(e => e.direction !== 0), w = (e: EventRow): number => e.weight * standsFor(e, asOf) * e.confidence / 100;
  const evidence = evidenceOf('event', recent.map(e => e.id)), freshness = freshnessOf(newestOf(recent.map(e => e.announcedAt)), asOf, r);
  const parts = [...recent].sort((a, b) => w(b) - w(a)).slice(0, 5).map(e => ({ label: wordsOf(e.type), value: `${e.direction > 0 ? 'good' : e.direction < 0 ? 'bad' : 'neither good nor bad'}, ${ukDay(e.announcedAt, asOf)}, ${e.standing === 'confirmed' ? 'from a filing' : 'reported, not confirmed'}` }));
  if (!sided.length) return noReading('events', recent.length ? 'What happened in 30 days points neither way.' : `No company event in ${r.events.days} days.`, parts, evidence, freshness);
  const value = whole(100 * sum(sided.map(e => e.direction * w(e))) / (sum(sided.map(w)) + DOUBT));
  return { reading: 'events', value, level: null, direction: directionOf(value, before, r), freshness, why: null, parts, evidence };
}

// ---------- market reaction ----------

/** What counts as something that happened: a company event, or a story of a known kind that three independent sites have and no event tells. */
export interface Happening { type: string; direction: -1 | 0 | 1; weight: number; at: string; sure: boolean; sites: number; evidence: Evidence }
export function happenings(stories: readonly StoryRow[], events: readonly EventRow[], asOf: string, r: IntelRules): Happening[] {
  const own = recentEvents(events, asOf, r), told = own.map((e): Happening => ({ type: e.type, direction: e.direction, weight: e.weight, at: e.announcedAt, sure: e.standing === 'confirmed', sites: e.standing === 'confirmed' ? 5 : Math.max(1, ...stories.filter(s => repeats(s, [e])).map(s => s.sites)), evidence: { kind: 'event', id: e.id } }));
  const heard = stories.filter(s => s.eventType !== null && s.eventType !== 'other' && s.direction !== null && s.sites >= 3 && daysBetween(s.firstSeen, asOf) < r.events.days && !repeats(s, own))
    .map((s): Happening => ({ type: s.eventType!, direction: s.direction!, weight: 1, at: s.firstSeen, sure: false, sites: s.sites, evidence: { kind: 'story', id: s.id } }));
  return [...told, ...heard].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.evidence.id < b.evidence.id ? -1 : 1));
}
/** Whether a story tells of one of these events once more. */
export const repeats = (s: StoryRow, events: readonly EventRow[]): boolean => s.eventType !== null && events.some(e => matterOf(e.type) === matterOf(s.eventType!) && Math.abs(hoursBetween(e.announcedAt, s.firstSeen)) <= 72);

const USUAL_SESSIONS = 60, LEAST_SESSIONS = 20, LOOK_BACK = 10;
export const moveBps = (from: DayBar | undefined, to: DayBar | undefined): number | null => { const m = changeBps(to?.close ?? null, from?.close ?? null); return m === null ? null : Number(m); };
/** The size of an ordinary day's move over the sessions before, in basis points. */
export function usualDay(bars: readonly DayBar[], sessions = USUAL_SESSIONS): number | null {
  const last = bars.slice(-sessions - 1), moves = last.slice(1).flatMap((b, k) => { const m = moveBps(last[k], b); return m === null ? [] : [Math.abs(m)]; });
  return moves.length < Math.min(LEAST_SESSIONS, sessions) ? null : sum(moves) / moves.length;
}
const lastIndex = (bars: readonly DayBar[], is: (b: DayBar) => boolean): number => { for (let k = bars.length - 1; k >= 0; k--) if (is(bars[k]!)) return k; return -1; };
/** The move between two days, from the last close on or before each. */
export function moveBetween(bars: readonly DayBar[], from: string, to: string): number | null {
  const a = bars[lastIndex(bars, b => b.day <= from)], b = bars[lastIndex(bars, x => x.day <= to)];
  return !a || !b || a.day === b.day ? null : moveBps(a, b);
}

/** How the price took the newest thing that happened. Shown beside the reading and never a part of it (INT-032). */
export function reactionOf(happened: readonly Happening[], bars: readonly DayBar[], others: readonly (readonly DayBar[])[], asOf: string, r: IntelRules): Reading {
  const none = (why: string, parts: Part[] = []): Reading => noReading('reaction', why, parts);
  // The newest that a whole session could answer: a name with news every hour would otherwise never have a reading.
  const first = bars.at(-LOOK_BACK - 1) ?? bars[0], inTime = happened.filter(x => first && x.at >= first.closedAt), h = inTime.find(x => x.at < bars.at(-1)!.closedAt) ?? inTime[0];
  if (!h) return none(`Nothing happened in the last ${LOOK_BACK} sessions that a price could answer.`);
  const what = [{ label: 'Since', value: `${wordsOf(h.type)}, ${ukDay(h.at, asOf)}` }], from = lastIndex(bars, b => b.closedAt <= h.at), base = bars[from], last = bars.at(-1)!;
  const after = bars.slice(from + 1), usual = usualDay(bars.slice(0, from + 1));
  if (!base || !after.length) return none('No whole session since.', what);
  if (!usual) return none('Too few sessions to say what is usual for it.', what);
  const own = moveBps(base, last)!, sector = median(others.flatMap(o => { const m = moveBetween(o, base.day, last.day); return m === null ? [] : [m]; }));
  if (sector === null) return none('No others of its sector to compare with.', what);
  const apart = own - sector, z = apart / (usual * Math.sqrt(after.length)), value = whole(100 * clamp(z / 4)), way = h.direction * z;
  const day1 = moveBps(base, after[0])!, early = h.direction * day1 / usual, before = moveBps(bars[Math.max(0, from - LOOK_BACK)], base), ran = before === null ? 0 : h.direction * before / (usual * Math.sqrt(LOOK_BACK));
  const parts: Part[] = [...what, { label: 'Its price since', value: `${signedPct(BigInt(own), 1)} in ${plural(after.length, 'session')}` }, { label: 'Others of its sector', value: signedPct(BigInt(whole(sector)), 1) }, { label: 'Its usual day', value: `${(usual / 100).toFixed(1)}% either way` }];
  const quiet = median(bars.slice(Math.max(0, from + 1 - USUAL_SESSIONS), from + 1).map(b => b.volume)), traded = sum(after.map(b => b.volume)) / after.length;
  if (quiet) parts.push({ label: 'Traded', value: `${(traded / quiet).toFixed(1)} times usual` });
  const level = way <= -1.5 ? 'against the news' : Math.abs(z) < 0.5 ? 'hardly any' : Math.abs(z) >= 4 ? 'very large' : 'moderate';
  // What was seen, and what it may mean. None of these says what comes next.
  const seen = way <= -1.5 ? (h.direction > 0 ? 'Good news and a falling price' : 'Bad news and a rising price')
    : h.direction !== 0 && ran >= 1.5 && Math.abs(z) < 1.5 ? 'It had moved that way before the news, which may have been expected'
      : h.direction !== 0 && h.weight >= 2 && Math.abs(z) < 0.5 ? 'Little so far. It may have been expected, or not taken in yet'
        : h.direction !== 0 && after.length >= 2 && early < 0.5 && way >= 1.5 ? 'It came late: little on the first day, more after'
          : h.direction !== 0 && way >= 4 ? 'Far more than usual for it. That may be too much, or right' : null;
  if (seen) parts.push({ label: 'Seen', value: seen });
  return { reading: 'reaction', value, level, direction: null, freshness: freshnessOf(last.closedAt, asOf, r), why: null, parts, evidence: [h.evidence, { kind: 'bar', id: last.day }] };
}

// ---------- sector, overall, confidence ----------

export interface Member { symbol: string; /** The mean of its news and its events, null without either. */ score: number | null; bars: readonly DayBar[]; newest: string | null }
export const scoreOf = (news: number | null, events: number | null): number | null => { const got = [news, events].filter(v => v !== null); return got.length ? sum(got) / got.length : null; };
/** `without`: the name it is worked out for, which would otherwise count itself twice. `market`: every share, to compare prices with. */
export function sectorOf(name: string, members: readonly Member[], market: readonly Member[], asOf: string, r: IntelRules, before: Before = {}, without?: string): Reading {
  const own = members.filter(m => m.symbol !== without), known = own.filter(m => m.score !== null), parts: Part[] = [{ label: name, value: `${known.length} of ${plural(own.length, 'name')} with a reading` }];
  const freshness = freshnessOf(newestOf(known.flatMap(m => (m.newest === null ? [] : [m.newest]))), asOf, r);
  const five = priceMove(own, 5), twenty = priceMove(own, 20), all5 = priceMove(market, 5), all20 = priceMove(market, 20);
  const prices = five !== null && all5 !== null ? [pricesOf(asOf)] : [];
  if (five !== null && all5 !== null) parts.push({ label: 'Prices, 5 sessions', value: `${signedPct(BigInt(whole(five)), 1)}, all shares ${signedPct(BigInt(whole(all5)), 1)}` });
  if (five !== null && all5 !== null && twenty !== null && all20 !== null) {
    const now = five - all5, long = twenty - all20;
    if (now >= 100 && long < 0) parts.push({ label: 'Rotation', value: 'ahead of all shares this week after four weeks behind' });
    if (now <= -100 && long > 0) parts.push({ label: 'Rotation', value: 'behind all shares this week after four weeks ahead' });
  }
  const least = Math.max(r.sector.min_members, Math.ceil(own.length / ONE_IN));
  if (own.length === 0) return noReading('sector', 'No other name of its sector is on the list.', parts, prices);
  if (known.length < least) return noReading('sector', `A reading for ${known.length} of ${plural(own.length, 'name')}. ${least} are needed.`, parts, prices, freshness);
  const ranked = [...known].sort((a, b) => b.score! - a.score! || (a.symbol < b.symbol ? -1 : 1)), value = whole(median(known.map(m => m.score!))!);
  if (known.length >= 2 * r.sector.min_members) parts.push({ label: 'Best readings', value: ranked.slice(0, 3).map(m => m.symbol).join(', ') }, { label: 'Weakest readings', value: ranked.slice(-3).reverse().map(m => m.symbol).join(', ') });
  return { reading: 'sector', value, level: null, direction: directionOf(value, before, r), freshness, why: null, parts, evidence: [...evidenceOf('reading', ranked.map(m => `${m.symbol}:news`)), ...prices] };
}
/** The median move of these names over so many sessions, in basis points. */
export function priceMove(members: readonly Pick<Member, 'bars'>[], sessions: number): number | null {
  return median(members.flatMap(({ bars }) => { const m = bars.length > sessions ? moveBps(bars.at(-1 - sessions), bars.at(-1)) : null; return m === null ? [] : [m]; }));
}

export interface OverallInput { stories: readonly StoryRow[]; events: readonly EventRow[]; usual: number | null; insiders: Reading; sector: Reading }
/**
 * News, insiders, events and at half weight the sector. No price is in it: Technicals counts those. Neither is anything Fundamentals
 * counts, told by a filing or by a story. A story that only repeats an event which counts here is left out of the news (INT-032).
 */
export function overallOf(i: OverallInput, asOf: string, r: IntelRules, before: Before = {}): { overall: Reading; confidence: Reading } {
  const isTheirs = (kind: string | null): boolean => kind !== null && FUNDAMENTALS_COUNTS.includes(kind);
  const events = i.events.filter(e => !isTheirs(e.type)), counted = recentEvents(events, asOf, r), all = recentStories(i.stories, asOf, r), left = all.filter(s => !isTheirs(s.eventType) && !repeats(s, counted));
  const news = newsOf(left, i.usual, asOf, r), happened = eventsOf(events, asOf, r), w = r.overall;
  const got = [{ name: 'News', x: news.reading, w: w.news }, { name: 'Insiders', x: i.insiders, w: w.insiders }, { name: 'Events', x: happened, w: w.events }, { name: 'Sector', x: i.sector, w: w.sector }].filter(p => p.x.value !== null), itsOwn = got.filter(p => p.name !== 'Sector');
  const parts: Part[] = got.map(p => ({ label: p.name, value: `${signed(p.x.value!)}${p.name === 'Sector' ? ', counts half' : ''}` }));
  if (all.length > left.length) parts.push({ label: 'Counted elsewhere', value: `${plural(all.length - left.length, 'story', 'stories')} that repeat${all.length - left.length === 1 ? 's' : ''} an event or a company's figures` });
  const evidence = got.flatMap(p => p.x.evidence.slice(0, 8)), freshness = itsOwn.map(p => p.x.freshness).sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))[0] ?? 'unavailable';
  if (!itsOwn.length) {
    const why = i.sector.value === null ? 'No news, insider trade or event that says enough.' : 'Only its sector has a reading.';
    return { overall: noReading('overall', why, parts, evidence, freshness), confidence: noReading('confidence', why) };
  }
  const value = whole(sum(got.map(p => p.w * p.x.value!)) / sum(got.map(p => p.w))), mixed = contradiction(left) !== null || (itsOwn.some(p => p.x.value! >= 25) && itsOwn.some(p => p.x.value! <= -25));
  const overall: Reading = { reading: 'overall', value, level: value >= 50 ? 'very good' : value >= 20 ? 'good' : value > -20 ? 'neutral' : value > -50 ? 'poor' : 'very poor', direction: mixed ? 'mixed' : directionOf(value, before, r), freshness, why: null, parts, evidence };

  // How much there is to go by. It isn't a probability. A filing is the company's own word and stands for five sites.
  const reports = Math.min(10, news.reading.value === null ? 0 : news.sites) + 5 * counted.filter(e => e.standing === 'confirmed' && e.direction !== 0).length + (i.insiders.value === null ? 0 : 5), breadth = Math.min(1, reports / 10);
  const agree = Math.abs(sum(itsOwn.map(p => p.x.value!))) / Math.max(1, sum(itsOwn.map(p => Math.abs(p.x.value!)))) * (news.reading.value === null ? 1 : (1 + news.agree) / 2);
  const fresh = FRESH[freshness], sure = whole(40 * itsOwn.length / 3 + 30 * breadth + 15 * fresh + 15 * agree);
  const kinds = listed(itsOwn.map(p => p.name.toLowerCase()));
  return { overall, confidence: { reading: 'confidence', value: sure, level: sure >= 70 ? 'much' : sure >= 50 ? 'enough' : 'little', direction: null, freshness, why: null, evidence: [], parts: [{ label: 'Kinds of evidence', value: `${itsOwn.length} of 3: ${kinds}` }, { label: 'Independent reports', value: reports >= 10 ? '10 or more' : String(reports) }, { label: 'Newest', value: NEWEST[freshness] }, { label: 'How far they agree', value: pct(agree) }] } };
}
const ORDER = ['live', 'recent', 'ageing', 'stale', 'unavailable'];
const FRESH = { live: 1, recent: 0.8, ageing: 0.4, stale: 0, unavailable: 0 } as const;
const NEWEST = { live: 'within the hour', recent: 'within a day', ageing: 'within 3 days', stale: 'older than 3 days', unavailable: 'none' } as const;
