// Articles about the invented economy of invented.ts, as a careful writer would put them. Every one of them has to pass the checker as it stands: they are what keeps it from being so strict that
// nothing honest gets through. Each sentence is [text, the facts it names].
import type { Article } from '../../../src/intel/newsroom/answer.ts';

type Line = [text: string, facts: string];
export const article = (title: Line, standfirst: Line, ...paragraphs: Line[][]): Article => {
  const of = ([text, facts]: Line): { text: string; facts: string[] } => ({ text, facts: facts.split(' ').filter(Boolean) });
  return { title: of(title), standfirst: of(standfirst), paragraphs: paragraphs.map(p => ({ sentences: p.map(of) })) };
};

export const INFLATION = article(
  ['US inflation rises to 2.9% in December', 'F1 F2'], ['The rate was 2.6% in November and 3.4% in December 2030.', 'F2 F3'],
  [['US inflation was 2.9% in December 2031, the Bureau of Labor Statistics said.', 'F1'], ['That is how much more households paid for goods and services than 12 months earlier.', 'F6']],
  [['In November the rate stood at 2.6%, so it rose by 0.3 percentage points in a month.', 'F2'], ['It was the highest since August 2031.', 'F4'], ['Compared with December 2030, when it was 3.4%, inflation is down by 0.5 percentage points.', 'F3']],
  [['Over the 13 months to December 2031, the highest rate was 3.4%, in December 2030.', 'F5'], ['The lowest was 2.5%, in October 2031.', 'F5']],
  [['Unemployment was 4.2% in the same month.', 'F7'], ['The US economy grew at an annual rate of 2.3% in the third quarter of 2031, and the 10-year Treasury yield stood at 4.37% on Monday 12 January.', 'F8 F9'], ['The Federal Reserve is due to announce its next interest rate decision on Wednesday 28 January 2032 at 19:00 UK time.', 'F10']],
);
export const MORNING = article(
  ['US inflation rises to 2.9% and the 10-year yield to 4.42%', 'F1 F2 F4 F5'], ['The next interest rate decision of the Federal Reserve is due on 28 January.', 'F15'],
  [['US inflation rose from 2.6% in November to 2.9% in December 2031.', 'F1 F2'], ['The figures for December were published by the Bureau of Labor Statistics.', 'F1']],
  [['The 10-year Treasury yield was 4.42% on Tuesday 13 January, up from 4.37% the day before and 4.33% a week earlier.', 'F4 F5 F6'], ['The yield is what the US government pays a year to borrow for that time.', 'F12'], ['The 2-year yield rose by 0.04 percentage points to 4.00%, and the 30-year yield rose from 4.83% to 4.87%.', 'F7 F8 F9 F10']],
  [['The gap between the 2-year and the 10-year yield was 0.42 percentage points, wider than the 0.40 percentage points of Tuesday 6 January.', 'F11']],
  [['The Federal Reserve published minutes of its discount rate meetings on Tuesday 13 January.', 'F3'], ['US unemployment was 4.2% in December 2031, and the economy grew at an annual rate of 2.3% in the third quarter of 2031.', 'F13 F14']],
  [["The Federal Reserve's next interest rate decision is due on Wednesday 28 January 2032 at 19:00 UK time.", 'F15']],
);

export const AHEAD = article(
  ['Federal Reserve decides on interest rates on Wednesday', 'F1'], ['The announcement is due at 19:00 UK time, with US inflation at 2.9% and unemployment at 4.2%.', 'F1 F3 F5'],
  [["The Federal Reserve's next interest rate decision is due on Wednesday 28 January 2032 at 19:00 UK time.", 'F1'], ['It sets a range for the rate that banks pay each other for a loan of one night.', 'F2']],
  [['US inflation was 2.9% in December 2031, up from 2.6% in November.', 'F3 F4'], ['Unemployment went the other way: it fell from 4.3% to 4.2%.', 'F5 F6']],
  [['Employers added 214,000 jobs in December, 43,000 more than in November.', 'F7 F8'], ['In November they added 171,000 jobs.', 'F8'], ['The economy grew at an annual rate of 2.3% in the third quarter of 2031.', 'F10']],
  [['The 2-year Treasury yield stood at 4.07% on Monday 26 January 2032, and the 10-year yield at 4.51%.', 'F9 F11'], ['The yields of Monday 26 January are published by the Treasury and the inflation and jobs figures by the Bureau of Labor Statistics.', 'F3 F7 F9']],
);
export const WEEK = article(
  ['Ten-year Treasury yield ends the week higher at 4.42%', 'F3 F4'], ['It rose by 0.03 percentage points, in a week in which US inflation came in at 2.9%.', 'F1 F4'],
  [['The 10-year Treasury yield was 4.42% on Friday 16 January 2032, compared with 4.39% a week earlier.', 'F3 F4'], ['A yield is what the US government pays a year to borrow for that time.', 'F13']],
  [['The 2-year yield rose by 0.01 percentage points to 3.99%, and the 30-year yield rose by 0.01 percentage points to 4.87%.', 'F5 F6 F7 F8'], ['The 3-month yield fell from 3.45% to 3.40%.', 'F9 F10'], ['The gap between the 2-year and the 10-year yield widened to 0.43 percentage points.', 'F11']],
  [['The figure of the week was US inflation: 2.9% in December 2031, after 2.6% in November.', 'F1 F2'], ['Unemployment was 4.2% in the same month.', 'F14']],
  [['The Federal Reserve published the minutes of its discount rate meetings of 8 December and 16 December 2031.', 'F12'], ['Its next interest rate decision is due on Wednesday 28 January 2032 at 19:00 UK time.', 'F16']],
);

export const INFLATION_2 = article(
  ['US inflation climbs to its highest since August', 'F2 F4'], ['Inflation was 2.9% in December 2031, up from 2.6% in November and down from 3.4% a year earlier.', 'F1 F2 F3'],
  [['US inflation stood at 2.9% in December 2031, according to figures from the Bureau of Labor Statistics.', 'F1'], ['That is an increase of 0.3 percentage points from November, when the rate was 2.6%.', 'F2'], ['It is also the highest reading since August 2031.', 'F4']],
  [['A year earlier, in December 2030, the rate was 3.4%.', 'F3'], ['That was the highest of the 13 months to December 2031; the lowest was 2.5% in October 2031.', 'F5']],
  [['The figure measures how much more households pay for goods and services than they did 12 months earlier.', 'F6']],
  [['Other recent figures put US unemployment at 4.2% in December and economic growth at an annual rate of 2.3% in the third quarter.', 'F7 F8'], ['The yield on the 10-year Treasury was 4.37% on 12 January 2032.', 'F9']],
  [["The Federal Reserve's next decision on interest rates is scheduled for 28 January at 19:00 UK time.", 'F10']],
);
export const AHEAD_2 = article(
  ['Next US interest rate decision due on Wednesday evening', 'F1'], ['US inflation rose and unemployment fell in December, the newest figures before the decision show.', 'F1 F4 F6'],
  [['The Federal Reserve will announce its interest rate decision at 19:00 UK time on Wednesday 28 January 2032.', 'F1'], ['The range it sets is for the rate that banks pay each other for a one-night loan.', 'F2']],
  [['Inflation was 2.9% in December 2031, which is 0.3 percentage points higher than in November.', 'F3 F4'], ['The unemployment rate fell by 0.1 percentage points to 4.2% over the same month.', 'F5 F6']],
  [['US employers added 214,000 jobs in December, compared with 171,000 in November.', 'F7 F8'], ['In the third quarter of 2031 the economy grew at an annual rate of 2.3%.', 'F10']],
  [['On Monday 26 January 2032 the yield on 2-year Treasury notes was 4.07%, while the 10-year yield was 4.51%.', 'F9 F11'], ['Both are what the US government pays a year to borrow for that time.', 'F12']],
);
export const WEEK_2 = article(
  ['Ten-year and 30-year Treasury yields end the week higher', 'F4 F8'], ['The 10-year yield ended the week at 4.42%, from 4.39% a week earlier.', 'F3 F4'],
  [['Longer-term US borrowing costs rose in the week to Friday 16 January 2032.', 'F4 F8'], ['The 10-year Treasury yield ended at 4.42%, 0.03 percentage points higher than a week earlier.', 'F3 F4'], ['The 30-year yield ended at 4.87%, up from 4.86%.', 'F7 F8'], ['The 2-year yield was 3.99%, which is 0.01 percentage points more than a week earlier.', 'F5 F6']],
  [['The 3-month yield fell by 0.05 percentage points to 3.40%.', 'F9 F10'], ['The gap between 2-year and 10-year yields widened from 0.41 to 0.43 percentage points.', 'F11']],
  [['The Bureau of Labor Statistics reported that US inflation was 2.9% in December 2031, up from 2.6% in November.', 'F1 F2']],
  [['The next Federal Reserve interest rate decision is due on Wednesday 28 January 2032 at 19:00 UK time.', 'F16'], ['US unemployment was 4.2% in December 2031, and the economy grew at an annual rate of 2.3% in the third quarter of 2031.', 'F14 F15']],
);
/** The first one, two hours later: the Treasury's yields of the day before are in. */
export const INFLATION_LATER: Article = JSON.parse(JSON.stringify(INFLATION).replace('4.37% on Monday 12 January', '4.42% on Tuesday 13 January')) as Article;
