// The 20 screens of the Owner's walkthrough mockup, in mockup order. Copy is word for word from the mockup;
// values come from packages/shared/fixtures/demo.json. Links follow design/navigation.md.
import { D, money, pct, tone, sig, icon, logo, callPill, arrowBtn, tile, paperPill, hdrTab, hdrBack, title, h2, linkRow, kv, checks, chips, toggle } from './ui.mjs';
import { area, spark, donut, candles, alertChart } from './charts.mjs';

const A = D.assets;
const P = D.portfolio;
const prop = D.proposals[0];
const blocked = D.proposals[1];
const R = D.research.NOVA;
const AGENT_ICON = { fundamentals: ['file-text', 'purple'], sentiment: ['chat', 'cyan'], technicals: ['trending-up', 'amber'], manager: ['briefcase', 'lime'], risk: ['shield-check', 'mint'] };
const agentIcon = (k, size = 26) => `<span class="ag-ic c-${AGENT_ICON[k][1]}">${icon(AGENT_ICON[k][0], size)}</span>`;
const hrefFor = sym => (sym === 'MERI' ? '04-position.html' : '09-asset.html');

const today = () => ({
  n: 1, id: 'today', name: 'Today', tall: true, nav: 'today', body: `
${hdrTab()}
<a class="pv" href="03-portfolio.html">
  <div class="pv-top"><span class="pv-label">Portfolio value ${icon('eye', 18)}</span><span class="sample">Sample data</span></div>
  <div class="hero">${money(P.value, 0)}</div>
</a>
<div class="legend"><span class="lg c-lime"><i class="ln"></i><b>${pct(P.since_start_pct, 2)} since start</b></span><span class="lg"><i class="ln dash"></i>Buy &amp; hold&nbsp; ${pct(P.benchmark_pct, 2)}</span></div>
<a class="chart" href="20-scorecard.html">${area({ w: 362, h: 90, data: { values: D.equity.pentad, compare: D.equity.benchmark } })}</a>
<a class="runrow" href="14-daily-run.html"><span class="c-mint">${icon('circle-check', 20)}</span><b>${D.run.researched.done} of ${D.run.researched.total} researched</b><span class="muted">${D.run.finished_label}</span></a>
<a class="card cta" href="15-proposals.html">${tile('file-text')}<div class="cta-text"><div class="cta-title">1 proposal to review</div><div class="cta-sub">Buy NOVA · 4% of portfolio</div></div>${arrowBtn()}</a>
<div class="h2row"><a href="06-watchlist.html"><h2>Watchlist</h2></a><a href="06-watchlist.html" class="h2icon" aria-label="Edit watchlist">${icon('settings-2', 24)}</a></div>
<div class="card list wide">${D.watchlist.items.map(it => `
  <a class="row wl" href="${hrefFor(it.symbol)}">${logo(it.symbol, 30)}<div class="row-main"><div class="tk">${it.symbol}</div><div class="sub">${A[it.symbol].sub}</div></div><div class="sigs">${sig(it.signals)}</div><div class="row-num"><div class="num">${money(A[it.symbol].price)}</div><div class="chg ${tone(A[it.symbol].change_pct)}">${pct(A[it.symbol].change_pct)}</div></div>${callPill(it.call)}</a>`).join('')}
</div>` });

const menu = () => ({
  n: 2, id: 'menu', name: 'Menu', tall: false, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Menu')}
<a class="card cta wallet" href="03-portfolio.html"><span class="c-lime wallet-ic">${icon('wallet', 38, { sw: 1.8 })}</span><i class="vr"></i><div class="cta-text"><div class="cta-sub">Paper portfolio</div><div class="wallet-num">${money(P.value)}</div></div>${arrowBtn()}</a>
${h2('Markets')}
<div class="grid2">
  <a class="card mtile" href="05-discover.html"><span class="c-lime">${icon('compass', 28)}</span><b>Discover</b></a>
  <a class="card mtile" href="06-watchlist.html"><span class="c-purple">${icon('star', 28)}</span><b>Watchlist</b></a>
  <a class="card mtile" href="07-market-news.html"><span class="c-amber">${icon('newspaper', 28)}</span><b>Market news</b></a>
  <a class="card mtile" href="08-calendar.html"><span class="c-cyan">${icon('calendar-days', 28)}</span><b>Calendar</b></a>
</div>
${h2('Activity')}
<div class="card mlist">
  <a class="mrow" href="12-notifications.html">${icon('bell', 24)}<b>Notifications</b><span class="badge">${D.notifications.unread}</span>${icon('chevron-right', 20, { sw: 2.4 })}</a>
  <a class="mrow" href="11-price-alert.html">${icon('bell-plus', 24)}<b>Price alerts</b>${icon('chevron-right', 20, { sw: 2.4 })}</a>
  <a class="mrow" href="19-order-history.html">${icon('clock', 24)}<b>Order history</b>${icon('chevron-right', 20, { sw: 2.4 })}</a>
  <a class="mrow" href="14-daily-run.html">${icon('agents', 24)}<b>Daily run</b><span class="c-mint mright">${icon('check', 18, { sw: 2.6 })} Complete</span>${icon('chevron-right', 20, { sw: 2.4 })}</a>
</div>
<a class="card mlist single" href="13-agents.html"><span class="mrow"><span class="c-mint">${icon('shield-check', 24)}</span><b>Risk controls</b><span class="muted mright">${icon('lock', 17)} Live locked</span>${icon('chevron-right', 20, { sw: 2.4 })}</span></a>` });

const portfolio = () => ({
  n: 3, id: 'portfolio', name: 'Portfolio', tall: true, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Portfolio')}
<div class="hero mid">${money(P.value)}</div>
<div class="since c-mint">${pct(P.since_start_pct, 2)} since start</div>
<div class="split">
  <div class="split-item"><span class="c-lime">${icon('trending-up', 28)}</span><div><span class="lbl">Invested</span><b>${money(P.invested)}</b></div></div>
  <i class="vr"></i>
  <div class="split-item"><span class="c-lime">${icon('wallet', 28)}</span><div><span class="lbl">Cash</span><b>${money(P.cash)}</b></div></div>
</div>
<div class="card mix wide">
  <h2>Investment mix</h2>
  <div class="mix-body">${donut({ parts: P.holdings.map(h => ({ pct: h.mix_pct, color: h.mix_color })), big: P.holdings.length, small: 'assets' })}
    <div class="mix-legend">${P.holdings.map(h => `<div class="mix-row"><i style="background:${h.mix_color}"></i><b>${h.symbol}</b><b>${h.mix_pct}%</b></div>`).join('')}</div>
  </div>
</div>
${h2('Holdings', '<span class="muted">Value / Return</span>')}
<div class="card list wide">${P.holdings.map(h => `
  <a class="row hold" href="04-position.html">${logo(h.symbol, 33)}<div class="row-main"><div class="tk">${h.symbol}</div><div class="sub">${A[h.symbol].sub}</div></div><div class="row-num"><div class="num">${money(h.value)}</div><div class="chg ${tone(h.return_pct)}">${pct(h.return_pct, 2)}</div></div></a>`).join('')}
</div>
${linkRow({ href: '19-order-history.html', iconName: 'clock', label: 'Order history', cls: 'wide tallrow' })}` });

const position = () => {
  const h = P.holdings[0];
  return {
    n: 4, id: 'position', name: 'Position', tall: false, nav: 'today', body: `
${hdrBack('Portfolio', '03-portfolio.html')}
${title('Position')}
<div class="ident">${logo('MERI', 40)}<div class="ident-main"><div class="ident-name">${A.MERI.name}</div><div class="sub">MERI · ${h.qty} shares</div></div>${callPill(h.call)}</div>
<div class="hero small">${money(h.value)}</div>
<div class="since"><b class="c-mint">+${money(h.return_abs)}&nbsp; (${pct(h.return_pct, 2)})</b><span class="muted">All time</span></div>
<div class="chart tight">${area({ w: 362, h: 96, seed: 19, drift: 0.7, vol: 3 })}</div>
<div class="ranges">${['1D', '1W', '1M', '3M', '1Y', 'All'].map(r => `<span class="${r === 'All' ? 'on' : ''}">${r}</span>`).join('')}</div>
${h2('Position details')}
${kv([['Average cost', money(h.avg_cost)], ['Last price', money(h.last)], ['Portfolio weight', h.weight_pct.toFixed(2) + '%'], ['Stop-loss', money(h.stop_loss)]])}
<a class="card cta slim" href="14-daily-run.html">${tile('briefcase-business', 'olive', 38)}<div class="cta-text"><div class="cta-title sm">Manager view</div><div class="cta-sub">${h.manager_view}</div></div>${icon('chevron-right', 20, { sw: 2.4 })}</a>
<div class="btn-row"><a class="btn primary" href="11-price-alert.html">${icon('bell', 20)}Set alert</a><a class="btn outline" href="19-order-history.html">${icon('clock', 20)}History</a></div>` };
};

const discover = () => ({
  n: 5, id: 'discover', name: 'Discover', tall: true, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Discover', '', 'big')}
<div class="field">${icon('search', 22)}<span>Search names or tickers</span>${icon('settings-2', 22)}</div>
${chips(['All', 'US stocks', 'Crypto'], 'All')}
<div class="grid2 sectors">${D.discover.sectors.map((s, i) => `
  <div class="card sector"><span class="c-${s.icon_color}">${icon(s.icon, 34, { sw: 1.7 })}</span><div><b>${s.name}</b>${spark({ w: 104, h: 26, seed: 30 + i, up: s.direction === 'up' })}</div></div>`).join('')}
</div>
${h2('Market movers', `<span class="muted dd">Today ${icon('chevron-down', 18, { sw: 2.4 })}</span>`)}
<div class="card list wide">${D.discover.movers.map((m, i) => `
  <a class="row mover" href="09-asset.html">${logo(m.symbol, 33)}<div class="row-main"><div class="tk">${m.symbol}</div><div class="sub">${A[m.symbol].sub}</div></div>${spark({ w: 68, h: 22, seed: 40 + i, up: A[m.symbol].change_pct > 0 })}<div class="row-num"><div class="num">${money(A[m.symbol].price)}</div><div class="chg ${tone(A[m.symbol].change_pct)}">${pct(A[m.symbol].change_pct)}</div></div><span class="${m.saved ? 'c-lime' : ''}">${icon('bookmark', 22, { fill: m.saved })}</span></a>`).join('')}
</div>
<a class="card cta" href="06-watchlist.html">${tile('star')}<div class="cta-text"><div class="cta-title">Research watchlist</div><div class="cta-sub">5 of 5 slots in use</div></div>${arrowBtn()}</a>` });

const watchlist = () => ({
  n: 6, id: 'watchlist', name: 'Watchlist', tall: false, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Watchlist')}
<div class="card daily">${tile('star', 'olive', 46)}<div class="daily-main"><div class="daily-top"><b>Daily research</b><b>5 of 5</b></div><div class="segs">${'<i></i>'.repeat(5)}</div><div class="cta-sub">Agents review these assets each day at 21:15 UK.</div></div></div>
${h2('Your five', `<span class="muted dd">Reorder ${icon('arrow-up-down', 18, { sw: 2.2 })}</span>`)}
<div class="card list">${D.watchlist.items.map(it => `
  <div class="row swap"><span class="grip">${icon('grip-vertical', 20)}</span>${logo(it.symbol, 33)}<div class="row-main"><div class="tk">${it.symbol}</div><div class="sub">${A[it.symbol].sub}</div></div><a class="swap-btn" href="05-discover.html">${icon('arrow-left-right', 16, { sw: 2.2 })}Swap</a></div>`).join('')}
</div>
${linkRow({ href: '05-discover.html', iconName: 'search', tileKind: 'olive', label: 'Discover assets' })}
<p class="note">${icon('info', 20)}<span>Swaps apply at the next run. Your open positions stay in your portfolio.</span></p>
<a class="btn primary block" href="01-today.html">Save watchlist</a>` });

const marketNews = () => {
  const f = D.news.feature;
  return {
    n: 7, id: 'market-news', name: 'Market news', tall: false, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Market news', '', 'compact')}
${chips(['Watchlist', 'Markets', ['Saved', 'bookmark']], 'Watchlist')}
<a class="card feature" href="09-asset.html">
  <img src="../img/${f.image}" alt="" width="362" height="122">
  <div class="feature-body">
    <div class="feature-meta">${logo(f.symbol, 23)}<b>${f.symbol}</b><span>· &nbsp;${f.kind} &nbsp;· &nbsp;${f.age}</span>${icon('bookmark', 20)}</div>
    <div class="feature-title">Novaline raises guidance<br>as revenue climbs 31%</div>
    <div class="feature-used"><span class="c-purple">${icon('file-text', 18)}</span>Used by ${f.used_by} ${icon('chevron-right', 16, { sw: 2.4 })}</div>
  </div>
</a>
${h2('Latest')}
<div class="latest">${D.news.latest.map(n => `
  <a class="news-row" href="09-asset.html"><div><div class="news-meta"><b class="c-${n.color}">${n.symbol}</b> · ${n.age}</div><div class="news-title">${n.headline}</div></div><img src="../img/${n.image}" alt="" width="98" height="52"></a>`).join('')}
</div>
${linkRow({ href: '08-calendar.html', iconName: 'calendar', tileKind: 'olive', label: 'Market calendar', cls: 'slimrow' })}` };
};

const calendar = () => ({
  n: 8, id: 'calendar', name: 'Calendar', tall: false, nav: 'today', body: `
${hdrBack('Market news', '07-market-news.html')}
${title('Calendar')}
<div class="card month"><b>${D.calendar.month_label} ${icon('chevron-down', 18, { sw: 2.4 })}</b><span class="mbtn">${icon('chevron-left', 18, { sw: 2.4 })}</span><span class="mbtn">${icon('chevron-right', 18, { sw: 2.4 })}</span></div>
<div class="week">${D.calendar.week.map(d => `<div class="day${d.selected ? ' on' : ''}"><span>${d.dow}</span><b>${d.day}</b>${d.dot ? '<i></i>' : ''}</div>`).join('')}</div>
${chips(['All events', 'Earnings', 'Economy'], 'All events')}
${D.calendar.days.slice(0, 2).map(day => `
${h2(day.label, day === D.calendar.days[0] ? '<span class="muted">UK time</span>' : '')}
<div class="card events">${day.events.map(e => `
  <div class="ev-row"><b class="ev-time">${e.time}</b>${e.symbol ? logo(e.symbol, 30) : `<span class="ev-globe">${icon('globe', 26, { sw: 1.7 })}</span>`}<div class="row-main"><div class="ev-title">${e.title}</div><div class="sub">${e.note}</div></div><span class="${e.reminder ? 'c-lime' : ''}">${icon('bell', 22, { fill: e.reminder })}</span></div>`).join('')}
</div>`).join('')}
<a class="card cta slim" href="12-notifications.html">${tile('bell', 'olive', 38)}<div class="cta-text"><div class="cta-title sm">${D.calendar.reminders_set} reminder set</div></div>${arrowBtn()}</a>` });

const asset = () => ({
  n: 9, id: 'asset', name: 'Asset detail', tall: true, nav: 'today', body: `
${hdrBack('Today', '01-today.html', `<span class="hdr-right"><span class="sample">Sample data</span>${icon('star', 24)}</span>`)}
<div class="ident big">${logo('NOVA', 40)}<div class="ident-main"><div class="ident-name xl">${A.NOVA.name}</div><div class="sub xl">NOVA</div></div>${callPill('Buy')}</div>
<div class="priceline"><span class="hero small">${money(A.NOVA.price)}</span><b class="c-mint">${pct(A.NOVA.change_pct)} today</b></div>
<a class="chart" href="10-advanced-chart.html">${area({ w: 362, h: 112, seed: 23, n: 130, drift: 0.6, vol: 4.6 })}</a>
<div class="legend under"><span class="lg"><i class="ln"></i>Price</span><span class="lg"><i class="ln dash"></i>200-day average</span></div>
${h2('Research', `<span class="agree"><span class="c-mint">${icon('circle-check', 20)}</span><b>${R.agree.count} of ${R.agree.of} agree</b></span>`)}
<div class="card research wide">
  <div class="rs">${agentIcon('fundamentals', 28)}<div><div class="rs-top"><b>Fundamentals</b><b class="c-mint">${R.fundamentals.label}</b></div><p>${R.fundamentals.text}</p></div></div>
  <div class="rs">${agentIcon('sentiment', 28)}<div><div class="rs-top"><b>Sentiment</b><b class="c-mint">${R.sentiment.label}</b></div><div class="bar"><i style="width:${R.sentiment.bullish_pct}%"></i></div><p>${R.sentiment.text}</p></div></div>
  <div class="rs">${agentIcon('technicals', 28)}<div><div class="rs-top"><b>Technicals</b><b class="c-mint">${R.technicals.label}</b></div><p>${R.technicals.text}</p></div></div>
</div>
<a class="card cta" href="15-proposals.html">${tile('file-text')}<div class="cta-text"><div class="cta-title">Buy NOVA · 4% of portfolio</div><div class="cta-sub">Review paper proposal</div></div>${arrowBtn()}</a>` });

const advancedChart = () => ({
  n: 10, id: 'advanced-chart', name: 'Advanced chart', tall: false, nav: 'today', body: `
${hdrBack('NOVA', '09-asset.html')}
${title('Advanced chart', '', 'compact')}
<div class="ident chart-ident">${logo('NOVA', 24)}<div class="ident-main"><div class="ident-name">${A.NOVA.name}</div></div><a href="11-price-alert.html" aria-label="Set price alert">${icon('bell', 22)}</a>${icon('maximize', 20)}</div>
<div class="priceline tight"><span class="hero xs">${money(A.NOVA.price)}</span><b class="c-mint">${pct(A.NOVA.change_pct)} today</b></div>
<div class="card chartcard wide">
  <div class="toolbar"><b>1D ${icon('chevron-down', 16, { sw: 2.4 })}</b><i></i>${icon('chart-candlestick', 20)}<i></i><b><em>fx</em> Indicators</b><i></i>${icon('pencil', 18)}</div>
  ${candles({ w: 362, h: 213 })}
  <div class="legend chartlegend"><span class="lg"><i class="ln purple"></i>200-day average</span><span class="lg"><span class="c-mint">${icon('chart-no-axes-column', 16)}</span>Volume</span></div>
  <div class="ranges">${['1D', '1W', '1M', '3M', '1Y', 'All'].map(r => `<span class="${r === '3M' ? 'on sq' : ''}">${r}</span>`).join('')}</div>
</div>
<div class="card trend wide"><div class="trend-top"><span class="c-amber">${icon('trending-up', 26)}</span><b>Trend check</b><b class="c-mint">Pass</b></div><div class="kv-row"><span>Above 200-day average</span><b>${R.technicals.above_200d_pct}%</b></div><div class="kv-row"><span>Average rising for</span><b>${R.technicals.rising_weeks} weeks</b></div></div>
<a class="btn primary block" href="11-price-alert.html">${icon('bell', 20)}Set price alert</a>` });

const priceAlert = () => {
  const d = D.alert_draft;
  return {
    n: 11, id: 'price-alert', name: 'Price alert', tall: false, nav: 'today', body: `
${hdrBack('NOVA', '10-advanced-chart.html')}
${title('Price alert', '', 'compact')}
<div class="ident alert-ident">${logo('NOVA', 36)}<div class="ident-main"><div class="ident-name">${A.NOVA.name}</div><div class="sub">NOVA</div></div><b class="alert-price">${money(A.NOVA.price)}</b></div>
<div class="card alertcard wide">
  <div class="seg2"><span class="on">Rises above</span><span>Falls below</span></div>
  <div class="target-label">Target price</div>
  <div class="target">${icon('circle-minus', 30, { sw: 1.6 })}<b>${money(d.target)}</b>${icon('circle-plus', 30, { sw: 1.6 })}</div>
  <div class="target-diff c-mint">${icon('arrow-up-right', 20, { sw: 2.2 })}<b>${pct(d.from_last_pct, 2)} from last price</b></div>
  <div class="alert-chart">${alertChart({ w: 362, h: 87 })}<span class="c-amber alert-bell">${icon('bell', 16)}</span></div>
</div>
${h2('Delivery')}
<div class="card settings wide">
  <div class="set-row">${icon('calendar', 22)}<b>Frequency</b><span class="set-val">${d.frequency} ${icon('chevron-down', 18, { sw: 2.4 })}</span></div>
  <div class="set-row">${icon('bell', 22)}<b>Push notification</b>${toggle(d.push)}</div>
</div>
<p class="note small">${icon('info', 18)}<span>This alert only sends a notification. It won’t place an order.</span></p>
<a class="btn primary block" href="12-notifications.html">${icon('bell-plus', 22)}Create alert</a>` };
};

const NOTE_TILE = { proposal: ['file-text', 'olive'], research: ['circle-check', 'green'], alert: ['bell', 'purple'], blocked: ['shield-x', 'red'] };
const noteRow = n => `
  <a class="nt-row" href="${n.kind === 'proposal' ? '15-proposals.html' : n.kind === 'blocked' ? '16-risk-review.html' : n.kind === 'research' ? '14-daily-run.html' : n.kind === 'fill' ? '19-order-history.html' : '11-price-alert.html'}">
    ${n.kind === 'fill' ? `<span class="tile" style="width:44px;height:44px;background:${A[n.symbol].logo.bg};color:${A[n.symbol].logo.fg}">${icon('kite', 24, { sw: 2.4 })}</span>` : tile(...NOTE_TILE[n.kind])}
    <div class="row-main"><div class="nt-title">${n.unread ? '<i class="unread"></i>' : ''}${n.title}</div><div class="sub">${n.note}</div></div>
    <div class="nt-right"><span class="muted">${n.time}</span>${n.action ? `<span class="mini-btn">${n.action} ${icon('arrow-right', 15, { sw: 2.4 })}</span>` : ''}</div>
  </a>`;

const notifications = () => ({
  n: 12, id: 'notifications', name: 'Notifications', tall: false, nav: 'today', body: `
${hdrBack('Today', '01-today.html')}
${title('Notifications', '', 'big')}
${chips(['All', 'Trades', 'Research', 'Alerts'], 'All')}
${h2('Today', '<span class="muted strong">Mark all read</span>')}
<div class="card notes">${D.notifications.today.map(noteRow).join('')}</div>
${h2('Earlier')}
<div class="card notes">${D.notifications.earlier.map(noteRow).join('')}</div>
${linkRow({ href: '11-price-alert.html', iconName: 'settings-2', label: 'Alert settings', cls: 'tallrow' })}` });

const agents = () => ({
  n: 13, id: 'agents', name: 'Agents', tall: true, nav: 'agents', body: `
${hdrTab()}
${title('Agents', 'Daily at 21:15 UK · After US close', 'tab')}
<div class="card aglist">${D.agents.map(a => `
  <a class="ag-row" href="${{ fundamentals: '07-market-news.html', sentiment: '14-daily-run.html', technicals: '10-advanced-chart.html', manager: '15-proposals.html', risk: '16-risk-review.html' }[a.key]}">${agentIcon(a.key, 28)}<div class="row-main"><div class="ag-title">${a.title}</div><div class="sub">${a.note}</div></div><span class="kind ${a.kind.toLowerCase()}">${a.kind}</span></a>`).join('')}
</div>
${h2('Broker')}
<a class="card broker" href="03-portfolio.html">
  <div class="broker-top"><span class="logo" style="width:36px;height:36px;background:var(--amber);color:#0B0D0E">${icon('alpaca', 24)}</span><div class="row-main"><div class="ag-title">${D.broker.name}</div><div class="sub">${D.broker.note}</div></div><span class="c-mint conn">${icon('circle-check', 20)}<b>Connected</b></span></div>
  <div class="seg2 flat"><span class="on">Paper</span><span>${icon('lock', 16)} Live locked</span></div>
  <div class="cta-sub">Live trading needs your approval after the paper trial.</div>
</a>
${h2('Risk limits')}
${kv(D.risk_limits.map(r => [r.label, r.value]))}
<div class="card settings">
  <div class="set-row">${icon('smartphone', 22)}<b>Home screen</b><span class="set-val c-mint">${icon('check', 18, { sw: 2.6 })} Installed</span></div>
  <div class="set-row">${icon('bell', 22)}<b>Proposal alerts</b>${toggle(D.device.proposal_alerts)}</div>
</div>
<button class="btn danger block" type="button">${icon('octagon', 22)}Stop all trading</button>` });

const dailyRun = () => ({
  n: 14, id: 'daily-run', name: 'Daily run', tall: false, nav: 'agents', body: `
${hdrBack('Agents', '13-agents.html')}
${title('Daily run')}
<div class="card runcard">
  <div class="run-top"><span class="c-mint">${icon('circle-check', 36, { sw: 1.8 })}</span><div><div class="run-title">Run complete</div><div class="sub">${D.run.date_label} · ${D.run.window_label}</div></div></div>
  <div class="stats3"><div><b>${D.run.researched.done}/${D.run.researched.total}</b><span>Assets</span></div><i class="vr"></i><div><b>${D.run.duration_min} min</b><span>Duration</span></div><i class="vr"></i><div><b>${D.run.proposals}</b><span>Proposal</span></div></div>
</div>
${h2('Run timeline')}
<div class="timeline icons">${D.run.timeline.map(t => `
  <div class="tl-row">${agentIcon(t.agent, 24)}<div class="row-main"><div class="tl-title">${t.title}</div><div class="sub">${t.note}</div></div><span class="tl-time">${t.time}</span></div>`).join('')}
</div>
${h2('Result')}
<a class="card cta slim" href="15-proposals.html">${logo('NOVA', 38)}<div class="cta-text"><div class="cta-title">Buy NOVA</div><div class="cta-sub">4% of portfolio · Awaiting approval</div></div>${arrowBtn()}</a>
<div class="nextrun">${icon('clock', 20)}<b>Next run</b><span class="muted">${D.run.next_run_label}</span></div>` });

const proposals = () => ({
  n: 15, id: 'proposals', name: 'Proposals', tall: true, nav: 'proposals', body: `
${hdrTab()}
${title('Proposals', `1 waiting · ${prop.created_label}`, 'tab')}
<a class="card propcard" href="09-asset.html">
  <div class="prop-top">${logo('NOVA', 38)}<div class="row-main"><div class="prop-title">Buy NOVA</div><div class="sub">${A.NOVA.name}</div></div>${callPill('Buy')}</div>
  <div class="prop-grid">
    <div><span class="lbl">Position</span><b>${prop.weight_pct}% &nbsp;·&nbsp; ${prop.notional_label}</b></div>
    <div><span class="lbl">Limit price</span><b>${money(prop.limit_price)}</b></div>
    <div><span class="lbl">Stop-loss</span><b>${money(prop.stop_loss)} &nbsp;·&nbsp; ${pct(prop.stop_pct, 0)}</b></div>
    <div><span class="lbl">Broker</span><b>${prop.account_label}</b></div>
  </div>
</a>
${h2('Why this trade')}
<div class="why">
  <div class="why-row">${agentIcon('fundamentals', 22)}<span>${R.fundamentals.short}</span></div>
  <div class="why-row">${agentIcon('sentiment', 22)}<span>${R.sentiment.short}</span></div>
  <div class="why-row">${agentIcon('technicals', 22)}<span>${R.technicals.short}</span></div>
</div>
<a class="h2row" href="13-agents.html"><h2>Risk checks ${icon('shield-check', 20)}</h2><b class="c-mint">${prop.risk.passed} of ${prop.risk.of} passed</b></a>
${checks(prop.risk.checks)}
<p class="note lockline">${icon('lock', 16)}<span>Agents cannot override these checks.</span></p>
<div class="btn-row approve"><a class="btn primary" href="17-review-order.html">Approve paper trade</a><a class="btn outline" href="01-today.html">Skip</a></div>
<p class="foot">Paper mode · No real money moves</p>` });

const riskReview = () => ({
  n: 16, id: 'risk-review', name: 'Risk review', tall: false, nav: 'proposals', body: `
${hdrBack('Proposals', '15-proposals.html')}
${title('Risk review')}
<div class="card cta slim blockedcard">${logo('ORBT', 36)}<div class="cta-text"><div class="cta-title">Buy ORBT</div><div class="cta-sub">${blocked.created_label} · Orbit · Crypto</div></div><span class="call blocked">${icon('shield-x', 15, { sw: 2.2 })}Blocked</span></div>
${h2(blocked.block_title)}
<div class="versus"><div><b class="c-coral">${blocked.weight_pct}%</b><span>Proposed weight</span></div><div><b>${blocked.limit_pct}%</b><span>Position limit</span></div></div>
<div class="limitbar"><i></i></div>
<p class="plain">${blocked.block_text}</p>
${h2('Risk checks', `<b class="c-mint">${blocked.risk.passed} of ${blocked.risk.of} passed</b>`)}
${checks(blocked.risk.checks)}
<p class="note lockline">${icon('lock', 16)}<span>Agents cannot override the limit.</span></p>
<p class="strongline">No order was sent.</p>
<a class="btn outline block left" href="13-agents.html">View risk limits ${icon('chevron-right', 20, { sw: 2.4 })}</a>` });

const reviewOrder = () => ({
  n: 17, id: 'review-order', name: 'Review order', tall: false, nav: 'proposals', body: `
${hdrBack('Proposals', '15-proposals.html')}
${title('Review order')}
<div class="card ordercard">
  <div class="prop-top">${logo('NOVA', 34)}<div class="row-main"><div class="prop-title sm">Buy NOVA</div><div class="sub">${A.NOVA.name}</div></div><span class="muted closed">${icon('clock', 16)} Market closed</span></div>
  <div class="cost"><span class="lbl">Maximum cost</span><b class="big-number">${money(prop.max_cost)}</b><span class="sub">${prop.qty} shares × ${money(prop.limit_price)}</span></div>
  <div class="split inset"><div><span class="lbl">Available cash</span><b>${money(prop.cash_before)}</b></div><i class="vr"></i><div><span class="lbl">After order</span><b>${money(prop.cash_after)}</b></div></div>
</div>
${h2('Order details')}
${kv([['Order type', prop.order_type_label], ['Limit price', money(prop.limit_price)], ['Stop-loss', money(prop.stop_loss)], ['Time in force', prop.time_in_force], ['Account', prop.account_label]])}
<p class="note passline c-mint">${icon('shield-check', 22)}<b>${prop.risk.passed} of ${prop.risk.of} risk checks passed</b></p>
<p class="note small">${icon('clock', 16)}<span>Queues for the next US session. A fill is not guaranteed.</span></p>
<a class="btn primary block" href="18-order-status.html">Confirm paper order</a>
<p class="foot">No real money moves.</p>` });

const TL_ICON = { done: ['circle-check', 'c-mint'], waiting: ['clock', 'c-amber'], todo: ['circle', 'muted'] };
const orderStatus = () => {
  const o = D.order_status;
  return {
    n: 18, id: 'order-status', name: 'Order status', tall: true, nav: 'proposals', body: `
${hdrBack('Proposals', '15-proposals.html')}
${title('Order status', '', 'big')}
<div class="card ordercard status">
  <div class="prop-top">${logo('NOVA', 36)}<div class="row-main"><div class="prop-title sm">${o.title}</div><div class="sub">${o.sub}</div></div><span class="c-amber queued">${icon('clock', 22)}<span class="call queued">${o.state}</span></span></div>
  <div class="prop-grid nob"><div><span class="lbl">Filled shares</span><b>${o.filled_label}</b></div><div><span class="lbl">Limit price</span><b>${money(o.limit_price)}</b></div></div>
  <div class="progress"><i style="width:${o.filled_fraction * 100}%"></i></div>
  <div class="reserved"><span>Cash reserved</span><b>${money(o.cash_reserved)}</b></div>
</div>
${h2('Order timeline', '<span class="muted">UK time</span>')}
<div class="timeline steps">${o.timeline.map(t => `
  <div class="tl-row${t.note ? ' has-note' : ''}"><span class="${TL_ICON[t.state][1]}">${icon(TL_ICON[t.state][0], 24)}</span><div class="row-main"><div class="tl-title${t.state === 'todo' ? ' dim' : ''}">${t.title}</div>${t.note ? `<div class="sub">${t.note}</div>` : ''}</div>${t.time ? `<span class="tl-time">${t.time}</span>` : ''}</div>`).join('')}
</div>
<p class="plain">${o.note}</p>
${linkRow({ href: '19-order-history.html', iconName: 'clock', label: 'Order history', cls: 'wide tallrow' })}
<button class="btn danger block" type="button">${icon('circle-x', 22)}Cancel paper order</button>` };
};

const orderHistory = () => ({
  n: 19, id: 'order-history', name: 'Order history', tall: false, nav: 'today', body: `
${hdrBack('Portfolio', '03-portfolio.html')}
${title('Order history')}
<div class="field slim">${icon('search', 22)}<span>Search by ticker</span><i class="vr"></i>${icon('settings-2', 22)}</div>
${chips(['All', 'Pending', 'Filled', 'Cancelled'], 'All')}
${D.orders.map(g => `
<div class="card ordgroup wide"><div class="ord-date">${g.date}</div>${g.items.map(o => `
  <a class="row ord" href="18-order-status.html">${logo(o.symbol, 33)}<div class="row-main"><div class="tk">${o.title}</div><div class="sub">${o.sub}</div></div><div class="row-num"><div class="num">${o.amount === null ? '—' : money(o.amount)}</div><div class="st ${o.status.toLowerCase()}">${o.status}</div></div>${icon('chevron-right', 20, { sw: 2.4 })}</a>`).join('')}
</div>`).join('')}
${linkRow({ href: '#', iconName: 'download', label: 'Export activity', right: 'CSV', cls: 'wide' })}` });

const scorecard = () => {
  const s = D.scorecard;
  return {
    n: 20, id: 'scorecard', name: 'Scorecard', tall: true, nav: 'scorecard', body: `
${hdrTab()}
${title('Scorecard', s.sub, 'tab')}
<div class="seg3"><span>30 days</span><span>90 days</span><span class="on">All</span></div>
<div class="legend sc"><span class="lg c-lime"><i class="ln"></i>Pentad ${pct(s.pentad_pct, 2)}</span><span class="lg"><i class="ln dash"></i>Buy &amp; hold ${pct(s.benchmark_pct, 2)}</span></div>
<div class="chart">${area({ w: 362, h: 90, seed: 7, n: 130, vol: 5.2, drift: 0.55 })}</div>
<div class="card stats4">
  <div><b class="c-mint">+${s.ahead_pts.toFixed(2)} pts</b><span>Ahead of buy &amp; hold</span></div>
  <div><b>${s.hit_rate_pct}%</b><span>${s.calls_correct} of ${s.calls_total} calls correct</span></div>
  <div><b class="c-coral">${pct(s.max_drawdown_pct)}</b><span>Max drawdown</span></div>
  <div><b>${s.weeks} weeks</b><span>${s.trial_label}</span></div>
</div>
${h2('Check accuracy')}
<div class="acc">${s.accuracy.map(a => `
  <div class="acc-row">${agentIcon(a.key, 24)}<span class="acc-label">${a.label}</span><div class="bar"><i style="width:${a.pct}%"></i></div><b>${a.pct}%</b></div>`).join('')}
</div>
${h2('Recent calls')}
<div class="calls">${s.recent.map(c => `
  <a class="call-row" href="${hrefFor(c.symbol)}"><span class="muted">${c.date}</span>${logo(c.symbol, 27)}<span class="call-title">${c.title}</span><span class="grade ${c.grade}">${c.grade === 'open' ? c.label : `<b>${c.label}</b> &nbsp;·&nbsp; ${c.move}`}</span></a>`).join('')}
</div>` };
};

export const SCREENS = [today, menu, portfolio, position, discover, watchlist, marketNews, calendar, asset, advancedChart, priceAlert, notifications, agents, dailyRun, proposals, riskReview, reviewOrder, orderStatus, orderHistory, scorecard].map(f => f());
