// The screens after the first 20, in a real browser (ADR-026). Phase 11 counts them here, so that Phase 6 goes on counting its own.
import assert from 'node:assert/strict';
import { app, eachScreen, onTwoLines, open, screenAt, test } from './browser-kit.mjs';
import { LATER, SCREENS } from './screens.ts';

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
    await page.evaluate(() => { for (const e of document.querySelectorAll('main details')) { e.removeAttribute('name'); e.open = true; } });
    await page.locator('main a:not([download])').nth(k).click();
    await page.waitForURL(app.base + to);
    await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
    if (screenAt(to) === undefined || (await page.getByText('There is no screen at this address.').count())) wrong.push(to);
  }
  assert.deepEqual(wrong, []);
  await context.close();
});

for (const id of ['04-position', '26-profit-loss', '27-portfolio-history', '43-analytics']) test(`whole figures: ${id}, with longer amounts and each of them a loss, parts none from its sign at any width`, async () => {
  const { context, page } = await open(390, SCREENS.concat(LATER).find(s => s.id === id)), parted = [];
  // A browser may break a line between a minus and a dollar sign, whether or not they stand in one element.
  const losses = await page.evaluate(() => {
    const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
    let n, count = 0, sign = false;
    while ((n = walk.nextNode())) {
      if (/^[+\u2212]$/.test(n.data)) { n.data = '\u2212'; sign = true; continue; }
      if (sign || /[+\u2212]\$/.test(n.data)) { count++; n.data = n.data.replace(/[+\u2212]\$/g, '\u2212$').replace(sign ? /^\$/ : /\u2212\$/g, m => `${m}98`); }
      sign = false;
    }
    return count;
  });
  assert.ok(losses > 0);
  for (let width = 180; width <= 390; width += 3) {
    await page.setViewportSize({ width, height: 845 });
    parted.push(...(await page.evaluate(onTwoLines)).map(f => `${width} px: ${f}`));
  }
  assert.deepEqual(parted, []);
  await context.close();
});
