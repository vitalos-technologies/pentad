# Kickoff

Day 0 for Pentad: what the Owner does by hand (about 30 minutes), then the prompt that starts the build.
The build never blocks on a missing item below: it works against fakes and opens a needs-you issue instead.

## 1. By hand, once (the Owner)

| # | Do | Where it goes |
| --- | --- | --- |
| 1 | In GitHub, this repo: Settings, Environments. If `pentad` already exists, open it; if not, New environment, name it `pentad`. **Before typing any key**, check that Deployment branches says Selected branches, `main` only, and untick "Allow administrators to bypass configured protection rules" | every secret below is an environment secret of `pentad`: open it, Add environment secret |
| 2 | Sign up at Alpaca; in the **paper** dashboard create an API key | `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` |
| 3 | In the Anthropic Console create an API key named `pentad`, and set a monthly limit at Anthropic above $200. Pentad stops itself at $6.00 a day (ADR-027); your limit is the outer net | `ANTHROPIC_API_KEY` |
| 4 | Free keys: Finnhub, FRED, CoinGecko (demo plan). **Finnhub:** sign up as a private person with a private address, not under a business name or address, and do not book it as a business cost: these plans are for personal use only. Its data may not go to a third party without written approval, so ask Finnhub first whether it may be sent to the Claude API. Live data is not switched on with Finnhub before they have answered | `FINNHUB_API_KEY`, `FRED_API_KEY`, `COINGECKO_API_KEY`, and later `BLS_API_KEY` (free, at data.bls.gov/registrationEngine; the key comes by email) |
| 5 | Choose the email for sign-in and the one SEC asks for as a contact (default: your Vitalos work address). They are secrets because logs here are public | `OWNER_EMAIL`, `SEC_CONTACT_EMAIL` |
| 6 | In Cloudflare (the account that has Workers Paid): open Zero Trust once and choose the free plan if it is off, and finish its set-up to the end; open Workers & Pages once. Then Zero Trust, Access controls, Access settings, **Set your global session duration**: 24 hours or less. While it lasts, Cloudflare signs you in again without a new code; no script changes it. Then Zero Trust, Integrations, Identity providers, **Add new identity provider**, One-time PIN: new accounts do not have it, and the sign-in code needs it. Copy the account id from the address bar: the long code after `dash.cloudflare.com/` | `CLOUDFLARE_ACCOUNT_ID` |
| 7 | Make the **one-day token** (below) | `CLOUDFLARE_PROVISION_TOKEN` |
| 8 | GitHub, Actions, **provision**, Run workflow, tick the box (you agreed to ADR-014), Run. It looks first, and if something is missing it lists it all and creates nothing. To look only, leave the box unticked: it lists the six permissions and what is missing, creates nothing and ends red. If it warns that the health check's pass is waiting, give the one-day token **Access: Service Tokens**, Edit, and run it again before step 9. Wait for the green tick and read any warning under it; it can be run again safely | creates the databases, buckets, sign-in and both Workers' secrets |
| 9 | Make the **deploy token** (below). It can only be made now, because it names things step 8 created. Then GitHub, Actions, **check-deploy-token**, tick the box, Run workflow: within a minute it says whether a permission is missing. It deploys nothing | `CLOUDFLARE_API_TOKEN` |
| 10 | Tell the build that 1 to 9 are done and that it may go live, on paper money and behind your sign-in | it sets `.github/deploy-expected` to `preview`, looks at what that deploy made, and only then to `on`, which goes on to production |
| 11 | After the first deploy to production and once its own address is there (`docs/80-runbook.md`, "Production's own address"): open `pentad.vitalos.co.uk` on your phone, sign in with the code sent to your email, then Share, Add to Home Screen | your phone |

Never paste a key into a chat or an issue: issues here are public. Put each one in GitHub, then reply "done" on the
needs-you issue that asks for it. If you rename the default branch, change its name in the `pentad` environment too, or
nothing can deploy.

### The two Cloudflare tokens

Two, because the wide one is needed for a few minutes and the everyday one can then be narrow. On a phone, in the
browser: dash.cloudflare.com, your account, Manage account, Settings, Access management, Account API tokens, **Create
token**, a name, Start from scratch. For each policy: first the scope, then the permissions; **Add policy** for the
next one. (Names are from Cloudflare's documentation, read on 29 Dec 2026; the screen may word one slightly
differently, and may say Write where this says Edit.)

**The one-day token**, for step 7. One policy, scope **Entire Account**:

| Permission | Level | For |
| --- | --- | --- |
| Workers | Admin | making the two Workers and setting their secrets (on some screens: Workers Scripts, Edit) |
| D1 | Edit | making the databases |
| Workers R2 Storage | Edit | making the buckets, and the lock on the journal's files |
| Access: Apps and Policies | Edit | the sign-in in front of every address |
| Access: Service Tokens | Edit | the pass for the health check (ADR-014) |
| Access: Organizations, Identity Providers, and Groups | Read | finding your sign-in address and the one-time code method |

Token expiration: **Custom**, tomorrow. Leave the IP filter empty, Review token, Create token, copy it into GitHub straight away: it is shown once. If you run
**provision** again later, make a new one.

**The deploy token**, for step 9. Three policies (Add policy after each):

| Scope | Permission | Level | For |
| --- | --- | --- | --- |
| Specified Workers: `pentad` and `pentad-preview` | Individual Workers | Editor | replacing the code of these two Workers and no others, with their timers and Workflows |
| Specified Access Service Tokens: `pentad-health` and `pentad-preview-health` | Individual Access Service Token | Admin | a fresh pass for each health check |
| Entire Account | Workers | Metadata Read-only | the Workers' address, and the hourly look at what else could answer in Pentad's place |
| Entire Account | D1 | Edit | database changes; Cloudflare cannot limit this to one database |
| Entire Account | Access: Apps and Policies | Read | refusing to deploy unless the sign-in is in place |
| Entire Account | Access: Service Tokens | Read | finding the two passes; it shows no secret |

This token cannot make a Workflow that is not there yet: Cloudflare refused it on 29 December 2026 (code 10105). **provision** makes
them with the one-day token, and only once the code that has them is up. So the first deploy of an environment, and any deploy
that brings a new Workflow, goes in three steps: the deploy, which puts the code up and ends red at its Workflows; **provision**,
with a new one-day token if the last one has ended; then the deploy again. Others report that Cloudflare now and then also refuses
this token a Workflow that is there, so a deploy tries three times. If that is not enough, tell the build. **Workers**, Editor, on the
Entire Account would end it, but it reaches every Worker in the account, so it is not the way.

If **check-deploy-token** says that renewing a health token is refused, Cloudflare wants **Access: Service Tokens**, Edit, on
the Entire Account in place of Read. That also reaches the service tokens of your other projects, so only if it is needed.
If the screen has no Metadata Read-only for Workers on the Entire Account, take Read there.

Token expiration: 1 year. It cannot make or delete a Worker, open a bucket, or change who may sign in.

Production's address is `pentad.vitalos.co.uk`. Preview's is on its Worker's page in Cloudflare (Workers & Pages,
`pentad-preview`), and public logs hide it.

Not needed on day 0: live Alpaca keys (Phase 10 at the earliest), an X API account (off), or a domain for
preview (production has `pentad.vitalos.co.uk`; DNS is yours to change).

## 2. What you will be asked, and when

| When | Question | If you say nothing |
| --- | --- | --- |
| Phase 2 | Which five names to pin? | the five largest US companies |
| End of Phase 4 | Go or no-go on the replay report? | the build continues against the fake broker; no paper orders are sent |
| Before Phase 9 | Are the go-live conditions right? Starting cash? | as written; $100,000 |
| Phase 10 | Go live? With what caps? | it stays paper |

Everything else has a default in `docs/99-open-questions.md`.

## 3. The kickoff prompt (paste into Claude Code in the repo)

```
Read CLAUDE.md, then docs/00-plan.md and docs/50-phases.md. Run `make pack-check` and `make test-core` to confirm the
pack is intact.

Build Pentad phase by phase, starting at Phase 0. For each phase: work through its unchecked lines in COMPLETION.md in
order, run the phase gate, record the result in PROGRESS.md, and start the next phase in the same session.

Work autonomously. Make reasonable assumptions, write them down, and keep going. One line before each major step.
Never block on a key or a decision: build against the fakes, open a needs-you issue, and continue.

You may stop only for:
1. the Owner stop at the end of Phase 4 (go or no-go on the report) and at Phase 10 (live);
2. anything in CLAUDE.md section 4;
3. three failed attempts at the same gate (write the blocker, then move to work that is not blocked).

The design is the Owner's mockup in design/mockups. Copy it. design/reference is a working copy to port from, and
`make design-check` measures how close you are.

End every session with Done / Needs approval / Blockers in PROGRESS.md and in chat.
```

## 4. First session, expected

Phase 0 in one sitting: workspaces and dependencies, CI green in under 5 minutes, the Worker and databases live behind
Access, the Today screen on your phone showing the mockup's sample data, and a list of everything created. If a key is
missing, that part runs on fakes and a needs-you issue says which key.
