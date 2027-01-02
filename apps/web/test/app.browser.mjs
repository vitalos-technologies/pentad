/* global Event, WebSocket, history, performance, innerHeight, location, getComputedStyle, getSelection, requestAnimationFrame */
// The built app in a real browser, served by the real Worker with the demo data (FND-006, APP-001, APP-003, SEC-007).
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Buffer } from 'node:buffer';
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { readGate } from '../../../gates/repo.mjs';
import { firstLoad } from '../../../scripts/first_load.mjs';
import { serveApp } from '../../../scripts/serve_app.mjs';
import { demoAgents, demoAlerts, demoAsset, demoBars, demoConfirm, demoPosition, demoProposal } from '@pentad/shared/demo';
import { ConfirmSent, NewPasskey } from '@pentad/shared/schemas';
import { app, axe, browser, eachScreen, faults, lost, MOVES, open, opened, screenAt, shared, test, touching, watchRoom, ADDRESSES } from './browser-kit.mjs';
import { SCREENS } from './screens.ts';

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

test('a screen that was never opened: with no connection from the saved files, and without them it says so', async () => {
  const { context, page } = await open();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.getByRole('navigation').getByText('Scorecard').click();
  await page.getByText('Offline. Nothing saved in the last day.').waitFor(); // the screen is there, only its figures are not
  await context.close();
  const bare = await browser.newContext({ viewport: { width: 390, height: 845 }, serviceWorkers: 'block' }), p = await bare.newPage();
  await p.goto(app.base);
  await p.getByText('$102,420').waitFor();
  await bare.setOffline(true);
  await p.getByRole('navigation').getByText('Scorecard').click();
  await p.getByText('Offline. This screen is not on this phone yet.').waitFor();
  assert.equal(await p.getByText('Paper mode').count(), 1);
  await bare.setOffline(false);
  await p.getByRole('button', { name: 'Try again' }).click();
  await p.getByText('24 of 42 calls correct').waitFor();
  await bare.close();
});

test('some seconds after the start every screen is here, so that no tap asks for a file that a newer version has replaced', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, serviceWorkers: 'block' }), page = await context.newPage(), asked = new Set();
  page.on('requestfinished', r => asked.add(new URL(r.url()).pathname));
  await page.goto(app.base);
  const files = readdirSync(new URL('../dist/assets', import.meta.url)).filter(f => f.endsWith('.js'));
  for (const until = Date.now() + 15_000; Date.now() < until && !files.every(f => asked.has(`/assets/${f}`));) await new Promise(done => { setTimeout(done, 100); });
  assert.deepEqual(files.filter(f => !asked.has(`/assets/${f}`)), []);
  await page.route('**/assets/**', r => r.abort());
  await page.getByRole('navigation').getByText('Scorecard').click();
  await page.getByText('24 of 42 calls correct').waitFor();
  await context.close();
});

test('a file that a newer version has replaced: the second try loads the new version, on the screen that was tapped', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, serviceWorkers: 'block' }), page = await context.newPage();
  let tapped = false, newer = false;
  page.on('framenavigated', () => { newer = tapped; });
  // As the Worker answers for a file that is gone: with the page. Loading the page anew brings the new names.
  await page.route('**/assets/scorecard-*.js', r => (newer ? r.continue() : r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' })));
  await page.goto(app.base);
  await page.getByText('$102,420').waitFor();
  await page.getByRole('navigation').getByText('Scorecard').click();
  await page.getByText('Scorecard could not load').waitFor();
  tapped = true;
  const loaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Try again' }).click();
  await loaded;
  await page.getByText('24 of 42 calls correct').waitFor();
  assert.equal(new URL(page.url()).pathname, '/scorecard');
  await context.close();
});

/** One finger on the screen, with the moves and pauses of a real one: from a place, so far across and so far down. */
const fingerOf = cdp => async (x, y, across, down) => {
  const touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.length ? [{ x: at[0], y: at[1] }] : [] });
  await touch('touchStart', x, y);
  for (let k = 1; k <= 14; k++) { await touch('touchMove', x + (across * k) / 14, y + (down * k) / 14); await new Promise(r => { setTimeout(r, 16); }); }
  await touch('touchEnd');
};
/** The address gives a newer version of the app to a page that only looks. Says how often the page has looked, and loaded anew. */
const newerIsOut = async page => {
  const seen = { looks: 0, loads: 0 };
  page.on('request', r => { if (r.isNavigationRequest()) seen.loads++; });
  await page.route(u => u.pathname === '/', r => (r.request().isNavigationRequest() ? r.continue() : (seen.looks++, r.fulfill({ contentType: 'text/html', body: '<!doctype html><script type="module" src="/assets/index-newer.js"></script>' }))));
  return seen;
};

test('the first passkey, its recovery code, a second device, Resume and accepting Alpaca’s figures with the passkey, all against the real Worker and database', async () => {
  const real = await serveApp({ source: 'recorded', build: false }), base = real.base.replace('127.0.0.1', 'localhost'); // a passkey belongs to a name, never to a number
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, hasTouch: true, isMobile: true }), room = await watchRoom(context);
  try {
    await real.db.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('acc', 'owner@example.invalid', '2026-12-01T00:00:00Z')").run();
    const page = await context.newPage(), cdp = await context.newCDPSession(page), broken = [];
    page.on('pageerror', e => broken.push(String(e)));
    page.on('response', r => r.status() >= 500 && broken.push(`${r.status()} ${r.url()}`));
    await cdp.send('WebAuthn.enable');
    const phone = async () => (await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })).authenticatorId;
    const first = await phone(), button = name => page.getByRole('button', { name, exact: true }), says = text => page.getByText(text).first().waitFor();
    /** Types the code on the screen back, in small letters and with spaces, as one reads it from paper. */
    const typeBack = async () => {
      const code = await page.locator('.recovery').textContent();
      await page.getByLabel('Type or paste the code back').fill(code.toLowerCase().replaceAll('-', ' '));
      await button('I have saved it').click();
      await says('Your new recovery code works.');
      return code;
    };
    await page.goto(`${base}/agents`);
    await button('Set up').click();
    await button('Set up a passkey').click();
    await says('Your recovery code');
    assert.equal(await page.getByText('You have no recovery code.').count(), 0); // it is on the screen, to be typed back
    // Drawn down while a newer version is out: the code is shown this once, so the page isn't loaded anew over it (APP-310).
    const shown = await page.locator('.recovery').textContent(), newer = await newerIsOut(page);
    await page.evaluate(() => window.scrollTo(0, 0)); await fingerOf(cdp)(195, 130, 0, 220); await page.locator('.pull').waitFor(); await page.locator('.pull').waitFor({ state: 'detached' });
    assert.deepEqual([newer, await page.locator('.recovery').textContent()], [{ looks: 1, loads: 0 }, shown]);
    await page.getByLabel('Type or paste the code back').fill('AAAA-BBBB');
    await button('I have saved it').click();
    await says('That is not your new recovery code. Nothing was changed.');
    const old = await typeBack();
    await says(/^A passkey was added: (Phone|Computer)\. Today, \d\d:\d\d UK\.( And \d+ more\.)?$/);
    // Each stands at the top of the page as well, one after the other, until it is touched.
    for (const words of ['A passkey was added', 'Your recovery code is in force']) { const pop = page.locator('.pop', { hasText: words }); await pop.waitFor(); await pop.getByRole('button', { name: 'Close' }).click(); await pop.waitFor({ state: 'detached' }); }

    await button('Add another passkey').click();
    await says('Nothing was added. This device already has a passkey for Pentad.');
    // From here on the new one is made on another device: the first has given its proof by then.
    await page.exposeFunction('otherDevice', async () => { await cdp.send('WebAuthn.removeVirtualAuthenticator', { authenticatorId: first }); await phone(); });
    await page.evaluate(() => { const make = navigator.credentials.create.bind(navigator.credentials); navigator.credentials.create = async o => { await window.otherDevice(); return make(o); }; });
    await page.getByLabel('Name of this device').fill('Computer in the study with a long name');
    await button('Add another passkey').click();
    await says('The code you had before works until then.');
    assert.notEqual(await typeBack(), old);
    await says('2 set up');
    // The day stands on one line beside a name too long for one.
    const days = await page.locator('.key-row .sub').evaluateAll(all => all.map(e => [e.clientWidth > 60, e.getClientRects()[0].height < 25]));
    assert.deepEqual(days, [[true, true], [true, true]]);

    await button('Stop all trading').click();
    await button('Stop trading').click();
    await button('Resume trading').click();
    await button('Resume').click();
    await button('Resume trading').waitFor({ state: 'detached' });
    const { results } = await real.db.prepare("SELECT c.purpose, k.name FROM passkey_uses u JOIN passkey_challenges c ON c.id = u.challenge_id JOIN passkeys k ON k.id = u.passkey_id ORDER BY u.rowid DESC LIMIT 1").all();
    assert.deepEqual([results, await real.db.prepare('SELECT state FROM v_switch_state').first('state'), broken], [[{ purpose: 'resume', name: 'Computer in the study with a long name' }], 'off', []]);

    await real.db.prepare('DELETE FROM idempotency_keys').run(); // ten changes a minute are enough for a person
    // The paper is lost: another code with a passkey alone. Then the reset, which takes the newest code and no other, and can be called off.
    await button('New recovery code').click();
    const newest = await typeBack();
    assert.notEqual(newest, old);
    await button('Lost every device?').click();
    await page.getByLabel('Recovery code', { exact: true }).fill(old);
    await button('Start the reset').click();
    await says('That is not your recovery code. Nothing was changed.');
    await page.getByLabel('Recovery code', { exact: true }).fill(newest);
    await button('Start the reset').click();
    await says(/^A passkey reset is running\./);
    await button('Cancel reset').click();
    await page.getByText('Cancel the passkey reset?').waitFor();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel reset' }).click();
    await page.getByText(/^A passkey reset is running\./).waitFor({ state: 'detached' });

    // The way back by hand, from the runbook word for word: its lines in this page's console, then its two statements in the database.
    const runbook = readFileSync(new URL('../../../docs/80-runbook.md', import.meta.url), 'utf8'), lines = kind => new RegExp(`\`\`\`${kind}\\n([\\s\\S]*?)\`\`\``).exec(runbook)[1];
    const [printed] = await Promise.all([page.waitForEvent('console', m => m.text().includes('hash:')), page.evaluate(`(async () => { ${lines('js')} })()`)]);
    const [, byHand, hash] = /^code: ([0-9A-Z-]+) \s*hash: ([0-9a-f]{64})$/.exec(printed.text());
    assert.equal(createHash('sha256').update(byHand.replaceAll('-', '')).digest('hex'), hash);
    for (const sql of lines('sql').trim().split('\n')) assert.equal((await real.db.prepare(sql.trim().replaceAll('HASH', hash).replaceAll('GENERATION', '1')).run()).meta.changes, 1);
    await button('Lost every device?').click();
    await page.getByLabel('Recovery code', { exact: true }).fill(byHand);
    await button('Start the reset').click();
    await says(/^A passkey reset is running\./);
    await real.db.prepare('DELETE FROM idempotency_keys').run();

    // A difference with Alpaca stops trading: two rounds found that a cent and a share are off. It is accepted with the passkey, and Resume is a touch of its own.
    const plant = (table, row) => real.db.prepare(`INSERT INTO ${table} (${Object.keys(row)}) VALUES (${Object.keys(row).map(() => '?')})`).bind(...Object.values(row)).run();
    const FIGURES = [{ kind: 'cash', alpaca_cents: 9_999_999, pentad_cents: 10_000_000 }, { kind: 'holding', symbol: 'NOVA', alpaca_qty: '1', pentad_qty: '0' }], differences = ['cash: off', 'NOVA: off'];
    const compared = (id, at, orders = [], figures = FIGURES) => plant('job_runs', { id, step: 'reconcile', agent: 'acc', started_at: at, finished_at: at, ok: 0, created_at: at, note: JSON.stringify({ open: false, next_open: at, next_close: at, held_since: null, coins: false, differences, rounds: 2, account: { at, figures, orders, whole: true, events: figures.length ? 0 : 2 } }) });
    await compared('old', new Date(Date.now() - 180_000).toISOString());
    await plant('switch_events', { id: 'stop-apart', account_id: 'acc', state: 'on', cause: 'reconciliation', created_at: new Date().toISOString() });
    await page.reload();
    await says('NOVA: Alpaca has 1 share more.');
    await says('Nothing can be accepted yet.');
    await compared('new', new Date().toISOString());
    await button('Look again').click();
    await says('Cash: Alpaca has $0.01 less.');
    await button("Accept Alpaca's figures").click();
    await says('Accepted. You can resume trading now.');
    assert.deepEqual([(await real.db.prepare("SELECT symbol, amount_cents FROM external_events WHERE kind = 'accepted' ORDER BY rowid").all()).results, await real.db.prepare('SELECT state FROM v_switch_state').first('state')], [[{ symbol: null, amount_cents: -1 }, { symbol: 'NOVA', amount_cents: null }], 'on']);
    await button('Resume trading').click();
    await button('Resume').click();
    await button('Resume trading').waitFor({ state: 'detached' });
    assert.deepEqual([await real.db.prepare('SELECT state FROM v_switch_state').first('state'), broken], ['off', []]);

    // A stop-loss that Pentad has open and Alpaca does not list, with no figure beside it. Accepted, it ends in the records, and nothing else does.
    await real.db.prepare('DELETE FROM idempotency_keys').run(); // the limit of ten changes a minute has its own test
    const now = new Date().toISOString();
    await plant('orders', { id: 'order-gone', account_id: 'acc', client_order_id: 'gone', broker: 'fake', mode: 'paper', symbol: 'NOVA', side: 'sell', purpose: 'stop', order_type: 'stop', time_in_force: 'gtc', qty: '1', stop_price: '90', created_at: now });
    for (const status of ['created', 'accepted']) await plant('order_events', { id: `gone-${status}`, order_id: 'order-gone', status, created_at: now });
    const seen = await real.db.prepare("SELECT MAX(rowid) AS n FROM order_events WHERE order_id = 'order-gone'").first('n');
    await compared('orders', now, [{ id: 'order-gone', symbol: 'NOVA', open_at: 'pentad', seen }], []);
    await plant('switch_events', { id: 'stop-order', account_id: 'acc', state: 'on', cause: 'reconciliation', created_at: now });
    await page.reload();
    await says('NOVA: Alpaca does not list an order that Pentad has open.');
    await button("Take it off Pentad's records").click();
    await says('Accepted. You can resume trading now.');
    assert.deepEqual([(await real.db.prepare("SELECT status FROM order_events WHERE order_id = 'order-gone' ORDER BY rowid DESC LIMIT 1").first('status')), await real.db.prepare('SELECT state FROM v_switch_state').first('state'), broken], ['cancelled', 'on', []]);
    assert.ok(room.taps > 20);
    assert.deepEqual([...room.shared], []);
  } finally { await context.close(); await real.close(); }
});

/** A phone in the hand: what a computer's window does not show. */
const inHand = async ({ width = 390, height = 844, top = 0, bottom = 0 } = {}) => {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true }), page = await context.newPage();
  await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom } });
  return { context, page, see: text => page.getByText(text).first().waitFor(), path: () => page.evaluate(() => location.pathname) };
};

test('a finger that starts on a waiting notice scrolls the page, and the notice stays; a stroke to the side puts it away', async () => {
  const { context, page } = await inHand();
  await page.route('**/api/passkeys', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), notices: [{ id: 'n', kind: 'added', text: 'A passkey was added: Phone.', at: new Date().toISOString() }] } }); });
  await page.goto(`${app.base}/menu`);
  const notice = page.locator('.pop', { hasText: 'A passkey was added' }), cdp = await context.newCDPSession(page);
  await page.locator('main a[href="/settings"]').first().waitFor(); // the menu itself is there: until then the notice is drawn twice
  await notice.waitFor();
  const box = await notice.boundingBox(), x = box.x + 150, y = box.y + box.height - 10, touch = (type, ...at) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.length ? [{ x: at[0], y: at[1] }] : [] });
  // Straight, and slanted as a thumb makes it, in 12 steps of 5 px: up from where the page begins, and down from a little way in.
  for (const [aside, by, from] of [[0, -5, 0], [3, -5, 0], [-3, -5, 0], [0, 5, 40], [3, 5, 40], [-3, 5, 40]]) {
    await page.evaluate(top => window.scrollTo(0, top), from);
    await touch('touchStart', x, y - from);
    for (let k = 1; k <= 12; k++) await touch('touchMove', x + aside * k, y - from + by * k);
    await touch('touchEnd');
    await page.waitForFunction(top => Math.abs(window.scrollY - top) > 20, from);
    assert.equal(await notice.count(), 1, `${aside} to the side for every ${by}`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await touch('touchStart', x, y);
  for (let k = 1; k <= 12; k++) await touch('touchMove', x + 10 * k, y);
  await touch('touchEnd');
  await notice.waitFor({ state: 'detached' });
  await context.close();
});

test("the phone's back never leads into the screen that its own way back has just left", async () => {
  const { context, page, see, path } = await inHand();
  await page.goto(app.base);
  await see('$102,420');
  await page.getByRole('link', { name: 'Proposals', exact: true }).click();
  await page.getByRole('button', { name: 'Approve paper trade' }).click();
  await page.getByRole('button', { name: 'Confirm paper order' }).waitFor();
  await page.locator('a.back').click();
  await page.getByRole('button', { name: 'Approve paper trade' }).waitFor();
  assert.equal(await path(), '/proposals');
  await page.goBack();
  await see('$102,420');
  assert.equal(await path(), '/');
  // Opened from a notification, there is no list to go back to: the list takes the screen's place.
  await page.goto(`${app.base}/proposals/prop_demo_nova/review`);
  await page.locator('a.back').click();
  await page.getByRole('button', { name: 'Approve paper trade' }).waitFor();
  await page.goBack();
  await see('$102,420');
  assert.equal(await path(), '/');
  await context.close();
});

test("the full-screen chart: the phone's back closes it and stays on the chart, and so does Close", async () => {
  const { context, page, see, path } = await inHand(), full = page.locator('.chartcard.full'), open = page.getByRole('button', { name: 'Full screen' });
  await page.goto(`${app.base}/asset/NOVA`);
  await see('Research');
  await page.locator('a[href="/asset/NOVA/chart"]').first().click();
  for (const close of [() => page.goBack(), () => page.getByRole('button', { name: 'Close' }).click()]) {
    await open.click();
    await full.waitFor();
    await close();
    await full.waitFor({ state: 'detached' });
    assert.equal(await path(), '/asset/NOVA/chart');
  }
  await page.goBack();
  await see('Research');
  assert.equal(await path(), '/asset/NOVA');
  await context.close();
});

for (const [name, room] of [['an iPhone', { top: 47, bottom: 34 }], ['a larger iPhone', { width: 393, height: 852, top: 59, bottom: 34 }], ['a small Android', { width: 360, height: 640 }], ['one lying on its side', { width: 844, height: 390, bottom: 21 }]]) test(`the full-screen chart keeps its ranges clear of the edge on ${name}`, async () => {
  const { context, page } = await inHand(room);
  await page.goto(`${app.base}/asset/NOVA/chart`);
  await page.getByRole('button', { name: 'Full screen' }).click();
  const ranges = page.locator('.chartcard.full .ranges');
  await ranges.evaluate(e => { const f = e.closest('.full'); f.scrollTop = f.scrollHeight; }); // too low for all of it, it scrolls
  const { bottom, height } = await ranges.evaluate(e => ({ bottom: e.getBoundingClientRect().bottom, height: innerHeight }));
  assert.ok(bottom <= height - (room.bottom ?? 0), `the ranges end at ${bottom} of ${height}, with ${room.bottom ?? 0} for the home bar`);
  await context.close();
});

test('Daily run: what waits for the Owner can be read to its last word at every width, never cut with dots', async () => {
  const asks = ['A safety message of 28 Dec, 21:40 UK has reached no phone. Turn "Proposal alerts" on again on the Agents screen.', 'Nothing was researched: the AI has no key yet.'];
  for (const width of [390, 361, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 845 } }), page = await context.newPage();
    await page.route('**/api/runs/latest', async r => { const response = await r.fetch(), body = await response.json(); await r.fulfill({ response, json: { ...body, run: { ...body.run, status: 'degraded', missing: [...asks, 'What you hold at Alpaca could not be read.'] } } }); });
    await page.goto(`${app.base}/runs/latest`);
    for (const words of [...asks, 'What you hold at Alpaca could not be read.']) {
      const cut = await page.getByText(words, { exact: true }).evaluate(e => e.scrollWidth > e.clientWidth);
      assert.equal(cut, false, `${width} px: ${words}`);
    }
    await context.close();
  }
});

test('a long name of a company is there to its last letter where he confirms money and on the screens of the name', async () => {
  const { context, page, see } = await inHand(), long = 'Taiwan Semiconductor Manufacturing Company Limited';
  await page.route('**/api/**', async r => { const answer = await r.fetch(); await r.fulfill({ response: answer, body: (await answer.text()).replaceAll('Novaline Systems', long).replaceAll('Meridian Cloud', long) }); });
  for (const path of ['/proposals/prop_demo_nova/review', '/asset/NOVA', '/portfolio/MERI', '/asset/NOVA/alert']) {
    await page.goto(app.base + path);
    await see(long);
    assert.deepEqual([path, await page.getByText(long).first().evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth)], [path, true]);
  }
  await context.close();
});

/** What nobody could read: text that is cut, or that runs off the screen. */
const unread = page => page.evaluate(() => [...document.querySelectorAll('.content *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.unseen, .sections')).flatMap(e => {
  const words = document.createRange();
  words.selectNodeContents(e);
  return (getComputedStyle(e).overflowX !== 'visible' && e.scrollWidth > e.clientWidth + 1) || words.getBoundingClientRect().right > innerWidth + 1 ? [e.textContent.slice(0, 60)] : [];
}));
test('texts as long as providers and Pentad write them can be read to the end on Market news, Calendar and Notifications, at every size', async () => {
  const name = 'Taiwan Semiconductor Manufacturing Company Limited', headline = 'Example Semiconductor raises its full-year revenue forecast for the third time as orders for advanced packaging outpace the capacity it can add';
  const long = {
    '07-market-news': a => { const long = n => n && { ...n, headline, source: 'GlobeNewswire via Benzinga Pro Newsdesk', also: ['One', 'Two'], names: ['BRK.B', 'SHIB/USD'].map(symbol => ({ ...a.edition.yours[0].names[0], symbol })) }, { edition: e } = a; return { ...a, pentad: a.pentad.map(p => ({ ...p, title: headline })), outlets: a.outlets.map(o => ({ ...o, name: 'GlobeNewswire via Benzinga Pro Newsdesk' })), official: { ...a.official, records: a.official.records.map(r => ({ ...r, title: headline, office: 'European Securities and Markets Authority', names: ['BRK.B', 'SHIB/USD'] })) }, edition: { lead: long(e.lead), yours: e.yours.map(long), subjects: e.subjects.map(s => ({ ...s, first: long(s.first), next: s.next.map(long) })) } }; },
    '08-calendar': a => ({ ...a, days: a.days.map(d => ({ ...d, events: d.events.map(e => ({ ...e, title: `${name} earnings`, note: 'US Bureau of Economic Analysis · Personal Income and Outlays' })) })) }),
    '12-notifications': a => ({ ...a, items: a.items.map((n, k) => ({ ...n, title: k % 2 ? `${name} earnings` : 'Trading stopped', body: "The account does not match Pentad's records: cash, GOOGL, BRK.B and SHIB/USD. Open Agents to see what differs." })) }),
  };
  for (const width of [390, 360, 277, 180]) {
    const { context, page } = await inHand({ width });
    for (const s of SCREENS.filter(x => x.id in long)) {
      await page.unrouteAll();
      await page.route(u => u.pathname + u.search === s.api, r => r.fulfill({ json: long[s.id](s.answer) }));
      await page.goto(app.base + s.path);
      await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
      await page.evaluate(() => document.fonts.ready);
      assert.deepEqual([width, s.id, await unread(page)], [width, s.id, []]);
    }
    await context.close();
  }
});

test("no word of an outlet's name is broken in two, with the text at up to 200% (APP-305)", async () => {
  for (const [width, size] of [[390, '100%'], [320, '100%'], [390, '130%'], [360, '150%'], [320, '200%']]) {
    const context = await browser.newContext({ viewport: { width, height: 845 }, hasTouch: true, isMobile: true }), page = await context.newPage();
    await page.goto(`${app.base}/news`);
    await page.locator('.news-outlets').waitFor();
    const broken = await page.evaluate(async s => {
      document.documentElement.style.setProperty('-webkit-text-size-adjust', s);
      await document.fonts.ready;
      await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); });
      return [...document.querySelectorAll('.news-outlets b')].flatMap(({ firstChild: words }) => [...words.data.matchAll(/\S+/g)].filter(({ 0: word, index }) => {
        const range = document.createRange();
        range.setStart(words, index); range.setEnd(words, index + word.length);
        return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1;
      }).map(m => m[0]));
    }, size);
    assert.deepEqual([width, size, broken], [width, size, []]);
    await context.close();
  }
});

test("the keyboard's own key: it closes over a search, and under a passkey's name it goes on", async () => {
  const { context, page } = await inHand(), onField = () => page.evaluate(() => document.activeElement.tagName === 'INPUT');
  for (const path of ['/discover', '/orders']) {
    await page.goto(app.base + path);
    await page.getByRole('searchbox').fill('n');
    assert.equal(await onField(), true);
    await page.getByRole('searchbox').press('Enter');
    assert.deepEqual([path, await onField(), await page.getByRole('searchbox').inputValue()], [path, false, 'n']);
  }
  const asked = [];
  await page.route('**/api/passkeys', r => r.fulfill({ json: { as_of: new Date().toISOString(), mode: 'paper', sample: false, passkeys: [], ever: false, notices: [], code: false, reset: null, standing: 'ok' } }));
  await page.route('**/api/passkeys/challenge', r => { asked.push(r.request().method()); return r.fulfill({ status: 409, json: { error: { code: 'x', message: 'Asked.' } } }); });
  await page.goto(`${app.base}/agents`);
  await page.getByRole('button', { name: 'Set up', exact: true }).click();
  const name = page.getByLabel('Name of this device');
  await name.fill('');
  await name.press('Enter'); // the button is off
  await name.fill('Phone');
  await name.press('Enter');
  await page.getByText('Asked.').waitFor();
  assert.deepEqual(asked, ['POST']);
  await context.close();
});

test('what was searched and chosen is there when he comes back, and a screen opened anew begins as it is drawn', async () => {
  const { context, page, see, path } = await inHand(), box = page.getByRole('searchbox'), on = name => page.getByRole('button', { name, exact: true }).and(page.locator('[aria-pressed=true]')).waitFor();
  await page.goto(`${app.base}/discover`);
  await box.fill('nov');
  await page.getByRole('button', { name: 'US', exact: true }).click();
  await page.locator('a[href="/asset/NOVA"]').first().click();
  await see('Research');
  await page.goBack();
  await on('US');
  assert.deepEqual([await box.inputValue(), await page.locator('a[href^="/asset/"]').count()], ['nov', 1]);
  await page.reload();
  await on('US');
  await page.goto(`${app.base}/orders`);
  await box.fill('NOVA');
  await page.getByRole('button', { name: 'Pending', exact: true }).click();
  await page.locator('a[href^="/orders/"]').first().click();
  await page.locator('a.back').waitFor();
  await page.goBack();
  await on('Pending');
  assert.deepEqual([await path(), await box.inputValue()], ['/orders', 'NOVA']);
  await page.goto(`${app.base}/news`);
  await page.getByRole('button', { name: 'Your stocks', exact: true }).click();
  await on('Your stocks');
  await page.locator('a[href="/calendar"]').click();
  await see('Calendar');
  await page.locator('a.back').click(); // the way back at the top is the same step
  await on('Your stocks');
  // By a link it is another visit.
  await page.locator('.nav a').first().click();
  await see('$102,420');
  await page.goto(`${app.base}/orders`);
  await on('All');
  assert.equal(await box.inputValue(), '');
  await context.close();
});

test('an "i" scrolled under the bottom bar stays under it: there a tap is the bar\'s', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 500 } }), page = await context.newPage();
  await page.goto(`${app.base}/decisions`);
  await page.locator('#splash').waitFor({ state: 'detached' });
  await page.locator('.why-i').nth(1).waitFor();
  const hit = await page.evaluate(() => {
    const bar = document.querySelector('.nav').getBoundingClientRect(), i = [...document.querySelectorAll('.why-i')].at(-1), to = bar.top + bar.height / 2;
    window.scrollBy(0, i.getBoundingClientRect().top + i.offsetHeight / 2 - to);
    const r = i.getBoundingClientRect(), y = r.top + r.height / 2;
    return [Math.abs(y - to) < 2, document.elementFromPoint(r.left + r.width / 2, y)?.closest('.why-i, .nav')?.className];
  });
  assert.deepEqual(hit, [true, 'nav']);
  await context.close();
});

test('the eye that hides the amounts has its whole 44 by 44 px under the thumb', async () => {
  const { context, page } = await inHand();
  await page.goto(app.base);
  await opened(page);
  const eye = page.getByRole('button', { name: 'Hide amounts' });
  assert.deepEqual(await eye.evaluate(e => { const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return [[0, -21], [0, 21], [-21, 0], [21, 0]].map(([a, b]) => e.contains(document.elementFromPoint(x + a, y + b))); }), [true, true, true, true]);
  await context.close();
});

test('a push shows its title and text and nothing else, a repeat takes its place, and a tap opens the screen it is about', async () => {
  const { context, page, seen } = await open();
  await context.grantPermissions(['notifications']);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page), ids = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => ids.push(...registrations.map(r => r.registrationId)));
  await cdp.send('ServiceWorker.enable');
  while (!ids.length) await new Promise(r => { setTimeout(r, 50); });
  const shown = () => page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => ({ title: n.title, body: n.body, tag: n.tag, actions: n.actions.length, link: n.data.link })));
  const push = async (data, count) => {
    await cdp.send('ServiceWorker.deliverPushMessage', { origin: app.base, registrationId: ids[0], data });
    for (let k = 0; k < 40 && (await shown()).length < count; k++) await new Promise(r => { setTimeout(r, 50); });
  };
  const filled = { id: 'n1', title: 'KITE order filled', body: '100 shares sold at $25.10', link: '/orders/demo' };
  await push(JSON.stringify(filled), 1);
  await push(JSON.stringify(filled), 1);
  await push(JSON.stringify({ ...filled, id: 'n2', link: 'https://example.invalid/x', actions: [{ action: 'approve', title: 'Approve' }], cash: '$1' }), 2);
  await push('not what was agreed', 3);
  const all = await shown();
  assert.deepEqual(all.find(n => n.tag === 'n1'), { title: filled.title, body: filled.body, tag: 'n1', actions: 0, link: '/orders/demo' });
  assert.deepEqual([all.length, all.filter(n => n.actions).length], [3, 0]);
  assert.equal(all.find(n => !n.tag).title, 'Pentad');

  const [worker] = context.serviceWorkers();
  const tapOn = tag => worker.evaluate(async t => { const n = (await self.registration.getNotifications()).find(x => x.tag === t); self.dispatchEvent(new self.NotificationEvent('notificationclick', { notification: n })); }, tag);
  await tapOn('n1');
  await page.waitForURL(`${app.base}/orders/demo`);
  await tapOn('n2'); // someone else's address: the start of the app instead
  await page.waitForURL(`${app.base}/`);
  assert.deepEqual(seen.outside, []);
  await context.close();
});

test('a coin has a slash in its name: its screens open afresh at every form of their address, and from a notification', async () => {
  const { context, page } = await open();
  const asked = [], coin = { symbol: 'BTC/USD', sample: false };
  const answers = { asset: demoAsset('paper', 'NOVA'), bars: demoBars('paper', 'NOVA', '3M'), alerts: demoAlerts('paper', 'NOVA'), position: demoPosition('paper', 'MERI', 'All') };
  await context.route(/\/api\/(assets|positions|alerts)/, r => {
    const url = r.request().url().slice(app.base.length); asked.push(url);
    const body = url.includes('/bars') ? answers.bars : url.includes('/positions/') ? answers.position : url.includes('/alerts') ? answers.alerts : answers.asset;
    return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...body, ...coin }) });
  });
  for (const [path, title, api] of [
    ['/asset/BTC~USD', null, '/api/assets/BTC%2FUSD'], ['/asset/BTC~USD/chart', 'Advanced chart', '/api/assets/BTC%2FUSD/bars'], ['/asset/BTC~USD/alert', 'Price alert', '/api/alerts?symbol=BTC%2FUSD'], ['/portfolio/BTC~USD', null, '/api/positions/BTC%2FUSD'],
    ['/asset/BTC%2FUSD', null, '/api/assets/BTC%2FUSD'], ['/asset/BTC%2FUSD/chart', 'Advanced chart', '/api/assets/BTC%2FUSD/bars'], ['/portfolio/BTC%2FUSD', null, '/api/positions/BTC%2FUSD'],
  ]) for (const again of [false, true]) {
    asked.length = 0;
    if (again) await page.reload(); else await page.goto(app.base + path);
    await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
    assert.deepEqual([path, again, await page.getByText('There is no screen at this address.').count(), asked.some(u => u.startsWith(api))], [path, again, 0, true]);
    if (title) await page.getByRole('heading', { name: title }).waitFor();
  }
  // As the Worker writes the link of a notice about a coin.
  await page.goto(`${app.base}/menu`);
  await context.grantPermissions(['notifications']);
  await page.evaluate(async () => { await (await navigator.serviceWorker.ready).showNotification('BTC/USD moved', { tag: 'coin', data: { link: '/asset/BTC%2FUSD' } }); });
  asked.length = 0;
  await context.serviceWorkers()[0].evaluate(async () => { const n = (await self.registration.getNotifications()).find(x => x.tag === 'coin'); self.dispatchEvent(new self.NotificationEvent('notificationclick', { notification: n })); });
  await page.waitForURL(u => u.pathname.startsWith('/asset/'));
  await page.locator('[aria-busy]').first().waitFor({ state: 'detached' });
  assert.deepEqual([await page.getByText('There is no screen at this address.').count(), asked.includes('/api/assets/BTC%2FUSD')], [0, true]);
  await context.close();
});

// The sample has no proposal with a slash in its id. So the reads and changes about this one are asked of the Worker as the
// app writes them, to see that it takes the whole id, and are then answered with the sample's NOVA under that id.
test('a proposal about a coin goes the whole way: opened, reloaded, approved, confirmed, and another skipped', async () => {
  const id = 'daily-a-2026-12-28:BTC/USD:proposal', { context, page } = await open(), reached = [];
  const coin = body => JSON.parse(JSON.stringify(body).replaceAll('prop_demo_nova', id).replaceAll('"NOVA"', '"BTC/USD"'));
  await context.route(u => u.pathname.startsWith('/api/proposals'), async r => {
    const { pathname } = new URL(r.request().url()), whole = `/api/proposals/${encodeURIComponent(id)}`;
    if (pathname !== '/api/proposals') {
      assert.ok(pathname === whole || pathname.startsWith(`${whole}/`), pathname);
      const asked = await r.fetch();
      reached.push([r.request().method(), pathname.slice(whole.length), asked.status(), (await asked.json()).error?.message]);
    }
    const answer = await r.fetch({ url: `${app.base}${pathname.replace(whole, '/api/proposals/prop_demo_nova')}`, headers: { ...r.request().headers(), 'idempotency-key': randomBytes(16).toString('hex') } });
    await r.fulfill({ response: answer, json: coin(await answer.json()) });
  });
  const tap = name => page.getByRole('button', { name, exact: true }).click();
  await page.goto(`${app.base}/proposals`);
  await page.getByText('Buy BTC/USD').waitFor();
  await tap('Approve paper trade');
  await page.getByText('5 of 5 risk checks passed').waitFor();
  await page.reload();
  await page.getByText('5 of 5 risk checks passed').waitFor();
  await tap('Confirm paper order');
  await page.getByText('0 of 9.895').waitFor();
  await page.goto(`${app.base}/proposals`);
  const skipped = page.waitForResponse(q => q.url().endsWith('/skip'));
  await tap('Skip');
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  assert.deepEqual(await page.evaluate(shared, MOVES), []);
  await skipped; // after the five seconds for Undo
  await page.getByText('Skipping BTC/USD.').waitFor({ state: 'detached' });
  // These are the words of the proposal's own routes, which found no such id. An address that no route knows says only "There is nothing here."
  for (const [method, what] of [['POST', '/approve'], ['GET', ''], ['POST', '/confirm'], ['POST', '/skip']]) assert.deepEqual(reached.find(([m, w]) => m === method && w === what), [method, what, 404, method === 'GET' ? 'There is no such proposal.' : 'There is nothing here. Nothing was changed.']);
  await context.close();
});

test('with an expired sign-in, a tapped notification leads through the sign-in to its own screen', async () => {
  let signedIn = true;
  const listen = async answer => { const s = createServer((q, r) => void answer(q, r)); await new Promise(ok => { s.listen(0, '127.0.0.1', ok); }); return [s, `http://127.0.0.1:${s.address().port}`]; };
  // Stands where Cloudflare Access does: another site, which sends the browser back to the address it came from.
  const [login, there] = await listen((q, r) => { signedIn = true; r.setHeader('content-type', 'text/html'); r.end(`<a href="${new URL(q.url, 'http://x').searchParams.get('back')}">Enter the code</a>`); });
  const [front, base] = await listen(async (q, r) => {
    if (!signedIn) { r.writeHead(302, { location: `${there}/?back=${encodeURIComponent(base + q.url)}` }); r.end(); return; }
    const res = await fetch(app.base + q.url);
    r.writeHead(res.status, { 'content-type': res.headers.get('content-type') ?? 'text/plain' });
    r.end(Buffer.from(await res.arrayBuffer()));
  });
  const context = await browser.newContext();
  try {
    await context.grantPermissions(['notifications']);
    const page = await context.newPage();
    await page.goto(`${base}/menu`);
    await page.evaluate(async () => { await (await navigator.serviceWorker.ready).showNotification('KITE order filled', { tag: 'n1', data: { link: '/orders/demo' } }); });
    signedIn = false;
    await context.serviceWorkers()[0].evaluate(async () => { const [n] = await self.registration.getNotifications(); self.dispatchEvent(new self.NotificationEvent('notificationclick', { notification: n })); });
    await page.getByRole('link', { name: 'Enter the code' }).click();
    await page.waitForURL(`${base}/orders/demo`);
    await page.getByText('0 of 9.895').waitFor();
  } finally { await context.close(); for (const s of [login, front]) { s.closeAllConnections(); s.close(); } }
});

test('the buttons work against the real Worker: approve, confirm, cancel, stop and resume, a reminder, an alert, the watchlist', async () => {
  const { context, page, seen } = await open(390, SCREENS.find(s => s.id === '15-proposals')), room = await watchRoom(context);
  await page.reload();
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
  assert.ok(room.taps > 8);
  assert.deepEqual([...room.shared], []);
  await context.close();
});

// The Worker's own check comes with the Broker's routes. Until then this stands in for it, with the checks of ADR-018 section 1.
test('a new list of names, against the real Worker, database and files: the first one, the next with a held name that goes out, and one that a newer has overtaken', async () => {
  // On live data, as nothing else has lists. BROKER is the fake one here, and the last line holds that no provider was asked.
  const real = await serveApp({ source: 'live', build: false }), context = await browser.newContext({ viewport: { width: 390, height: 845 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage(), broken = [], now = new Date().toISOString(), day = now.slice(0, 10);
    page.on('pageerror', e => broken.push(String(e)));
    page.on('response', r => r.status() >= 500 && broken.push(`${r.status()} ${r.url()}`));
    await real.db.prepare("INSERT INTO accounts (id, owner_email, created_at) VALUES ('acc', 'owner@example.invalid', '2026-12-01T00:00:00Z')").run();
    /** As the build keeps one (run/let-in.ts): under a name made from the day and from what it holds. */
    const keep = async (symbols, replaces, dropped = []) => {
      const members = symbols.map((symbol, k) => ({ symbol, name: `${symbol} Inc`, group: 'us', sector: 'Other', country: 'US', exchange: 'NYSE', marketCapUsd: null, rank: k + 1, qtyStep: '1', priceStep: null, nameSource: 'alpaca' }));
      const text = JSON.stringify({ londonDate: day, rankBy: 'dollars_traded', replaces, members, dropped });
      await real.files.put(`lists/${day}-${createHash('sha256').update(text).digest('hex').slice(0, 16)}.json`, text);
    };
    const inForce = async () => (await real.db.prepare('SELECT symbol, universe_version AS version FROM universe_members WHERE valid_to IS NULL ORDER BY symbol').all()).results;
    const button = name => page.getByRole('button', { name, exact: true }), says = text => page.getByText(text).first().waitFor();
    const use = async () => { await button('Use this list').click(); await page.getByRole('alertdialog').getByRole('button', { name: 'Use this list' }).click(); };

    // Nothing yet: the first one can be asked for. A build that ended without a list says why. (Asking for real would call the providers.)
    await page.goto(`${real.base}/agents`);
    await says('There is no list of stocks yet');
    await button('Build the first list').waitFor();
    await real.db.batch([
      real.db.prepare("INSERT INTO owner_actions (id, account_id, action, subject_kind, subject_id, shown_json, created_at) VALUES ('asked', 'acc', 'universe_build', 'universe', ?, '{}', ?)").bind(`universe-asked-${day}-1`, now),
      real.db.prepare("INSERT INTO job_runs (id, step, started_at, finished_at, ok, created_at, note) VALUES (?1, 'universe', ?2, ?2, 0, ?2, 'refused: too few US companies; the one in force stays')").bind(`universe-asked-${day}-1`, now),
    ]);
    await page.reload();
    await says('The last build gave no list: too few US companies.');
    await button('Build it again').waitFor();
    await keep(['AAA', 'BBB', 'CCC'], null);
    await page.reload();
    await says(/^A list of 3 stocks? is ready$/);
    await use();
    await says('The new list is in force');
    const first = await inForce();
    assert.deepEqual(first.map(m => m.symbol), ['AAA', 'BBB', 'CCC']);

    await real.db.prepare("INSERT INTO equity_snapshots (id, account_id, taken_at, reason, value_cents, cash_cents, invested_cents, positions_json, created_at) VALUES ('s', 'acc', ?1, 'close', 1, 1, 0, ?2, ?1)").bind(now, JSON.stringify([{ symbol: 'CCC', qty: '1', price: '1', value_cents: 1 }])).run();
    await keep(['AAA', 'DDD'], first[0].version, [{ symbol: 'EEE', reason: 'no address at SEC' }]);
    await page.reload();
    await says('You hold CCC, which goes out.');
    await page.getByRole('button', { name: /^About: A list of/ }).click();
    await says('1 stock comes in, 2 go out.');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.names-top')].map(b => { b.click(); return b.textContent; })), ['Comes in1', 'Goes out2', 'Left out1']);
    await says('no address at SEC');
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.names')].map(g => [...g.querySelectorAll('.tk')].map(t => t.textContent))), [['DDD'], ['CCC', 'BBB'], ['EEE']]);
    // A newer one is kept while this one is on the screen: nothing comes in, and the newer one is there to read.
    await keep(['AAA', 'FFF'], first[0].version);
    await use();
    await says('This is not the newest list any more. Look at it again. Nothing was changed.');
    await page.getByRole('button', { name: /^Left out/ }).waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('.names-top')].map(b => b.textContent)), ['Comes in1', 'Goes out2']);
    assert.deepEqual(await inForce(), first);
    await use();
    await says('The new list is in force');
    assert.deepEqual((await inForce()).map(m => m.symbol), ['AAA', 'FFF']);
    assert.deepEqual([broken, await real.db.prepare('SELECT COUNT(*) AS n FROM raw_fetches').first('n')], [[], 0]);
  } finally { await context.close(); await real.close(); }
});

test('a virtual passkey: made on Agents, then an order is confirmed with a proof that holds, and without the phone\'s check nothing is sent', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 } });
  const page = await context.newPage();
  // A passkey needs a name for its address, and 127.0.0.1 is not one.
  const base = app.base.replace('127.0.0.1', 'localhost'), rp_id = 'localhost';
  const cdp = await context.newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });

  const head = { as_of: new Date().toISOString(), mode: 'paper', sample: false };
  const raw = t => Buffer.from(t, 'base64url'), sha = b => createHash('sha256').update(b).digest();
  const keys = new Map(), confirmed = [];
  let asked, order, failing = false;
  const state = () => ({ ...head, passkeys: [...keys].map(([id, k]) => ({ id, name: k.name, created_at: head.as_of })), ever: keys.size > 0, notices: [], code: true, reset: null, standing: 'ok' });
  const signed = (type, challenge, { client_data, authenticator_data }) => {
    const said = JSON.parse(raw(client_data)), data = raw(authenticator_data);
    assert.deepEqual([said.type, said.challenge, said.origin, said.crossOrigin ?? false], [type, challenge, base, false]);
    assert.deepEqual(data.subarray(0, 32), sha(rp_id));
    assert.equal(data[32] & 5, 5, 'user present and user verified');
    return data;
  };
  await page.route('**/api/**', async r => {
    const { pathname } = new URL(r.request().url()), method = r.request().method();
    const json = body => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (pathname === '/api/agents') return json({ ...demoAgents('paper'), sample: false });
    if (pathname === '/api/passkeys/challenge') return json({ ...head, challenge: (asked = randomBytes(32).toString('base64url')), rp_id, user_id: randomBytes(32).toString('base64url'), existing_ids: [...keys.keys()], prove: null });
    if (pathname === '/api/passkeys' && method === 'POST') {
      const made = NewPasskey.parse(r.request().postDataJSON());
      const data = signed('webauthn.create', asked, made), size = data.readUInt16BE(53);
      assert.equal(data.subarray(55, 55 + size).toString('base64url'), made.id);
      const key = data.subarray(55 + size); // CBOR: { 1: 2, 3: -7, -1: 1, -2: x, -3: y }
      assert.equal(key.length, 77);
      assert.equal(key.subarray(0, 10).toString('hex'), 'a5010203262001215820');
      keys.set(made.id, { name: made.name, key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: key.subarray(10, 42).toString('base64url'), y: key.subarray(45).toString('base64url') } }) });
      return json({ ...state(), new_code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23' });
    }
    if (pathname === '/api/passkeys/code/confirm') return json(state());
    if (pathname === '/api/passkeys') return failing ? r.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : json(state());
    if (pathname.endsWith('/challenge')) return json({ ...head, challenge: (order = randomBytes(32).toString('base64url')), rp_id, passkey_ids: [...keys.keys()], expires_at: head.as_of });
    if (pathname.endsWith('/confirm')) {
      const { proof } = ConfirmSent.parse(r.request().postDataJSON());
      const data = signed('webauthn.get', order, proof);
      confirmed.push(verify('sha256', Buffer.concat([data, sha(raw(proof.client_data))]), keys.get(proof.passkey_id).key, raw(proof.signature)));
      return json({ ...demoConfirm('paper', 'prop_demo_nova'), sample: false });
    }
    if (pathname === '/api/proposals/prop_demo_nova') return json({ ...demoProposal('paper', 'prop_demo_nova'), sample: false });
    return r.continue();
  });
  const tap = name => page.getByRole('button', { name, exact: true }).click();

  await page.goto(`${base}/agents`);
  await tap('Set up');
  await tap('Set up a passkey');
  // Shown once, so it stays whatever the list of passkeys says, and it is covered while the app is away.
  const code = page.getByText('ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23');
  await code.waitFor();
  failing = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('Passkeys could not be checked.').waitFor();
  assert.equal(await code.isVisible(), true);
  failing = false;
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  assert.equal(await code.isVisible(), false);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  assert.equal(await code.isVisible(), true);
  assert.equal(await code.evaluate(e => { getSelection().selectAllChildren(e.closest('section')); return getSelection().toString().includes('ABCD'); }), false);
  await page.getByRole('textbox', { name: 'Type or paste the code back' }).fill('abcd');
  await tap('I have saved it');
  await tap('Add another passkey');
  await page.getByText('Nothing was added. This device already has a passkey for Pentad.').waitFor();

  await page.goto(`${base}/proposals/prop_demo_nova/review`);
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await tap('Confirm paper order');
  await page.getByText(/^Nothing was sent\./).waitFor();
  assert.deepEqual(confirmed, []);
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  await tap('Confirm paper order');
  await page.getByText('0 of 9.895').waitFor();
  assert.deepEqual(confirmed, [true]);
  await context.close();
});

test('APP-011: the first page loads less JavaScript than the gate allows', () => {
  const { files, most } = firstLoad(new URL('../dist', import.meta.url).pathname);
  assert.ok(files.length > 0 && most.name); // the screens are files of their own
  assert.ok(most.bytes / 1000 < readGate(new URL('../../../gates/phase-6.yaml', import.meta.url)).thresholds.js_gzip_max_kb, `${most.bytes} bytes`);
});

test('the five labels of the bar are whole and apart, on every phone and with the text alone at up to 130% (APP-294)', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, isMobile: true, hasTouch: true }), page = await context.newPage(), wrong = [];
  await page.goto(app.base);
  await page.getByText('$102,420').first().waitFor();
  await page.evaluate(async () => { await document.fonts.ready; });
  for (const [width, text] of [[412, '100%'], [390, '100%'], [375, '100%'], [360, '100%'], [320, '100%'], [277, '100%'], [250, '100%'], [206, '100%'], [180, '100%'], [412, '130%'], [390, '130%'], [375, '130%'], [360, '130%'], [320, '130%']]) {
    await page.setViewportSize({ width, height: 845 });
    await page.evaluate(async t => { document.documentElement.style.setProperty('-webkit-text-size-adjust', t); await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }); }, text);
    const labels = await page.evaluate(() => [...document.querySelectorAll('nav a')].map(e => { const r = document.createRange(); r.selectNodeContents(e); const at = [...r.getClientRects()]; return { left: Math.min(...at.map(b => b.left)), right: Math.max(...at.map(b => b.right)) }; }));
    assert.equal(labels.length, 5);
    // Under 320 px a place is as wide as its word, and the words are smaller.
    const least = Math.min(...labels.slice(1).map((l, i) => l.left - labels[i].right));
    if (least < (width >= 320 ? 4 : 1) || labels[0].left < 0 || labels[4].right > width) wrong.push(`${width} px, text at ${text}: ${least.toFixed(1)} px between two labels, ${labels[0].left.toFixed(1)} to ${labels[4].right.toFixed(1)}`);
  }
  assert.deepEqual(wrong, []);
  await context.close();
});

/** The tap areas in the Owner's walkthrough, in the pixels of the mockup: the source of design/navigation.md. */
const AREAS = JSON.parse(readFileSync(new URL('../../../design/mockups/measurements/tap-links.json', import.meta.url), 'utf8'));
/** Areas whose control has another job in the screen's own spec, which wins over the walkthrough. By screen and left edge. */
const OTHERWISE = new Map([
  ['1 6.9', 'the heading "Watchlist" is the first of three lists, and "Edit" below it opens the watchlist (ADR-030)'],
  ['7 11.3', '"Market calendar" stands below the whole edition (ADR-040); a test of its own below'],
  ['5 323.2', 'the sliders open the filters'], ['19 97.3', '"Pending" is a filter'], ['13 13.3', '"Proposal alerts" is a switch'],
  ['5 4.1', '"All stocks" stands below the largest moves, and "Research watchlist" below that (APP-304); a test of its own below'],
  ['9 10.1', 'the chart answers in its place'], ['9 6.9', 'what is held and "Buy" stand above the research (ADR-034); a test of its own below'],
  ['9 333.2', 'the star puts it on the watchlist and takes it off, and a line says so with the way there (APP-106); a test of its own below'],
]);
/** The wordmark opened Menu in the walkthrough. Now it opens Today, and the menu has its own button (ADR-025), with a test of its own below. */
/** "Price alerts" on Menu opened NOVA's form there. Now it opens the list of all of them (APP-241). "Manager view" on Position opened the whole run, now it opens what was found on this name (APP-105). */
const leadsTo = a => (a.to === 2 && a.y_top < 6 ? 1 : a.page === 2 && a.to === 11 ? 41 : a.page === 4 && a.to === 14 ? 33 : a.to);
for (const s of SCREENS) test(`taps: ${s.id} leads from every area of the Owner's walkthrough to where he said (gate: navigation)`, async () => {
  const number = Number(s.id.slice(0, 2)), mine = AREAS.filter(a => a.page === number), wrong = [];
  assert.deepEqual([ADDRESSES.length, mine.length >= 4], [20, true]);
  const { context, page } = await open(390, s);
  await page.setViewportSize({ width: 390, height: Math.ceil(mine[0].pageH) });
  for (const a of mine.filter(x => !OTHERWISE.has(`${number} ${x.x}`))) {
    // Its middle first. Where an area is wider than the control in it, as around a back link, that control.
    const points = async () => page.evaluate(({ x, y_top: y, w, h }) => {
      const seen = new Set(), found = [[x + w / 2, y + h / 2]];
      for (let r = 0; r < 9; r++) for (let q = 0; q < 25; q++) {
        const at = [x + (w * (q + 0.5)) / 25, y + (h * (r + 0.5)) / 9], e = document.elementFromPoint(...at)?.closest('a, button');
        if (e && !seen.has(e)) { seen.add(e); found.push(at); }
      }
      return found;
    }, a);
    let there = false;
    for (let k = 0; !there; k++) {
      await page.goto(app.base + s.path);
      await page.getByText(s.figure).first().waitFor();
      await opened(page);
      const point = (await points())[k];
      if (!point) break;
      // A button goes on once the Worker has answered it ("Save watchlist"), and a busy machine takes its time for that. A link needs nobody.
      const asks = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest('button') != null, point);
      await page.mouse.click(...point);
      for (let t = 0; t < (asks ? 125 : 10) && !(there = screenAt(page.url()) === leadsTo(a)); t++) await new Promise(r => { setTimeout(r, 40); });
    }
    if (!there) wrong.push(`${a.x}, ${a.y_top} (${a.w} x ${a.h}) does not lead to screen ${leadsTo(a)}`);
  }
  assert.deepEqual(wrong, []);
  await context.close();
});

test('taps: 05-discover leads from what has moved on it to where the walkthrough said (gate: navigation)', async () => {
  const { context, page } = await open(390, SCREENS.find(s => s.id === '05-discover'));
  await page.getByRole('main').getByRole('link', { name: /^Research watchlist/ }).click();
  await page.waitForURL(u => u.pathname === '/watchlist');
  await context.close();
});

test('taps: 09-asset leads from what has moved on it to where the walkthrough said (gate: navigation)', async () => {
  const { context, page } = await open(390, SCREENS.find(s => s.id === '09-asset')), here = page.url();
  for (const [name, to] of [['Advanced chart', '/asset/NOVA/chart'], [/^Fundamentals/, '/news'], [/^Technicals/, '/asset/NOVA/chart'], [/^Buy NOVA/, '/proposals']]) {
    await page.goto(here);
    await page.getByRole('main').getByRole('link', { name }).click();
    await page.waitForURL(u => u.pathname === to);
  }
  await context.close();
});

test('APP-016, APP-106, APP-310: a real finger draws the page down and the menu in and out, and the star leads to the watchlist', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, hasTouch: true, isMobile: true }), page = await context.newPage(), cdp = await context.newCDPSession(page);
  const stroke = fingerOf(cdp), menu = page.getByRole('dialog', { name: 'Menu' });
  let asked = 0, loads = 0;
  page.on('request', r => { if (r.url().endsWith('/api/today')) asked++; if (r.isNavigationRequest()) loads++; });
  await page.goto(app.base); await page.locator('#splash').waitFor({ state: 'detached' }); await page.getByText('$102,420').first().waitFor();
  asked = loads = 0;
  await stroke(195, 130, 0, 220);
  await page.locator('.pull').waitFor({ state: 'detached' });
  assert.deepEqual([asked, loads, await page.locator('.sk').count()], [1, 0, 0]);
  await stroke(30, 640, 0, -200); assert.equal(await menu.count(), 0, 'a scroll');
  await page.evaluate(() => window.scrollTo(0, 0));
  await stroke(30, 640, 170, 4); await menu.waitFor();
  await stroke(290, 400, -170, 4); await menu.waitFor({ state: 'detached' });
  await page.goto(`${app.base}/asset/NOVA`);
  const star = pressed => page.getByRole('button', { name: 'NOVA in your watchlist', pressed });
  await star(true).tap(); await page.getByText('NOVA is off your watchlist.').waitFor();
  await star(false).tap(); await page.getByText('NOVA is on your watchlist.').waitFor(); await star(true).waitFor();
  await page.getByRole('link', { name: 'See it' }).tap(); await page.waitForURL(u => u.pathname === '/watchlist');
  await context.close();
});

test('APP-310: a newer version comes in when the page is drawn down, and never over a field with something in it or a list that is not saved', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await context.newPage(), stroke = fingerOf(await context.newCDPSession(page));
  await page.goto(`${app.base}/asset/NOVA`); await page.locator('#splash').waitFor({ state: 'detached' }); await page.locator('.finger').waitFor();
  const seen = await newerIsOut(page), draw = async () => { await page.evaluate(() => window.scrollTo(0, 0)); Object.assign(seen, { looks: 0, loads: 0 }); await stroke(195, 560, 0, 220); };
  const again = page.waitForEvent('load'); await draw(); await again; // nothing stands here but a chart
  assert.deepEqual(seen, { looks: 1, loads: 1 });
  const stays = async () => { await page.locator('#splash').waitFor({ state: 'detached' }); await draw(); await page.locator('.pull').waitFor(); await page.locator('.pull').waitFor({ state: 'detached' }); assert.deepEqual(seen, { looks: 1, loads: 0 }); };
  await page.goto(`${app.base}/discover`); await page.getByRole('searchbox').fill('luma'); await stays();
  assert.equal(await page.getByRole('searchbox').inputValue(), 'luma');
  await page.goto(`${app.base}/watchlist`); await page.getByRole('button', { name: 'Reorder' }).tap(); await page.getByRole('button', { name: 'MERI up' }).tap(); await stays();
  await page.getByText('Not saved yet.').waitFor();
  await context.close();
});

test('APP-303: a finger across a line reads its prices, up and down stays the page\u2019s, and on a holding a tap still opens the big chart', async () => {
  const { context, page } = await open(390, SCREENS.find(s => s.id === '09-asset')), tag = page.locator('.fg-tag'), box = () => page.locator('.finger').first().boundingBox();
  const across = async (from, to) => { const b = await box(); await page.mouse.move(b.x + b.width * from, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width * to, b.y + b.height / 2, { steps: 6 }); };
  await across(0.3, 0.6);
  const first = await tag.textContent(), b = await box(), at = await page.evaluate(() => {
    const of = s => { const { left, right, width } = document.querySelector(s).getBoundingClientRect(); return { left, right, middle: left + width / 2 }; };
    return { dot: of('.fg-dot'), tag: of('.fg-tag'), price: getComputedStyle(document.querySelector('.priceline')).visibility, way: getComputedStyle(document.querySelector('.finger')).touchAction };
  });
  assert.ok(Math.abs(at.dot.middle - (b.x + b.width * 0.6)) < 5, 'the dot is under the finger');
  assert.deepEqual([at.price, at.way, at.tag.left >= 0 && at.tag.right <= 390], ['hidden', 'pan-y', true]);
  await page.mouse.move(b.x + b.width * 0.9, b.y + 20, { steps: 4 });
  assert.notEqual(await tag.textContent(), first);
  await page.mouse.move(b.x + b.width + 10, b.y + 20, { steps: 4 }); // beside the picture the last one stands
  assert.match(await tag.textContent(), /28 Dec$/);
  await page.mouse.up();
  await tag.waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.priceline')).visibility), 'visible');
  await page.mouse.move(b.x + b.width / 2, b.y + 40);
  await page.mouse.down();
  assert.equal(await tag.count(), 0); // it may be the beginning of a scroll
  await page.mouse.up();
  await tag.waitFor(); // a tap shows its price for a moment
  await tag.waitFor({ state: 'detached' });
  await page.goto(`${new URL(page.url()).origin}/portfolio/MERI`);
  await page.locator('.finger').waitFor();
  const here = page.url();
  await across(0.3, 0.7);
  assert.match(await tag.textContent(), /^\$/);
  await page.mouse.up();
  await tag.waitFor({ state: 'detached' });
  assert.equal(page.url(), here);
  await page.getByRole('link', { name: 'Advanced chart' }).click();
  await page.waitForURL(u => u.pathname === '/asset/MERI/chart');
  // The portfolio's own line: its legend makes room, and a tap leads where it did.
  for (const [to, leads] of [['/', '/scorecard'], ['/scorecard', null]]) {
    await page.goto(`${new URL(page.url()).origin}${to}`);
    await page.locator('.finger').waitFor();
    await page.locator('#splash').waitFor({ state: 'detached' });
    await across(0.2, 0.5);
    const over = await page.evaluate(() => { const [a, b] = ['.legend', '.fg-tag'].map(s => document.querySelector(s).getBoundingClientRect()); return [getComputedStyle(document.querySelector('.legend')).visibility, Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 8]; });
    assert.deepEqual([to, ...over], [to, 'hidden', true]);
    await page.mouse.up();
    await tag.waitFor({ state: 'detached' });
    if (leads) { await page.getByRole('link', { name: 'Scorecard', exact: true }).first().click(); await page.waitForURL(u => u.pathname === leads); }
  }
  await context.close();
});

test('taps: 07-market-news has every section within reach of a finger at every width, and the calendar at its end (gate: navigation)', async () => {
  const { context, page } = await open(390, SCREENS.find(s => s.id === '07-market-news'));
  for (const width of [390, 320, 180]) {
    await page.setViewportSize({ width, height: 845 });
    // What the other tests leave out because it scrolls: each one comes whole into view, or from its first letter where it is wider than the page.
    const hidden = await page.evaluate(() => {
      const row = document.querySelector('.sections');
      return [...row.children].filter(e => { row.scrollLeft = e.offsetLeft - 12; const { left, right, width: wide } = e.getBoundingClientRect(); return left < -1 || (right > innerWidth + 1 && wide < innerWidth - 24); }).map(e => e.textContent);
    });
    assert.deepEqual([width, hidden, await page.locator('.sections button').count() >= 4], [width, [], true]);
  }
  await page.getByRole('main').getByRole('link', { name: 'Market calendar' }).click();
  await page.waitForURL(u => u.pathname === '/calendar');
  await context.close();
});

test('the menu over a screen: opened by its button, closed by the phone\u2019s back, Escape, a tap outside and its own button, and the screen stands as it was', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 500 } }), page = await context.newPage();
  const menu = page.getByRole('dialog', { name: 'Menu' }), button = page.getByRole('button', { name: 'Menu', exact: true });
  await page.goto(app.base);
  await page.getByText('$102,420').waitFor();
  await opened(page);
  await page.evaluate(() => window.scrollTo(0, 200)); // the button is in reach there too (APP-022)
  const steps = await page.evaluate(() => history.length);
  for (const close of [() => page.goBack(), () => page.keyboard.press('Escape'), () => page.mouse.click(375, 250), () => page.getByRole('button', { name: 'Close menu' }).click()]) {
    await button.click();
    await menu.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Close menu'); // and not the search: no keyboard comes up by itself
    await close();
    await menu.waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => [document.activeElement.getAttribute('aria-label'), window.scrollY, location.pathname]), ['Menu', 200, '/']);
  }
  assert.ok(await page.evaluate(() => history.length) <= steps + 1);
  await context.close();
});

test('what is wrong stands in one line under the top bar on every main screen, whole at every width, stays there while the rest scrolls, and leads on (APP-262)', async () => {
  const words = 'No working stop-loss: NOVA and 2 more, and 1 more', holds = ['NOVA', 'MERI', 'BTC/USD'].map(symbol => ({ symbol, placing: false }));
  for (const id of ['01-today', '02-menu', '03-portfolio', '04-position', '07-market-news', '15-proposals', '20-scorecard']) {
    const s = SCREENS.find(x => x.id === id), context = await browser.newContext({ viewport: { width: 390, height: 500 } }), page = await context.newPage();
    await page.route('**/api/now', async r => { const response = await r.fetch(); await r.fulfill({ response, json: { ...await response.json(), safety: { why: null, buys_stopped: true, no_stop: holds } } }); });
    await page.goto(app.base + s.path);
    await opened(page);
    await page.getByText(s.figure).first().waitFor();
    await page.getByText(words).waitFor();
    await page.evaluate(() => { const room = document.createElement('div'); room.style.height = '1200px'; document.querySelector('.content').append(room); });
    for (const width of [390, 320, 180]) for (const y of [0, 600]) {
      await page.setViewportSize({ width, height: 500 });
      await page.evaluate(to => window.scrollTo(0, to), y);
      await page.waitForTimeout(60);
      assert.deepEqual({ id, width, y, ...await page.evaluate(() => {
        const line = document.querySelector('.safe'), a = line.querySelector('a'), r = line.getBoundingClientRect(), bar = document.querySelector('.hdr').getBoundingClientRect(), mid = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { under: Math.round(r.top - bar.bottom), inSight: r.top >= 0 && r.bottom < window.innerHeight, cut: a.scrollWidth > a.clientWidth, onTop: line.contains(mid), sideways: document.documentElement.scrollWidth - window.innerWidth, tall: a.offsetHeight >= 36 };
      }) }, { id, width, y, under: 0, inSight: true, cut: false, onTop: true, sideways: 0, tall: true });
    }
    await page.setViewportSize({ width: 390, height: 845 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.evaluate(axe);
    assert.deepEqual(await faults(page), []);
    await page.locator('.safe a').click();
    await page.waitForURL(app.base + (id === '03-portfolio' ? '/agents' : '/portfolio'));
    await context.close();
  }
});

test('a notice about a passkey lies over neither the line that says what is wrong nor the bar below (APP-262)', async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 640 } }), page = await context.newPage();
  await page.route('**/api/passkeys', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), notices: [{ id: 'n', kind: 'added', text: 'A passkey was added: Phone.', at: new Date().toISOString() }] } }); });
  await page.route('**/api/now', async r => { const a = await r.fetch(); await r.fulfill({ response: a, json: { ...await a.json(), safety: { why: null, buys_stopped: false, no_stop: [{ symbol: 'NOVA', placing: false }] } } }); });
  await page.goto(`${app.base}/menu`);
  await page.locator('main a[href="/settings"]').first().waitFor();
  const notice = page.locator('.pop', { hasText: 'A passkey was added' });
  await notice.waitFor();
  await page.getByText('No working stop-loss: NOVA').waitFor();
  await notice.evaluate(n => Promise.all(n.getAnimations({ subtree: true }).filter(a => a.effect.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))));
  const box = s => page.locator(s).first().boundingBox(), n = await notice.boundingBox();
  for (const s of ['.safe', 'nav']) { const o = await box(s); assert.ok(n.y + n.height <= o.y + 0.5 || n.y >= o.y + o.height - 0.5, `${s} ${JSON.stringify([n, o])}`); }
  await context.close();
});

test('nothing stands under the bar at the top: not the stop button that the menu jumps to, not a control reached with the keyboard; the open menu and the full-screen chart lie over it, a notice goes behind it', async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 500 } }), page = await context.newPage();
  const clear = e => { const r = e.getBoundingClientRect(); return r.top >= document.querySelector('.hdr').getBoundingClientRect().bottom && r.bottom <= document.querySelector('nav').getBoundingClientRect().top; };
  const top = () => page.evaluate(() => document.elementFromPoint(160, 20).closest('.topbar, dialog, .full, .keynews')?.className ?? null);
  await page.route('**/api/passkeys', async r => { const response = await r.fetch(); await r.fulfill({ response, json: { ...await response.json(), ever: true, code: false } }); });
  await page.goto(`${app.base}/agents`);
  await page.getByText('You have no recovery code.').waitFor();
  assert.equal(await top(), 'keynews'); // at the top of the page the notice stands above the bar
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('dialog a[href="/agents#stop"]').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.scrollY > 100);
  assert.equal(await page.locator('#stop + *').evaluate(clear), true);
  assert.equal(await top(), 'topbar over');
  await page.getByRole('button', { name: 'Menu', exact: true }).click(); // it is in reach from here too
  assert.match(await top(), /^drawer/);
  await page.getByRole('button', { name: 'Close menu' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  // Back up with the keyboard: each control that is reached is wholly in sight.
  await page.locator('#stop + *').focus();
  const hidden = [];
  for (let k = 0; k < 12; k++) {
    await page.keyboard.press('Shift+Tab');
    const [name, seen] = await page.evaluate(() => { const e = document.activeElement, r = e.getBoundingClientRect(); return [e.textContent, e.closest('.hdr, nav, .keynews') !== null || r.top >= document.querySelector('.hdr').getBoundingClientRect().bottom]; });
    if (!seen) hidden.push(name);
  }
  assert.deepEqual(hidden, []);
  await page.goto(`${app.base}/asset/NOVA/chart`);
  await page.getByRole('button', { name: 'Full screen' }).click();
  await page.evaluate(() => window.scrollTo(0, 300));
  assert.match(await top(), /full/);
  await context.close();
});

test('the menu leads to the stop button also while the screen under it still loads, and a step elsewhere forgets it', async () => {
  const context = await browser.newContext({ viewport: { width: 320, height: 500 } }), page = await context.newPage();
  let answer; const held = new Promise(done => { answer = done; });
  await page.route('**/api/agents', async r => { await held; await r.continue(); });
  await page.goto(`${app.base}/agents`);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('dialog a[href="/agents#stop"]').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#stop').count(), 0);
  answer();
  await page.waitForFunction(() => window.scrollY > 100);
  await context.close();
  // Another screen is opened before it has loaded: when Agents is opened from there, it begins at its top.
  const second = await browser.newContext({ viewport: { width: 320, height: 500 } }), other = await second.newPage();
  await other.route('**/api/agents', () => {});
  await other.goto(`${app.base}/agents`);
  await other.getByRole('button', { name: 'Menu', exact: true }).click();
  await other.locator('dialog a[href="/agents#stop"]').click();
  await other.getByRole('dialog').waitFor({ state: 'hidden' });
  await other.locator('nav a[href="/"]').click();
  await other.unroute('**/api/agents');
  await other.locator('nav a[href="/agents"]').click();
  await other.locator('#stop').waitFor({ state: 'attached' });
  await other.waitForTimeout(300);
  assert.equal(await other.evaluate(() => window.scrollY), 0);
  await second.close();
});

test('signing out from the menu in one of two tabs leaves nothing on the phone but the choice to hide amounts, also when both are put away (APP-023)', async () => {
  const { context, page } = await open(320), other = await context.newPage(), left = p => p.evaluate(() => Object.keys(window.localStorage));
  await page.evaluate(() => window.localStorage.setItem('pentad:hide-amounts', '1'));
  await other.goto(`${app.base}/agents`);
  await other.getByText('Stop all trading').waitFor();
  assert.ok((await left(page)).length > 4);
  // What Cloudflare does stands in: its sign-out, and from then on a refusal.
  let ended = false;
  const changes = [];
  page.on('request', r => { if (r.method() !== 'GET') changes.push(r.url()); });
  await context.route('**/cdn-cgi/access/logout', r => { ended = true; return r.fulfill({ status: 200, body: '' }); });
  await context.route('**/api/**', r => (ended ? r.fulfill({ status: 401, json: {} }) : r.continue()));
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('alertdialog').waitFor();
  await page.goBack(); // the phone's back closes the question with the menu, and nothing else happens
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  assert.deepEqual([await page.getByRole('alertdialog').count(), ended], [0, false]);
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
  await page.getByText('You are signed out.').waitFor();
  await other.getByText('This phone is cleared.').waitFor();
  assert.deepEqual([await other.getByText('Agents').count(), changes], [0, []]);
  for (const p of [page, other]) {
    await p.locator('body').click({ position: { x: 5, y: 700 } });
    await p.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new window.Event('visibilitychange')); window.dispatchEvent(new window.Event('pagehide')); });
  }
  await page.waitForTimeout(300);
  assert.deepEqual(await left(page), ['pentad:hide-amounts']);
  await page.evaluate(axe);
  assert.deepEqual(await faults(page), []);
  await page.goBack(); // back shows nothing of before
  await page.waitForTimeout(300);
  assert.equal(await page.getByText('Watchlist').count(), 0);
  await page.goForward();
  // Opened again it is Today with the menu closed, though the menu was open when it was left.
  await context.unroute('**/api/**');
  await page.getByRole('button', { name: 'Open Pentad' }).click();
  await page.getByText('Watchlist').first().waitFor({ state: 'attached' });
  assert.equal(await page.getByRole('dialog').count(), 0);
  await context.close();
});

test('two quick taps go back one step, not two: out of the menu, to the stop button, on a back link and out of the full-screen chart', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 } }), page = await context.newPage();
  const at = () => new URL(page.url()).pathname, settle = () => page.evaluate(() => new Promise(done => { setTimeout(done, 300); }));
  const menu = async () => { await page.getByRole('button', { name: 'Menu', exact: true }).click(); await page.getByRole('dialog').getByText('Complete').waitFor(); };
  /** Two taps in one breath: the second comes before the browser has gone back. */
  const twice = target => target.evaluate(e => { e.click(); e.click(); });
  await page.goto(`${app.base}/orders`);
  await page.getByText('$4,096.53').waitFor();
  await page.getByRole('navigation').getByText('Agents').click();
  await page.getByText('Stop all trading').waitFor();
  for (const target of [() => page.getByRole('button', { name: 'Close menu' }), () => page.locator('dialog'), () => page.locator('dialog a[href="/agents#stop"]')]) {
    await menu();
    await twice(target());
    await settle();
    assert.deepEqual([at(), await page.getByRole('dialog').count()], ['/agents', 0]);
  }
  await menu();
  await twice(page.locator('dialog a[href="/watchlist"]'));
  await settle();
  assert.equal(at(), '/watchlist');
  await twice(page.locator('.back'));
  await settle();
  assert.equal(at(), '/'); // it was opened from Agents, so its own way back takes its place
  await page.goto(`${app.base}/asset/NOVA`);
  await page.getByRole('link', { name: 'Advanced chart' }).first().click();
  await page.getByRole('button', { name: 'Full screen' }).click();
  await twice(page.getByRole('button', { name: 'Close', exact: true }));
  await settle();
  assert.equal(at(), '/asset/NOVA/chart');
  await twice(page.locator('.back'));
  await settle();
  assert.equal(at(), '/asset/NOVA');
  await context.close();
});

test('the menu leads to every place on Menu, by itself or by its search, and back leads to where it was opened, not into it', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 } }), page = await context.newPage();
  const linksOf = root => page.locator(root).evaluateAll(all => [...new Set(all.map(a => a.getAttribute('href')))].sort());
  await page.goto(`${app.base}/menu`);
  await page.getByText('Complete').waitFor();
  const onPage = await linksOf('main .content a, main a');
  await page.goto(`${app.base}/scorecard`);
  await page.getByText('24 of 42 calls correct').waitFor();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('dialog').getByText('Complete').waitFor();
  const inMenu = await linksOf('dialog a');
  // What another screen leads to is not in the list (APP-202), and the search finds it by its name.
  const others = onPage.filter(to => to !== '/' && !inMenu.includes(to));
  assert.ok(others.includes('/allocation'));
  assert.deepEqual(inMenu.filter(to => !onPage.includes(to)), ['/agents#stop', '/menu']);
  await page.goBack(); // closes it
  await page.goto(`${app.base}/menu`);
  await page.getByText('Complete').waitFor();
  const names = new Map(await page.locator('main a').evaluateAll(all => all.map(a => [a.getAttribute('href'), a.querySelector('b')?.textContent])));
  for (const to of [...inMenu, ...others]) {
    await page.goto(`${app.base}/scorecard`);
    await page.getByText('24 of 42 calls correct').waitFor();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('dialog').getByText('Complete').waitFor();
    if (others.includes(to)) await page.getByRole('searchbox').fill(names.get(to));
    await page.locator(`dialog :is(nav, .drawer-foot) a[href="${to}"]`).click();
    await page.waitForURL(app.base + to);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.goBack();
    await page.getByText('24 of 42 calls correct').waitFor();
    assert.deepEqual([new URL(page.url()).pathname, await page.getByRole('dialog').count()], ['/scorecard', 0]);
  }
  await context.close();
});

test('the way to \u201cStop all trading\u201d shows that button, from Agents too, and changes nothing', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 500 } }), page = await context.newPage(), sent = [];
  page.on('request', r => { if (r.method() !== 'GET') sent.push(r.url()); });
  const stop = page.getByRole('button', { name: 'Stop all trading' });
  const seen = () => stop.evaluate(e => { const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight - 64; });
  for (const from of ['/proposals', '/agents']) {
    await page.goto(app.base + from);
    await page.locator('[aria-busy]').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('link', { name: /^Go to/ }).click();
    await stop.waitFor();
    for (let t = 0; t < 40 && !(await seen()); t++) await new Promise(done => { setTimeout(done, 50); });
    assert.deepEqual([from, await seen(), await page.getByRole('dialog').count(), await page.getByRole('alertdialog').count()], [from, true, 0, 0]);
  }
  assert.deepEqual(sent, []);
  await context.close();
});

test('the header and the menu fit from 180 to 430 px: 44 px for the menu button, the word Pentad and the mode always there, nothing over another', async () => {
  const { context, page, seen } = await open(390, SCREENS[0]);
  for (const width of [180, 241, 257, 277, 320, 359, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 845 });
    const found = await page.evaluate(() => {
      const box = s => { const { left, right, top, bottom } = document.querySelector(s).getBoundingClientRect(); return { left, right, top, bottom }; };
      const all = ['.menubtn', '.wordmark', '.paper', '.bell'].map(box), b = all[0];
      const over = all.flatMap((x, k) => all.slice(k + 1).filter(y => x.left < y.right - 0.5 && y.left < x.right - 0.5 && x.top < y.bottom - 0.5 && y.top < x.bottom - 0.5 && k > 0));
      return { button: [b.right - b.left, b.bottom - b.top], over: over.length, off: all.filter(x => x.left < 0 || x.right > innerWidth || x.right - x.left < 9).length };
    });
    assert.deepEqual({ width, ...found }, { width, button: [44, 44], over: 0, off: 0 });
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('dialog').getByText('Complete').waitFor();
    assert.deepEqual({ width, wide: await page.evaluate(() => { const d = document.querySelector('.drawer'); return [d.scrollWidth - d.clientWidth, [...d.querySelectorAll('.mrow b')].filter(e => e.scrollWidth > e.clientWidth).length]; }) }, { width, wide: [0, 0] });
    // The foot stays in sight wherever the list stands: what stops trading first, what signs out after it, 44 px each and apart.
    const foot = await page.evaluate(() => [0, 9999].map(top => {
      const d = document.querySelector('.drawer'); d.scrollTop = top;
      const [stop, leave] = [...d.querySelectorAll('.drawer-foot > .mrow')].map(e => e.getBoundingClientRect());
      return [stop, leave].every(r => r.top >= 0 && r.bottom <= innerHeight && r.right <= d.clientWidth && r.height >= 44) && (leave.left - stop.right > 9 || leave.top >= stop.bottom);
    }));
    assert.deepEqual({ width, foot }, { width, foot: [true, true] });
    if (width === 390) {
      await page.evaluate(axe);
      assert.deepEqual(await page.evaluate(async () => (await window.axe.run('dialog')).violations.map(v => v.id)), []);
    }
    await page.goBack();
    await page.getByRole('dialog').waitFor({ state: 'detached' });
  }
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});

test('with only the text made larger the top bar stays on the page, a row to another screen keeps its arrow, and a value of seven digits shows each of them on one line', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, isMobile: true, hasTouch: true }), page = await context.newPage();
  for (const [api, change] of [['today', x => ({ ...x, portfolio: { ...x.portfolio, value_cents: 102_420_000 } })], ['portfolio', x => ({ ...x, value_cents: 102_420_000 })]]) {
    await page.route(`**/api/${api}`, async r => { const response = await r.fetch(); await r.fulfill({ response, json: change(await response.json()) }); });
  }
  for (const [width, size] of [[390, '130%'], [360, '130%'], [320, '130%'], [390, '150%'], [320, '200%']]) {
    await page.setViewportSize({ width, height: 845 });
    for (const path of ['/', '/portfolio']) {
      await page.goto(app.base + path);
      await page.getByText(/^\$1,024,200/).waitFor();
      // A phone has its text size before it draws. Here it comes after, so the figure is asked to look again.
      await page.evaluate(async s => { document.documentElement.style.setProperty('-webkit-text-size-adjust', s); await document.fonts.ready; window.dispatchEvent(new Event('resize')); }, size);
      const found = await page.evaluate(() => {
        const hero = document.querySelector('.hero'), digits = document.createRange(), right = e => e.getBoundingClientRect().right;
        digits.selectNodeContents(hero);
        return {
          grown: parseFloat(getComputedStyle(document.querySelector('nav a span')).fontSize) > 13, value: digits.getBoundingClientRect().right <= right(hero) + 1 && digits.getClientRects().length === 1,
          bar: [...document.querySelectorAll('.topbar .hdr > *')].every(e => right(e) <= innerWidth), arrows: [...document.querySelectorAll('.linkrow')].every(r => right(r.lastElementChild) <= right(r) && r.lastElementChild.getBoundingClientRect().width >= 18),
        };
      });
      // At half as large again and more, the mode and the bell need more than one line has.
      assert.deepEqual({ width, size, path, ...found, bar: size === '130%' ? found.bar : true }, { width, size, path, grown: true, value: true, bar: true, arrows: true });
    }
  }
  await context.close();
});

eachScreen(SCREENS);

test('while Pentad opens its mark stands over a page that loads beneath it, refused by no policy; a reload and a screen of its own do not have it (APP-257)', async () => {
  const context = await browser.newContext({ viewport: { width: 390, height: 845 }, serviceWorkers: 'block' }), page = await context.newPage(), errors = [], splash = page.locator('#splash');
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto(app.base, { waitUntil: 'commit' });
  await splash.waitFor({ state: 'attached' });
  await page.waitForFunction(() => getComputedStyle(document.getElementById('splash')).position === 'fixed');
  assert.deepEqual(await splash.evaluate(e => { const { width, height } = e.getBoundingClientRect(); return [width, height, getComputedStyle(e).backgroundColor === getComputedStyle(document.documentElement).backgroundColor]; }), [390, 845, true]);
  await page.getByText('$102,420').waitFor({ state: 'attached' });
  await splash.waitFor({ state: 'detached' });
  // How long it was there, counted by the page itself. A slow machine may load for longer, and then it goes with the first drawing.
  assert.ok(await page.evaluate(() => performance.now()) >= 700);
  await page.reload();
  await page.getByText('$102,420').waitFor();
  assert.equal(await splash.count(), 0);
  await page.goto(`${app.base}/proposals`);
  await page.getByRole('heading', { name: 'Proposals' }).waitFor();
  assert.equal(await splash.count(), 0);
  assert.deepEqual(errors, []);
  await context.close();
});

test('Market news: the row of subjects stays under the bar while the stories scroll, a tap on it keeps it in place, and nothing that is jumped to stands under it (APP-313)', async () => {
  for (const [width, size, top, stopped] of [[390, '100%', 0, false], [390, '100%', 47, true], [360, '130%', 47, false], [320, '200%', 0, false], [320, '100%', 0, true]]) {
    const { context, page } = await inHand({ width, height: 800, top }), how = { width, size, stopped };
    // Trading is stopped: one more line stands in the bar. Otherwise there is none, also on a slow machine.
    const now = await (await fetch(`${app.base}/api/now`)).json();
    await page.route('**/api/now*', r => r.fulfill({ json: { ...now, stopped } }));
    await page.goto(`${app.base}/news`);
    await page.locator('.news-outlets').waitFor();
    if (stopped) await page.locator('.safe').waitFor();
    await opened(page);
    await page.evaluate(async t => { document.documentElement.style.setProperty('-webkit-text-size-adjust', t); await document.fonts.ready; }, size);
    const at = async to => page.evaluate(async y => {
      if (y !== null) window.scrollTo(0, y);
      await new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))); });
      const row = document.querySelector('.sections'), r = row.getBoundingClientRect(), covered = [];
      for (let x = 4; x < r.width - 4; x += 12) for (let h = r.top + 5; h < r.bottom - 2; h += 8) if (!document.elementFromPoint(r.left + x, h)?.closest(".sections")) covered.push([x, h]);
      return { gap: Math.round(r.top - document.querySelector('.topbar').getBoundingClientRect().bottom), line: getComputedStyle(row).boxShadow !== 'none', covered, scrolled: window.scrollY > 300 };
    }, to);
    assert.equal((await at(0)).line, false);
    assert.deepEqual({ ...how, ...await at(900) }, { ...how, gap: 0, line: true, covered: [], scrolled: true });
    // A subject in the row: its first story is right under the row, which hasn't moved, neither at the tap nor once the stories are there.
    await page.locator('.sections').getByRole('button', { name: 'Markets', exact: true }).click();
    assert.equal((await at(null)).gap, 0);
    await page.waitForFunction(() => document.querySelector('.sections ~ * .news-story'));
    const after = await at(null), first = await page.evaluate(() => document.querySelector('.sections ~ * :is(h3, b, a)').getBoundingClientRect().top - document.querySelector('.sections').getBoundingClientRect().bottom);
    assert.deepEqual([how, after.gap, after.covered, first >= 0 && first < 60 ? 'right under it' : first], [how, 0, [], 'right under it']);
    assert.equal(await page.locator('.safe').count(), stopped ? 1 : 0);
    // By keyboard, upwards: what is reached stands in sight, and not under the row.
    await page.locator('.sections').getByRole('button', { name: 'All', exact: true }).click();
    await page.locator('.news-outlets').waitFor();
    await at(1_500);
    const under = await page.evaluate(() => [...document.querySelectorAll('.content :is(a, button)')].filter(e => !e.closest('.topbar, .sections')).reverse().flatMap(e => { e.focus(); const { top: y, height } = e.getBoundingClientRect(); return height && y < document.querySelector('.sections').getBoundingClientRect().bottom - 1 ? [e.textContent] : []; }));
    assert.deepEqual([how, under], [how, []]);
    await context.close();
  }
});

test("the phone's back at the beginning of the app is told first, and only a second one leaves (APP-314)", async () => {
  // Chrome on Android gives the step back to the newest CloseWatcher, and so does Escape in every Chromium: that is what stands in for it here.
  const { context, page, see, path } = await inHand(), told = page.getByText('Press back again to leave Pentad.'), nav = name => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
  await page.goto(app.base);
  await see('$102,420');
  await opened(page);
  await page.keyboard.press('Escape');
  await told.waitFor();
  const box = await told.boundingBox(), bar = await page.getByRole('navigation', { name: 'Main' }).boundingBox();
  assert.ok(box.y + box.height <= bar.y);
  await page.evaluate(axe);
  assert.deepEqual(await faults(page), []);
  await told.waitFor({ state: 'detached', timeout: 5_000 });
  // It asks again after that, and not on a screen that has another one behind it.
  await page.keyboard.press('Escape');
  await told.waitFor();
  await nav('News').click();
  await see('Market calendar');
  assert.equal(await told.count(), 0);
  await nav('Agents').click();
  await see('Stop all trading');
  await page.keyboard.press('Escape');
  assert.equal(await told.count(), 0);
  // Today again is the beginning again: nothing of the app lies behind it.
  await nav('Today').click();
  await see('$102,420');
  await page.waitForFunction(() => location.pathname === '/' && history.state === null);
  await page.keyboard.press('Escape');
  await told.waitFor();
  assert.equal(await path(), '/');
  // What lies over the page comes first: the menu closes, and the app stays.
  await told.waitFor({ state: 'detached', timeout: 5_000 });
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('dialog', { name: 'Menu' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog', { name: 'Menu' }).waitFor({ state: 'detached' });
  assert.equal(await told.count(), 0);
  // Today once more on Today adds nothing that back would have to go through.
  const steps = () => page.evaluate(() => history.length), before = await steps();
  await nav('Today').click();
  assert.equal(await steps(), before);
  await page.keyboard.press('Escape');
  await told.waitFor();
  await told.waitFor({ state: 'detached', timeout: 5_000 });
  // A notification that is tapped while the app is open loads its screen in the same window: the screens before it are still there, and back leads to them.
  await nav('News').click();
  await see('Market calendar');
  await page.goto(`${app.base}/proposals`);
  await page.getByRole('button', { name: 'Approve paper trade' }).waitFor();
  await opened(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  assert.equal(await told.count(), 0);
  await page.goBack();
  await see('Market calendar');
  assert.equal(await path(), '/news');
  // The first screen of a window that a link has opened is a beginning too, and Today takes its place.
  const other = await context.newPage(), says = other.getByText('Press back again to leave Pentad.');
  await other.goto(`${app.base}/proposals`);
  await other.getByRole('button', { name: 'Approve paper trade' }).waitFor();
  await opened(other);
  await other.keyboard.press('Escape');
  await says.waitFor();
  await other.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Today' }).click();
  await other.getByText('$102,420').first().waitFor();
  assert.equal(await other.evaluate(() => window.navigation.canGoBack), false);
  await other.close();
  // On a narrow phone with larger letters it takes two lines, with room above and below them.
  await nav('Today').click();
  await see('$102,420');
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(async () => { document.documentElement.style.setProperty('-webkit-text-size-adjust', '130%'); await document.fonts.ready; });
  await page.keyboard.press('Escape');
  await told.waitFor();
  const [lines, above, below] = await page.evaluate(() => { const words = document.createRange(), b = document.querySelector('.toast').getBoundingClientRect(); words.selectNodeContents(document.querySelector('.toast > span')); const r = words.getBoundingClientRect(); return [words.getClientRects().length, r.top - b.top, b.bottom - r.bottom]; });
  assert.deepEqual([lines, above >= 8, below >= 8], [2, true, true]);
  await context.close();
});

test('signed out: one page on every screen, whole and readable at every width and size of text (APP-315)', async () => {
  for (const [width, height, size] of [[390, 845, '100%'], [320, 568, '100%'], [320, 640, '200%'], [180, 320, '100%'], [844, 390, '100%']]) {
    const { context, page } = await inHand({ width, height });
    await page.route('**/api/**', r => r.fulfill({ status: 401, json: {} }));
    for (const path of ['/', '/news', '/proposals', '/asset/NOVA']) {
      const how = { width, size, path };
      await page.goto(app.base + path);
      await page.getByRole('heading', { name: 'You are signed out.' }).waitFor();
      await opened(page);
      await page.evaluate(async t => { document.documentElement.style.setProperty('-webkit-text-size-adjust', t); await document.fonts.ready; }, size);
      await page.evaluate(axe);
      assert.deepEqual({ ...how, faults: await faults(page), lost: size === '100%' ? await page.evaluate(lost) : [], touching: await page.evaluate(touching), sideways: await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), headings: await page.locator('h1').count(), buttons: await page.getByRole('button', { name: 'Sign in' }).count() }, { ...how, faults: [], lost: [], touching: [], sideways: 0, headings: 1, buttons: 1 });
      // On a phone held upright the button is in sight without scrolling.
      if (width >= 320 && height > 500 && size === '100%') assert.ok(await page.evaluate(() => { const r = document.querySelector('.signin .btn').getBoundingClientRect(); return r.bottom < document.querySelector('.nav').getBoundingClientRect().top; }), JSON.stringify(how));
    }
    await context.close();
  }
});

test("the prices at the side of a stock's chart stand clear of the line, of each other and of the edge (APP-316)", async () => {
  for (const [width, size] of [[390, '100%'], [390, '130%'], [320, '200%'], [844, '100%']]) {
    const { context, page, see } = await inHand({ width, height: 845 });
    await page.goto(`${app.base}/asset/NOVA`);
    await see('Research');
    await opened(page);
    await page.evaluate(async t => { document.documentElement.style.setProperty('-webkit-text-size-adjust', t); await document.fonts.ready; }, size);
    for (const range of ['3M', '1D', '1W', 'candles']) {
      const how = { width, size, range };
      await page.getByRole('button', range === 'candles' ? { name: 'Show candles' } : { name: range, exact: true }).click();
      await page.locator('.price-pic .side text').first().waitFor();
      await page.waitForTimeout(250);
      const got = await page.evaluate(() => {
        const box = e => e.getBoundingClientRect(), all = css => [...document.querySelectorAll(`.price-pic ${css}`)].map(box), texts = all('.side text').sort((a, b) => a.top - b.top), wrong = [];
        texts.forEach((t, k) => { if (t.right > innerWidth + 0.5) wrong.push('over the edge'); if (k && t.top < texts[k - 1].bottom - 1) wrong.push('on each other'); });
        // The line, or the candles and their two tags.
        const tags = all('svg > g:not(.side) > rect');
        if (all('.ln-way, g[clip-path] rect').some(d => d.right > Math.min(...texts.map(t => t.left)) + 0.5)) wrong.push('on the line');
        if (tags.some(d => texts.some(t => t.top < d.bottom && d.top < t.bottom))) wrong.push('on a tag');
        return { many: texts.length >= 2, wrong };
      });
      assert.deepEqual({ ...how, ...got }, { ...how, many: true, wrong: [] });
    }
    await context.close();
  }
});

test('APP-311, DAT-064: a price comes by itself in a real browser, lights up and has its seconds; the strict policy lets the line through, and it ends with the page', async () => {
  const { context, page, seen } = await open();
  // The real way in of the real Worker: there are none for a sample, and it says so.
  assert.equal(await page.evaluate(() => new Promise(done => { const s = new WebSocket(`${location.origin.replace('http', 'ws')}/api/live`); s.onclose = e => done(e.code); })), 4001);
  const day = new Date().toISOString().slice(0, 10), at = ms => new Date(Date.now() + ms).toISOString(), asked = [];
  let line, ended = false;
  await page.routeWebSocket('**/api/live', ws => { line = ws; ws.onMessage(m => asked.push(JSON.parse(m).symbols)); ws.onClose(() => { ended = true; }); });
  await page.route(/\/api\/assets\//, r => r.fulfill({ json: { ...demoAsset('paper', 'NOVA'), symbol: 'BTC/USD', sample: false, as_of: at(0), price: '50000', change_bps: 0, priced_on: day, priced_at: at(-30_000) } }));
  await page.goto(`${app.base}/asset/BTC~USD`); await opened(page);
  await page.getByText('$50,000').first().waitFor();
  while (!asked.length) await page.waitForTimeout(50);
  assert.deepEqual(asked, [['BTC/USD']]);
  line.send(JSON.stringify({ live: ['BTC/USD'] }));
  for (const [k, price] of ['50500', '50400'].entries()) { line.send(JSON.stringify({ prices: { 'BTC/USD': { price, at: at(-2000 + 1000 * k) } } })); await page.getByText(`$${price.slice(0, 2)},${price.slice(2)}`).first().waitFor(); }
  assert.match(await page.locator('.priceline').textContent(), /^\$50,400(?:\.00)?\+0\.8% at \d\d:\d\d:\d\d$/);
  assert.equal(await page.locator('.fell').count(), 1);
  await page.getByRole('link', { name: 'Agents' }).first().click(); await page.waitForURL(`${app.base}/agents`);
  while (!ended) await page.waitForTimeout(50);
  assert.deepEqual(seen, { errors: [], outside: [] });
  await context.close();
});
