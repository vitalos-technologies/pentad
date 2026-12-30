// Every value here is made up and put together at run time, so that this file does not trip the scan itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { givesAway } from '../secret_rules.mjs';

const forty = 'aB3dE5'.repeat(7).slice(0, 40), short = 'aB3dE5fG7hJ9kL', at = '@';
for (const line of [
  `ALPACA_SECRET_KEY=${forty}`, `ALPACA_SECRET_KEY="${forty}"`, `"ALPACA_SECRET_KEY": "${forty}"`, `{ "apiKey" : '${short}' }`,
  `const alpacaSecret = '${short}';`, `let finnhub_token: string = "${short}"`, `export CLOUDFLARE_API_TOKEN=${forty}`, `password: "${short}"`,
  `sk-ant-${forty}`, `cfast_${forty}aB3dE5fG`, `Authorization: Bearer ${forty}`, `PK${'A1'.repeat(9)}`,
  `PK${'A1'.repeat(12)}`, `CG-${forty.slice(0, 24)}`, `eyJ${short}.${short}.${short}`, `https://user:${short}${at}db.example.com/x`,
  `CLOUDFLARE_ACCOUNT_ID=${'0a1b'.repeat(8)}`, `CLOUDFLARE_ACCOUNT_ID: "${'0a1b'.repeat(8)}"`, `LIVE_UNLOCK=${short}`, `LIVE_UNLOCK: '${short}'`,
  `https://${'ac' + 'me'}.cloudflareaccess.com/cdn-cgi`, `setSecret("ALPACA_SECRET_KEY", "${short}")`, `put('FINNHUB_API_KEY','${short}')`,
  `write to someone${at}gmail.com`, `OWNER_EMAIL=first.last${at}company.co.uk`,
]) test(`caught: ${line.slice(0, 26)}...`, () => assert.ok(givesAway(line)));

for (const line of [
  'ALPACA_SECRET_KEY=                    # paper key', 'ALPACA_SECRET_KEY: ${{ secrets.ALPACA_SECRET_KEY }}', "secrets: ['ALPACA_KEY_ID', 'ALPACA_SECRET_KEY']",
  'CLOUDFLARE_ACCOUNT_ID: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}', 'LIVE_UNLOCK=      # Phase 10 only', 'https://team.cloudflareaccess.com', 'https://<team>.cloudflareaccess.com', "setSecret('ALPACA_KEY_ID', value)", 'http://localhost:8787/a@b',
  'const token = request.headers.get("cf-access-jwt-assertion");', 'secret: "your-key-goes-here"', `owner${at}example.invalid`, `noreply${at}anthropic.com`, `git${at}github.com:acme/app.git`, `actions/checkout${at}v7.0.1`,
]) test(`left alone: ${line.slice(0, 40)}`, () => assert.equal(givesAway(line), null));

/** Scans a new repository that holds `files`, after `change` has had its way with it. */
const scan = (files, change = () => {}) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secrets-'));
  const git = (...args) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', `user.email=t${at}example.invalid`, '-c', 'commit.gpgsign=false', ...args]);
  const write = f => { for (const [name, text] of Object.entries(f)) fs.writeFileSync(path.join(dir, name), text); };
  try {
    git('init', '-q');
    write(files);
    git('add', '-A'); git('commit', '-qm', 'one');
    change({ dir, git, write });
    const script = path.join(path.dirname(fileURLToPath(import.meta.url)), '../lint_secrets.mjs');
    return spawnSync(process.execPath, [script, dir], { encoding: 'utf8' });
  } finally { fs.rmSync(dir, { recursive: true }); }
};
const LINE = `ALPACA_SECRET_KEY=${forty}\n`;
test('an ignored .env.local may hold secrets', () => assert.equal(scan({ '.gitignore': '.env.*\n', '.env.local': LINE }).status, 0));
test('the same file, not ignored, fails', () => assert.equal(scan({ 'a.txt': 'x' }, ({ write }) => write({ '.env.local': LINE })).status, 1));
test('a file not yet added is scanned', () => assert.equal(scan({ 'a.txt': 'x' }, ({ write }) => write({ 'b.txt': LINE })).status, 1));
test('a secret removed later is still found, and its value is not printed', () => {
  const { status, stderr } = scan({ 'a.txt': LINE }, ({ write, git }) => { write({ 'a.txt': 'x' }); git('commit', '-qam', 'two'); });
  assert.equal(status, 1);
  assert.match(stderr, /commit \w+, a\.txt/);
  assert.ok(!stderr.includes(forty));
});
test('a secret that only ever lived in a merge is found', () => {
  const { status } = scan({ 'a.txt': 'x' }, ({ write, git }) => {
    git('checkout', '-qb', 'side'); write({ 'b.txt': 'b' }); git('add', '-A'); git('commit', '-qm', 'side');
    git('checkout', '-q', '-'); write({ 'c.txt': 'c' }); git('add', '-A'); git('commit', '-qm', 'main');
    git('merge', '-q', '--no-commit', 'side'); write({ 'a.txt': LINE }); git('add', '-A'); git('commit', '-qm', 'merge');
    write({ 'a.txt': 'x' }); git('commit', '-qam', 'gone');
  });
  assert.equal(status, 1);
});

test('a secret in a commit message is found, and not printed', () => {
  const { status, stderr } = scan({ 'a.txt': 'x' }, ({ git }) => git('commit', '-q', '--allow-empty', '-m', 'two', '-m', LINE));
  assert.equal(status, 1);
  assert.match(stderr, /commit \w+, its message/);
  assert.ok(!stderr.includes(forty));
});
for (const who of ['GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_EMAIL']) test(`a personal address in ${who} is found`, () => {
  const { status, stderr } = scan({ 'a.txt': 'x' }, ({ dir }) => execFileSync('git', ['-C', dir, '-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'two'], { env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_COMMITTER_NAME: 't', GIT_AUTHOR_EMAIL: `t${at}example.invalid`, GIT_COMMITTER_EMAIL: `t${at}example.invalid`, [who]: `someone${at}gmail.com` } }));
  assert.equal(status, 1);
  assert.match(stderr, /its author or committer: looks like a email address/);
});

test('a long line is read whole, wherever it is cut', () => {
  // Pieces are 4,000 long and begin every 3,000, so 10,000 crosses each kind of cut.
  const secret = `ALPACA_SECRET_KEY=${forty}`, token = `eyJ${'aB3'.repeat(30)}.${'aB3'.repeat(150)}.${short}`, length = 10_000;
  for (const what of [secret, token]) for (const from of [0, 2990, 3000, 3500, 3990, 4000, 8990, length]) assert.ok(givesAway(`${'x '.repeat(from / 2)}${what} ${' y'.repeat((length - from) / 2)}`), `${from}`);
  for (const text of ['a', 'token', 'x.', '://', 'secret=']) assert.equal(givesAway(text.repeat(length / text.length)), null, text);
});
test('ten times the line takes about ten times as long, and not a hundred', () => {
  const time = length => { const line = 'token'.repeat(length / 5), began = process.cpuUsage(); givesAway(line); const { user } = process.cpuUsage(began); return user; };
  time(20_000); // warm
  assert.ok(time(200_000) < 40 * Math.max(time(20_000), 1000));
});

test('the hook: a push with something like a key in any new commit reaches nobody, and one without goes through', () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), 'push-')), dir = path.join(top, 'here'), there = path.join(top, 'there.git'), repo = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const git = (...args) => spawnSync('git', ['-C', dir, '-c', 'user.name=t', '-c', `user.email=t${at}example.invalid`, '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
  const write = (name, text) => fs.writeFileSync(path.join(dir, name), text), commit = m => { git('add', '-A'); git('commit', '-qm', m); };
  const isThere = branch => spawnSync('git', ['-C', there, 'rev-parse', '-q', '--verify', branch]).status === 0;
  try {
    execFileSync('git', ['init', '-q', '--bare', there]); fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true }); execFileSync('git', ['init', '-q', '-b', 'main', dir]);
    fs.cpSync(path.join(repo, '.githooks'), path.join(dir, '.githooks'), { recursive: true });
    for (const f of ['lint_secrets.mjs', 'secret_rules.mjs']) fs.copyFileSync(path.join(repo, 'scripts', f), path.join(dir, 'scripts', f));
    // Whoever ran the first `make setup` of this kind has the setting: it has to go.
    git('config', 'core.hooksPath', '.githooks'); git('remote', 'add', 'origin', there); fs.copyFileSync(path.join(repo, 'Makefile'), path.join(dir, 'Makefile'));
    execFileSync('make', ['-C', dir, 'hook'], { env: { ...process.env, MAKEFLAGS: '' }, stdio: 'pipe' });
    assert.equal(git('config', 'core.hooksPath').status, 1);
    write('a.txt', 'x'); commit('one');
    const well = git('push', '-q', 'origin', 'main');
    assert.deepEqual([well.status, isThere('main')], [0, true], well.stderr);
    // Taken out again in a later commit: it would be public all the same.
    git('checkout', '-qb', 'work'); write('a.txt', LINE); commit('two'); write('a.txt', 'x'); commit('three');
    const no = git('push', '-q', 'origin', 'work');
    assert.deepEqual([no.status === 0, isThere('work')], [false, false]);
    assert.match(no.stderr, /Nothing was pushed/); assert.ok(!no.stderr.includes(forty));
    // A file of secrets by its name alone.
    git('checkout', '-q', 'main'); git('checkout', '-qb', 'env'); write('.env.local', 'x'); commit('four');
    assert.notEqual(git('push', '-q', 'origin', 'env').status, 0);
    // What lies on another branch here, and isn't pushed, stops nothing.
    git('checkout', '-q', 'main'); write('b.txt', 'y'); commit('five');
    assert.equal(git('push', '-q', 'origin', 'main').status, 0);
    // A clone that holds only the newest commit, as a new session's can be: a clean push goes through, and a key does not.
    const few = path.join(top, 'few'), inFew = (...args) => git('-C', few, ...args), save = text => { fs.writeFileSync(path.join(few, 'a.txt'), text); inFew('add', '-A'); inFew('commit', '-qm', 'more'); };
    execFileSync('git', ['clone', '-q', '--depth', '1', '-b', 'main', `file://${there}`, few], { stdio: 'pipe' });
    execFileSync('make', ['-C', few, 'hook'], { env: { ...process.env, MAKEFLAGS: '' }, stdio: 'pipe' });
    save('z'); const short = inFew('push', '-q', 'origin', 'HEAD:short');
    assert.deepEqual([inFew('rev-parse', '--is-shallow-repository').stdout.trim(), short.status, isThere('short')], ['true', 0, true], short.stderr);
    // The scan of the whole history, CI's, says of such a clone that it isn't all there.
    const whole = spawnSync(process.execPath, [path.join(few, 'scripts/lint_secrets.mjs')], { encoding: 'utf8' });
    assert.equal(whole.status, 1); assert.match(whole.stderr, /the history is not all here/);
    save(LINE); assert.notEqual(inFew('push', '-q', 'origin', 'HEAD:short2').status, 0); assert.equal(isThere('short2'), false);
    // A stranger's branch brings hooks of its own. Checking it out to read it runs none of them, and ours stays in place.
    git('checkout', '-qb', 'stranger'); const ran = path.join(top, 'ran');
    for (const h of ['post-checkout', 'pre-push']) fs.writeFileSync(path.join(dir, '.githooks', h), `#!/bin/sh\necho ran > '${ran}'\n`, { mode: 0o755 });
    commit('six'); git('checkout', '-q', 'main'); git('checkout', '-q', 'stranger');
    write('a.txt', LINE); commit('seven');
    assert.notEqual(git('push', '-q', 'origin', 'stranger').status, 0);
    assert.deepEqual([fs.existsSync(ran), isThere('stranger')], [false, false]);
    // A branch from before the scan could do this says so, and doesn't speak of a key.
    git('checkout', '-q', 'main'); git('checkout', '-qb', 'older'); write('scripts/lint_secrets.mjs', 'process.exit(0);\n'); commit('eight');
    const old = git('push', '-q', 'origin', 'older');
    assert.deepEqual([old.status === 0, isThere('older')], [false, false]); assert.match(old.stderr, /Bring in main first/);
  } finally { fs.rmSync(top, { recursive: true }); }
});
test('make setup puts the hook in place', () => assert.match(fs.readFileSync(new URL('../../Makefile', import.meta.url), 'utf8'), /\nsetup:.*\n\tpnpm install --frozen-lockfile\n\t@\$\(MAKE\) --no-print-directory hook\n/));
