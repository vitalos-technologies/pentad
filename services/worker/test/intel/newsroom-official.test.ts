// What the newsroom adds to the official records (INT-086): an article out of some of them, and for the others why there is none. Everything is invented.
import { describe, expect, it } from 'vitest';
import settings from '../../../../config/intelligence.json';
import { DOUBTS, DROPPED, STANDARDS } from '../../src/intel/newsroom/answer.ts';
import { WHYS } from '../../src/intel/newsroom/check.ts';
import { refusedAs } from '../../src/intel/newsroom/fates.ts';
import { BODIES, asRegister, creditOf, mayRead, noticeCandidates, usable } from '../../src/intel/newsroom/notices.ts';
import type { Fate } from '../../src/intel/newsroom/store.ts';
import { officialAt } from '../../src/intel/official/official.ts';
import { subjectOf } from '../../src/intel/official/notices.ts';
import { BEFORE, LEFT_OUT, NOW, TITLE_ONLY, USABLE, notice, stocks } from './newsroom/notices.ts';
import { register } from './newsroom/sheets.ts';

const all = asRegister(register), ON = BODIES.filter(b => mayRead(b, settings.newsroom)).map(b => b.id);

describe('an official record and its article', () => {
  it('INT-086: everything an article could be made of stands on the page by itself', () => {
    const { shown } = officialAt({ rows: [], notices: [...USABLE, BEFORE] }, NOW, stocks), made = noticeCandidates(USABLE, NOW, all, ON, stocks);
    expect(made.length).toBeGreaterThan(5);
    for (const c of made) expect(shown.some(o => o.subject === c.subject), c.sheet.about).toBe(true);
  });
  it('INT-086: what says too little, is somebody\'s speech, takes something back or may be about a person stands there all the same, and is never written about', () => {
    const speech = notice('fda', '\u201cWe will look at every label on every shelf of every shop,\u201d says the agency of its plan', null), back = notice('fda', 'FDA withdraws its approval of a medicine of Helix Example', 'The approval was given in March. This is not correct.');
    const shown = officialAt({ rows: [], notices: [TITLE_ONLY, speech, back] }, NOW, stocks).shown.map(o => o.title);
    expect(shown.sort()).toEqual([TITLE_ONLY, speech, back].map(r => r.title).sort());
    expect(noticeCandidates([TITLE_ONLY, speech, back], NOW, all, ON, stocks)).toEqual([]);
    for (const [why, row] of LEFT_OUT) expect(usable([row, BEFORE], NOW, ON, undefined, stocks).map(s => subjectOf(s.row)), why).not.toContain(subjectOf(row));
  });
  it('INT-081: every body has the names an article may give it, and where a licence asks for it the credit says that the words are ours', () => {
    for (const b of BODIES) expect(b.called.length, b.id).toBeGreaterThan(0);
    expect(BODIES.filter(b => creditOf(b).text.endsWith(' Pentad changed the text.')).map(b => b.id)).toEqual(BODIES.filter(b => /CC BY|Open Government/.test(b.credit)).map(b => b.id));
  });
});

describe('why there is no article', () => {
  const fate = (layer: string, why: string, word: string | null = null): string => refusedAs({ subject: 's', kind: 'notice', verdict: 'dropped', layer, why, word } satisfies Fate);
  it('INT-086: names the layer and its reason out of the closed lists, and nothing that a draft said', () => {
    expect([fate('code', 'a figure that its facts do not have'), fate('fact editor', 'an editor says no', 'misleading'), fate('standards editor', 'an editor says no', 'it is fair'), fate('chief editor', 'it is not worth telling'), fate('code again', 'it has waited too long')]).toEqual([
      'No article. Our code: a figure that its facts do not have.', 'No article. The fact editor: misleading.', 'No article. The standards editor said no to \u201cit is fair\u201d.', 'No article. The chief editor: it is not worth telling.', 'No article. Our code: it has waited too long.']);
    for (const why of WHYS) expect(fate('code', why, 'a word of the draft')).toBe(`No article. Our code: ${why}.`);
    for (const d of DOUBTS) expect(fate('fact editor', 'an editor says no', d)).toBe(`No article. The fact editor: ${d}.`);
    for (const s of STANDARDS) expect(fate('standards editor', 'an editor says no', s)).toContain(s);
    for (const d of DROPPED) expect(fate('chief editor', d)).toContain(d);
    for (const layer of ['fact editor', 'standards editor']) expect(fate(layer, 'an editor says no', 'a word of the draft')).not.toContain('draft');
  });
});
