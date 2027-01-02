// The Owner's standing rule: a picture of every screen in every state, and one beside its mockup. Sample data only.
//   node test/pictures.mjs <folder> [screen number ...] [--first-day] [--width=320]   with a width: every state at that one, the width in the file's name
/* global DOMException */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serveApp } from '../../../scripts/serve_app.mjs';
import { demoAgents, demoConfirm, demoPasskeys, demoProposal } from '@pentad/shared/demo';
import { ALL } from './screens.ts';

const root = path.join(import.meta.dirname, '../../..');
const { chromium } = createRequire(path.join(root, 'package.json'))('playwright');
const empty = process.argv.includes('--first-day'); // the real Worker on an empty database, one picture a screen
const wide = Number(process.argv.find(a => a.startsWith('--width='))?.slice(8) ?? 0);
const [folder, ...only] = process.argv.slice(2).filter(a => !a.startsWith('--'));
if (!folder) { console.error('usage: pictures.mjs <folder> [screen number ...]'); process.exit(2); }

const json = (status, body) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const app = await serveApp(empty ? { source: 'recorded' } : {});
const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined });

const at = h => new Date(Date.now() + h * 3_600_000).toISOString();
/** The same screen with other passkeys: everything else stays the sample. */
const withKeys = (over, then) => async p => {
  await p.route('**/api/passkeys', r => r.fulfill(json(200, { ...demoPasskeys('paper'), sample: false, ...over })));
  await p.reload();
  await then(p);
};
const showKeys = p => p.getByRole('button', { name: /set up$|^None left$/i }).click();
const NEWS = { notices: [{ id: 'n', kind: 'added', text: 'A passkey was added: Phone.', at: at(-30) }] };
const STOPPED = { on: true, event: 'stop_1', cause: 'owner', at: '2026-12-28T21:50:00Z' };
const asks = p => p.route('**/challenge', r => r.fulfill(json(200, { challenge: 'eA', rp_id: new URL(app.base).hostname, passkey_ids: [] })));
/** Trading stopped by a difference with Alpaca: what differs, and what is done with it. */
/** Agents while a new list of names waits. The names are the sample's and made-up ones. */
const names = (count, from = 0) => Array.from({ length: count }, (_, k) => ({ symbol: `N${String.fromCharCode(65 + ((k + from) % 26))}${String.fromCharCode(65 + Math.floor((k + from) / 26))}`, name: 'A name', group: k + from < 100 ? 'us' : k + from < 130 ? 'global' : 'crypto' }));
const withList = (over, then, rest = {}) => async p => {
  const waiting = { name: 'x', built_on: at(-24).slice(0, 10), first: false, counts: { us: 100, global: 30, crypto: 20 }, comes_in: names(9), goes_out: [{ symbol: 'MERI', name: 'Meridian Cloud', held: true }, ...names(8, 40).map(({ symbol, name }) => ({ symbol, name, held: false }))],
    left_out: [{ reason: 'no address at SEC', symbols: ['QRS', 'TUV'] }, { reason: 'not in the list of what Alpaca trades', symbols: ['WXY'] }], can_use: true, ...over };
  await p.route('**/api/agents', r => r.fulfill(json(200, { ...demoAgents('paper'), sample: false })));
  await p.route('**/api/universe/waiting', r => r.fulfill(json(200, { as_of: at(0), mode: 'paper', sample: false, waiting: rest.none ? null : waiting, in_force: null, building: false, progress: null, builds_left: 2, failed: null, ...rest.answer })));
  await p.reload();
  await p.getByRole('heading', { name: rest.none ? /^(There is no list of stocks yet|The first list is being built)$/ : /^A list of .* is ready$/ }).waitFor();
  await then?.(p);
};
const withDifference = (over, then) => async p => {
  let left = { as_of: at(0), mode: 'paper', sample: false, compared_at: at(-0.01), can_accept: true, orders: [], settled: false, differences: [{ kind: 'cash', alpaca_cents: 999_999, pentad_cents: 1_000_000 }, { kind: 'holding', symbol: 'NOVA', alpaca_qty: '11', pentad_qty: '10' }], ...over };
  await p.addInitScript(() => { const b = new Uint8Array([1]).buffer; navigator.credentials.get = () => (window.never ? new Promise(() => {}) : Promise.resolve({ rawId: b, response: { clientDataJSON: b, authenticatorData: b, signature: b } })); });
  await p.route('**/api/agents', r => r.fulfill(json(200, { ...demoAgents('paper'), sample: false, switch: { ...STOPPED, cause: 'reconciliation' } })));
  await p.route('**/api/differences', r => r.fulfill(json(200, left)));
  await p.route('**/api/differences/accept', r => { left = { ...left, differences: [], orders: [], can_accept: false }; return r.fulfill(json(200, left)); });
  await asks(p);
  await p.reload();
  await p.getByRole('heading', { name: 'The account does not match' }).waitFor();
  await then?.(p);
};
const accept = p => p.getByRole('button', { name: "Accept Alpaca's figures" }).click();
const hideCash = async p => { await p.evaluate(() => window.localStorage.setItem('pentad:hide-amounts', '1')); await p.reload(); await p.getByText('••••').first().waitFor(); };
/** Pictures that need a tap first. */
const TAPS = {
  '05-discover': {
    filters: p => p.getByRole('button', { name: 'Sort and filter' }).click(),
    'no-match': async p => { await p.getByRole('searchbox').fill('zzz'); },
    swap: async p => { await p.goto(`${app.base}/discover?swap=NOVA`); await p.getByText("takes NOVA's place").waitFor(); },
  },
  '06-watchlist': { reorder: async p => { await p.getByRole('button', { name: 'Reorder' }).click(); await p.getByRole('button', { name: 'MERI up' }).click(); } },
  '07-market-news': { saved: async p => { await p.getByRole('button', { name: 'Saved', exact: true }).click(); await p.getByText('Nothing saved yet.').waitFor(); } },
  '08-calendar': { 'another-day': p => p.getByRole('button', { name: /^Thu / }).click(), 'reminder-set': async p => { await p.getByRole('button', { name: 'Remind me: US inflation' }).click(); await p.getByText('2 reminders set').waitFor(); } },
  '12-notifications': { alerts: p => p.getByRole('button', { name: 'Alerts', exact: true }).click() },
  '28-lists': { 'one-list': p => p.getByRole('button', { name: /Energy and space/ }).click(), 'new-list': p => p.getByRole('button', { name: 'New list' }).click(), remove: async p => { await p.getByRole('button', { name: /Energy and space/ }).click(); await p.getByRole('button', { name: 'Remove list' }).click(); } },
  '30-trades': { 'a-name': p => p.getByRole('searchbox').fill('m') },
  '46-display': { 'larger-rows': p => p.getByRole('switch', { name: 'Larger rows' }).click() },
  '20-scorecard': { '30-days': async p => { await p.getByRole('button', { name: '30 days' }).click(); await p.getByText('Pentad +2.42%').waitFor({ state: 'detached' }); } },
  '10-advanced-chart': {
    indicators: p => p.getByRole('button', { name: 'Indicators' }).click(),
    'full-screen': p => p.getByRole('button', { name: 'Full screen' }).click(),
    'line-and-weeks': async p => { await p.getByRole('button', { name: 'Show a line' }).click(); await p.getByRole('combobox', { name: 'Each candle' }).selectOption('1W'); },
  },
  '11-price-alert': {
    below: p => p.getByRole('button', { name: 'Falls below' }).click(),
    refused: async p => { await p.getByRole('button', { name: /^Target / }).click(); await p.getByRole('textbox').fill('410'); await p.getByRole('textbox').press('Enter'); },
  },
  '13-agents': {
    'passkeys-sample': showKeys,
    'passkeys-first': withKeys({ passkeys: [], ever: false }, showKeys),
    passkeys: withKeys({}, showKeys),
    'passkeys-none-left': withKeys({ passkeys: [] }, showKeys),
    'ask-remove-passkey': withKeys({ passkeys: demoPasskeys('paper').passkeys.slice(0, 1) }, async p => { await showKeys(p); await p.getByRole('button', { name: 'Remove Phone' }).click(); }),
    'new-list': withList({}),
    'new-list-left-out': withList({}, p => p.getByRole('button', { name: /^About: A list/ }).click()),
    'new-list-asked': withList({}, p => p.getByRole('button', { name: 'Use this list' }).click()),
    'new-list-first': withList({ first: true, comes_in: names(150), goes_out: [] }),
    'new-list-first-names': withList({ first: true, comes_in: names(150), goes_out: [] }, p => p.getByRole('button', { name: /^About: A list/ }).click()),
    'new-list-too-old': withList({ can_use: false }),
    'new-list-building': withList({}, undefined, { answer: { building: true, builds_left: 1 } }),
    'no-list': withList({}, undefined, { none: true }),
    'no-list-building': withList({}, undefined, { none: true, answer: { building: true } }),
    'no-list-failed': withList({}, undefined, { none: true, answer: { failed: 'The last build gave no list: too few US companies.' } }),
    difference: withDifference({}),
    'difference-order-gone': withDifference({ differences: [], orders: [{ id: 'o', symbol: 'NOVA', open_at: 'pentad' }] }),
    'difference-order-with-figures': withDifference({ orders: [{ id: 'o', symbol: 'NOVA', open_at: 'pentad' }] }),
    'difference-order-may-fill': withDifference({ differences: [], orders: [{ id: 'o', symbol: 'NOVA', open_at: 'pentad' }], can_accept: false }),
    'difference-order-at-alpaca': withDifference({ differences: [], orders: [{ id: 'o', symbol: 'NOVA', open_at: 'alpaca' }], can_accept: false }),
    'difference-too-old': withDifference({ can_accept: false, compared_at: at(-0.2) }),
    'difference-passkey-asked': withDifference({}, async p => { await p.evaluate(() => { window.never = true; }); await accept(p); await p.getByText(/^Use your passkey/).waitFor(); }),
    'difference-accepted': withDifference({}, async p => { await accept(p); await p.getByText(/^Accepted/).waitFor(); }),
    'resume-passkey-cancelled': async p => {
      await p.addInitScript(() => { navigator.credentials.get = () => Promise.reject(new DOMException('', 'NotAllowedError')); });
      await p.route('**/api/agents', r => r.fulfill(json(200, { ...demoAgents('paper'), sample: false, switch: STOPPED })));
      await asks(p);
      await p.reload();
      await p.getByRole('button', { name: 'Resume trading' }).click();
      await p.getByRole('button', { name: 'Resume', exact: true }).click();
      await p.getByText(/^Trading is still stopped/).waitFor();
    },
    'resume-passkey-asked': async p => {
      await p.addInitScript(() => { navigator.credentials.get = () => new Promise(() => {}); });
      await p.route('**/api/agents', r => r.fulfill(json(200, { ...demoAgents('paper'), sample: false, switch: STOPPED })));
      await p.route('**/challenge', r => r.fulfill(json(200, { challenge: 'eA', rp_id: new URL(app.base).hostname, passkey_ids: [] })));
      await p.reload();
      await p.getByRole('button', { name: 'Resume trading' }).click();
      await p.getByRole('button', { name: 'Resume', exact: true }).click();
      await p.getByText(/^Use your passkey/).waitFor();
    },
    'passkey-reset': withKeys({ reset: { asked_at: at(-1), opens_at: at(23), closes_at: at(47) } }, p => p.getByText(/^A passkey reset is running/).waitFor()),
    'passkey-reset-open': withKeys({ passkeys: [], reset: { asked_at: at(-25), opens_at: at(-1), closes_at: at(23) } }, showKeys),
    'passkeys-restored': withKeys({ standing: 'restored', passkeys: [], code: false }, p => p.getByRole('button', { name: 'None counts' }).click()),
    'passkey-lost': withKeys({}, async p => { await showKeys(p); await p.getByRole('button', { name: 'Lost every device?' }).click(); }),
    'no-recovery-code': withKeys({ code: false }, p => p.getByText('You have no recovery code.').waitFor()),
    'recovery-code': withKeys({}, async p => {
      await p.evaluate(() => { const b = new Uint8Array([1]).buffer; navigator.credentials.get = async () => ({ rawId: b, response: { clientDataJSON: b, authenticatorData: b, signature: b } }); });
      await p.route('**/api/passkeys/code/challenge', r => r.fulfill(json(200, { challenge: 'eA', rp_id: new URL(app.base).hostname, passkey_ids: [] })));
      await p.route('**/api/passkeys/code', r => r.fulfill(json(200, { new_code: 'ABCD-EFGH-JKMN-PQRS-TVWX-YZ01-23' })));
      await showKeys(p);
      await p.getByRole('button', { name: 'New recovery code' }).click();
      await p.getByRole('textbox', { name: 'Type or paste the code back' }).waitFor();
    }),
    'passkey-added': withKeys(NEWS, p => p.getByText(/^A passkey was added/).waitFor()),
    'ask-stop': p => p.getByRole('button', { name: 'Stop all trading' }).click(),
    'stop-not-confirmed': async p => { await p.route('**/switch', r => r.abort()); await p.getByRole('button', { name: 'Stop all trading' }).click(); await p.getByRole('button', { name: 'Stop trading' }).click(); await p.getByText('confirm it. Tap again.').waitFor(); },
  },
  '15-proposals': { skipping: async p => { await p.getByRole('button', { name: 'Skip' }).click(); await p.getByRole('button', { name: 'Undo' }).waitFor(); await p.getByText('Watchlist').first().waitFor(); },
    'skip-waiting': async p => { await p.getByRole('button', { name: 'Skip' }).click(); await p.getByRole('link', { name: 'Proposals' }).click(); await p.getByText('Skipping NOVA', { exact: true }).waitFor(); } },
  '17-review-order': { 'cash-hidden': hideCash, ...Object.fromEntries([['passkey-asked', null, /^Use your passkey/], ['passkey-cancelled', 'NotAllowedError', /^Nothing was sent/], ['passkey-not-matched', 'wrong', /^The passkey did not match/], ['no-passkey', 'none', /^Set up a passkey first/]].map(([name, how, words]) => [name, async p => {
    // The phone's own question is drawn by the phone, so these show the screen behind it.
    await p.addInitScript(e => { const b = new Uint8Array([1]).buffer; navigator.credentials.get = () => (e === 'wrong' ? Promise.resolve({ rawId: b, response: { clientDataJSON: b, authenticatorData: b, signature: b } }) : e ? Promise.reject(new DOMException('', e)) : new Promise(() => {})); }, how);
    await p.route('**/confirm', r => r.fulfill(json(401, { error: { code: 'proof_wrong', message: 'The passkey did not match. Nothing was sent.' } })));
    await p.route('**/api/proposals/prop_demo_nova', r => r.fulfill(json(200, { ...demoProposal('paper', 'prop_demo_nova'), sample: false })));
    await p.route('**/challenge', r => r.fulfill(how === 'none' ? json(409, { error: { code: 'no_passkey', message: 'Set up a passkey first. Nothing was sent.' } }) : json(200, { challenge: 'eA', rp_id: new URL(app.base).hostname, passkey_ids: [] })));
    await p.reload();
    await p.getByRole('button', { name: 'Confirm paper order' }).click();
    await p.getByText(words).first().waitFor();
  }])), refused: async p => {
    const b = demoConfirm('paper', 'prop_demo_nova');
    await p.route('**/confirm', r => r.fulfill(json(200, { ...b, order_id: null, outcome: 'blocked', message: 'Nothing was sent.', risk: { passed: 4, of: 5, checks: b.risk.checks.map(c => (c.key === 'daily_loss' ? { ...c, ok: false, value: '2.1% of 2%', title: 'Daily loss limit reached', text: 'The portfolio is down 2.1% today. The limit is 2%.' } : c)) } })));
    await p.getByRole('button', { name: 'Confirm paper order' }).click();
    await p.getByText('Nothing was sent.').waitFor();
  } },
  '18-order-status': { 'cash-hidden': hideCash, 'ask-cancel': p => p.getByRole('button', { name: 'Cancel paper order' }).click() },
  '22-search': {
    found: async p => { await p.getByRole('searchbox').fill('n'); await p.getByText('Stocks and coins', { exact: true }).waitFor(); },
    'nothing-found': async p => { await p.getByRole('searchbox').fill('zebra'); await p.getByText(/^Nothing found/).waitFor(); },
    'searched-last': async p => { await p.getByRole('searchbox').fill('nova'); await p.locator('main .dayrow a').first().click(); await p.goto(`${app.base}/search`); await p.getByText('Searched last').waitFor(); },
  },
  '23-shortcuts': {
    'nothing-pinned': async p => { for (const name of ['Order history', 'Market news', 'Risk controls']) await p.getByRole('button', { name: `Unpin ${name}` }).click(); await p.getByText('Nothing pinned yet.').waitFor(); },
    sixth: async p => { for (const name of ['Discover', 'Calendar', 'Portfolio']) await p.getByRole('button', { name: `Pin ${name}`, exact: true }).click(); await p.getByText(/^Which one does/).waitFor(); },
    'in-the-menu': async p => { await p.goto(`${app.base}/`); await p.getByRole('button', { name: 'Menu' }).click(); await p.getByRole('heading', { name: 'Shortcuts' }).waitFor(); await p.evaluate(() => Promise.all(document.querySelector('.drawer').getAnimations().map(x => x.finished))); },
  },
  '45-security': {
    'ask-sign-out': p => p.getByRole('button', { name: 'Sign out' }).click(),
    ...Object.fromEntries([['signed-out-here', 401, 'You are signed out.'], ['still-signed-in', 200, /^You are still signed in/]].map(([name, status, words]) => [name, async p => {
      await p.route('**/cdn-cgi/access/logout', r => r.fulfill(json(200, {})));
      await p.route('**/api/now', r => r.fulfill(json(status, {})));
      await p.getByRole('button', { name: 'Sign out' }).click();
      await p.getByRole('alertdialog').getByRole('button', { name: 'Sign out' }).click();
      await p.getByText(words).waitFor();
    }])),
  },
  '19-order-history': { filters: p => p.getByRole('button', { name: 'Date and side' }).click() },
};

async function shoot({ id, path: address, api, kept = {}, states }) {
  const mockup = path.join(root, `design/mockups/${id}.png`);
  // The screens after the first 20 have none (ADR-026).
  const png = fs.existsSync(mockup) ? fs.readFileSync(mockup) : null;
  const height = png ? Math.round((390 * png.readUInt32BE(20)) / png.readUInt32BE(16)) : 844;
  const MOCKUP = { width: wide || 390, height, deviceScaleFactor: 2 };
  const out = path.join(folder, id);
  fs.mkdirSync(out, { recursive: true });

  const take = async (name, route, prepare, { width, height, deviceScaleFactor } = MOCKUP) => {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor });
    for (const [k, v] of Object.entries(kept)) await context.addInitScript(([key, value]) => { if (window.localStorage.getItem(key) === null) window.localStorage.setItem(key, value); }, [k, v]);
    const page = await context.newPage();
    if (route) await page.route('**/api/**', route);
    await page.goto(app.base + address);
    if (name !== 'loading') await page.locator('[aria-busy]').waitFor({ state: 'detached' });
    await page.locator('#splash').waitFor({ state: 'detached' });
    if (prepare) await prepare(page, context);
    await page.evaluate(() => document.fonts.ready);
    const tall = await page.evaluate(() => document.documentElement.scrollHeight);
    if (tall > height) await page.setViewportSize({ width, height: tall });
    // The screen is there again after what `prepare` did, and what moves once has come to its end: a line that draws itself would else be half there.
    if (name !== 'loading') await page.locator('.sk, .empty-yet').first().waitFor({ state: 'detached' });
    await page.waitForLoadState('networkidle');
    await page.evaluate(async () => {
      for (let still = 0; still < 3; still++) {
        await new Promise(done => { setTimeout(done, 80); });
        const moving = document.getAnimations().filter(m => m.playState !== 'finished' && Number.isFinite(m.effect?.getComputedTiming().endTime));
        if (moving.length) { still = -1; await Promise.all(moving.map(m => m.finished.catch(() => null))); }
      }
    });
    await page.screenshot({ path: path.join(out, `${name}${wide ? `-${wide}` : ''}.png`) });
    await context.close();
  };

  if (empty) { await take('first-day'); console.log(`${id}: first day`); return; }

  const ways = [
    ['ready'],
    ['small-phone', undefined, undefined, { width: 360, height: 640, deviceScaleFactor: 2 }],
    // The same phone with its text at 200%: Chrome then lays the page out on half the pixels.
    ['largest-text', undefined, undefined, { width: 180, height: 320, deviceScaleFactor: 4 }],
    ['loading', () => new Promise(() => {})],
    ['error', r => r.fulfill(json(503, { error: { code: 'x', message: 'x' } }))],
    ['not-configured', r => r.fulfill(json(503, { error: { code: 'not_configured', message: 'Pentad is not set up correctly: BROKER is not one of fake, alpaca.' } }))],
    ['signed-out', r => r.fulfill(json(401, {}))],
    ['offline', undefined, async (page, context) => {
      await page.evaluate(() => navigator.serviceWorker.ready);
      await context.setOffline(true);
      await page.reload();
      await page.getByText(/^Offline\./).waitFor();
    }],
    ...Object.entries(TAPS[id] ?? {}).map(([name, tap]) => [name, undefined, tap]),
    ...Object.entries(states).map(([name, body]) => [name, r => (/\/api\/(passkeys|now)$/.test(r.request().url()) ? r.continue() : r.fulfill(json(200, body)))]),
  ];
  // What only the phone keeps does not load, fail or end with the sign-in. Those with a width of their own are not taken at another.
  const taken = ways.filter(([name, , , size]) => (api !== null || !['loading', 'error', 'not-configured', 'signed-out', 'offline'].includes(name)) && !(wide && size));
  await Promise.all(taken.map(w => take(...w)));
  if (!png || wide) { console.log(`${id}: ${taken.length} pictures`); return; }

  const context = await browser.newContext({ viewport: { width: 820, height: height + 48 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  const src = file => `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  await page.setContent(`<body style="margin:0;padding:12px;background:#2b2b2b;color:#fff;font:600 13px system-ui;display:flex;gap:16px">${[['The app', path.join(out, 'ready.png')], ['Your mockup', mockup]].map(([t, f]) => `<div><p style="margin:0 0 8px">${t}</p><img width="390" src="${src(f)}"></div>`).join('')}</body>`);
  await page.waitForFunction(() => [...document.images].every(i => i.complete));
  await page.screenshot({ path: path.join(out, 'beside-mockup.png'), fullPage: true });
  await context.close();
  console.log(`${id}: ${ways.length + 1} pictures`);
}

try { for (const s of ALL.filter(s => !only.length || only.includes(s.id.slice(0, 2)))) await shoot(s); }
finally { await browser.close(); await app.close(); }
