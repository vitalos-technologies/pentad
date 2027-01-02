// Each screen is a file of its own, loaded when it is opened, so that the first load does not grow with every new one (APP-011).
// Today comes with the app: it is where the app opens.
import { useEffect, useState, type ReactNode } from 'react';
import { lastMode } from './api.ts';
import { Failed, nameOf, Turning } from './components/screen.tsx';
import { BackHeader, Frame, TabHeader } from './components/shell.tsx';
import { agentsOpened, screenLeft, StopAll, StopIfSlow, useHold } from './components/stop.tsx';
import { entry } from './router.tsx';
import type { Route } from './routes.ts';
import { Today } from './screens/today.tsx';

/** `part` is the second part of the address: the name or the id the screen is about. `more` is the third. */
type Draw = (part: string, more: string) => ReactNode;
const FILES: Record<string, () => Promise<Draw>> = {
  '02-menu': async () => { const { Menu } = await import('./screens/menu.tsx'); return () => <Menu />; },
  '03-portfolio': async () => { const { Portfolio } = await import('./screens/portfolio.tsx'); return () => <Portfolio />; },
  '04-position': async () => { const { Position } = await import('./screens/position.tsx'); return symbol => <Position key={symbol} symbol={symbol} />; },
  '05-discover': async () => { const { Discover } = await import('./screens/discover.tsx'); return () => <Discover />; },
  '06-watchlist': async () => { const { Watchlist } = await import('./screens/watchlist.tsx'); return () => <Watchlist />; },
  '07-market-news': async () => { const { MarketNews } = await import('./screens/market-news.tsx'); return () => <MarketNews />; },
  '08-calendar': async () => { const { Calendar } = await import('./screens/calendar.tsx'); return () => <Calendar />; },
  '09-asset': async () => { const { Asset } = await import('./screens/asset.tsx'); return symbol => <Asset key={symbol} symbol={symbol} />; },
  '10-advanced-chart': async () => { const { AdvancedChart } = await import('./screens/advanced-chart.tsx'); return symbol => <AdvancedChart key={symbol} symbol={symbol} />; },
  '11-price-alert': async () => { const { PriceAlert } = await import('./screens/price-alert.tsx'); return symbol => <PriceAlert key={symbol} symbol={symbol} />; },
  '12-notifications': async () => { const { Notifications } = await import('./screens/notifications.tsx'); return () => <Notifications />; },
  '13-agents': async () => { const { Agents } = await import('./screens/agents.tsx'); return () => <Agents />; },
  '14-daily-run': async () => { const { DailyRun } = await import('./screens/daily-run.tsx'); return id => <DailyRun key={id} id={id} />; },
  '15-proposals': async () => { const { Proposals } = await import('./screens/proposals.tsx'); return () => <Proposals />; },
  '16-risk-review': async () => { const { RiskReview } = await import('./screens/risk-review.tsx'); return id => <RiskReview key={id} id={id} />; },
  '17-review-order': async () => { const { ReviewOrder } = await import('./screens/review-order.tsx'); return id => <ReviewOrder key={id} id={id} />; },
  '18-order-status': async () => { const { OrderStatus } = await import('./screens/order-status.tsx'); return id => <OrderStatus key={id} id={id} />; },
  '19-order-history': async () => { const { OrderHistory } = await import('./screens/order-history.tsx'); return () => <OrderHistory />; },
  '20-scorecard': async () => { const { Scorecard } = await import('./screens/scorecard.tsx'); return () => <Scorecard />; },
  // The later screens (ADR-026), each under its own number.
  // 21
  '21-activity': async () => { const { Activity } = await import('./screens/activity.tsx'); return () => <Activity />; },
  // 22
  '22-search': async () => { const { Search } = await import('./screens/search.tsx'); return () => <Search />; },
  // 23
  '23-shortcuts': async () => { const { Shortcuts } = await import('./screens/shortcuts.tsx'); return () => <Shortcuts />; },
  // 24
  '24-cash-ledger': async () => { const { CashLedger } = await import('./screens/cash-ledger.tsx'); return () => <CashLedger />; },
  // 25
  '25-allocation': async () => { const { Allocation } = await import('./screens/allocation.tsx'); return () => <Allocation />; },
  // 26
  '26-profit-loss': async () => { const { ProfitLoss } = await import('./screens/profit-loss.tsx'); return () => <ProfitLoss />; },
  // 27
  '27-portfolio-history': async () => { const { PortfolioHistory } = await import('./screens/portfolio-history.tsx'); return () => <PortfolioHistory />; },
  // 28
  '28-lists': async () => { const { SavedLists } = await import('./screens/lists.tsx'); return () => <SavedLists />; },
  // 29
  '29-market-movers': async () => { const { MarketMovers } = await import('./screens/market-movers.tsx'); return () => <MarketMovers />; },
  // 30
  '30-trades': async () => { const { Trades } = await import('./screens/trades.tsx'); return () => <Trades />; },
  // 31
  '31-closed-positions': async () => { const { ClosedPositions } = await import('./screens/closed-positions.tsx'); return () => <ClosedPositions />; },
  // 32
  '32-research-centre': async () => { const { ResearchCentre } = await import('./screens/research-centre.tsx'); return () => <ResearchCentre />; },
  // 33
  '33-agent-report': async () => { const { AgentReport } = await import('./screens/agent-report.tsx'); return (run, symbol) => <AgentReport key={`${run} ${symbol}`} run={run} symbol={symbol} />; },
  // 34
  '34-decision-journal': async () => { const { DecisionJournal } = await import('./screens/decision-journal.tsx'); return () => <DecisionJournal />; },
  // 35
  '35-research-schedule': async () => { const { ResearchSchedule } = await import('./screens/research-schedule.tsx'); return () => <ResearchSchedule />; },
  // 36
  // 37
  '37-risk-dashboard': async () => { const { RiskDashboard } = await import('./screens/risk-dashboard.tsx'); return () => <RiskDashboard />; },
  // 38
  '38-position-protection': async () => { const { PositionProtection } = await import('./screens/position-protection.tsx'); return () => <PositionProtection />; },
  // 39
  '39-reconciliation': async () => { const { Reconciliation } = await import('./screens/reconciliation.tsx'); return () => <Reconciliation />; },
  // 40
  '40-incident': async () => { const { Incident } = await import('./screens/incident.tsx'); return id => <Incident key={id} id={id} />; },
  // 41
  '41-alert-centre': async () => { const { AlertCentre } = await import('./screens/alert-centre.tsx'); return () => <AlertCentre />; },
  // 42
  '42-notification-preferences': async () => { const { NoticeSettings } = await import('./screens/notice-settings.tsx'); return () => <NoticeSettings />; },
  // 43
  '43-analytics': async () => { const { Performance } = await import('./screens/performance.tsx'); return () => <Performance />; },
  // 44
  '44-broker-and-account': async () => { const { BrokerAccount } = await import('./screens/broker-account.tsx'); return () => <BrokerAccount />; },
  // 45
  '45-security': async () => { const { Security } = await import('./screens/security.tsx'); return () => <Security />; },
  // 46
  '46-display': async () => { const { Display } = await import('./screens/display.tsx'); return () => <Display />; },
  // 47
  '47-system': async () => { const { System } = await import('./screens/system.tsx'); return () => <System />; },
  // 48
  '48-ai-usage': async () => { const { AiUsage } = await import('./screens/ai-usage.tsx'); return () => <AiUsage />; },
  // 49
  '49-audit': async () => { const { Audit } = await import('./screens/audit.tsx'); return () => <Audit />; },
  // 50
  '50-help': async () => { const { Help } = await import('./screens/help.tsx'); return () => <Help />; },
  '51-help-topic': async () => { const { HelpTopic } = await import('./screens/help.tsx'); return id => <HelpTopic key={id} id={id} />; },
  '52-help-article': async () => { const { HelpArticle } = await import('./screens/help.tsx'); return (topic, id) => <HelpArticle key={id} topic={topic} id={id} />; },
  // 53
  '63-settings': async () => { const { Settings } = await import('./screens/settings.tsx'); return () => <Settings />; },
  '64-order': async () => { const { Order } = await import('./screens/order.tsx'); return symbol => <Order key={symbol} symbol={symbol} />; },
  '65-risk-limits': async () => { const { RiskLimits } = await import('./screens/risk-limits.tsx'); return () => <RiskLimits />; },
  '66-learn': async () => { const { Learn } = await import('./screens/learn.tsx'); return () => <Learn />; },
  '67-lesson': async () => { const { Lesson } = await import('./screens/learn.tsx'); return id => <Lesson key={id} id={id} />; },
  '68-intelligence': async () => { const { Intelligence } = await import('./screens/intelligence.tsx'); return () => <Intelligence />; },
  '69-name-intelligence': async () => { const { NameIntelligence } = await import('./screens/intel-name.tsx'); return symbol => <NameIntelligence key={symbol} symbol={symbol} />; },
  '70-intel-sectors': async () => { const { IntelSectors } = await import('./screens/intel-markets.tsx'); return () => <IntelSectors />; },
  '71-intel-crypto': async () => { const { IntelCrypto } = await import('./screens/intel-markets.tsx'); return () => <IntelCrypto />; },
  '72-intel-findings': async () => { const { IntelFindings } = await import('./screens/intel-findings.tsx'); return () => <IntelFindings />; },
  '73-intel-sources': async () => { const { IntelSources } = await import('./screens/intel-measured.tsx'); return () => <IntelSources />; },
  '74-intel-scorecard': async () => { const { IntelScorecard } = await import('./screens/intel-measured.tsx'); return () => <IntelScorecard />; },
  '75-intel-report': async () => { const { IntelReport } = await import('./screens/intel-name.tsx'); return (_, id) => <IntelReport key={id} id={id} />; },
  '77-article': async () => { const { Article } = await import('./screens/article.tsx'); return id => <Article key={id} id={id} />; },
  '53-start': async () => { const { Start } = await import('./screens/start.tsx'); return () => <Start />; },
};

/** Those that are here. One of them is drawn at once, with nothing in between. */
const here = new Map<string, Draw>([['01-today', () => <Today />]]);
const load = async (id: string): Promise<void> => { if (!here.has(id)) here.set(id, await FILES[id]!()); };
/** The others, one after the other. One that does not come is asked for again when it is opened. */
export async function loadRest(): Promise<void> {
  for (const id of Object.keys(FILES)) await load(id).catch(() => { /* it says so when it is opened */ });
  await import('./learn/ask.tsx').catch(() => { /* Learn asks another time */ });
}

/** One of the screens. Until its file is here, its place is empty: only the screen itself knows its blocks, and others would jump. Stopping all
 * trading is possible also when the file of Agents, where the button is, does not come. Given its route as `key`. */
export function AnyScreen({ route: { id, path, tab }, part, more }: { route: Route; part: string; more: string }) {
  const [state, set] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [tries, count] = useState(0);
  const draw = here.get(id), hold = useHold(), asked = typeof hold === 'string';
  // What stands in for the screen stays while a stop that was asked for on it is not done.
  const [standsIn, standIn] = useState(() => { if (id === '13-agents') agentsOpened(); return !draw; });
  if (standsIn && draw && !asked) standIn(false);
  const [kept, keep] = useState(state), shown = asked ? kept : state;
  if (shown !== kept) keep(shown);
  useEffect(() => screenLeft, []);
  useEffect(() => {
    if (here.has(id)) return undefined;
    let open = true;
    load(id).then(() => { if (open) set('loaded'); }, () => {
      if (!open) return;
      // A second failure with a connection: a newer version of the app has replaced the file, and only the page itself knows the new one.
      if (tries > 0 && navigator.onLine) window.location.reload(); else set('failed');
    });
    return () => { open = false; };
  }, [id, tries]);
  if (draw && !(standsIn && asked)) return draw(part, more);
  const mode = lastMode() ?? (shown === 'failed' ? 'unknown' : null);
  return (
    <Frame screen={id.slice(3)} tab={tab}>
      {path === '/portfolio' || path === '/news' || path === '/proposals' || path === '/scorecard' || path === '/agents' ? <TabHeader screen={id} mode={mode} /> : <BackHeader screen={id} label="Back" to={entry().from ?? '/'} mode={mode} />}
      {shown === 'failed' ? <><Failed what={nameOf(id)} text={navigator.onLine ? undefined : 'Offline. This screen is not on this phone yet.'} retry={() => { set('loading'); count(tries + 1); }} />{id === '13-agents' && <StopAll />}</>
        : <>{id === '13-agents' && <StopIfSlow />}<div className="empty-yet" aria-busy="true" aria-label="Loading"><Turning /></div></>}
    </Frame>
  );
}
