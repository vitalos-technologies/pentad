// The screens after the first 20, in a real browser (ADR-026). Phase 11 counts them here, so that Phase 6 goes on counting its own.
import assert from 'node:assert/strict';
import { app, axe, eachScreen, faults, lost, open, screenAt, test } from './browser-kit.mjs';
import { LATER } from './screens.ts';

eachScreen(LATER);

for (const s of LATER) test(`taps: ${s.id} is a screen of the list in docs/10, and each of its links opens the screen of its address (gate: navigation)`, async () => {
  assert.equal(screenAt(s.path), Number(s.id.slice(0, 2)));
  const { context, page } = await open(390, s), wrong = [];
  const links = await page.locator('main a:not([download])').evaluateAll(all => all.map(a => a.getAttribute('href')));
  assert.ok(links.length > 0);
  for (const [k, to] of links.entries()) {
    if (to.startsWith('https://')) continue;
    await page.goto(app.base + s.path);
    await page.getByText(s.figure).first().waitFor();
    await page.locator('main a:not([download])').nth(k).click();
    await page.waitForURL(app.base + to);
    await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
    if (screenAt(to) === undefined || (await page.getByText('There is no screen at this address.').count())) wrong.push(to);
  }
  assert.deepEqual(wrong, []);
  await context.close();
});

test('22-search: with results it is accessible and nothing is cut off, down to 180 px', async () => {
  const { context, page, seen } = await open(390, LATER.find(s => s.id === '22-search'));
  await page.getByRole('searchbox').fill('n');
  await page.getByRole('heading', { name: 'Names' }).waitFor();
  await page.evaluate(axe);
  for (const width of [180, 320, 390]) {
    await page.setViewportSize({ width, height: 845 });
    assert.deepEqual({ width, faults: await faults(page), lost: await page.evaluate(lost), sideways: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) }, { width, faults: [], lost: [], sideways: 0 });
  }
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});

test('45-security: signing out in one of two tabs leaves nothing on the phone but the choice to hide amounts, also when both are put away', async () => {
  const { context, page } = await open(390, LATER.find(s => s.id === '45-security'));
  const other = await context.newPage(), left = p => p.evaluate(() => Object.keys(window.localStorage));
  await page.evaluate(() => window.localStorage.setItem('pentad:hide-amounts', '1'));
  await other.goto(app.base + '/');
  await other.getByText('Watchlist').first().waitFor();
  assert.ok((await left(page)).length > 4);
  // What Cloudflare does stands in: its sign-out, and from then on a refusal.
  let ended = false;
  await context.route('**/cdn-cgi/access/logout', r => { ended = true; return r.fulfill({ status: 200, body: '' }); });
  await context.route('**/api/**', r => (ended ? r.fulfill({ status: 401, json: {} }) : r.continue()));
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
  await page.getByText('You are signed out.').waitFor();
  await other.getByText('This phone is cleared.').waitFor();
  assert.equal(await other.getByText('Watchlist').count(), 0);
  for (const p of [page, other]) {
    await p.locator('body').click({ position: { x: 5, y: 700 } });
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new window.Event('visibilitychange')); window.dispatchEvent(new window.Event('pagehide')); });
  }
  await page.waitForTimeout(300);
  assert.deepEqual(await left(page), ['pentad:hide-amounts']);
  await page.evaluate(axe);
  assert.deepEqual(await faults(page), []);
  await context.close();
});
