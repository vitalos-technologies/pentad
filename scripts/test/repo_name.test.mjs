// The inbox scripts stopped with a 403 in cloud sessions because they asked GraphQL for the repository's name.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const scripts = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const nameFor = (remote, env = {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-name-'));
  try {
    execFileSync('git', ['init', '-q', dir]);
    execFileSync('git', ['-C', dir, 'remote', 'add', 'origin', remote]);
    fs.copyFileSync(path.join(scripts, 'repo_name.sh'), path.join(dir, 'repo_name.sh'));
    return execFileSync('bash', [path.join(dir, 'repo_name.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH, HOME: dir, ...env } }).trim();
  } finally { fs.rmSync(dir, { recursive: true }); }
};

for (const remote of ['https://github.com/acme/app', 'https://github.com/acme/app.git', 'https://github.com/acme/app/', 'git@github.com:acme/app.git', 'ssh://git@github.com/acme/app.git', 'http://user@127.0.0.1:4000/git/acme/app']) {
  test(`reads owner/name from ${remote}`, () => assert.equal(nameFor(remote), 'acme/app'));
}
test('GITHUB_REPOSITORY wins', () => assert.equal(nameFor('https://github.com/acme/app', { GITHUB_REPOSITORY: 'other/repo' }), 'other/repo'));
test('a remote with no owner is refused', () => assert.throws(() => nameFor('app')));
test('no script asks gh for the repository through GraphQL', () => {
  for (const f of fs.readdirSync(scripts).filter(f => f.endsWith('.sh'))) assert.doesNotMatch(fs.readFileSync(path.join(scripts, f), 'utf8'), /\$\(gh repo view/, f);
});
