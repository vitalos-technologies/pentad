// The sheets and rules the agent tests share. Invented names only.
import yaml from '../../../../scripts/banned_words.yaml?raw';
import { parseBannedWords, type TextRules } from '../../src/agents/validate.ts';
import type { FactSheet } from '../../src/agents/sheet.ts';

export const rules: TextRules = { ...parseBannedWords(yaml), tickers: new Set(['NOVA', 'MERI', 'ORBT/USD', 'LOW', 'V']) };

export const nova: FactSheet = {
  symbol: 'NOVA', name: 'Novaline Systems', asset_class: 'us_equity', as_of: '2026-12-28T21:20:00Z',
  items: [
    { id: 'F1', kind: 'metric', label: 'Revenue, latest quarter vs a year earlier', value: '+31%', period: 'Q3 2026', source: 'SEC 10-Q, filed 2026-11-04', date: '2026-11-04' },
    { id: 'F2', kind: 'metric', label: 'Revenue', value: '$1.24 billion', period: 'Q3 2026', source: 'SEC 10-Q, filed 2026-11-04', date: '2026-11-04' },
    { id: 'F3', kind: 'metric', label: 'Net income, latest quarter vs a year earlier', value: '\u221212%', period: 'Q3 2026', source: 'SEC 10-Q, filed 2026-11-04', date: '2026-11-04' },
    { id: 'A1', kind: 'analyst', label: 'Analysts who raised price targets in the last 30 days', value: '3', source: 'Finnhub', date: '2026-12-28' },
    { id: 'E1', kind: 'event', label: 'Next earnings date', value: '2027-01-27', source: 'Finnhub', date: '2026-12-28' },
    { id: 'N1', kind: 'news', headline: 'Novaline raises guidance as cloud orders jump 40%', summary: 'The NHTSA cleared its H100 rival. Shares fell 5% on Monday.', published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' },
  ],
};

export const novaNews: FactSheet = {
  ...nova,
  items: [
    { id: 'N1', kind: 'news', headline: 'Novaline raises guidance as cloud orders jump 40%', summary: 'Orders doubled in Europe.', published: '2026-12-28T19:05:00Z', source: 'Benzinga via Alpaca' },
    { id: 'N2', kind: 'news', headline: 'Is Novaline too expensive?', summary: 'The shares trade at 45 times earnings, above rival MERI.', published: '2026-12-27T10:00:00Z', source: 'Finnhub' },
  ],
};
