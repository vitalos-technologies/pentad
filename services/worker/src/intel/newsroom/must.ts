// What may not be left out (INT-083, docs/37-newsroom.md section 3). A record of some kinds misleads without one thing: a charge without what it is for, a proposal without its "if", a yearly rate without "annual". The list
// is worked out from the sheet alone, so the writer reads it before, code holds the article against it after, and the same article gives the same answer on any day. Pure.
import type { Article, Sentence } from './answer.ts';
import type { Fact, NewsSheet } from './facts.ts';
import { MERGER, SMALL, figures, hasName, stem } from './told.ts';
import { readable } from './text.ts';
import { namesIn, wordsOf } from '../official/words.ts';

/** `what`: as the writer reads it. */
export interface Must { what: string; isIn: (a: Whole) => boolean }
interface Whole { head: string; text: string; sentences: readonly Sentence[] }

const CHARGE = /\b(?:charg(?:e[sd]|ing)|accus(?:e[sd]|ing)|indict(?:s|ed)|su(?:e[sd]|ing)|fil(?:e[sd]|ing) (?:an? |the )?(?:\w+ ){0,2}(?:lawsuit|suit|complaint|charges)|plea(?:d(?:s|ed|ing)?)? guilty|convicted)\b/i, WHAT_FOR = /\b(?:with|over|for|about|that|to|from|of)\b(.+)/i;
const SETTLED = /\b(?:settl(?:e[sd]?|ing|ements?)|(?:consent|proposed|cease-and-desist|stipulated) (?:order|decree|judge?ment)|consent(?:s|ed) to|(?:agree[sd]?|sentenced|ordered) to\b[^.;]{0,60}\b(?:pay|penalt(?:y|ies)|fines?|order|settle\w*)|without admitting)\b/i;
const OUTCOME = new RegExp(`${SETTLED.source}|\\b(?:guilty|convict\\w*|acquit\\w*|dismiss\\w*|sentenc\\w*|judge?ment|(?:was|were|is|are|been) (?:fined|barred|ordered)|(?:charges?|case) (?:\\w+ )?dropped)\\b`, 'i');
const PENALTY = /\b(?:penalt\w*|fine[sd]?|pay(?:s|ing)?|paid|disgorge\w*|settle\w*|restitution)\b/i, ADMITS = /\b(?:without|neither|nor|not?)\b[^.;]{0,40}\badmi(?:t|ss)/i, DENIES = /\bden(?:y|ie[sd]|ying|ials?)\b/i;
const PROPOSES = /\b(?:propos(?:e[sd]?|ing|als?)|draft|consult(?:s|ed|ing|ations?)?)\b/i, RULES = /\b(?:rules?|rulemaking|regulations?|standards?|guidelines?|guidance|requirements?|amendments?|directives?|legislation|laws?|bills?|limits?|caps?|bans?|tariffs?|dut(?:y|ies)|lev(?:y|ies)|tax(?:es)?|fees?)\b/i;
const ADOPTED = /\b(?:adopt(?:s|ed)|finali[sz]e[sd]|final (?:rules?|guidance))\b/i, IF_ADOPTED = /\bonly if\b[^.;]{0,40}\b(?:adopt|approv|agree)/i;
const ALLOWS = /\b(?:approv|clear|authori[sz]|allow|permit)\w*/i, CONDITION = /\b(?:conditional(?:ly)?|on (?:the )?condition|subject to|(?:with|under) (?:\w+ )?conditions|provided that)\b/i;
/** A rule that is only proposed. A merger that is proposed is none. */
export const isProposal = (title: string, lines: readonly string[]): boolean => !ADOPTED.test(`${title} ${lines[0] ?? ''}`) && [title, ...lines].some(l => PROPOSES.test(l) && RULES.test(l) && !MERGER.test(l));
/** Our own line beside the notice's. */
export const ONLY_IF = 'What is proposed applies only if it is adopted.';

const named = (a: Whole, id: string): string => a.sentences.filter(s => s.facts.includes(id)).map(s => s.text).join(' ');
/** The words that say something after the "with" or the "over" of a charge, or of a penalty. Six are enough to know it by. */
const saysFor = (line: string, of = CHARGE, what = WHAT_FOR): string[] => { const m = of.exec(line), after = m && what.exec(line.slice(m.index + m[0].length))?.[1]; return after ? [...new Set(wordsOf(after.replace(/(?<!^)\p{Lu}[\p{L}\p{N}&-]*/gu, ' ')).filter(w => !SMALL.has(w) && !/\d/.test(w)).map(stem))].slice(0, 6) : []; };

/** Null: the notice itself doesn't say what would have to be told, so nothing can be written about it. */
function ofNotice(facts: readonly Fact[]): Must[] | null {
  const office = new RegExp(`(?<![\\p{L}\\p{N}])(?:[Tt]he )?(?:U\\.?S\\.? )?(?:${[...new Set(facts.flatMap(f => f.told!.by))].sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  // In a title every word may have a capital, so what it says is taken from the lines, when they say it.
  const lines = facts.map(f => ({ id: f.id, text: f.told!.text })), body = lines.slice(1), by = (re: RegExp): typeof lines => { const own = body.filter(l => re.test(l.text)); return own.length ? own : lines.filter(l => re.test(l.text)); };
  const out: Must[] = [], charged = by(CHARGE), settled = by(SETTLED), all = lines.map(l => l.text).join(' ');
  if (charged.length) {
    const said = charged.map(l => saysFor(l.text)).filter(w => w.length > 0), why = said.length ? said : body.map(l => saysFor(l.text, PENALTY, /\b(?:over|for)\b(.+)/i)).filter(w => w.length > 0);
    if (!why.length) return null;
    out.push({ what: 'what the charge or the lawsuit is for', isIn: a => { const own = new Set(wordsOf(a.text).map(stem)); return why.some(w => w.filter(x => own.has(x)).length * 2 >= w.length); } });
    for (const l of body.filter(x => OUTCOME.test(x.text))) out.push({ what: `how it ended, in ${l.id}`, isIn: a => OUTCOME.test(named(a, l.id)) });
  }
  if (settled.length) {
    // The first name of each such line is the one it is about; "Alder Foods and Birch Foods" are two. In a title, where every word may have a capital, it is the first that the lines know as a name.
    const names = (text: string): ReturnType<typeof namesIn> => namesIn(text.replace(office, ' ').replace(/^\s*(?:Today|In|On|The|Under|Without)\b/, ' '));
    const whom = [...new Set(settled.flatMap(l => (l === lines[0] ? body.flatMap(b => names(b.text)).filter(n => hasName(l.text, n.name)) : names(l.text)).slice(0, 1).flatMap(n => n.name.split(/ and /).map(x => x.replace(/,? (?:Inc|Corp|Corporation|LLC|Ltd|Limited|PLC|plc|AG|SA|NV|Co|LP|LLP)$/, '')))))];
    if (!whom.length) return null;
    const day = facts[0]!.told!.day, years = [...new Set([...settled, ...charged, ...lines.filter(l => /\b(?:from|between|since)\b[^.]{0,20}\b(?:19|20)\d\d\b/i.test(l.text))].flatMap(l => l.text.match(/\b(?:19|20)\d\d\b/g) ?? []))].filter(y => y !== day?.slice(0, 4)), sums = [...new Set(lines.filter(l => PENALTY.test(l.text)).flatMap(l => figures(l.text).map(f => f.is).filter(f => /^[$\u00a3\u20ac]/.test(f))))];
    for (const n of whom.filter(x => !whom.some(y => y !== x && hasName(y, x)))) out.push({ what: `whom the settlement is about: ${n}`, isIn: a => hasName(a.text, n) });
    for (const y of years) out.push({ what: `the year ${y}`, isIn: a => a.text.includes(y) });
    if (sums.length) out.push({ what: 'the penalty, each sum of it', isIn: a => { const own = new Set(figures(a.text).map(f => f.is)); return sums.every(s => own.has(s)); } });
    if (ADMITS.test(all)) out.push({ what: 'that nothing was admitted or denied, as the notice says it', isIn: a => ADMITS.test(a.text) && (!DENIES.test(all) || DENIES.test(a.text)) });
  }
  if (ALLOWS.test(all) && CONDITION.test(all)) out.push({ what: 'that there is a condition, in the title or the standfirst too, and which', isIn: a => CONDITION.test(a.head) && by(CONDITION).some(l => CONDITION.test(named(a, l.id))) });
  if (isProposal(lines[0]!.text, body.map(l => l.text))) out.push({ what: 'that it is only proposed, in the title or the standfirst too', isIn: a => PROPOSES.test(a.head) && PROPOSES.test(a.text) }, { what: 'that it applies only if it is adopted', isIn: a => IF_ADOPTED.test(a.text) });
  return out;
}

/** Whatever an article from this sheet has to tell besides its "must" lines. */
export function mustBeTold(sheet: Pick<NewsSheet, 'kind' | 'subject' | 'facts'>): Must[] | null {
  if (sheet.kind === 'notice' || sheet.kind === 'press') return ofNotice(sheet.facts.filter(f => f.told));
  const out: Must[] = [];
  if (sheet.subject === 'us_gdp') {
    const which = sheet.facts.map(f => /\bis the (\w+) estimate\b/.exec(f.says)?.[1]).find(Boolean);
    if (!which) return null;
    out.push({ what: 'that the rate is an annual rate', isIn: a => /\bannual rate\b/i.test(a.text) }, { what: `that it is the ${which} estimate`, isIn: a => new RegExp(`\\b${which} estimate\\b`, 'i').test(a.text) });
  }
  if (sheet.subject === 'us_jobs') {
    for (const f of sheet.facts.filter(x => x.entries.some(e => e.role === 'from'))) out.push({ what: `what was revised, in ${f.id}`, isIn: a => /\brevis/i.test(named(a, f.id)) });
    for (const f of sheet.facts.filter(x => /\bstrikes?\b/i.test(x.says))) out.push({ what: `the strike, in ${f.id}`, isIn: a => /\bstr(?:ike|uck)/i.test(named(a, f.id)) });
  }
  return out;
}
/** What of it an article leaves out. */
export function leftOut(a: Article, sheet: NewsSheet): string[] {
  const sentences = a.paragraphs.flatMap(p => p.sentences).map(s => ({ ...s, text: readable(s.text) })), whole: Whole = { head: `${readable(a.title.text)} ${readable(a.standfirst.text)}`, text: sentences.map(s => s.text).join(' '), sentences };
  return (mustBeTold(sheet) ?? [{ what: 'what the record itself does not say', isIn: () => false }]).filter(m => !m.isIn(whole)).map(m => m.what);
}
