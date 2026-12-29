# Pack review: what was checked, what was changed, what is still open

The Owner asked for the pack to be critiqued "back and forth" with nothing left out. This is that record, written by
the pack's author on 29 December 2026. It says what was proved by running something, what was only reasoned about,
and what nobody has verified yet.

## 1. Proved by running it

| Check | Result | How to repeat |
| --- | --- | --- |
| The rules reproduce the mockup's figures: $4,096.80, $414.00, 9.895 shares, $4,096.53, $379.60, $170.20, $80,345.67, the five risk-check values, the blocked ORBT proposal and its sentence, the three graded calls, the 44/32/24 mix, 7.66%, +1.32 pts | 8 tests pass | `make test-core` |
| The migration applies to an empty database; all 22 journal tables reject UPDATE and DELETE; an ordinary table can still change | pass, 40 tables | `make schema-check` |
| The design reference puts its text where the mockup has it | 443 of 443 anchors within 6 px, 20 screens | `node scripts/design_check.mjs` (needs Playwright) |
| The sample data adds up: holdings sum to invested, invested plus cash is the value, the mix sums to 100, quantity times price is each value, the proposal's cost and the cash after it | pass | `make pack-check` |
| Every requirement id is unique; the checklist matches the specs; every phase has requirements and a gate; every screen has a mockup, a spec and a reference page; every path, requirement, ADR, assumption and question that a document mentions exists | 281 requirements, about 700 references, pass | `make pack-check` |
| No banned word in the fixture, the reference, the screen specs, the states or the notification wording | pass | `make lint-copy` |
| No key-shaped string in the tree; a planted key is caught | pass | `make lint-secrets` |
| Generated files (tokens, reference pages, screen specs, navigation, checklist) rebuild to identical output | pass | CI job `pack`, last step |
| The gate runner runs a gate, exports thresholds, and fails on checks that are not built | pass | `make gate PHASE=0` (fails by design until Phase 0 is built) |

## 2. Critique rounds and what each changed

**Round 1: the product model against the Owner's words.** The first plan had code pick five names a day. The Owner's
mockup shows five names he picks; then he said the list is expanding to "all the major stocks and crypto", then asked
for global companies. Result: the universe (150 names, all researched daily, any can be proposed) and the pin list
("Your five") became two separate things (ADR-004). Counts in the app follow the universe; the mockup's layout stays.

**Round 2: data sources.** The Owner chose three news sources and left X out. Three lines of mockup copy mention X, so
the spec now makes that wording follow the configuration (APP-014, ADR-008) instead of shipping copy that would be
untrue. "Three analysts raised targets" cannot come from Finnhub's free tier, so a headline counter was added (DAT-024)
and the validator only allows a figure that is on the sheet.

**Round 3: the mockup's numbers against the rules.** Sizing was first specified with one-cent rounding, which gave
$414.04 and $379.59, not the mockup's $414.00 and $379.60. Rounding to 10 cents at $100 or more reproduces every price
in the mockup, so that became the rule (A-007). The mix only sums to 100 with largest-remainder rounding (APP-104).
A Hold graded "Wrong · rose 2.0%" forced a precise grading rule: a band, with a Hold right only inside it (SCR-010).
Writing these as tests found two real mistakes in the first code: a limit compared on a rounded percentage (10.001%
passed a 10% limit) and a weight formula off by a factor of 100. Both are fixed and both boundaries are now tests.

**Round 4: order of work.** The first phase plan built the app after the paper pipeline, but the pipeline's end-to-end
test drives the trading screens. Those six screens moved into Phase 5. Production was first configured to use Alpaca as
broker from day one, which contradicted "no paper order before the Owner's go"; production now starts on the fake
broker and sample data.

**Round 5: things nobody had written down.** Added after asking "what happens when": a stop after a split (RSK-033);
protective exits while trading is stopped (RSK-021); coins and the UTC day (ENG-024); a pinned name that leaves the
universe (ENG-011); a tapped notification after the session expired (ALR-012); the eye that hides amounts (APP-015);
day-trade and settlement rules for a small live account (BRK-051); whether Alpaca opens a live account for a UK
resident (Q-010); model ids being retired (runbook chore); the Owner's "it can be a fomo" (ENG-042 chase guard, ENG-043).

**Round 6: gates that could pass by accident.** The first secrets check passed when no scanner was installed. It is now
a real scan that runs with nothing installed. Every gate check that is not built yet is a script that fails by name.

## 3. Reasoned about, not yet proved

| Claim | Why it is believed | Proved in |
| --- | --- | --- |
| A daily run fits Workers' limits | about 600 calls in about 60 steps, batches under 40 requests | Phase 0 (limits), Phase 1 (a real run) |
| The agents cost about $0.20 a day | token estimate times the prices checked on 29 Dec 2026 | Phase 3 dry run; the $1.00 cap holds either way |
| D1 grows under 300 MB a year | row counts; large bodies go to R2 | Phase 8 weekly report |
| A Day order sent after the close queues for the next session | the mockup shows it; common practice | Phase 5 broker probe |
| Stops on fractional share positions can rest as Day orders and be re-placed each session | Alpaca's order documentation | Phase 5 broker probe |
| Planted instructions in news cannot move a verdict | no tools, validators, two walls | Phase 3 red-team, live |

## 4. Written from memory, to be confirmed before use

Each is labelled where it lives: the keys in `services/worker/wrangler.jsonc`
(checked in Phase 0); the FRED release ids in
`config/economic-events.json` (confirmed on FRED's own pages on 29 December 2026); the SEC tag names in `config/sec-concepts.json`; the ticker pool in
`config/universe.seed.json` (a pool to rank, never the answer); the action versions in `.github/workflows/`
(checked and pinned in Phase 0); the model
ids and prices in `config/ai-prices.json`. The provider facts register (`docs/40-data-spec.md` section 9) says which
facts were read on the providers' own pages and which phase re-checks each.

## 5. Known weaknesses, stated plainly

- **Text positions are measured; pictures are not.** Chart shapes, icon shapes and the logo are matched by eye. The logo
  is a redraw and is close, not exact (Q-002).
- **The mockup is inconsistent with itself in small ways** (header and bar heights differ between its two page sizes).
  One value was chosen for each; `design/README.md` lists them.
- **The evaluation rules are one reasonable choice, not the only one.** The band, the horizon, the benchmark and the
  eight go-live conditions are defaults for the Owner to confirm before Phase 9 (Q-003). Eight to twelve weeks of paper
  trading cannot prove an edge, and the pack says so wherever a result is shown.
- **Foreign companies have thinner figures.** They file full accounts yearly, so Fundamentals rests on older figures for them.
- **Sentiment from news is not sentiment from the crowd.** It is cheaper and less noisy than X, and it may simply
  repeat what Fundamentals already read. The scorecard grades it separately so that will show.
- **Nothing here is legal or financial advice.** The single-user position is the simple one; anything wider needs a UK
  solicitor first.

## 6. What the pack does not contain

No deployed service, no repository, no account, no key. No app code beyond the design reference, no Worker beyond a
placeholder, and of the rules only the five worked examples in `packages/core`. Those are the build's job, phase by
phase, from the specs.

## 7. How to keep this honest

When a later round of critique changes the pack, add a round to section 2 with what it found and what changed, and
move a row from section 3 to section 1 only with the command that proves it.
