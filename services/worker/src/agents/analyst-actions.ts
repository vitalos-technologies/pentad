// Counts analyst actions in headlines (DAT-024). A fixed list of patterns, not a model. It counts headlines, and says so.
export type AnalystAction = 'target raised' | 'target lowered' | 'upgrade' | 'downgrade' | 'new coverage';

/** "Target" alone is also a shop, so it counts only where a price target would stand. */
const TARGET = '(?:price target\\b|pt\\b|target(?=$|[.,;:]| (?:to|on|for|from|by|at)\\b))';
const THE_TARGET = '(?:price target|pt)';
const RAISE = '(?:rais(?:es|ed|ing)|lifts?|lifted|hik(?:es|ed)|boost(?:s|ed)|increas(?:es|ed)|ups)';
const LOWER = '(?:lower(?:s|ed)|cuts?|trim(?:s|med)|reduc(?:es|ed)|slash(?:es|ed)|decreas(?:es|ed))';
const PATTERNS: [AnalystAction, RegExp][] = [
  ['target raised', new RegExp(`\\b${RAISE}\\b[^.,;:]{0,60}\\b${TARGET}|\\b${THE_TARGET} (?:is |was )?(?:raised|lifted|hiked|boosted|increased)\\b`, 'i')],
  ['target lowered', new RegExp(`\\b${LOWER}\\b[^.,;:]{0,60}\\b${TARGET}|\\b${THE_TARGET} (?:is |was )?(?:lowered|cut|trimmed|reduced|slashed|decreased)\\b`, 'i')],
  ['downgrade', /\bdowngrad(?:es|ed)\b/i],
  ['upgrade', /\bupgrad(?:es|ed)\b(?=[^.;]*\b(?:to|from|at|by|rating|buy|hold|neutral|overweight|outperform)\b)/i],
  ['new coverage', /\b(?:initiat(?:es|ed)|starts|started|begins|assum(?:es|ed)|resum(?:es|ed))\b[^.;]{0,40}\bcoverage\b|\bcoverage (?:initiated|started)\b/i],
];

/** Every action a headline names. "Upgrades to Buy, raises target to $90" is two. */
export const analystActions = (headline: string): AnalystAction[] => PATTERNS.filter(([, re]) => re.test(headline)).map(([action]) => action);

export const ACTION_LABELS: Record<AnalystAction, string> = {
  'target raised': 'Headlines saying a price target was raised',
  'target lowered': 'Headlines saying a price target was lowered',
  upgrade: 'Headlines saying an analyst upgraded it',
  downgrade: 'Headlines saying an analyst downgraded it',
  'new coverage': 'Headlines saying an analyst started coverage',
};
