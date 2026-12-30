# ADR-014: CI may read the health check and report a good look at the live version, and nothing else

Status: accepted by the Owner, 29 Dec 2026 (his answer is recorded on pull request 4).

**Context.** SEC-001 lets one email in. The gates must also read `/api/health` on the deployed Worker, from a GitHub
runner that has no email and cannot type a one-time code. Making the route public would tell anyone which keys are
set. Letting a machine into the whole app would put a second key on the Owner's portfolio.

**Decision.** Each environment has two Access applications, made by the `provision` workflow:

| Application | Covers | Lets in |
| --- | --- | --- |
| `pentad`, `pentad-preview` | the Worker's address and any preview address of it | the Owner's email |
| the same name with `health` | the path `/api/health`, exactly | the Owner's email, and one Access service token |

- The two have different audience tags. The Worker accepts the service token's sign-in only for `GET /api/health` and, since 30 December 2026, `POST /api/health` (below), only
  with the health application's audience, and only from that one token. It refuses it everywhere else, even if Access
  were set up wrongly.
- The service token's secret is not stored anywhere. `gate:health` asks Cloudflare for a fresh one each time, which
  cancels the one before it, and uses it inside one process. The same step renews the token's year.
- The health answer holds no value, only names, dates and a build id.
- A deploy is refused unless Cloudflare itself reports exactly these applications and policies, with one way to sign in.
  `provision` checks that this way is the one-time code.

**When Cloudflare refuses the service token** (an account's set-up can be unfinished), `provision` makes everything else, the
health application lets in the Owner alone, and the health check waits. Nothing is deployed until the token is there.

**Added on 30 December 2026.** The Owner's yes of that day, passed on by the Planner: "Yes, the health check's pass may also report when the live version check ended well, and nothing else."
So the same service token may also send `POST /api/health`. It says that the look at the live version (`docs/70-ops-monitoring.md`) ended well for
both environments. The Worker reads nothing of the request, writes its own clock's time into one row, at most once a minute, and touches nothing else. The Owner's sign-in is refused there, and the token is refused on every
other path and method, as before. It only shows that looks are still being made; it is no proof of what is live.

**Consequences.** "One email" still holds for people and for every screen and figure. The Cloudflare token in Actions
secrets needs `Access: Service Tokens Edit` as well. Two health checks of one environment at the same moment can cancel
each other's secret; deploys of one environment run one at a time, so in practice they do not meet.
