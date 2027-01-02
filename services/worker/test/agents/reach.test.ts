// What an agent can reach (AGT-041). An agent is a model: it gets text and gives text back, and the wire test in
// model.test.ts shows that it is given no tools. This holds the code round it: one address, four tables of its own, no
// order, and one way from the manager's answer onwards. SEC-005 in broker/decide.test.ts holds the end of that way.
import { expect, test } from 'vitest';

const all = import.meta.glob<string>('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true });
/** Without comments, which may name what the code must not use. */
const code = Object.fromEntries(Object.entries(all).map(([file, text]) => [file.replace('../../src/', ''), text.replace(/\/\*[^]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')]));
const agents = Object.entries(code).filter(([file]) => file.startsWith('agents/'));
const found = (pattern: RegExp, files = agents): string[] => files.flatMap(([file, text]) => Array.from(text.matchAll(pattern), m => `${file}: ${m[1] ?? m[0]}`)).sort();
const unique = (list: string[]): string[] => [...new Set(list.map(x => x.split(': ')[1]!))].sort();

test('the search finds the agents', () => { expect(agents.length).toBeGreaterThan(15); });

test('the network: one client, at one fixed address, and no other way out', () => {
  expect(found(/new Anthropic\b/g)).toEqual(['agents/model.ts: new Anthropic']);
  expect(found(/\bfetch\s*\(|globalThis\.fetch|WebSocket|cloudflare:sockets|\bconnect\s*\(|EventSource|sendBeacon/g)).toEqual([]);
  expect(found(/(https?:\/\/[^'"`\s]+)/g)).toEqual(['agents/model.ts: https://api.anthropic.com']);
  expect(found(/from '(\.\.\/providers\/[^']+)'/g)).toEqual(['agents/clean.ts: ../providers/check.ts']); // text checks only
  expect(found(/\bfetch\s*\(|https?:\/\//g, [['providers/check.ts', code['providers/check.ts']!]])).toEqual([]);
});

test('the broker: only its types, only to read the account', () => {
  expect(found(/(import[^;]*?from '\.\.\/(?:broker|routes)\/[^']+')/g)).toEqual(["agents/manager.ts: import type { Broker } from '../broker/broker.ts'"]);
  expect(found(/\bbroker\.(\w+)\(/g)).toEqual(['agents/manager.ts: account', 'agents/manager.ts: positions']);
  expect(found(/broker: (Pick<Broker, [^>]+>)/g)).toEqual(["agents/manager.ts: Pick<Broker, 'account' | 'positions'>"]);
  // No cast to the whole of it, and none of its other methods by any name.
  expect(found(/\bBroker\b/g)).toHaveLength(2);
  const methods = Array.from(/export interface Broker \{([^]*?)\n\}/.exec(code['broker/broker.ts']!)![1]!.matchAll(/^ {2}(\w+)\(/gm), m => m[1]!);
  expect(methods).toEqual(expect.arrayContaining(['account', 'positions', 'placeOrder', 'cancelOrder']));
  expect(found(new RegExp(`\\b(${methods.filter(m => m !== 'account' && m !== 'positions').join('|')})\\b\\s*\\(`, 'g'))).toEqual([]);
});

test('the database: an agent\'s step writes sheets, calls, verdicts and spend, and nothing that trades', () => {
  const written = [...found(/\b(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM|REPLACE INTO) (\w+)/g), ...found(/appendOnce\(\s*[\w.]+,\s*'(\w+)'/g), ...found(/\['(agent_calls|verdicts|\w+_\w+|orders|proposals|calls)', \{/g)];
  expect(unique(written)).toEqual(['agent_calls', 'ai_spend', 'fact_sheets', 'verdicts']);
  // Every use of the two writers names its table in the text, so the list above is whole.
  expect(found(/\bappendOnce\((?!\s*[\w.]+,\s*')/g)).toEqual([]);
  expect(found(/\bappendTogether\(/g)).toHaveLength(2);
});

// The engine reads it once more, a day later, for the two portfolios it plays in tables of its own (INT-004 in intel/run.test.ts).
test('the manager\'s answer goes one way: to publish, where the rules and the gate are', () => {
  const others = Object.entries(code).filter(([file]) => !file.startsWith('agents/'));
  expect(found(/\b(?:managerStep|storedAnswer)\(/g, others)).toEqual(['intel/job-shadow.ts: storedAnswer(', 'run/deciding.ts: managerStep(', 'run/deciding.ts: storedAnswer(', 'run/dry-run.ts: managerStep(', 'run/dry-run.ts: storedAnswer(']);
  expect(found(/\bpublishStep\(/g, others)).toEqual(['pipeline/publish.ts: publishStep(', 'run/deciding.ts: publishStep(', 'run/dry-run.ts: publishStep(']);
  expect(code['pipeline/publish.ts']).toMatch(/applyDecisions\([^]*precheck\([^]*reviewRisk\(/);
});
