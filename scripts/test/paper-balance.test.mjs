// SEC-005, ADR-041: one file looks at the balance, one line of the Worker serves it, and it has nothing to do with the broker.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), FILE = 'services/worker/src/routes/paper-balance.ts';
const files = ['services/worker/src', 'packages/core/src'].flatMap(dir => readdirSync(path.join(root, dir), { recursive: true }).filter(f => f.endsWith('.ts')).map(f => `${dir}/${f}`));
const holds = word => files.filter(f => readFileSync(path.join(root, f), 'utf8').includes(word)).sort();

test('SEC-005: only one file outside broker/ asks for the paper account, and only the Worker\'s list of routes takes it', () => {
  const HEALTH = 'services/worker/src/routes/health.ts'; // it names the look only to leave it out of Alpaca's last good answer
  assert.deepEqual(holds("'alpaca.account'"), ['services/worker/src/providers/endpoints.ts', 'services/worker/src/providers/fake.ts', HEALTH, FILE]);
  assert.deepEqual(readFileSync(path.join(root, HEALTH), 'utf8').match(/\S+ \S+ 'alpaca\.account'/g), ["endpoint <> 'alpaca.account'"]);
  assert.deepEqual(holds('/v2/account\''), ['services/worker/src/broker/alpaca.ts', 'services/worker/src/providers/endpoints.ts']);
  assert.deepEqual(holds('paper-balance.ts\''), ['services/worker/src/index.ts']);
});
test('SEC-005: it takes nothing from broker/ and writes nothing', () => {
  const text = readFileSync(path.join(root, FILE), 'utf8');
  assert.doesNotMatch(text, /from '[^']*broker/);
  assert.doesNotMatch(text, /INSERT|UPDATE|DELETE|\.put\(|POST/);
});
