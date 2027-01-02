import type { Lesson } from '../paths.ts';
import { OnePoint, StepBack, TwoScales } from '../pictures-one.tsx';

export default {
  id: 'the-line', title: 'The line', more: 'verdicts/one-name', keep: 'The line shows what was, and its slope depends on the scale.',
  cards: [
    { kind: 'say', title: 'Each point is a price', text: 'Left is earlier, right is later, and higher is dearer. The line joins the prices in the order they came.', picture: { Own: OnePoint } },
    { kind: 'say', title: 'One rise, two pictures', text: 'Here NOVA goes from $100 to $104, twice. Only the scale at the side differs, so read the figures before you judge the slope.', picture: { Own: TwoScales } },
    { kind: 'say', title: 'Take a step back', text: 'This week NOVA rose by 5%. Over the year it fell by 30%. Both are true, so look at more than one stretch.', picture: { Own: StepBack } },
    {
      kind: 'say', title: 'In Pentad', text: 'Every stock has its line, and you choose the time below it. The line always fills its frame, so a quiet week can look wild.',
      picture: { rows: [['1W', 'One week'], ['3M', 'Three months, shown first'], ['1Y', 'One year'], ['All', 'All that Pentad has']] },
    },
    { kind: 'ask', title: 'One line climbs steeply, another gently. Which share rose more?', answers: ['The steep one', 'The gentle one', 'You can’t tell without the figures'], right: 2, why: 'The slope depends on the scale and on the time shown. Compare the percentages instead.' },
    { kind: 'ask', title: 'A line has climbed for a year. What does it say about next month?', answers: ['The climb goes on', 'Nothing you can count on', 'A fall is due'], right: 1, why: 'A line shows what was. Some climbs last for years, and some end overnight.' },
  ],
} satisfies Lesson;
