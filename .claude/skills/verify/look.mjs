// Opens pages in a real browser and says what is wrong with each: an error answer, an error in the console, a request to
// another site, a page that scrolls sideways. Saves a picture of each in test-results/look/ (gitignored): open it, a clean
// exit is not proof.
//   node .claude/skills/verify/look.mjs http://localhost:8787 / /menu [--width 360]
// PW_CHROME_PATH: a Chrome that is already installed; else the one `pnpm exec playwright install chromium` fetched.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const at = args.indexOf('--width');
const width = at < 0 ? 390 : Number(args.splice(at, 2)[1]);
const [base, ...pages] = args;
if (!base || !pages.length || !width) { console.error('usage: look.mjs <address> <page> ... [--width 390]'); process.exit(2); }
const out = path.join(import.meta.dirname, '../../../test-results/look');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });
let bad = 0;
for (const route of pages) {
  const page = await browser.newPage({ viewport: { width, height: 845 }, locale: 'en-GB', timezoneId: 'Europe/London' });
  const wrong = [];
  page.on('console', m => m.type() === 'error' && wrong.push(`console: ${m.text().slice(0, 200)}`));
  page.on('pageerror', e => wrong.push(`script: ${String(e).slice(0, 200)}`));
  page.on('request', r => !r.url().startsWith(new URL(base).origin) && wrong.push(`asks another site: ${r.url().slice(0, 160)}`));
  page.on('response', r => r.status() >= 400 && wrong.push(`${r.status()} ${r.url().slice(0, 160)}`));
  await page.goto(new URL(route, base).href, { waitUntil: 'networkidle' });
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 0) wrong.push(`scrolls sideways by ${over} px`);
  const file = path.join(out, `${route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'today'}-${width}.png`);
  await page.screenshot({ path: file, fullPage: true });
  console.log(`${wrong.length ? 'WRONG' : 'ok   '} ${route}  ${path.relative(process.cwd(), file)}`);
  for (const w of wrong) console.log(`      ${w}`);
  bad += wrong.length ? 1 : 0;
  await page.close();
}
await browser.close();
process.exit(bad ? 1 : 0);
