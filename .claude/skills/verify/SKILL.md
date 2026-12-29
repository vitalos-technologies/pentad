---
name: verify
description: Prove that a change works by using it, not only by its unit tests. Use before you call any change done, commit it, mark a pull request ready or tell someone it's fixed; also when asked to check, try out, test end to end or take screenshots.
---

# Verify

Tests say the code does what you wrote. This says it does what was asked. Do it after the last edit, on the thing itself,
on your own machine with the demo data: never the real broker, model or a provider (TST-001), and never live mode.

1. **Say what would prove it**, in one line, before you run anything. Take it from the request or the requirement's line in
   `docs/`, not from your diff.
2. **Set up**, once per machine: `make setup`, and a Chrome in `PW_CHROME_PATH` or `pnpm exec playwright install chromium`.
3. **Use the part you changed:**

   | You changed | Do this |
   | --- | --- |
   | A screen | "The app by hand", below; put the picture beside its mockup in `design/mockups/`; then `make design-check`. Its four states too: loading, empty, error, offline |
   | A rule in `packages/core` | `make test-core`; then work one case out by hand from `config/trading.json` and compare, on both sides of the limit you touched |
   | A Worker route | `make test-worker`; then ask for it with `curl` from the Worker that `make dev` runs |
   | A migration | `make schema-check`; then `make seed-local` twice: the second time there is nothing to apply |
   | Words the Owner reads | `make lint-copy`; then read them on the screen, at 360 px too |
   | A spec, a decision, a document | `make gen-completion` if a requirement's line changed, `make pack-check`; follow the page: run each command it names |
   | A script | run it on the real repository, and once on input that must make it fail |
   | A workflow | a pull request that touches it runs it, or it is started by hand from the default branch; read the job's log to the end, not its tick |

4. **Try to break it once:** no holdings, one cent over a limit, a price missing or stale, the same request twice, an
   approval that has expired, a day the market is closed, the hour the clocks change, a text far too long.
5. **Compare with step 1.** Look at the picture or the figures yourself. A clean exit isn't proof, and neither is a page you
   didn't open.
6. **If it's wrong,** fix it and start again at step 3.

Write in the pull request what you ran and what you saw, and name what you couldn't check here and who can. It is public:
no account figure, address or key in a picture, a log or a sentence (ADR-013).

## The app by hand

```bash
make dev &    # the app and the Worker with the demo data, no sign-in: http://localhost:8787
node .claude/skills/verify/look.mjs http://localhost:8787 / /menu
node .claude/skills/verify/look.mjs http://localhost:8787 / --width 360
```

`look.mjs` opens each page in a real browser. It fails on an error answer, an error in the console, a request to another
site or a page that scrolls sideways, and leaves a picture in `test-results/look/`. Stop `make dev` when you are done.
