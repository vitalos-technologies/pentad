// The marks against the key: how many of the matches that count are right, and what share of the stories about a name was found (INT-021).
// A mark file has lines "<n><tab>yes|no|can't tell". With two markers a line counts where they agree; how often they do is printed.
//   node scripts/intel/score.mjs <folder from sample.mjs> [--write <YYYY-MM-DD>] <marks.tsv> [marks.tsv]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2), at = args.indexOf('--write'), day = at < 0 ? null : args.splice(at, 2)[1], [dir, ...files] = args;
if (dir === undefined || files.length === 0 || (day !== null && !/^\d{4}-\d\d-\d\d$/.test(day ?? ''))) { console.error('usage: score.mjs <folder> [--write <YYYY-MM-DD>] <marks.tsv> [marks.tsv]'); process.exit(1); }
const key = fs.readFileSync(path.join(dir, 'key.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)), about = JSON.parse(fs.readFileSync(path.join(dir, 'about.json'), 'utf8'));
const marks = files.map(f => new Map(fs.readFileSync(f, 'utf8').split('\n').map(l => l.trim().split(/\t|,/)).filter(c => /^\d+$/.test(c[0])).map(c => [Number(c[0]), (c[1] ?? '').trim().toLowerCase()])));
for (const [i, m] of marks.entries()) { const missing = key.filter(k => !['yes', 'no', "can't tell"].includes(m.get(k.n))); if (missing.length) { console.error(`${files[i]}: ${missing.length} lines without a mark, the first is ${missing[0].n}`); process.exit(1); } }
const markOf = n => { const all = marks.map(m => m.get(n)); return all.every(a => a === all[0]) ? all[0] : "can't tell"; };

/** Wilson's 95% interval of a share. */
const interval = (k, n) => { const z = 1.96, p = k / n, mid = p + z * z / (2 * n), wide = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)), all = 1 + z * z / n; return [(mid - wide) / all, (mid + wide) / all].map(v => Math.round(1000 * v) / 10); };
const share = state => { const own = key.filter(k => k.state === state).map(k => markOf(k.n)), yes = own.filter(m => m === 'yes').length, no = own.filter(m => m === 'no').length; return { yes, no, open: own.length - yes - no, p: yes / (yes + no) }; };
const pct = v => Math.round(1000 * v) / 10;
const [c, a, n] = ['counts', 'aside', 'none'].map(share);
// Each group stands for all its rows of those days: the found against the found and the overlooked.
const hit = c.p * about.counts, missed = a.p * about.aside + n.p * about.none, recall = hit / (hit + missed);
console.log(`right: ${c.yes} of ${c.yes + c.no} = ${pct(c.p)}% (95%: ${interval(c.yes, c.yes + c.no).join(' to ')}%), ${c.open} left open`);
console.log(`set aside, about the name after all: ${a.yes} of ${a.yes + a.no}; with a name's word but no match: ${n.yes} of ${n.yes + n.no}`);
console.log(`found: ${pct(recall)}% of the stories about a name`);
if (marks.length === 2) console.log(`the two agree on ${pct(key.filter(k => marks[0].get(k.n) === marks[1].get(k.n)).length / key.length)}% of the lines`);
for (const [i, m] of marks.entries()) { const own = key.filter(k => k.state === 'counts').map(k => m.get(k.n)), y = own.filter(v => v === 'yes').length, o = own.filter(v => v === 'no').length; console.log(`${path.basename(files[i])} alone: ${pct(y / (y + o))}% of ${y + o}`); }
const wrong = new Map();
for (const k of key) if (k.state === 'counts' && markOf(k.n) === 'no') wrong.set(k.symbol, [...(wrong.get(k.symbol) ?? []), k.n]);
console.log('wrong:', [...wrong].sort((x, y) => y[1].length - x[1].length).map(([s, l]) => `${s} ${l.join(' ')}`).join(', '));
console.log(`names a day (the middle one of ${about.days} days): ${about.names_a_day}; in all: ${about.names}`);
if (day !== null) {
  const out = { _about: 'How well the matcher does (INT-021): marked by somebody who did not write the rules, on days the rules were not written on. scripts/intel measures it.', precision_pct: pct(c.p), precision_95: interval(c.yes, c.yes + c.no), recall_pct: pct(recall), sample: c.yes + c.no, sample_not_counted: a.yes + a.no + n.yes + n.no, names_a_day: about.names_a_day, names: about.names, marked_on: day };
  fs.writeFileSync(path.resolve(import.meta.dirname, '../../config/intel-matching.json'), JSON.stringify(out, null, 2) + '\n');
}
