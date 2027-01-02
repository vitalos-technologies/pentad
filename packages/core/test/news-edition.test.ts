// APP-305: the news page as an edition (ADR-040). Every outlet and every story here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { developmentsOf, editionOf, listOf, type Story } from '../src/news/edition.ts';

const NOW = '2027-01-04T18:00:00.000Z', ago = (hours: number): string => new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();
let n = 0;
const names = (...symbols: string[]): Story['names'] => symbols.map(s => ({ symbol: s.replace('*', ''), mine: s.endsWith('*') }));
/** From an outlet, unless it says otherwise. */
const story = (headline: string, hours: number | null, over: Partial<Story> = {}): Story => { const outlet = over.outlet === undefined ? 'tidewater' : over.outlet; return { id: `s${++n}`, kind: outlet ? 'outlet' : 'company', headline, outlet, source: outlet ? `The ${outlet}` : 'Evening Wire', published_at: hours === null ? null : ago(hours), names: [], ...over }; };
const said = (s: readonly Story[]): string[] => s.map(x => x.headline);
/** Headlines with no word in common, so that none is taken for another. */
const DIFFERENT = ['Ferry builders win an order', 'Warehouse rents fall again', 'Glass recyclers ask for clearer rules', 'Dockworkers reach a pay deal', 'Coffee growers plan for drought', 'Toy sellers count their takings', 'Night trains return north', 'Packaging makers cut costs', 'Two grocers agree to merge', 'Shipyards seek welders', 'Green lending picks up', 'Rail freight settles'];

test('one development stands once, by the first who told it, and says who else did', () => {
  const [a, b, c, d] = [story('Norland central bank holds rates, hints at spring cut', 2, { outlet: 'lantern' }), story('Central bank of Norland holds rates and hints at spring cut', 3), story('Norland central bank holds rates and hints at a spring cut', 1, { outlet: 'quayside' }), story(DIFFERENT[0]!, 1)];
  const all = developmentsOf([a, b, c, d], NOW), one = all.find(s => s.id === b.id)!;
  assert.equal(all.length, 2); assert.deepEqual(one.also.sort(), ['The lantern', 'The quayside']);
  // Twice from the same outlet is no second voice.
  assert.deepEqual(developmentsOf([story(DIFFERENT[1]!, 1), story(DIFFERENT[1]!, 2)], NOW).map(s => s.also), [[]]);
  // An article of Pentad's own speaks for it, then an outlet, then what came with the evening run, whoever was first; and it is about all whom any of them named.
  const own = story(DIFFERENT[2]!, 1, { kind: 'article', outlet: null, source: 'Pentad', names: names('NOVA') }), theirs = story(DIFFERENT[2]!, 4, { names: names('MERI*') }), evening = story(DIFFERENT[2]!, 8, { outlet: null });
  const [told] = developmentsOf([evening, theirs, own], NOW);
  assert.equal(told!.id, own.id); assert.deepEqual(told!.names.map(x => x.symbol).sort(), ['MERI', 'NOVA']); assert.equal(developmentsOf([evening, theirs], NOW)[0]!.id, theirs.id);
});

test('what leads is the weightiest story of the last twelve hours, and without one Top stories open the page', () => {
  const lead = (...s: Story[]): string | undefined => editionOf(s, ['tidewater', 'lantern'], NOW).lead?.headline;
  const plain = story(DIFFERENT[0]!, 1), mine = story(DIFFERENT[1]!, 1.5, { names: names('NOVA*') }), twice = [story(DIFFERENT[2]!, 3), story(DIFFERENT[2]!, 3, { outlet: 'lantern' })];
  assert.equal(lead(plain, mine), mine.headline);
  assert.equal(lead(plain, mine, ...twice), mine.headline); assert.equal(lead(plain, ...twice), twice[0]!.headline);
  assert.equal(lead(plain, story('Central banks leave interest rates alone', 1)), 'Central banks leave interest rates alone');
  assert.equal(lead(story(DIFFERENT[0]!, 11.9)), DIFFERENT[0]);
  for (const hours of [12.1, null]) { const e = editionOf([story('Central banks leave interest rates alone', hours, { names: names('NOVA*') }), story(DIFFERENT[3]!, 13)], ['tidewater'], NOW); assert.equal(e.lead, null); assert.deepEqual(said(e.top), [DIFFERENT[3]]); }
});

test('an article of Pentad\'s own never leads, however much it weighs: another story does, or none', () => {
  const own = (hours: number): Story => story('Federal Reserve leaves interest rates as they were', hours, { kind: 'article', outlet: null, source: 'Pentad', names: names('NOVA*') }), theirs = story(DIFFERENT[0]!, 11);
  assert.equal(editionOf([own(0.1), theirs], ['tidewater'], NOW).lead!.id, theirs.id);
  assert.equal(editionOf([own(0.1)], [], NOW).lead, null);
});

test('Top stories are five at most of the last day, two of one outlet, and none about the Owner\'s names, which stand together', () => {
  const of = (outlet: string, from: number): Story[] => [0, 1, 2, 3].map(k => story(DIFFERENT[from + k]!, 2 + from + k, { outlet })), mine = story('Novaline hires', 8, { names: names('NOVA*') });
  const e = editionOf([story('Wall Street stocks climb as inflation cools', 0.2, { outlet: 'harbour' }), ...of('tidewater', 0), ...of('lantern', 4), ...of('quayside', 8), mine, story('Yesterday was quiet', 25)], ['tidewater', 'lantern', 'quayside'], NOW);
  assert.equal(e.lead!.outlet, 'harbour'); assert.equal(e.top.length, 5); assert.deepEqual(said(e.yours), ['Novaline hires']);
  for (const o of ['tidewater', 'lantern', 'quayside']) assert.ok(e.top.filter(s => s.outlet === o).length <= 2, o);
  assert.ok(!said(e.top).includes('Yesterday was quiet')); assert.ok(said(e.latest).includes('Yesterday was quiet') || e.latest.length === 6);
});

test('no story stands twice, Latest goes by the time of the first telling, and an outlet has a block of what is left of it', () => {
  const all = DIFFERENT.map((h, k) => story(h, k + 1, { outlet: k % 2 ? 'lantern' : 'tidewater' })), undated = ['Seen without a date', 'Another one undated'].map(h => story(h, null, { outlet: 'quayside' }));
  const e = editionOf([...all, ...undated], ['tidewater', 'lantern', 'quayside', 'nobody'], NOW), blocks = e.outlets.flatMap(o => [o.first, ...o.next]);
  const shown = [e.lead!, ...e.top, ...e.yours, ...e.latest, ...blocks];
  assert.equal(new Set(shown.map(s => s.id)).size, shown.length);
  assert.deepEqual(e.latest.map(s => s.published_at), e.latest.map(s => s.published_at).sort().reverse());
  // Without a time a story can't lead and isn't the latest: it stands with its outlet, in the outlet's own order.
  assert.deepEqual(e.outlets.at(-1), { id: 'quayside', first: { ...undated[0], also: [] }, next: [{ ...undated[1], also: [] }], total: 2 });
  assert.ok(!e.outlets.some(o => o.id === 'nobody')); assert.ok(e.outlets.every(o => o.next.length <= 3));
  assert.deepEqual(editionOf([], ['tidewater'], NOW), { lead: null, top: [], yours: [], latest: [], outlets: [] });
});

test('without an outlet the page is the wire\'s own: five Top stories of it, and a longer Latest', () => {
  const words = ['Amber', 'Birch', 'Cedar', 'Dune', 'Ember', 'Fjord', 'Grove', 'Heath', 'Inlet', 'Knoll'], e = editionOf([...DIFFERENT, ...words.map(w => `${w} ${w}works ${w}side`)].map((h, k) => story(h, k / 2, { outlet: null })), [], NOW);
  assert.deepEqual([e.top.length, e.latest.length, e.outlets.length], [5, 14, 0]);
});

test('stories that say nothing of who tells them don\'t count as one outlet', () => {
  const e = editionOf(DIFFERENT.slice(0, 5).map((h, k) => story(h, k + 1, { outlet: null, source: null })), [], NOW);
  assert.equal(e.top.length, 4); assert.ok([e.lead!, ...e.top].every(s => s.also.length === 0));
});

test('the lists of the sections: Your stocks, Crypto and all of one outlet, newest first', () => {
  const coins = new Set(['ORBT', 'cointide']), all = [story('Novaline hires', 5, { names: names('NOVA*') }), story('Orbit moves its upgrade', 2, { names: names('ORBT') }), story('Exchanges agree on one format', 9, { outlet: 'cointide' }), story(DIFFERENT[0]!, 1), story(DIFFERENT[0]!, 3, { outlet: 'lantern' })];
  assert.deepEqual(said(listOf(all, 'names', coins, NOW)), ['Novaline hires']);
  assert.deepEqual(said(listOf(all, 'crypto', coins, NOW)), ['Orbit moves its upgrade', 'Exchanges agree on one format']);
  // Here everything it said is shown, also what stands under another outlet's name elsewhere.
  assert.deepEqual(listOf(all, 'lantern', coins, NOW).map(s => [s.headline, s.also]), [[DIFFERENT[0], []]]);
  assert.deepEqual(said(listOf(all, 'tidewater', coins, NOW)), [DIFFERENT[0], 'Orbit moves its upgrade', 'Novaline hires']);
});
