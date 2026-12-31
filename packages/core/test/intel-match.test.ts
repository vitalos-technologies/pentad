// INT-020: which names a headline is about, on the list the product uses. Every headline here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import entities from '../../../config/entities.json' with { type: 'json' };
import universe from '../../../config/universe.seed.json' with { type: 'json' };
import settings from '../../../config/intelligence.json' with { type: 'json' };
import { matchRow, type Match } from '../src/intel/match.ts';

const match = (title: string, organisations: string[] = []): Match[] => matchRow({ title, url: 'https://news.invalid/a', site: 'news.invalid', organisations, themes: [] }, entities);
const counted = (title: string): string[] => match(title).filter(m => m.state === 'counts').map(m => m.symbol).sort();

test('every name of the universe is described once, and the links stay inside it', () => {
  const pool = [...universe.stocks, ...universe.coins], have = entities.names.map(n => n.symbol);
  assert.deepEqual([...have].sort(), [...pool].sort());
  const INDUSTRIES = ['AI', 'Semiconductors', 'Technology', 'Energy', 'Banking', 'Financial services', 'Healthcare', 'Pharmaceuticals', 'Consumer goods', 'Automotive', 'Defence', 'Telecommunications', 'Cryptocurrency', 'Other'];
  for (const n of entities.names) {
    assert.ok(INDUSTRIES.includes(n.industry), `${n.symbol}: ${n.industry}`);
    assert.equal(n.kind, n.symbol.includes('/') ? 'coin' : 'stock');
    assert.equal(n.ambiguous, n.unclear.length > 0, n.symbol);
    for (const s of [...n.competitors, ...n.suppliers, ...n.customers]) assert.ok(pool.includes(s) && s !== n.symbol, `${n.symbol} -> ${s}`);
  }
});

for (const [title, symbols] of [
  ['Nvidia raises its forecast as orders for data centres grow', ['NVDA']],
  ['Apple shares slip after a cautious forecast from the chief executive', ['AAPL']],
  ['New iPhone sales disappoint in Europe', ['AAPL']],
  ['Example Corp signs supply pact with Taiwan Semiconductor (NYSE: TSM)', ['TSM']],
  ['Ford recalls 12,000 pickup trucks over a brake fault', ['F']],
  ['Visa and Mastercard face new limits on card fees', ['MA', 'V']],
  ['Target cuts prices as shoppers turn to Walmart', ['TGT', 'WMT']],
  ['Barclays warns its customers of a new scam', ['BCS']],
  ['BMO reports a higher quarterly profit and raises its dividend', ['BMO']],
  ['Bitcoin Open Interest falls to a two-year low', ['BTC/USD']], // no sports final
  ['Solana validators agree on a network upgrade', ['SOL/USD']],
] as const) test(`counts: ${title}`, () => assert.deepEqual(counted(title), [...symbols]));

for (const title of [
  'Apple Valley council votes on a new park', // a place
  'How to pick an apple tree for a small garden',
  'Student visa applications rise for a third year', // travel papers
  'Police target drivers who use their phones', // a verb
  'Avalanche kills two skiers in the Alps', 'A stellar season for the village choir', 'Snap election called for the spring',
  'Meta-analysis finds little benefit in the diet', 'Harrison Ford returns to the stage', 'Road block on the A40 after a landslip',
  'City gives £14.3m for new homes', // no 3M
  'Aid of AMD 5 million goes to border villages', // a currency
  'Rock concert at Example Coca-Cola Arena sells out', // a hall with a company's name
]) test(`is about none of them: ${title}`, () => assert.deepEqual(counted(title), []));

for (const [title, symbol, why] of [
  ['Man arrested after shooting outside a Walmart in Springfield', 'WMT', 'only mentioned'],
  ['Teen charged with theft at Walmart store', 'WMT', 'a local incident'],
  ['The next Nvidia? A small chip maker wins fans', 'NVDA', 'only mentioned'],
  ['Best Black Friday deals: AirPods drop to $99', 'AAPL', 'a shopping offer'],
  ['For sale: iPhone 17 Pro unlocked, call or WhatsApp', 'AAPL', 'an advert'],
  ['Stocks to watch today: Nvidia, Intel, Micron and Boeing', 'INTC', 'one of a list of names'],
  ['Goldman Sachs sees two rate cuts next year', 'GS', 'it speaks of others'],
  ["Goldman expects carmakers' profits to climb", 'GS', 'it speaks of others'],
  ['Markets await a hard winter, BofA says', 'BAC', 'it speaks of others'],
  ['The ten safest towns, according to Google', 'GOOGL', 'it speaks of others'],
  ['How to watch the cup final on Disney+', 'DIS', 'only where it is shown'],
  ['An Invented Holiday review (Disney+)', 'DIS', 'only where it is shown'],
  ['Former Nvidia and Microsoft engineer opens a bakery', 'MSFT', 'only mentioned'],
  ['Example Bank appoints Nvidia\'s Jane Doe as finance chief', 'NVDA', 'only mentioned'],
  ['Village museum shows a rare Peugeot 205 of 1984', 'STLA', 'a car of long ago'],
  ['River Club beat Honda Eleven 8-7 in the final', 'HMC', 'no story about a company'],
] as const) test(`set aside, and says why: ${title}`, () => {
  const m = match(title).find(x => x.symbol === symbol);
  assert.deepEqual([m?.state, m?.why], ['aside', why]);
});

test('confidence and state agree with the settings, and a name is given once', () => {
  for (const title of ['Nvidia, NVIDIA Corp (NASDAQ: NVDA) and its GeForce cards', 'Goldman Sachs raises its dividend', 'Teen charged with theft at Walmart store', 'Berkshire Hathaway buys a railway supplier']) {
    const all = match(title);
    assert.equal(new Set(all.map(m => m.symbol)).size, all.length);
    for (const m of all) assert.equal(m.state, m.confidence >= settings.match.counts_from ? 'counts' : 'aside');
    for (const m of all) assert.ok(m.confidence >= settings.match.aside_from && m.confidence <= 100 && m.why !== '');
  }
});

test('the name of the outlet at the end says nothing', () => {
  assert.deepEqual(matchRow({ title: 'Council opens a library | Apple News Daily', url: 'https://x.invalid', site: 'applenewsdaily.invalid', organisations: [], themes: [] }, entities), []);
});
