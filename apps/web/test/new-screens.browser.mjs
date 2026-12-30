// The screens after the first 20, in a real browser (ADR-026). Phase 11 counts them here, so that Phase 6 goes on counting its own.
import assert from 'node:assert/strict';
import { app, eachScreen, onTwoLines, open, screenAt, test } from './browser-kit.mjs';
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

test('whole figures: the line under a name on Profit and loss wraps, and at no width does a loss part from its sign', async () => {
  const { context, page } = await open(390, LATER.find(s => s.id === '26-profit-loss')), parted = [];
  let wrapped = 0;
  // Longer amounts than the sample's, so that they meet the end of the line.
  await page.evaluate(() => { for (const e of document.querySelectorAll('.row.hold .sub .sign')) { e.textContent = '\u2212'; e.nextSibling.data = e.nextSibling.data.replace('$', '$12,'); } });
  for (let width = 180; width <= 390; width += 3) {
    await page.setViewportSize({ width, height: 845 });
    parted.push(...(await page.evaluate(onTwoLines)).map(f => `${width} px: ${f}`));
    wrapped += await page.evaluate(() => [...document.querySelectorAll('.row.hold .sub')].filter(e => e.clientHeight > 24).length);
  }
  assert.ok(wrapped > 0);
  assert.deepEqual(parted, []);
  await context.close();
});
