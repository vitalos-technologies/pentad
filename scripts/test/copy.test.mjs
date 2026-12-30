import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bannedIn, plain } from '../copy_rules.mjs';

const banned = ["can't lose", 'risk-free', 'will rise', 'certain', 'guaranteed'], allowed = ['A fill is not guaranteed.'];
const found = text => bannedIn(plain(text), banned, allowed).map(h => `${h.word}:${h.line}`);
for (const [text, want] of [
  ["You can't lose", "can't lose:1"], ['You can\u2019t lose', "can't lose:1"], ['You can&rsquo;t lose', "can't lose:1"], ["'You can\\u2019t lose'", "can't lose:1"],
  ['risk\u2011free', 'risk-free:1'], ['risk&#8209;free', 'risk-free:1'], ['risk-\n  free', 'risk-free:1'], ['cer\u00adtain', 'certain:1'],
  ['will\u00a0rise', 'will rise:1'], ['one\nit WILL\n  rise', 'will rise:2'], ['// it will\n// rise', 'will rise:1'], ['/* it will\n * rise', 'will rise:1'],
  ["'it will ' +\n  'rise'", 'will rise:1'], ['will <b>rise</b>', 'will rise:1'], ['A fill is guaranteed.', 'guaranteed:1'],
]) test(`caught: ${JSON.stringify(text)}`, () => assert.deepEqual(found(text), [want]));
for (const text of ['A fill is not guaranteed.', 'A fill is not\nguaranteed.', 'uncertain, certainty', 'It will. Rise early.', 'asterisk free']) test(`left alone: ${JSON.stringify(text)}`, () => assert.deepEqual(found(text), []));

const lint = files => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'copy-'));
  try {
    for (const [f, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); }
    return spawnSync(process.execPath, [path.join(path.dirname(fileURLToPath(import.meta.url)), '../lint_copy.mjs'), dir], { encoding: 'utf8' });
  } finally { fs.rmSync(dir, { recursive: true }); }
};
for (const f of ['packages/core/src/risk.ts', 'packages/shared/demo.ts', 'services/worker/src/routes/x.ts', 'apps/web/src/a.tsx']) test(`${f} is read`, () => {
  const { status, stderr } = lint({ [f]: "export const a = 1;\nexport const why = 'It is risk\u2011free';\n" });
  assert.equal(status, 1);
  assert.ok(stderr.includes(`${f}:2: banned "risk-free"`), stderr);
});
test('nothing to read is a failure', () => assert.equal(lint({ 'README.md': 'x' }).status, 1));
