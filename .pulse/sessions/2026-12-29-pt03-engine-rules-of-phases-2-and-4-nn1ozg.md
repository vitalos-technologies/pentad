---
pulse: session/1
session: session_01Cr6fhfjUhK4CcMv7NN1oZG
url: https://claude.ai/code/session_01Cr6fhfjUhK4CcMv7NN1oZG
account: engineering
surface: cloud
agent: claude-code
branch: claude/pt03-engine
title: pt03 Engine: rules of Phases 2 and 4
status: active
started: 2026-12-29T05:39Z
updated: 2026-12-29T13:37Z
updated: 2026-12-29T07:18Z
prs: https://github.com/vitalos-technologies/pentad/pull/1 https://github.com/vitalos-technologies/pentad/pull/2
---

## Goal
pt03 Engine: rules of Phases 2 and 4

## Next
- Pipeline: candidates, publish, grading and replay steps

## Needs Temitope

## Blockers

## Log
- 2026-12-29 05:39Z: Started: pt03 Engine: rules of Phases 2 and 4
- 2026-12-29 05:43Z: PR 1 written: decimal maths, point-in-time closes, Technicals; 30 tests pass
- 2026-12-29 05:43Z: Opened or updated https://github.com/vitalos-technologies/pentad/pull/1
- 2026-12-29 05:45Z: PR 1: pt01's decisions on backfill, dividend refetch and scale 9 written into the docs
- 2026-12-29 05:49Z: PR 1 merged; PR 2 written: sizing, risk gate, pre-checks
- 2026-12-29 05:50Z: Opened or updated https://github.com/vitalos-technologies/pentad/pull/2
- 2026-12-29 05:54Z: PR 2: the gate and pre-checks work an order's cost out themselves; stricter daily loss; coin price cap
- 2026-12-29 05:55Z: PR 3 written: signals, candidates, shortlist, manager checks, Discover maths
- 2026-12-29 05:58Z: PR 2 merged; coin buys become limit orders (ADR-015)
- 2026-12-29 05:59Z: Loss-day rule (ADR-016) drafted; must not merge before the Owner's own word
- 2026-12-29 06:21Z: PRs 3, 5 and 7 merged; the loss-day rule (approved by the Owner) and the replay go up next
- 2026-12-29 06:27Z: All packages/core areas merged or in review; started the Worker's evening-run steps (services/worker/src/pipeline)
- 2026-12-29 06:36Z: Replay's coin look-ahead fixed (#11); pipeline: Technicals step up (#17), candidates step written
- 2026-12-29 06:48Z: Publish step and replay step written, waiting for #15, #17, #19 and #21 to merge
- 2026-12-29 07:18Z: Publish step open as #31; review fixes ready; grading step written and tested on its branch
- 2026-12-29 07:49Z: Publish (#31) merged; replay step up as #47; draft #44 waits for the Owner's word; grading next
- 2026-12-29 08:02Z: Replay step (#47) merged; grading and the replay report's coverage go up; #44 updated after pt04's finding
- 2026-12-29 12:48Z: Publish reads the account in the same try that writes, once per run; calls without prices count
- 2026-12-29 13:37Z: Curve written: line corrected for splits and dividends, beside buy and hold (0014); #75 in review, #44 ready behind it
