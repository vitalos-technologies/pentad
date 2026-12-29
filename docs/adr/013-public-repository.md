# ADR-013: The repository is public

Status: accepted, 29 Dec 2026 (the Owner, so that Actions minutes are free).

**Context.** GitHub-hosted runners are free for public repositories, and ADR-001 rules out self-hosted ones. The pack was
written for a private repository. In a public one, anyone can read the code, history, issues, comments, Actions logs and
artifacts, and anyone can open an issue or a pull request from a fork.

**Decision.** The repository stays public. So:

- Secrets go only into Actions secrets or the Worker's secret store, typed there by the Owner, never into an issue.
- `OWNER_EMAIL` and `SEC_CONTACT_EMAIL` are Actions secrets, not variables, because only secrets are masked in logs.
- Account figures, holdings, orders, replay results and performance reports stay in D1 and R2. They are never committed,
  printed in a log or uploaded as an artifact. Showing a track record publicly needs advice first
  (`docs/90-compliance.md`).
- An unfixed security finding goes to the Owner's private tracker, not to an issue here.
- Workflows never use `pull_request_target`. A pull request from a fork gets no secrets and never deploys.
- Only comments by owners, members and collaborators are read as instructions, and those never include a secret.

**Consequences.** CI minutes cost nothing. The specs, the design and the rules can be read by anyone; the app and its data
stay private behind Cloudflare Access. There is no licence file, so others get no right to reuse the work.
