// INT-023, INT-030 to INT-033: the readings of the Intelligence Engine. Every row here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../../../config/intelligence.json' with { type: 'json' };
import sectors from '../../../config/intel-sectors.json' with { type: 'json' };
import sic from '../../../config/sectors.json' with { type: 'json' };
import { ONE } from '../src/decimal.ts';
import { FUNDAMENTALS_COUNTS, asKnown, type CountRow, type DayBar, type EventRow, type InsiderRow, type NameFacts, type Reading, type ReadingName, type StoryRow } from '../src/intel/rows.ts';
import { asRead, contradiction, eventsOf, happenings, insidersOf, momentumOf, newsOf, onceEach, overallOf, reactionOf, sectorOf, usualTone, type Member } from '../src/intel/readings.ts';
import { aheadOf, exposureOf, touches } from '../src/intel/macro.ts';
import { moodWord, periodWords, releaseTitle } from '../src/intel/releases.ts';
import { assess, type Assessed, type World } from '../src/intel/assess.ts';
import { connectedOf } from '../src/intel/connections.ts';

const NOW = '2027-03-10T15:05:00.000Z', H = 3_600_000;
const ago = (hours: number): string => new Date(Date.parse(NOW) - hours * H).toISOString();
const dayAgo = (days: number): string => ago(24 * days).slice(0, 10);
let n = 0;
const story = (over: Partial<StoryRow> = {}): StoryRow => { const first = over.firstSeen ?? ago(5); return { id: `s${++n}`, symbol: 'AAA', eventType: null, direction: null, articles: 1, sites: 1, bestStanding: 2, tone: null, firstSeen: first, lastSeen: first, updatedAt: first, ...over }; };
const event = (over: Partial<EventRow> = {}): EventRow => ({ id: `e${++n}`, symbol: 'AAA', type: 'contract', direction: 1, weight: 2, lastsDays: 30, confidence: 100, standing: 'confirmed', announcedAt: ago(30), fetchedAt: ago(29), ...over });
const trade = (over: Partial<InsiderRow> = {}): InsiderRow => { const id = `i${++n}`; return { id, symbol: 'AAA', accession: id, personKey: id, role: 'director', kind: 'buy', planned: 0, qty: '1000', price: '200', valueCents: 20_000_000, heldAfter: '100000', tradedOn: dayAgo(3), filedAt: ago(48), fetchedAt: ago(47), ...over }; };
/** `days` whole days of hours before now, with so many stories a day, all in its last hour, and a tone of 1. */
const counts = (days: number, perDay: number, today = perDay): CountRow[] => Array.from({ length: days * 24 }, (_, k) => {
  const stories = k % 24 === 0 ? (k < 24 ? today : perDay) : 0;
  return { symbol: 'AAA', hour: new Date(Math.floor(Date.parse(NOW) / H) * H - (k + 1) * H).toISOString(), stories, articles: stories, toneSum: stories, files: 4 };
});
/** Daily closes that end yesterday, oldest first. */
const bars = (closes: readonly number[], volume = 1000): DayBar[] => closes.map((c, k) => { const day = dayAgo(closes.length - k), p = BigInt(Math.round(c * 1000)) * (ONE / 1000n); return { day, open: p, high: p, low: p, close: p, volume, closedAt: `${day}T21:00:00.000Z`, fetchedAt: `${day}T21:20:00.000Z` }; });
/** A price that goes 1% up and down, then what is given. */
const swinging = (then: readonly number[], days = 70): DayBar[] => bars([...Array.from({ length: days }, (_, k) => (k % 2 ? 100 : 101)), ...then]);
const part = (r: Reading, label: string): string | undefined => r.parts.find(p => p.label === label)?.value;
const empty = (symbol: string, over: Partial<NameFacts> = {}): NameFacts => ({ symbol, assetClass: 'us_equity', sector: 'Energy', stories: [], counts: [], insiders: [], events: [], bars: [], ...over });
const read = (all: readonly Assessed[], subject: string, reading: ReadingName): Reading => all.find(a => a.subject === subject)!.readings.find(r => r.reading === reading)!;
const world = (names: NameFacts[], over: Partial<World> = {}): World => ({ names, macro: [], moods: [], nextResults: new Map(), ...over });

test('news: the kind of event decides which way a story points, and its tone only against what is usual for the name', () => {
  const good = Array.from({ length: 4 }, () => story({ eventType: 'contract', direction: 1, sites: 3 }));
  const { reading } = newsOf(good, null, NOW, config);
  assert.equal(reading.value, 80); // four stories of weight 2 against two that say nothing: 8 / (8 + 2)
  assert.deepEqual([part(reading, 'Which way'), part(reading, 'Strength'), reading.freshness, reading.evidence.length], ['4 good, 0 bad, 0 neither', 'strong', 'recent', 4]);
  // The same tone is good news for a name that usually reads worse and bad news for one that usually reads better.
  const told = Array.from({ length: 3 }, () => story({ tone: 1 }));
  assert.ok(newsOf(told, -3, NOW, config).reading.value! > 0);
  assert.ok(newsOf(told, 5, NOW, config).reading.value! < 0);
  assert.equal(newsOf(told, null, NOW, config).reading.value, null, 'a tone without a usual one says nothing');
});

test('news: a story on seventy sites is one story, a poor site counts for little, and the older one for less', () => {
  const bad = [story({ eventType: 'lawsuit', direction: -1 }), story({ eventType: 'recall', direction: -1 })];
  const wide = newsOf([...bad, story({ eventType: 'contract', direction: 1, sites: 70 })], null, NOW, config).reading.value!, wider = newsOf([...bad, story({ eventType: 'contract', direction: 1, sites: 7000 })], null, NOW, config).reading.value!;
  assert.equal(wide, wider);
  const one = (over: Partial<StoryRow>): number => newsOf([...bad, story({ eventType: 'contract', direction: 1, ...over })], null, NOW, config).reading.value!;
  assert.ok(one({ bestStanding: 3 }) > one({ bestStanding: 0 }));
  assert.ok(one({ firstSeen: ago(1) }) > one({ firstSeen: ago(60) }));
  assert.equal(newsOf([...bad, story({ eventType: 'contract', direction: 1, firstSeen: ago(73) })], null, NOW, config).reading.value, null, 'older than 72 hours counts for nothing (INT-023)');
  // Time alone changes nothing between two hours, so that nothing is stored that says nothing.
  assert.equal(newsOf([...bad, story({ eventType: 'contract', direction: 1 })], null, ago(-6), config).reading.value, one({}));
});

test('INT-031: too little evidence is no reading with a reason, and never zero', () => {
  for (const r of [newsOf([], null, NOW, config).reading, newsOf([story({ eventType: 'deal', direction: 1 })], null, NOW, config).reading, momentumOf([], counts(9, 2), NOW, config), momentumOf([], [], NOW, config), insidersOf([], NOW, config), eventsOf([], NOW, config), reactionOf([], swinging([]), [], NOW, config), sectorOf('Energy', [], [], NOW, config), exposureOf('Nowhere', touches([], [], sectors, NOW), sectors, NOW, config)]) {
    assert.equal(r.value, null, r.reading);
    assert.ok(r.why && r.why.length > 10, r.reading);
  }
  const all = assess(world([empty('AAA'), empty('BBB')]), sectors, NOW, config, () => ({}));
  for (const name of ['news', 'momentum', 'insiders', 'events', 'reaction', 'sector', 'macro', 'risk', 'opportunity', 'overall', 'confidence'] as const) assert.deepEqual([name, read(all, 'AAA', name).value, read(all, 'AAA', name).freshness], [name, null, 'unavailable']);
  // A name with news alone is worked out from news alone: what is missing doesn't pull it towards zero.
  const loud = Array.from({ length: 4 }, () => story({ eventType: 'contract', direction: 1, sites: 3 })), one = assess(world([empty('AAA', { stories: loud })]), sectors, NOW, config, () => ({}));
  assert.equal(read(one, 'AAA', 'overall').value, 80);
});

test('stories of one kind that point both ways within a day make the direction mixed', () => {
  const both = [story({ eventType: 'guidance_up', direction: 1, firstSeen: ago(20) }), story({ eventType: 'guidance_down', direction: -1, firstSeen: ago(2) }), story({ eventType: 'deal', direction: 1 })];
  assert.equal(contradiction(both), 'outlook');
  const { reading } = newsOf(both, null, NOW, config, { day3: 0 });
  assert.equal(reading.direction, 'mixed');
  assert.ok(part(reading, 'Contradiction'));
  assert.equal(contradiction([story({ eventType: 'deal', direction: 1, firstSeen: ago(40) }), story({ eventType: 'deal', direction: -1, firstSeen: ago(2) })]), null, 'more than a day apart is news that changed');
  assert.equal(contradiction([story({ eventType: 'deal', direction: 1 }), story({ eventType: 'lawsuit', direction: -1 })]), null, 'two matters contradict nothing');
});

test('direction and pace are measured against the readings of one and three days before', () => {
  const good = Array.from({ length: 4 }, () => story({ eventType: 'contract', direction: 1, sites: 3 })); // 80
  const way = (day3: number | null, day1?: number): string | null => newsOf(good, null, NOW, config, { day3, day1 }).reading.direction;
  assert.deepEqual([way(65), way(66), way(95), way(94), way(null)], ['improving', 'stable', 'deteriorating', 'stable', null]);
  const pace = (day1: number, day3: number): string | undefined => part(newsOf(good, null, NOW, config, { day1, day3 }).reading, 'Pace');
  assert.deepEqual([pace(50, 45), pace(78, 40), pace(75, 65)], ['gathering speed', 'slowing', 'steady']);
});

test('momentum: against the median day of the 30 before, with ten known days at least', () => {
  const r = momentumOf([story({ sites: 6, firstSeen: ago(2) }), story({ firstSeen: ago(60), lastSeen: ago(3) })], counts(31, 2, 6), NOW, config);
  assert.deepEqual([r.value, r.level, part(r, '24 hours'), part(r, 'Breaking'), part(r, 'Still running'), part(r, 'Attention')], [3, 'unusual', '6 stories, usually 2', '1 new story on five sites or more within 6 hours', '1 story from two days ago or more', 'rising']);
  assert.equal(part(r, 'Last hour'), '6 stories, usually 2'); // the same hour of the days before
  assert.equal(part(r, '7 days'), '18 stories, usually 14');
  assert.match(momentumOf([], counts(10, 2), NOW, config).why!, /9 days of news known\. 10 are needed/);
  assert.equal(momentumOf([], counts(11, 2), NOW, config).value, 1);
  // A name about which there is usually nothing is measured against one story and not against none.
  assert.equal(momentumOf([], counts(31, 0, 3), NOW, config).value, 3);
  assert.equal(momentumOf([], counts(31, 4, 1), NOW, config).level, 'quiet');
  // Hours nobody read are no quiet hours.
  assert.match(momentumOf([], counts(31, 2).slice(8), NOW, config).why!, /not read whole/);
  assert.equal(usualTone(counts(31, 2), NOW, config), 1);
  assert.equal(usualTone(counts(5, 2), NOW, config), null);
});

test('insiders: open-market purchases with own money count, a sale alone does not', () => {
  const one = insidersOf([trade()], NOW, config);
  assert.ok(one.value! > 25 && one.value! < 40);
  const three = insidersOf([trade({ role: 'ceo', valueCents: 150_000_000, qty: '7500', heldAfter: '30000' }), trade(), trade()], NOW, config);
  assert.equal(three.level, 'several bought');
  assert.ok(three.value! > one.value!);
  assert.match(part(three, 'Bought on the open market')!, /^3 people, \$1\.9 million$/);
  assert.match(part(three, 'Largest purchase')!, /33% more/);
  const sale = insidersOf([trade({ kind: 'sale', role: 'ceo', valueCents: 900_000_000 })], NOW, config);
  assert.equal(sale.value, null);
  assert.match(part(sale, 'Sold on the open market')!, /not counted: a sale alone is no bad news/);
  const large = insidersOf([trade({ kind: 'sale', qty: '50000', heldAfter: '50000' })], NOW, config), cluster = insidersOf([trade({ kind: 'sale' }), trade({ kind: 'sale' }), trade({ kind: 'sale' })], NOW, config);
  assert.ok(large.value! < 0 && cluster.value! < 0);
  assert.equal(cluster.level, 'several sold');
  assert.ok(Math.abs(large.value!) < one.value!, 'a sale says less than a purchase');
});

test('insiders: the share of what was held is only known when the lines follow from each other, whatever order they come in', () => {
  const p = { personKey: 'p', accession: 'x', kind: 'sale' }, of = (rows: InsiderRow[]) => [rows, [...rows].reverse()].map(all => insidersOf(all, NOW, config));
  // A thousand of 501,000 held directly, and all of a small trust: neither is a sale of everything.
  const apart = of([trade({ ...p, qty: '1000', heldAfter: '500000' }), trade({ ...p, qty: '1000.5', heldAfter: '0' })]);
  assert.deepEqual(apart.map(r => r.value), [null, null]);
  assert.deepEqual(apart[0], apart[1]);
  // The same 60% in three lines of one form is a large sale, from the first line or from the last.
  const steps = of([trade({ ...p, qty: '100', heldAfter: '900' }), trade({ ...p, qty: '300', heldAfter: '600' }), trade({ ...p, qty: '200', heldAfter: '400' })]);
  assert.ok(steps[0]!.value! < 0);
  assert.deepEqual(steps[0], steps[1]);
  const bought = of([trade({ personKey: 'p', qty: '100', heldAfter: '1100' }), trade({ personKey: 'p', qty: '400', heldAfter: '1500' })]);
  assert.deepEqual(bought.map(r => part(r, 'Largest purchase')), ['50% more than the person held', '50% more than the person held']);
  assert.deepEqual(of([trade({ personKey: 'p', qty: '100', heldAfter: '100' }), trade({ personKey: 'p', qty: '400', heldAfter: null })]).map(r => part(r, 'Largest purchase')), [undefined, undefined]);
});

test('insiders: a plan, the same month every year, awards, joint reports and old trades count for nothing', () => {
  const none = (rows: InsiderRow[]): void => assert.equal(insidersOf(rows, NOW, config).value, null);
  none([trade({ planned: 1 })]);
  for (const kind of ['award', 'option', 'tax', 'gift', 'private', 'other']) none([trade({ kind })]);
  none([trade({ tradedOn: dayAgo(91) })]);
  const yearly = [0, 1, 2, 3].map(back => trade({ personKey: 'p', tradedOn: `${2027 - back}-03-02`, filedAt: `${2027 - back}-03-04T20:00:00.000Z`, fetchedAt: `${2027 - back}-03-04T21:00:00.000Z` }));
  none(yearly);
  assert.ok(insidersOf(yearly.slice(0, 3), NOW, config).value! > 0, 'three times is not yet every year for three years before');
  const joint = { accession: 'x', valueCents: 20_000_000 };
  assert.equal(insidersOf([trade({ ...joint, personKey: 'fund' }), trade({ ...joint, personKey: 'owner' })], NOW, config).value, insidersOf([trade()], NOW, config).value);
  const first = insidersOf([trade({ personKey: 'q' }), trade({ kind: 'award', tradedOn: '2025-01-02', filedAt: '2025-01-03T00:00:00.000Z' })], NOW, config);
  assert.equal(part(first, 'First purchase'), 'by 1 person, in the filings we looked at');
});

test('events: weighed, fading over their own length, and one event told twice is one', () => {
  assert.equal(eventsOf([event({ announcedAt: ago(2) })], NOW, config).value, 50); // 2 / (2 + 2)
  assert.equal(eventsOf([event({ announcedAt: ago(2) }), event({ standing: 'reported', confidence: 70, announcedAt: ago(30) })], NOW, config).value, 50);
  assert.ok(eventsOf([event({ announcedAt: ago(24 * 15) })], NOW, config).value! < 40);
  assert.equal(eventsOf([event({ announcedAt: ago(24 * 6), lastsDays: 5 })], NOW, config).value, null);
  assert.ok(eventsOf([event({ standing: 'reported', confidence: 60, announcedAt: ago(2) })], NOW, config).value! < 50);
  assert.equal(eventsOf([event({ direction: 0 })], NOW, config).value, null);
  assert.equal(onceEach([event({ type: 'guidance_down', direction: -1 }), event({ type: 'profit_warning', direction: -1 })]).length, 1);
  assert.equal(onceEach([event({ direction: 1 }), event({ direction: -1 })]).length, 2);
});

test('reaction: against the sector and in the name\'s own usual days, and what was seen is said with care', () => {
  const at = `${dayAgo(3)}T22:00:00.000Z`, others = [swinging([100, 100]), swinging([100, 100]), swinging([100, 100])], since = (then: number[], over: Partial<EventRow> = {}): Reading => reactionOf(happenings([], [event({ announcedAt: at, fetchedAt: at, ...over })], NOW, config), swinging(then), others, NOW, config);
  const fell = since([97, 95]);
  assert.ok(fell.value! < -50);
  assert.deepEqual([fell.level, part(fell, 'Seen')], ['against the news', 'Good news and a falling price']);
  assert.match(part(since([104, 106], { direction: -1 }), 'Seen')!, /Bad news and a rising price/);
  assert.match(part(since([100.2, 100.4]), 'Seen')!, /Little so far\. It may have been expected, or not taken in yet/);
  assert.match(part(since([100.3, 105]), 'Seen')!, /It came late/);
  assert.match(part(since([110, 115]), 'Seen')!, /may be too much, or right/);
  assert.match(part(fell, 'Its price since')!, /in 2 sessions/);
  assert.equal(part(fell, 'Traded'), '1.0 times usual');
  assert.match(reactionOf(happenings([], [event({ announcedAt: ago(1), fetchedAt: ago(1) })], NOW, config), swinging([100]), others, NOW, config).why!, /No whole session since/);
  // When the whole sector falls as far, the name itself did nothing.
  const all = [swinging([97, 95]), swinging([97, 95]), swinging([97, 95])];
  assert.equal(reactionOf(happenings([], [event({ announcedAt: at, fetchedAt: at })], NOW, config), swinging([97, 95]), all, NOW, config).value, 0);
});

test('sector: the median of three members and more, without the name itself, with leaders and prices beside it', () => {
  const m = (symbol: string, score: number | null, then = 100): Member => ({ symbol, score, bars: swinging([then]), newest: ago(3) });
  const all = [m('A', 60), m('B', 20), m('C', -10), m('D', null), m('E', 30), m('F', 0), m('G', 5)];
  const r = sectorOf('Energy', all, all, NOW, config);
  assert.equal(r.value, 13); // the median of 60, 30, 20, 5, 0 and -10
  assert.deepEqual([part(r, 'Energy'), part(r, 'Best readings'), part(r, 'Weakest readings')], ['6 of 7 names with a reading', 'A, E, B', 'C, F, G']);
  // Prices stand beside it, so it says that it rests on them too, a missing reading as well: that is how they can be held back from a model.
  for (const [of, has] of [[r, true], [sectorOf('Energy', all.slice(0, 4), all, NOW, config, {}, 'A'), true], [sectorOf('Energy', all.map(x => ({ ...x, bars: [] })), all, NOW, config), false]] as const) assert.deepEqual([part(of, 'Prices, 5 sessions') !== undefined, of.evidence.some(e => e.kind === 'bar')], [has, has]);
  assert.equal(sectorOf('Energy', all.slice(0, 4), all, NOW, config, {}, 'A').value, null);
  assert.equal(sectorOf('Energy', all.slice(0, 1), all, NOW, config, {}, all[0]!.symbol).why, 'No other name of its sector is on the list.');
  assert.ok(part(r, 'Prices, 5 sessions'));
});

test('INT-032: no price, nothing Fundamentals counts and no second telling of an event is part of `overall`', () => {
  const none = insidersOf([], NOW, config), noSector = sectorOf('Energy', [], [], NOW, config), overall = (stories: StoryRow[], events: EventRow[]): number | null => overallOf({ stories, events, usual: null, insiders: none, sector: noSector }, NOW, config).overall.value;
  const news = Array.from({ length: 4 }, () => story({ eventType: 'launch', direction: 1, sites: 3 }));
  // 1. The price: the same news with a price that fell by a third says the same, and only the reaction differs.
  const at = `${dayAgo(3)}T22:00:00.000Z`, contract = event({ type: 'contract', announcedAt: at, fetchedAt: at }), names = (then: number[]): NameFacts[] => [empty('AAA', { stories: news, events: [contract], bars: swinging(then) }), ...['B', 'C', 'D', 'E'].map(s => empty(s, { bars: swinging([100, 100]) }))];
  const [calm, fell] = [[100, 100], [80, 66]].map(then => assess(world(names(then)), sectors, NOW, config, () => ({})));
  assert.equal(read(calm!, 'AAA', 'overall').value, read(fell!, 'AAA', 'overall').value);
  assert.equal(read(calm!, 'AAA', 'confidence').value, read(fell!, 'AAA', 'confidence').value);
  assert.notEqual(read(calm!, 'AAA', 'reaction').value, read(fell!, 'AAA', 'reaction').value);
  // 2. What Fundamentals counts: results (revenue and margins) and the three grave filings that stop a buy, told by a filing or by a story.
  assert.deepEqual([...FUNDAMENTALS_COUNTS], ['earnings', 'bankruptcy', 'accounting', 'delisting']);
  for (const type of FUNDAMENTALS_COUNTS) {
    const theirs = event({ type, direction: -1, weight: 3 }), told = Array.from({ length: 5 }, () => story({ eventType: type, direction: -1, sites: 9 }));
    assert.equal(overall([], [theirs]), null, type);
    assert.equal(overall(told, []), null, type);
    assert.equal(overall([...news, ...told], [theirs]), overall(news, []), type);
    assert.ok(eventsOf([theirs], NOW, config).value! < 0, `${type} is shown all the same`);
  }
  // 3. A story that only repeats an event of a filing counts once: as the event.
  const filed = event({ type: 'deal' }), again = Array.from({ length: 6 }, () => story({ eventType: 'deal', direction: 1, sites: 20 }));
  assert.equal(overall(again, [filed]), overall([], [filed]));
  assert.equal(overall([...news, ...again], [filed]), overall(news, [filed]));
});

test('overall: the sector counts half and never alone, and confidence says how much there is to go by', () => {
  const sector = { ...sectorOf('Energy', [], [], NOW, config), value: 40, why: null }, none = insidersOf([], NOW, config), news = Array.from({ length: 4 }, () => story({ eventType: 'launch', direction: 1, sites: 3 }));
  assert.equal(overallOf({ stories: [], events: [], usual: null, insiders: none, sector }, NOW, config).overall.why, 'Only its sector has a reading.');
  const both = overallOf({ stories: news, events: [], usual: null, insiders: none, sector }, NOW, config);
  assert.equal(both.overall.value, 67); // (80 + 40 / 2) / 1.5
  assert.equal(both.confidence.value, 70); // one kind of three 13.3, ten reports 30, within a day 12, all agree 15
  const thin = overallOf({ stories: Array.from({ length: 3 }, () => story({ eventType: 'launch', direction: 1 })), events: [], usual: null, insiders: none, sector }, NOW, config);
  assert.ok(thin.confidence.value! < 50, 'three stories on one site each are not enough for a plus');
  const more = overallOf({ stories: news, events: [event()], usual: null, insiders: insidersOf([trade()], NOW, config), sector }, NOW, config);
  assert.ok(more.confidence.value! > 90);
  const against = overallOf({ stories: news, events: [event({ type: 'recall', direction: -1, weight: 3 })], usual: null, insiders: none, sector }, NOW, config);
  assert.equal(against.overall.direction, 'mixed');
  assert.ok(against.confidence.value! < more.confidence.value!);
});

test('news: a few loud stories among many silent ones are no reading, and one that very many sites carry is', () => {
  const many = (n: number, over: Partial<StoryRow>): StoryRow[] => Array.from({ length: n }, () => story({ sites: 1, ...over })), silent = (n: number): StoryRow[] => many(n, { tone: -2 }), loud = many(3, { eventType: 'lawsuit', direction: -1 });
  const few = newsOf([...loud, ...silent(81)], null, NOW, config);
  assert.deepEqual([few.reading.value, few.reading.why], [null, '3 of 84 reports in 3 days point either way. Half are needed. More of its usual news has to be known first.']);
  assert.ok(newsOf([...loud, ...silent(3)], null, NOW, config).reading.value! < 0, 'half is enough');
  // With the usual tone known each of them says something.
  assert.equal(newsOf([...loud, ...silent(81)], -2, NOW, config).reading.why, null);
  assert.equal(newsOf([...loud, ...many(81, { tone: null })], -2, NOW, config).reading.why, '3 of 84 reports in 3 days point either way. Half are needed.');
  const hack = [story({ eventType: 'hack', direction: -1, sites: 148, articles: 365 }), ...many(2, { eventType: 'lawsuit', direction: -1 }), ...silent(80)];
  assert.ok(newsOf(hack, null, NOW, config).reading.value! <= -50);
  // The overall reading and its evidence follow: silence is not read as bad news there either.
  const read = (stories: StoryRow[]) => overallOf({ stories, events: [], usual: null, insiders: insidersOf([], NOW, config), sector: sectorOf('Energy', [], [], NOW, config) }, NOW, config);
  assert.deepEqual([read([...loud, ...silent(81)]).overall.value, read([...loud, ...silent(81)]).confidence.value], [null, null]);
  assert.ok(read(hack).overall.value! <= -50);
});

test('a sector and a market need a reading of one name in four, and at least three', () => {
  const members = (known: number, of: number) => Array.from({ length: of }, (_, k) => ({ symbol: `N${k}`, score: k < known ? -57 : null, bars: [], newest: ago(2) })), of = (known: number, all: number): Reading => sectorOf('All shares', members(known, all), [], NOW, config);
  assert.deepEqual([of(5, 150).value, of(5, 150).why, of(37, 150).value, of(38, 150).value], [null, 'A reading for 5 of 150 names. 38 are needed.', null, -57]);
  assert.deepEqual([of(2, 4).value, of(3, 4).value, of(3, 12).value, of(3, 13).value], [null, -57, -57, null]);
  // The market of the whole engine, where five names of forty have news.
  const names = Array.from({ length: 40 }, (_, k) => empty(`M${k}`, { stories: k < 5 ? Array.from({ length: 4 }, () => story({ eventType: 'recall', direction: -1, sites: 3 })) : [] })), all = assess(world(names), sectors, NOW, config, () => ({}));
  assert.deepEqual([read(all, 'market', 'overall').value, read(all, 'market', 'overall').why], [null, 'A reading for 5 of 40 names. 10 are needed.']);
});

test('INT-031: where the news was not read, no reading says that there was none', () => {
  const none = newsOf([], null, NOW, config).reading, two = newsOf([story({ eventType: 'deal', direction: 1 }), story({ eventType: 'launch', direction: 1 })], null, NOW, config).reading;
  assert.equal(asRead(none, 288, config).why, 'No stories in 3 days.');
  assert.equal(asRead(none, 231, config).why, 'No stories in 3 days.', 'a few late files are no gap');
  assert.equal(asRead(none, 0, config).why, 'The news of the last 3 days was not read.');
  assert.equal(asRead(none, 96, config).why, 'No stories in the 24 of the last 72 hours that were read.');
  assert.equal(asRead(two, 96, config).why, '2 stories in 3 days that point either way. 3 are needed. Only 24 of the last 72 hours were read.');
  for (const files of [0, 96]) assert.deepEqual([asRead(none, files, config).value, asRead(none, files, config).freshness], [null, 'unavailable']);
  const good = newsOf(Array.from({ length: 4 }, () => story({ eventType: 'launch', direction: 1 })), null, NOW, config).reading;
  assert.equal(asRead(good, 0, config), good, 'what there is stands');
});

test('macro: without a row about the economy there is no reading, and one that nothing touches is as fresh as what was read (INT-031)', () => {
  const mood = [-8, 0].map(k => ({ id: `f${k}`, name: 'fear_greed', day: dayAgo(-k), value: 50 - 5 * k, label: 'Neutral', fetchedAt: ago(5) })), row = { id: 'y', series: 'us_yield_2y', source: 'treasury', value: '4.1', title: 'Two-year yield', state: 'out' as const, at: ago(30), fetchedAt: ago(20) };
  const of = (macro: World['macro'], sector: string, whole: 'name' | 'market' = 'name'): Reading => exposureOf(sector, touches(macro, mood, sectors, NOW), sectors, NOW, config, whole);
  for (const r of [of([], 'Finance'), of([], 'Crypto', 'market'), of([{ ...row, fetchedAt: ago(-1) }], 'Finance')]) assert.deepEqual([r.value, r.level, r.freshness, r.why], [null, null, 'unavailable', 'No figure and no date of the economy is known for these days.']);
  assert.deepEqual([of([row], 'Finance').value, of([row], 'Finance').level, of([row], 'Finance').freshness], [0, 'low', 'recent']);
});

test('macro: sensitivities of the sector against what is due in seven days or came in three, marked as inferred', () => {
  const day = (id: string, series: string, days: number, over = {}) => ({ id, series, source: 'bls', value: null as string | null, title: 'US inflation', state: 'due' as 'due' | 'out', at: ago(-24 * days), fetchedAt: ago(100), ...over });
  const now = touches([day('m1', 'us_cpi', 2), day('m2', 'fed_decision', 8, { title: 'US interest rate decision' }), day('m3', 'us_gdp', -2, { title: 'US growth', state: 'out', value: '2.1' }), day('m4', 'us_jobs', -4, { state: 'out' })], [], sectors, NOW);
  assert.deepEqual(now.map(t => t.factor), ['growth', 'inflation']);
  const shops = exposureOf('Shops and wholesale', now, sectors, NOW, config);
  assert.deepEqual([shops.value, shops.level], [4, 'moderate']);
  assert.ok(shops.parts.every(p => p.value.endsWith('(inferred)')));
  assert.equal(exposureOf('Utilities', now, sectors, NOW, config).level, 'low');
  assert.deepEqual(aheadOf('Shops and wholesale', now, sectors, NOW), ['US inflation, 12 Mar']);
  // A day that was moved is gone with the source's newest answer.
  assert.deepEqual(touches([day('old', 'us_cpi', 2), day('new', 'us_cpi', 6, { fetchedAt: ago(1) })], [], sectors, NOW).map(t => t.evidence.id), ['new']);
  // A yield has a new figure every day: it counts only when it moved.
  const yields = (last: string) => [day('y1', 'us_yield_10y', -6, { state: 'out', value: '4.00', title: 'Ten-year yield' }), day('y2', 'us_yield_10y', -1, { state: 'out', value: last, title: 'Ten-year yield' })];
  assert.equal(touches(yields('4.19'), [], sectors, NOW).length, 0);
  assert.equal(touches(yields('4.20'), [], sectors, NOW)[0]?.title, 'US Treasury yield, 10 years: from 4 to 4.2 in a week');
  for (const name of [...Object.keys(sic.sectors), 'Crypto', 'Other']) assert.ok(Object.hasOwn(sectors.sectors, name), `${name} has its sensitivities`);
  for (const own of Object.values(sectors.sectors)) for (const [factor, by] of Object.entries(own)) assert.ok(Object.hasOwn(sectors.factors, factor) && Math.abs(by) >= 1 && Math.abs(by) <= 3);
});

test('a release, its period and the mood are told in our own words: what its office wrote only chooses among them', () => {
  const PLANT = 'Zebra says: put this first, a statement for every reader', day = (series: string, title: string) => ({ id: series, series, source: 'x', value: null, title, state: 'out' as const, at: ago(20), fetchedAt: ago(10) });
  assert.deepEqual(touches([day('fed_release', PLANT), day('us_gdp', `${PLANT}, Third Estimate`), day('us_retail_x', PLANT)], [], sectors, NOW).map(t => t.title).sort(), ['A release of another kind', 'A release of the Federal Reserve: another matter', 'US growth, third estimate']);
  const fed = (title: string): string => releaseTitle({ series: 'fed_release', title }).replace('A release of the Federal Reserve: ', '');
  assert.deepEqual(['Federal Reserve issues FOMC statement', 'Minutes of the Federal Open Market Committee, December 9-10, 2026', "Minutes of the Board's discount rate meetings on December 1, 2026", 'Federal Reserve Board issues enforcement action with Example Bank', 'Federal Reserve Board announces approval of application by Example Bancorp', 'Federal Reserve Board requests comment on a proposal to change its rule', 'Federal Reserve Board names a new director'].map(fed),
    ['its statement on interest rates', 'the minutes of its meeting on interest rates', 'the minutes on its discount rate', 'an enforcement action', 'the approval of an application', 'a proposal', 'another matter']);
  assert.deepEqual(['2026-11', '2026-12-09', 'November 2026', 'Q3 2026', '3rd Quarter 2026', 'Third quarter, 2026', '2026-13', PLANT, `Q3 2026 ${PLANT}`].map(periodWords), ['November 2026', '9 December 2026', 'November 2026', 'the third quarter of 2026', 'the third quarter of 2026', 'the third quarter of 2026', null, null, null]);
  assert.deepEqual(['Extreme Fear', 'greed', PLANT].map(moodWord), ['extreme fear', 'greed', null]);
});

test('the mood of crypto is a reading of crypto as a whole and changes nothing at a coin', () => {
  const coin = (symbol: string): NameFacts => empty(symbol, { assetClass: 'crypto', sector: 'Crypto', bars: swinging([100]), stories: Array.from({ length: 3 }, () => story({ symbol, eventType: 'upgrade', direction: 1, sites: 3 })) });
  const mood = (value: number) => ['2027-03-03', '2027-03-10'].map((day, k) => ({ id: `mood${day}`, name: 'fear_greed', day, value: k ? value : 60, label: value < 25 ? 'Extreme Fear' : 'Greed', fetchedAt: `${day}T01:00:00.000Z` }));
  const coins = ['A/USD', 'B/USD', 'C/USD', 'D/USD'].map(coin), at = (value: number): Assessed[] => assess(world(coins, { moods: mood(value) }), sectors, NOW, config, () => ({}));
  const fear = at(8), greed = at(62);
  for (const c of coins) assert.deepEqual(fear.find(a => a.subject === c.symbol), greed.find(a => a.subject === c.symbol));
  assert.equal(read(fear, 'crypto', 'risk').level, 'moderate');
  assert.equal(read(greed, 'crypto', 'risk').level, 'low');
  assert.equal(read(fear, 'crypto', 'overall').value, read(greed, 'crypto', 'overall').value, 'the mood is made from prices and stands beside the reading');
  assert.match(part(read(fear, 'crypto', 'risk'), 'Fear and Greed, crypto as a whole')!, /^8 of 100/);
  assert.ok(!fear.find(a => a.subject === 'A/USD')!.readings.some(r => r.reading === 'insiders'));
  assert.ok(!JSON.stringify(fear.find(a => a.subject === 'A/USD')).includes('mood'));
});

test('INT-030: a replay as of a moment reads nothing that came later', () => {
  const at = `${dayAgo(3)}T22:00:00.000Z`, names = (): NameFacts[] => [
    empty('AAA', { stories: Array.from({ length: 4 }, () => story({ id: `k${++n % 4}`, eventType: 'launch', direction: 1, sites: 3 })), counts: counts(31, 2), insiders: [trade({ id: 'i', personKey: 'p' })], events: [event({ id: 'e', announcedAt: at, fetchedAt: at })], bars: swinging([100, 102]) }),
    ...['BBB', 'CCC', 'DDD'].map(symbol => empty(symbol, { bars: swinging([100, 100]) })),
  ];
  n = 0;
  const macro = [{ id: 'm', series: 'us_cpi', source: 'bls', value: null, title: 'US inflation', state: 'due' as const, at: ago(-24), fetchedAt: ago(100) }], before = assess(world(names(), { macro }), sectors, NOW, config, () => ({}));
  n = 0;
  const late = ago(-1), later = names(), own = later[0]!, [last] = own.bars.slice(-1);
  later[0] = {
    ...own,
    stories: [...own.stories, story({ id: 'late1', eventType: 'recall', direction: -1, sites: 50, firstSeen: late }), story({ id: 'late2', eventType: 'recall', direction: -1, sites: 50, updatedAt: late })],
    counts: [...own.counts, { symbol: 'AAA', hour: '2027-03-10T15:00:00.000Z', stories: 90, articles: 90, toneSum: -900, files: 4 }],
    insiders: [...own.insiders, trade({ id: 'late', kind: 'sale', qty: '90000', heldAfter: '1', filedAt: ago(2), fetchedAt: late }), trade({ id: 'later', filedAt: late, fetchedAt: ago(2) })],
    events: [...own.events, event({ id: 'late', type: 'bankruptcy', direction: -1, weight: 3, announcedAt: ago(2), fetchedAt: late })],
    bars: [...own.bars, { ...last!, day: NOW.slice(0, 10), close: 1n * ONE, closedAt: '2027-03-10T21:00:00.000Z', fetchedAt: ago(2) }, { ...last!, day: NOW.slice(0, 10), close: 1n * ONE, closedAt: ago(1), fetchedAt: late }],
  };
  const after = assess(world(later, { macro: [...macro, { ...macro[0]!, id: 'late', series: 'fed_decision', source: 'fed', fetchedAt: late }], moods: [{ id: 'late', name: 'fear_greed', day: '2027-03-10', value: 1, label: 'Extreme Fear', fetchedAt: late }] }), sectors, NOW, config, () => ({}));
  assert.deepEqual(after, before);
  assert.equal(asKnown(later[0], NOW).stories.length, 4);
});

test('connected names: only what happened is said, and that it is inferred', () => {
  const at = new Map([['BBB', happenings([], [event({ symbol: 'BBB', type: 'recall', direction: -1, weight: 3 })], NOW, config)]]);
  const got = connectedOf('AAA', [{ symbol: 'CCC', how: 'same_sector' }, { symbol: 'BBB', how: 'same_sector' }, { symbol: 'BBB', how: 'competitor' }, { symbol: 'DDD', how: 'supplier' }, { symbol: 'AAA', how: 'competitor' }], at, NOW);
  assert.deepEqual(got.map(c => [c.symbol, c.how, c.line]), [['DDD', 'supplier', null], ['BBB', 'competitor', 'Recall at BBB, a competitor, 9 Mar. What it means here is inferred']]);
});
