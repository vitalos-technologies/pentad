// The built app in a real browser, served by the real Worker with the demo data (FND-006, APP-001, APP-003, SEC-007).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { serveApp } from '../../../scripts/serve_app.mjs';
import { SCREENS } from './screens.ts';

const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('playwright');
let app, browser;
before(async () => { [app, browser] = await Promise.all([serveApp(), chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined })]); });
after(async () => { await browser?.close(); await app?.close(); });

const open = async (width = 390, { path, figure } = SCREENS[0]) => {
  const context = await browser.newContext({ viewport: { width, height: 845 } });
  const page = await context.newPage();
  const seen = { errors: [], outside: [] };
  page.on('console', m => m.type() === 'error' && seen.errors.push(m.text()));
  page.on('pageerror', e => seen.errors.push(String(e)));
  page.on('request', r => !r.url().startsWith(app.base) && seen.outside.push(r.url()));
  await page.goto(app.base + path);
  await page.getByText(figure).first().waitFor();
  return { context, page, seen };
};

test('loads under the strict policy with no error and no request to anyone else, in its own fonts', async () => {
  const { context, page, seen } = await open();
  assert.deepEqual(await page.evaluate(async () => { await document.fonts.ready; return ['800 57px Figtree', '700 21px Montserrat'].map(f => document.fonts.check(f)); }), [true, true]);
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});

test('installs: the manifest and every icon it names are real', async () => {
  const { context, page } = await open();
  const found = await page.evaluate(async () => {
    const link = document.querySelector('link[rel=manifest]');
    const m = await (await fetch(link.href)).json();
    const size = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(`${i.naturalWidth}x${i.naturalHeight}`); i.onerror = no; i.src = src; });
    return { credentials: link.crossOrigin, display: m.display, start: m.start_url, icons: await Promise.all(m.icons.map(async i => [i.sizes, await size(i.src), i.purpose])), apple: await size(document.querySelector('link[rel=apple-touch-icon]').href) };
  });
  assert.deepEqual(found, { credentials: 'use-credentials', display: 'standalone', start: '/', icons: [['192x192', '192x192', 'any'], ['512x512', '512x512', 'any'], ['512x512', '512x512', 'maskable']], apple: '180x180' });
  await context.close();
});

test('opens with no connection and says so', async () => {
  const { context, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.reload();
  await page.getByText(/^Offline\. Saved today, \d\d:\d\d\.$/).waitFor({ timeout: 5000 });
  assert.equal(await page.getByText('$102,420').count(), 1);
  await context.close();
});

test('the buttons work against the real Worker: approve, confirm, cancel, stop and resume, a reminder, an alert, the watchlist', async () => {
  const { context, page, seen } = await open(390, SCREENS.find(s => s.id === '15-proposals'));
  const tap = name => page.getByRole('button', { name, exact: true }).click();
  await tap('Approve paper trade');
  await page.getByText('5 of 5 risk checks passed').waitFor();
  await tap('Confirm paper order');
  await page.getByText('0 of 9.895').waitFor();
  await tap('Cancel paper order');
  await tap('Cancel order');
  await page.getByText(/^Cancelled in the sample/).waitFor();
  await page.goto(`${app.base}/agents`);
  await tap('Stop all trading');
  await tap('Stop trading');
  await page.getByRole('heading', { name: 'Trading is stopped' }).waitFor();
  await tap('Resume trading');
  await tap('Resume');
  await page.getByRole('button', { name: 'Stop all trading' }).waitFor();
  await page.goto(`${app.base}/calendar`);
  await tap('Remind me: US inflation');
  await page.getByText('2 reminders set').waitFor();
  await page.goto(`${app.base}/asset/NOVA/alert`);
  await tap('Create alert');
  await page.getByRole('heading', { name: 'Notifications' }).waitFor();
  await page.goto(`${app.base}/watchlist`);
  await tap('Save watchlist');
  await page.getByText('Portfolio value').waitFor();
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});

for (const s of SCREENS) test(`${s.id}: no error, no request to anyone else, and it fits from 360 to 800 px with nothing cut off`, async () => {
  const { context, page, seen } = await open(390, s);
  for (const width of [360, 390, 430, 800]) {
    await page.setViewportSize({ width, height: 845 });
    const { sideways, cut, frame } = await page.evaluate(() => ({
      sideways: document.documentElement.scrollWidth - window.innerWidth,
      cut: innerWidth < 390 ? [] : [...document.querySelectorAll('.sub:not(.hdr), .ident-name')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent),
      frame: document.querySelector('.frame').getBoundingClientRect().width,
    }));
    assert.deepEqual({ width, sideways, cut, frame }, { width, sideways: 0, cut: [], frame: Math.min(width, 430) });
  }
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});
