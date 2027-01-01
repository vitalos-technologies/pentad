// OPS-041, ADR-013: /api/health says what the week took, and the scripts that read it print into a public log. None may show a figure of it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { alsoSeen, healthProblems } from '../gate_health.mjs';
import { journalProblem } from '../gate_journal.mjs';
import { rowProblem } from '../gate_unattended.mjs';
import { needs } from '../needs_you.mjs';

const root = path.join(import.meta.dirname, '../..'), NOW = Date.parse('2027-01-11T09:00:00Z');
const spend = { from: '2027-01-05', to: '2027-01-11', ai_micro_usd: 7654321, model_calls: 7654322, provider_calls: 7654323, workflow_steps: 7654324, database_bytes: 7654325 };
const well = { ok: true, build: 'abc', app_env: 'production', data_source: 'demo', broker: 'fake', migration: '0001_x.sql', secrets: { A: true }, providers: {}, problems: [], warnings: [], signals: {}, evenings: [], watched_at: new Date(NOW).toISOString(), journal: { at: new Date(NOW).toISOString(), manifests: 1, rows: 1, faults: 0 }, lock: { at: new Date(NOW).toISOString(), state: 'bad', why: 'no' } };

test('what the scripts say of a report is the same with and without the spend, for a good one and a bad one', () => {
  const said = body => JSON.stringify([healthProblems(body, { migrations: ['0001_x.sql', '0002_y.sql'], build: 'def' }), alsoSeen(body, NOW), journalProblem(body, NOW), rowProblem(body.evenings, NOW, '3'), needs(body, NOW)]);
  for (const body of [well, { ...well, ok: false, problems: ['secret A is missing'], secrets: { A: false }, journal: null, watched_at: null }]) {
    assert.equal(said({ ...body, spend }), said(body));
    assert.doesNotMatch(said({ ...body, spend }), /765432/);
  }
});

test('no script names the spend, and none writes a whole report out', () => {
  const files = ['scripts', 'scripts/cloudflare'].flatMap(d => fs.readdirSync(path.join(root, d)).filter(f => /\.(?:mjs|sh)$/.test(f)).map(f => path.join(d, f)));
  const readers = files.filter(f => /healthOf|api\/health/.test(fs.readFileSync(path.join(root, f), 'utf8')));
  assert.ok(readers.length >= 5);
  // The word itself, however it is written, but for two places that mean something else: a key's right, and the name of a signal.
  const other = { 'scripts/cloudflare/provision.mjs': 'spend money', 'scripts/needs_you.mjs': "['providers', 'spend']" };
  for (const f of readers) assert.doesNotMatch(fs.readFileSync(path.join(root, f), 'utf8').replace(other[f] ?? /$^/, ''), /\bspend\b|\b(?:console\.\w+|say|Stop)\((?:\s*(?:body|report)\s*[,)]|[^\n]*(?:JSON\.stringify\(\s*(?:body|report)\b|\$\{\s*(?:body|report)\s*\}))/, f);
});
