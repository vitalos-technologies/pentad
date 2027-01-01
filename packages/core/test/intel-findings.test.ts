// INT-033: risks and opportunities open, change and close with a reason. Every row here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import config from '../../../config/intelligence.json' with { type: 'json' };
import { noReading, type Before, type EventRow, type Reading, type StoryRow } from '../src/intel/rows.ts';
import { happenings } from '../src/intel/readings.ts';
import { OPENS_FROM, follow, levelOf, marketRisk, opportunityOf, riskOf, shockPoints, type Found, type OpenFinding, type OpportunityInput, type RiskInput } from '../src/intel/findings.ts';

const NOW = '2027-03-10T15:05:00.000Z', H = 3_600_000;
const at = (hours: number, from = NOW): string => new Date(Date.parse(from) - hours * H).toISOString();
let n = 0;
const event = (type: string, direction: -1 | 0 | 1, over: Partial<EventRow> = {}): EventRow => ({ id: `e${++n}`, symbol: 'AAA', type, direction, weight: 2, lastsDays: 30, confidence: 100, standing: 'confirmed', announcedAt: at(20), fetchedAt: at(19), ...over });
const story = (direction: -1 | 1, hours = 3): StoryRow => ({ id: `s${++n}`, symbol: 'AAA', eventType: direction < 0 ? 'lawsuit' : 'deal', direction, articles: 1, sites: 1, bestStanding: 2, tone: null, firstSeen: at(hours), lastSeen: at(hours), updatedAt: at(hours) });
const reading = (reading: Reading['reading'], value: number | null, over: Partial<Reading> = {}): Reading => ({ ...noReading(reading, 'x'), value, ...(value === null ? {} : { why: null }), ...over });
const about = (events: EventRow[], over: Partial<RiskInput> = {}): RiskInput => ({ overall: reading('overall', 0), before: {}, insiders: reading('insiders', null), stories: [], usual: null, happened: happenings(over.stories ?? [], events, NOW, config), bars: [], reaction: reading('reaction', null), marketBps: 0, ahead: [], ...over });
const risk = (events: EventRow[], over: Partial<RiskInput> = {}, before: Before = {}): Found => riskOf(about(events, over), 'us_equity', NOW, config, before);
const chance = (events: EventRow[], over: Partial<OpportunityInput> = {}): Found => { const i = about(events, over); return opportunityOf({ ...i, sector: reading('sector', null), risk: riskOf(i, 'us_equity', NOW, config), confidence: reading('confidence', 70), nextResults: null, ...over }, NOW, config); };

test('the level comes from the written table of points', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 8, 9, 30].map(levelOf), ['low', 'low', 'moderate', 'moderate', 'elevated', 'elevated', 'high', 'high', 'critical', 'critical']);
  const of = (type: string, over: Partial<EventRow> = {}): string => risk([event(type, -1, over)]).level;
  assert.deepEqual(['layoffs', 'lawsuit', 'investigation', 'profit_warning', 'accounting', 'bankruptcy'].map(t => of(t)), ['low', 'moderate', 'moderate', 'elevated', 'high', 'critical']);
  assert.equal(of('accounting', { standing: 'reported' }), 'moderate', 'what is only reported is worth half');
  const told = (sites: number): string => risk([], { stories: [{ ...story(-1), eventType: 'cyber', sites }] }).level;
  assert.deepEqual([1, 4, 5, 9, 10].map(told), ['low', 'low', 'moderate', 'moderate', 'moderate'], 'four sites are no risk yet');
  assert.equal(risk([event('lawsuit', -1), event('investigation', -1, { announcedAt: at(200) })]).strength, 30, 'one matter counts once');
  assert.equal(risk([event('lawsuit', -1), event('dividend_cut', -1)]).level, 'elevated');
});

test('every trigger of a risk is named, and nothing at all is no reading', () => {
  const words = (f: Found): string[] => f.triggers.map(t => t.key);
  assert.deepEqual(words(risk([], { overall: reading('overall', -20), before: { day3: 10 } })), ['worsening']);
  const bad = (sites: number): StoryRow => ({ ...story(-1), eventType: null, sites });
  assert.deepEqual(words(risk([], { stories: [bad(4), bad(3), bad(3)] })), ['coverage']);
  assert.deepEqual(words(risk([], { stories: [bad(3), bad(3), bad(3)] })), [], 'nine sites are no news that spreads');
  assert.deepEqual(words(risk([], { stories: [bad(4), bad(3), bad(3), story(-1, 30), story(-1, 30)] })), []);
  const many = (sites: number): StoryRow => ({ ...story(1), eventType: null, direction: 0, sites });
  assert.deepEqual(words(risk([], { stories: [bad(4), bad(3), bad(3), many(40)] })), ['coverage']);
  assert.deepEqual(words(risk([], { stories: [bad(4), bad(3), bad(3), many(41)] })), [], 'ten bad reports among 51 are nothing new');
  assert.deepEqual(words(risk([], { insiders: reading('insiders', -40, { level: 'several sold' }) })), ['insiders']);
  assert.deepEqual(words(risk([event('departure', 0, { weight: 3 })])), ['management']);
  assert.deepEqual(words(risk([event('departure', 0)])), []);
  assert.deepEqual(words(risk([], { overall: reading('overall', 5, { direction: 'mixed' }) })), ['conflict']);
  assert.deepEqual(words(risk([event('cyber', -1), event('earnings', -1), event('recall', -1), event('share_issue', -1), event('accounting', -1)])), ['accounting', 'earnings', 'operations', 'regulator', 'distress']);
  // A market that falls makes an own risk larger and opens none.
  assert.deepEqual(words(risk([], { marketBps: -900 })), []);
  assert.deepEqual(words(risk([event('lawsuit', -1)], { marketBps: -300 })), ['market', 'regulator']);
  const nothing = risk([], { overall: reading('overall', null) });
  assert.deepEqual([nothing.reading.value, nothing.reading.why, nothing.body], [null, 'No news, filing or insider trade to judge by.', null]);
  assert.equal(risk([]).reading.value, 0);
  assert.equal(risk([event('accounting', -1)], {}, { day3: 20 }).reading.direction, 'deteriorating', 'more risk is worse');
});

test('the market and crypto have a risk of their own, with their own steps', () => {
  assert.deepEqual([0, -199, -200, -300, -500, -800].map(m => shockPoints(m, 'us_equity')), [0, 0, 2, 4, 6, 9]);
  assert.deepEqual([-300, -800, -2500].map(m => shockPoints(m, 'crypto')), [0, 4, 9]);
  const names = Array.from({ length: 20 }, (_, k) => `N${k}`), market = marketRisk({ kind: 'us_equity', moveBps: -350, carrying: names.slice(0, 4), covered: 20, mood: null, ahead: [], newest: at(1) }, NOW, config);
  assert.deepEqual([market.level, market.triggers.map(t => t.key)], ['high', ['shock', 'many']]);
  for (const moveBps of [-350, 20]) assert.equal(marketRisk({ kind: 'us_equity', moveBps, carrying: [], covered: 20, mood: null, ahead: [], newest: at(1) }, NOW, config).reading.evidence.filter(e => e.kind === 'bar').length, 1);
  assert.equal(marketRisk({ kind: 'us_equity', moveBps: null, carrying: [], covered: 0, mood: null, ahead: [], newest: null }, NOW, config).reading.value, null);
});

test('an opportunity always says what speaks against it and what ends it, and none stands beside a high risk', () => {
  const good = chance([event('contract', 1, { weight: 3 })]);
  assert.ok(good.strength >= OPENS_FROM);
  assert.ok(good.body!.against.length > 0 && good.body!.ends.length > 0);
  assert.equal(good.level, 'opportunity');
  assert.equal(chance([]).body, null);
  const both = chance([event('contract', 1, { weight: 3 }), event('accounting', -1)]);
  assert.deepEqual([both.body, both.strength < OPENS_FROM], [null, true]);
  const cautious = chance([event('contract', 1, { weight: 3, standing: 'reported' }), event('lawsuit', -1)], { insiders: reading('insiders', 45, { level: 'several bought' }), confidence: reading('confidence', 30), reaction: reading('reaction', 60) });
  assert.deepEqual(cautious.body!.against, ['There is a risk as well, moderate: a regulator or a court is involved.', 'The price has already risen on it, so part of it may be paid for.', 'No filing confirms it. It is only reported.', 'There is little evidence to go by.', 'There is bad news as well: lawsuit.']);
  const keys = (f: Found): string[] => f.triggers.map(t => t.key);
  assert.deepEqual(keys(chance([], { overall: reading('overall', 40), before: { day3: 10 } })), ['improving']);
  assert.deepEqual(keys(chance([], { sector: reading('sector', 30) })), ['sector']);
  assert.deepEqual(keys(chance([event('launch', 0)], { reaction: reading('reaction', -70) })), ['harsh']);
  assert.deepEqual(keys(chance([event('bankruptcy', -1)], { reaction: reading('reaction', -70) })), []);
});

test('a finding opens and changes at once, and closes only after a day in which it was off', () => {
  const lawsuit = risk([event('lawsuit', -1)]), opened = follow('risk', 'AAA', null, lawsuit, null, NOW);
  assert.ok(opened?.do === 'open');
  const open: OpenFinding = opened.row;
  assert.deepEqual([open.id, open.level, open.openedAt, open.body.changed], [`risk:AAA:${NOW}`, 'moderate', NOW, 'New: a regulator or a court is involved.']);
  assert.equal(follow('risk', 'AAA', open, lawsuit, 20, at(-1)), null, 'the same thing an hour later is no news');
  const ahead = follow('risk', 'AAA', open, { ...lawsuit, body: { ...lawsuit.body!, ahead: ['US inflation, 12 Mar'] } }, 20, at(-1));
  assert.ok(ahead?.do === 'change' && ahead.row.changedAt === NOW && ahead.row.body.ahead.length === 1, 'the text follows, and nothing changed');
  assert.equal(follow('risk', 'AAA', null, risk([]), null, NOW), null);
  const worse = follow('risk', 'AAA', open, risk([event('lawsuit', -1), event('accounting', -1)]), 20, at(-2));
  assert.ok(worse?.do === 'change');
  assert.deepEqual([worse.row.id, worse.row.level, worse.row.openedAt, worse.row.changedAt, worse.row.body.changed], [open.id, 'high', NOW, at(-2), 'Went from moderate to high. New: its accounts or its listing are in question.']);
  // Off for an hour, then off for a day.
  assert.equal(follow('risk', 'AAA', open, risk([]), 20, at(-3)), null);
  assert.equal(follow('risk', 'AAA', open, risk([]), 20, at(-30)), null, 'it was still on a day before');
  assert.deepEqual(follow('risk', 'AAA', open, risk([]), 0, at(-30)), { do: 'close', id: open.id, why: 'No longer so for a day: a regulator or a court is involved.' });
  assert.deepEqual(follow('risk', 'AAA', open, risk([], { overall: reading('overall', null) }), null, at(-30)), { do: 'close', id: open.id, why: 'There is no more news, filing or trade to judge it by.' });
});
