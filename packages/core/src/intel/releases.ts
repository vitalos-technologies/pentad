// What a release, its period and the mood of the crypto market are called, in our own words (docs/36-intelligence.md section 5): its kind is known by its series, and its office's own title only
// chooses among the words written here. So nothing that somebody else wrote stands in a reading, a finding or on a sheet of the analyst.
const OURS: Readonly<Record<string, string>> = {
  us_cpi: 'US inflation', us_payrolls: 'US jobs', us_unemployment: 'US unemployment', us_jobs: 'US jobs report', us_gdp: 'US growth', us_pce: 'US spending and prices', us_trade: 'US trade', fed_decision: 'US interest rate decision',
  us_yield_3m: 'US Treasury yield, 3 months', us_yield_2y: 'US Treasury yield, 2 years', us_yield_10y: 'US Treasury yield, 10 years', us_yield_30y: 'US Treasury yield, 30 years',
};
/** The first that fits. */
const FED: readonly (readonly [RegExp, string])[] = [
  [/^Minutes of the Federal Open Market Committee/i, 'the minutes of its meeting on interest rates'], [/\bFOMC statement\b/i, 'its statement on interest rates'], [/\beconomic projections\b/i, 'its projections for the economy'],
  [/\bdiscount rate\b/i, 'the minutes on its discount rate'], [/\benforcement action|\bcease and desist\b|\bcivil money penalt/i, 'an enforcement action'], [/\bstress test/i, 'the stress tests of large banks'],
  [/\bapprov\w+ (?:of )?(?:the )?applications?\b/i, 'the approval of an application'], [/\bcomment on\b|\bpropos(?:al|als|ed|es)\b/i, 'a proposal'], [/\bfinal rules?\b|\bfinalizes\b/i, 'a final rule'],
];
/** Which reading of a quarter it is. The office says "initial" and "updated" since 2026. */
const ESTIMATES: readonly (readonly [RegExp, string])[] = [[/\b(?:advance|initial) estimate\b/i, 'first estimate'], [/\b(?:second|updated) estimate\b/i, 'second estimate'], [/\bthird estimate\b/i, 'third estimate']];
const pick = (from: typeof FED, title: string): string | undefined => from.find(([is]) => is.test(title))?.[1];

export function releaseTitle({ series, title }: { series: string; title: string }): string {
  if (series === 'fed_release') return `A release of the Federal Reserve: ${pick(FED, title) ?? 'another matter'}`;
  const ours = Object.hasOwn(OURS, series) ? OURS[series]! : 'A release of another kind', which = series === 'us_gdp' ? pick(ESTIMATES, title) : undefined;
  return which ? `${ours}, ${which}` : ours;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], NTH = ['first', 'second', 'third', 'fourth'];
/** "December 2026" or "the third quarter of 2026", whatever its office calls it. Null when it can't be read as one. */
export function periodWords(period: string): string | null {
  const iso = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(period), month = iso && MONTHS[Number(iso[2]) - 1];
  if (iso) return month ? `${iso[3] ? `${Number(iso[3])} ` : ''}${month} ${iso[1]!}` : null;
  const quarter = /^(?:(1st|2nd|3rd|4th|first|second|third|fourth) quarter|Q([1-4])),? (\d{4})$/i.exec(period), named = new RegExp(`^(${MONTHS.join('|')}),? (\\d{4})$`, 'i').exec(period);
  if (named) return `${MONTHS.find(m => m.toLowerCase() === named[1]!.toLowerCase())!} ${named[2]!}`;
  const word = quarter?.[1]?.toLowerCase(), n = word === undefined ? Number(quarter?.[2]) - 1 : Math.max(NTH.indexOf(word), ['1st', '2nd', '3rd', '4th'].indexOf(word));
  return quarter ? `the ${NTH[n]!} quarter of ${quarter[3]!}` : null;
}
const MOODS = ['Extreme Fear', 'Fear', 'Neutral', 'Greed', 'Extreme Greed'];
/** Its own word for the mood of the crypto market, when it is one of the five it has. */
export const moodWord = (label: string): string | null => MOODS.find(m => m.toLowerCase() === label.trim().toLowerCase())?.toLowerCase() ?? null;
