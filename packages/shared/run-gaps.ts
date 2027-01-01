// What was missing in a daily run: the Worker writes these sentences, and the Daily run screen goes by their rank. One place for both.

/**
 * Where a sentence stands. `asks`: it waits for the Owner's own hand, so it is in sight whatever else was missing. Of the others only the worst
 * is said without a tap: what kept the run from its work (0), then what is held (1), the loss of the day (2), the decision (3), the names (4), the rest (5).
 */
type Rank = 'asks' | 0 | 1 | 2 | 3 | 4 | 5;

/** What a step that did not go well means for the Owner. The step's own note is for the log: it names providers and addresses. The first that fits counts. */
const STEPS: readonly (readonly [step: RegExp, says: string, rank: Rank])[] = [
  [/^start/, 'The run could not start.', 0], [/^positions/, 'What you hold at Alpaca could not be read.', 1], [/^calendar/, 'The market calendar could not be read.', 5],
  [/^comparison/, 'The SPY fund has no price today. Only the weekly comparison uses it.', 5], [/^(price|coin|history|gaps)/, 'Some prices could not be collected.', 5], [/^(news|backup news|older news)/, 'Some news could not be collected.', 5],
  [/^(company|filings|facts|events|analysts)/, 'Some company figures could not be collected.', 5], [/^technicals/, 'Some price trends could not be checked.', 5],
  [/^(sheets|research)/, 'Some stocks or coins were not researched.', 4], [/^manager/, 'The portfolio manager gave no answer.', 3], [/^loss_check/, 'The loss of the day could not be measured.', 2],
  [/^publish/, 'The calls could not be turned into proposals.', 3], [/^run/, 'The run broke off.', 0], [/^/, 'A step of the run did not finish.', 5],
];
export const gapOf = (step: string): string => STEPS.find(([is]) => is.test(step))![1];

export const NO_LIST = 'There is no list of stocks yet.';
export const NO_KEY = 'Nothing was researched: the AI has no key yet.';
export const NOT_IN_FULL = 'Your account could not be read in full, so a trade may be missing.';
const UNHEARD = 'A safety message of ';
export const unheardGap = (when: string): string => `${UNHEARD}${when} UK has reached no phone. Turn "Proposal alerts" on again on the Agents screen.`;

const RANKS = new Map<string, Rank>([...STEPS.map(([, says, rank]) => [says, rank] as const), [NO_LIST, 0], [NO_KEY, 'asks'], [NOT_IN_FULL, 1]]);
/** A sentence that is not written here, as one that names the shares without a price, stands with the rest. */
export const rankOf = (sentence: string): Rank => RANKS.get(sentence) ?? (sentence.startsWith(UNHEARD) ? 'asks' : 5);
/** What asks for the Owner's hand, and the others with the worst first. Those of one rank keep their order. */
export function sortGaps(missing: readonly string[]): { asks: string[]; others: string[] } {
  const others = missing.map(m => [m, rankOf(m)] as const).filter((x): x is readonly [string, Exclude<Rank, 'asks'>] => x[1] !== 'asks');
  return { asks: missing.filter(m => rankOf(m) === 'asks'), others: others.sort((a, b) => a[1] - b[1]).map(([m]) => m) };
}
