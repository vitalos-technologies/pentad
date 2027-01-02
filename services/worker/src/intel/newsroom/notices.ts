// What official bodies publish, for the newsroom (INT-071, INT-081, docs/37-newsroom.md section 2). Which of it may be written about at all is decided here and by code: an accusation that may be about a person,
// a death, a text that speaks to whoever writes, a title alone and what has nothing to do with this app are left out before anybody is asked. What stands on the page by itself has milder rules (official/held.ts). Pure; official/job.ts reads them.
import outletsFile from '../../../../../config/newsroom-sources.json' with { type: 'json' };
import { speaksToAWriter } from '../../agents/clean.ts';
import { london } from '../../run/schedule.ts';
import type { Register } from '../analyst/sheet.ts';
import type { Note } from './corrections.ts';
import type { Candidate, Source } from './economy.ts';
import { PERSON } from '../official/held.ts';
import { LINE_FROM, BODIES as OFFICIAL, SPEECH, judged, partsOf, same, subjectOf, type Body as Office, type Seen as Judged } from '../official/notices.ts';
import type { Stocks } from '../official/held.ts';
import type { NoticeRow } from '../official/store.ts';
import { inWords, namesIn, wordsOf } from '../official/words.ts';
import { newsSheet, type Draft, type NewsSheet } from './facts.ts';
import { ONLY_IF, isProposal, mustBeTold } from './must.ts';
import { CASE, SMALL, TAKEN_BACK, heldIn, stem } from './told.ts';

/** A body of the register of official sources, or an outlet of the newsroom's own. */
export interface Body extends Office { class: string; owner: string | null; /** The names an article may give it. */ called: string[] }
const CALLED: Record<string, string[]> = outletsFile.called;
export const BODIES: readonly Body[] = [...OFFICIAL.map(b => ({ ...b, class: 'official', owner: null, called: CALLED[b.id]! })), ...outletsFile.sources];
/** What stands under an article that uses it: where its licence asks for it, also that the words are ours. */
export const creditOf = (b: Body): { text: string; url: string } => ({ text: outletsFile.changed.includes(b.id) ? `${b.credit} Pentad changed the text.` : b.credit, url: b.terms });
/** An office may stand alone. An outlet is read only while the switch is on and the Owner has named it, and its own terms have to allow it in any case. */
export const mayRead = (b: Body, { notices, outlets, outlets_named }: { notices: boolean; outlets: boolean; outlets_named: readonly string[] }): boolean => b.on && b.ai === 'yes' && (b.class === 'official' ? notices : outlets && outlets_named.includes(b.id));
/** The same register in the form of the engine's, so that one rule says what may be on a sheet. */
export const asRegister = (r: Register): Register => ({ sources: [...r.sources, ...BODIES.map(({ id, name, ai }) => ({ id, name, ai }))] });

/** A notice that takes back something of what it says bears nothing out. */
export const takesBack = ({ title, summary }: Pick<NoticeRow, 'title' | 'summary'>): boolean => [title, ...(summary ?? '').split(/(?<=[.!?;:])["\u201c\u201d\u2019]?\s+|,?\s+(?:but|yet|though|although)\s+/)].some(x => TAKEN_BACK.test(x));
const HOUR = 3_600_000, FRESH = 36 * HOUR, MOST_LINES = 4, ENOUGH_WORDS = 12;
/** From this weight a notice can be an article. From the page's own it can be a line of the morning. */
const ARTICLE_FROM = 50;
/** What the name of a firm, an office or a place has in it. */
const ORGANISATION = /\b(?:Inc|Corp|Corporation|LLC|Ltd|Limited|LP|LLP|PLC|plc|AG|SA|NV|Co|Company|Companies|Bank|Bancorp|Group|Holdings?|Capital|Partners|Funds?|Trust|Technolog(?:y|ies)|Systems|Services?|Industries|International|Global|Energy|Pharma\w*|Therapeutics|Labs?|Laboratories|Health\w*|Hospital|Medical|Insurance|Grid|Foods|Motors|Airlines|Airways|Stores|Software|Semiconductors?|Media|Entertainment|Electric|Brands|Products|Networks|Investments|Ventures|Logistics|Chemicals|Materials|Solutions|Devices|Platforms|Financial|Securities|Exchange|Commission|Commodity|Department|Division|Office|Bureau|Agency|Authority|Administration|Board|Courts?|Circuit|District|Act|Code|Regulations?|Rules?|Section|Union|States?|Kingdom|Governments?|Treasury|Markets?|University|Program(?:me)?|Directive|Parliament|Council|Ministry|America|Europe|New York|New Jersey|California|Texas|Florida|San Francisco|Los Angeles|Hong Kong|Puerto Rico|South Korea|North Carolina|South Carolina|Washington|White House)\b/;
/** An accusation that may be about a person is never written about, whoever makes it. Two or three names in a row that are no firm, no office and no place may be one. In doubt it is. */
export function mayBeAPerson(title: string, lines: readonly string[]): boolean {
  const all = [title, ...lines].join(' ');
  if (!CASE.test(all)) return false;
  // In a title every word can have a capital, so without a sentence nobody can tell.
  return lines.length === 0 || PERSON.test(all) || lines.some(l => namesIn(l).some(n => /\s/.test(n.name) && !ORGANISATION.test(n.name)));
}
/** The notices that may be written about, the weightiest first. An article says more than a title does, so far less may be one than may stand on the page: nothing held, nothing about a person, nothing that takes something back, no speech. */
export const usable = (rows: readonly NoticeRow[], asOf: string, allowed: readonly string[], within = FRESH, stocks?: Stocks): Judged[] => judged(rows, asOf, allowed, within, stocks).filter(s => s.kept === null && s.body.ai === 'yes' && !s.title.includes(SPEECH) && !takesBack(s.row)
  && !speaksToAWriter(`${s.row.title}. ${s.row.summary ?? ''}`) && heldIn([s.title, ...s.lines].join(' '), true) === null && !mayBeAPerson(s.title, s.lines));

const end = (t: string): string => t.replace(/[.\s]+$/, '');
/** The lines of a notice, each with the words of the office and no others. `most`: of them. */
export function draftsOf({ row, body, out, title, lines }: Judged, most = 1 + MOST_LINES): Draft[] {
  const day = body.dated === 'published' ? london(Date.parse(out)).date : null, about = { source: row.source, url: row.url, rests: [row.id], entries: [], moves: [] }, by = { by: CALLED[body.id] ?? [body.name], day, outlet: false };
  return [title, ...lines].slice(0, most).map((text, k): Draft => ({ ...about, says: k === 0 ? `A notice of the ${body.name}${day ? ` of ${inWords(day)}` : ''}, by its title: ${end(text)}.` : `The same notice says: ${text}`, told: { ...by, text }, ...(k === 0 && most > 1 && { must: true as const }) }));
}
export const sourceOf = ({ row, body, out, title }: Judged, facts: string[]): Source => ({ name: body.name, what: title, url: row.url, at: out, of: body.id, facts });

/** One article for each notice that weighs enough and says more than its title. */
export function noticeCandidates(rows: readonly NoticeRow[], asOf: string, register: Register, allowed: readonly string[], stocks?: Stocks): Candidate[] {
  return usable(rows, asOf, allowed, FRESH, stocks).filter(s => s.weight >= ARTICLE_FROM && s.lines.length > 0 && new Set([s.title, ...s.lines].flatMap(wordsOf).filter(w => !SMALL.has(w)).map(stem)).size >= ENOUGH_WORDS).flatMap((s): Candidate[] => {
    const subject = subjectOf(s.row), day = london(Date.parse(s.out)).date, drafts = draftsOf(s), ours: Draft[] = isProposal(s.title, s.lines) ? [{ says: ONLY_IF, source: s.row.source, url: s.row.url, rests: [s.row.id], entries: [], moves: [], means: { of: null, rest: ONLY_IF.replace(/^What is proposed /, '') }, must: true }] : [], sheet = newsSheet({ id: `notice-${subject}-${day}`, kind: 'notice', subject, about: `a notice of the ${s.body.name}`, as_of: asOf, lead: [s.row.id] }, [...drafts, ...ours], register, allowed);
    return mustBeTold(sheet) === null ? [] : [{ kind: 'notice', subject, day, significance: s.weight, sheet, graphics: [], sources: [sourceOf(s, sheet.facts.map(f => f.id))], names: s.names }];
  });
}
/** What was published besides, for the morning: a line each, by its first sentence or its title. One that misleads in a single line, such as a charge or a proposal, waits for an article of its own. */
export function noticeLines(rows: readonly NoticeRow[], asOf: string, allowed: readonly string[], hours: number, stocks?: Stocks): { drafts: Draft[]; sources: Source[] } {
  const some = usable(rows, asOf, allowed, hours * HOUR, stocks).filter(s => s.weight >= LINE_FROM && mustBeTold({ kind: 'notice', subject: '', facts: draftsOf(s).map((d, k) => ({ id: `F${k + 1}`, ...d })) })?.length === 0).slice(0, 3);
  return { drafts: some.flatMap(s => draftsOf(s, 1)), sources: some.map(s => sourceOf(s, [])) };
}

/** The body has changed what the article rests on: then nothing of it stands. Seen for as long as the page is in its feed. */
export function noticeNotes(sheet: Pick<NewsSheet, 'id' | 'as_of' | 'facts' | 'lead'>, told: ReadonlySet<string>, rows: readonly NoticeRow[]): Note[] {
  const byId = new Map(rows.map(r => [r.id, r])), rests = new Set([...sheet.lead, ...sheet.facts.filter(f => told.has(f.id)).flatMap(f => f.rests)]);
  return [...rests].flatMap((id): Note[] => {
    const old = byId.get(id), now = old && rows.filter(r => r.source === old.source && r.url === old.url && r.fetchedAt > sheet.as_of).sort((a, b) => (a.fetchedAt < b.fetchedAt ? 1 : -1))[0];
    if (!old || !now || same(`${now.title} ${now.summary ?? ''}`, `${old.title} ${old.summary ?? ''}`)) return [];
    return [{ id: `${sheet.id}:${now.id}`, article_id: sheet.id, state: sheet.lead.includes(id) ? 'withdrawn' : 'correction', text: `The ${BODIES.find(b => b.id === old.source)?.name ?? 'office'} has changed this notice since the article was written: ${end(partsOf(old).title)}.`, record: now.id }];
  });
}
