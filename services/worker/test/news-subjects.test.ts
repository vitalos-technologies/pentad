// APP-305: which part of the news page a headline belongs in, by its words and its address, and which of a wire's tags its headline bears out. Every headline is invented.
import { expect, test } from 'vitest';
import entities from '../../../config/entities.json' with { type: 'json' };
import { subjectOf, type Subject } from '@pentad/shared/news-subjects';
import { bearsOut, matcher } from '../src/intel/matcher.ts';

const of = (headline: string, url: string | null = null, more: { site?: string; stock?: boolean; coin?: boolean } = {}): Subject | null => subjectOf({ headline, url, ...more });
const at = (path: string): string => `https://example.com${path}`;

test.each<[Subject, readonly string[]]>([
  ['markets', ['Norland shares close higher in the last full week of the year', 'Wall Street slips as investors wait for the jobs figures of Friday’s session', 'Government bonds steady before the last auction', 'Oil prices climb after a storm in the north', 'Gold futures ease from a record', 'Dow closes at a record high', 'Gold hits a record', 'Oil falls 3%', 'Pound slides to a two-year low']],
  ['economy', ['Norland central bank holds rates and hints at a spring cut', 'Inflation cools for a third month', 'New tariffs on glass take effect in March', 'The Fed’s chair says that wage growth is slowing', 'House prices fall in half of the towns']],
  ['companies', ['Ferry builder wins a $2bn order', 'Two family grocers agree to merge', 'Airline cuts 300 jobs', 'Toy maker’s quarterly profit doubles', 'Brewery to buy its rival for £40m']],
  ['tech', ['Chip plant in the north takes on 300 apprentices', 'Data centres ask for a third power line', 'Hackers shut a port’s booking system', 'School of Norland lends its AI model to hospitals']],
  ['crypto', ['Bitcoin slips below its weekly average', 'Stablecoin volumes reach a new high', 'Ether slides 5% as traders sell', 'Central bank tries a digital currency with two towns']],
])('APP-305: headlines of %s', (subject, headlines) => { for (const h of headlines) expect(of(h), h).toBe(subject); });

test('APP-305: what is of no subject has none, also in a section for business, and its address says so too', () => {
  for (const h of ['A film about a lighthouse keeper wins the audience', 'Six recipes for a cold Sunday', 'The interior designer who paints only doors', 'Why a slow walk helps your sleep', 'Village choir looks for two more voices', 'Diet plans that dentists warn of', 'An idea that went into the ether']) { expect(of(h), h).toBeNull(); expect(of(h, at('/2026/12/29/business/x.html')), h).toBeNull(); }
  for (const place of ['movies', 'style', 'well', 'food', 'sport', 'lifeandstyle']) expect(of('The market where chefs buy their shares of fish', at(`/2026/12/29/${place}/x.html`)), place).toBeNull();
  expect(of('Gold medal for the rowers')).toBeNull();
  // A film company's figures are news of a company all the same.
  expect(of('Film studio’s profits fall by a third')).toBe('companies');
});
test('APP-305: one hint is enough in a section for business, and a section can say it alone', () => {
  expect([of('Norland exports grow'), of('Norland exports grow', null, { site: at('/uk/business') }), of('Norland exports grow', at('/business/2026/dec/29/x'))]).toEqual([null, 'economy', 'economy']);
  expect([of('A quiet Monday', at('/markets/x')), of('A quiet Monday', at('/2026/12/29/business/economy/x.html')), of('A quiet Monday', at('/technology/x')), of('A quiet Monday', at('/business/x'))]).toEqual(['markets', 'economy', 'tech', null]);
  expect([of('A quiet Monday', 'no address'), of('')]).toEqual([null, null]);
});
test('APP-305: a headline that names a stock is at least a company\'s, and one of an outlet that writes of coins alone is crypto', () => {
  expect([of('Novaline opens a canteen', null, { stock: true }), of('Novaline opens a canteen'), of('Novaline builds its own AI chips', null, { stock: true }), of('Orbit moves its next upgrade', null, { stock: true, coin: true })]).toEqual(['companies', null, 'tech', 'crypto']);
});

test('APP-305: a wire\'s tag counts for a stock only where the headline names it', () => {
  for (const h of ['Ferry builder’s quarterly profit doubles', 'Two family grocers agree to merge', 'Spring maker names a chairwoman']) expect(bearsOut('NVDA', h), h).toBe(false);
  for (const h of ['NVIDIA raises its outlook', 'What moves Nvidia today', 'A chip maker’s year (NASDAQ: NVDA)']) expect(bearsOut('NVDA', h), h).toBe(true);
  // Every name we know of every stock and of each of the coins, wherever it stands in the headline.
  expect(entities.names.filter(n => n.kind === 'coin')).toHaveLength(34);
  for (const n of entities.names) for (const name of [n.name, ...n.legal, ...n.names, ...n.unclear, ...(n.kind === 'coin' ? n.tickers : [])]) for (const h of [`${name} falls 4%`, `${name} raises its outlook`, `${name} jumps after results`, `Why ${name} jumped today`, `Two analysts on ${name}`]) expect(bearsOut(n.symbol, h), h).toBe(true);
  expect([bearsOut('ETH/USD', 'Bitcoin and ether slip'), bearsOut('LINK/USD', 'Judges see a link between two lenders'), bearsOut('DOT/USD', 'A map with a dot for every shop'), bearsOut('SKY/USD', 'A clear sky over the market'), bearsOut('TGT', 'Bank Raises Price Target On Two Grocers'), bearsOut('MCD', 'McDonald’s adds a breakfast')]).toEqual([true, false, false, false, false, true]);
  // Without a wire's tag such a word names nobody: an outlet's story gets its stocks from the engine's own rules, which ask for more.
  for (const title of ['Avalanche closes ski resort', 'Stellar results at the bank', 'The missing link in the north', 'Target practice for beginners']) expect(matcher.match({ title, url: '', site: '', organisations: [], themes: [] }), title).toEqual([]);
  // A name that is a word as well is enough beside the tag, and a stock we have no description of keeps its tag.
  expect([bearsOut('V', 'Visa adds two countries'), bearsOut('V', 'Travellers wait for papers'), bearsOut('NWSA-X', 'Anything at all')]).toEqual([true, false, true]);
});
