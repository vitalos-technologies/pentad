// Every sentence an agent's check or decision is shown with (ADR-021). The model picks facts, themes and a reason; the words are
// written here, from values that code built. So nothing a model or a provider wrote can reach a screen or the manager.
import { EVENT_WORDS } from '@pentad/core/events';
import { fundamentalsSignal, sentimentSignal, type CheckSignal, type NewsLabel, type MoodSignal, type SignalRules } from '@pentad/core/signals';
import { THEMES, type Side, type ThemeKey } from './themes.ts';
import { longDate } from './facts.ts';
import type { FactItem, FactSheet, ToldSec } from './sheet.ts';

const MINUS = '\u2212';
const DATE = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });

/** What one fact says, in words. `good` is 1 or -1 when its own value shows which way it points, else 0. */
export interface Told { good: -1 | 0 | 1; sentence: string; short: string }
const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);

/** A level that is good above zero and bad below it. `loss` is its name when it is below. */
const signed = (name: string, was: string, loss: string | null) => (v: string): Told => {
  const below = v.startsWith(MINUS), size = v.replace(MINUS, '');
  return below && loss !== null ? { good: -1, sentence: `${loss} was ${size}`, short: `${loss} ${size}` } : { good: below ? -1 : /[1-9]/.test(v) ? 1 : 0, sentence: `${name} ${was} ${v}`, short: `${name} ${v}` };
};
/** A level that says nothing by itself, but for one below zero. */
const level = (name: string, was = 'was') => (v: string): Told => ({ good: v.startsWith(MINUS) ? -1 : 0, sentence: `${name} ${was} ${v}`, short: `${name} ${v}` });
const moved = (name: string, over: string, tail = '') => (v: string): Told => {
  const size = v.replace(/^[+\u2212]/, '');
  if (!/^[+\u2212]/.test(v)) return { good: 0, sentence: `${name} hardly changed ${over}`, short: `${name} flat${tail}` };
  const up = v.startsWith('+');
  return { good: up ? 1 : -1, sentence: `${name} ${up ? 'rose' : 'fell'} ${size} ${over}`, short: `${name} ${up ? 'up' : 'down'} ${size}${tail}` };
};

const FACTS: Record<string, (v: string, i: FactItem) => Told> = {
  revenue_yoy: moved('Revenue', 'year over year'),
  gross_margin: level('Gross margin'), operating_margin: signed('Operating margin', 'was', null),
  net_income: signed('Net income', 'was', 'Net loss'), operating_income: signed('Operating income', 'was', 'Operating loss'),
  eps_diluted: signed('Earnings per share', 'were', 'Loss per share'),
  free_cash_flow: signed('Free cash flow', 'was', null), operating_cash_flow: signed('Cash from operations', 'was', null),
  net_cash: v => (v.startsWith(MINUS) ? { good: -1, sentence: `Long-term debt was ${v.replace(MINUS, '')} more than cash`, short: `${v.replace(MINUS, '')} more debt than cash` } : { good: /[1-9]/.test(v) ? 1 : 0, sentence: `Cash was ${v} more than long-term debt`, short: `${v} more cash than debt` }),
  revenue: level('Revenue'), gross_profit: level('Gross profit'), cash: level('Cash'), debt: level('Long-term debt'), equity: level("Shareholders' equity"), capex: level('Capital spending'), shares_diluted: level('Diluted shares', 'were'),
  eps_beat: v => ({ good: 1, sentence: `Earnings per share beat the estimate, at ${v.replace('an estimate of ', '')}`, short: 'Earnings above the estimate' }),
  eps_miss: v => ({ good: -1, sentence: `Earnings per share missed the estimate, at ${v.replace('an estimate of ', '')}`, short: 'Earnings below the estimate' }),
  eps_met: v => ({ good: 0, sentence: `Earnings per share met the estimate, at ${v.replace('an estimate of ', '')}`, short: 'Earnings as estimated' }),
  recommendations: v => ({ good: 0, sentence: `Analysts' recommendations were ${v}`, short: 'Analysts have views on it' }),
  next_earnings: v => ({ good: 0, sentence: `The next earnings date is ${DATE.format(new Date(v))}`, short: 'Next earnings date is known' }),
  filing: (v, i) => ({ good: 0, sentence: `A new ${v} was filed on ${DATE.format(new Date(i.date))}`, short: `New ${v} filed` }),
  more_filings: v => ({ good: 0, sentence: `${v} more filings were new`, short: `${v} more new filings` }),
  market_value: level('Market value', 'is'), supply: level('Coins in circulation', 'are'),
  change_7d: moved('The price', 'over 7 days', ' in 7 days'), change_30d: moved('The price', 'over 30 days', ' in 30 days'),
};
/** Which fact counts most when code has to choose one. The first that is on the sheet and points the way that is asked for. */
export const STRONGEST = ['revenue_yoy', 'operating_margin', 'net_income', 'free_cash_flow', 'operating_income', 'eps_diluted', 'net_cash', 'operating_cash_flow', 'eps_beat', 'eps_miss', 'gross_margin', 'equity', 'gross_profit', 'change_30d', 'change_7d'] as const;

export function told(i: FactItem): Told {
  const write = FACTS[i.fact];
  if (!write) throw new Error(`no words for the fact ${i.fact}`);
  return write(i.value, i);
}
/** "in the quarter to 30 September 2026", from a period as the sheet has it. */
const when = (i: FactItem): string => { const now = i.period?.split(' against ')[0]; return !now ? '' : now.startsWith('at ') ? ` ${now}` : ` in the ${now}`; };

const LONGEST = 220, SHORT = 60;
/** The chosen facts in their order and then the strongest one against them. A period is said once, with the first fact it is of. */
export function fundamentalsWords(chosen: readonly FactItem[], against: FactItem | null): { summary: string; short_reason: string } {
  const all = (list: readonly FactItem[]): string => {
    const said = new Set<string>();
    return [...list.map(i => [i, false] as const), ...(against ? [[against, true] as const] : [])].map(([i, other]) => {
      const period = when(i), text = `${told(i).sentence}${said.has(period) ? '' : period}`;
      said.add(period);
      return `${other ? `Against that, ${lower(text)}` : text}.`;
    }).join(' ');
  };
  let list = chosen;
  while (list.length > 1 && all(list).length > LONGEST) list = list.slice(0, -1); // whole facts only: never a cut sentence
  const [first, second] = chosen.map(i => told(i).short), both = second === undefined ? '' : `${first}, ${lower(second)}`;
  return { summary: all(list), short_reason: both && both.length <= SHORT ? both : first! };
}

export const GRAVE = 'Told the SEC of a grave event';
const UNSEEN = {
  'not known': "Whether the company told the SEC of something grave isn't known: its filings weren't read lately.",
  'files other forms': "The company files other forms with the SEC, so a bankruptcy or a delisting can't be seen here.",
};
const TOLD = new RegExp(`(?:^| )(?:On \\d{1,2} [A-Z][a-z]+ \\d{4} the company told the SEC |${Object.values(UNSEEN).map(s => s.replaceAll('.', '\\.')).join('|')}).*$`, 's');
/** What the company told the SEC, for the end of the text. Nothing is said only when its list was read and nothing stands. */
export function toldWords(t: ToldSec | undefined): string {
  if (!t) return '';
  if (t.state !== 'read') return UNSEEN[t.state];
  const [first] = t.events; // the one that stands longest
  return first ? `${t.events.map(e => `On ${longDate(e.date)} the company told the SEC ${EVENT_WORDS[e.item] ?? `of an event under item ${e.item}`}.`).join(' ')} This check can't be positive before ${longDate(first.until)}.` : '';
}
/** The text without what was known of the SEC's filings, which always stands at its end. The manager is a model too, and is not told of an event: it could tip a sale (ADR-024). */
export const withoutTold = (text: string): string => text.replace(TOLD, '');
/** What a score comes to for this name. While a grave event stands a "+" is a "=": it never makes a "-" and never lifts one (ADR-024). */
export function companyOf(a: { score: number; summary: string; short_reason: string }, sheet: FactSheet, rules: SignalRules): CheckSignal & { text: string; short_reason: string } {
  const own = fundamentalsSignal(a.score, rules), told = sheet.told_sec, text = [a.summary, toldWords(told)].filter(Boolean).join(' ');
  return own.signal === '+' && told?.state === 'read' && told.events.length ? { signal: '=', label: `Neutral \u00b7 ${a.score}/10`, text, short_reason: GRAVE } : { ...own, text, short_reason: a.short_reason };
}

/** An earlier day's verdict, carried forward: its "+" goes as well while a grave event stands today. What that day said it couldn't see goes with it. */
export function carriedOf<V extends { signal: string; label: string; score: number | null; text: string | null; short_reason: string | null }>(v: V, told: ToldSec): V {
  if (v.signal !== '+' || told.state !== 'read' || !told.events.length) return v;
  const own = withoutTold(v.text ?? '');
  return { ...v, signal: '=', label: `Neutral \u00b7 ${v.score}/10`, text: [own, toldWords(told)].filter(Boolean).join(' '), short_reason: GRAVE };
}

/** How the AI read the stories. That is all it is: nobody has checked them. */
const readAs = (labels: readonly string[]): string => {
  const n = (label: string): number => labels.filter(l => l === label).length;
  return `The AI read ${n('bullish')} of ${labels.length} ${labels.length === 1 ? 'story' : 'stories'} as bullish and ${n('bearish')} as bearish.`;
};
const reports = (key: ThemeKey, count: number): string => (count > 1 ? `${count} news reports of ${THEMES[key].many}` : `a news report of ${THEMES[key].one}`);
/** At most two themes a side. When a side has none, how the stories were read is said as well, so that one side never looks like the whole. */
export function sentimentWords(themes: readonly { theme: ThemeKey; count: number }[], labels: readonly string[]): string {
  const side = (s: Side): string => themes.filter(t => THEMES[t.theme].side === s).slice(0, 2).map(t => reports(t.theme, t.count)).join(' and ');
  const bull = side('bull'), bear = side('bear');
  return [bull && `Bulls: ${bull}.`, bear && `Bears: ${bear}.`, ...(bull && bear ? [] : [readAs(labels)])].filter(Boolean).join(' ');
}

/** The last sentence when stories close together count for less, so that the share and the stories beside it are no riddle. */
export const closeTogether = (r: SignalRules): string => `Stories within ${r.burstHours} hours are often one event, so at most ${r.burstMax} on each side count.`;
/** What the labels come to for this name: the signal, and the words beside it. */
export function moodOf(a: { labels: readonly { id: string; label: NewsLabel }[]; text: string }, sheet: FactSheet, rules: SignalRules): MoodSignal & { text: string; short_reason: string | null } {
  const times = new Map(sheet.items.flatMap(i => ('published' in i ? [[i.id, Date.parse(i.published)] as const] : [])));
  const mood = sentimentSignal(a.labels.map(l => ({ label: l.label, at: times.get(l.id) ?? NaN })), rules);
  return { ...mood, text: mood.lessened ? `${a.text} ${closeTogether(rules)}` : a.text, short_reason: mood.bullishPct === null ? null : `${mood.label} in the news` };
}
