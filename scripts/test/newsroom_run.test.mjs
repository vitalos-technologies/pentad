// What the public log of a newsroom trial may say (scripts/newsroom_run.mjs, INT-079).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { TRIAL, privately } from '../newsroom_run.mjs';

/** A run that prints, writes its answers to the file it is given, and ends as `code` says. */
function tryRun(code, certificate = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'newsroom-test-')), at = f => path.join(dir, f);
  try {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', at('key'), '-out', at('pem'), '-subj', '/CN=test', '-days', '2'], { stdio: 'ignore' });
    fs.writeFileSync(at('run.mjs'), `import fs from 'node:fs'; console.log('== an article\\nspent $0.3100 of at most $0.50'); fs.writeFileSync(process.argv.at(-1), '{"details":["a draft that got through"]}'); ${code}`);
    const got = privately(['node', at('run.mjs')], { certificates: [at(certificate ? 'pem' : 'none')], sealed: at('cms') });
    return { ...got, opened: fs.existsSync(at('cms')) ? JSON.parse(execFileSync('openssl', ['cms', '-decrypt', '-binary', '-inform', 'DER', '-in', at('cms'), '-recip', at('pem'), '-inkey', at('key')], { encoding: 'utf8' })) : null };
  } finally { fs.rmSync(dir, { recursive: true }); }
}

test('a green trial is printed, and its answers are encrypted all the same', () => {
  const { status, say, opened } = tryRun('');
  assert.deepEqual([status, say], [0, '== an article\nspent $0.3100 of at most $0.50\ngreen. The answers are in the encrypted file of this run.\n']);
  assert.deepEqual(opened.answers.details, ['a draft that got through']);
});
test('one without the second set is no green one', () => {
  const { status, say } = tryRun("console.log('second set: not there yet')");
  assert.equal(status, 0);
  assert.match(say, /\ngreen as a rehearsal only, and red for switching on\. The answers/);
});
test('a red one says what it cost and nothing of why; the key opens all of it', () => {
  const { status, say, opened } = tryRun("console.error('the editors let 3 through'); process.exit(1)");
  assert.deepEqual([status, say], [1, 'red.\nspent $0.3100 of at most $0.50\nThe answers are in the encrypted file of this run.\n']);
  assert.match(opened.stderr, /let 3 through/);
  assert.match(tryRun('process.exit(1)', false).say, /could not be encrypted, so they are not kept/);
});
test('one that waits says for what, and the command is the trial with the real models', () => {
  assert.match(tryRun("console.error('waiting: the evening run comes first. Start it after midnight UTC'); process.exit(1)").say, /^waiting: the evening run comes first\. Start it after midnight UTC\n/);
  assert.deepEqual([TRIAL.at(-1), fs.existsSync(new URL(`../../${TRIAL[1]}`, import.meta.url))], ['live', true]);
});
