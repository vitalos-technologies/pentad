// The news page as an edition (APP-305, ADR-040): which story leads, what stands below it and in which order. It takes stories of any kind, an
// outlet's and those that came with the evening run, and it decides by what is told of them alone, never by a model.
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
export interface Edition<T extends Story> {
  lead: Development<T> | null; top: Development<T>[]; yours: Development<T>[]; latest: Development<T>[];
  /** `total`: all of that outlet's, those further up included. */
  outlets: { id: string; first: Development<T>; next: Development<T>[]; total: number }[];
}

const HOUR = 3_600_000;
/** The first place is for twelve hours at most, and the ones below it for a day. */
const LEADS_HOURS = 12, TOP_HOURS = 24;
const TOP = 5, OF_ONE = 2, YOURS = 4, LATEST = 6, NEXT = 3;
/** Without an outlet nearly everything comes from one wire, and the page is that wire's: no part of it is held back, and Latest has the room of the blocks. */
const LATEST_ALONE = 14;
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
 * Every story has one place, the first that wants it: the one that leads, then the weightiest of the day, those about the Owner's names, which stand together
 * however weighty they are, the newest of the rest, and what each outlet has beside. `outlets`: in the order in which their sections stand.
 */
export function editionOf<T extends Story>(stories: readonly T[], outlets: readonly string[], now: string): Edition<T> {
  const ms = Date.parse(now), all = developmentsOf(stories, now), taken = new Set<string>();
  const take = (from: readonly Development<T>[], most: number): Development<T>[] => { const some = from.filter(s => !taken.has(s.id)).slice(0, most); for (const s of some) taken.add(s.id); return some; };
  const weights = new Map(all.map(s => [s.id, weightOf(s, ms)])), by = (hours: number): Development<T>[] => all.filter(s => ms - when(s) <= hours * HOUR).sort((a, b) => weights.get(b.id)! - weights.get(a.id)!);
  // The first place is never an article of Pentad's own.
  const [lead = null] = take(by(LEADS_HOURS).filter(s => s.kind !== 'article'), 1), of = new Map<string, number>(lead ? [[tellerOf(lead), 1]] : []);
  const top = take(by(TOP_HOURS).filter(s => { if (s === lead || isMine(s)) return false; const n = of.get(tellerOf(s)) ?? 0; of.set(tellerOf(s), n + 1); return n < OF_ONE || outlets.length === 0; }), TOP);
  const sorted = [...all].sort(newest), yours = take(by(Infinity).filter(isMine), YOURS).sort(newest), latest = take(sorted.filter(s => s.published_at !== null), outlets.length === 0 ? LATEST_ALONE : LATEST);
  return {
    lead, top, yours, latest,
    outlets: outlets.flatMap(id => {
      const [one, ...next] = take(sorted.filter(s => s.outlet === id), 1 + NEXT);
      return one ? [{ id, first: one, next, total: stories.filter(s => s.outlet === id).length }] : [];
    }),
  };
}

/** The list of one section, newest first: `names`, `crypto` or an outlet's own, where nothing is left out. `coins`: the symbols of coins, and the outlets that write of nothing else. */
export function listOf<T extends Story>(stories: readonly T[], section: string, coins: ReadonlySet<string>, now: string): Development<T>[] {
  if (section !== 'names' && section !== 'crypto') return stories.filter(s => s.outlet === section).map(s => ({ ...s, also: [] })).sort(newest);
  return developmentsOf(stories, now).filter(s => (section === 'names' ? isMine(s) : coins.has(s.outlet ?? '') || s.names.some(n => coins.has(n.symbol)))).sort(newest);
}
