import agents from '../../../../design/reference/icons/agents.svg?raw';
import alpaca from '../../../../design/reference/icons/alpaca.svg?raw';
import arrowLeftRight from '../../../../design/reference/icons/arrow-left-right.svg?raw';
import arrowRight from '../../../../design/reference/icons/arrow-right.svg?raw';
import arrowUpDown from '../../../../design/reference/icons/arrow-up-down.svg?raw';
import arrowUpRight from '../../../../design/reference/icons/arrow-up-right.svg?raw';
import bell from '../../../../design/reference/icons/bell.svg?raw';
import bellPlus from '../../../../design/reference/icons/bell-plus.svg?raw';
import bookOpen from '../../../../design/reference/icons/book-open.svg?raw';
import bookmark from '../../../../design/reference/icons/bookmark.svg?raw';
import briefcase from '../../../../design/reference/icons/briefcase.svg?raw';
import briefcaseBusiness from '../../../../design/reference/icons/briefcase-business.svg?raw';
import calendar from '../../../../design/reference/icons/calendar.svg?raw';
import calendarDays from '../../../../design/reference/icons/calendar-days.svg?raw';
import chartCandlestick from '../../../../design/reference/icons/chart-candlestick.svg?raw';
import chartNoAxesColumn from '../../../../design/reference/icons/chart-no-axes-column.svg?raw';
import chat from '../../../../design/reference/icons/chat.svg?raw';
import check from '../../../../design/reference/icons/check.svg?raw';
import chevronDown from '../../../../design/reference/icons/chevron-down.svg?raw';
import chevronLeft from '../../../../design/reference/icons/chevron-left.svg?raw';
import chevronRight from '../../../../design/reference/icons/chevron-right.svg?raw';
import circle from '../../../../design/reference/icons/circle.svg?raw';
import circleCheck from '../../../../design/reference/icons/circle-check.svg?raw';
import circleMinus from '../../../../design/reference/icons/circle-minus.svg?raw';
import circlePlus from '../../../../design/reference/icons/circle-plus.svg?raw';
import circleX from '../../../../design/reference/icons/circle-x.svg?raw';
import clock from '../../../../design/reference/icons/clock.svg?raw';
import coins from '../../../../design/reference/icons/coins.svg?raw';
import compass from '../../../../design/reference/icons/compass.svg?raw';
import dna from '../../../../design/reference/icons/dna.svg?raw';
import copy from '../../../../design/reference/icons/copy.svg?raw';
import download from '../../../../design/reference/icons/download.svg?raw';
import eye from '../../../../design/reference/icons/eye.svg?raw';
import fileText from '../../../../design/reference/icons/file-text.svg?raw';
import globe from '../../../../design/reference/icons/globe.svg?raw';
import gripVertical from '../../../../design/reference/icons/grip-vertical.svg?raw';
import home from '../../../../design/reference/icons/home.svg?raw';
import info from '../../../../design/reference/icons/info.svg?raw';
import kite from '../../../../design/reference/icons/kite.svg?raw';
import landmark from '../../../../design/reference/icons/landmark.svg?raw';
import layers from '../../../../design/reference/icons/layers.svg?raw';
import lock from '../../../../design/reference/icons/lock.svg?raw';
import logOut from '../../../../design/reference/icons/log-out.svg?raw';
import logo from '../../../../design/reference/icons/logo.svg?raw';
import maximize from '../../../../design/reference/icons/maximize.svg?raw';
import menu from '../../../../design/reference/icons/menu.svg?raw';
import newspaper from '../../../../design/reference/icons/newspaper.svg?raw';
import nova from '../../../../design/reference/icons/nova.svg?raw';
import octagon from '../../../../design/reference/icons/octagon.svg?raw';
import pencil from '../../../../design/reference/icons/pencil.svg?raw';
import planet from '../../../../design/reference/icons/planet.svg?raw';
import radar from '../../../../design/reference/icons/radar.svg?raw';
import search from '../../../../design/reference/icons/search.svg?raw';
import server from '../../../../design/reference/icons/server.svg?raw';
import settings2 from '../../../../design/reference/icons/settings-2.svg?raw';
import shieldCheck from '../../../../design/reference/icons/shield-check.svg?raw';
import shieldX from '../../../../design/reference/icons/shield-x.svg?raw';
import smartphone from '../../../../design/reference/icons/smartphone.svg?raw';
import squareCheck from '../../../../design/reference/icons/square-check.svg?raw';
import star from '../../../../design/reference/icons/star.svg?raw';
import trendingUp from '../../../../design/reference/icons/trending-up.svg?raw';
import triangleAlert from '../../../../design/reference/icons/triangle-alert.svg?raw';
import userRound from '../../../../design/reference/icons/user-round.svg?raw';
import wallet from '../../../../design/reference/icons/wallet.svg?raw';
import x from '../../../../design/reference/icons/x.svg?raw';
import zap from '../../../../design/reference/icons/zap.svg?raw';

const FILES = {
  agents, alpaca, 'arrow-left-right': arrowLeftRight, 'arrow-right': arrowRight, 'arrow-up-down': arrowUpDown, 'arrow-up-right': arrowUpRight,
  bell, 'bell-plus': bellPlus, 'book-open': bookOpen, bookmark, briefcase, 'briefcase-business': briefcaseBusiness, calendar, 'calendar-days': calendarDays,
  'chart-candlestick': chartCandlestick, 'chart-no-axes-column': chartNoAxesColumn, chat, check, 'chevron-down': chevronDown,
  'chevron-left': chevronLeft, 'chevron-right': chevronRight, circle, 'circle-check': circleCheck, 'circle-minus': circleMinus,
  'circle-plus': circlePlus, 'circle-x': circleX, clock, coins, compass, copy, dna, download, eye, 'file-text': fileText, globe,
  'grip-vertical': gripVertical, home, info, kite, landmark, layers, lock, 'log-out': logOut, logo, maximize, menu, newspaper, nova, octagon, pencil, planet, radar, search, server,
  'settings-2': settings2, 'shield-check': shieldCheck, 'shield-x': shieldX, smartphone, 'square-check': squareCheck, star,
  'trending-up': trendingUp, 'triangle-alert': triangleAlert, 'user-round': userRound, wallet, x, zap,
};
export type IconName = keyof typeof FILES;
export const isIcon = (name: string): name is IconName => name in FILES;

const parse = (raw: string): { inner: string; box: string; solid: boolean } => ({
  inner: /<svg[^>]*>([\s\S]*)<\/svg>/.exec(raw.replace(/<!--[\s\S]*?-->/g, ''))![1]!.trim(),
  box: /viewBox="([^"]+)"/.exec(raw)?.[1] ?? '0 0 24 24',
  solid: raw.includes('data-solid'),
});

/** An icon from design/reference/icons, in the current text colour. The markup is this repository's own files. */
export function Icon({ name, size = 20, weight = 2, filled = false }: { name: IconName; size?: number; weight?: number; filled?: boolean }) {
  const { inner, box, solid } = parse(FILES[name]);
  const paint = solid ? { fill: 'currentColor', stroke: 'none' } : { fill: filled ? 'currentColor' : 'none', stroke: 'currentColor', strokeWidth: weight, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return <svg className="ic" width={size} height={size} viewBox={box} aria-hidden="true" {...paint} dangerouslySetInnerHTML={{ __html: inner }} />;
}
