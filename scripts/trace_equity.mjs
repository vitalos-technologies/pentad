#!/usr/bin/env node
// Reads the two equity lines off the Owner's Today mockup and writes them to packages/shared/fixtures/demo.json, so the
// demo chart is the mockup's own line and not an invented one. Run once by hand; the fixture is what everything reads.
// The lime line is traced from its pixels. The dashed grey line is too faint to trace, so its bends were read by eye.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixture = path.join(root, 'packages/shared/fixtures/demo.json');
const X0 = 34, X1 = 814, STEP = 6;
const BENCH = [[34, 521.5], [110, 521], [205, 511], [310, 516], [390, 504], [480, 492], [575, 492], [690, 477], [814, 468]];

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
const page = await browser.newPage();
await page.goto(pathToFileURL(path.join(root, 'design/mockups/01-today.png')).href);
const lime = await page.evaluate(({ X0, X1, STEP }) => {
  const img = document.images[0];
  const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
  const g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const { data } = g.getImageData(0, 0, c.width, c.height);
  const out = [];
  for (let x = X0; x <= X1; x += STEP) {
    const ys = [];
    for (let y = 395; y < 585; y++) {
      const i = (y * c.width + x) * 4;
      if (data[i] > 150 && data[i + 1] > 200 && data[i + 2] < 140) ys.push(y);
    }
    out.push(ys.reduce((a, b) => a + b, 0) / ys.length);
  }
  return out;
}, { X0, X1, STEP });
await browser.close();

const d = JSON.parse(fs.readFileSync(fixture, 'utf8'));
const start = d.portfolio.value / (1 + d.portfolio.since_start_pct / 100);
const endPct = (a, end) => a.map(v => Math.round(start * (1 + (v * end) / 100)));
const rise = ys => ys.map(y => (ys[0] - y) / (ys[0] - ys[ys.length - 1])); // 0 at the start, 1 at the end
const benchY = lime.map((_, k) => {
  const x = X0 + k * STEP;
  const n = Math.max(1, BENCH.findIndex(([bx]) => bx >= x));
  const [[xa, ya], [xb, yb]] = [BENCH[n - 1], BENCH[n]];
  return ya + ((yb - ya) * (x - xa)) / (xb - xa);
});
const line = `  "equity": {\n    "pentad": ${JSON.stringify(endPct(rise(lime), d.portfolio.since_start_pct))},\n    "benchmark": ${JSON.stringify(endPct(rise(benchY), d.portfolio.benchmark_pct))}\n  },\n`;
const text = fs.readFileSync(fixture, 'utf8').replace(/ {2}"equity": \{[\s\S]*?\n {2}\},\n/, '');
fs.writeFileSync(fixture, text.replace('  "run": {\n', line + '  "run": {\n'));
console.log(`wrote ${lime.length} points`);
