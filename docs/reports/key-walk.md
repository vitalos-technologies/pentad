# The walk through every key: a plan, not yet walked

For SEC-012 and the line `phase-8-key-rotation` of the Phase 8 gate. **Nothing here has been swapped.** The steps for a real leak are in
`docs/80-runbook.md`; this page says for each key who can make a new one, what stands still meanwhile, and how we see that the new one
works and the old one is dead. No value is ever typed into a chat, an issue or a commit: a new key goes from the provider's page
straight into GitHub, Settings, Environments, `pentad`.

## The order that is always the same

1. **Make the new key first** where the provider allows two at once. The old one goes on working until the end.
2. **GitHub:** replace the secret of that name.
3. **Into the Worker:** a new one-day Cloudflare token, then **provision** ("Give Pentad a new key" in the runbook). Only for keys the Worker holds.
4. **See that the new one works,** as the table says.
5. **Then delete the old one** at the provider, and see that it is gone from the list there.

With Alpaca step 1 is not possible: making a new pair ends the old one. So that swap is done on a day and at an hour when
nothing needs the key.

## Every key

| Key | Who makes a new one | What stands still meanwhile | The new one works when | Walked on preview |
| --- | --- | --- | --- | --- |
| The health check's pass (ADR-014) | nobody: each health check makes a new secret, and the old one ends with it | nothing | every deploy that ends green shows it | **yes, at every deploy** |
| `CLOUDFLARE_PROVISION_TOKEN` | the Owner, in Cloudflare. A new one each time, for one day | nothing | **provision** ends green | yes: each use is a swap |
| `CLOUDFLARE_API_TOKEN` | the Owner, in Cloudflare (`KICKOFF.md`, step 9) | deploys, and the hourly look at the live version. The app goes on | **check-deploy-token** ends green, then **ci** by hand for `preview` | to do |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: in production swapped **only after a leak** | **provision** makes the three together, after the Owner has deleted the old ones in Cloudflare | **every notification,** until alerts are turned off and on again on each phone | a notice arrives on the phone | to do; the last step needs a preview that isn't on sample data |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | the Owner, at Alpaca. The old pair ends with it, how soon is not seen yet. Never "Reset": it ends the account's record | prices, orders, and placing or moving a stop. A coin's stop stays; a share's ends when the US market closes | `/api/health` shows a new success for `alpaca`, and Agents shows no difference | preview has none |
| `ANTHROPIC_API_KEY` | the Owner, in the Anthropic Console, with the same monthly limit | nothing, when the old one is deleted last | the next evening's research is whole; before that, `agents live` with `dry-run` asks with GitHub's copy, for about $0.16 | preview has none |
| `FRED_API_KEY` | the Owner, at FRED | release dates in the Calendar | `/api/health` shows a new success for `fred` | the copy only, see below |
| `FINNHUB_API_KEY`, `COINGECKO_API_KEY` | the Owner, at the provider | nothing: both are switched off by choice (ADR-019) | can't be seen while they are switched off | the copy only |
| `OWNER_EMAIL`, `SEC_CONTACT_EMAIL` | no keys, but kept as secrets because logs are public. Another `OWNER_EMAIL` changes who may sign in, so that is a decision and no swap | | | no |
| Passkeys and the recovery code | the Owner, in the app; the runbook has a section for each case | confirming and resuming, while there is none | the next confirm | with the restore drill, part B |

**A new provider's key reaches the Worker by `copy-keys`** (since 30 Dec 2026), with the deploy token. **provision** still can, with a one-day token.

`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ACCESS_HEALTH_AUD`, `ACCESS_HEALTH_CLIENT_ID` and `CLOUDFLARE_ACCOUNT_ID` are names and no keys: nobody gets in with them.

**What preview can't show.** On sample data it never asks a provider, so there a new data key can be seen to be *there* and not to *work*.
That is what GitHub, Actions, **check-key**, Run workflow is for: choose one provider, and it asks one free question with GitHub's copy and says "works",
"refused" or "no answer". "No answer" says nothing about the key: try again later. **Alpaca is not in the list** before the Owner has said yes to live data. Finnhub and
CoinGecko are not in it while they are switched off (ADR-019).

## The walk on preview, step by step

One key at a time, and the next only when the one before is well. The Planner holds the train until step 5: between deleting and **provision** in
step 4 preview's health is red, and a deploy would stop there. The Owner's hands are needed wherever the table says so.

| Step | Do | Good when | Way back |
| --- | --- | --- | --- |
| 1 | The deploy token: make a second one beside the old, save it, run **check-deploy-token**, then **ci** by hand for `preview` | both end green | put the old value back; it is still alive |
| 2 | Delete the old deploy token in Cloudflare | it is gone from the list, and the next `live version` run is green | none needed: the new one works |
| 3 | `FRED_API_KEY`: a new key, saved in GitHub, a one-day token, **provision** | it ends green, and `/api/health` on preview has the key | the old value again, and **provision** |
| 4 | The notification keys on preview: delete the three in Cloudflare, **provision** | preview's health has all three again | none: the old pair is gone. On sample data no phone depends on it |
| 5 | Delete the one-day token | it is gone from the list | none needed |

**provision** copies every key in GitHub to both environments. So step 3 also gives production the new key, and step 4 does not touch production's
own pair, because that one is whole.

## The first real walk

The first real walk happens before Alpaca is connected. It is the walk for the two keys preview doesn't have:

- **Alpaca:** after 22:15 UK or at the weekend, with no order open but the stops. By then Pentad has normally placed the next session's stops.
  Look in Alpaca's own app first that every share held has one: then the shares are covered until the close of the next session, and that is the
  time there is to put things right. Easiest is a day when no share is held.
  0. Before that day: Alpaca is put into **check-key** (`.github/workflows/check-key.yml`: the option, and its two keys for the step). That is a
     pull request of its own, which goes with the Owner's yes to live data and is read by the Security seat. Without it steps 1 and 2 can't be seen.
  1. Make the new pair at Alpaca, and keep the page open. GitHub still has the old one, so now **check-key** for Alpaca shows whether the old
     pair is dead: it has to say "refused". If it says "works", try again after a few minutes: nobody has seen yet how soon it ends.
  2. Save the new pair in GitHub. **check-key** says "works". Then **provision**, and a look at `/api/health` and at the card on Agents.
     All of it within an hour.
  3. If anything goes wrong in between: a coin's stop stays. A share's ends at that close, and until Pentad has its new key the Owner places
     the next one in Alpaca's own app before each session.
- **Anthropic:** the new key first, **provision**, one evening, then delete the old one and look at its last use in the Console.

What is written down afterwards: the day, which key, "works" and "old one deleted". No value, no part of one, no spend.

`evidence: phase-8-key-rotation <yyyy-mm-dd> <commit or link>` goes into `PROGRESS.md` when steps 1 to 5 are done.
