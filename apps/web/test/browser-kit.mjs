/* global history, getComputedStyle, requestAnimationFrame */
// What the browser tests stand on: the built app served by the real Worker with the demo data, and the tests that every screen has to
// pass. app.browser.mjs runs them for the 20 drawn screens, which Phase 6 counts, and new-screens.browser.mjs for the later ones (ADR-026).
import nodeTest, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { serveApp } from '../../../scripts/serve_app.mjs';
import { fromPile } from './browser.mjs';
import { LATER } from './screens.ts';

/** `HALF=1/2` takes every second test, `HALF=2/2` the others, and without it all of them run. Counted in the order they stand here, so each is in one half. browser.mjs, which runs them all, builds the app once and says so with BUILT, and has several processes share this half by PILE. */
const [half, halves] = (process.env.HALF || '1/1').split('/').map(Number);
if (!(half >= 1 && half <= halves)) throw new Error('HALF is not one part of so many, as in 1/2');
/** Only for a file that has a test in this half: without one nothing would close the browser and the Worker again, and the file would never end. */
let begun = false;
/** All tests share one Worker, and its limit of ten changes a minute has its own test (api.test.ts). Here it would only count the tests. */
const anew = async () => { await app.db.prepare('DELETE FROM idempotency_keys').run(); };
function begin() {
  if (begun) return;
  begun = true;
  before(async () => { [app, browser] = await Promise.all([serveApp({ build: !process.env.BUILT }), chromium.launch(CHROME)]); watched(browser); });
  if (!process.env.PILE) beforeEach(anew);
  after(async () => { await browser?.close(); await app?.close(); });
}
let count = 0;
const take = process.env.PILE ? fromPile(process.env.PILE, path.basename(process.argv[1]), nodeTest, anew) : nodeTest;
const run = (...told) => { begin(); take(...told); };
export const test = (...told) => { if (count++ % halves === half - 1) run(...told); };

const { chromium } = createRequire(new URL('../../../package.json', import.meta.url))('playwright');
// The whole browser, as in CI: the small headless one that Playwright takes by itself refuses every notification.
const CHROME = process.env.PW_CHROME_PATH ? { executablePath: process.env.PW_CHROME_PATH } : { channel: 'chromium' };
export const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
export let app, browser;
/** What `answers` says within this time, or else that it says nothing. */
const within = (ms, answers) => Promise.race([answers.then(() => 'answers', e => `fails: ${String(e).split('\n')[0]}`), new Promise(done => { setTimeout(done, ms, `silent for ${ms / 1000} s`).unref(); })]);
/** A load that runs out of time says what it waited for: the requests that were still open, and whether the page and the server still answer. It fails as before, and one that loads is left alone. */
export function watched(from, patience = 5000) {
  const plain = from.newContext.bind(from);
  from.newContext = async (...told) => {
    const context = await plain(...told);
    context.on('page', page => {
      const waits = new Map();
      page.on('request', r => waits.set(r, Date.now()));
      for (const over of ['requestfinished', 'requestfailed']) page.on(over, r => waits.delete(r));
      for (const load of ['goto', 'reload', 'goBack', 'goForward']) {
        const does = page[load].bind(page);
        page[load] = (...asked) => does(...asked).catch(async error => {
          if (error.name !== 'TimeoutError') throw error;
          const open = [...waits].map(([r, at]) => `${r.method()} ${r.url()} (${Math.round((Date.now() - at) / 1000)} s, ${r.resourceType()})`); // before the questions below, which take time
          const [here, there] = await Promise.all([within(patience, page.evaluate(() => document.readyState)), within(patience, fetch(`${app?.base ?? new URL(asked[0]).origin}/manifest.webmanifest`).then(r => r.arrayBuffer()))]);
          error.message += `\nStill open: ${open.join(', ') || 'no request'}. The page ${here}. The server ${there}.`;
          error.stack = `${error.message}\n${error.stack}`;
          throw error;
        });
      }
    });
    return context;
  };
}
/** What the phone has kept already, for a screen that shows nothing else. */
const keep = async (context, { kept = {} }) => { for (const [k, v] of Object.entries(kept)) await context.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [k, v]); };
/** The picture while Pentad opens has gone (APP-257): until then a finger touches it and not the screen. */
export const opened = page => page.locator('#splash').waitFor({ state: 'detached' });
/** A window without the app's offline store, for the tests that every screen has to pass. The store fetches the whole app, some eighty files, in each fresh window, and that was a good
 *  part of all the work here. What it does has tests of its own in app.browser.mjs (offline, a push, a newer version), and those keep it, as every window does that doesn't say this. */
export const LIGHT = { serviceWorkers: 'block' };
export const open = async (width = 390, screen = { path: '/', figure: '$102,420' }, more = {}) => {
  const { path, figure } = screen, context = await browser.newContext({ viewport: { width, height: 845 }, ...more });
  await keep(context, screen);
  const page = await context.newPage();
  const seen = { errors: [], outside: [] };
  page.on('console', m => m.type() === 'error' && seen.errors.push(m.text()));
  page.on('pageerror', e => seen.errors.push(String(e)));
  page.on('request', r => !r.url().startsWith(app.base) && seen.outside.push(r.url()));
  await page.goto(app.base + path);
  await page.getByText(figure).first().waitFor();
  await page.evaluate(async () => { await document.fonts.ready; }); // until then text is measured in a wider stand-in font
  await page.evaluate(async () => { await Promise.all(document.getAnimations().filter(a => a.effect.getTiming().iterations === 1 && a.animationName !== 'pop-line').map(a => a.finished.catch(() => undefined))); }); // a card that comes in is faint at first
  await opened(page);
  return { context, page, seen };
};

/** What moves money, trading or a passkey has its 44 by 44 px to itself: a slip there touches nothing else (APP-004). */
export const MOVES = /^(Approve|Skip|Confirm|Cancel|Stop|Resume|Accept|Take |Undo|Set up|Add another|Remove$|Yes|No$|New recovery|Lost every|Start the reset|I have saved)/.source;
export const shared = source => {
  const asked = document.querySelector('[role=alertdialog]') ?? document;
  return [...asked.querySelectorAll('button:not(:disabled)')].filter(e => new RegExp(source).test(e.getAttribute('aria-label') ?? e.textContent.trim())).flatMap(e => {
    e.scrollIntoView({ block: 'center' });
    const { left, top, width, height } = e.getBoundingClientRect(), x = left + width / 2, y = top + height / 2;
    const own = ([dx, dy]) => document.elementFromPoint(x + dx, y + dy)?.closest('a, button, input, select') === e;
    return [[-21, 0], [21, 0], [0, -21], [0, 21]].every(own) ? [] : [`${e.getAttribute('aria-label') ?? e.textContent.trim()} (${Math.round(width)} x ${Math.round(height)})`];
  });
};
/** Looks at them at every tap of a journey, with its dialogs and cards open. Gives the ones that share their room, and how many taps it saw. */
export const watchRoom = async context => {
  const found = { taps: 0, shared: new Set() };
  await context.exposeFunction('room', names => { found.taps++; for (const n of names) found.shared.add(n); });
  await context.addInitScript(`addEventListener('click', () => window.room((${shared})(${JSON.stringify(MOVES)})), true)`);
  return found;
};

/** Words and buttons that a larger text pushes off the page, or that are cut with nothing to show it. */
export const lost = () => [...[...document.querySelectorAll('.frame button')].filter(e => !e.closest('.sectors, .sections') && e.getBoundingClientRect().right > innerWidth + 1).map(e => `button: ${e.textContent}`), ...[...document.querySelectorAll('.frame *')].filter(e => !e.closest('svg, .pick, .sectors, .sections, .unseen') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).flatMap(e => {
  const words = document.createRange(); words.selectNodeContents(e);
  const w = words.getBoundingClientRect();
  if (!w.width) return [];
  let right = innerWidth + 1, dots = false;
  for (let p = e; p && p !== document.body; p = p.parentElement) {
    const style = getComputedStyle(p), box = p.getBoundingClientRect();
    if (style.textOverflow === 'ellipsis' && p.scrollWidth > p.clientWidth) dots = true;
    if (style.overflowX !== 'visible') right = Math.min(right, box.right + 2);
    if (style.overflowY !== 'visible' && w.bottom > box.bottom + 4) return [`cut below: ${e.textContent}`];
  }
  return !dots && (w.left < -1 || w.right > right) ? [e.textContent] : [];
})];
/** Figures (sign, currency, digits, percent) and tickers whose characters are on more than one line, read across the elements a line of text is made of. */
export const onTwoLines = () => {
  const lines = new Map(), found = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    let e = n.parentElement;
    if (e.closest('script, style, select, .unseen, [aria-hidden=true]') || !e.getClientRects().length) continue;
    while (/^(inline|contents)$/.test(getComputedStyle(e).display)) e = e.parentElement;
    lines.set(e, [...(lines.get(e) ?? []), ...[...n.data].map((char, k) => ({ char, n, k }))]);
  }
  for (const chars of lines.values()) for (const m of chars.map(c => c.char).join('').matchAll(/[+\u2212]?[$£€]?\d+(?:[.,:]\d+)*(?:%|[A-Za-z]+)?|\b[A-Z][A-Z0-9]+(?:[./][A-Z]+)?\b/g)) {
    const boxes = chars.slice(m.index, m.index + m[0].length).map(({ n, k }) => { const r = document.createRange(); r.setStart(n, k); r.setEnd(n, k + 1); return r.getBoundingClientRect(); }).filter(b => b.width);
    // Lines set close overlap a little, so a line is told by where its boxes begin.
    if (boxes.some(b => b.top > boxes[0].top + boxes[0].height / 2)) found.push(m[0]);
  }
  return found;
};
/** Two texts side by side on one line with less than 2 px between them, or one over the other (APP-004). */
export const touching = () => {
  const walk = document.createTreeWalker(document.querySelector('.frame'), NodeFilter.SHOW_TEXT), all = [], found = new Set();
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement;
    if (!n.data.trim() || e.closest('.unseen, [aria-hidden=true], svg, select, nav, .hdr') || !e.checkVisibility()) continue;
    let block = e;
    while (/^(inline|contents)$/.test(getComputedStyle(block).display)) block = block.parentElement;
    const words = document.createRange(); words.selectNodeContents(n);
    // What is cut off with dots ends where its box does.
    let left = -Infinity, right = Infinity;
    for (let p = e; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') { const box = p.getBoundingClientRect(); left = Math.max(left, box.left); right = Math.min(right, box.right); }
    for (const w of words.getClientRects()) { const r = { top: w.top, bottom: w.bottom, height: w.height, left: Math.max(w.left, left), right: Math.min(w.right, right) }; if (r.right - r.left > 1) all.push({ block, r, text: n.data.trim() }); }
  }
  all.forEach((a, k) => { for (const b of all.slice(k + 1)) {
    if (a.block === b.block) continue;
    const beside = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > Math.min(a.r.height, b.r.height) * 0.45;
    if (beside && Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right) < 2) found.add(`"${a.text}" touches "${b.text}"`);
  } });
  return [...found];
};
/** Every dollar amount of up to three digits before its point becomes one of five. */
const longer = () => {
  const walk = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) { const text = n.data.replace(/\$(\d{1,3})(?=\.\d\d)/g, (_, d) => `$12,${d.padStart(3, '0')}`); if (text !== n.data) n.data = text; }
};
/** Controls with dead space inside the 44 by 44 px around their middle (APP-004). Where another control begins, that one answers. */
const deadSpace = () => [...document.querySelectorAll('a, button, input, select')].flatMap(e => {
  if (e.closest('[aria-hidden=true]') || !e.checkVisibility()) return []; // what a closed path of Learn holds is not there yet
  e.scrollIntoView({ block: 'center' });
  const { left, top, width, height } = e.getBoundingClientRect();
  if (!width) return [];
  const x = left + width / 2, y = top + height / 2;
  const at = (dx, dy) => { const [px, py] = [x + dx, y + dy]; return px < 0 || py < 0 || px >= window.innerWidth || py >= window.innerHeight ? 'edge' : document.elementFromPoint(px, py)?.closest('a, button, input, select, nav') ?? null; };
  const dead = [[-21, 0], [21, 0], [0, -21], [0, 21]].filter(([dx, dy]) => at(dx, dy) === null);
  return at(0, 0) === e && !dead.length ? [] : [`${e.getAttribute('aria-label') ?? e.textContent.trim()} (${Math.round(width)} x ${Math.round(height)}): ${at(0, 0) === e ? `dead at ${dead.join(' and ')}` : 'something lies over its middle'}`];
});
const RULES = { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'], resultTypes: ['violations'] };
export const faults = async page => page.evaluate(async rules => (await window.axe.run(document, rules)).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), RULES);

/** The 20 addresses, from the headings of the tap map: "## 05 Discover (`/discover`)". */
export const ADDRESSES = [...readFileSync(new URL('../../../design/navigation.md', import.meta.url), 'utf8').matchAll(/^## (\d\d) .*\(`(.+)`\)$/gm)]
  .map(([, n, path]) => [Number(n), new RegExp(`^${path.replace(/:\w+/g, '[^/]+').replace('latest', '[^/]+')}$`)]);
/** The later screens stand in the list of docs/10, and only one that is built is somewhere to go (ADR-026). */
const FURTHER = [...readFileSync(new URL('../../../docs/10-product-spec.md', import.meta.url), 'utf8').matchAll(/^\| (\d\d) \| [^|]+ \| `(\/[^`]*)`/gm)]
  .map(([, n, path]) => [Number(n), new RegExp(`^${path.replace(/:\w+/g, '[^/]+')}$`)]).filter(([n]) => LATER.some(s => Number(s.id.slice(0, 2)) === n));
export const screenAt = address => [...ADDRESSES, ...FURTHER].find(([, is]) => is.test(new URL(address, app.base).pathname))?.[0];

/** The tests that hold for each screen by itself. The gates find them by how their names begin. */
export function eachScreen(screens) {
  for (const s of screens) test(`${s.id}: no error, no request to anyone else, and it fits from 180 px (a small phone with its text at 200%) to 800 px with nothing cut off`, async () => {
    const { context, page, seen } = await open(390, s, LIGHT);
    for (const width of [180, 277, 360, 390, 430, 800]) {
      await page.setViewportSize({ width, height: 845 });
      // Words past the edge of the page, where nothing scrolls to them. The strip of sectors on Discover and the sections of Market news do scroll.
      const off = await page.evaluate(() => [...document.querySelectorAll('.frame *')].filter(e => !e.closest('svg, .pick, .sectors, .sections') && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).filter(e => {
        const words = document.createRange(); words.selectNodeContents(e);
        const { left, right, width: wide } = words.getBoundingClientRect();
        return wide > 0 && (left < -1 || right > innerWidth + 1);
      }).map(e => e.textContent));
      assert.deepEqual({ width, off }, { width, off: [] });
      const { sideways, cut, frame } = await page.evaluate(() => ({
        sideways: document.documentElement.scrollWidth - window.innerWidth,
        cut: [...document.querySelectorAll('.sub:not(.hdr), .ident-name')].filter(e => e.scrollWidth > e.clientWidth).map(e => e.textContent),
        frame: document.querySelector('.frame').getBoundingClientRect().width,
      }));
      assert.deepEqual({ width, sideways, cut, frame }, { width, sideways: 0, cut: [], frame: Math.min(width, 430) });
    }
    assert.deepEqual(seen, { errors: [], outside: [] });
    await context.close();
  });

for (const s of screens) test(`${s.id}: the bar at the top stays while the rest scrolls, under the phone's own bar, with nothing over it (APP-022)`, async () => {
    const { context, page } = await open(390, s, LIGHT), cdp = await context.newCDPSession(page);
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '1500px'; document.querySelector('.content').append(room); }); // a short screen scrolls too
    for (const [width, top] of [[390, 47], [320, 0], [180, 0]]) {
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top } });
      await page.setViewportSize({ width, height: 845 });
      const bar = async to => {
        await page.evaluate(async y => { window.scrollTo(0, y); await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }); }, to);
        return page.evaluate(() => {
          const e = document.querySelector('.topbar'), r = e.getBoundingClientRect(), covered = [];
          for (let x = 4; x < r.width; x += 12) for (let y = r.top + 2; y < r.bottom - 1; y += 9) if (!document.elementFromPoint(r.left + x, y)?.closest('.topbar')) covered.push([x, y]);
          return { at: Math.round(r.top), line: getComputedStyle(e).boxShadow !== 'none', covered, solid: !/rgba|transparent/.test(getComputedStyle(e).backgroundColor), strip: getComputedStyle(document.querySelector('.frame'), '::before').height,
            shade: getComputedStyle(e).backgroundColor !== getComputedStyle(document.querySelector('.frame')).backgroundColor && [getComputedStyle(document.querySelector('.frame'), '::before'), ...[...document.querySelectorAll('.nav')].map(n => getComputedStyle(n))].every(s => s.backgroundColor === getComputedStyle(e).backgroundColor) };
        });
      };
      const before = await bar(0);
      assert.deepEqual({ width, ...await bar(700) }, { width, at: top, line: true, covered: [], solid: true, strip: `${top}px`, shade: true });
      assert.deepEqual({ width, ...await bar(0) }, { width, ...before });
      assert.equal(before.line, false);
    }
    await context.close();
  });

for (const s of screens) test(`${s.id}: "This has changed" lies over the page and its button answers, wherever it is scrolled to (APP-019)`, async () => {
    const { context, page } = await open(390, s, LIGHT);
    // The notice as components/screen.tsx draws it, in its place: before what the answer brings.
    await page.evaluate(() => {
      const notice = document.createElement('div'), load = document.createElement('button');
      notice.className = 'toast'; load.textContent = 'Load it'; notice.append('This has changed.', load);
      document.querySelector('.topbar').after(notice);
    });
    const covered = await page.evaluate(async () => {
      const found = new Set(), notice = document.querySelector('.toast');
      for (let y = 0, last = document.documentElement.scrollHeight - window.innerHeight; y <= last + 12; y += 13) {
        window.scrollTo(0, y);
        await new Promise(done => { requestAnimationFrame(done); });
        const r = notice.getBoundingClientRect(), b = notice.lastElementChild.getBoundingClientRect();
        for (const [x, z] of [[r.left + 20, r.top + r.height / 2], [b.left + 4, b.top + 6], [b.left + b.width / 2, b.top + b.height / 2], [b.right - 4, b.bottom - 6]]) { const e = document.elementFromPoint(x, z); if (!notice.contains(e)) found.add(`${Math.round(window.scrollY)}: ${e?.textContent.trim().slice(0, 40)}`); }
      }
      return [...found];
    });
    assert.deepEqual(covered, []);
    await context.close();
  });

// What only the phone keeps is there at once.
for (const s of screens.filter(x => x.api !== null)) test(`${s.id}: while it loads, the blocks take the room of what comes (APP-007)`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 845 }, ...LIGHT }), page = await context.newPage();
    let go;
    const wait = new Promise(done => { go = done; });
    await page.route(u => u.pathname + u.search === s.api, async r => { await wait; await r.continue(); });
    await page.goto(app.base + s.path);
    await opened(page);
    await page.locator('[aria-busy] .sk').first().waitFor(); // the screen's own blocks: before its file is here there are none
    /** Where the last thing above the bottom bar ends. */
    const end = () => page.evaluate(() => Math.max(...[...document.querySelectorAll('.frame *')].filter(e => !e.closest('nav') && !e.children.length && e.getClientRects().length).map(e => e.getBoundingClientRect().bottom)));
    const loading = await end();
    go();
    await page.getByText(s.figure).first().waitFor();
    await page.evaluate(async () => { await document.fonts.ready; });
    const moved = Math.round(await end() - loading);
    assert.ok(Math.abs(moved) <= 44, `it ends ${moved} px from where the blocks ended`); // one row at most
    await context.close();
  });

for (const s of screens) test(`${s.id}: with only its text at 130%, no word is off the page or cut without a sign of it`, async () => {
    const context = await browser.newContext({ viewport: { width: 390, height: 845 }, isMobile: true, hasTouch: true, ...LIGHT }), page = await context.newPage();
    await keep(context, s);
    let body;
    await page.route(u => u.pathname + u.search === s.api, r => (body ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }) : r.continue()));
    for (const [name, answer] of [['ready', null], ...Object.entries(s.states)]) {
      body = answer;
      await page.goto(app.base + s.path);
      await opened(page);
      await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
      await page.evaluate(async () => { document.documentElement.style.setProperty('-webkit-text-size-adjust', '130%'); await document.fonts.ready; await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }); });
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('nav a span')).fontSize), '15.6px'); // it did grow
      assert.deepEqual({ name, lost: await page.evaluate(lost) }, { name, lost: [] });
    }
    await context.close();
  });

for (const s of screens) test(`${s.id}: no figure and no ticker is on two lines or off the page, at 320 px, with its text at 200% and with only its text at 130%, and no text touches another, in each of its states, and with longer amounts`, async () => {
    const context = await browser.newContext({ viewport: { width: 320, height: 845 }, isMobile: true, hasTouch: true, ...LIGHT }), page = await context.newPage(), split = [];
    await keep(context, s);
    let body;
    await page.route(u => u.pathname + u.search === s.api, r => (body ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }) : r.continue()));
    for (const [name, answer] of [['ready', null], ...Object.entries(s.states)]) {
      body = answer;
      await page.setViewportSize({ width: 320, height: 845 });
      await page.goto(app.base + s.path);
      await opened(page);
      await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
      await page.evaluate(async () => { await document.fonts.ready; });
      const look = async (sizes, find, what = '') => {
        for (const [width, text = '100%'] of sizes) {
          await page.setViewportSize({ width, height: 845 });
          await page.evaluate(async t => { document.documentElement.style.setProperty('-webkit-text-size-adjust', t); await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }); }, text);
          for (const f of find) split.push(...(await page.evaluate(f)).map(x => `${name}, ${width} px, text at ${text}${what}: ${x}`));
        }
      };
      await look([[320], [277], [257], [246], [206], [180], [320, '130%'], [360, '130%'], [390, '130%']], [onTwoLines, lost]);
      await look([[390], [360], [195], [180], [320, '130%'], [360, '130%'], [390, '130%']], [touching]);
      // The sample's amounts are short, and a longer one meets the end of its line elsewhere.
      await page.evaluate(longer);
      await look([[320], [277], [257], [246], [206], [180], [330, '130%']], [onTwoLines], ', longer amounts');
    }
    assert.deepEqual(split, []);
    await context.close();
  });

for (const s of screens) test(`accessible: ${s.id} has names, contrast, focus in order and room to tap, in each of its states (APP-004, APP-010)`, async () => {
    const { context, page } = await open(390, s, LIGHT);
    await page.evaluate(axe);
    assert.deepEqual(await faults(page), []);
    assert.deepEqual(await page.evaluate(deadSpace), []);
    assert.deepEqual(await page.evaluate(shared, MOVES), []);
    // The bottom bar's own six are whole, with no neighbour's help.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('nav a')].map(a => { const r = a.getBoundingClientRect(); return r.width >= 44 && r.height >= 44; })), Array(5).fill(true));
    // A drawing says what it shows, or is left out because the words beside it do.
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('svg')].filter(e => !e.closest('[aria-hidden=true]') && !e.closest('[role=img]')?.getAttribute('aria-label')).map(e => e.outerHTML.slice(0, 120))), []);

    // With a keyboard: every control once, in the order it stands in the page, and it shows where you are.
    await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
    const all = await page.evaluate(() => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT), found = [];
      for (let e; (e = walk.nextNode());) if (e.matches('a[href], button:not(:disabled), input, select, summary, [tabindex="0"]') && e.tabIndex >= 0 && e.checkVisibility() && e.getClientRects().length) { e.dataset.stop = String(found.length); found.push(e); }
      return found.length;
    });
    const stops = [], unseen = [];
    for (let k = 0; k < all; k++) {
      await page.keyboard.press('Tab');
      const [stop, seen] = await page.evaluate(() => { const e = document.activeElement, ring = x => x && getComputedStyle(x).outlineStyle !== 'none'; return [Number(e.dataset.stop ?? -1), ring(e) || ring(e.closest('.pick')) || e.closest('.field, .spend-in') !== null]; });
      stops.push(stop);
      if (!seen) unseen.push(stop);
    }
    assert.deepEqual({ stops, unseen }, { stops: [...Array(all).keys()], unseen: [] });

    // Each other state of the screen, with the answer that shows it.
    let body;
    await page.route(u => u.pathname + u.search === s.api, r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }));
    await page.route('**/api/push/key', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ as_of: s.answer.as_of, mode: 'paper', sample: false, key: `B${'A'.repeat(86)}` }) }));
    for (const [name, answer] of Object.entries(s.states)) {
      body = answer;
      await page.goto(app.base + s.path);
      await opened(page);
      await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
      if (name === 'not-on-this-phone') await page.getByRole('button', { name: 'Turn on here' }).waitFor();
      await page.evaluate(axe);
      assert.deepEqual({ name, faults: await faults(page), dead: await page.evaluate(deadSpace), shared: await page.evaluate(shared, MOVES) }, { name, faults: [], dead: [], shared: [] });
    }
    await context.close();
  });

for (const s of screens) test(`no dead control: every button of ${s.id} does something, and every link leads somewhere, in each of its states`, async () => {
    const { context, page } = await open(390, s, LIGHT), dead = [], tried = new Set();
    let body = null;
    await page.route(u => u.pathname + u.search === s.api, r => (body ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }) : r.continue()));
    // Everything the page asks for by itself has come and is drawn, so that what happens next is the button's doing.
    // Opened anew: the same address again would keep what the button before had chosen.
    const start = async () => {
      await page.evaluate(() => history.replaceState(null, ''));
      await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/passkeys')), page.goto(app.base + s.path)]);
      await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
      await page.evaluate(() => new Promise(done => { setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 30); }));
    };
    for (const [state, answer] of [['ready', null], ...Object.entries(s.states)]) {
      body = answer;
      await start();
      const { links, buttons } = await page.evaluate(() => ({
        links: [...document.querySelectorAll('a')].map(e => [e.textContent.trim(), e.getAttribute('href'), e.hasAttribute('download')]),
        buttons: [...document.querySelectorAll('button')].map((e, k) => ({ k, name: e.getAttribute('aria-label') ?? e.textContent.trim(), off: e.disabled, chosen: e.getAttribute('aria-pressed') === 'true' && e.closest('[role=group]') !== null })),
      }));
      for (const [name, href, file] of links) {
        if (!href || !(file || href.startsWith('https://') || screenAt(href) !== undefined)) dead.push(`${state}: link "${name}" to ${href}`);
      }
      // One that is off says so by being off, and the choice that is already made has nothing to change.
      for (const { k, name } of buttons.filter(b => !b.off && !b.chosen && !tried.has(b.name))) {
        tried.add(name);
        await start();
        await page.evaluate(() => { window.changed = 0; new window.MutationObserver(l => { window.changed += l.length; }).observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true }); });
        let asked = 0;
        const count = () => { asked++; };
        page.on('request', count);
        const button = page.locator('button').nth(k);
        await button.click();
        if (name.startsWith('Move ')) for (const key of ['ArrowDown', 'ArrowUp']) await button.press(key); // a handle is dragged, or moved with the keys
        let done = false;
        for (let t = 0; t < 15 && !(done = asked > 0 || !page.url().endsWith(s.path) || (await page.evaluate(() => window.changed ?? 1)) > 0); t++) await new Promise(r => { setTimeout(r, 40); });
        page.off('request', count);
        if (!done) dead.push(`${state}: button "${name}"`);
      }
    }
    assert.deepEqual(dead, []);
    await context.close();
  });
}
