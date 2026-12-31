// Draws what somebody else marks: matches that count and rows with a name's word that don't, mixed, from days the rules were not written on (INT-021).
// The marker sees an address, a site and a name; never the rules, the confidence or which kind a line is. The key stays in a file of its own.
//   node scripts/intel/sample.mjs <lines from rows.mjs> <out folder> <odd|even|all days> [counted=460] [others=300] [seed=1] [marked before: a key.jsonl, ...]
import fs from 'node:fs';
import path from 'node:path';
import { matchRow } from '../../packages/core/src/intel/match.ts';
import { titleKey } from '../../packages/core/src/intel/stories.ts';
import { addPhrase, findAll, lineOf, plain } from '../../packages/core/src/intel/text.ts';

const root = path.resolve(import.meta.dirname, '../..');
const [from, to, which, counted = '460', others = '300', seed = '1', ...before] = process.argv.slice(2);
if (!['odd', 'even', 'all'].includes(which)) { console.error('usage: sample.mjs <lines> <out> <odd|even|all> [counted] [others] [seed] [key.jsonl ...]'); process.exit(1); }
const MOST_A_NAME = 8;
const entities = JSON.parse(fs.readFileSync(path.join(root, 'config/entities.json'), 'utf8'));
let x = Number(seed) >>> 0;
const random = () => { x = (x + 0x6d2b79f5) >>> 0; let t = Math.imul(x ^ (x >>> 15), x | 1); t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const shuffled = all => { for (let i = all.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [all[i], all[j]] = [all[j], all[i]]; } return all; };

// A name's words, in any capitals: far more than the matcher looks at, so that what it overlooks can be found.
const words = new Map();
for (const n of entities.names) for (const w of new Set([...n.names, ...n.unclear, ...n.former, ...n.legal, ...n.products, ...n.subsidiaries].map(w => w.toLowerCase()))) if (w.length > 1) addPhrase(words, w, n.symbol);

const seen = new Set(before.flatMap(f => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map(l => { const k = JSON.parse(l); return `${k.symbol} ${k.title_key}`; })));
const groups = { counts: [], aside: [], none: [] }, days = new Map();
let rows = 0;
for (const file of fs.readdirSync(from).filter(f => /^\d{8}\.jsonl$/.test(f) && (which === 'all' || (Number(f.slice(6, 8)) % 2 === 1) === (which === 'odd')))) {
  const names = new Set();
  days.set(file.slice(0, 8), names);
  for (const line of fs.readFileSync(path.join(from, file), 'utf8').split('\n')) {
    if (line === '') continue;
    const row = JSON.parse(line), got = matchRow(row, entities), found = new Map(got.map(m => [m.symbol, m.state]));
    rows++;
    for (const { phrase } of findAll(lineOf(plain(row.title)), words)) if (!found.has(phrase.of)) found.set(phrase.of, 'none');
    if (found.size === 0) continue;
    const title_key = titleKey(row.title);
    for (const [symbol, state] of found) { if (state === 'counts') names.add(symbol); groups[state].push({ symbol, title_key, url: row.url, site: row.site, state }); }
  }
}
/** One of each headline, at most eight of a name. */
const draw = (group, n) => {
  const per = new Map(), out = [];
  for (const g of shuffled([...group])) {
    const key = `${g.symbol} ${g.title_key}`;
    if (out.length === n) break;
    if (seen.has(key) || (per.get(g.symbol) ?? 0) >= MOST_A_NAME) continue;
    seen.add(key); per.set(g.symbol, (per.get(g.symbol) ?? 0) + 1); out.push(g);
  }
  return out;
};
const half = Math.floor(Number(others) / 2);
const lines = shuffled([...draw(groups.counts, Number(counted)), ...draw(groups.aside, half), ...draw(groups.none, Number(others) - half)]).map((g, i) => ({ n: i + 1, ...g }));
const nameOf = new Map(entities.names.map(n => [n.symbol, n.name]));
fs.mkdirSync(to, { recursive: true });
fs.writeFileSync(path.join(to, 'to-mark.tsv'), ['n\tname\tsite\turl', ...lines.map(l => `${l.n}\t${nameOf.get(l.symbol)}${l.symbol.includes('/') ? ' (the coin)' : ''}\t${l.site}\t${l.url}`)].join('\n') + '\n');
fs.writeFileSync(path.join(to, 'key.jsonl'), lines.map(l => JSON.stringify({ n: l.n, symbol: l.symbol, state: l.state, title_key: l.title_key }) + '\n').join(''));
const a_day = [...days.values()].map(d => d.size).sort((a, b) => a - b);
const about = { days: days.size, rows, counts: groups.counts.length, aside: groups.aside.length, none: groups.none.length, names_a_day: a_day[Math.floor(a_day.length / 2)], names: new Set([...days.values()].flatMap(d => [...d])).size };
fs.writeFileSync(path.join(to, 'about.json'), JSON.stringify(about) + '\n');
console.log(about, `${lines.length} lines to mark`);
