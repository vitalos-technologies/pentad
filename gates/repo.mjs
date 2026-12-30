// The repository as the gate rules need it: its gate files, its code, its commits and GitHub.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Gate files are YAML written in its JSON form; lines starting with # are comments. */
export const readGate = file => JSON.parse(fs.readFileSync(file, 'utf8').split('\n').filter(l => !l.trim().startsWith('#')).join('\n'));
export const packageScripts = () => JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts;

/** All the code that could read a threshold, tests of the scripts left out. */
export function allCode() {
  const texts = [];
  const add = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!['node_modules', 'dist', '.wrangler'].includes(e.name) && p !== path.join(root, 'scripts/test')) add(p); }
      else if (/\.(mjs|ts|tsx)$/.test(e.name)) texts.push(fs.readFileSync(p, 'utf8'));
    }
  };
  for (const dir of ['scripts', 'packages', 'services', 'apps']) add(path.join(root, dir));
  return texts.join('\n');
}

export const commitExists = sha => spawnSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: root, stdio: 'ignore' }).status === 0;
export const repo = () => execFileSync('bash', [path.join(root, 'scripts/repo_name.sh')], { encoding: 'utf8' }).trim();
export const commitTime = sha => execFileSync('git', ['show', '-s', '--format=%cI', `${sha}^{commit}`], { cwd: root, encoding: 'utf8' }).trim();
export const comment = id => ask(`issues/comments/${id}`);
export const issue = number => ask(`issues/${number}`);
export async function ask(what) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN, where = `repos/${repo()}/${what}`;
  if (!token) return JSON.parse(execFileSync('gh', ['api', where], { encoding: 'utf8' }));
  const res = await fetch(`https://api.github.com/${where}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'pentad-ci' } });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${what}`);
  return res.json();
}
