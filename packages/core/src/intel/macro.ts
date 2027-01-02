// What the wider economy may do to a sector (docs/36-intelligence.md section 4): the sector's written sensitivities against what is due
// in the coming days or came in the last ones. Nobody said any of it about a name: every line is marked "inferred".
import { ukDay } from '../format.ts';
import { releaseTitle } from './releases.ts';
import { DAY, freshnessOf, newestOf, noReading, type Evidence, type IntelRules, type MacroRow, type MoodRow, type Part, type Reading } from './rows.ts';

/** config/intel-sectors.json */
export interface SectorSettings {
  factors: Readonly<Record<string, { words: string; touched_by: readonly string[]; moved?: Readonly<Record<string, number | undefined>> }>>;
  sectors: Readonly<Record<string, Readonly<Record<string, number | undefined>>>>;
}
const AHEAD_DAYS = 7, BEHIND_DAYS = 3;
const STRONG = ['', 'slightly', 'clearly', 'strongly'];

export interface Touch { factor: string; words: string; title: string; at: string; state: 'due' | 'out'; evidence: Evidence }
/** `newest`: when the newest row about the economy was read, null when there is none. That nothing touches a sector is something we know only then (INT-031). */
export type Touches = readonly Touch[] & { readonly newest: string | null };
function knownMacro(rows: readonly MacroRow[], asOf: string): MacroRow[] {
  const known = rows.filter(m => m.fetchedAt <= asOf), newest = new Map<string, string>();
  for (const m of known) if (m.state === 'due' && m.fetchedAt > (newest.get(m.source) ?? '')) newest.set(m.source, m.fetchedAt);
  return known.filter(m => m.state !== 'due' || m.fetchedAt === newest.get(m.source));
}

/** What touches each factor now. A day that was announced and has come is `out` once its figure is there; before that it stays due. */
export function touches(macro: readonly MacroRow[], moods: readonly MoodRow[], s: SectorSettings, asOf: string): Touches {
  const now = Date.parse(asOf), rows = knownMacro(macro, asOf), out: Touch[] = [];
  for (const [factor, f] of Object.entries(s.factors)) {
    for (const m of rows.filter(x => f.touched_by.some(p => x.series.startsWith(p)))) {
      const days = (Date.parse(m.at) - now) / DAY;
      if (m.state === 'due' ? days >= 0 && days <= AHEAD_DAYS : days <= 0 && days >= -BEHIND_DAYS) out.push({ factor, words: f.words, title: releaseTitle(m), at: m.at, state: m.state === 'due' ? 'due' : 'out', evidence: { kind: 'macro', id: m.id } });
    }
    for (const [series, least] of Object.entries(f.moved ?? {})) {
      const points = [
        ...rows.filter(m => m.series.startsWith(series) && m.state === 'out' && m.value !== null).map(m => ({ name: m.series, at: m.at, value: Number(m.value), title: releaseTitle(m), evidence: { kind: 'macro' as const, id: m.id } })),
        ...moods.filter(m => m.name.startsWith(series) && m.fetchedAt <= asOf).map(m => ({ name: m.name, at: `${m.day}T00:00:00.000Z`, value: m.value, title: words(m), evidence: { kind: 'mood' as const, id: m.id } })),
      ].filter(p => Number.isFinite(p.value) && Date.parse(p.at) <= now && Date.parse(p.at) >= now - (AHEAD_DAYS + 1) * DAY).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      for (const name of new Set(points.map(p => p.name))) {
        const own = points.filter(p => p.name === name), last = own.at(-1)!;
        // Whole hundredths, or 4.2 less 4.0 would fall short of 0.2.
        if (Math.round(Math.abs(last.value - own[0]!.value) * 100) >= Math.round((least ?? Infinity) * 100)) out.push({ factor, words: f.words, title: `${last.title}: from ${own[0]!.value} to ${last.value} in a week`, at: last.at, state: 'out', evidence: last.evidence });
      }
    }
  }
  return Object.assign(out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.title < b.title ? -1 : 1)), { newest: newestOf(rows.map(m => m.fetchedAt)) });
}
const words = (m: MoodRow): string => (m.name === 'fear_greed' ? 'Fear and Greed for crypto as a whole' : m.name);

/** How much of what is due or came touches a sector: the sum of its sensitivities to each factor touched, each factor once. */
export function exposureOf(sector: string, touched: Touches, s: SectorSettings, asOf: string, r: IntelRules, whole: 'name' | 'market' = 'name'): Reading {
  const own = s.sectors[sector];
  if (!own) return noReading('macro', 'What moves this sector is not written down.');
  if (touched.newest === null) return noReading('macro', 'No figure and no date of the economy is known for these days.');
  // The mood of all crypto is a reading of crypto as a whole and never of one coin.
  const mine = touched.flatMap(t => { const by = own[t.factor]; return by === undefined || (whole === 'name' && t.evidence.kind === 'mood') ? [] : [{ t, by }]; });
  const factors = new Map(mine.map(m => [m.t.factor, Math.abs(m.by)])), value = [...factors.values()].reduce((a, b) => a + b, 0);
  const parts: Part[] = [...mine].sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 5).map(({ t, by }) => ({ label: t.words, value: `${t.title}, ${t.state === 'due' ? 'due ' : ''}${ukDay(t.at, asOf)}: touches it ${STRONG[Math.abs(by)] ?? 'strongly'} (inferred)` }));
  return { reading: 'macro', value, level: value >= 6 ? 'high' : value >= 3 ? 'moderate' : 'low', direction: null, freshness: freshnessOf(newestOf(mine.filter(m => m.t.state === 'out').map(m => m.t.at)) ?? touched.newest, asOf, r), why: null, parts: parts.length ? parts : [{ label: 'Next 7 days', value: 'nothing that is known to touch this sector' }], evidence: mine.map(m => m.t.evidence) };
}

/** The days ahead that touch a sector clearly or strongly, for a finding: "US inflation, 12 Jan". */
export const aheadOf = (sector: string, touched: readonly Touch[], s: SectorSettings, asOf: string): string[] =>
  [...new Set(touched.filter(t => t.state === 'due' && Math.abs(s.sectors[sector]?.[t.factor] ?? 0) >= 2).map(t => `${t.title}, ${ukDay(t.at, asOf)}`))].slice(0, 4);

/** The newest figure for the mood of all crypto, as known then. */
export const moodNow = (moods: readonly MoodRow[], asOf: string): MoodRow | null =>
  moods.filter(m => m.name === 'fear_greed' && m.fetchedAt <= asOf && m.day <= asOf.slice(0, 10)).reduce<MoodRow | null>((a, m) => (a === null || m.day > a.day || (m.day === a.day && m.fetchedAt > a.fetchedAt) ? m : a), null);
