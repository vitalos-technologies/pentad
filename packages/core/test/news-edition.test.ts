// APP-305: the news page as an edition (ADR-040). Every outlet and every story here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { developmentsOf, editionOf as layOut, listOf as list, type Edition, type Story } from '../src/news/edition.ts';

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

/** In these tests a story says itself where it belongs: an outlet's in `markets` when its name begins with a letter up to m, the others in `companies`, and nobody's in none. */
const SUBJECTS = ['markets', 'companies', 'crypto'] as const, subject = (s: Story): (typeof SUBJECTS)[number] | null => (s.headline.startsWith('Off:') ? null : s.names.some(x => x.symbol === 'ORBT') ? 'crypto' : s.outlet !== null && s.outlet < 'n' ? 'markets' : 'companies');
const editionOf = (s: readonly Story[]): Edition<Story, (typeof SUBJECTS)[number]> => layOut(s, SUBJECTS, subject, NOW), listOf = (s: readonly Story[], section: string): Story[] => list(s, section, SUBJECTS, subject, NOW);
const placed = (e: Edition<Story>): Story[] => [...(e.lead ? [e.lead] : []), ...e.yours, ...e.subjects.flatMap(x => [x.first, ...x.next])];

test('what leads is the weightiest story of the last twelve hours, and without one Your stocks open the page', () => {
  const lead = (...s: Story[]): string | undefined => editionOf(s).lead?.headline;
  const plain = story(DIFFERENT[0]!, 1), mine = story(DIFFERENT[1]!, 1.5, { names: names('NOVA*') }), twice = [story(DIFFERENT[2]!, 3), story(DIFFERENT[2]!, 3, { outlet: 'lantern' })];
  assert.equal(lead(plain, mine), mine.headline);
  assert.equal(lead(plain, mine, ...twice), mine.headline); assert.equal(lead(plain, ...twice), twice[0]!.headline);
  assert.equal(lead(plain, story('Central banks leave interest rates alone', 1)), 'Central banks leave interest rates alone');
  assert.equal(lead(story(DIFFERENT[0]!, 11.9)), DIFFERENT[0]);
  for (const hours of [12.1, null]) assert.equal(lead(story(DIFFERENT[0]!, hours)), undefined);
  // What belongs in no subject doesn't lead, unless it is about a stock of his; and never an article of Pentad's own.
  assert.equal(lead(story('Off: a film', 0.1), plain), plain.headline); assert.equal(lead(story('Off: a film', 0.1, { names: names('NOVA*') })), 'Off: a film');
  assert.equal(lead(story(DIFFERENT[3]!, 0.1, { kind: 'article', outlet: null }), plain), plain.headline);
});

test('Your stocks has one story for each stock, five at most, the weightiest of each, newest first', () => {
  const of = (symbol: string, from: number): Story[] => [0, 1].map(k => story(DIFFERENT[from + k]!, 20 + from + k, { names: names(`${symbol}*`) }));
  const e = editionOf([...of('AAA', 0), ...of('BBB', 2), ...of('CCC', 4), story('One of both', 30, { names: names('BBB*', 'DDD*') })]);
  assert.deepEqual(e.yours.map(s => [s.headline, s.names[0]!.symbol]), [[DIFFERENT[0], 'AAA'], [DIFFERENT[2], 'BBB'], [DIFFERENT[4], 'CCC']]);
  assert.equal(editionOf(['A1', 'B1', 'C1', 'D1', 'E1', 'F1', 'G1'].map((x, k) => story(DIFFERENT[k]!, 20, { names: names(`${x}*`) }))).yours.length, 5);
  // The one that leads the page is told already: another story of it stands here only where there is room.
  const room = (...more: string[]): string[] => editionOf([story(DIFFERENT[0]!, 1, { names: names('AAA*') }), story(DIFFERENT[1]!, 2, { names: names('AAA*') }), ...more.map((x, k) => story(DIFFERENT[2 + k]!, 20, { names: names(`${x}*`) }))]).yours.map(s => s.names[0]!.symbol);
  assert.deepEqual(room('BBB'), ['AAA', 'BBB']); assert.ok(!room('BBB', 'CCC', 'DDD', 'EEE', 'FFF').includes('AAA'));
});

test('a subject has four stories at most: no stock twice and no third of one teller while there are others, the weightiest first and then by time', () => {
  const crowd = [0, 1, 2, 3, 4].map(k => story(DIFFERENT[k]!, 13 + k, { outlet: 'harbour' })), others = [story(DIFFERENT[5]!, 40, { outlet: 'lantern' }), story(DIFFERENT[6]!, 41, { outlet: 'lantern' })];
  const [markets] = editionOf([...crowd, ...others]).subjects;
  assert.deepEqual([markets!.id, markets!.total, markets!.first.headline], ['markets', 7, DIFFERENT[0]]);
  assert.deepEqual(said(markets!.next), [DIFFERENT[1], DIFFERENT[5], DIFFERENT[6]]);
  // Alone they fill it.
  assert.deepEqual(said(editionOf(crowd).subjects[0]!.next), [DIFFERENT[1], DIFFERENT[2], DIFFERENT[3]]);
  const same = [0, 1, 2].map(k => story(DIFFERENT[k]!, 13 + k, { outlet: ['harbour', 'lantern', 'anchor'][k]!, names: names('NOVA') }));
  assert.deepEqual(said([editionOf([...same, story(DIFFERENT[8]!, 50), story(DIFFERENT[9]!, 51, { outlet: 'brook' }), story(DIFFERENT[10]!, 52, { outlet: 'crest' }), story(DIFFERENT[11]!, 53, { outlet: 'dune' })]).subjects[0]!].flatMap(s => s.next)), [DIFFERENT[9], DIFFERENT[10], DIFFERENT[11]]);
});

test('no story stands twice; what belongs in no subject, has no time or is older than three days is in its outlet\'s own list alone', () => {
  const all = DIFFERENT.map((h, k) => story(h, k + 1, { outlet: k % 2 ? 'lantern' : 'tidewater' })), off = [story('Off: a recipe', 1), story('Seen without a date', null), story('Long ago', 73)];
  const e = editionOf([...all, ...off]), shown = placed(e);
  assert.equal(new Set(shown.map(s => s.id)).size, shown.length); assert.deepEqual(e.subjects.map(s => s.id), ['markets', 'companies']);
  for (const s of off) { assert.ok(!said(shown).includes(s.headline), s.headline); assert.ok(said(listOf([...all, ...off], 'tidewater')).includes(s.headline)); }
  assert.deepEqual(editionOf([]), { lead: null, yours: [], subjects: [] });
});

test('stories that say nothing of who tells them don\'t count as one teller', () => {
  const [one] = editionOf(DIFFERENT.slice(0, 5).map((h, k) => story(h, k + 13, { outlet: null, source: null }))).subjects;
  assert.deepEqual(said([one!.first, ...one!.next]), DIFFERENT.slice(0, 4)); assert.ok([one!.first, ...one!.next].every(s => s.also.length === 0));
});

test('the lists of the sections: Your stocks, a subject and all of one outlet, newest first', () => {
  const all = [story('Novaline hires', 5, { names: names('NOVA*') }), story('Orbit moves its upgrade', 2, { names: names('ORBT') }), story(DIFFERENT[0]!, 1), story(DIFFERENT[0]!, 3, { outlet: 'lantern' }), story('Off: a film', 4)];
  assert.deepEqual(said(listOf(all, 'names')), ['Novaline hires']);
  assert.deepEqual(said(listOf(all, 'crypto')), ['Orbit moves its upgrade']); assert.deepEqual(said(listOf(all, 'markets')), [DIFFERENT[0]]);
  // Here everything it said is shown, also what stands under another outlet's name elsewhere.
  assert.deepEqual(listOf(all, 'lantern').map(s => [s.headline, (s as Story & { also: string[] }).also]), [[DIFFERENT[0], []]]);
  assert.deepEqual(said(listOf(all, 'tidewater')), [DIFFERENT[0], 'Orbit moves its upgrade', 'Off: a film', 'Novaline hires']);
});
