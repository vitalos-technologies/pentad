// The help (APP-250). It says no more than the app does: its figures, names and closed lists are held against the code and the settings, so
// that a change there fails here until the article says it too. Its search and its reading marks stay on the phone.
import fs from 'node:fs';
import path from 'node:path';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import * as schemas from '@pentad/shared/schemas';
import { App } from '../src/app.tsx';
import { EVERY, find, ORDER, TOPICS, articlePath, topicPath, type Article } from '../src/help/articles.ts';
import { blocks, pictures } from '../src/help/draw.tsx';
import { F, FIXED, ON } from '../src/help/facts.ts';
import { search } from '../src/help/search.ts';
import { WORDS } from '../src/help/words.ts';
import { ROUTES, routeFor } from '../src/routes.ts';
import { CAUSES, orderState } from '../src/words.ts';

const root = path.join(import.meta.dirname, '../../..'), src = path.join(root, 'apps/web/src');
const file = (f: string): string => fs.readFileSync(path.join(root, f), 'utf8');
const plain = (text: string): string => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
const EACH = EVERY.flatMap(t => t.articles), ids = new Set(EACH.map(a => a.id));
const said = (id: string): string => plain(EACH.find(a => a.id === id)!.text);
const open = (at: string): void => { cleanup(); vi.mocked(fetch).mockRejectedValue(new TypeError('offline')); window.history.replaceState(null, '', at); render(<App />); };
const links = (text: string): string[] => [...text.matchAll(/\]\(([^)]+)\)/g)].map(m => m[1]!);

describe('it covers the app', () => {
  test('the bar at the bottom is told as it is, tab by tab', async () => {
    open('/help');
    await screen.findByText('Step by step');
    const bar = within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link').map(a => a.textContent.trim());
    const told = find('find-your-way')![1].text.split('## The top of the screen')[0]!;
    expect([...told.matchAll(/^\| \*\*(.+?)\*\*/gm)].map(m => m[1])).toEqual(bar);
  });
  test('every screen has an article that explains it', () => {
    const told = new Set(ORDER.flatMap(([, a]) => a.about ?? []));
    expect(ROUTES.map(r => r.id.slice(0, 2)).filter(n => Number(n) < 50 && !told.has(n)), 'add the screen to `about` of the article that explains it').toEqual([]);
  });
  test('an article about a screen that is not here yet does not show, and none names a screen that will never be', () => {
    const planned = new Set([...file('docs/10-product-spec.md').matchAll(/^\| (\d\d) \| [^|]+ \| `(\/[^`]*)`/gm)].map(m => m[1]!));
    expect(EACH.flatMap(a => a.about ?? []).filter(n => !planned.has(n) && !ROUTES.some(r => r.id.startsWith(n)))).toEqual([]);
    expect(ORDER.filter(([, a]) => a.at && !routeFor(a.at))).toEqual([]);
  });
  test('names are used once, and every topic has something in it', () => {
    expect(ids.size).toBe(EACH.length);
    expect(new Set(EACH.map(a => a.title)).size).toBe(EACH.length);
    expect(TOPICS.filter(t => !t.articles.length)).toEqual([]);
  });
});

describe('each article', () => {
  test.each(EACH.map(a => [a.id, a] as const))('%s', (id, a: Article) => {
    const text = ORDER.find(([, x]) => x.id === id)?.[1].text ?? a.text.replace(/^\{!?\/[^}]*\}/gm, '');
    // The links lead somewhere: to an article that is in this version, or to a screen that is.
    for (const to of links(text)) expect(to.startsWith('/') ? routeFor(to.split('#')[0]!) !== undefined || (a.at !== undefined && !find(id)) : ids.has(to), `${id} leads to ${to}`).toBe(true);
    if (find(id)) for (const to of links(text)) if (!to.startsWith('/')) expect(find(to), `${id} leads to ${to}, which this version does not show`).toBeDefined();
    if (a.open && find(id)) expect(routeFor(a.open[1].split('#')[0]!), `${id} opens ${a.open[1]}`).toBeDefined();
    // It can be read on a phone, in a minute or two.
    expect(a.sum.length, 'the sentence on top').toBeLessThanOrEqual(110);
    expect(text.split(/\s+/).length, 'words').toBeLessThanOrEqual(330);
    for (const { kind, lines } of blocks(text)) for (const l of lines) expect(l.split(/\s+/).length, `${id}, ${kind}: ${l}`).toBeLessThanOrEqual(62);
    // Every mark was understood as one.
    for (const { kind, lines } of blocks(text)) { if (kind === 'pic') expect(pictures).toContain(lines[0]!.replace(']]', '')); else expect(lines.join(' ').replace(/\*\*[^*]+\*\*|\]\(/g, ''), `${id}: a mark that stands as text`).not.toMatch(/\*\*|\[\[|\{!?\/|undefined|NaN/); }
    // "You", as the app says it, and never the word the specs have for the reader.
    expect(`${a.title} ${a.sum} ${text}`).not.toMatch(/\bthe Owner\b|\bADR-|\b(?:APP|RSK|ENG)-\d/);
  });
});

describe('what it says is so', () => {
  /** What the app itself says, in its own files. */
  const app = plain((fs.readdirSync(src, { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !f.startsWith('help')).map(f => fs.readFileSync(path.join(src, f), 'utf8')).join('\n').replaceAll('${paper}', 'paper ')) + plain(file('packages/core/src/risk.ts')) + plain(file('packages/core/src/candidates.ts')) + plain(file('packages/shared/demo.ts'));
  /** Buttons of screens that are written and not merged yet. Each goes from here when its screen comes. */
  const COMING: Record<string, readonly string[]> = {
    'choose-your-messages': ['Quiet hours', 'Always sent'], 'your-sign-ins': ['Sign out'],
    'your-risk-today': ['Buying is open', 'No buy passes now', 'Limits'], 'is-everything-protected': ['At Alpaca', 'Watched by Pentad', 'Confirmed', 'Sent, not confirmed', 'None'], 'what-went-wrong': ['Not yet'],
  };
  test('a name in bold is one that the app shows', () => {
    const wrong = ORDER.flatMap(([, a]) => [...plain(a.text).matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1]!).filter(n => !COMING[a.id]?.includes(n) && !app.includes(n.replace(/[.:]$/, '')) && !['Buy', 'Hold', 'Sell'].includes(n)).map(n => `${a.id}: ${n}`));
    expect(wrong).toEqual([]);
  });
  test('the figures that the engine has in its own code', () => {
    const minutes = (f: string, name: string): number => { const m = new RegExp(`\\b${name} = ([\\d_* .]+)[,;]`).exec(file(f)); return m![1]!.replaceAll('_', '').split('*').map(Number).reduce((a, b) => a * b) / 60_000; };
    const count = (f: string, name: string): number => Number(new RegExp(`\\b${name} = (\\d+)\\b`).exec(file(f))![1]);
    const worker = 'services/worker/src', pool = JSON.parse(file('config/universe.seed.json')) as { stocks: unknown[]; coins: unknown[] };
    expect({
      approvalMinutes: minutes(`${worker}/broker/ledger.ts`, 'APPROVAL_MS'), noStopMinutes: minutes(`${worker}/broker/stops.ts`, 'NO_STOP_MS'), compareMinutes: minutes(`${worker}/broker/reconcile.ts`, 'MARKET_HOURS_MS'),
      undoSeconds: minutes('apps/web/src/skip.ts', 'UNDO_MS') * 60, offlineHours: minutes('apps/web/src/api.ts', 'KEEP_MS') / 60, resetHours: minutes(`${worker}/broker/passkeys.ts`, 'WAIT_MS') / 60, passkeyNoticeDays: minutes(`${worker}/broker/passkeys.ts`, 'NOTICE_MS') / 1440,
      alertsMost: count(`${worker}/storage/alerts.ts`, 'MOST'), devicesMost: count(`${worker}/storage/push.ts`, 'MOST_DEVICES'), newsDays: count(`${worker}/storage/read-news.ts`, 'DAYS'), buildsADay: count(`${worker}/routes/universe.ts`, 'BUILDS_A_DAY'), listDays: count(`${worker}/run/let-in.ts`, 'KEPT_DAYS'), gradeWaitDays: count(`${worker}/pipeline/grading.ts`, 'GIVE_UP_DAYS'), carryDays: count(`${worker}/agents/research.ts`, 'CARRY_DAYS'),
      bigMove: `${count(`${worker}/run/history.ts`, 'BIG_MOVE_BPS') / 100}%`, poolShares: pool.stocks.length, poolCoins: pool.coins.length, checksShown: count('apps/web/src/screens/scorecard.tsx', 'ENOUGH'), alwaysMinutes: minutes(`${worker}/storage/alerts.ts`, 'HOUR'), compareCoinMinutes: minutes(`${worker}/broker/reconcile.ts`, 'COIN_HOURS_MS'),
      signInHours: Number(/session_duration: '(\d+)h'/.exec(file('scripts/cloudflare/provision.mjs'))![1]), safetyRepeatMinutes: Number(/bind\(before\(24 \* 60\), before\((\d+)\), now\)/.exec(file(`${worker}/storage/push.ts`))![1]),
      ...((m = /- (\d+) \* 60_000\)\.toISOString\(\) : fromLondon\(date, '([\d:]+)'\)/.exec(file(`${worker}/storage/read-calendar.ts`))!) => ({ remindMinutes: Number(m[1]), remindAt: m[2] }))(), coinStopRoom: `${(10_000 - Number(/COIN_STOP_LIMIT_BPS = ([\d_]+)n/.exec(file(`${worker}/broker/stops.ts`))![1]!.replace('_', ''))) / 100}%`,
    }).toEqual({ approvalMinutes: FIXED.approvalMinutes, noStopMinutes: FIXED.noStopMinutes, compareMinutes: FIXED.compareMinutes, undoSeconds: FIXED.undoSeconds, offlineHours: FIXED.offlineHours, resetHours: FIXED.resetHours, passkeyNoticeDays: FIXED.passkeyNoticeDays, alertsMost: FIXED.alertsMost, devicesMost: FIXED.devicesMost, newsDays: FIXED.newsDays, buildsADay: FIXED.buildsADay, listDays: FIXED.listDays, gradeWaitDays: FIXED.gradeWaitDays, carryDays: FIXED.carryDays, bigMove: FIXED.bigMove, poolShares: FIXED.poolShares, poolCoins: FIXED.poolCoins, coinStopRoom: FIXED.coinStopRoom, checksShown: FIXED.checksShown, alwaysMinutes: FIXED.alwaysMinutes, compareCoinMinutes: FIXED.compareCoinMinutes, signInHours: FIXED.signInHours, safetyRepeatMinutes: FIXED.safetyRepeatMinutes, remindMinutes: FIXED.remindMinutes, remindAt: FIXED.remindAt });
    // `alertMinutes` is the one that is held by itself, below.
    expect(Object.keys(FIXED).filter(k => k !== 'alertMinutes' && !file('apps/web/test/help.test.tsx').includes(`FIXED.${k}`))).toEqual([]);
    expect(file('services/worker/wrangler.jsonc')).toContain(`"*/${FIXED.alertMinutes} * * * *"`);
  });
  test('while news is off or coins have no figures, it says so', () => {
    expect([said('sentiment'), said('signals')].map(t => /not in use|switched off/.test(t))).toEqual([!ON.news, !ON.news]);
    expect(said('why-no-buy').toLowerCase().includes('coin')).toBe(true);
    expect(said('approve-and-confirm')).not.toMatch(/automatic(?:ally)? approv/i);
  });
  test('every state of an order, in the words that the order screens use', () => {
    const states = schemas.OrderStatus.shape.order.shape.status.options, labels = states.map(status => orderState({ status, filled_qty: '0' } as Parameters<typeof orderState>[0])[0]);
    expect(labels.filter(l => !said('what-an-order-says').includes(l))).toEqual([]);
  });
  test('every sign, call, check and kind of alert', () => {
    for (const s of schemas.Signal.options) expect(said('signals')).toContain(s === 'none' ? 'no verdict' : `| ${s.replace('-', '−')} |`);
    for (const c of schemas.Call.options) for (const id of ['from-signs-to-a-call', 'how-a-call-is-graded']) expect(said(id)).toContain(`${c[0]!.toUpperCase()}${c.slice(1)}`);
    for (const f of schemas.Alert.shape.frequency.options) expect(said('price-alerts')).toContain(`**${f[0]!.toUpperCase()}${f.slice(1)}**`);
  });
  test('every reason for a stop, and everything that can be not normal, as Agents says it', () => {
    const agents = plain(file('apps/web/src/screens/agents.tsx')).replaceAll('\\', '');
    const list = (name: string): string[] => { const body = new RegExp(`const ${name}: [^=]+= \\{([\\s\\S]*?)\\n\\};`).exec(agents)![1]!; return [...body.matchAll(/\w+: (?:'([^']+(?:'s [^']+)?)'|"([^"]+)")(?=,|\s*$)/gm)].map(m => (m[1] ?? m[2])!); };
    const causes = Object.values(CAUSES), parts = list('PARTS');
    expect([causes.length, parts.length]).toEqual([6, schemas.Agents.shape.not_normal.element.options.length]);
    expect(causes.filter(c => !said('when-pentad-stops-itself').includes(c))).toEqual([]);
    expect(parts.filter(p => !said('not-normal').includes(p))).toEqual([]);
  });
});

describe('the glossary', () => {
  test('is in order, says each word once and leads only to what is there', () => {
    const names = WORDS.map(w => w.word), sorted = [...names].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter(n => !/^\d/.test(n))).toEqual(sorted.filter(n => !/^\d/.test(n)));
    expect(WORDS.filter(w => w.more && !ids.has(w.more)).map(w => w.word)).toEqual([]);
  });
});

describe('the search', () => {
  const first = (typed: string): string | undefined => search(typed).articles[0]?.[1].id;
  test.each([
    ['how do I stop everything', 'stop-all-trading'], ['passkey', 'passkeys'], ['lost phone', 'lost-phone'], ['recovery code', 'recovery-code'], ['iphone', 'install'], ['drawdown', 'the-scorecard'], ['price old', 'why-a-price-can-be-old'],
    ['stop loss', 'the-stop-loss'], ['real money', 'modes'], ['conditions for real money', 'before-real-money'], ['tax', 'find-an-old-order'], ['why did it not buy', 'why-no-buy'], ['Rückstand', undefined], ['', undefined],
  ])('"%s"', (typed, id) => { expect(first(typed)).toBe(id); });
  test('finds a word of the glossary too, and takes the plural', () => {
    expect(search('ticker').words.map(w => w.word)).toEqual(['Ticker']);
    expect(search('orders').articles.length).toBeGreaterThan(3);
  });
});

describe('the screens', () => {
  test('Help shows the way in stages, takes up where the reader left it, and marks what was read', async () => {
    open('/help');
    await screen.findByText('Step by step');
    const [topic, article] = ORDER[0]!, second = ORDER[1]![1];
    expect(screen.getByRole('link', { name: /Start here/ }).getAttribute('href')).toBe(articlePath(article.id));
    expect(within(screen.getByRole('list')).getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(TOPICS.map(t => topicPath(t.id)));
    localStorage.setItem('pentad:help-read', JSON.stringify([article.id, 'gone', 7]));
    open('/help');
    await screen.findByText('Step by step');
    expect(screen.getByRole('link', { name: /Read on/ }).getAttribute('href')).toBe(articlePath(second.id));
    expect(screen.getByText(`1 of ${ORDER.length} read`)).toBeTruthy();
    expect(screen.getByText(`1 of ${topic.articles.length}`)).toBeTruthy();
  });
  test('what is typed goes nowhere: not to the Worker, not into the address, not into the history, not on the phone', async () => {
    open('/help');
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'passkey' } });
    fireEvent.click(await screen.findByRole('link', { name: new RegExp(`^${find('passkeys')![1].title}`) }));
    await screen.findByText(find('passkeys')![1].sum);
    expect([window.location.search, JSON.stringify(window.history.state)].join()).not.toMatch(/passkey.*typed|"kept"/);
    expect(vi.mocked(fetch).mock.calls.every(([url]) => url === '/api/passkeys')).toBe(true);
    expect(Array.from({ length: localStorage.length }, (_, k) => localStorage.getItem(localStorage.key(k)!))).not.toContain('passkey');
    // The way back leads to the same results.
    cleanup();
    window.history.replaceState(null, '', '/help');
    render(<App />);
    const box: HTMLInputElement = await screen.findByRole('searchbox');
    expect(box.value).toBe('passkey');
    fireEvent.change(box, { target: { value: 'xyzzy' } });
    expect(screen.getByRole('status').textContent).toContain('Nothing found.');
    fireEvent.change(box, { target: { value: '' } });
  });
  test.each(ORDER.map(([t, a], k) => [a.id, t, a, ORDER[k + 1]?.[1]] as const))('%s is drawn, with the way back and to the next', async (id, topic, a, next) => {
    open(articlePath(id));
    await screen.findByText(a.sum);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(a.title);
    expect(document.querySelector('header .back')!.getAttribute('href')).toBe(topicPath(topic.id));
    if (next) { const link = document.querySelector('.help-next')!; expect([link.textContent.trim(), link.getAttribute('href')]).toEqual([`Next${next.title}`, articlePath(next.id)]); }
    if (a.open) expect(screen.getByRole('link', { name: `Open ${a.open[0]}` }).getAttribute('href')).toBe(a.open[1]);
    expect(document.querySelector('.help-text')!.textContent).not.toMatch(/\*\*|__|\]\(|^\||undefined/);
    expect(document.querySelector('.help-text')!.textContent).not.toMatch(/stop-loss/); // it stays on one line
    // jsdom sees no scrolling: opened is read.
    expect(JSON.parse(localStorage.getItem('pentad:help-read')!)).toEqual([id]);
  });
  test('the glossary, and an address that is no page', async () => {
    open('/help/words');
    await screen.findByText('Glossary');
    expect(document.querySelectorAll('dt')).toHaveLength(WORDS.length);
    for (const at of ['/help/nothing', '/help/start/nothing', `/help/safety/${ORDER[0]![1].id}`]) {
      open(at);
      expect((await screen.findByRole('alert')).textContent).toBe('There is no such page in the help.');
    }
  });
});

test('the figures come from the settings', () => {
  const settings = JSON.parse(file('config/trading.json')) as { risk: { STOP_LOSS_PCT: number }; watchlist: { WATCHLIST_SLOTS: number }; news: { NO_BUY_DAYS_AFTER_NEWS: Record<string, number> } }, days = settings.news.NO_BUY_DAYS_AFTER_NEWS;
  expect([F.stop, F.slots]).toEqual([`${settings.risk.STOP_LOSS_PCT}%`, settings.watchlist.WATCHLIST_SLOTS]);
  // The article on why a name gets no Buy names these together, one figure for each group.
  expect(days).toEqual({ bankruptcy: F.newsBankrupt, accounts: F.newsBankrupt, fraud: F.newsFraud, delisting: F.newsFraud, halt: F.newsHalt, recall: F.newsHalt, probe: F.newsHalt });
});
