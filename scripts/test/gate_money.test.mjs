// The gate check of Phase 11 that reads whether the figures of money agree: what passes, that nothing missing does, and that neither a
// figure nor the name of a screen that differed is said in a public log (ADR-013).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CHECKS, reader, targetOf } from '../gate_data.mjs';

const NOW = Date.parse('2027-02-10T12:00:00Z'), ALL = ['01', '02', '03', '04', '20', '24', '25', '26', '27', '30', '31', '38', '39', '43'];
const night = (day, note = {}, ok = 1) => ({ at: `2027-02-${day}T03:20:00.000Z`, ok, note: note === null ? null : typeof note === 'string' ? note : JSON.stringify({ compared: ALL, differs: [], whole: false, ...note }) });
const GOOD = ['06', '07', '08', '09'].map(d => night(d)).concat(night('10', { whole: true }));
async function check(nights, sql = []) {
  const db = new DatabaseSync(':memory:'), dir = path.join(import.meta.dirname, '../../packages/db/migrations');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  for (const n of nights) db.prepare("INSERT INTO job_runs (id, run_id, step, started_at, ok, note, created_at) VALUES (?1, ?1, 'money agrees', ?1, ?2, ?3, 'x')").run(n.at, n.ok, n.note);
  return CHECKS['money-agrees'](async s => { sql.push(s); return db.prepare(s).all(); }, {}, NOW);
}

test('five good nights, the last one with every screen, and one on which everything could be compared: passed, and nothing else is said', async () => {
  const sql = [];
  assert.deepEqual(await check(GOOD, sql), { problems: [], said: 'the figures agree' });
  assert.equal(targetOf('money-agrees'), 'production');
  const sent = []; for (const s of sql) await reader({ request: async (...a) => { sent.push(a); return [{ results: [] }]; } }, 'd')(s);
  assert.equal(sent.length, sql.length); // each is one SELECT, or the reader refuses it
});

for (const [says, nights, why] of [
  ['no night at all', [], /^waiting: no night has compared/],
  ['only old nights', GOOD.map(n => ({ ...n, at: n.at.replace('2027-02', '2027-01') })), /^waiting: no night has compared/],
  ['four nights', GOOD.slice(1), /^waiting: fewer than 5 nights/],
  ['the last night is missing', [night('03'), night('04'), night('05'), night('06', { whole: true }), night('07')], /or not the last one$/],
  ['nothing was sold yet', GOOD.map(n => ({ ...n, note: night('10').note })), /^waiting: no night yet on which a name was held and another had been sold$/],
  ['screens that are not built', [...GOOD.slice(0, 4), night('10', { whole: true, compared: ALL.filter(s => !['24', '30'].includes(s)) })], /^waiting: these screens are not in the comparison yet: 24, 30$/],
  ['one night a screen differed', [night('05', { differs: ['26'] }, 0), ...GOOD], /^the figures of money do not agree, or a night could not compare them$/],
  ['a row that says no and names nothing', [night('05', {}, 0), ...GOOD], /do not agree/],
  ['a row that says ok and names a difference', [night('05', { differs: ['26'] }), ...GOOD], /do not agree/],
  ['a night that could not compare', [night('05', null, 0), ...GOOD], /do not agree/],
  ['a note nobody can read', [night('05', 'x'), ...GOOD], /do not agree/],
]) test(`money-agrees does not pass: ${says}`, async () => {
  const { problems } = await check(nights);
  assert.equal(problems.length, 1);
  assert.match(problems[0], why);
  if (/differed|names a difference/.test(says)) assert.doesNotMatch(problems[0], /\d/);
});
