// Shared pieces of the design reference. Each function returns an HTML string and maps one-to-one
// to a component in design/components.md, so the app's React components can be ported from here.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..', '..');
export const D = JSON.parse(fs.readFileSync(path.join(root, 'packages/shared/fixtures/demo.json'), 'utf8'));
const ICON_DIR = path.join(here, '..', 'icons');
const cache = new Map();

// Icons: 24 x 24, drawn with strokes in the current text colour. `fill: true` also fills the shape.
export function icon(name, size = 20, opts = {}) {
  if (!cache.has(name)) {
    const raw = fs.readFileSync(path.join(ICON_DIR, name + '.svg'), 'utf8').replace(/<!--[\s\S]*?-->/g, '');
    const inner = raw.match(/<svg[^>]*>([\s\S]*)<\/svg>/)[1].replace(/\s+/g, ' ').trim();
    const vb = (raw.match(/viewBox="([^"]+)"/) || [])[1] || '0 0 24 24';
    cache.set(name, { inner, vb, solid: /data-solid/.test(raw) });
  }
  const { inner, vb, solid } = cache.get(name);
  const paint = solid
    ? 'fill="currentColor" stroke="none"'
    : `fill="${opts.fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${opts.sw || 2}" stroke-linecap="round" stroke-linejoin="round"`;
  return `<svg class="ic${opts.cls ? ' ' + opts.cls : ''}" width="${size}" height="${size}" viewBox="${vb}" ${paint} aria-hidden="true">${inner}</svg>`;
}

export const money = (v, dp = 2) => '$' + Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
export const pct = (v, dp = 1) => (v > 0 ? '+' : v < 0 ? '\u2212' : '') + Math.abs(v).toFixed(dp) + '%';
export const tone = v => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
export const sig = s => ['F', 'S', 'T'].map(k => `<span>${k}${s[k] === '-' ? '\u2212' : s[k]}</span>`).join('');

export function logo(sym, size = 30) {
  const a = D.assets[sym];
  const [kind, val] = a.logo.glyph.split(':');
  const glyph = kind === 'icon' ? icon(val, Math.round(size * 0.62), { sw: 2.4 }) : `<span style="font-size:${Math.round(size * 0.56)}px">${val}</span>`;
  return `<span class="logo" style="width:${size}px;height:${size}px;background:${a.logo.bg};color:${a.logo.fg}" aria-hidden="true">${glyph}</span>`;
}

export const callPill = call => `<span class="call ${call.toLowerCase()}">${call}</span>`;
export const arrowBtn = () => `<span class="arrow-btn">${icon('arrow-right', 18, { sw: 2.4 })}</span>`;
export const tile = (name, kind = 'olive', size = 44) => `<span class="tile ${kind}" style="width:${size}px;height:${size}px">${icon(name, Math.round(size * 0.52))}</span>`;
export const paperPill = () => `<a class="paper" href="13-agents.html"><i></i>Paper mode</a>`;

export const hdrTab = () => `
<header class="hdr tab">
  <a class="menubtn" href="02-menu.html" aria-label="Menu">${icon('menu', 24)}</a>
  <a class="brand" href="01-today.html" aria-label="Pentad: Today">${icon('logo', 30)}<span class="wordmark">Pentad</span></a>
  ${paperPill()}
  <a class="bell" href="12-notifications.html" aria-label="Notifications">${icon('bell', 24)}</a>
</header>`;

export const hdrBack = (label, href, right = paperPill()) => `
<header class="hdr sub">
  <a class="back" href="${href}">${icon('chevron-left', 20, { sw: 2.4 })}<span>${label}</span></a>
  ${right}
</header>`;

export const title = (text, sub = '', cls = '') => `
<div class="title ${cls}">
  <div><h1>${text}</h1>${sub ? `<p class="title-sub">${sub}</p>` : ''}</div>
  <span class="sample">Sample data</span>
</div>`;

export const h2 = (text, right = '') => `<div class="h2row"><h2>${text}</h2>${right}</div>`;

export const linkRow = ({ href, iconName, tileKind, label, right = '', cls = '' }) => `
<a class="card linkrow ${cls}" href="${href}">
  ${tileKind ? tile(iconName, tileKind, 36) : `<span class="lr-ic">${icon(iconName, 24)}</span>`}
  <b>${label}</b><span class="lr-right">${right}</span>${icon('chevron-right', 20, { sw: 2.4 })}
</a>`;

export const kv = rows => `<div class="card kv">${rows.map(([k, v]) => `<div class="kv-row"><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;

export const checks = list => `<div class="card checks">${list.map(c => `
  <div class="ck-row"><span class="${c.ok ? 'ok' : 'bad'}">${icon(c.ok ? 'circle-check' : 'circle-x', 20)}</span><span class="ck-label">${c.label}</span><span class="ck-val${c.ok ? '' : ' bad'}">${c.value}</span></div>`).join('')}</div>`;

export const chips = (items, active) => `<div class="chips">${items.map(i => {
  const [label, ic] = Array.isArray(i) ? i : [i];
  return `<span class="chip${label === active ? ' on' : ''}">${ic ? icon(ic, 17) : ''}${label}</span>`;
}).join('')}</div>`;

export const toggle = on => `<span class="toggle${on ? ' on' : ''}" role="switch" aria-checked="${on}"><i></i></span>`;

const NAV = [['today', 'Today', 'home', '01-today.html'], ['proposals', 'Proposals', 'square-check', '15-proposals.html'], ['scorecard', 'Scorecard', 'trending-up', '20-scorecard.html'], ['agents', 'Agents', 'agents', '13-agents.html']];
export const nav = active => `
<nav class="nav" aria-label="Main">${NAV.map(([k, label, ic, href]) => `
  <a href="${href}" class="${k === active ? 'on' : ''}"${k === active ? ' aria-current="page"' : ''}>${icon(ic, 26, { sw: 1.9 })}<span>${label}</span></a>`).join('')}
</nav>`;
