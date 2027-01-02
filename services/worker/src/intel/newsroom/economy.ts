// The newsroom's sheets out of the economy's own offices (INT-071, docs/37-newsroom.md section 2): the day's figure, the day before one, the morning and the week. Every line is written
// here from stored rows that were known by then; every difference, high and low is worked out here, because the writer may work out nothing. Pure.
import { formatDecimal } from '@pentad/core/decimal';
import type { Graphic } from '../../../../../packages/shared/schemas/newsroom.ts';
import { cleanText, speaksToAWriter } from '../../agents/clean.ts';
import { london } from '../../run/schedule.ts';
import type { Register } from '../analyst/sheet.ts';
import { FIGURES, OFFICES, SERIES, agoPoint, capital, clean, estimateOf, figureOf as read, fixed, seriesOf, shift, signedText, type Kept, type MacroRow, type Point, type Series as Plain } from '../official/figures.ts';
import { MONTHS, inWords, weekdayOf } from '../official/words.ts';
import { mayUse, newsSheet, type Ago, type Draft, type Entry, type Kind, type Move, type NewsSheet, type Of, type Way } from './facts.ts';
import { scan } from './scan.ts';

/** What might be written about, and how much it weighs. `graphics` are drawn from the same rows; the writer never sees them. */
export interface Candidate { kind: Kind; subject: string; /** The newest thing in it: what comes out of an older record is no news. */ day: string; significance: number; sheet: NewsSheet; graphics: Graphic[]; sources: Source[]; /** Of Pentad's list, for the page. */ names?: string[] }
/** A record behind the article, as the page names it. `at`: when it was read. `facts`: the lines that come from it. */
export interface Source { name: string; what: string; url: string; at: string; of: string; facts: string[] }

/** What the Federal Reserve does about one bank or one person is no news of the economy. */
const ABOUT_ONE = /\b(?:enforcement|former|terminat\w*|prohibit\w*|penalt\w*|consent order|approval of (?:the )?application|fine[sd]?)\b/i;
type Series = Plain<Of>;

const DAY = 86_400_000, HOUR = 3_600_000;
const ALL: Record<string, Kept<Of>> = {
  ...SERIES,
  us_yield_3m: { of: 'y3m', name: '3-month', cadence: 'day', dp: 2 }, us_yield_2y: { of: 'y2', name: '2-year', cadence: 'day', dp: 2 }, us_yield_10y: { of: 'y10', name: '10-year', cadence: 'day', dp: 2 }, us_yield_30y: { of: 'y30', name: '30-year', cadence: 'day', dp: 2 },
};
export { ALL as SERIES };
/** A stored figure as it is written, a yield as well. */
export const figureOf = (r: Pick<MacroRow, 'series' | 'value'>): ReturnType<typeof read> => read(r, ALL);
export type { MacroRow };
export const DUE: Record<string, { of: Of; says: string; are?: true; short: string; weight: number }> = {
  fed_decision: { of: 'fed', says: "The Federal Reserve's next interest rate decision", short: 'Federal Reserve rate decision', weight: 90 }, us_gdp: { of: 'growth', says: 'The next US growth figure', short: 'US growth', weight: 75 },
  us_pce: { of: 'spending', says: 'The next US figures for income and spending', are: true, short: 'US income and spending', weight: 60 }, us_trade: { of: 'trade', says: 'The next US trade figures', are: true, short: 'US trade', weight: 50 },
};
/** What a figure is, for a reader who meets it for the first time. Ours, and checked against each office's own page. */
const MEANS: Partial<Record<Of, [first: string, rest: string]>> = {
  inflation: ['The rate', 'says how much more households pay for goods and services than 12 months earlier.'], jobs: ['The figure', 'counts the jobs that employers outside farming added or lost in the month.'], unemployment: ['The rate', 'is the share of people in the labour force who have no work and are looking for it.'],
  growth: ['The figure', 'says how fast the output of the economy changed from one quarter to the next, at an annual rate.'], y10: ['A Treasury yield', 'is what the US government pays a year to borrow for that time.'], fed: ['The Federal Reserve', 'sets a range for the rate that banks pay each other for a loan of one night.'],
  spending: ['The release', 'covers what people in the United States earn, what they spend and the prices they pay.'], trade: ['The release', 'covers what the United States sells to other countries and what it buys from them.'],
};
/** The record a figure comes from, in a source's line on the page. */
const WHAT: Record<string, string> = { us_cpi: 'US inflation', us_payrolls: 'US jobs', us_unemployment: 'US unemployment', us_gdp: 'US growth', us_yield_3m: 'Treasury yields by day', us_yield_2y: 'Treasury yields by day', us_yield_10y: 'Treasury yields by day', us_yield_30y: 'Treasury yields by day' };

const sign = (v: bigint): Way => (v > 0n ? 'up' : v < 0n ? 'down' : 'same');
const before = (day: string, days: number): string => new Date(Date.parse(`${day}T00:00:00Z`) - days * DAY).toISOString().slice(0, 10);

const unit = (s: Series): string => (s.of === 'jobs' ? '' : '%');
const entry = (s: Series, p: Point, role: Entry['role'], ago?: Ago): Entry => ({ of: s.of, role, value: formatDecimal(clean(p.value)), unit: unit(s), when: p.when, ...(p.value < 0n && { below: true as const }), ...(ago && { ago }), ...(s.of === 'jobs' && { noun: 'job' }) });
const from = (...points: readonly Point[]): Pick<Draft, 'source' | 'url' | 'rests'> => ({ source: points[0]!.row.source, url: points[0]!.row.url, rests: points.map(p => p.row.id) });
const yieldName = (s: Series): string => `The ${s.name} Treasury yield`;

/** "US inflation in December 2026: 2.9% over 12 months." */
function level(s: Series, p: Point): Draft {
  const at = inWords(p.when), says = s.of === 'inflation' ? `US inflation in ${at}: ${p.text} in 12 months.` : s.of === 'unemployment' ? `US unemployment in ${at}: ${p.text}.`
    : s.of === 'jobs' ? `US employers ${p.value < 0n ? 'lost' : 'added'} ${p.text} in ${at}.` : s.of === 'growth' ? (p.value === 0n ? `The US economy did not change in ${at}: ${p.text} at an annual rate.` : `The US economy ${p.value < 0n ? 'shrank' : 'grew'} at an annual rate of ${p.text} in ${at}.`) : `${yieldName(s)} on ${at}: ${p.text}.`;
  return { says, ...from(p), entries: [entry(s, p, 'now')], moves: [] };
}
/** What it was before, and the difference, which is ours. */
function against(s: Series, now: Point, then: Point, ago: Ago, exact = true): Draft {
  const by = now.value - then.value, way = sign(by), at = inWords(then.when), led = { day: 'the day before', week: 'a week earlier', month: 'a month earlier', quarter: 'the quarter before', year: 'a year earlier' }[ago], name = s.cadence === 'day' ? `the ${s.name} yield` : s.of === 'growth' ? 'the rate of growth' : s.of;
  const was = s.of === 'jobs' ? `employers ${then.value < 0n ? 'lost' : 'added'} ${then.text}` : `${name} was ${then.value < 0n ? 'minus ' : ''}${then.text}`, what = s.of === 'jobs' ? `${fixed(by, 0)} ${by > 0n ? 'more' : 'fewer'} jobs` : `${fixed(by, s.dp)} percentage points`;
  const end = `${s.cadence === 'day' ? 'On' : 'In'} ${inWords(now.when)}`, moved = s.of === 'jobs' ? `${end} they ${now.value < 0n ? 'lost' : 'added'} ${now.text}, ${way === 'same' ? 'so the number was unchanged' : `which is ${what}`}.` : `${end} it was ${now.value < 0n ? 'minus ' : ''}${now.text}, so it ${way === 'same' ? 'was unchanged' : `${way === 'up' ? 'rose' : 'fell'} by ${what}`}.`;
  return {
    says: `${s.cadence === 'day' ? 'On' : 'In'} ${at}${exact ? `, ${led},` : ''} ${was}. ${moved}`, ...from(now, then),
    entries: [entry(s, now, 'now'), entry(s, then, 'before', exact ? ago : undefined), ...(way === 'same' ? [] : [{ of: s.of, role: 'by' as const, value: formatDecimal(clean(by)), unit: s.of === 'jobs' ? '' : 'pp', when: null, ago, ...(s.of === 'jobs' && { noun: 'job' }) }])],
    moves: [{ of: s.of, way, ago }],
  };
}
/** The highest and the lowest of the months we have without a gap, where each stands alone. */
function extremes(s: Series): Draft[] {
  const run = unbroken(s), now = run.at(-1)!, high = run.reduce((a, b) => (b.value >= a.value ? b : a)), low = run.reduce((a, b) => (b.value <= a.value ? b : a));
  const alone = (p: Point): boolean => run.filter(x => x.value === p.value).length === 1, told = [['highest', high] as const, ['lowest', low] as const].filter(([, p]) => alone(p));
  if (run.length < 12 || high.value === low.value || !told.length) return [];
  return [{
    says: `${s.name} over the ${run.length} months from ${inWords(run[0]!.when)} to ${inWords(now.when)}: ${told.map(([w, p]) => `the ${w} was ${p.value < 0n ? 'minus ' : ''}${p.text} in ${inWords(p.when)}`).join(' and ')}.`, ...from(...run),
    entries: [{ of: 'count', role: 'count', value: String(run.length), unit: '', when: null, noun: 'month' }, ...told.map(([w, p]) => entry(s, p, w === 'highest' ? 'high' : 'low')), ...[run[0]!, now].map((p): Entry => ({ of: s.of, role: 'count', value: null, unit: '', when: p.when }))], moves: [],
  }];
}
function unbroken(s: Series): Point[] {
  const out: Point[] = [];
  for (const p of [...s.points].reverse()) { if (out.length && s.cadence !== 'day' && shift(out[0]!.when, -1, s.cadence) !== p.when) break; out.unshift(p); }
  return out;
}
/** "The highest since March 2026", and "3 months in a row". */
function streaks(s: Series): Draft[] {
  const run = unbroken(s), now = run.at(-1)!, out: Draft[] = [], earlier = run.slice(0, -1);
  for (const [way, beats] of [['high', (p: Point): boolean => p.value >= now.value], ['low', (p: Point): boolean => p.value <= now.value]] as const) {
    const last = earlier.filter(beats).at(-1);
    if (last && earlier.length - earlier.indexOf(last) > 3) out.push({ says: `${s.name} in ${inWords(now.when)}: the ${way}est since ${inWords(last.when)}.`, ...from(now, ...earlier.slice(earlier.indexOf(last))), entries: [entry(s, now, 'now')], moves: [], peak: { way, since: last.when } });
  }
  const ways = run.slice(1).map((p, k) => sign(p.value - run[k]!.value)), way = ways.at(-1);
  let n = 0;
  while (n < ways.length && way !== 'same' && ways.at(-1 - n) === way) n++;
  if (n >= 3 && s.cadence === 'month') out.push({ says: `${s.name} ${way === 'up' ? 'rose' : 'fell'} ${n} months in a row.`, ...from(now, ...run.slice(-1 - n, -1)), entries: [{ of: 'count', role: 'count', value: String(n), unit: '', when: null, noun: 'month' }], moves: [{ of: s.of, way: way!, ago: 'month' }], run: n });
  return out;
}
/** What the office changed in the two months before, in the answer that brought the newest one. An article on the newest alone would hide it. */
function revisions(s: Series, rows: readonly MacroRow[]): Draft[] {
  return [1, 2].flatMap(back => {
    const p = agoPoint(s, back), came = s.points.at(-1)!.row.fetchedAt, old = p && rows.filter(r => r.series === s.series && r.period === p.row.period && r.state === 'out' && r.fetchedAt < came).reduce<MacroRow | null>((a, b) => (a && a.fetchedAt >= b.fetchedAt ? a : b), null), was = old && figureOf(old);
    if (!p || !was || p.row.fetchedAt !== came || was.value === p.value) return [];
    const say = (v: bigint): string => `${v < 0n ? 'minus ' : ''}${fixed(v, 0)}`, end = (value: bigint, role: 'from' | 'to'): Entry => ({ of: s.of, role, value: formatDecimal(clean(value)), unit: '', when: p.when, ...(value < 0n && { below: true as const }), noun: 'job' });
    return [{ says: `With this release the office revised new jobs in ${inWords(p.when)} from ${say(was.value)} to ${say(p.value)} jobs.`, ...from(p), entries: [end(was.value, 'from'), end(p.value, 'to')], moves: [], must: true as const }];
  });
}
/** Which of its estimates of a quarter a figure is, in the office's own word. */
const estimate = (p: Point): Draft[] => { const word = /\((\w+) estimate\)/i.exec(p.row.title)?.[1]?.toLowerCase(); return estimateOf(p.row.title) === null ? [] : [{ says: `This figure for ${inWords(p.when)} is the ${word!} estimate of the Bureau of Economic Analysis.`, ...from(p), entries: [{ of: 'growth', role: 'count', value: null, unit: '', when: p.when }], moves: [], means: { of: 'growth', rest: `is the ${word!} estimate of the Bureau of Economic Analysis.` }, must: true }]; };
const meaning = (of: Of, like: Pick<Draft, 'source' | 'url'>): Draft[] => (MEANS[of] ? [{ says: MEANS[of].join(' '), source: like.source, url: like.url, rests: [], entries: [], moves: [], means: { of, rest: MEANS[of][1] } }] : []);

/** The last day with a figure that is at least so many days before the newest. */
const dayBack = (s: Series, days: number): Point | undefined => s.points.filter(p => p.when <= before(s.points.at(-1)!.when, days)).at(-1);
const daysAgo = (s: Series, back: number, ago: Ago): Draft[] => { const now = s.points.at(-1)!, then = dayBack(s, back); return then && Date.parse(now.when) - Date.parse(then.when) < (back + 5) * DAY ? [against(s, now, then, ago, then.when === before(now.when, back))] : []; };

function gapOf(all: ReadonlyMap<string, Series>, back: number, ago: Ago): Draft[] {
  const two = all.get('us_yield_2y'), ten = all.get('us_yield_10y'), now = ten?.points.at(-1), now2 = two?.points.at(-1);
  if (!two || !ten || !now || !now2 || now.when !== now2.when) return [];
  const then = dayBack(ten, back), then2 = then && two.points.find(p => p.when === then.when), gap = now.value - now2.value, was = then && then2 ? then.value - then2.value : null, value = (v: bigint, role: Entry['role'], when: string): Entry => ({ of: 'gap', role, value: formatDecimal(clean(v)), unit: 'pp', when, ...(v < 0n && { below: true as const }) });
  // While the shorter one is the higher, "wider" and "narrower" say nothing plain, so then only where it stands is told.
  const move = was !== null && was > 0n && gap > 0n && was !== gap ? { way: sign(gap - was), says: ` On ${inWords(then!.when)} it was ${fixed(was, 2)} percentage points, so it ${gap > was ? 'widened' : 'narrowed'}.` } : null;
  return [{ says: `The gap between the 2-year and the 10-year yield on ${inWords(now.when)}: ${fixed(gap, 2)} percentage points, with the ${gap < 0n ? '2-year' : '10-year'} yield the higher of the two.${move?.says ?? ''}`, ...from(now, now2, ...(move ? [then!, then2!] : [])), entries: [value(gap, 'now', now.when), ...(move ? [value(was!, 'before', then!.when)] : [])], moves: move ? [{ of: 'gap', way: move.way, ago }] : [] }];
}

/** A day still to come, as its office last gave it. */
function dueDraft(r: MacroRow): Draft {
  const d = DUE[r.series]!, { date, time } = london(Date.parse(r.at));
  return { says: `${d.says} ${d.are ? 'are' : 'is'} due on ${inWords(date)} at ${time} UK time.`, source: r.source, url: r.url, rests: [r.id], entries: [{ of: d.of, role: 'due', value: null, unit: '', when: date, clock: time }], moves: [], open: true };
}
/** A release of the Federal Reserve, by its title. A day in the title is one of the release's own; a title with any other figure in it is left out, for nobody could check it. */
function releaseDraft(r: MacroRow): Draft[] {
  const title = cleanText(r.title, 160).replace(/["\u201c\u201d]/g, ''), { tokens, left } = scan(title);
  if (r.state !== 'news' || ABOUT_ONE.test(title) || speaksToAWriter(title) || /\d/.test(left) || tokens.some(t => t.is === 'num' || t.is === 'clock') || title.endsWith('\u2026')) return [];
  const day = london(Date.parse(r.at)).date, iso = (y: string | null, m: number | null, d: number | null): string | null => (y !== null && m !== null && d !== null ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null);
  // "December 8 and December 16, 2031": the year at the end holds for both.
  const times = tokens.flatMap(t => (t.is === 'when' ? [t] : [])), own = times.map((t, k) => iso(t.y ?? times.slice(k).find(x => x.y !== null)?.y ?? null, t.m, t.d));
  if (own.includes(null)) return [];
  return [{ says: `On ${inWords(day)} the Federal Reserve published this: ${title}.`, source: r.source, url: r.url, rests: [r.id], entries: [day, ...own as string[]].map(when => ({ of: 'fed' as const, role: 'now' as const, value: null, unit: '', when })), moves: [] }];
}

const shortMonth = (when: string): string => (when.includes('Q') ? `${when.slice(5)} ${when.slice(0, 4)}` : when.length === 7 ? `${MONTHS[Number(when.slice(5)) - 1]!.slice(0, 3)} ${when.slice(0, 4)}` : `${weekdayOf(when).slice(0, 3)} ${Number(when.slice(8))} ${MONTHS[Number(when.slice(5, 7)) - 1]!.slice(0, 3)}`);
const LABEL: Partial<Record<Of, string>> = { inflation: 'US inflation, 12 months', jobs: 'New US jobs in a month', unemployment: 'US unemployment', growth: 'US growth, annual rate', y3m: '3 months', y2: '2 years', y10: '10 years', y30: '30 years' };
const big = (s: Series, after: number): Graphic => { const now = s.points.at(-1)!, year = agoPoint(s, s.cadence === 'quarter' ? 4 : 12), last = agoPoint(s, 1); return { is: 'big', after, title: LABEL[s.of]!, source: OFFICES[now.row.source]!, figure: signedText(now), label: capital(inWords(now.when)), than: [last, year].flatMap(p => (p ? [{ label: shortMonth(p.when), text: signedText(p) }] : [])) }; };
const bars = (s: Series, after: number): Graphic[] => { const run = unbroken(s).slice(-13), now = run.at(-1)!; return run.length < 4 ? [] : [{ is: 'bars', after, title: `${LABEL[s.of]!}, month by month`, source: OFFICES[now.row.source]!, rows: run.map(p => ({ label: shortMonth(p.when), value: Number(formatDecimal(p.value)), text: signedText(p) })) }]; };
const days = (due: readonly MacroRow[], after: number): Graphic[] => (due.length ? [{ is: 'days', after, title: 'Coming up', source: 'The offices themselves', rows: due.slice(0, 6).map(r => ({ at: r.at, what: DUE[r.series]!.short, source: OFFICES[r.source]! })) }] : []);
function yields(all: ReadonlyMap<string, Series>, back: number, after: number): Graphic[] {
  const shown = ['us_yield_3m', 'us_yield_2y', 'us_yield_10y', 'us_yield_30y'].flatMap(k => { const s = all.get(k), now = s?.points.at(-1), then = s && dayBack(s, back); return s && now && then ? [{ s, now, then }] : []; }), first = shown[0];
  return first && shown.every(x => x.now.when === first.now.when && x.then.when === first.then.when) ? [{ is: 'pair', after, title: 'US Treasury yields', source: OFFICES.treasury!, before: shortMonth(first.then.when), now: shortMonth(first.now.when), rows: shown.map(({ s, now, then }) => ({ label: LABEL[s.of]!, before: then.text, now: now.text, way: sign(now.value - then.value) })) }] : [];
}

/** What the newsroom could write at this moment out of the economy's offices. `allowed`: the sources it may use (config/intelligence.json). */
/** `also`: what other official bodies published, by the hours the morning looks back (notices.ts). */
export function economyCandidates(rows: readonly MacroRow[], asOf: string, register: Register, allowed: readonly string[], also: (hours: number) => { drafts: Draft[]; sources: Source[] } = () => ({ drafts: [], sources: [] })): Candidate[] {
  const known = rows.filter(r => r.fetchedAt <= asOf && mayUse(r.source, register, allowed)), all = seriesOf(known, asOf, ALL), now = Date.parse(asOf), { date: today, time: clock } = london(now), weekday = weekdayOf(today), out: Candidate[] = [];
  const newestDue = new Map<string, string>();
  for (const r of known) if (r.state === 'due' && (newestDue.get(r.source) ?? '') < r.fetchedAt) newestDue.set(r.source, r.fetchedAt);
  const due = known.filter(r => r.state === 'due' && DUE[r.series] && r.fetchedAt === newestDue.get(r.source) && r.at > asOf).sort((a, b) => (a.at < b.at ? -1 : 1)), within = (n: number): MacroRow[] => due.filter(r => Date.parse(r.at) - now < n * DAY);
  const last = (k: string): Point | undefined => all.get(k)?.points.at(-1);
  /** Came in so lately, and not with the first reading of its source, which brings the whole past. */
  const isNew = (r: MacroRow, hours: number): boolean => now - Date.parse(r.fetchedAt) < hours * HOUR && known.some(x => x.series === r.series && x.state === 'out' && Date.parse(r.fetchedAt) - Date.parse(x.fetchedAt) > HOUR);
  const background = (not: readonly Of[], fed: boolean): Draft[] => [
    ...['us_cpi', 'us_unemployment', 'us_gdp'].flatMap(k => { const s = all.get(k), p = last(k); return s && p && !not.includes(s.of) ? [level(s, p)] : []; }), ...(!not.includes('y10') && all.get('us_yield_10y') ? [level(all.get('us_yield_10y')!, last('us_yield_10y')!)] : []),
    ...(fed ? due.filter(r => r.series === 'fed_decision').slice(0, 1).map(dueDraft) : []), ...(!not.includes('y10') && last('us_yield_10y') ? meaning('y10', last('us_yield_10y')!.row) : []),
  ];
  const put = (kind: Kind, subject: string, day: string, significance: number, about: string, drafts: readonly Draft[], lead: readonly MacroRow[], graphics: readonly Graphic[], theirs: readonly Source[] = []): void => {
    const sheet = newsSheet({ id: articleId(kind, subject, day), kind, subject, about, as_of: asOf, lead: lead.map(r => r.id) }, drafts, register, allowed), byId = new Map(known.map(r => [r.id, r])), sources = new Map<string, Source>();
    for (const f of sheet.facts) {
      const its = theirs.find(t => f.told && t.url === f.url);
      if (its) { sources.set(f.url, { ...its, facts: [f.id] }); continue; }
      const row = f.rests.map(id => byId.get(id)!)[0] ?? known.find(r => r.source === f.source && r.url === f.url)!, had = sources.get(row.url);
      if (had) { had.facts.push(f.id); if (row.fetchedAt > had.at) had.at = row.fetchedAt; } else sources.set(row.url, { name: OFFICES[row.source]!, what: row.state === 'due' ? 'Its calendar' : row.state === 'news' ? cleanText(row.title, 160) : WHAT[row.series]!, url: row.url, at: row.fetchedAt, of: row.source, facts: [f.id] });
    }
    out.push({ kind, subject, day, significance, graphics: [...graphics], sheet, sources: [...sources.values()] });
  };
  const must = (d: Draft): Draft => ({ ...d, must: true });

  // The day's figure.
  for (const [subject, keys, weight] of FIGURES) {
    const own = keys.flatMap(k => all.get(k) ?? []), first = own[0], p = first?.points.at(-1);
    if (!first || !p || !isNew(p.row, 36) || (subject === 'us_gdp' && estimateOf(p.row.title) === null)) continue; // a rate of growth is never told without which estimate it is
    const drafts = own.flatMap(s => {
      const now = s.points.at(-1)!, step = agoPoint(s, 1), year = agoPoint(s, s.cadence === 'quarter' ? 4 : 12);
      return [must(level(s, now)), ...(s.of === 'growth' ? estimate(now) : s.of === 'jobs' ? revisions(s, known) : []), ...(step ? [must(against(s, now, step, s.cadence === 'quarter' ? 'quarter' : 'month'))] : []), ...(year && s.of !== 'jobs' ? [against(s, now, year, 'year')] : []), ...streaks(s), ...extremes(s), ...meaning(s.of, now.row)];
    });
    put('economy', subject, london(Date.parse(p.row.fetchedAt)).date, weight, `${first.name}: the figure for ${inWords(p.when)}, out now`, [...drafts, ...background(own.map(s => s.of), true)], own.map(s => s.points.at(-1)!.row), [big(first, 0), ...own.slice(0, 2).flatMap((s, k) => bars(s, 1 + 2 * k)).slice(0, 2)]);
  }

  // The day before one that is due. One article a day, about the heaviest of them.
  const tomorrow = london(now + DAY).date, next = due.filter(r => london(Date.parse(r.at)).date === tomorrow).sort((a, b) => DUE[b.series]!.weight - DUE[a.series]!.weight || (a.series < b.series ? -1 : 1)), lead = next[0];
  if (lead && clock >= '12:00') {
    const d = DUE[lead.series]!, s = [...all.values()].find(x => x.of === d.of), p = s?.points.at(-1), step = s && agoPoint(s, 1);
    put('ahead', lead.series, today, d.weight - 15, `${d.short}: it is due on ${inWords(tomorrow)}`, [
      must(dueDraft(lead)), ...next.slice(1, 3).map(r => must(dueDraft(r))), ...meaning(d.of, lead), ...(s && p ? [must(level(s, p)), ...(step ? [against(s, p, step, 'quarter')] : [])] : []),
      ...['us_cpi', 'us_unemployment', 'us_payrolls'].flatMap(k => { const x = all.get(k), now = x?.points.at(-1), was = x && agoPoint(x, 1); return x && now ? [level(x, now), ...(was ? [against(x, now, was, 'month')] : [])] : []; }),
      ...(all.get('us_yield_2y') ? [level(all.get('us_yield_2y')!, last('us_yield_2y')!)] : []), ...background(['inflation', 'unemployment', d.of], d.of !== 'fed'),
    ], [lead], [...days(within(8), 0), ...(s ? bars(s, 2) : bars(all.get('us_cpi') ?? { ...SERIES.us_cpi!, series: 'us_cpi', points: [] }, 2))]);
  }

  const ten = all.get('us_yield_10y'), tenNow = ten?.points.at(-1);
  const figures = (hours: number): Series[] => ['us_cpi', 'us_payrolls', 'us_unemployment', 'us_gdp'].flatMap(k => { const s = all.get(k); return s && isNew(s.points.at(-1)!.row, hours) ? [s] : []; });
  const releases = (hours: number): MacroRow[] => known.filter(r => r.series === 'fed_release' && now - Date.parse(r.at) < hours * HOUR && now - Date.parse(r.fetchedAt) < hours * HOUR && releaseDraft(r).length > 0).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 3);
  const told = (s: Series): Draft[] => { const p = s.points.at(-1)!, step = agoPoint(s, 1); return [must(level(s, p)), ...(step ? [against(s, p, step, s.cadence === 'quarter' ? 'quarter' : 'month')] : [])]; };

  // The morning, on the days an office works. Without anything new or near there is nothing to tell, and then there is none.
  if (weekday !== 'Sunday' && weekday !== 'Saturday' && clock >= MORNING[0] && clock < MORNING[1] && ten && tenNow) {
    const hours = weekday === 'Monday' ? 73 : 25, fresh = figures(hours), out24 = releases(hours), soon = within(7).slice(0, 4), isFresh = isNew(tenNow.row, hours), theirs = also(hours);
    if (fresh.length || out24.length || theirs.drafts.length || isFresh || within(2).length) {
      const others = ['us_yield_2y', 'us_yield_30y'].flatMap(k => all.get(k) ?? []);
      put('briefing', 'morning', today, 70, `The morning of ${inWords(today)}: what came out and what is due`, [
        ...fresh.flatMap(told), ...out24.flatMap(releaseDraft), ...theirs.drafts, must(level(ten, tenNow)), ...daysAgo(ten, 1, 'day'), ...daysAgo(ten, 7, 'week'), ...others.flatMap(s => [level(s, s.points.at(-1)!), ...daysAgo(s, 1, 'day')]), ...gapOf(all, 7, 'week'),
        ...soon.map((r, k) => (k === 0 ? must(dueDraft(r)) : dueDraft(r))), ...meaning('y10', tenNow.row), ...background([...fresh.map(s => s.of), 'y10'], !soon.some(r => r.series === 'fed_decision')),
      ], [...fresh.map(s => s.points.at(-1)!.row), tenNow.row], [...yields(all, 1, 0), ...days(soon, 2)], theirs.sources);
    }
  }
  if (weekday === 'Saturday' && clock >= SATURDAY[0] && clock < SATURDAY[1] && ten && tenNow && now - Date.parse(`${tenNow.when}T00:00:00Z`) < 4 * DAY) {
    const fresh = figures(7 * 24), ahead = within(9).slice(0, 4);
    put('week', 'week', today, 65, `The week to ${inWords(tenNow.when)} in figures`, [
      ...fresh.flatMap(told), must(level(ten, tenNow)), ...daysAgo(ten, 7, 'week').map(must), ...['us_yield_2y', 'us_yield_30y', 'us_yield_3m'].flatMap(k => { const s = all.get(k); return s ? [level(s, s.points.at(-1)!), ...daysAgo(s, 7, 'week')] : []; }), ...gapOf(all, 7, 'week'),
      ...releases(7 * 24).flatMap(releaseDraft), ...ahead.map(dueDraft), ...meaning('y10', tenNow.row), ...background([...fresh.map(s => s.of), 'y10'], !ahead.some(r => r.series === 'fed_decision')),
    ], [...fresh.map(s => s.points.at(-1)!.row), tenNow.row], [...yields(all, 7, 0), ...days(ahead, 2)]);
  }
  return out;
}
/** London's clock. The Treasury's yields of the day before are read at ten past seven, so a morning that began sooner would tell those of two days ago. */
export const MORNING = ['07:25', '11:00'] as const, SATURDAY = ['08:25', '14:00'] as const;
export const articleId = (kind: Kind, subject: string, day: string): string => `${kind}-${subject.replace(/[^A-Za-z0-9.]+/g, '-').toLowerCase()}-${day}`;
export type { Move };
