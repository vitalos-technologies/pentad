// INT-062: Alpaca's articles about one name, counted back from the last time they were asked for. Every headline here is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { countArticles, type Article, type Asked } from '../src/intel/articles.ts';

const READ = '2027-03-10T21:10:00.000Z', H = 3_600_000, RULES = { baseline_days: 30, min_days: 10 };
const ago = (hours: number, from = READ): string => new Date(Date.parse(from) - hours * H).toISOString();
/** Published so many hours before the news was last asked for. */
const article = (hours: number, headline = 'Example Corp and its neighbours', names = 1): Article => ({ headline, publishedAt: ago(hours), names });
/** An evening run on each of so many days, the first of which asked for three days and every other from an hour before the one before it. */
const evenings = (days: number): Asked[] => Array.from({ length: days }, (_, k) => ({ from: ago(k === days - 1 ? (k + 3) * 24 : (k + 1) * 24 + 1), to: ago(k * 24) }));
const count = (articles: readonly Article[], asked: readonly Asked[], now = ago(-14)) => countArticles(articles, asked, now, RULES);

test('the day and the three days run back from the last time the news was asked for, each edge in one day only', () => {
  const c = count([article(0), article(23.9), article(24), article(71), article(72), article(200)], evenings(20));
  assert.deepEqual([c.day, c.threeDays, c.since, c.until, c.newestAt], [2, 4, null, READ, READ]);
  // The order in which the stretches and the articles come changes nothing.
  assert.deepEqual(count([article(71), article(0), article(24), article(23.9)], evenings(20).reverse()).threeDays, 4);
});

test('usual is the middle day of those before the last 24 hours, a day without an article among them, from ten known days on', () => {
  const twoADay = Array.from({ length: 60 }, (_, k) => article(k * 12 + 1)), rush = Array.from({ length: 50 }, (_, k) => article(k * 0.1));
  assert.equal(count([...twoADay, ...rush], evenings(20)).usual, 2);
  // Eight evenings know ten days, the last of which is the day itself.
  assert.equal(count(twoADay, evenings(8)).usual, null);
  assert.equal(count(twoADay, evenings(9)).usual, 2);
  assert.equal(count([article(30), article(50)], evenings(20)).usual, 0);
  // Half the days with one and half with two.
  assert.equal(count(Array.from({ length: 10 }, (_, k) => [article(24 * k + 25), ...(k % 2 ? [article(24 * k + 26)] : [])]).flat(), evenings(9)).usual, 1.5);
});

test('a count that isn\'t known is null and never zero, and zero is said where nothing came', () => {
  const unknown = { day: null, threeDays: null, since: null, usual: null, newestAt: null, events: [] };
  assert.deepEqual(count([article(1)], []), { ...unknown, until: null });
  // A day and more since it was asked for.
  assert.deepEqual(count([article(1)], evenings(20), ago(-24)), { ...unknown, until: READ });
  assert.equal(count([article(1)], evenings(20), ago(-23.9)).day, 1);
  assert.deepEqual([count([], evenings(20)).day, count([], evenings(20)).threeDays, count([], evenings(20)).usual, count([], evenings(20)).newestAt], [0, 0, 0, null]);
});

test('articles that reach back less than three days say from when, and a hole is no quiet day', () => {
  const one = count([article(5), article(24.5), article(40)], [{ from: ago(25), to: READ }]);
  assert.deepEqual([one.day, one.threeDays, one.since], [1, 2, ago(25)]);
  assert.deepEqual([count([article(5)], [{ from: ago(20), to: READ }])].map(c => [c.day, c.threeDays, c.since]), [[null, 1, ago(20)]]);
  // Nobody asked about the days between: what was stored before them doesn't reach up to now, and they are no days with nothing.
  const holed = [...evenings(2).map(a => ({ from: ago(30), to: a.to })).slice(0, 1), ...evenings(20).slice(4)];
  assert.equal(count([article(5)], holed).since, ago(30));
  assert.equal(count(Array.from({ length: 40 }, (_, k) => article(24 * k + 100)), holed).usual, 1);
});

test('the kinds of event in the headlines of three days, each once, the newest first; none from an article about more than five names', () => {
  const c = count([article(50, 'Example Corp wins $400 million Navy contract'), article(2, 'Example Corp raises full-year forecast'), article(3, 'Example Corp raises full-year guidance'), article(4, 'Is Example Corp a buy after its earnings beat?'),
    article(5, 'Example Corp recalls 40,000 heaters', 6), article(6, 'Example Corp to acquire Sample Inc for $2 billion', 5), article(80, 'Example Corp files for Chapter 11')], evenings(20));
  assert.deepEqual(c.events, ['guidance_up', 'deal', 'contract']);
  // It counts all the same.
  assert.deepEqual([c.day, c.threeDays], [5, 6]);
});
