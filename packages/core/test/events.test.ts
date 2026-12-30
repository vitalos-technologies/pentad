import test from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS_NOT_READ, eventStop, eventsStanding, isEventReason, type EventFiling, type EventRules, type EventsKnown } from '../src/events.ts';

// Numbers of this test's own: what they are in the product is config/trading.json's.
const RULES: EventRules = { days: { '1.03': 365, '4.02': 90, '3.01': 30 }, readWithinDays: 3 };
const NOW = '2026-12-30T21:40:00.000Z';
const ask = (filings: EventFiling[], over: Partial<EventsKnown> = {}, now = NOW, rules = RULES): string | null => eventStop({ files: '8-K', readAt: now, filings, ...over }, rules, now);
const filed = (filedAt: string, ...items: string[]): EventFiling => ({ filedAt, items });

test('no buy from the day of the filing until its days are over, and the reason says which and until when', () => {
  assert.equal(ask([filed('2026-12-30T21:05:00.000Z', '4.02', '9.01')]), "No buy before 30 Mar 2027: on 30 Dec the company told the SEC that earlier accounts can't be relied on.");
  // 30 days from Monday 30 November: the last of them is 29 December.
  assert.match(ask([filed('2026-11-30T12:00:00.000Z', '3.01')], {}, '2026-12-29T23:59:00.000Z')!, /^No buy before 30 Dec: on 30 Nov the company told the SEC of a possible delisting/);
  assert.equal(ask([filed('2026-11-30T12:00:00.000Z', '3.01')], {}, '2026-12-30T00:00:00.000Z'), null);
  assert.match(ask([filed('2025-12-31T12:00:00.000Z', '1.03')])!, /^No buy before 31 Dec: on 31 Dec 2025 the company told the SEC of its bankruptcy or receivership\.$/);
  assert.equal(ask([filed('2025-12-30T12:00:00.000Z', '1.03')]), null);
});

test('the days are London\'s, also in summer', () => {
  assert.match(ask([filed('2026-07-01T23:30:00.000Z', '3.01')], {}, '2026-07-31T22:59:00.000Z')!, /^No buy before 1 Aug: on 2 Jul /);
  assert.equal(ask([filed('2026-07-01T23:30:00.000Z', '3.01')], {}, '2026-07-31T23:00:00.000Z'), null);
});

test('every event that stands is told, the one that stands longest first; `until` is the first day without it', () => {
  const standing = (filings: EventFiling[]) => eventsStanding({ files: '8-K', readAt: NOW, filings }, RULES, NOW);
  assert.deepEqual(standing([filed('2026-12-29T12:00:00.000Z', '3.01', '4.02'), filed('2026-10-01T12:00:00.000Z', '4.02'), filed('2026-12-01T12:00:00.000Z', '1.03')]), { state: 'read', events: [
    { item: '1.03', filedAt: '2026-12-01T12:00:00.000Z', until: '2027-12-01' }, { item: '4.02', filedAt: '2026-12-29T12:00:00.000Z', until: '2027-03-29' }, { item: '3.01', filedAt: '2026-12-29T12:00:00.000Z', until: '2027-01-28' },
  ] });
  assert.deepEqual(standing([]), { state: 'read', events: [] });
  assert.deepEqual(eventsStanding(null, RULES, NOW), { state: 'not known' });
});

test('the one that lasts longest counts, in any order, and other numbers stop nothing', () => {
  const both = [filed('2026-12-29T12:00:00.000Z', '3.01'), filed('2026-10-20T12:00:00.000Z', '4.02')];
  for (const list of [[...both, filed('2026-12-01T12:00:00.000Z', '4.02')], [filed('2026-12-01T12:00:00.000Z', '4.02'), ...both]]) assert.match(ask(list)!, /^No buy before 1 Mar 2027: on 1 Dec /);
  assert.equal(ask([filed('2026-12-29T12:00:00.000Z', '2.02', '5.02', '7.01', '9.01')]), null);
  assert.equal(ask([]), null);
  assert.match(ask([filed('2026-12-29T12:00:00.000Z', '2.04')], {}, NOW, { ...RULES, days: { '2.04': 10 } })!, /told the SEC of an event under item 2\.04\.$/);
});

test('what is not known, not valid or read too long ago blocks', () => {
  for (const over of [{ files: null }, { readAt: null }, { readAt: 'yesterday' }, { readAt: '2026-12-27T21:39:59.999Z' }, { readAt: '2026-12-30T21:40:00.001Z' }, { filings: [filed('soon', '4.02')] }]) assert.equal(ask([], over), EVENTS_NOT_READ, JSON.stringify(over));
  assert.equal(eventStop(null, RULES, NOW), EVENTS_NOT_READ); // a name of which nothing was ever read
  assert.equal(ask([], { readAt: '2026-12-27T21:40:00.000Z' }), null); // three days to the millisecond
  for (const rules of [{ ...RULES, readWithinDays: 0 }, { ...RULES, readWithinDays: NaN }, { ...RULES, days: { '4.02': 0 } }, { ...RULES, days: { '4.02': 1.5 } }, { ...RULES, days: {} }]) assert.equal(ask([], {}, NOW, rules), EVENTS_NOT_READ);
});

test('an 8-K without its numbers blocks, whatever else is known', () => {
  for (const items of [null, [], ['4.02,9.01'], ['402'], ['Item 4.02'], ['4.02 '], ['9.01', '']]) assert.equal(ask([{ filedAt: '2026-12-01T12:00:00.000Z', items }, filed('2026-12-29T12:00:00.000Z', '9.01')]), EVENTS_NOT_READ);
});

test('an 8-K without its numbers that is too old for any rule blocks nothing, on both sides of the longest one', () => {
  const at = (day: string) => ask([{ filedAt: `${day}T12:00:00.000Z`, items: null }]);
  assert.equal(at('2025-12-31'), EVENTS_NOT_READ); // day 365 of 365
  assert.equal(at('2025-12-30'), null);
  assert.equal(at('2024-12-30'), null);
});

test('a company that files 6-K and has filed an 8-K all the same is stopped like any other', () => {
  const six = (filings: EventFiling[], readAt: string | null = NOW) => eventStop({ files: '6-K', readAt, filings }, RULES, NOW);
  assert.match(six([filed('2026-12-01T12:00:00.000Z', '1.03')])!, /bankruptcy/);
  assert.equal(six([filed('2026-12-01T12:00:00.000Z', '9.01')]), null);
  assert.equal(six([{ filedAt: '2026-12-01T12:00:00.000Z', items: null }]), EVENTS_NOT_READ);
  assert.equal(six([filed('2026-12-01T12:00:00.000Z', '9.01')], '2026-12-20T00:00:00.000Z'), EVENTS_NOT_READ);
  assert.equal(six([filed('2025-06-01T12:00:00.000Z', '1.03')]), null); // over a year ago
});

test('a company that files no 8-K is not stopped by this rule', () => { assert.equal(ask([], { files: '6-K', readAt: null }), null);
  assert.deepEqual(eventsStanding({ files: '6-K', readAt: NOW, filings: [] }, RULES, NOW), { state: 'files other forms' }); });

test('a reason from here is known as one, so that it can be kept from a model', () => {
  for (const reason of [ask([filed(NOW, '1.03')]), ask([], { readAt: null })]) assert.equal(isEventReason(reason!), true, reason!);
  for (const reason of ['Too few checks agree', 'Rose too fast: waiting', 'A check is negative']) assert.equal(isEventReason(reason), false);
});

test('point in time: a filing after the asked time is not known yet', () => {
  assert.equal(ask([filed('2026-12-30T21:40:00.001Z', '1.03')]), null);
  assert.notEqual(ask([filed(NOW, '1.03')]), null);
});
