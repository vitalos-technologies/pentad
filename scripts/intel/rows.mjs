// GDELT's files (GKG 2.1, English, <time>.gkg.csv.zip from https://data.gdeltproject.org/gdeltv2/) as one JSON line a row, for measuring the matcher
// (docs/36-intelligence.md section 3, INT-021). The lines hold headlines: they stay in a folder outside the repository.
//   node scripts/intel/rows.mjs <folder with the zips> <folder for the lines>
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [from, to] = process.argv.slice(2);
if (from === undefined || to === undefined) { console.error('usage: rows.mjs <zips> <lines>'); process.exit(1); }
const repo = path.resolve(import.meta.dirname, '../..');
if (!path.relative(repo, path.resolve(to)).startsWith('..')) { console.error('The lines hold headlines: choose a folder outside the repository.'); process.exit(1); }
fs.mkdirSync(to, { recursive: true });
const days = new Map();
for (const file of fs.readdirSync(from).filter(f => /^\d{14}\.gkg\.csv\.zip$/.test(f)).sort()) {
  const zip = fs.readFileSync(path.join(from, file)), start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28), directory = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  const lines = zlib.inflateRawSync(zip.subarray(start, start + (zip.readUInt32LE(18) || zip.readUInt32LE(directory + 20)))).toString('utf8').split('\n');
  const rows = lines.map(l => l.split('\t')).filter(c => c.length > 26).map(c => ({
    file: file.slice(0, 14), id: c[0], site: c[3], url: c[4], title: /<PAGE_TITLE>(.*?)<\/PAGE_TITLE>/.exec(c[26])?.[1] ?? '',
    organisations: c[13].split(';').filter(Boolean), themes: c[7].split(';').filter(Boolean),
  }));
  const day = file.slice(0, 8);
  fs.writeFileSync(path.join(to, `${day}.jsonl`), rows.map(r => JSON.stringify(r) + '\n').join(''), { flag: days.has(day) ? 'a' : 'w' });
  days.set(day, (days.get(day) ?? 0) + rows.length);
}
for (const [day, n] of days) console.log(day, n);
