// Copies of one story put together (docs/36-intelligence.md section 3, INT-022). It works on what is stored, and no headline is (INT-011): `titleKey` is
// the same for the same words, and `signature` is alike for alike words. Neither can be turned back into words.
import { plain, withoutOutlet } from './text.ts';
import type { Sign } from './events.ts';

/** What is stored of an article about one name (`intel_articles`). */
export interface Copy { id: string; url: string; site: string; ownerKey: string; standing: number; titleKey: string; sig: string; tone: number | null; eventType: string | null; direction: Sign | null; seenAt: string }
/** `sites`: independent ones; those of one owner count once. */
export interface Story<T extends Copy = Copy> { copies: T[]; eventType: string | null; direction: Sign | null; sites: number }

const SMALL = new Set('a an the and or but of to in on at for from by with as is are was were be been it its this that these those after over amid into up out off than then their his her your our my we you they he she not no new says say said will would can has have had just more most how why what when who here'.split(' '));
const UNITS: Record<string, string> = { billion: 'b', bn: 'b', b: 'b', million: 'm', mln: 'm', mn: 'm', m: 'm', thousand: 'k', k: 'k', percent: 'pc', pct: 'pc', '%': 'pc' };
/** "$1 Billion", "$1B" and "1bn" are one word, and so are "recall", "recalls" and "recalled". */
function wordsOf(title: string): string[] {
  const text = withoutOutlet(plain(title)).toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1').replace(/(\d)000\b/g, '$1 k')
    .replace(/(\d) ?(billion|bn|b|million|mln|mn|m|thousand|k|percent|per cent|pct|%)(?![\p{L}\p{N}])/gu, (_, n: string, unit: string) => n + (UNITS[unit] ?? 'pc'));
  return (text.replace(/'s\b/g, '').match(/[\p{L}\p{N}.]*[\p{L}\p{N}]/gu) ?? []).map(w => w.replace(/^\.+/, '')).filter(w => w !== '');
}
const stem = (w: string): string => (/\d/.test(w) || w.length < 5 ? w : w.replace(/(?:ing|ed|es|s)$/, '').replace(/e$/, ''));

const mix = (h: number): number => { let x = h; x = Math.imul(x ^ (x >>> 16), 0x85ebca6b); x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35); return (x ^ (x >>> 16)) >>> 0; };
function hash(text: string, seed: number): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return mix(h);
}
const hex = (n: number): string => n.toString(16).padStart(8, '0');

export function titleKey(title: string): string {
  const words = wordsOf(title).join(' ');
  return [1, 2, 3, 4].map(seed => hex(hash(words, seed))).join('');
}

/** For each of 64 shuffles of all words, four bits of the title's first one: two titles agree in as many as they have words in common. */
const PARTS = 64;
export function signature(title: string): string {
  const all = wordsOf(title), telling = all.filter(w => !SMALL.has(w));
  const words = [...new Set((telling.length > 0 ? telling : all).map(stem))].map(w => hash(w, 7));
  let out = '';
  for (let i = 1; i <= PARTS; i++) out += (words.reduce((least, w) => Math.min(least, mix(w ^ Math.imul(i, 0x9e3779b1))), 0xffffffff) & 15).toString(16);
  return out;
}

const packed = (sig: string): number[] => (/^[0-9a-f]{64}$/.test(sig) ? Array.from({ length: PARTS / 8 }, (_, i) => parseInt(sig.slice(i * 8, i * 8 + 8), 16) | 0) : []);
/** The share of words two titles have in common, 0 to 1, as their signatures tell it (within some 0.07). */
function alike(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  let differ = 0;
  for (let i = 0; i < a.length; i++) {
    let x = a[i]! ^ b[i]!;
    x |= x >>> 2; x |= x >>> 1; x &= 0x11111111; // one bit for each part that differs
    differ += Math.imul(x, 0x11111111) >>> 28;
  }
  return Math.max(0, (1 - differ / PARTS - 1 / 16) / (15 / 16));
}
export const likeness = (a: string, b: string): number => alike(packed(a), packed(b));

/** So alike that it is the same text with a word changed; and alike enough when both tell of the same kind of event within two days. */
const SAME = 0.5, SAME_EVENT = 0.25, EVENT_HOURS = 48, HOUR = 3_600_000;

/**
 * `copies`: all about one name, in any order. Each joins the story it is most like, and a story takes copies in for `withinHours` from its first one.
 * A story begins with its oldest copy and is never joined to another, so what it is known by stays the same while copies come in.
 */
export function storiesOf<T extends Copy>(copies: readonly T[], withinHours: number): Story<T>[] {
  interface Open { copies: T[]; from: number; keys: Set<string>; sigs: number[][]; type: string | null }
  const all: Open[] = [];
  let open: Open[] = [];
  for (const c of [...copies].sort((a, b) => (a.seenAt < b.seenAt ? -1 : a.seenAt > b.seenAt ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const at = Date.parse(c.seenAt), sig = packed(c.sig);
    open = open.filter(s => at - s.from <= withinHours * HOUR);
    let to = open.find(s => s.keys.has(c.titleKey));
    if (to === undefined) {
      let best = 0;
      for (const s of open) {
        const like = Math.max(...s.sigs.map(x => alike(x, sig)));
        const enough = like >= SAME || (like >= SAME_EVENT && c.eventType !== null && c.eventType === s.type && at - s.from <= EVENT_HOURS * HOUR);
        if (enough && like > best) { best = like; to = s; }
      }
    }
    if (to === undefined) { to = { copies: [], from: at, keys: new Set(), sigs: [], type: c.eventType }; all.push(to); open.push(to); }
    if (!to.keys.has(c.titleKey)) { to.keys.add(c.titleKey); if (to.sigs.length < 12) to.sigs.push(sig); }
    to.copies.push(c);
    to.type ??= c.eventType;
  }
  return all.map(s => ({ copies: s.copies, ...toldBy(s.copies), sites: new Set(s.copies.map(c => c.ownerKey)).size }));
}

/** The kind of event most copies tell of, the first one among equals. Where they point both ways, the story points nowhere. */
function toldBy(copies: readonly Copy[]): { eventType: string | null; direction: Sign | null } {
  const n = new Map<string, number>();
  for (const { eventType: t } of copies) if (t !== null) n.set(t, (n.get(t) ?? 0) + 1);
  if (n.size === 0) return { eventType: null, direction: null };
  const [eventType] = [...n].reduce((a, b) => (b[1] > a[1] ? b : a));
  const ways = new Set(copies.flatMap(c => (c.eventType === eventType && c.direction !== null && c.direction !== 0 ? [c.direction] : [])));
  return { eventType, direction: ways.size === 1 ? [...ways][0]! : 0 };
}
