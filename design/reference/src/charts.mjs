// Charts for the design reference, drawn as inline SVG from seeded sample series.
// The app draws the same shapes from real series; colours and line weights are the contract here.
let uid = 0;

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function series(n, seed, drift = 0.6, vol = 3.2) {
  const r = rng(seed);
  const v = [0];
  for (let i = 1; i < n; i++) v.push(v[i - 1] + drift + (r() - 0.5) * vol);
  return v;
}

function scale(v, w, h, top, bottom) {
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  return v.map((y, i) => [(i / (v.length - 1)) * w, top + (1 - (y - min) / span) * (h - top - bottom)]);
}
const line = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');

// Area chart: solid line, soft fill under it, optional dashed comparison line and end dot.
export function area({ w = 362, h = 100, seed = 7, n = 96, drift = 0.62, vol = 3.4, color = 'var(--lime)', bench = true, dot = true, endInset = 6, data = null } = {}) {
  if (data) return traced({ w, h, ...data });
  const id = 'g' + ++uid;
  const pts = scale(series(n, seed, drift, vol), w - endInset, h, 6, h * 0.2);
  const last = pts[pts.length - 1], first = pts[0];
  const benchPts = scale(series(n, seed + 11, 0.3, 0.5), w - endInset, h, 0, 0).map(([x], i) => [x, first[1] + (last[1] + (first[1] - last[1]) * 0.42 - first[1]) * (i / (n - 1)) + Math.sin(i / 7) * 1.4]);
  return `<svg class="area" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Value over time">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".30"/><stop offset=".75" stop-color="${color}" stop-opacity=".05"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
  <path d="${line(pts)} L${last[0].toFixed(1)} ${h} L0 ${h} Z" fill="url(#${id})"/>
  ${bench ? `<path d="${line(benchPts)}" fill="none" stroke="#8E95A0" stroke-width="1.4" stroke-dasharray="6 5"/>` : ''}
  <path d="${line(pts)}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
  ${dot ? `<circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" fill="var(--bg)" stroke="${color}" stroke-width="2.2"/>` : ''}
</svg>`;
}

// The same chart from real values: Today's lines, read off the mockup (packages/shared/fixtures/demo.json, "equity").
function traced({ w, h, values, compare }) {
  const id = 'g' + ++uid;
  const all = [...values, ...compare], min = Math.min(...all), span = Math.max(...all) - min;
  const place = v => v.map((y, i) => [(i / (v.length - 1)) * (w - 4), 6 + (1 - (y - min) / span) * h * 0.605]);
  const pts = place(values), last = pts[pts.length - 1];
  return `<svg class="area" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Value over time">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--lime)" stop-opacity=".30"/><stop offset=".75" stop-color="var(--lime)" stop-opacity=".05"/><stop offset="1" stop-color="var(--lime)" stop-opacity="0"/></linearGradient></defs>
  <path d="${line(pts)} L${last[0].toFixed(1)} ${h} L0 ${h} Z" fill="url(#${id})"/>
  <path d="${line(place(compare))}" fill="none" stroke="var(--text-3)" stroke-width="1.4" stroke-dasharray="6 5"/>
  <path d="${line(pts)}" fill="none" stroke="var(--lime)" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
  <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="4" fill="var(--bg)" stroke="var(--lime)" stroke-width="2.2"/>
</svg>`;
}

export function spark({ w = 68, h = 22, seed = 3, up = true } = {}) {
  const pts = scale(series(40, seed, up ? 0.5 : -0.5, 2.2), w, h, 2, 2);
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${line(pts)}" fill="none" stroke="${up ? 'var(--mint)' : 'var(--coral)'}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// Donut: parts are [{ pct, color }], drawn clockwise from the top, with a label in the hole.
export function donut({ size = 158, stroke = 34, parts, big, small }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, gap = 2;
  let off = 0;
  const arcs = parts.map(p => {
    const len = (p.pct / 100) * c;
    const s = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${p.color}" stroke-width="${stroke}" stroke-dasharray="${(len - gap).toFixed(2)} ${(c - len + gap).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
    off += len;
    return s;
  }).join('');
  return `<div class="donut" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Investment mix">${arcs}</svg><div class="donut-mid"><b>${big}</b><span>${small}</span></div></div>`;
}

// Candles with a 200-day average line, a dashed last-price line, value tags and volume bars.
export function candles({ w = 362, h = 268, seed = 21, n = 44, lastLabel = '412.60', avgLabel = '368.39', xLabels = ['16 Nov', '30 Nov', '14 Dec', '28 Dec'] } = {}) {
  const r = rng(seed), plotW = w - 44, priceH = h - 78, volTop = h - 62, volH = 38;
  const closes = series(n + 1, seed, 0.9, 5.2);
  const min = Math.min(...closes) - 6, max = Math.max(...closes) + 4;
  const y = v => 14 + (1 - (v - min) / (max - min)) * (priceH - 20);
  const step = plotW / n;
  let out = '';
  for (let g = 0; g < 5; g++) out += `<line x1="0" x2="${plotW}" y1="${(14 + (g * (priceH - 20)) / 4).toFixed(1)}" y2="${(14 + (g * (priceH - 20)) / 4).toFixed(1)}" stroke="#1E2327" stroke-width="1"/>`;
  for (let g = 1; g < 4; g++) out += `<line y1="8" y2="${volTop + volH}" x1="${((g * plotW) / 4).toFixed(1)}" x2="${((g * plotW) / 4).toFixed(1)}" stroke="#171B1E" stroke-width="1"/>`;
  for (let i = 0; i < n; i++) {
    const o = closes[i], c = closes[i + 1], up = c >= o, col = up ? 'var(--mint)' : 'var(--coral)';
    const hi = Math.max(o, c) + r() * 3.2, lo = Math.min(o, c) - r() * 3.2, x = i * step + step / 2;
    out += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${y(hi).toFixed(1)}" y2="${y(lo).toFixed(1)}" stroke="${col}" stroke-width="1.2"/>`;
    out += `<rect x="${(x - step * 0.3).toFixed(1)}" y="${y(Math.max(o, c)).toFixed(1)}" width="${(step * 0.6).toFixed(1)}" height="${Math.max(1.5, Math.abs(y(o) - y(c))).toFixed(1)}" rx="1" fill="${col}"/>`;
    const vh = 8 + r() * (volH - 8);
    out += `<rect x="${(x - step * 0.32).toFixed(1)}" y="${(volTop + volH - vh).toFixed(1)}" width="${(step * 0.64).toFixed(1)}" height="${vh.toFixed(1)}" fill="${col}" opacity=".85"/>`;
  }
  const yLast = y(closes[n]), yA0 = y(min + (max - min) * 0.12), yA1 = y(min + (max - min) * 0.5);
  out += `<path d="M0 ${yA0.toFixed(1)} C ${plotW * 0.35} ${(yA0 - 14).toFixed(1)}, ${plotW * 0.6} ${(yA1 + 16).toFixed(1)}, ${plotW} ${yA1.toFixed(1)}" fill="none" stroke="var(--purple)" stroke-width="1.8"/>`;
  out += `<line x1="0" x2="${plotW}" y1="${yLast.toFixed(1)}" y2="${yLast.toFixed(1)}" stroke="var(--mint)" stroke-width="1.2" stroke-dasharray="4 4"/><circle cx="${(plotW - step / 2).toFixed(1)}" cy="${yLast.toFixed(1)}" r="3.4" fill="var(--mint)"/>`;
  const tag = (yy, text, col) => `<g><rect x="${plotW + 4}" y="${(yy - 8).toFixed(1)}" width="42" height="16" rx="4" fill="${col}"/><text x="${plotW + 25}" y="${(yy + 4).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0B0D0E">${text}</text></g>`;
  out += tag(yLast, lastLabel, 'var(--mint)') + tag(yA1, avgLabel, 'var(--purple)');
  out += `<line x1="0" x2="${plotW + 44}" y1="${volTop + volH + 0.5}" y2="${volTop + volH + 0.5}" stroke="#40464C" stroke-width="1"/>`;
  const labelX = [39, 128, 205, 286]; // measured from the mockup
  xLabels.forEach((t, i) => { out += `<text x="${(labelX[i] ?? 20 + (i * (plotW - 40)) / (xLabels.length - 1)).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="10.5" fill="#C2C7D0">${t}</text>`; });
  return `<svg class="candles" width="${w}" height="${h}" viewBox="0 0 ${w + 4} ${h}" role="img" aria-label="Price candles with 200-day average and volume">${out}</svg>`;
}

// Price-alert chart: mint area with a dashed target line and a bell at its right end.
export function alertChart({ w = 362, h = 84, seed = 5 } = {}) {
  const id = 'g' + ++uid;
  const pts = scale(series(80, seed, 0.5, 2.4), w - 34, h, 22, 6);
  const last = pts[pts.length - 1];
  return `<svg class="area" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Price against the alert level">
  <defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--mint)" stop-opacity=".28"/><stop offset="1" stop-color="var(--mint)" stop-opacity="0"/></linearGradient></defs>
  <line x1="0" x2="${w - 22}" y1="9" y2="9" stroke="var(--amber)" stroke-width="1.4" stroke-dasharray="5 4"/>
  <path d="${line(pts)} L${last[0].toFixed(1)} ${h} L0 ${h} Z" fill="url(#${id})"/>
  <path d="${line(pts)}" fill="none" stroke="var(--mint)" stroke-width="2" stroke-linejoin="round"/>
  <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3" fill="var(--bg)" stroke="var(--mint)" stroke-width="2"/>
</svg>`;
}
