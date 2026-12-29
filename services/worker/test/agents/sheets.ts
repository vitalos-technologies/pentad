// The sheets the agent tests share, and the banned words. Invented names only.
import yaml from '../../../../scripts/banned_words.yaml?raw';
import type { FactItem, FactSheet } from '../../src/agents/sheet.ts';

/** The first list of scripts/banned_words.yaml. */
export const BANNED: readonly string[] = [...yaml.split(/^\w+:/m)[1]!.matchAll(/^\s+-\s*"(.+)"\s*$/gm)].map(m => m[1]!);

const q3 = 'quarter to 30 September 2026';
export const item = (id: string, fact: string, value: string, over: Partial<FactItem> = {}): FactItem => ({ id, kind: 'metric', fact, label: fact, value, period: q3, source: 'SEC 10-Q, filed 2026-11-04', date: '2026-11-04', ...over });
export const nova: FactSheet = {
  symbol: 'NOVA', name: 'Novaline Systems', asset_class: 'us_equity', as_of: '2026-12-28T21:20:00Z',
  items: [
    item('F1', 'revenue_yoy', '+31%', { period: `${q3} against quarter to 30 September 2025` }), item('F2', 'gross_margin', '62%'), item('F3', 'net_income', '\u2212$12 million'), item('F4', 'revenue', '$1.24 billion'),
    item('F5', 'debt', '$810 million', { period: 'at 30 September 2026' }), item('S1', 'filing', '8-K', { kind: 'filing', date: '2026-12-28' }),
  ],
};

export const novaNews: FactSheet = {
  ...nova,
  items: ([
    ['Novaline raises guidance as cloud orders jump 40%', 'Orders doubled in Europe.'], ['Novaline wins a large cloud contract', 'The customer signed for several years.'], ['Novaline warns of rising costs', 'Suppliers are asking for more.'],
    ['Is Novaline too expensive?', 'The shares trade at 45 times earnings.'], ['Alphabank raises Novaline price target', 'It points to orders.'], ['Betabank lifts its Novaline price target to $90', 'It points to margins.'], ['Regulator opens a probe into Novaline', 'It covers its contracts.'],
  ] as const).map(([headline, summary], k) => ({ id: `N${k + 1}`, kind: 'news', headline, summary, published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' })),
};
