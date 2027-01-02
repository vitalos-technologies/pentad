// The nightly look at the whole journal when what it finds belongs to no evening: an alarm must never break the check that raises it (pt09 on #338).
// In a file of its own: it needs a journal that no other test has written to.
import { env as bindings } from 'cloudflare:workers';
import { expect, test } from 'vitest';
import journal from '../../../config/journal-tables.json';
import { checkJournal } from '../src/ops/watchdog.ts';
import { all } from './broker/bench.ts';
import { makeEnv } from './helpers.ts';

const db = bindings.DB, night = (day: string): string => `2030-01-${day}T03:20:00.000Z`;
const told = async (): Promise<string[]> => (await all<{ t: string }>("SELECT title || ': ' || body AS t FROM notifications ORDER BY rowid")).map(r => r.t);
const stopped = (): Promise<unknown[]> => all("SELECT state, cause FROM switch_events WHERE account_id = 'acc'");

// One test, as the order counts: a stop can't be taken out of the journal again, and the tests of a file run in any order.
test('a file without a day in its name is told, and trading goes on; an announced table that lost its guards stops trading, and is told once over three nights', async () => {
  await db.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('acc', 'owner@example.invalid', '2026-01-01T00:00:00.000Z')").run();
  const e = makeEnv({ DATA_SOURCE: 'live' });
  await e.RAW.put('journal/odd.json', '{}');
  expect(await checkJournal(e, night('05'))).toMatchObject({ faults: 1 });
  expect([await told(), await stopped()]).toEqual([["Pentad's records do not add up: An evening was not sealed as it should be. The next one should put that right. Trading goes on."], []]);
  await e.RAW.delete('journal/odd.json');
  await db.prepare('DELETE FROM notifications').run();

  const announced = journal.announced as string[], was = [...announced];
  try {
    announced.splice(0, Infinity, 'later_things');
    await db.prepare('CREATE TABLE later_things (id TEXT PRIMARY KEY)').run();
    expect(await checkJournal(e, night('06'))).toMatchObject({ faults: 1 });
    expect(await stopped()).toEqual([{ state: 'on', cause: 'journal' }]);
    expect(await told()).toEqual(["Trading stopped: Pentad's records do not add up. Nothing is traded until that is explained."]);
    // Trading is stopped already: from here on the check tells it by itself.
    await db.prepare('DELETE FROM notifications').run();
    await checkJournal(e, night('07')); await checkJournal(e, night('08'));
    expect(await told()).toEqual(["Pentad's records do not add up: Nothing is traded until that is explained."]);
  } finally { announced.splice(0, Infinity, ...was); }
});
