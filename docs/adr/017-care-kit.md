# ADR-017: The care kit: a weekly report and two skills

Status: accepted, 29 Dec 2026. The Owner said "Yes to all" on 29 Dec 2026 to three questions, one of
them whether the kit may be copied into this public repository.

**Context.** FND-008 asks for a care kit. Here it works in public (ADR-013): anyone can open a pull request, an issue or a
comment, and anyone can read what the kit writes.

**Decision.**

- **Weekly report** (`.github/workflows/weekly-care.yml`, `scripts/weekly_care.py`). On Mondays one issue, labelled
  `weekly-care`, gets the tests that were red and green on one commit, the test times against OPS-042 and the unused
  code (`knip.jsonc`). It uses no model and no secret, and reads no fork's runs.
- **Skills.** `verify` proves a change by using it; `weekly-care` does one part of the upkeep.
- **No review bot.** It needs a Claude token as a repository secret, and any branch here could read that through a changed
  workflow. The Checker and Security sessions read every pull request against `REVIEW.md` instead.

The script is Python with the standard library only: repository tooling that never ships. ADR-002 is about the product.
knip, which finds the unused code, has its own `package.json` and lockfile in `scripts/care/`, apart from the product's.

Left out as well: scans of the code, the workflows and the packages for security problems (the result would be public; CI
checks the packages), and page speed (nothing is open to measure from outside).

**Consequences.** One job may write on GitHub: the issue (since 29 Dec 2026 a second one, in `live-version.yml`, for the Owner alone; since 30 Dec 2026 a job in `hourly.yml` may start
workflows, and nothing else). `scripts/test/care_kit.test.mjs` checks that it holds no secret
and runs nothing but `gh`. Its report says nothing about security. Someone moves the pinned versions by hand, to a version
that is at least three days old; `make audit` covers its lockfile too.
