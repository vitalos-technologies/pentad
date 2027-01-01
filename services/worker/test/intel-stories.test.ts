// INT-022, INT-023: stories and hours counted, on the local database. Every row here is invented.
import { env } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import { writeStories } from '../src/intel/store-stories.ts';

const db = env.DB, H = 3_600_000, NOW = '2027-03-10T15:00:00.000Z';
const at = (hours: number): string => new Date(Date.parse(NOW) - hours * H).toISOString();
let ids = 0;
const member = (symbol: string) => db.prepare("INSERT INTO universe_members (id, universe_version, symbol, name, asset_class, grp, sector, rank, qty_step, valid_from) VALUES (?1, 'v1', ?1, ?1, 'us_equity', 'us', 'Energy', 1, '0.001', '2027-01-01')").bind(symbol).run();
/** An article `hours` ago, on a site of its own unless told otherwise. */
const article = async (symbol: string, hours: number, o: { title?: string; owner?: string; tone?: number | null; type?: string; direction?: number; state?: string; published?: string; fetched?: string } = {}): Promise<string> => {
  const id = `a${String(++ids).padStart(4, '0')}`, seen = at(hours);
  await db.batch([
    db.prepare("INSERT INTO intel_articles (id, url, site, owner_key, standing, title_key, sig, tone, event_type, direction, published_at, seen_at, fetched_at) VALUES (?1, 'https://site.invalid/' || ?1, ?2, ?2, 2, ?3, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
      .bind(id, o.owner ?? `site-${id}.invalid`, o.title ?? id, o.tone === undefined ? 1 : o.tone, o.type ?? null, o.direction ?? null, o.published ?? null, seen, o.fetched ?? seen),
    db.prepare("INSERT INTO intel_mentions (article_id, symbol, confidence, state, why, seen_at) VALUES (?, ?, 90, ?, 'x', ?)").bind(id, symbol, o.state ?? 'counts', seen),
  ]);
  return id;
};
const files = (from: number, to: number, skip: (hour: string) => boolean = () => false) => db.batch(Array.from({ length: (from - to) * 4 }, (_, k) => new Date(Date.parse(at(from)) + k * H / 4).toISOString()).filter(s => !skip(s))
  .map(s => { const slot = s.replace(/\D/g, '').slice(0, 14); return db.prepare("INSERT OR IGNORE INTO intel_fetches (id, source, slot, ok, started_at, finished_at) VALUES ('gdelt:' || ?1 || ':1', 'gdelt', ?1, 1, ?2, ?2)").bind(slot, s); }));
const all = async <T>(sql: string, ...given: string[]): Promise<T[]> => (await db.prepare(sql).bind(...given).all<T>()).results;
const stories = (symbol: string) => all<{ id: string; articles: number; sites: number; updated_at: string }>('SELECT * FROM intel_stories WHERE symbol = ? ORDER BY first_seen, id', symbol);

test('copies become one story, late or future ones count for nothing, and hours are counted once they are over', async () => {
  await member('AAA'); await member('QUIET');
  await files(80, 0);
  const first = await article('AAA', 5, { title: 'same', owner: 'one.invalid', type: 'deal', direction: 1, tone: 3 });
  await article('AAA', 4.5, { title: 'same', owner: 'one.invalid', tone: 1 }); await article('AAA', 2, { title: 'same', tone: 2 });
  await article('AAA', 2.2, { title: 'another', tone: null });
  await article('AAA', 3, { state: 'aside' });
  await article('AAA', 3, { published: at(80) }); await article('AAA', 3, { published: at(-2) });
  await article('AAA', 3, { fetched: at(-0.5) }); // read only after this hour's own moment
  expect(await writeStories(db, NOW)).toMatchObject({ stories: 2, left: false });
  expect(await stories('AAA')).toMatchObject([{ id: `AAA:${first}`, event_type: 'deal', direction: 1, articles: 3, sites: 2, tone: 2, lead_site: 'one.invalid', first_seen: at(5), last_seen: at(2), updated_at: NOW }, { articles: 1, sites: 1, tone: null }]);
  const counts = await all<{ hour: string; stories: number }>("SELECT * FROM intel_counts WHERE symbol = 'AAA' AND (stories > 0 OR articles > 0) ORDER BY hour");
  expect(counts).toMatchObject([{ hour: at(5), stories: 1, articles: 2, sites: 1, tone_sum: 4, files: 4 }, { hour: at(3), stories: 1, articles: 1, tone_sum: 0 }, { hour: at(2), stories: 0, articles: 1 }]);
  expect(await all('SELECT COUNT(*) AS n, SUM(stories) AS s FROM intel_counts WHERE symbol = ?', 'QUIET')).toEqual([{ n: 72, s: 0 }]);

  // The same hour again changes nothing. One more copy an hour later changes that story alone.
  expect(await writeStories(db, NOW)).toMatchObject({ stories: 0 });
  await article('AAA', -0.5, { title: 'same' });
  await writeStories(db, at(-1));
  expect((await stories('AAA')).map(s => [s.articles, s.updated_at])).toEqual([[4, at(-1)], [1, at(-1)], [1, NOW]]); // the second is the one that was read too late for the hour before
  // A slot that comes late writes over nothing.
  await writeStories(db, NOW);
  expect((await stories('AAA')).map(s => s.articles)).toEqual([4, 1, 1]);
});

test('an hour with files missing waits for three hours, and one that nobody read has no row', async () => {
  await member('WAITS');
  const late = at(-24 * 20), hour = (n: number): string => new Date(Date.parse(late) - n * H).toISOString();
  await files(-24 * 20 + 10, -24 * 20, s => s >= hour(2) || (s >= hour(3) && s < hour(2.6)) || (s >= hour(6) && s < hour(5)) || (s >= hour(8) && s < hour(7.6)));
  await writeStories(db, late);
  const got = await all<{ hour: string; files: number }>('SELECT hour, files FROM intel_counts WHERE symbol = ? ORDER BY hour', 'WAITS');
  expect(got).toEqual([[10, 4], [9, 4], [8, 2], [7, 4], [5, 4], [4, 4]].map(([n, files]) => ({ hour: hour(n!), files }))); // 6 was not read, 3 may still come, 2 and 1 have no file
});

test('the days before are counted backwards once their files are there, from the day a name was first written about', async () => {
  await member('PAST'); await member('NEVER');
  const now = at(-24 * 60), h = (n: number): string => new Date(Date.parse(now) - n * H).toISOString(), hours = -24 * 60;
  await files(hours + 300, hours);
  await article('PAST', hours + 200, { title: 'old' }); await article('PAST', hours + 150, { title: 'old' }); await article('PAST', hours + 100); await article('PAST', hours + 10);
  const counted = async (symbol: string): Promise<[number, string, number]> => { const [r] = await all<{ n: number; first: string; s: number }>('SELECT COUNT(*) AS n, MIN(hour) AS first, SUM(stories) AS s FROM intel_counts WHERE symbol = ?', symbol); return [r!.n, r!.first, r!.s]; };
  expect((await writeStories(db, now)).left).toBe(true);
  expect(await counted('PAST')).toEqual([144, h(144), 2]);
  await writeStories(db, now);
  expect(await counted('PAST')).toEqual([200, h(200), 3]); // the copy of 150 hours ago is no new story
  expect((await writeStories(db, now)).left).toBe(false);
  expect(await counted('NEVER')).toEqual([72, h(72), 0]);
});

test('names that were first written about at different hours are counted together, not one after the other', async () => {
  const many = Array.from({ length: 12 }, (_, k) => `MANY${k}`), base = -24 * 200, now = at(base), past = (hours: number): string => at(base + hours);
  for (const symbol of many) await member(symbol);
  // The first count came while the past was still being read: each name had been found only so far back.
  await files(base + 240, base);
  for (const [k, symbol] of many.entries()) { await article(symbol, base + 76 + 5 * k); await article(symbol, base + 3); }
  for (let left = true, calls = 0; left && calls < 4; calls++) left = (await writeStories(db, now)).left;
  expect((await all("SELECT DISTINCT MIN(hour) AS first FROM intel_counts WHERE symbol LIKE 'MANY%' GROUP BY symbol"))).toHaveLength(12);
  // Then the rest of the files came, with older articles about every one of them.
  await files(base + 440, base + 240);
  for (const symbol of many) await article(symbol, base + 290);
  let calls = 0;
  for (let left = true; left && calls < 30; calls++) left = (await writeStories(db, now)).left;
  const rows = await all<{ symbol: string; n: number; first: string; s: number }>("SELECT symbol, COUNT(*) AS n, MIN(hour) AS first, SUM(stories) AS s FROM intel_counts WHERE symbol LIKE 'MANY%' GROUP BY symbol");
  expect(rows).toHaveLength(12);
  for (const r of rows) expect(r).toMatchObject({ n: 290, first: past(290), s: 3 });
  expect(calls).toBeLessThanOrEqual(5); // three times 72 hours and what is left of them, and one look that finds nothing
});

test('two stories that a later copy shows to be one do not stay two', async () => {
  await member('ONE');
  const now = at(-24 * 90);
  await db.prepare("INSERT INTO intel_stories (id, symbol, articles, sites, best_standing, lead_url, lead_site, first_seen, last_seen, updated_at) VALUES ('ONE:gone', 'ONE', 1, 1, 1, 'u', 's', ?1, ?1, ?1)").bind(new Date(Date.parse(now) - 9 * H).toISOString()).run();
  await article('ONE', -24 * 90 + 8);
  await writeStories(db, now);
  expect((await stories('ONE')).map(s => s.id)).toEqual([`ONE:a${String(ids).padStart(4, '0')}`]);
});

test('when everything is counted nothing is left to count, at whatever minute it is asked', async () => {
  const past = (hours: number): string => at(24 * 60 + hours), now = new Date(Date.parse(past(0)) + 5 * 60_000).toISOString(), slots = 31 * 24 + 1; // two months before the other tests
  await member('SLIVER');
  await files(24 * 60 + slots, 24 * 60);
  await db.batch(Array.from({ length: slots }, (_, k) => db.prepare('INSERT INTO intel_counts (symbol, hour, stories, articles, sites, tone_sum, files) VALUES (?, ?, 0, 0, 0, 0, 4)').bind('SLIVER', past(k + 1))));
  await article('SLIVER', 24 * 60 + 31 * 24 - 0.5); // in the first hour of the 31 days, after its first five minutes
  expect(await writeStories(db, now)).toMatchObject({ left: false });
});
