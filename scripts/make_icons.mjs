#!/usr/bin/env node
// Draws the app's icons from design/brand/logo.svg (APP-001). Run by hand when the mark changes; the PNGs are committed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { color } = JSON.parse(fs.readFileSync(path.join(root, 'design/tokens.json'), 'utf8'));
const svg = fs.readFileSync(path.join(root, 'design/brand/logo.svg'), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
// The share of the square the mark fills: smaller on the maskable icon, whose edges a phone may cut off.
for (const [file, size, share] of [['icon-192.png', 192, 0.74], ['icon-512.png', 512, 0.74], ['icon-maskable-512.png', 512, 0.58], ['apple-touch-icon.png', 180, 0.7]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${color.bg}"><div style="width:${share * 100}%">${svg}</div></body>`);
  await page.screenshot({ path: path.join(root, 'apps/web/public/icons', file) });
  await page.close();
}
await browser.close();
