import type { Topic } from '../articles.ts';
import { F } from '../facts.ts';

export default {
  id: 'results', title: 'Judge the results', sum: 'The hard part: is it any good, and what must be true before real money', icon: 'trending-up',
  articles: [
    {
      id: 'the-scorecard', title: 'Read the Scorecard', sum: 'Four figures that say how well it goes.', about: ['20'], open: ['Scorecard', '/scorecard'], words: 'scorecard results performance ahead behind hit rate drawdown accuracy calls correct',
      text: `
| **Ahead of buy & hold** | the difference in points between you and doing nothing. **Behind buy & hold** when it is the other way round
| “24 of 42 calls correct” | how often a call was right when it was [graded](how-a-call-is-graded). Below ${F.checksShown} it says **Not enough calls yet**
| **Max drawdown** | the deepest fall from a high point so far. It tells you what you would have had to sit through
| **Check accuracy** | the same for each of the three checks. One that had nothing to judge isn’t graded

Below them stand the **Recent calls**, each with its grade.

The first and the third are for the time you choose above the line. The calls and the checks are always for the whole trial so far.

## How to read it
Look at the first figure, then the third. Being right often is worth little if the few mistakes were large. A small number of calls says little: ten coin tosses can come out seven to three.

## Amber dots on the line
Tap the “i” under the line. It names what happened: money you paid in or took out, something that nothing explains, or a merger or a spin-off after which a stock can’t be compared any more.
`,
    },
    {
      id: 'how-a-call-is-graded', title: 'How a call is graded', sum: `After ${F.horizon} days code says right or wrong. Nobody can change it.`, words: 'grade right wrong open band percent five days final hold',
      text: `
The clock starts with the first price after the call, or with the price you paid if it became an order. Code compares ${F.horizon} trading days later for a share, ${F.horizon} days later for a coin.

| | shares | coins
| **Buy** is right | rose ${F.bandShares} or more | rose ${F.bandCoins} or more
| **Sell** is right | fell ${F.bandShares} or more | fell ${F.bandCoins} or more
| **Hold** is right | moved less than ${F.bandShares} | moved less than ${F.bandCoins}

Until then a call is **Open**, or shows how it stands so far. After that the grade is final.

## What is counted
- Every call, also those you skipped and those your limits blocked. Leaving them out would flatter the score.
- A call counts once, when it changes. Saying Hold every evening is one call, not thirty.
- When prices are missing, the grade waits. After ${F.gradeWaitDays} days the call counts with the last grade it had, or as wrong.

A right call isn’t the same as money made. A share can rise ${F.bandShares} in a week and still hit its stop-loss the week after.
`,
    },
    {
      id: 'buy-and-hold', title: 'Buy and hold', sum: 'The simplest rival: buy everything once, then do nothing.', words: 'benchmark buy and hold compare index market dashed line',
      text: `
On the first day a second account is drawn up on paper. It buys every stock and coin on the list in equal parts and never touches them again. That is the dashed line.

If Pentad can’t beat it, the research was not worth its trouble. That is why it stands beside your own line on Today and the Scorecard. It begins with the [paper trial](paper-trial).

## Is the comparison fair?
- Dividends are added on both sides.
- Money you pay in changes neither line.
- Practice orders cost nothing, real ones do. So for the [final judgement](before-real-money) each trade is charged ${F.costShares}, or ${F.costCoins} for coins.
- A stock or coin without a price on the first day is left out, and the screen names it.
`,
    },
    {
      id: 'which-check-was-right', title: 'Which check was right?', sum: 'By check, by stock and by sector, with the number of cases.', about: ['43'], at: '/analytics', open: ['Performance breakdown', '/analytics'], words: 'performance breakdown analytics sector accuracy cases how often',
      text: `
[Performance breakdown](/analytics) keeps two things apart.

| **How often it was right** | by check, by stock and by sector. That says nothing about money
| **What the trades earned** | in dollars, by stock and by sector. Gains still open are in it, dividends and fees are not

With only a few cases there is the count alone, and no ranking. Don’t drop a check because it was wrong three times in a row.
`,
    },
    {
      id: 'from-idea-to-grade', title: 'From the idea to the grade', sum: 'One decision with everything that followed it.', about: ['34'], at: '/decisions', open: ['Decision journal', '/decisions'], words: 'decision journal reasons why history call grade',
      text: `
[Decision journal](/decisions) follows each call as far as it went: the manager’s reason, and then, where there was one, what the limits said, your answer, the order and the grade.

- Every Hold is in it too, with no limits, no answer and no order. **Buy or sell** leaves those out.
- Practice evenings are marked “Practice” and have the reason alone.
- Many lines never get a grade, because a call that only repeats the last one isn’t graded again.
- When a trade was filled, the grade goes by the price you paid. Otherwise it goes by the first price after the call.

Read ten old decisions in a row. It teaches you more about Pentad than any figure on the Scorecard.
`,
    },
    {
      id: 'paper-trial', title: 'The paper trial', sum: `${F.weeksMin} to ${F.weeksMax} weeks with practice money, by rules fixed beforehand.`, open: ['Scorecard', '/scorecard'], words: 'trial paper weeks segment start test rules',
      text: `
The trial begins on a recorded day with ${F.cash} of practice money. From then on the rules stay as they are, so that the result can’t bend them.

## If something is changed
A change to a rule, a limit, an agent or a source of data starts a new stretch. The weeks before it no longer count towards the [conditions](before-real-money). The Scorecard shows only the stretch that runs now.

## What it can show
That everything works and keeps to its own rules, and that it did no worse than doing nothing.

## What it can’t show
That it makes money. ${F.weeksMin} to ${F.weeksMax} weeks are far too short for that, and practice orders fill more kindly than real ones.
`,
    },
    {
      id: 'before-real-money', title: 'What must be true before real money', sum: 'Eight conditions. All of them, and then your own word.', words: 'live real money conditions go live gate unlock requirements',
      text: `
1. __Long enough:__ ${F.weeksMin} full weeks under the same rules.
2. __Enough calls:__ ${F.goGrades} with a final grade.
3. __Not behind:__ level with buy and hold or better, after costs.
4. __No deep fall:__ never more than ${F.goFall} down, and at most ${F.goWorse} points worse than buy and hold.
5. __Right often enough:__ ${F.goHits} of the final grades or more.
6. __No broken rule:__ in the last ${F.goWindow} weeks no order past the limits, none sent twice, and nothing in the account that can’t be explained.
7. __Reliable:__ ${F.goRuns} of the evenings with a result, and never two in a row without.
8. __Within its budget:__ every day the AI cost no more than its limit, no data source was asked more often than planned, and none had to be paid for.

If one of them is still missing after ${F.weeksMax} weeks, the answer is no, and a changed Pentad starts a new trial.

If all are met, real money still stays locked until you say so. There are then two more limits, for the total at work and for a single order, and you set both.

These numbers were written down before the trial began. Nobody may lower one because the result came close.
`,
    },
    {
      id: 'what-it-costs', title: 'What the AI costs', sum: `At most ${F.aiDay} a day. When that is used up, it stops asking.`, about: ['48'], at: '/costs', open: ['AI usage and costs', '/costs'], words: 'costs ai budget anthropic spend money limit usage',
      text: `
Every question to an AI costs a little. Pentad counts it, and makes no call past ${F.aiDay} a day. If that happens in the middle of an evening, the run says **Run incomplete**. A stock or coin not yet reached keeps its verdict of the last ${F.carryDays} days, if it has one, and that never supports a new Buy.

[AI usage and costs](/costs) shows each day and each agent. It is Pentad’s own count. The bill from the AI’s maker, Anthropic, may differ a little.
`,
    },
  ],
} satisfies Topic;
