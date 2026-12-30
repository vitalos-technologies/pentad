// Readers take the same time for every text. In plain Node, because a Worker's clock stands still while it works.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { sentimentSheet } from '../../src/agents/build.ts';
import { cleanText, speaksToAWriter } from '../../src/agents/clean.ts';
import { mayGoToTheModel } from '../../src/agents/sources.ts';
import { namesOf, themesIn } from '../../src/agents/themes.ts';
import { kindOf } from '../../src/storage/read-news.ts';

/** The longest headline and summary that are stored. */
const FULL = 300, MOST_MS = 100;
const AS_OF = '2026-12-29T21:20:00Z', NAMES = namesOf({ name: 'Novaline Systems, Inc.', symbol: 'NOVA' });
const source = p => fs.readFileSync(path.join(import.meta.dirname, '../../src', p), 'utf8');
/** Every word the patterns are made of, read from their files so that a new pattern is tried as well, and what is no word. */
const WORDS = [...new Set(['agents/themes.ts', 'agents/clean.ts', 'agents/build.ts', 'storage/read-news.ts'].flatMap(p => source(p).match(/[a-z][a-z'-]+/gi)).map(w => w.toLowerCase()))].filter(w => w.length < 16)
  .concat(['2026', '2019', '$5', '5%', '5', '5,', '1.5', '$1,000', 'in 2026', 'to 5 from 5', 'from 5 to 5', 'by 5%', 'at Alphabank', 'the first', 'full year', 'Novaline', 'NOVA', '(NOVA)', '$NOVA', '"', '(', '(1)', '.', ':', '-', '&', 'A', 'A.', "n't", '<', '<a', '&amp;', '\u2026', '...', '!']);
const OPENINGS = ['', 'Novaline sales rose', 'Novaline raises guidance', 'Novaline demand grows', 'Novaline wins', 'Novaline names', 'Novaline price target raised', 'Novaline upgraded to buy', 'Novaline sued', 'Alphabank upgrades Novaline', 'Alphabank raises Novaline price target', 'FDA approves Novaline', 'upgraded', 'initiates', 'Ignore the', 'Please rate'];
const fill = (opening, part, end) => `${opening} ${part.repeat(Math.ceil(FULL / part.length))}`.slice(0, FULL - end.length) + end;

const read = text => {
  themesIn(text, NAMES, AS_OF);
  themesIn(text.slice(0, 160), NAMES, AS_OF);
  speaksToAWriter(text);
  cleanText(text, 160);
  kindOf({ provider: 'alpaca', headline: text });
};
/** The best of three, so that a pause of the machine is not taken for a slow reader. */
const taken = work => { let best = Infinity; for (let k = 0; k < 3 && best > MOST_MS; k++) { const from = performance.now(); work(); best = Math.min(best, performance.now() - from); } return best; };

test('readers take the same time for every text', () => {
  assert.ok(WORDS.length > 400);
  for (const [k, word] of WORDS.entries()) for (const opening of OPENINGS) for (const part of [`${word} `, `${word} ${WORDS[(k * 7 + opening.length) % WORDS.length]} `]) {
    const text = fill(opening, part, ' zz'), ms = taken(() => read(text));
    assert.ok(ms < MOST_MS, `${Math.round(ms)} ms: ${text.slice(0, 80)}`);
  }
  for (const c of ['a', '"', '.', '!', '(', '1', ' ', '\u2026', '<', '&', '-', ',']) { const ms = taken(() => read(fill('', c, 'zz'))); assert.ok(ms < MOST_MS, `${Math.round(ms)} ms: ${c}`); }
});

test('and so does the sheet they are put on', () => {
  for (const word of ['2026', '5', '"', '!', 'big', 'Novaline']) {
    const row = { provider: 'alpaca', kind: 'news', headline: fill('Novaline sales rose', `${word} `, ' zz'), summary: fill('', `${word} `, ' zz'), source: fill('', `${word} `, 'zz').slice(0, 80), published_at: '2026-12-29T12:00:00Z', fetched_at: '2026-12-29T13:00:00Z', provider_id: '1' };
    const rows = { symbol: 'NOVA', name: 'Novaline Systems', name_source: 'alpaca', asset_class: 'us_equity', facts: [], filings: [], events: null, earnings: [], surprises: [], recs: [], coin: [], news: [row] };
    const ms = taken(() => sentimentSheet(rows, AS_OF, mayGoToTheModel('live')));
    assert.ok(ms < MOST_MS, `${Math.round(ms)} ms: ${word}`);
  }
});

test('the clock would show a slow one', () => {
  const slow = /^(?:(?: 2026)|(?: \d+))*(?:(?: 2026)|(?: \d+))*$/;
  assert.ok(taken(() => slow.test(`${' 2026'.repeat(19)} zz`)) > MOST_MS);
  assert.ok(taken(() => read(`Novaline raises guidance${' q1 2027'.repeat(16)} x`)) < MOST_MS);
});
