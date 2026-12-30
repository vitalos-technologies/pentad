import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARK = '<!-- pentad-agent -->';
const comment = (n, body, author_association = 'OWNER', extra = {}) => ({ id: n, body, author_association, created_at: `2026-12-29T10:${String(n % 60).padStart(2, '0')}:00Z`, user: { login: `user-${author_association.toLowerCase()}`, type: 'User' }, ...extra });

/** Runs a script with a `gh` that answers from `comments`, or fails where `fail` matches the address. */
const run = (script, args, comments, { fail = '^$', env = {}, author = 'MEMBER' } = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inbox-'));
  try {
    fs.writeFileSync(path.join(dir, 'comments.json'), JSON.stringify(comments));
    fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env node
const url = process.argv[3];
if (new RegExp(${JSON.stringify(fail)}).test(url)) { console.error('HTTP 403'); process.exit(1); }
const all = JSON.parse(require('fs').readFileSync(${JSON.stringify(path.join(dir, 'comments.json'))}));
const page = Number(/[?&]page=(\\d+)/.exec(url)?.[1] ?? 1);
if (process.argv.includes('.author_association')) { console.log(${JSON.stringify(author)}); process.exit(0); }
console.log(JSON.stringify(url.includes('/comments') ? all.slice((page - 1) * 100, page * 100) : [{ number: 7, title: 'Needs you: a key', author_association: ${JSON.stringify(author)} }]));
`, { mode: 0o755 });
    return spawnSync('bash', [path.join(scripts, script), ...args], { encoding: 'utf8', timeout: 10_000, env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'acme/app', INBOX_OWNERS: '', ...env } });
  } finally { fs.rmSync(dir, { recursive: true }); }
};

const asked = comment(1, `please ${MARK}`);
for (const [what, comments, code] of [
  ['nothing said', [asked], 0],
  ['the Owner replied', [asked, comment(2, 'done')], 10],
  ['a reply already dealt with', [asked, comment(2, 'done'), comment(3, `thanks ${MARK}`)], 0],
  ["a stranger's marker does not hide the reply", [asked, comment(2, 'done'), comment(3, `x ${MARK}`, 'NONE')], 10],
  ["a contributor's marker does not either", [asked, comment(2, 'done'), comment(3, `x ${MARK}`, 'CONTRIBUTOR')], 10],
  ['what a session wrote from the same account, marked or not, is not one', [asked, comment(2, 'go', 'OWNER', { performed_via_github_app: { slug: 'claude' } })], 0],
  ['the same words by his own hand are', [asked, comment(2, 'go', 'OWNER', { performed_via_github_app: null })], 10],
  ['a marked comment by a session still closes the reply before it', [asked, comment(2, 'done'), comment(3, `thanks ${MARK}`, 'OWNER', { performed_via_github_app: { slug: 'claude' } })], 0],
  ["a stranger's reply is not one", [asked, comment(2, 'done', 'NONE')], 0],
  ['a reply past the first hundred comments', [asked, ...Array.from({ length: 100 }, (_, k) => comment(1, `noise ${k}`, 'NONE')), comment(9, 'done')], 10],
]) test(`inbox: ${what}`, () => {
  const { status, stderr } = run('inbox.sh', [], comments);
  assert.equal(status, code, stderr);
});

for (const fail of ['labels=needs-you', '/comments']) test(`inbox: a failure reading ${fail} is an error, never "nothing pending"`, () => {
  assert.ok(![0, 10].includes(run('inbox.sh', [], [asked], { fail }).status));
});
test('a reply written through an app is not counted, and that is said, without its words', () => {
  const app = { performed_via_github_app: { slug: 'claude' } }, through = comment(2, 'yes, the private thing', 'OWNER', app);
  const { status, stdout, stderr } = run('inbox.sh', [], [asked, through]);
  assert.deepEqual([status, stdout], [0, 'waiting  #7  Needs you: a key\n']);
  assert.equal(stderr, "#7: comment 2 on this issue was written through an app, so it does not count as the Owner's reply. If it is his, ask him to type it on github.com himself\n");
  // Nothing is said of an agent's marked comment, of a stranger's, or once an agent has answered.
  for (const more of [[comment(2, `x ${MARK}`, 'OWNER', app)], [comment(2, 'yes', 'NONE', app)], [through, comment(3, `please type it ${MARK}`, 'OWNER', app)]]) assert.equal(run('inbox.sh', [], [asked, ...more]).stderr, '');
  assert.match(run('wait_for_reply.sh', ['7'], [asked, through, comment(3, 'done')]).stdout, /comment id, author, time: 3\t/);
});
test('waiting: a failure stops with an error, and a reply is printed', () => {
  assert.ok(![0, null].includes(run('wait_for_reply.sh', ['7'], [asked], { fail: 'comments' }).status));
  assert.match(run('wait_for_reply.sh', ['7'], [asked, comment(2, 'done'), comment(3, MARK, 'NONE')]).stdout, /comment id, author, time: 2\t/);
});
test('INBOX_OWNERS narrows who may reply', () => {
  const said = [asked, comment(2, 'done')];
  assert.equal(run('inbox.sh', [], said, { env: { INBOX_OWNERS: 'someone-else' } }).status, 0);
  assert.equal(run('inbox.sh', [], said, { env: { INBOX_OWNERS: 'x user-owner' } }).status, 10);
});
test("a stranger's issue is not in the inbox and is never waited on", () => {
  const said = [asked, comment(2, 'done')];
  const { status, stdout } = run('inbox.sh', [], said, { author: 'NONE' });
  assert.deepEqual([status, stdout], [0, '']);
  assert.equal(run('wait_for_reply.sh', ['7'], said, { author: 'CONTRIBUTOR' }).status, 2);
});
