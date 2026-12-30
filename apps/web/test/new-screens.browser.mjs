// The screens after the first 20, in a real browser (ADR-026). Phase 11 counts them here, so that Phase 6 goes on counting its own.
import assert from 'node:assert/strict';
import { app, eachScreen, open, screenAt, test } from './browser-kit.mjs';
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
