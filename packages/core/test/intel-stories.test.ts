// INT-022: copies of a story are one story, and sites of one owner are one voice. Every headline here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import sites from '../../../config/intel-news-sites.json' with { type: 'json' };
import { siteOf } from '../src/intel/sites.ts';
import { likeness, signature, storiesOf, titleKey, type Copy } from '../src/intel/stories.ts';

let n = 0;
const at = (hours: number): string => new Date(Date.UTC(2027, 0, 4) + hours * 3_600_000).toISOString();
const copy = (title: string, hours: number, over: Partial<Copy> = {}): Copy => { const id = `a${String(++n).padStart(3, '0')}`; return { id, url: `https://${id}.invalid/x`, site: `${id}.invalid`, ownerKey: id, standing: 1, titleKey: titleKey(title), sig: signature(title), tone: null, eventType: null, direction: 0, seenAt: at(hours), ...over }; };
const RECALL = 'Example Motors recalls 704,000 vans over a brake fault';

test('the key is the same for the same words, whatever the outlet, the quotes and the capitals', () => {
  for (const same of ['Example Motors Recalls 704,000 Vans Over a Brake Fault | Sample Daily', 'EXAMPLE MOTORS RECALLS 704K VANS OVER A BRAKE FAULT', '&quot;Example Motors&quot; recalls 704,000 vans over a brake fault']) assert.equal(titleKey(same), titleKey(RECALL));
  assert.notEqual(titleKey('Example Motors recalls 56,000 vans over a brake fault'), titleKey(RECALL));
});
test('keys are digits only, and hold no word of the headline', () => {
  assert.match(titleKey(RECALL), /^[0-9a-f]{32}$/); assert.match(signature(RECALL), /^[0-9a-f]{64}$/); assert.match(signature(''), /^[0-9a-f]{64}$/);
});
test('signatures are alike for alike words', () => {
  assert.equal(likeness(signature(RECALL), signature(RECALL)), 1);
  assert.ok(likeness(signature(RECALL), signature('Example Motors recalls 704,000 vans due to a brake fault, agency says')) > 0.5);
  assert.ok(likeness(signature(RECALL), signature('Quiet weekend for the village choir and its new hall')) < 0.2);
  assert.equal(likeness('x', signature(RECALL)), 0);
});

test('copies and near copies are one story; its sites are counted by owner', () => {
  const [a, b, c, d] = [copy(RECALL, 0, { ownerKey: 'one' }), copy(RECALL, 1, { ownerKey: 'one' }), copy('Example Motors recalls 704,000 vans due to a brake fault, agency says', 2), copy('Example Motors opens a new plant in Spain', 3)];
  const got = storiesOf([d, c, b, a], 72);
  assert.deepEqual(got.map(s => [s.copies.map(x => x.id), s.sites]), [[[a.id, b.id, c.id], 2], [[d.id], 1]]);
});
test('reports in other words are the same story when both tell of the same kind of event within two days', () => {
  const other = 'Faulty brakes prompt Example Motors recall in Europe', event = { eventType: 'recall', direction: -1 } as const;
  assert.equal(storiesOf([copy(RECALL, 0, event), copy(other, 5, event)], 72).length, 1);
  assert.equal(storiesOf([copy(RECALL, 0, event), copy(other, 50, event)], 72).length, 2);
  assert.equal(storiesOf([copy(RECALL, 0), copy('Example Motors shares close higher', 5)], 72).length, 2);
});
test('a story takes copies in for 72 hours from its first, and stays known by it as more come in', () => {
  const all = [copy(RECALL, 0), copy(RECALL, 71), copy(RECALL, 73)];
  assert.deepEqual(storiesOf(all, 72).map(s => s.copies.map(c => c.id)), [[all[0]!.id, all[1]!.id], [all[2]!.id]]);
  for (let k = 1; k <= all.length; k++) assert.equal(storiesOf(all.slice(0, k), 72)[0]!.copies[0]!.id, all[0]!.id);
});
test('the kind most copies tell of is the kind; ways that contradict each other cancel', () => {
  const told = (...e: [string | null, Copy['direction']][]) => { const [s] = storiesOf(e.map(([eventType, direction], k) => copy(RECALL, k, { eventType, direction })), 72); return [s!.eventType, s!.direction]; };
  assert.deepEqual(told([null, 0], ['recall', -1], ['recall', 0], ['launch', 0]), ['recall', -1]);
  assert.deepEqual(told(['lawsuit', 1], ['lawsuit', -1]), ['lawsuit', 0]);
  assert.deepEqual(told([null, 0]), [null, null]);
});

test('sites: the owner, the standing, addresses below it, and those nobody listed', () => {
  assert.deepEqual(siteOf('www.reuters.com', sites), { owner: 'reuters.com', standing: 3 });
  assert.equal(siteOf('wsj.com', sites).owner, siteOf('marketwatch.com', sites).owner);
  assert.equal(siteOf('news.iheart.com', sites).owner, 'iheart');
  assert.deepEqual(siteOf('Unheard-of.invalid', sites), { owner: 'unheard-of.invalid', standing: 0 });
  assert.equal(siteOf('notreuters.com', sites).standing, 0);
});
test('sites: each is listed once, as a bare address', () => {
  const all = [...Object.values(sites.owners).flatMap(o => o.sites), ...Object.values(sites.sites).flat()];
  assert.equal(new Set(all).size, all.length);
  for (const s of all) assert.match(s, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
  for (const s of ['reuters.com', 'bloomberg.com', 'wsj.com', 'marketwatch.com', 'barrons.com', 'apnews.com', 'ft.com', 'benzinga.com']) assert.equal(siteOf(s, sites).standing, 3, s);
});
