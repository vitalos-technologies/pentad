#!/usr/bin/env node
/* global clearTimeout, requestAnimationFrame */
// Design check (ADR-010): are the words on each screen where the Owner's mockup has them?
// Compares text positions at a 390 px wide viewport with design/mockups/measurements/anchors.json (measured from the
// mockup images). Run against the design reference (default) or the app in demo mode:
//   node scripts/design_check.mjs                         all screens, the reference
//   node scripts/design_check.mjs 01 15                   two screens
//   node scripts/design_check.mjs --base http://localhost:5173   the app (DATA_SOURCE=demo)
// Set PW_CHROME_PATH to use an installed Chrome.
// Thresholds: GATE_DESIGN_TOLERANCE_PX (default 6), GATE_DESIGN_ANCHOR_PASS_MIN_PCT (default 95, over all screens; no screen may miss more than one, and none a figure),
// GATE_SCREENS (how many must be checked).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { designProblems } from './design_verdict.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const baseAt = args.indexOf('--base');
const base = baseAt >= 0 ? args[baseAt + 1] : null;
const only = args.filter((a, k) => /^\d\d$/.test(a) && (baseAt < 0 || k !== baseAt + 1));
const TOL = Number(process.env.GATE_DESIGN_TOLERANCE_PX || 6);
const MIN_PCT = Number(process.env.GATE_DESIGN_ANCHOR_PASS_MIN_PCT || 95);

// Screen id -> the app's route in demo mode (docs/10-product-spec.md section 2).
const ROUTES = { '01-today': '/', '02-menu': '/menu', '03-portfolio': '/portfolio', '04-position': '/portfolio/MERI', '05-discover': '/discover', '06-watchlist': '/watchlist', '07-market-news': '/news', '08-calendar': '/calendar', '09-asset': '/asset/NOVA', '10-advanced-chart': '/asset/NOVA/chart', '11-price-alert': '/asset/NOVA/alert', '12-notifications': '/notifications', '13-agents': '/agents', '14-daily-run': '/runs/latest', '15-proposals': '/proposals', '16-risk-review': '/proposals/prop_demo_orbt/risk', '17-review-order': '/proposals/prop_demo_nova/review', '18-order-status': '/orders/demo', '19-order-history': '/orders', '20-scorecard': '/scorecard' };

let chromium;
try { ({ chromium } = await import('playwright')); } catch { console.error('design check needs the `playwright` package: pnpm add -D playwright (Phase 0)'); process.exit(2); }
const anchors = JSON.parse(fs.readFileSync(path.join(root, 'design/mockups/measurements/anchors.json'), 'utf8'));

/** Where the app has another text on purpose (design/README.md). It still counts as a miss, but its figure is not missing while the other text stands in that place. */
const ON_PURPOSE = { '19-order-history': { '100 units · Market': '100 units · Limit' } }; // ADR-015

/** Where the word "Pentad" begins since the menu button stands in front of it: the Owner's decision (ADR-025). The mockup has it at 59, without the button. */
const MOVED = { Pentad: 89 };

/**
 * Texts of the mockup that the Owner had taken out: "even some of the mockups have too many" (ADR-029). Each stands behind an "i" of its
 * screen now, or is said in other words (ADDED). One of them that is on the screen after all is a miss. Everything else is held to the mockup as before.
 */
const TAKEN_OUT = {
  '06-watchlist': ['Agents review these assets each day at 21:15 UK.'],
  '07-market-news': ['Latest'], // "Organise the news page too" (ADR-040): the page goes by subject, and nothing stands under a heading for its time alone
  '11-price-alert': ['This alert only sends a notification. It won’t place an order.'],
  '13-agents': ['Earnings, analyst changes and news', 'X posts, bull and bear cases', 'Price vs rising 200-day average', 'Buy, hold or sell with position size', 'Caps, stops and kill switch', 'US stocks & crypto', 'Live trading needs your approval after the paper trial.'],
  '14-daily-run': ['Earnings and news reviewed', 'Bull and bear cases compared', 'Price trends checked', 'Selected NOVA for review', 'All five checks passed'],
  '15-proposals': ['Agents cannot override these checks.'],
  '16-risk-review': ['This purchase would exceed the limit by 2 percentage points.', 'Agents cannot override the limit.'],
  '17-review-order': ['Time in force'],
  '18-order-status': ['The order can only fill at $414.00 or lower.'],
  '09-asset': ['200-day average'], // the line is on the full chart (ADR-034)
  '20-scorecard': ['8–12 week paper trial'],
};
/**
 * And the texts that stand elsewhere because such a line went, each by name and by how many px: a title that had one under it stands in the
 * middle of its row now, lower; what stood below one moved up where its room could not be shared out within the tolerance, so it stands higher.
 */
const SHIFTED = {
  // "I can't find all the 150": All stocks stands below the largest moves (APP-304).
  '05-discover': { 'Research watchlist': 59, '5 of 5 slots in use': 59 },
  '06-watchlist': { 'Daily research': 8, '5 of 5': 8 },
  '13-agents': { Fundamentals: 9, Sentiment: 9, Technicals: 9, 'Portfolio manager': 9, 'Risk gate': 9, Alpaca: 8 },
  '14-daily-run': { Fundamentals: 8, Sentiment: 8, Technicals: 8, 'Portfolio manager': 8, 'Risk gate': 8 },
  '15-proposals': { Skip: -26, 'Paper mode · No real money moves': -26 },
  '18-order-status': { 'Order history': -26 },
  // Market news has the taller top of a tab (ADR-039), and below the big story it is an edition: Your stocks come first, then From Pentad, the subjects and the official news (ADR-040, ADR-042, ADR-045).
  '07-market-news': { 'Market news': 13, 'Sample data': 10, 'Novaline raises guidance': 11, 'as revenue climbs 31%': 13, 'Used by Fundamentals': 29, 'Meridian adds two cloud regions': 31, 'Helix sets a date for trial results': 36, KITE: 38, 'Oil prices weigh on energy stocks': 38 },
  // The Owner's orders of 31 December 2026 (ADR-034): the price stands in the middle of its row, and a page to trade from has Sell, Buy and what is held above the research, and the way into Intelligence below it (ADR-037).
  // And those of 1 January 2027 (ADR-030): the three lists' own control and the line above a list stand where the heading "Watchlist" was, so the rows stand 36 px lower.
  '01-today': { NOVA: 36, 'Novaline Systems': 34, MERI: 36, 'Meridian Cloud': 36, ORBT: 36, 'Orbit · Crypto': 36, HELX: 36, 'Helix Biologics': 36, KITE: 36, 'Kite Energy': 36, Hold: 36, Sell: 36, '$412.60': 44, '$196.02': 44, '$57.30': 44, '$88.14': 44, '$23.75': 45 },
  '09-asset': { Research: 155, Fundamentals: 154, 'Positive · 7/10': 154, Sentiment: 155, '62% bullish': 155, Technicals: 152, Pass: 152, 'Buy NOVA · 4% of portfolio': 557, 'Review paper proposal': 556 },
};
/**
 * "Replace the fst with real-time indices like % performance" (the same day): the change stands in a column of its own, where the three letters were.
 * Discover's groups are four, with Global among them (APP-304), and its field says "stocks and coins", as the whole app does since 1 January 2027: "Change all names to all stocks".
 */
const INSTEAD = {
  // The watchlist takes up to 50, and Watchlist says how more are added (APP-107): "no where to add more stock to the watchlist".
  '05-discover': { 'Search names or tickers': { text: 'Search stocks and coins', x: null, y: 137 }, 'US stocks': { text: 'US', x: 94, y: 190 }, Crypto: { text: 'Crypto', x: 245, y: 190 }, '5 of 5 slots in use': { text: '5 of 50 places in use', x: 85.6, y: 771.5 } },
  '06-watchlist': { 'Discover assets': { text: 'Add stocks and coins', x: null, y: 498.4 } },
  // Watchlist is Your stocks there, and the chip after it stands further to the right (ADR-040).
  '07-market-news': { Markets: { text: 'Markets', x: 395, y: 103 } },
  '01-today': { Watchlist: { text: 'Watchlist', x: 42, y: 436.1 }, '+1.8%': { text: '+1.8%', x: 190, y: 526.5 }, '+0.9%': { text: '+0.9%', x: 189, y: 582.5 }, '+0.4%': { text: '+0.4%', x: 189, y: 638.5 }, '−0.6%': { text: '−0.6%', x: 189, y: 694.5 }, '−2.9%': { text: '−2.9%', x: 190, y: 750.5 } },
};

/** The five places of the bottom bar, the same on every screen of the app (ADR-030, ADR-039; the mockup has four): each label in the middle of its fifth, 21 px above the edge. */
const BAR = ['Today', 'Proposals', 'News', 'Scorecard', 'Agents'];
const inBar = (k, frame) => ({ x: 4 + ((frame[0] - 8) / BAR.length) * (k + 0.5), y: frame[1] - 21 });

/**
 * What a screen has since then and its mockup has not: Market news is a tab, with the wordmark where the other tabs have it, and
 * "Time in force" is said in plain words, in its own place. Discover has a group for companies of other countries.
 */
const ADDED = { '05-discover': [{ text: 'Global', x: 158, y: 190 }], '07-market-news': [{ text: 'Pentad', x: 59, y: 26 }, { text: 'All', x: 29.5, y: 103 }, { text: 'Your stocks', x: 12.9, y: 414 }, { text: 'From Pentad', x: 12.9, y: 722 }, { text: 'Economy', x: 12.9, y: 1249 }, { text: 'Companies', x: 12.9, y: 1566 }, { text: 'Official news', x: 12.9, y: 2395 }, { text: 'By outlet', x: 12.9, y: 2704 }], '17-review-order': [{ text: 'Good for', x: 26.1, y: 417.9 }] };

const COLLECT = () => {
  const frame = document.querySelector('[data-screen]') || document.body;
  const f = frame.getBoundingClientRect();
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const out = [];
  const w = document.createTreeWalker(frame, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const t = norm(n.textContent);
    if (t.length < 2) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    const b = r.getBoundingClientRect();
    if (b.width) out.push({ t, x: b.left - f.left, y: b.top - f.top + b.height / 2 });
  }
  // The words an empty field shows are not text on the page, but the Owner reads them there.
  for (const el of frame.querySelectorAll('input[placeholder]')) {
    const b = el.getBoundingClientRect(), css = el.ownerDocument.defaultView.getComputedStyle(el);
    if (b.width && !el.value) out.push({ t: norm(el.placeholder), x: b.left - f.left + parseFloat(css.paddingLeft) + parseFloat(css.borderLeftWidth), y: b.top - f.top + b.height / 2 });
  }
  for (const el of frame.querySelectorAll('*')) {
    if (el.children.length === 0 || el.children.length > 4) continue;
    const t = norm(el.innerText || '');
    if (t.length < 2 || t.length > 80) continue;
    const b = el.getBoundingClientRect();
    if (b.width) out.push({ t, x: b.left - f.left, y: b.top - f.top + b.height / 2 });
  }
  return out;
};

/** The screen stands, no part of it is loading, and no font is on its way, twice in a row a moment apart: an answer can bring a part that asks for its own. */
const FINISHED = async () => {
  const done = () => document.querySelector('[data-screen]') !== null && document.querySelector('[aria-busy=true]') === null && document.fonts.status === 'loaded' && document.readyState === 'complete';
  const drawn = () => new Promise(ok => { requestAnimationFrame(() => requestAnimationFrame(ok)); });
  await drawn(); // a font is asked for only when its first word is drawn
  if (!done()) return false;
  await new Promise(ok => { setTimeout(ok, 100); });
  await drawn();
  return done();
};
/** How long one screen may take. A quiet network says nothing by itself: on a busy machine the page has not asked for its answer yet. */
const LIMIT_MS = 30_000;

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME_PATH || undefined, args: ['--no-sandbox', '--allow-file-access-from-files'] });
let total = 0, passed = 0, worst = 0;
const lines = [], rows = [];
const screens = Object.entries(anchors.screens).filter(([id]) => !only.length || only.includes(id.slice(0, 2)));
/** Four at a time, each in a page of its own, and told in their order: most of a screen's time is waiting for it to settle. */
const measured = [];
const queue = screens.map(([id, spec], k) => ({ id, spec, k }));
await Promise.all(Array.from({ length: 4 }, async () => { for (let next; (next = queue.shift());) measured[next.k] = await measure(next); }));

/** The texts of one screen and where they stand, or null when it did not finish loading in time. */
async function measure({ id, spec }) {
  const page = await browser.newPage({ viewport: { width: 390, height: spec.frame[1] } });
  const url = base ? base.replace(/\/$/, '') + ROUTES[id] : pathToFileURL(path.join(root, 'design/reference/screens', id + '.html')).href;
  const look = async () => {
    await page.goto(url, { waitUntil: 'networkidle', timeout: LIMIT_MS });
    // Asked again and again from here: the page's own waitForFunction takes the promise of an answer for a yes.
    while (!await page.evaluate(FINISHED)) await new Promise(ok => { setTimeout(ok, 100); });
    const bar = await page.evaluate(() => [...document.querySelectorAll('nav a')].map(a => { const b = a.lastElementChild.getBoundingClientRect(), f = a.closest('[data-screen]')?.getBoundingClientRect(); return { t: a.textContent.trim(), x: b.left - (f?.left ?? 0) + b.width / 2, y: b.top + b.height / 2 }; }));
    return { dom: await page.evaluate(COLLECT), bar };
  };
  // Closing the page at the limit ends whatever is still being asked of it.
  let closed = null;
  const close = () => (closed ??= page.close()), timer = setTimeout(close, LIMIT_MS);
  try { return await look(); } catch (e) { if (closed || e.name === 'TimeoutError') return null; throw e; } finally { clearTimeout(timer); await close(); }
}

for (const [k, [id, spec]] of screens.entries()) {
  const { dom, bar } = measured[k] ?? { dom: null };
  if (dom === null) { rows.push({ id, ok: 0, total: spec.anchors.length, unfinished: LIMIT_MS / 1000 }); lines.push(`FAIL  ${id}  did not finish loading`); continue; }
  let ok = 0;
  const misses = [], gone = [];
  const out = (base && TAKEN_OUT[id]) || [];
  for (const text of out) { if (!spec.anchors.some(a => a.text === text)) throw new Error(`${id}: "${text}" is taken out, and the mockup has no such text`); if (dom.some(d => d.t === text)) misses.push(`"${text}" was taken out and is there`); }
  const wanted = [...spec.anchors.filter(a => !out.includes(a.text)), ...(base && ADDED[id]) || []], back = misses.length;
  for (const mockup of wanted) {
    const drawn = (base && INSTEAD[id]?.[mockup.text]) || mockup, a = { ...drawn, x: MOVED[drawn.text] ?? drawn.x, y: drawn.y + ((base && SHIFTED[id]?.[drawn.text]) || 0) };
    const cands = dom.filter(d => d.t === a.text);
    if (!cands.length) { misses.push(`missing "${a.text}"`); if (!dom.some(d => d.t === ON_PURPOSE[id]?.[a.text] && Math.abs(d.y - a.y) <= TOL)) gone.push(a.text); continue; }
    const far = c => Math.hypot(a.x === null ? 0 : c.x - a.x, c.y - a.y);
    const best = cands.reduce((p, c) => (far(c) < far(p) ? c : p));
    const dy = best.y - a.y, dx = a.x === null ? 0 : best.x - a.x; // x is null where the mockup reading could not separate an icon from the words
    worst = Math.max(worst, Math.abs(dy));
    if (Math.abs(dy) <= TOL && Math.abs(dx) <= TOL * 2.5) ok++;
    else misses.push(`"${a.text}" is off by ${dx.toFixed(0)}, ${dy.toFixed(0)} px`);
  }
  if (base) for (const [n, label] of BAR.entries()) {
    const at = bar[n], to = inBar(n, spec.frame);
    if (at?.t === label && Math.abs(at.x - to.x) <= TOL && Math.abs(at.y - to.y) <= TOL) ok++;
    else misses.push(at ? `the bottom bar has "${at.t}" at ${at.x.toFixed(0)}, ${at.y.toFixed(0)}, and "${label}" belongs at ${to.x.toFixed(0)}, ${to.y.toFixed(0)}` : `the bottom bar has no "${label}"`);
  }
  const of = wanted.length + back + (base ? BAR.length : 0);
  total += of; passed += ok;
  rows.push({ id, ok, total: of, gone });
  lines.push(`${ok === of ? 'PASS' : 'near'}  ${id}  ${ok}/${of}${misses.length ? '   ' + misses.slice(0, 4).join('; ') : ''}`);
}
await browser.close();
for (const l of lines) console.log(l);
const pct = total ? (100 * passed) / total : 0;
console.log(`\n${passed} of ${total} text anchors within ${TOL} px (${pct.toFixed(1)}%); the gate needs ${MIN_PCT}%, no screen with more than one miss, and no figure missing. Largest vertical miss: ${worst.toFixed(0)} px.`);
const problems = designProblems(rows, MIN_PCT, Number(process.env.GATE_SCREENS || 1));
for (const p of problems) console.error(`FAIL  ${p}`);
process.exit(problems.length ? 1 : 0);
