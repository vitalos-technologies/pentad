// The news page as an edition (APP-305, ADR-040): which story leads, what stands below it and in which order. It takes stories of any kind, an
// outlet's, those that came with the evening run and, later, Pentad's own articles, and it decides by what is told of them alone, never by a model.
import { eventOf } from '../intel/events.ts';
import { signature, storiesOf, titleKey, type Copy } from '../intel/stories.ts';

export interface Story {
  id: string; headline: string;
  /** `article`: Pentad's own. `outlet`: from an outlet's own feed. Any other came with the evening run. */
  kind: string;
  /** Who tells it, by name, and its section when it is one of the outlets. */
  source: string | null; outlet: string | null;
  published_at: string | null;
  /** Whom it names. `mine`: held or on the watchlist. */
  names: readonly { symbol: string; mine: boolean }[];
}
/** `also`: the other outlets that tell the same. */
export type Development<T extends Story> = T & { also: string[] };
export interface Edition<T extends Story, K extends string = string> {
  lead: Development<T> | null; yours: Development<T>[];
  /** `total`: all there is of that subject, those further up included. */
  subjects: { id: K; first: Development<T>; next: Development<T>[]; total: number }[];
}
/** Which part of the page a story belongs in, or none (packages/shared/news-subjects.ts). */
export type SubjectOf<T extends Story, K extends string = string> = (s: T) => K | null;

const HOUR = 3_600_000;
/** The first place is for twelve hours at most, and the others for three days. */
const LEADS_HOURS = 12, STANDS_HOURS = 72;
const YOURS = 5, OF_SUBJECT = 4, OF_ONE = 2;
/** Copies of one story come within three days of each other. */
const SAME_WITHIN_HOURS = 72;
const MARKETS = /\b(?:stocks?|shares|wall street|markets?|investors?|nasdaq|s&p|dow|fed|federal reserve|central banks?|inflation|interest rates?|rate (?:cut|hike|rise)s?|bonds?|treasur(?:y|ies)|yields?|tariffs?|gdp|recession|jobs report|unemployment|oil|gold|bitcoin|crypto)\b/i;

const when = (s: Story): number => (s.published_at === null ? -Infinity : Date.parse(s.published_at));
const newest = (a: Story, b: Story): number => when(b) - when(a) || 0; // two without a time stay as they came
const isMine = (s: Story): boolean => s.names.some(n => n.mine);
/** A story of nobody we know is told by itself alone. */
const tellerOf = (s: Story): string => s.outlet ?? s.source ?? s.id;
/** Who speaks for a story that several tell: Pentad's own article, then an outlet, then what came in the evening; among equals the first to tell it. */
const rank = (s: Story): number => (s.kind === 'article' ? 0 : s.outlet !== null ? 1 : 2);
const first = (a: Story, b: Story): number => rank(a) - rank(b) || (when(a) === when(b) ? 0 : a.published_at === null ? 1 : b.published_at === null ? -1 : when(a) - when(b));

/** What happened, each thing once, however many tell of it. One is told of a story by its words: alike ones are one story, and less alike ones too when both tell the same kind of news of the same company. */
export function developmentsOf<T extends Story>(stories: readonly T[], now: string): Development<T>[] {
  const copies = stories.map((s, k): Copy & { k: number } => {
    const type = s.names[0] && eventOf(s.headline, []).type;
    return { k, id: String(k).padStart(5, '0'), url: '', site: '', ownerKey: tellerOf(s), standing: 0, titleKey: titleKey(s.headline), sig: signature(s.headline), tone: null, eventType: type ? `${s.names[0]!.symbol} ${type}` : null, direction: null, seenAt: s.published_at ?? now };
  });
  return storiesOf(copies, SAME_WITHIN_HOURS).map(({ copies: told }) => {
    const all = told.map(c => stories[c.k]!).sort(first), [one] = all as [T, ...T[]], names = new Map(all.flatMap(s => s.names).map(n => [n.symbol, n]));
    return { ...one, names: [...names.values()], also: [...new Set(all.flatMap(s => (s.source !== null && tellerOf(s) !== tellerOf(one) ? [s.source] : [])))] };
  });
}

/** How much a story matters: who and how many tell it, whom it is about, and half as much with every twelve hours. */
function weightOf(s: Development<Story>, now: number): number {
  const told = (rank(s) === 0 ? 1.5 : rank(s) === 1 ? 1 : 0.5) + Math.min(s.also.length, 2);
  return (told + (s.names.length > 0 ? 0.5 : 0) + (isMine(s) ? 0.5 : 0) + (MARKETS.test(s.headline) ? 0.5 : 0)) * 0.5 ** ((now - when(s)) / (12 * HOUR));
}

/**
 * The first `most` that bring something new: no stock that already has a place, and no third story of one teller. Where that leaves room, the next ones may
 * tell of a stock again, or come from the same teller.
 */
function varied<T extends Story>(from: readonly Development<T>[], most: number, placed: ReadonlySet<string> = new Set()): Development<T>[] {
  const picked = new Set<Development<T>>(), stocks = new Set(placed), of = new Map<string, number>();
  for (const rule of [2, 1, 0]) for (const s of from) {
    if (picked.size === most) break;
    if (picked.has(s) || (rule > 0 && s.names.some(n => stocks.has(n.symbol))) || (rule > 1 && (of.get(tellerOf(s)) ?? 0) >= OF_ONE)) continue;
    picked.add(s); for (const n of s.names) stocks.add(n.symbol); of.set(tellerOf(s), (of.get(tellerOf(s)) ?? 0) + 1);
  }
  return [...picked];
}

/**
 * Every story has one place: the one that leads, then one for each of the Owner's stocks, then the subjects in their order, each with its weightiest story first and
 * the others by time. A story of no subject that names none of his stocks isn't here; it is in its outlet's own list.
 */
export function editionOf<T extends Story, K extends string>(stories: readonly T[], subjects: readonly K[], subjectOf: SubjectOf<T, K>, now: string): Edition<T, K> {
  const ms = Date.parse(now), all = developmentsOf(stories, now), taken = new Set<string>(), within = (hours: number) => (s: Story): boolean => ms - when(s) <= hours * HOUR;
  const take = (some: Development<T>[]): Development<T>[] => { for (const s of some) taken.add(s.id); return some; };
  const weights = new Map(all.map(s => [s.id, weightOf(s, ms)])), weighed = all.filter(within(STANDS_HOURS)).sort((a, b) => weights.get(b.id)! - weights.get(a.id)!), left = (): Development<T>[] => weighed.filter(s => !taken.has(s.id));
  // The first place is never an article of Pentad's own.
  const [lead = null] = take(weighed.filter(s => s.kind !== 'article' && within(LEADS_HOURS)(s) && (isMine(s) || subjectOf(s) !== null)).slice(0, 1)), told = new Set<string>();
  const one = left().filter(s => { const mine = s.names.filter(n => n.mine).map(n => n.symbol), fresh = mine.length > 0 && !mine.some(x => told.has(x)); if (fresh) for (const x of mine) told.add(x); return fresh; });
  const placed = new Set(lead?.names.map(n => n.symbol)), yours = take(varied(one, YOURS, placed)).sort(newest);
  for (const s of yours) for (const n of s.names) placed.add(n.symbol);
  return {
    lead, yours,
    subjects: subjects.flatMap(id => {
      const [first, ...next] = take(varied(left().filter(s => subjectOf(s) === id), OF_SUBJECT, placed));
      return first ? [{ id, first, next: next.sort(newest), total: all.filter(s => subjectOf(s) === id).length }] : [];
    }),
  };
}

/** The list of one section, newest first: `names`, a subject, or an outlet's own, where nothing is left out. */
export function listOf<T extends Story>(stories: readonly T[], section: string, subjects: readonly string[], subjectOf: SubjectOf<T>, now: string): Development<T>[] {
  if (section !== 'names' && !subjects.includes(section)) return stories.filter(s => s.outlet === section).map(s => ({ ...s, also: [] })).sort(newest);
  return developmentsOf(stories, now).filter(s => (section === 'names' ? isMine(s) : subjectOf(s) === section)).sort(newest);
}
