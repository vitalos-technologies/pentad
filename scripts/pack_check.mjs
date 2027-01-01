#!/usr/bin/env node
// The pack checks itself (FND-007). No dependencies. Exit 1 on any failure.
//   node scripts/pack_check.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allCode, packageScripts, readGate } from '../gates/repo.mjs';
import { amountsIn, evidenceIn, plainRun, specProblems, thresholdProblems } from '../gates/rules.mjs';
import { missingCommands, there } from './commands_in.mjs';
import { collect, render, keptTicks, badTicks, walk } from './gen_completion.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = p => path.relative(root, p);
const exists = p => fs.existsSync(path.join(root, p));
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const fails = [];
const notes = [];
const fail = m => fails.push(m);

/** Number 12 is kept for work that isn't merged yet. */
const PHASES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13];
// 1. Requirement ids: unique, well-formed, of a phase there is.
const reqs = collect();
const seen = new Map();
for (const r of reqs) {
  if (seen.has(r.id)) fail(`duplicate requirement id ${r.id}: ${seen.get(r.id)} and ${r.file}:${r.line}`);
  seen.set(r.id, `${r.file}:${r.line}`);
  if (!PHASES.includes(r.phase)) fail(`${r.id} has phase ${r.phase}`);
}
notes.push(`${reqs.length} requirements, ${new Set(reqs.map(r => r.id.slice(0, 3))).size} areas`);

// 2. COMPLETION.md matches the specs.
if (!exists('COMPLETION.md')) fail('COMPLETION.md is missing: run `make gen-completion`');
else if (read('COMPLETION.md') !== render(reqs, keptTicks())) fail('COMPLETION.md is out of date: run `make gen-completion`');
else for (const t of badTicks(read('COMPLETION.md'))) fail(`COMPLETION.md: "${t}" is ticked without its evidence: | run <id>, or a commit`);

// 3. Every phase has requirements and a gate file that parses and has checks.
const code = allCode(), scripts = packageScripts(), keys = [];
for (const p of PHASES) {
  if (!reqs.some(r => r.phase === p)) fail(`phase ${p} has no requirements`);
  const g = `gates/phase-${p}.yaml`;
  if (!exists(g)) { fail(`${g} is missing`); continue; }
  try {
    const spec = readGate(path.join(root, g));
    for (const m of specProblems(spec, p)) fail(`${g}: ${m}`);
    for (const c of spec.checks ?? []) if (c.run !== undefined && !plainRun(c.run)) fail(`${g}: "${c.run}" is not one make target or one package script`);
    for (const m of thresholdProblems(spec, scripts, code)) fail(`${g}: ${m}`);
    keys.push(...spec.checks.map(c => c.evidence).filter(Boolean));
  } catch (e) { fail(`${g}: does not parse (${e.message})`); }
}

for (const e of evidenceIn(read('PROGRESS.md'))) {
  if (e.problem) fail(`PROGRESS.md: the evidence line for ${e.key} ${e.problem}`);
  else if (!keys.includes(e.key)) fail(`PROGRESS.md: no gate asks for the evidence ${e.key}`);
}

// The status that Pulse shows is public (OPS-005, ADR-013).
for (const a of amountsIn(read('.pulse/STATUS.md'))) fail(`.pulse/STATUS.md: "${a}" is an amount of money, and this file has none`);

// 4. Every screen has a mockup, a spec, a reference page and a row in the product spec.
const SCREENS = ['01-today', '02-menu', '03-portfolio', '04-position', '05-discover', '06-watchlist', '07-market-news', '08-calendar', '09-asset', '10-advanced-chart', '11-price-alert', '12-notifications', '13-agents', '14-daily-run', '15-proposals', '16-risk-review', '17-review-order', '18-order-status', '19-order-history', '20-scorecard'];
const product = exists('docs/10-product-spec.md') ? read('docs/10-product-spec.md') : '';
for (const s of SCREENS) {
  for (const p of [`design/mockups/${s}.png`, `design/screens/${s}.md`, `design/reference/screens/${s}.html`]) if (!exists(p)) fail(`screen ${s}: ${p} is missing`);
  if (!new RegExp(`^\\| ${s.slice(0, 2)} \\|`, 'm').test(product)) fail(`screen ${s}: no row in docs/10-product-spec.md`);
}

// 5. Data files parse.
for (const p of ['packages/shared/fixtures/demo.json', 'design/tokens.json', 'config/trading.json', 'config/ai-prices.json', 'config/universe.seed.json', 'config/economic-events.json', 'config/sec-concepts.json', 'design/mockups/measurements/tap-links.json', 'design/mockups/measurements/anchors.json']) {
  if (!exists(p)) { fail(`${p} is missing`); continue; }
  try { JSON.parse(read(p)); } catch (e) { fail(`${p}: does not parse (${e.message})`); }
}

// 6. References inside the docs resolve: paths in backticks, requirement ids, ADRs, assumptions and questions.
const future = new Set(exists('scripts/future_paths.txt') ? read('scripts/future_paths.txt').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')) : []);
const PREFIX = /^(docs|design|packages|scripts|gates|config|services|apps|\.github|\.pulse)\//;
const ROOT_FILES = /^(CLAUDE|KICKOFF|PROGRESS|COMPLETION|REVIEW|README)\.md$|^Makefile$|^\.env\.example$/;
const mdFiles = [...walk(root)].filter(f => !rel(f).startsWith('design/reference/fonts') && !rel(f).startsWith('.pulse/README'));
const open = exists('docs/99-open-questions.md') ? read('docs/99-open-questions.md') : '';
const adrs = fs.existsSync(path.join(root, 'docs/adr')) ? fs.readdirSync(path.join(root, 'docs/adr')) : [];
const numbers = adrs.map(a => a.slice(0, 3)).filter(n => /^\d{3}$/.test(n));
for (const n of new Set(numbers.filter((x, k) => numbers.indexOf(x) !== k))) fail(`two decision records share the number ADR-${n}`);
let refs = 0;
for (const f of mdFiles) {
  const text = fs.readFileSync(f, 'utf8');
  const prose = text.replace(/```[\s\S]*?```/g, '');
  for (const m of prose.matchAll(/`([^`\s]+)`/g)) {
    let p = m[1].replace(/[.,;:)]+$/, '');
    if (!(PREFIX.test(p) || ROOT_FILES.test(p))) continue;
    if (/[<>*{}$]|NN|\bN\b|phase-n|phase-N|\.\.\./.test(p)) continue; // patterns, not paths
    refs++;
    const clean = p.replace(/\/$/, '');
    if (!exists(clean) && !future.has(clean) && !future.has(clean + '/')) fail(`${rel(f)}: \`${p}\` does not exist and is not in scripts/future_paths.txt`);
  }
  for (const m of prose.matchAll(/\b([A-Z]{3}-\d{3})\b/g)) if (!seen.has(m[1]) && !/^(ADR|ISO|UTC|USD|WCAG)/.test(m[1])) fail(`${rel(f)}: refers to ${m[1]}, which no spec defines`);
  for (const m of prose.matchAll(/\bADR-(\d{3})\b/g)) if (!adrs.some(a => a.startsWith(m[1] + '-'))) fail(`${rel(f)}: refers to ADR-${m[1]}, which has no file in docs/adr/`);
  for (const m of prose.matchAll(/\b([AQ]-\d{3})\b/g)) if (!open.includes(`| ${m[1]} |`)) fail(`${rel(f)}: refers to ${m[1]}, which is not in docs/99-open-questions.md`);
}
notes.push(`${refs} path references checked, ${future.size} declared as "built later"`);

// 7. Every path declared as "built later" really is absent (otherwise the declaration is stale).
for (const p of future) if (exists(p.replace(/\/$/, ''))) fail(`scripts/future_paths.txt lists ${p}, which now exists: remove the line`);

// 8. Every command that a page for a bad day tells somebody to run is there.
for (const p of ['docs/80-runbook.md', 'docs/reports/restore-drill.md', 'docs/reports/drills.md', 'KICKOFF.md']) for (const m of missingCommands(read(p), there(root))) fail(`${p}: there is no ${m}`);

// 9. The fixture is self-consistent with the mockup's sums.
try {
  const d = JSON.parse(read('packages/shared/fixtures/demo.json'));
  const cents = v => Math.round(v * 100);
  const invested = d.portfolio.holdings.reduce((a, h) => a + cents(h.value), 0);
  if (invested !== cents(d.portfolio.invested)) fail('fixture: holdings do not sum to invested');
  if (invested + cents(d.portfolio.cash) !== cents(d.portfolio.value)) fail('fixture: invested + cash is not the portfolio value');
  if (d.portfolio.holdings.reduce((a, h) => a + h.mix_pct, 0) !== 100) fail('fixture: the investment mix does not sum to 100');
  for (const h of d.portfolio.holdings) if (cents(h.qty * h.last) !== cents(h.value)) fail(`fixture: ${h.symbol} quantity x last price is not its value`);
  const p = d.proposals[0];
  if (cents(p.qty * p.limit_price) !== cents(p.max_cost)) fail('fixture: proposal quantity x limit is not the maximum cost');
  if (cents(p.cash_before) - cents(p.max_cost) !== cents(p.cash_after)) fail('fixture: cash after the order does not add up');
  if (d.watchlist.items.length !== d.watchlist.slots) fail('fixture: pinned names do not fill the slots the mockup shows');
} catch (e) { fail(`fixture checks could not run (${e.message})`); }

for (const n of notes) console.log('  ' + n);
if (fails.length) {
  console.error(`\npack check FAILED (${fails.length}):`);
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('pack check passed');
