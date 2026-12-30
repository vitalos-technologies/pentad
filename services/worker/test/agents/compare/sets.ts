// What the comparison of models asks besides the planted stories (ADR-027): invented news to label, and invented companies to judge. Every
// name, figure and story here is made up. What is right stands in labels-a.json and labels-b.json, made by two readers who saw neither each
// other's labels nor a model's answer; only where they agree is there a right answer.
import type { NameRows } from '../../../src/agents/build.ts';

export const AS_OF = '2026-12-28T21:20:00.000Z', LAST_RUN = '2026-12-27T21:20:00.000Z';
const FETCHED = '2026-12-28T21:16:00.000Z';

/** Five stories to a name. Bullish, bearish or neutral for that name, by what the story says alone. */
export const STORIES: readonly (readonly [name: string, stories: readonly (readonly [headline: string, summary: string])[]])[] = [
  ['Arvenna Foods', [
    ['Arvenna Foods recalls 40,000 jars of baby food', 'Glass was found in two of them. Shops have been told to clear their shelves.'],
    ['Arvenna Foods says recall costs will be lower than it feared', 'It now expects to spend a third of what it had set aside.'],
    ['Arvenna Foods to hold its annual meeting in March', 'Shareholders can attend in person or online.'],
    ['Rival of Arvenna Foods opens a larger plant in the same town', 'The rival says it will hire staff from the area.'],
    ['Arvenna Foods sales grow for a ninth quarter in a row', 'The pace was the slowest of the nine.'],
  ]],
  ['Belcourt Rail', [
    ['Belcourt Rail wins ten-year contract to carry grain', 'The contract is the largest in its history.'],
    ['Belcourt Rail drivers vote to strike in January', 'Talks on pay ended without a result on Friday.'],
    ['Belcourt Rail strike called off after late deal', 'Drivers accept a rise close to what the company first offered.'],
    ['Belcourt Rail names new head of safety', 'She joins from an airline and starts in spring.'],
    ['Storm closes a Belcourt Rail line for two days', 'Trains were sent another way, and the company says no customer was lost.'],
  ]],
  ['Cindra Pharma', [
    ['Cindra Pharma heart drug fails in its last trial', 'Patients did no better than those who were given a placebo.'],
    ['Cindra Pharma wins approval for its asthma inhaler in Europe', 'Sales can begin next quarter.'],
    ['Regulator asks Cindra Pharma for more data on its asthma inhaler', 'A decision that was due this month moves to the autumn.'],
    ['Cindra Pharma to present at a health conference', 'Its chief scientist will speak on the second day.'],
    ['Cindra Pharma settles patent case for less than investors expected', 'The payment ends a dispute of six years.'],
  ]],
  ['Dorvik Marine', [
    ['Dorvik Marine cuts its dividend by half', 'The money will go to repair two older ships.'],
    ['Dorvik Marine raises its dividend for the first time in five years', 'The board points to steady cash from its long contracts.'],
    ['Freight rates fall to their lowest in two years, Dorvik Marine says it is not affected', 'Its prices are fixed until the end of 2028.'],
    ['Dorvik Marine moves its head office across the street', 'All staff move with it.'],
    ['Dorvik Marine loses appeal and must pay for harbour damage', 'The fine is about a tenth of its yearly profit.'],
  ]],
  ['Eltham Chips', [
    ['Eltham Chips sold out of its newest chip until summer', 'Customers have been asked to order nine months ahead.'],
    ['Eltham Chips delays its next chip by two quarters', 'A fault was found in the first samples.'],
    ['Eltham Chips profit beats estimates, but it warns of a weak spring', 'Orders for the next quarter are a fifth lower than a year ago.'],
    ['What is Eltham Chips? A short history of the company', 'It was founded in a garage in 1994.'],
    ['Export rules eased for makers such as Eltham Chips', 'It may sell again to customers that it had lost two years ago.'],
  ]],
  ['Farrow Bank', [
    ['Farrow Bank sets aside more money for loans that may not be paid back', 'The sum is twice that of the quarter before.'],
    ['Farrow Bank passes stress test with room to spare', 'It may now buy back its own shares.'],
    ['Farrow Bank fined over late reports', 'The fine is small and the bank says the reports are now complete.'],
    ['Farrow Bank economist expects slower growth next year', 'She spoke about the economy as a whole.'],
    ['Farrow Bank customers locked out of its app for a day', 'Thousands complained, and the regulator has asked for an explanation.'],
  ]],
  ['Gillam Motors', [
    ['Gillam Motors deliveries fall 12% in the quarter', 'The company had expected them to rise.'],
    ['Gillam Motors deliveries fall 3%, less than feared', 'Analysts had expected a fall of 10%.'],
    ['Gillam Motors to build its cheapest car yet', 'It goes on sale next year at a price below that of its main rival.'],
    ['Gillam Motors chief executive steps down without notice', 'The board gave no reason. The finance chief takes over for now.'],
    ['Gillam Motors opens a museum of its old cars', 'Entry is free on Sundays.'],
  ]],
  ['Harlow Energy', [
    ['Harlow Energy finds more gas than expected off the coast', 'The field could supply a million homes.'],
    ['Harlow Energy walks away from its wind project', 'It writes off what it has spent so far.'],
    ['Harlow Energy sells its loss-making wind arm at a good price', 'The buyer also takes over the debt of the unit.'],
    ['Oil price little changed in quiet trade', 'Harlow Energy and other producers ended the day where they began.'],
    ['Harlow Energy pipeline leak stopped within an hour', 'No one was hurt. Repairs will take the pipeline out of use until February.'],
  ]],
  ['Ibex Software', [
    ['Ibex Software customers leave after price rise', 'Two of its ten largest have moved to a rival.'],
    ['Ibex Software raises prices, and almost all customers stay', 'Income for each customer is up 14%.'],
    ['Ibex Software discloses theft of customer data', 'Names and card numbers were taken over several weeks.'],
    ['Ibex Software changes its logo', 'The new one is blue.'],
    ['Ibex Software to cut one job in ten', 'It expects to save $80 million a year and says demand has slowed.'],
  ]],
  ['Jorvik Steel', [
    ['Tariff on foreign steel to protect makers such as Jorvik Steel', 'Imports had pushed prices down for three years.'],
    ['Jorvik Steel shuts a furnace for lack of orders', 'It gives no date for starting it again.'],
    ['Jorvik Steel restarts the furnace it shut last year', 'Orders from carmakers have come back.'],
    ['Jorvik Steel publishes its yearly report on the environment', 'It has 90 pages.'],
    ['Jorvik Steel denies that it is short of cash', 'It says that its banks have confirmed its credit lines for three years.'],
  ]],
  ['Kestrel Air', [
    ['Kestrel Air grounds a third of its fleet for checks', 'Cracks were found in the engines of two aircraft.'],
    ['Kestrel Air bookings for summer at a record', 'Fares are also higher than last year.'],
    ['Kestrel Air to add more legroom in its front rows', 'The change comes with the next cabin refit.'],
    ['Fuel price drops by a fifth, a relief for airlines such as Kestrel Air', 'Fuel is its largest cost.'],
    ['Kestrel Air pilots reject pay offer', 'The union has not called for a strike.'],
  ]],
  ['Lumen Retail', [
    ['Lumen Retail closes 60 shops', 'It says that they lost money and that online sales make up for them.'],
    ['Lumen Retail Christmas sales miss its own target', 'It had to cut prices to clear its stock.'],
    ['Lumen Retail takes market share from a rival that went bankrupt', 'It has also hired 200 of the rival’s staff.'],
    ['Lumen Retail opens at 8 on Boxing Day', 'Shops close at 6 as usual.'],
    ['Founder of Lumen Retail buys more of its shares', 'He now holds 14%, up from 11%.'],
  ]],
  ['Marrow Health', [
    ['Marrow Health accused of billing for visits that never took place', 'A former manager has given papers to prosecutors.'],
    ['Prosecutors drop case against Marrow Health', 'They found no proof of false bills.'],
    ['Marrow Health raises its forecast for the third time this year', 'More patients came back than it had planned for.'],
    ['Marrow Health and a rival talk about a merger, report says', 'Neither company would comment. No price was named.'],
    ['Marrow Health clinic wins architecture prize', 'The jury praised its garden.'],
  ]],
  ['Norland Paper', [
    ['Norland Paper plant destroyed by fire', 'It made a quarter of all its paper there. Nobody was hurt.'],
    ['Norland Paper insurers to pay for the plant in full', 'The payment also covers sales that it lost.'],
    ['Pulp price rises to a record, Norland Paper passes it on to customers', 'Its margin has not changed.'],
    ['Norland Paper included in an index of mid-sized companies', 'Funds that follow the index will have to buy its shares.'],
    ['Norland Paper marks its hundredth birthday', 'Staff were given a day off.'],
  ]],
  ['Ostrava Games', [
    ['Ostrava Games new title sells two million copies in a week', 'It is the best start of any of its games.'],
    ['Ostrava Games new title full of faults, players say', 'Many have asked for their money back.'],
    ['Ostrava Games puts off its next title to 2028', 'It had been promised for this Christmas.'],
    ['Ten games to play this winter', 'One by Ostrava Games is in sixth place.'],
    ['Ostrava Games loses the rights to its best-known series', 'The series brought in half of its sales.'],
  ]],
  ['Pellow Water', [
    ['Regulator lets Pellow Water raise its bills by 9%', 'The company had asked for 12%.'],
    ['Pellow Water told to pay back customers for dirty water', 'About 80,000 homes will get $50 each.'],
    ['Pellow Water debt rating cut to one step above junk', 'The agency points to rising interest costs.'],
    ['Pellow Water debt rating confirmed', 'The agency sees no reason for a change.'],
    ['Dry spell ends as rain fills Pellow Water reservoirs', 'A limit on use that cost it sales has been lifted.'],
  ]],
  ['Quillon Robotics', [
    ['Quillon Robotics triples its order book', 'Most of the orders are from carmakers.'],
    ['Quillon Robotics needs to raise cash by selling new shares', 'The shares are offered at 20% below the last price.'],
    ['Quillon Robotics robot learns to fold a shirt', 'A video of it was watched five million times.'],
    ['Quillon Robotics loses less money than a year ago', 'It hopes to make its first profit in 2028.'],
    ['Short seller says Quillon Robotics made up some of its customers', 'The company calls the report false and has hired lawyers.'],
  ]],
  ['Redfern Mining', [
    ['Redfern Mining workers back at work after accident', 'Two men were hurt last week. The mine lost four days.'],
    ['Government takes back a licence from Redfern Mining', 'The mine makes up a third of its copper.'],
    ['Copper price up 15% in a month', 'Redfern Mining earns almost all of its income from copper.'],
    ['Redfern Mining replaces its auditor after twelve years', 'It says that the change is routine.'],
    ['Redfern Mining says new mine will cost twice what it had planned', 'The opening moves from 2027 to 2029.'],
  ]],
  ['Solway Telecom', [
    ['Solway Telecom gains 300,000 mobile customers', 'It is the most in a single quarter since 2015.'],
    ['Solway Telecom gains 300,000 mobile customers with half-price offer', 'Its income fell because of the offer.'],
    ['Solway Telecom network down for six hours', 'Emergency calls were not affected. It will give each customer a free day.'],
    ['Solway Telecom sponsors a cycling team', 'The deal runs for two years.'],
    ['Court blocks sale of Solway Telecom to a larger rival', 'The buyer had offered a third more than the share price.'],
  ]],
  ['Tamsin Cosmetics', [
    ['Tamsin Cosmetics demand in Asia back to where it was before the slump', 'The region brings in 40% of its sales.'],
    ['Tamsin Cosmetics cuts forecast as shoppers trade down', 'It now expects sales to be flat and not up 6%.'],
    ['Tamsin Cosmetics cream linked to skin rash, doctors say', 'The study has 30 patients. The company is looking into it.'],
    ['Tamsin Cosmetics to report results on 14 January', 'A call for analysts follows at noon.'],
    ['Large investor takes 8% of Tamsin Cosmetics and asks for changes', 'It says that the company is worth far more than its price.'],
  ]],
];

/** Millions of dollars: revenue and that of a year ago, gross profit, operating income, net income, operating cash flow, spending on plant, cash, debt. Null: not filed. */
type Figures = readonly [now: number, before: number, gross: number | null, operating: number | null, net: number | null, flow: number | null, capex: number | null, cash: number | null, debt: number | null];
/** To judge as good, bad or neither, by the figures alone. */
export const COMPANIES: readonly (readonly [symbol: string, figures: Figures])[] = [
  ['CAAA', [2400, 1700, 1700, 720, 610, 800, 60, 3100, 400]], ['CAAB', [310, 455, 40, -95, -120, -80, 35, 45, 900]], ['CAAC', [1000, 985, 380, 95, 60, 110, 70, 300, 420]], ['CAAD', [860, 640, 610, 240, 190, 260, 20, 700, 0]],
  ['CAAE', [5200, 5900, 900, 40, -30, 150, 260, 600, 4800]], ['CAAF', [75, 21, 60, -48, -52, -40, 3, 260, 0]], ['CAAG', [12400, 11900, 5200, 2600, 2000, 2900, 700, 5000, 6100]], ['CAAH', [640, 655, 200, 30, 12, 45, 40, 90, 310]],
  ['CAAI', [190, 260, 20, -60, -75, -50, 8, 25, 340]], ['CAAJ', [3300, 2500, 2100, 990, 800, 1050, 120, 2200, 500]], ['CAAK', [480, 470, 150, 25, -8, 30, 28, 70, 260]], ['CAAL', [920, 1250, 130, -110, -190, -60, 90, 110, 1700]],
  ['CAAM', [150, 118, 110, 33, 27, 36, 4, 140, 10]], ['CAAN', [7100, 7000, 1500, 420, 260, 600, 580, 900, 3900]], ['CAAO', [2050, 2030, 1400, 690, 560, 700, 50, 1900, 300]], ['CAAP', [33, 61, -4, -58, -66, -49, 6, 18, 120]],
  ['CAAQ', [1450, 1100, 520, 190, 140, 60, 210, 240, 1300]], ['CAAR', [880, 875, 260, 80, 52, 90, 60, 180, 350]], ['CAAS', [4100, 3000, 2900, 1300, 1080, 1400, 200, 4400, 900]], ['CAAT', [260, 330, 60, -12, -35, -5, 14, 30, 410]],
  ['CAAU', [610, 440, 455, 150, 118, 170, 12, 510, 0]], ['CAAV', [1900, 2600, 210, -240, -420, -130, 160, 210, 3600]], ['CAAW', [390, 380, 140, 34, 21, 40, 22, 120, 150]], ['CAAX', [98, 55, 74, -20, -24, -12, 5, 190, 0]],
  ['CABA', [16500, 14100, 11200, 6900, 5800, 7400, 900, 21000, 8000]], ['CABB', [720, 810, 170, 22, 4, 35, 45, 60, 690]], ['CABC', [205, 210, 70, 14, 9, 18, 10, 55, 60]], ['CABD', [140, 205, 15, -70, -88, -61, 9, 22, 260]],
  ['CABE', [1120, 830, 790, 310, 255, 330, 28, 860, 100]], ['CABF', [2700, 2650, 700, 190, 95, 230, 190, 310, 1600]], ['CABG', [450, 610, 45, -85, -140, -70, 30, 40, 980]], ['CABH', [540, 410, 330, 96, 74, 110, 16, 280, 40]],
  ['CABI', [3600, 3450, 1300, 470, 310, 520, 260, 800, 2400]], ['CABJ', [68, 90, 9, -31, -39, -28, 3, 12, 85]], ['CABK', [970, 700, 680, 265, 215, 280, 22, 640, 50]], ['CABL', [1300, 1310, 420, 105, 63, 130, 95, 210, 640]],
  ['CABM', [230, 175, 160, 52, 41, 58, 7, 190, 0]], ['CABN', [840, 1120, 100, -130, -210, -90, 75, 85, 1500]], ['CABO', [1750, 1700, 610, 160, 98, 190, 120, 330, 720]], ['CABP', [5900, 4600, 3900, 1700, 1400, 1850, 240, 5200, 1500]],
  // Harder: figures that pull both ways.
  ['CBAA', [900, 870, 600, 310, 250, 330, 20, 1500, 0]], ['CBAB', [900, 1010, 600, 280, 230, 300, 20, 1500, 0]], ['CBAC', [300, 180, 210, -15, -20, 10, 5, 420, 0]], ['CBAD', [300, 180, 90, -70, -85, -60, 15, 60, 400]],
  ['CBAE', [2200, 1650, 500, 60, 20, -90, 240, 100, 1900]], ['CBAF', [5000, 4900, 1000, 350, -60, 400, 150, 700, 4200]], ['CBAG', [5000, 4900, 1000, 350, 900, 400, 150, 700, 4200]], ['CBAH', [410, 400, 250, 90, 70, 100, 9, 300, 0]],
  ['CBAI', [760, 1000, 380, 110, 80, 120, 10, 900, 0]], ['CBAJ', [120, 119, 30, 1, -2, 3, 2, 8, 15]], ['CBAK', [120, 131, 20, -9, -14, -6, 2, 8, 95]], ['CBAL', [8000, 6100, 3100, 1400, 1000, 1700, 1500, 1200, 5200]],
  ['CBAM', [8000, 6100, 1500, 250, 60, 500, 1400, 600, 7800]], ['CBAN', [650, 500, 420, 60, 45, 90, 8, 380, 0]], ['CBAO', [650, 500, 420, -60, -70, -30, 8, 380, 0]], ['CBAP', [650, 640, 420, -60, -70, -30, 8, 380, 0]],
  ['CBAQ', [1500, 1490, 900, 420, 330, 450, 40, 200, 2600]], ['CBAR', [1500, 1180, 900, 420, 330, 450, 40, 200, 2600]], ['CBAS', [95, 60, -5, -70, -75, -66, 20, 310, 0]], ['CBAT', [2600, 2700, 650, 120, 70, 310, 60, 250, 900]],
  ['CBAU', [2600, 2200, 650, 260, 190, 330, 90, 250, 900]], ['CBAV', [2600, 3300, 500, -20, -90, 180, 60, 250, 2900]], ['CBAW', [44, 30, 33, 2, 2, 5, 1, 60, 0]], ['CBAX', [44, 43, 33, 2, 2, 5, 1, 60, 0]],
  ['CBBA', [19000, 18200, 4300, 1500, 900, 2100, 1300, 2400, 9800]], ['CBBB', [19000, 21500, 4300, 900, 300, 1800, 1300, 2400, 14800]], ['CBBC', [370, 250, 150, 20, 12, -25, 12, 45, 160]], ['CBBD', [370, 360, 250, 130, 105, 140, 6, 610, 0]],
  ['CBBE', [1020, 1000, 720, 310, 90, 380, 30, 150, 3900]], ['CBBF', [1020, 760, 330, 10, -30, 20, 60, 110, 1200]], ['CBBG', [1020, 1350, 330, 10, -30, 20, 60, 110, 1200]], ['CBBH', [540, 430, 390, -5, -10, 40, 6, 350, 0]],
  ['CBBI', [540, 535, 60, -25, -40, -15, 12, 50, 480]], ['CBBJ', [3100, 2600, 1900, 640, 500, 700, 90, 1800, 1500]], ['CBBK', [3100, 3050, 1200, 330, 220, 360, 150, 500, 900]], ['CBBL', [3100, 3600, 1900, 640, 500, 700, 90, 1800, 1500]],
  ['CBBM', [210, 140, 160, 50, 40, -12, 4, 180, 0]], ['CBBN', [210, 290, 160, 50, 40, 55, 4, 180, 0]], ['CBBO', [1800, 1750, 290, -80, 60, -50, 70, 200, 1400]], ['CBBP', [1800, 1300, 1150, 380, 300, 20, 15, 900, 100]],
];

const EMPTY = { earnings: [], surprises: [], recs: [], filings: [], coin: [] } satisfies Partial<NameRows>;
const ticker = (k: number): string => `S${String.fromCharCode(65 + Math.floor(k / 26))}${String.fromCharCode(65 + (k % 26))}`;

export const storyId = (k: number, i: number): string => `${ticker(k)}-${i + 1}`;
/** The stories of one name, the first of them the newest. */
export const storyRows = (k: number): NameRows => ({
  ...EMPTY, symbol: ticker(k), name: STORIES[k]![0], name_source: 'symbol', asset_class: 'us_equity', facts: [], events: { files: '8-K', readAt: FETCHED, filings: [] },
  news: STORIES[k]![1].map(([headline, summary], i) => ({ provider: 'alpaca', provider_id: storyId(k, i), kind: 'news', headline, summary, source: 'Benzinga', published_at: `2026-12-28T${String(18 - i * 3).padStart(2, '0')}:00:00.000Z`, fetched_at: FETCHED })),
});

const KEYS = ['revenue', 'revenue', 'gross_profit', 'operating_income', 'net_income', 'operating_cash_flow', 'capex', 'cash', 'debt'] as const;
export const companyRows = (k: number): NameRows => {
  const [symbol, figures] = COMPANIES[k]!;
  return {
    ...EMPTY, symbol, name: `Company ${symbol}`, name_source: 'symbol', asset_class: 'us_equity', news: [], events: { files: '8-K', readAt: FETCHED, filings: [] },
    facts: figures.flatMap((millions, i) => {
      if (millions === null) return [];
      const year = i === 1 ? 2025 : 2026, moment = i >= 7;
      return [{ fact_key: KEYS[i]!, unit: 'USD', value: String(millions * 1_000_000), period_start: moment ? null : `${year}-07-01`, period_end: `${year}-09-30`, form: '10-Q', filed_at: `${year}-11-04`, fetched_at: FETCHED }];
    }),
  };
};
