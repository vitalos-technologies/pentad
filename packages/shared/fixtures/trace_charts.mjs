#!/usr/bin/env node
// Reads the charts off the Owner's mockups into charts.json, so the demo draws his own lines and candles (as
// scripts/trace_equity.mjs does for Today). Run once by hand; the app reads only charts.json. Boxes are image pixels.
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = import.meta.dirname;
const LIME = ([r, g, b]) => r > 150 && g > 200 && b < 140;
const MINT = ([r, g, b]) => g > 150 && g - r > 70 && b > 90;
const CORAL = ([r, g, b]) => r > 180 && r - g > 50 && b > 70;
const PURPLE = ([r, g, b]) => r > 140 && b > 200 && b - g > 40;

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
const page = await browser.newPage();
const images = new Map();
/** The colour of a pixel of a mockup. */
async function pixels(file) {
  if (!images.has(file)) {
    await page.goto(pathToFileURL(path.join(here, '../../../design/mockups', `${file}.png`)).href);
    const { width, data } = await page.evaluate(() => {
      const img = document.images[0];
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
      const g = canvas.getContext('2d');
      g.drawImage(img, 0, 0);
      const { data: raw } = g.getImageData(0, 0, canvas.width, canvas.height);
      let text = '';
      for (let i = 0; i < raw.length; i += 8192) text += String.fromCharCode(...raw.subarray(i, i + 8192));
      return { width: canvas.width, data: window.btoa(text) };
    });
    const bytes = Buffer.from(data, 'base64');
    images.set(file, (x, y) => bytes.subarray((y * width + x) * 4, (y * width + x) * 4 + 3));
  }
  return images.get(file);
}
const range = (a, b) => Array.from({ length: b - a }, (_, k) => a + k);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;

/** A line's height at `n` places from x0 to x1; places where another mark covers it are left out. */
async function line({ file, x: [x0, x1], y: [y0, y1], n, hit }) {
  const at = await pixels(file);
  return range(0, n).map(k => Math.round(x0 + (k / (n - 1)) * (x1 - x0))).map(x => range(y0, y1).filter(y => hit(at(x, y)))).filter(ys => ys.length).map(mean);
}
/** Heights to prices: `y` is worth `to`, and a pixel is worth `per`. */
const worth = (ys, y, to, per) => ys.map(v => (to + (y - v) * per).toFixed(2));
/** Heights to prices from what the first and the last are worth. */
const between = (ys, from, to) => worth(ys, ys.at(-1), to, (to - from) / (ys[0] - ys.at(-1)));
/** A dashed line too faint to trace, from bends read by eye. */
const bends = (points, n) => range(0, n).map(k => {
  const x = points[0][0] + (k / (n - 1)) * (points.at(-1)[0] - points[0][0]);
  const i = Math.max(1, points.findIndex(([px]) => px >= x));
  const [[xa, ya], [xb, yb]] = [points[i - 1], points[i]];
  return ya + ((yb - ya) * (x - xa)) / (xb - xa);
});

const out = {};
out.position_MERI = between([...await line({ file: '04-position', x: [36, 880], y: [470, 680], n: 130, hit: LIME }), 490], 185, 196.02);

{ // 09: price against its 200-day average, 412.60 and 368.39 at the right-hand end
  const top = 382, avg = 460, per = (412.6 - 368.39) / (avg - top);
  out.asset_NOVA = worth([...await line({ file: '09-asset', x: [36, 800], y: [340, 560], n: 130, hit: LIME }), top], top, 412.6, per);
  out.asset_NOVA_average = worth(bends([[34, 551], [120, 543], [285, 522], [560, 490], [819, avg]], out.asset_NOVA.length), avg, 368.39, per);
}
{ // 11: the last price sits 26 pixels under the $420.00 target
  const top = 787;
  out.alert_NOVA = worth([...await line({ file: '11-price-alert', x: [38, 825], y: [775, 930], n: 100, hit: MINT }), top], top, 412.6, (420 - 412.6) / 26);
}
{ // 20: Pentad against buy and hold, both from nothing
  const lime = [...await line({ file: '20-scorecard', x: [34, 800], y: [430, 580], n: 130, hit: LIME }), 441];
  out.score_pentad = between(lime, 100_000, 102_420);
  out.score_benchmark = between(bends([[34, 563], [125, 561], [205, 550], [300, 556], [390, 543], [490, 532], [570, 532], [690, 517], [819, 506]], lime.length), 100_000, 101_100);
}
for (const [name, x, y, hit] of [
  ['Cloud', [165, 386], [555, 632], MINT], ['Energy', [580, 805], [565, 632], CORAL],
  ['LUMA', [392, 538], [818, 882], MINT], ['KITE', [392, 538], [945, 1003], CORAL], ['NOVA', [392, 538], [1065, 1125], MINT], ['VOLT', [392, 538], [1192, 1250], CORAL], ['ORBT', [392, 538], [1310, 1372], MINT],
]) out[`spark_${name}`] = between(await line({ file: '05-discover', x, y, n: 40, hit }), 100, hit === MINT ? 104 : 97);

{ // 10: candles and volume, one per volume bar; the average line; 412.60 and 368.39 where their tags are
  const at = await pixels('10-advanced-chart');
  const Y = 371, LAST = Y + 140, per = (412.6 - 368.39) / 201;
  const kind = ([r, g, b]) => (g - r > 45 && g > 90 && g > b ? 'up' : r - g > 40 && r > 90 && r > b ? 'down' : r > 150 && g > 120 && b > 90 && r - b > 30 ? 'up' : '');
  const bars = [];
  for (const x of range(25, 806)) {
    const seen = [530, 533, 536].map(y => kind(at(x, Y + y)));
    const k = seen.filter(s => s && s === seen[0]).length >= 2 ? seen[0] : '';
    const last = bars.at(-1);
    if (k && last?.k === k && last.b === x - 1) last.b = x; else if (k) bars.push({ a: x, b: x, k });
  }
  const money = y => (412.6 + (LAST - y) * per).toFixed(2);
  out.candles_NOVA = bars.filter(b => b.b - b.a > 4).map(({ a, b }, i, all) => {
    const cols = range(a - 1, b + 2);
    const rows = range(120, 462).filter(y => y < 138 || y > 143).map(y => Y + y);
    const on = y => cols.filter(x => kind(at(x, y))).length;
    const wick = rows.filter(on), body = rows.filter(y => on(y) >= 6);
    const up = body.flatMap(y => cols.map(x => kind(at(x, y)))).reduce((n, k) => n + (k === 'up') - (k === 'down'), 0) >= 0;
    const mid = Math.floor((a + b) / 2);
    const volume = range(Y + 470, Y + 541).filter(y => kind(at(mid, y))).length;
    const latest = i === all.length - 1;
    const [top, bottom] = [latest ? LAST : body[0], body.at(-1)];
    return { o: money(up ? bottom : top), h: money(Math.min(wick[0], top)), l: money(wick.at(-1)), c: money(up ? top : bottom), v: volume * 100_000 };
  });
  out.candles_NOVA_average = worth([...(await line({ file: '10-advanced-chart', x: [38, 780], y: [Y + 330, Y + 472], n: 43, hit: PURPLE })), Y + 341], Y + 341, 368.39, per);
}
await browser.close();
fs.writeFileSync(path.join(here, 'charts.json'), `{\n${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} points, ${JSON.stringify(v[0])} to ${JSON.stringify(v.at(-1))}`).join('\n'));
