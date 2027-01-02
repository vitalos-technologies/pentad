#!/usr/bin/env node
// Writes design/navigation.md and design/screens/NN-name.md from four sources, so the screen specs cannot drift:
//   design/screens.meta.json                          purpose, data, states (written by hand)
//   design/reference/screens/*.html                   the exact copy, in reading order
//   design/mockups/measurements/tap-links.json        every tap target in the Owner's walkthrough
//   design/mockups/measurements/anchors.json          where each piece of text sits in the mockup
// No dependencies.   node scripts/gen_design_docs.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const j = p => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const meta = j('design/screens.meta.json').screens;
const links = j('design/mockups/measurements/tap-links.json');
const anchors = j('design/mockups/measurements/anchors.json').screens;
const byN = new Map(meta.map((s, k) => [k + 1, s]));

const copyOf = id => {
  let html = fs.readFileSync(path.join(root, 'design/reference/screens', id + '.html'), 'utf8');
  html = html.slice(html.indexOf('<main'), html.indexOf('<nav')).replace(/<svg[\s\S]*?<\/svg>/g, ' ').replace(/<br\s*\/?>/g, ' ');
  const seen = new Set(), out = [];
  for (let t of html.split(/<[^>]+>/)) {
    t = t.replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    if (t.length < 2 || /^[·\s]+$/.test(t)) continue;
    if (!seen.has(t)) { seen.add(t); out.push(t); }
  }
  return out;
};

// Name a tap target from where it sits and the text the mockup has inside it.
const describe = (l, id) => {
  const H = l.pageH, yb = l.y_top + l.h;
  if (l.y_top > H - 75) return 'Bottom bar: ' + ['Today', 'Proposals', 'Scorecard', 'Agents'][Math.min(3, Math.floor((l.x + l.w / 2) / 97.5))];
  if (l.y_top < 6 && l.h < 60) {
    const cx = l.x + l.w / 2;
    const tab = ['01-today', '07-market-news', '13-agents', '15-proposals', '20-scorecard'].includes(id);
    if (cx < 150) return tab ? 'Header: Pentad wordmark' : 'Header: back link';
    if (cx > 345 && tab) return 'Header: bell';
    return 'Header: Paper mode pill';
  }
  const inside = (anchors[id]?.anchors || []).filter(a => a.y >= l.y_top - 1 && a.y <= yb + 1 && (a.x === null ? l.w > 250 : a.x >= l.x - 4 && a.x <= l.x + l.w));
  const words = inside.slice(0, 3).map(a => a.text).join(' / ');
  return words ? `"${words}"` : `area at ${Math.round(l.x)}, ${Math.round(l.y_top)} (${Math.round(l.w)} x ${Math.round(l.h)})`;
};

const taps = new Map(meta.map(s => [s.id, []]));
/** Opened NOVA's form in the walkthrough, which no other day has a reason for. Since then there is a list of all of them (APP-241). */
const ALERTS = { id: '41-alert-centre', name: 'Alert centre' };
/** The manager's view of one holding opened the whole run. What was found on that name is nearer (APP-105). */
const REPORT = { id: '33-agent-report', name: 'Agent report' };
for (const l of links) {
  const from = byN.get(l.page), to = l.page === 2 && l.to === 11 ? ALERTS : l.page === 4 && l.to === 14 ? REPORT : byN.get(l.to);
  if (!from || !to) continue;
  taps.get(from.id).push({ what: describe(l, from.id), to, y: l.y_top, x: l.x });
}
for (const list of taps.values()) list.sort((a, b) => a.y - b.y || a.x - b.x);

// ---- design/navigation.md ----
const nav = ['# Navigation: every tap in the Owner\'s walkthrough', '',
  'Written by `scripts/gen_design_docs.mjs` from the link areas in the mockup PDF (`design/mockups/measurements/tap-links.json`,',
  `${links.length} areas). Each row is one tappable area: where it is, the words inside it, and where it goes. The app must`,
  'honour every row (gate: Phase 6, "every tap in the navigation map works"). A tap target named by position has no text',
  'inside it in the mockup (a chart, an icon).', '',
  '## Rules that hold on every screen', '',
  '- The menu button opens the menu over the screen: a list of what is on Menu, with a search. The Pentad wordmark opens Today, and on Today',
  '  goes to its top. Both are the Owner\'s decision after the walkthrough (ADR-025), where the wordmark opened Menu.',
  '- On other screens the back link returns to the parent named beside it. When the screen was',
  '  opened from there, that is one step back; otherwise the parent takes the screen\'s place. So the phone\'s own back never leads',
  '  into a screen that was just left. The full-screen chart is a step of its own: the phone\'s back closes it.',
  '- The Paper mode pill opens Agents. The bell opens Notifications.',
  '- The bottom bar opens Today, Proposals, News, Scorecard and Agents. News is the Owner\'s decision after the',
  '  walkthrough (ADR-039): it has the header of a tab, where the walkthrough had a back link to Today. Portfolio is a tab on Today (ADR-030).',
  '- "Price alerts" on Menu opens the list of all alerts (APP-241). The walkthrough had the form of its example name there.',
  '- "Manager view" on Position opens the agents\' report on that name (APP-105). The walkthrough had the whole run there.', ''];
for (const s of meta) {
  nav.push(`## ${s.id.slice(0, 2)} ${s.name} (\`${s.route}\`)`, '', '| Tap | Goes to |', '| --- | --- |');
  const rows = new Set();
  for (const t of taps.get(s.id)) rows.add(t.what === 'Header: Pentad wordmark' ? '| Header: menu button | the menu over the screen |\n| Header: Pentad wordmark | 01 Today |' : `| ${t.what} | ${t.to.id.slice(0, 2)} ${t.to.name} |`);
  nav.push(...rows, '');
}
fs.writeFileSync(path.join(root, 'design/navigation.md'), nav.join('\n'));

// ---- design/screens/NN-name.md ----
fs.mkdirSync(path.join(root, 'design/screens'), { recursive: true });
for (const s of meta) {
  const n = s.id.slice(0, 2);
  const frame = anchors[s.id]?.frame || [390, 845];
  const rows = new Set();
  for (const t of taps.get(s.id)) if (!t.what.startsWith('Bottom bar') && !t.what.startsWith('Header')) rows.add(`| ${t.what} | ${t.to.id.slice(0, 2)} ${t.to.name} |`);
  const md = [`# ${n} ${s.name}`, '',
    'Written by `scripts/gen_design_docs.mjs`; edit `design/screens.meta.json` or the reference, then regenerate.', '',
    '| | |', '| --- | --- |',
    `| Mockup (source of truth) | \`design/mockups/${s.id}.png\` (${frame[0]} x ${frame[1]} px) |`,
    `| Working copy | \`design/reference/screens/${s.id}.html\` |`,
    `| Route | \`${s.route}\` |`, `| Bottom bar tab lit | ${s.tab} |`, `| Data | \`${s.api}\` |`, `| Requirements | ${s.req} |`, '',
    '## Purpose', '', s.purpose, '',
    '## Blocks, top to bottom', '', '| Block | Shows and does |', '| --- | --- |',
    ...s.blocks.map(([a, b]) => `| ${a} | ${b} |`), '',
    '## Copy, word for word (sample data from the mockup)', '', 'The app shows less of it (ADR-029): `TAKEN_OUT` in `scripts/design_check.mjs` names what stands behind an "i" there.', '',
    'In reading order. Fixed wording must match exactly; figures, names and dates are sample data from',
    '`packages/shared/fixtures/demo.json` and change with real data. "Sample data" shows only in demo mode.', '',
    ...copyOf(s.id).map(t => `- ${t}`), '',
    '## Taps in the mockup', '', rows.size ? '| Tap | Goes to |' : 'None beyond the header and the bottom bar.', ...(rows.size ? ['| --- | --- |', ...rows] : []), '',
    '## States', '', `- **Loading:** the blocks above as skeletons in their final sizes; no layout shift when data arrives.`,
    `- **Empty:** ${s.empty}`,
    '- **Error:** the block that failed says what is missing, such as "The chart could not load", with a retry and what still holds behind the "i"; the rest of the screen stays.',
    '- **Offline:** the last saved data with "Saved 28 Dec, 21:42"; actions that change anything are disabled and say why.', '',
    '## With real data', '', s.live_data, '',
    '## Acceptance', '',
    `- In demo mode, \`node scripts/design_check.mjs ${n}\` puts the text within 6 px of the mockup (${anchors[s.id]?.anchors.length ?? 0} anchors).`,
    '- Every tap in the table above works; header and bottom bar behave as on every screen (`design/navigation.md`).',
    '- The four states above are covered by tests (TST-006), and colours, radii and type come only from `design/tokens.json`.', ''];
  fs.writeFileSync(path.join(root, 'design/screens', s.id + '.md'), md.join('\n'));
}
console.log(`wrote design/navigation.md and ${meta.length} screen specs`);
