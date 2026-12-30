// The manager's reasons (ADR-021): a closed list, each with a test of its own against that name's checks and the action. A reason that
// is not true of the name drops the decision. The sentence is written here, from the checks' own short reasons.
export type Signal = '+' | '=' | '-' | 'none';
export type CheckName = 'fundamentals' | 'sentiment' | 'technicals';
export interface CheckFact { signal: Signal; /** The check's short reason, written by code. */ short: string | null; /** The day it is from, when it was carried over from an earlier evening. */ from?: string; /** It had nothing to judge, or isn't used: its "=" is no opinion, and the screens don't count it. */ silent?: boolean }
export type Checks = Record<CheckName, CheckFact>;
type Action = 'buy' | 'hold' | 'sell';

const NAMES: Record<CheckName, string> = { fundamentals: 'Fundamentals', sentiment: 'Sentiment', technicals: 'Technicals' };
const count = (c: Checks, signal: Signal): number => Object.values(c).filter(x => x.signal === signal).length;
interface Reason { action: Action; /** For the sentence, and for the prompt unless `asked` is there. */ says: string; /** The prompt's own words: a prompt's text never changes once a model has read it. */ asked?: string; /** Before the checks' own words, and what is said when they have none: where a colon would make them the cause. */ before?: string; alone?: string; /** What it says when only two checks had something to judge. */ ofTwo?: string; holds: (c: Checks) => boolean; /** Which of the checks it can rest on. */ rests: (x: CheckFact) => boolean }
export const REASONS = {
  all_agree: { action: 'buy', says: 'All three checks agree', holds: c => count(c, '+') === 3, rests: x => x.signal === '+' },
  two_agree: { action: 'buy', says: 'Two of three checks agree', ofTwo: 'Both checks agree', holds: c => count(c, '+') === 2, rests: x => x.signal === '+' },
  still_agree: { action: 'hold', says: 'Hold while two or more checks agree', asked: 'Hold while the checks agree', holds: c => count(c, '+') >= 2, rests: x => x.signal === '+' },
  checks_differ: { action: 'hold', says: 'Hold while the checks point different ways', holds: c => count(c, '+') > 0 && count(c, '-') > 0, rests: x => x.signal === '+' || x.signal === '-' },
  too_little: { action: 'hold', says: 'Hold: fewer than two checks agree', holds: c => count(c, '+') < 2, rests: () => true },
  no_verdict: { action: 'hold', says: 'Hold: not every check has a verdict of today', holds: c => Object.values(c).some(x => x.signal === 'none' || x.from !== undefined), rests: () => true },
  no_trade: { action: 'hold', says: 'No trade today', before: '. The checks it looked at: ', alone: '. It gave no other reason', holds: () => true, rests: () => true },
  trend_failed: { action: 'sell', says: 'The trend check has failed', holds: c => c.technicals.signal === '-', rests: x => x.signal === '-' },
  weak_figures: { action: 'sell', says: 'The Fundamentals check is negative', holds: c => c.fundamentals.signal === '-', rests: x => x.signal === '-' },
  bad_news: { action: 'sell', says: 'The Sentiment check is negative', holds: c => c.sentiment.signal === '-', rests: x => x.signal === '-' },
  two_against: { action: 'sell', says: 'Two or more checks are negative', holds: c => count(c, '-') >= 2, rests: x => x.signal === '-' },
} as const satisfies Record<string, Reason>;
export type ReasonKey = keyof typeof REASONS;
export const REASON_KEYS = Object.keys(REASONS) as [ReasonKey, ...ReasonKey[]];

/** Why this decision does not stand, or null. */
export function against(action: Action, key: ReasonKey, chosen: readonly CheckName[], checks: Checks): string | null {
  const r: Reason = REASONS[key];
  if (!chosen.length) return 'it names no check';
  if (new Set(chosen).size !== chosen.length) return 'it names a check twice';
  if (r.action !== action) return `the reason is for a ${r.action}`;
  if (!r.holds(checks)) return "the reason does not fit this name's checks";
  return chosen.every(c => r.rests(checks[c])) ? null : 'the reason does not rest on the checks it names';
}

const LONGEST = 140;
const lower = (s: string): string => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
/** "All three checks agree: revenue up 31%." A check that was carried over says from which day. */
export function reasonWords(key: ReasonKey, chosen: readonly CheckName[], checks: Checks): string {
  const parts = chosen.flatMap(c => { const { short, from } = checks[c]; const old = from === undefined ? '' : `${NAMES[c]} is from ${from}`; return short === null ? (old ? [old] : []) : [old ? `${lower(short)} (${old})` : lower(short)]; });
  const reason: Reason = REASONS[key], judged = Object.values(checks).filter(c => c.signal !== 'none' && !c.silent).length, says = judged === 2 ? reason.ofTwo ?? reason.says : reason.says;
  const { before = says.includes(':') ? '. In detail: ' : ': ', alone = '' } = reason;
  const write = (some: readonly string[]): string => `${says}${some.length ? `${before}${some.join(', ')}` : alone}.`;
  while (parts.length > 1 && write(parts).length > LONGEST) parts.pop();
  return write(parts);
}
