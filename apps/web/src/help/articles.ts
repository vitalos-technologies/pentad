// What the help is made of. The articles are in help/texts, a file for each stage, in the order a new user needs them: from the first
// sign-in to the hard parts. How one is written stands in design/screens/50-help.md.
import type { IconName } from '../components/icon.tsx';
import { TABS } from '../components/places.tsx';
import { routeFor } from '../routes.ts';
import evening from './texts/evening.ts';
import limits from './texts/limits.ts';
import money from './texts/money.ts';
import orders from './texts/orders.ts';
import results from './texts/results.ts';
import safety from './texts/safety.ts';
import setUp from './texts/set-up.ts';
import start from './texts/start.ts';
import trades from './texts/trades.ts';
import verdicts from './texts/verdicts.ts';
import watch from './texts/watch.ts';

export interface Article {
  id: string;
  title: string;
  /** One sentence: what the reader knows afterwards. */
  sum: string;
  /** The screens it explains, by number. A screen that no article names fails a test. */
  about?: readonly string[];
  /** The way to the screen itself. */
  open?: readonly [label: string, to: string];
  /** An address that has to be in the app before this article shows. */
  at?: string;
  /** Other words somebody may search for. */
  words?: string;
  text: string;
}
export interface Topic { id: string; title: string; sum: string; icon: IconName; articles: readonly Article[] }

const has = (path: string): boolean => routeFor(path) !== undefined;
/**
 * A line that begins with {/risk} is there only with that screen, and one with {!/risk} only without it. {tab /portfolio} asks for its
 * place on the bottom bar, not for the screen.
 */
const lines = (text: string): string => text.trim().split('\n').flatMap(line => {
  const [mark, not, tab, path] = /^\{(!?)(tab )?(\/[^}]*)\}/.exec(line) ?? [];
  if (!mark || !path) return [line];
  return (tab ? TABS.some(t => t.to === path) : has(path)) === !not ? [line.slice(mark.length)] : [];
}).join('\n');

export const EVERY: readonly Topic[] = [start, setUp, evening, verdicts, trades, orders, money, watch, safety, results, limits];
/** Only what is in this version of the app. */
export const TOPICS: readonly Topic[] = EVERY.map(t => ({ ...t, articles: t.articles.filter(a => !a.at || has(a.at)).map(a => ({ ...a, text: lines(a.text) })) }));
export const ORDER: readonly (readonly [topic: Topic, article: Article])[] = TOPICS.flatMap(t => t.articles.map(a => [t, a] as const));
export const find = (id: string): (readonly [topic: Topic, article: Article]) | undefined => ORDER.find(([, a]) => a.id === id);
export const topicPath = (id: string): string => `/help/${id}`;
export const articlePath = (id: string): string => `/help/${find(id)?.[0].id ?? 'words'}/${id}`;
