#!/usr/bin/env node
// Reads the line charts off the Owner's mockups into charts.json, so the demo draws his own lines (as
// scripts/trace_equity.mjs does for Today). Run once by hand; the app reads only charts.json.
// Boxes are image pixels. Each line is worth `values[0]` where it starts and `values[1]` at its last point.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const here = import.meta.dirname;
const LIME = ([r, g, b]) => r > 150 && g > 200 && b < 140;
const CHARTS = {
  position_MERI: { file: '04-position', x: [36, 880], y: [470, 680], end: [896, 490], values: [185, 196.02], hit: LIME },
};

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
const page = await browser.newPage();
const out = {};
for (const [name, c] of Object.entries(CHARTS)) {
  await page.goto(pathToFileURL(path.join(here, '../../../design/mockups', `${c.file}.png`)).href);
  const { data, width } = await page.evaluate(([y0, y1]) => {
    const img = document.images[0];
    const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
    const g = canvas.getContext('2d');
    g.drawImage(img, 0, 0);
    return { width: canvas.width, data: [...g.getImageData(0, y0, canvas.width, y1 - y0).data] };
  }, c.y);
  const ys = [];
  for (let k = 0; k < 130; k++) {
    const x = Math.round(c.x[0] + (k / 130) * (c.x[1] - c.x[0]));
    const on = [];
    for (let y = 0; y < c.y[1] - c.y[0]; y++) if (c.hit(data.slice((y * width + x) * 4, (y * width + x) * 4 + 3))) on.push(y);
    if (on.length) ys.push(c.y[0] + on.reduce((a, b) => a + b, 0) / on.length);
  }
  ys.push(c.end[1]);
  const [from, to] = c.values;
  out[name] = ys.map(y => (from + ((ys[0] - y) / (ys[0] - c.end[1])) * (to - from)).toFixed(2));
}
await browser.close();
fs.writeFileSync(path.join(here, 'charts.json'), `{\n${Object.entries(out).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length} points, ${v[0]} to ${v.at(-1)}`).join('\n'));
