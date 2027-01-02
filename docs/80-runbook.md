# Runbook

For the Owner, or a session acting for him, when something needs doing by hand. Commands assume the repo root.
Every step that changes anything in production is one the Owner asked for or one this page pre-approves.

## Stop everything, now

1. In the app: Agents, "Stop all trading", confirm. It works also when a setting is wrong or Alpaca does not answer. **It is the only
   switch: there is no command for it.** If the app does not open, take Pentad's key away instead:
   - Alpaca's dashboard, the account, API Keys: generate new keys, and give them to nobody. Then cancel the open buys in Alpaca's own app.
   - **A coin's stop stays at Alpaca. A share's stop ends when the US market closes that day, and Pentad can't place the next one.** So for
     each share you hold, either sell it, or place a stop yourself in Alpaca's own app before every session until Pentad works again.
   - Look at the open orders in Alpaca's app a few minutes later. We have not seen yet how soon the old key ends. If a new order from Pentad
     appears, it still works: Cloudflare, Workers & Pages, `pentad`, Settings, Variables and Secrets, delete `ALPACA_KEY_ID` and
     `ALPACA_SECRET_KEY`, and cancel that order. The next look at the live version then says that it is not ours. This time that was you.
2. What happens: open Pentad orders that are not protective stops are cancelled; nothing new can be proposed, approved
   or sent; resting stops stay at Alpaca, a share's is placed anew for each session, and any of them can still sell. The stop itself sells nothing.
3. To sell something anyway, use Alpaca's own app. Pentad will record it as "Outside Pentad".
4. Turning it back on is the Owner's tap on the Agents screen.

## The first day on preview

What only the real thing can show, looked at after the first deploy to preview and before production. Nothing else is merged meanwhile.

1. The deploy's own checks are green: nothing answers without a sign-in, `/api/health` has every secret and every migration.
2. The Owner opens preview on the phone and signs in with the code. Today, Proposals, Portfolio and Agents show the sample.
3. The Owner opens `/asset/BTC~USD` there, straight from the address bar, and reloads it. It must say "Pentad does not cover this
   name.", because the sample has no coin. The app asks `/api/assets/BTC%2FUSD` for it, and a coin's proposal the same way
   (`/api/proposals/...%2F...`). "There is nothing here." means that the slash does not get through Cloudflare unchanged: then
   nothing about a coin works, and the build has to find another sign for it in the API first.
4. `node scripts/gate_ci_time.mjs` on that commit says how long the deploy took, part by part.

A notification cannot be tried yet: see "Going live with the data", step 6.

## Production's own address

`pentad.vitalos.co.uk`, in place of the address Cloudflare gives. In this order, so that the new one is never open and the old one
does not stay. Until step 6, do not put the app on the phone's home screen, and do not turn live data on: the installed app, its
notifications and every passkey belong to one address.

1. **provision** has run with this address in `scripts/cloudflare/lib.mjs`: both Access applications cover it before it exists.
   Then the one-day token is deleted in Cloudflare.
2. The Owner looks at the zone `vitalos.co.uk` in Cloudflare once, because whoever can change it can now change what this address
   shows: only people who should be there can edit it (Manage account, Members), and so for every API token with DNS, Zone or Workers
   rights on it; two-step sign-in is on at Cloudflare and at the registrar, and the registrar's transfer lock too; and no Workers route, redirect, header or cache rule
   or script reaches `pentad.vitalos.co.uk`, also not by a `*`. Whether Always Use HTTPS is on (SSL/TLS, Edge Certificates) is good
   to know. It counts for every site on the zone, so it is not changed for this: Pentad refuses http itself.
3. The Owner adds it: Cloudflare, Workers & Pages, `pentad`, Settings, Domains & Routes, Add, Custom Domain, with
   preview addresses off for it. Cloudflare makes the DNS record and the certificate. If it says that a record of that name is there already, stop and tell the build.
4. `node scripts/gate_access.mjs production` asks both addresses without a sign-in, and `gate_health.mjs` reads the new one.
5. A pull request sets `workers_dev` to `false` for `production` in `services/worker/wrangler.jsonc`. Its deploy closes the old address.
   Access goes on covering it, so it would not be open if somebody switched it on again.
6. The Owner opens the new address on the phone, signs in, then Share, Add to Home Screen; and signs in once on a computer too. If a
   sign-in ends on "There is nothing here yet" or goes round in circles, look at one setting first: "Eager redirect cookie" (Zero Trust,
   Access controls, Applications, `pentad`, Edit, Advanced settings, Cookie settings). It must be off. On, it sends the browser through every
   address of the application after the sign-in, the closed one too, and there it ends (found on 30 Dec 2026). **provision** sets it to off and says so.

A deploy never adds or removes such an address, because the file names no route; and going back to the version before changes no
address. While Access does not cover it, a deploy is refused.

## Going live with the data

A step of its own, on the Owner's word, after a first deploy has worked. Until then every environment is on `demo`: the
crons are registered and start nothing. This is about data only; `BROKER` and `TRADING_MODE` stay as they are.

The first day, with its times, what good looks like at each step and the way back, is in `docs/reports/first-live-day.md`.

1. Finnhub and CoinGecko are switched off until their written answers are there (ADR-019, `docs/reports/provider-terms.md`): live data may start
   without them. Question 4 there, to Alpaca, is decided.
2. `GET /api/health` of production shows every provider key and `SEC_CONTACT_EMAIL` as present.
3. Change `DATA_SOURCE` to `live` for `production` in `services/worker/wrangler.jsonc`, in a pull request that does nothing else, merged only when the Owner is there with the phone. Not for preview: it may
   not hold Alpaca's and Anthropic's keys (`services/worker/src/env.ts`), so live data there would be nearly empty.
4. As soon as that deploy is green and **live version** has said "ours", before anything else: the Owner opens the app, makes the first passkey on the phone, saves the
   recovery code (copied, downloaded or on paper) and gives it back to the app, which then counts it (ADR-018). Exactly that one is listed then. The second passkey needs another device and brings a new code; it follows the same day or later, before the paper account is connected. If none is made within 30 minutes, or one is there that the Owner did not make, go back to `demo`. It cannot be done earlier, because on sample data none can be made, and it must not wait, because the
   first one needs no other passkey, only the sign-in.
5. The list of names is built by the next Saturday cron (06:30 UTC), because there is none yet, or at once from the app (Agents) or by hand, and waits to be read:
   "Let a list of names in". Without a list the evening run stops and says so.
6. On the phone, turn "Proposal alerts" on, and see that the evening's first
   notification arrives and opens the right screen. It cannot be tried before: on sample data none is asked for and none is sent.
7. Watch one evening run from 21:15 UK to its end, and read what it says was missing.

To go back, set `DATA_SOURCE` to `demo`. What was stored stays. The steps, during an evening too: `docs/reports/first-live-day.md`, "The way back to sample data".

## The first evening with a broker

**Before that day, not after:** the Owner has once built the newest export of production up by hand, with `check` ("Restore the database"), and it said that it
restores. It is done with a key pair that only reads, only the bucket `pentad-prod`, and that is deleted afterwards. While that is open, `BROKER` stays `fake`.

For the day `BROKER` becomes `alpaca` (Phase 5). **No buy is possible on the first evening, and that is meant to be so.** The
risk gate measures the day's loss from what the account was worth at the last US close before today. Pentad has not seen one yet, and a
figure that is missing blocks (`docs/33-risk-gate.md`).

- The Owner sees "Daily run incomplete", and "Daily loss not known" for each buy that is blocked. Risk review says under it: "A
  figure this check needs is missing, so the order is blocked." Nothing is broken and nothing needs doing.
- Pentad writes the account's value down at the first US close after the connection. The first buy is possible in the run of the
  evening after that close: the second evening on a trading day, and usually Tuesday's when the broker is connected at a weekend.
- If a buy is still blocked with those words after that, something is wrong: read the last rows of `job_runs`.

## Replay the stored history

A replay tests the rules on the prices we hold. It costs no model call and one call to Alpaca, for the market's calendar. It
never starts by itself, and it needs live data with 470 sessions of prices.

1. `cd services/worker`, then `npx wrangler workflows trigger pentad-preview-replay --id replay-2027-01-04`, with today's date in
   London (`pentad-replay` in production). Any other id is refused, so there is one replay at a time.
2. Its `job_runs` row, step `replay`, says whether it worked and where the report is: `reports/replay/` in R2. The report holds
   results, so it stays there: never into an issue, a log or this repository (ADR-013).
3. Again on the same day: `npx wrangler workflows instances restart pentad-preview-replay replay-2027-01-04`. The first report stays. The gate of Phase 2
   reads the newest replay's row, and never the report.
4. **Before the Phase 4 report goes to the Owner,** run one in production, on the day and before 21:15 UK: that evening's report takes in
   the newest replay that worked, in words. Working it out took 1.2 seconds of computing for 150 names when it was measured with made-up
   prices; reading the prices comes on top. It has not been timed on real ones: its row says when it began and ended.
   What is added by hand, "What the Owner should know before a yes", is written outside this repository, and the finished report goes to
   the Owner by a private way. Never put either into a needs-you issue or attach it to one: those are public (ADR-013).

## Let a list of names in

Two lists never come into force by themselves (ADR-019): the very first one, because no list is there yet that would show a large name
missing, and one that would replace more than 20% of the names after `RANK_BY` has changed (ENG-006). Such a list waits under a
name made from what it holds, such as `2027-01-04-0a1b2c3d4e5f6071`. It is the Owner's or the planner's word that lets it in.
Until the first is in, every evening says that there is no list of names yet.

**In the app, which is the usual way:** Agents shows the list with who comes in, who goes out and who was left out. "Use this list" lets in exactly that
one, "Build it again" makes a new one, three times a day at most and not around the evening run. What follows is the way by hand, for when the app can't be used.

1. Read the notice in the app, with the Owner. For the first list it is "The first list of names is ready to read": how many names, who
   was left out and why. The list's name is in `job_runs`. The row of step `universe` in `job_runs` says the same, and how many coins had a usual
   day. For a change of ranking it has to say "because they are ranked in another way now".
2. When somebody is missing who should be there, find out why, and build again, in `services/worker` and with today's date in London:
   `npx wrangler workflows trigger pentad-build-universe '{"londonDate":"2027-01-04"}' --id universe-again-1`. That changes nothing in force.
3. When all is well, `cd services/worker`, then the one command with today's date and the name you have read
   (`pentad-preview-build-universe` in preview):
   `npx wrangler workflows trigger pentad-build-universe '{"londonDate":"2027-01-04","letIn":"2027-01-04-0a1b2c3d4e5f6071"}' --id universe-let-in-1`
4. Its row in `job_runs` has the `--id` you gave and says "let in by hand". Exactly the list you read is in force; nothing was built
   anew. A list that is not there, was changed, is older than three days or came before another one is refused, and the app says so:
   build again and read it. Another try needs another `--id`.

## Put the previous version back

When a deploy went through and the app is wrong. This puts the code back and the plain settings that belong to that version,
such as the names of the models. The database keeps its data and its newer shape, which the code before it can still
use (OPS-012). If orders are at risk, stop everything first.
That holds only while each migration leaves room for the code before it. From the first deploy on, `make schema-check` refuses
one that takes something away, and a new rule on an old table needs a line that says why the code before keeps to it. The migrations of the first deploy are spared by
name in `scripts/migration_rules.mjs`. A new journal table also has to be announced one version ahead (`docs/46-database.md`, DBS-006), or the version before calls the
last evening's seal false. From the moment the first word lets a deploy to preview happen,
`make schema-check` refuses a longer list, and CI has always refused a merged migration that is edited, renamed or deleted.

**First set `.github/deploy-expected` to `off`. Otherwise the next merge puts the fault straight back.** A session does it in a
pull request while the Owner does step 1; until it is merged, nobody merges anything else.

1. **At once:** GitHub, Actions, **rollback**, Run workflow, `production`. Or in one command:
   `gh workflow run rollback.yml -f target=production`. It puts the newest other commit back, then checks the sign-in and the
   health. Then open the app. It goes back once, and never to a commit that was taken away before.
   - **Look first whether a `ci` run on `main` is still going or waiting** (GitHub, Actions). The rollback waits for every deploy before it
     and then goes back from what is live at that moment, which can be the very version you want to leave. Cancel those runs, or wait
     until they are through and look at the app again. One that has begun to deploy is left to finish.
   - It takes only a version we deployed: one on record, as the hourly look knows them ("The live version is not ours").
   - It stops when `TRADING_MODE`, `BROKER` or `DATA_SOURCE` is not the same in that version, so it is never a way from paper to
     live. Do step 2 instead.
   - It stops when a secret has changed since that version. Going back would bring the old secret back, so do step 2 instead.
     **Never use `wrangler rollback` in a script:** with nobody there to ask, it says yes to exactly that.
   - Without GitHub: Cloudflare dashboard, Workers & Pages, `pentad`, Deployments, the three dots beside the version before,
     **Rollback**. If it names secrets that have changed, stop there.
   - Cloudflare does not say whether timers and Workflows go back too, so look at the Worker's Settings.
2. **For good:** a pull request that takes the change out, through every check, with `.github/deploy-expected` back to `on`.

The first deploy has nothing before it. To take the app away then, set `.github/deploy-expected` to `off`; the sign-in stays
in front of it, and on `demo` data nothing runs.

## A deploy was refused because of the evening

The evening's run keeps to the version it was started with, and a day is not run again. Whether a new version ends a run that is going on, Cloudflare's own
pages do not say (read on 1 January 2027), so we take it that it does. From 20:45 to 21:30 London time, and for as long as Cloudflare has a run of
`pentad-daily-run` that has not ended, a deploy to production, **copy-keys** and **provision** stop before they touch anything and are red: "production is left alone". When Cloudflare does not say, they stop
too. Preview is deployed all the same.

1. Wait until the evening has ended: the day's message on the phone, or Cloudflare, Workers & Pages, Workflows, `pentad-daily-run`.
2. Start it once more by hand: Actions, **ci**, Run workflow, on `main`, `production`; or **copy-keys**, or **provision**. The next merge that deploys does a deploy too.
3. **A run that hangs:** if the run of an evening has still not ended the next morning, nothing comes of it any more, and it holds every deploy up.
   The Owner opens it in Cloudflare (Workers & Pages, Workflows, `pentad-daily-run`, the run) and chooses Terminate. When it reads as terminated, step 2.
4. **Only in an emergency,** such as a key that leaked: step 2 with the box about the evening's run ticked. It can end the run.
   **Before going back to sample data stop the run by hand first,** as in step 3, and go on only when it reads as terminated.

A rollback is started by hand and does not ask: it can end a run that is going on as well. So look first.

## The live version is not ours

The workflow `live version` is red, or the issue "Needs you: look at the deploy check" is open. Nothing about it goes into an issue or a
commit until it is explained.

1. Read the lines of that run. "has no record" or "could not be read" is a gap and not a find: run `ci` by hand for that environment, which
   deploys and writes down, then start `live version` once more.
2. "is not the one we deployed" or "not as in the repository": first ask whether somebody changed something in Cloudflare's dashboard, a
   setting or a secret counts too, or whether a deploy ended red after its upload.
   "what could answer in our place: not as it should be" is about the rest of the Cloudflare account. Look at three places: Workers & Pages, each Worker
   that isn't `pentad` or `pentad-preview`, Bindings of every version (none may name our databases, buckets, Workflows or Workers); the Domains of our own two (`pentad` has
   `pentad.vitalos.co.uk` and nothing else, `pentad-preview` none); and the zone `vitalos.co.uk`, Workers Routes (none that covers our address may lead
   anywhere but to `pentad`). "the token may not read it": **check-deploy-token**, box unticked, says which right is missing.
   The look doesn't see Pages projects: read their bindings by hand in the same list.
3. If nobody did, take it as somebody else's, in this order:
   1. Do not open Pentad, do not sign in and do not use the passkey: the page may not be ours. For the same reason its own "Stop all trading" counts
      for nothing now.
   2. From the day a broker is connected: in Alpaca's own app, cancel the open orders and make new API keys, which ends the old ones.
   3. Write down who made the version and when: Workers & Pages, the Worker, Deployments. Then do steps 1 to 3 of "A Cloudflare token leaked or is
      suspected".
   4. **The right code comes before any new key.** Steps 4 to 7 there, in that order.
   5. New keys for everything the Worker held ("Another key leaked or is suspected"), now that our code is up.
   6. End the sessions: Zero Trust, Access controls, the application `pentad`, revoke existing tokens. In Pentad, look at the passkeys and devices for any you
      did not make. A session of the build compares the database's tables and guards with the migrations.
   7. Check the data as in step 8 there.
   **One of ours that never got on record** shows itself so: Cloudflare's Deployments give its time and its commit (`BUILD`), and GitHub, Actions, has a run of
   `ci`, `provision`, `copy-keys` or `rollback` on `main` of that minute, for that commit, whose deploy job was stopped or is red at "Keep which version is live". The activity log has
   nothing else in that minute. Then steps 1 to 3 are done: go to step 5.
4. The look also reads every version since the last look that ended well. "Not all on record" is somebody else's until it is explained, also when the one that
   is live now is ours. "Could not be told" is a gap: start `live version` again.
5. Only when steps 1 to 3 are done to the end: Actions, **live version**, Run workflow, tick `settled`. **Only the Owner or pentad-02 does that, and only after
   Cloudflare's activity log was read** (Manage account, Audit logs). That look leaves out what was live before it, and says so.
   The next ones count from there. It must be green. Then the issue is closed.

## The hour that starts itself

The workflow `hourly` waits an hour, starts `live version` and then itself again. It holds no key.

- **Set it up, once (the Owner):** GitHub, this repository, Settings, Environments, New environment, name `hourly`. Tick **Wait timer**, write
  `60`, and save the protection rules. Leave **Required reviewers** empty, or every hour would wait for a person. Under **Deployment branches and tags** choose Selected branches and tags, and add `main`. No secret goes in.
  If `hourly` is in the list already, open it and do the same there.
- **It begins** with the next merge. By hand: Actions, **hourly**, Run workflow, branch `main`.
- Once a day, between 04:00 and 07:00 UTC, it starts **ci** with `night` as well, when GitHub's own timer (03:17 UTC) didn't: every check, the whole dress rehearsal,
  and no deploy.
- **It is well** when Actions shows one run of `hourly` that waits, and a `live version` about every hour.
- **It says "not begun":** the wait timer is missing. It then starts nothing, so it can't go round in a circle. **Red with "no hour has passed":** the same, and the timer
  went while a run waited.
- **After 60 days without any activity in the repository** GitHub switches off workflows that have a timer, this one and `live version`: Actions,
  the workflow, Enable workflow, then start `hourly` by hand.
- **Stop it:** Actions, **hourly**, the three dots, Disable workflow; then cancel the run that waits.

## Pentad does not answer

The issue "Needs you: Pentad does not answer" comes when production gave no report for three minutes at the hourly look, or its database did not answer for as long: then the app opens and has no figures. At every look that still gets none there is
a new comment, so the phone tells you again each hour. Stop-losses already at the broker stand there without Pentad; new ones and everything else wait.

1. Open Pentad on your phone. If it opens and the figures are of today, it was short: write that to pentad-02 in the private chat; the issue closes itself.
2. It doesn't open: look at www.cloudflarestatus.com. If Cloudflare says that Workers or D1 have a fault, wait; nothing of ours can be put right until then.
3. Otherwise: GitHub, Actions, **live version**, the newest run. Red at the first look: "The live version is not ours". Else Actions, **ci**, Run workflow, `main`, `production`;
   if that ends red, its log names what is missing. If it began with our last deploy, "Put the previous version back".
4. Is a holding at stake meanwhile? Use the broker's own app or site: what you do there Pentad finds and asks you about.
5. The issue closes itself at the first look that gets an answer. If you were told and did nothing, that is right too.

To try it while Pentad is well: GitHub, Actions, **live version**, Run workflow, tick "A trial at the phone". The issue comes within about three minutes, says that it is a trial, and is closed in the same run. When the look got no answer, for example because a deploy is on its way, there is no trial: start it again later.

## Open Pentad once

The issue "Needs you: open Pentad once" comes when the hourly check could not get in to Pentad for an hour: Cloudflare gave it no pass, or its sign-in turned it away. Whether the app itself is well is not known.

1. Open Pentad on your phone. It opens: nothing of yours is at stake. Run **check-deploy-token** (GitHub, Actions): it names a right that is missing.
2. It doesn't open, or the sign-in refuses you: look at www.cloudflarestatus.com. If Cloudflare says that Access has a fault, wait. Otherwise write to pentad-02 in the private chat what you see.
3. Stop-losses already at the broker stand there without Pentad. Is a holding at stake meanwhile? Use the broker's own app or site.
4. The issue closes itself at the first look that gets an answer.

## Pentad asks you to look at Agents

The issue "Needs you: open Pentad and look at Agents" is public, so it does not say what it is about.

1. Open Pentad on your phone, Agents. The line "Not normal" names the worst; its "i" has all of them. The sections of this page say what to do: "The daily run did not
   happen", "An order looks wrong" for the comparison with Alpaca, "A provider is down or changed".
2. "The daily copy of the database": Cloudflare, Workers & Pages, Workflows, `pentad-export-database`. Open the newest run: the step that
   failed says why. Start it again by hand with the parameter `{"londonDate": "<today>"}`. The copies before it stay.
3. The app says that a setting is missing: GitHub, Actions, **ci**, Run workflow, branch `main`. If it ends red, its
   log names what is missing ("Give Pentad a new key").
4. Agents shows nothing: then it is the deploy token. It ends within thirty days, or Cloudflare no longer takes it. Cloudflare, Manage
   account, Account API tokens shows which. **If it is gone and nobody here deleted it, do "A Cloudflare token leaked or is suspected" first.**
   Otherwise, in this order: make a new one (`KICKOFF.md`, step 9); save it as `CLOUDFLARE_API_TOKEN` in the `pentad` environment; run
   **check-deploy-token**, then **ci**, until both are green; and only then delete the old one.
5. Close the issue. If it is still so a day later, a new one comes.

## Check that the journal adds up

`node scripts/verify_journal.mjs preview` (or `production`), with the Cloudflare token in the environment. It works every manifest
and every journal row out again and says on which day and in which table something does not fit. The Worker does the same
every night at 03:20 UTC and tells you when something is wrong; `/api/health` shows when and with what counts, and the gates of Phase 4 and 8
read it there, in production (`scripts/gate_journal.mjs`). If it fails, turn trading off first (section "Stop everything, now"). A row can only have changed by somebody with
the Cloudflare account: restore a copy from before that day beside the live one, and compare that table.

It prints the last ten seals: each one's day and the first twelve characters of its hash. The evening's message to the Owner names
the seal of the evening before in the same way. Compare the messages on the phone with the list: where one day differs, the chain was
made again. The copy that counts is the notification on the phone itself: the list in the app comes from the same database. A
message covers everything up to its seal, so the newest evening is covered by the next one's message.

What the script cannot see by itself: rows newer than the last manifest, and somebody who changes the database and every later file
in R2 together. The second is what the messages are for.

"A manifest is in R2 and not on record" means that its record was taken out of the database, or that a run died just before it
wrote the record. The next evening puts it back when all its rows still fit, and the note of its step `journal` says so. If it stays, rows of that evening were changed. After
an older copy of the database was put back, the manifests made since are in R2 only: when the loss is understood and written down,
move their files from `journal/` to `journal-before-restore/`, or no evening is sealed any more.

## The daily run did not happen

1. In the app, Agents and the Daily run screen: did it start, which step stopped, and why.
2. **It started:** leave it. Cloudflare repeats a step that failed by itself. A run that has ended, also as failed, stays ended, and nothing
   resumes it. The next evening starts afresh and fetches the news since the last run that had it all.
3. **It never started:** the next evening is enough in most cases. To make it up on the same evening or before the US market opens the next day, on a
   computer with a Cloudflare token that may edit Workers Scripts, in `services/worker`, with the day that was missed in both places:
   `npx wrangler workflows trigger pentad-daily-run '{"londonDate":"2027-01-04"}' --id daily-2027-01-04`. That id is taken when the
   run did start, so there is never a second one. For any day before yesterday it is refused.
4. Two evenings in a row: a needs-you issue comes by itself.

## An order looks wrong

1. Turn the kill switch on.
2. In the app, Agents: "The account does not match Pentad's records" lists what differs, by name. When it is not there, the last comparison
   agreed. Order history has every order Pentad knows, and what was done "Outside Pentad"; Alpaca's own app has the other side.
3. Alpaca is the truth for positions and cash. When every difference is explained, accept Alpaca's figures on that same card, with the
   passkey: that writes them down as a row of their own. A journal row is never edited.
4. When it can't be explained, tell the Planner in the private chat. **No figure, name or order goes into an issue:** they are public
   (ADR-013). The switch stays on until the Owner turns it off.

## A provider is down or changed

1. The run degrades by itself; check what was missing on the Daily run screen.
2. If a provider's format changed: fix the adapter, add the new payload to the recorded fixtures, re-run the adapter's
   tests. Raw payloads are in R2, so nothing was lost.
3. If a free tier changed: update `docs/40-data-spec.md` section 9 and report under "Needs approval" if money is needed.

## The phone is lost or stolen

Do these from another device, in this order. The first two matter most: the sign-in code goes to the Owner's email.

1. Lock or erase the phone from its maker's site (Find My iPhone, or Find Hub for Android).
2. Secure the email account that `OWNER_EMAIL` names: sign out every device and change the password.
3. End the Pentad sessions: Cloudflare dashboard, Zero Trust, Team & Resources, Users, tick the Owner, Action, Revoke.
   Whoever can still open that inbox can sign in again, so step 2 comes first.
4. Sign in on another device and turn on "Stop all trading". Check Order history, and Alpaca's own activity page, for
   anything you did not do.
5. If Alpaca, Cloudflare or GitHub was signed in on the phone, sign out its sessions and change its password too.
6. Remove the phone's passkey and every other one you did not make, and cancel any passkey reset you did not start
   (ADR-018). Then, from a device that still has a passkey, add the new phone's, or ask for a new
   recovery code if there is no new phone yet. Either way save the new code and throw the old one away. With no
   passkey left, start the reset with the recovery code; it takes a day.
7. In Pentad, Notifications, at the end: remove the phone from the devices, and every other one you do not know. It would go on showing
   your trades on its locked screen. The devices that stay are told.
8. Turn the switch off when everything is accounted for.

## Signing out, tried once

After "Sign out" has gone live in the menu, once, on the phone:

1. Open the menu, tap "Sign out" at its end and confirm. "You are signed out." comes.
2. Wait half a minute: Cloudflare goes on taking tokens from before for 20 to 30 seconds.
3. Tap "Open Pentad". Cloudflare has to ask for the sign-in.

If Pentad opens without asking, that sentence isn't true: tell the build at once, as a security finding (never in a public issue). Until it is
cured, sign out by revoking your user in Cloudflare's dashboard, under Zero Trust and Users.

## No passkey left, and no recovery code

Only the Owner does this, by hand (ADR-018, section 3). No agent and no script does it for you.

1. Secure the email account and end the sessions first ("The phone is lost or stolen", steps 2 and 3).
2. Make a code on your own computer: open Pentad and sign in, then the browser's developer tools (F12), Console, and paste
   this. It works on a secure page only, so not in an empty tab. Chrome may first ask you to type `allow pasting`. It prints the
   code and its hash. Write the code on paper or into a password manager, not into notes or an email, and close the tab.

   ```js
   const L = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', b = crypto.getRandomValues(new Uint8Array(16));
   let n = b.reduce((a, x) => (a << 8n) | BigInt(x), 0n), c = '';
   for (let i = 0; i < 26; i++, n >>= 5n) c = L[Number(n & 31n)] + c;
   const h = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(c)))].map(x => x.toString(16).padStart(2, '0')).join('');
   console.log('code:', c.match(/.{1,4}/g).join('-'), '\nhash:', h);
   ```

3. Cloudflare dashboard, R2, `pentad-prod`, `passkeys/state.json`: note the number behind `generation`.
4. Storage & databases, D1, `pentad-prod`, Console. Run these two, one after the other, with the hash (not the code) and the
   number from step 3 in place of `HASH` and `GENERATION`:

   ```sql
   INSERT INTO passkey_codes (id, account_id, code_hash, generation, created_at) SELECT 'by-hand-' || hex(randomblob(8)), id, 'HASH', GENERATION, strftime('%Y-%m-%dT%H:%M:%fZ') FROM accounts LIMIT 1;
   INSERT INTO passkey_codes_typed (id, code_id, created_at) SELECT id, id, strftime('%Y-%m-%dT%H:%M:%fZ') FROM passkey_codes WHERE code_hash = 'HASH';
   ```

   Each says that one row was written. A wrong `GENERATION` cannot be put right with the same code, because its hash can be there
   only once and no row can be changed: make a new code and begin again at step 2.
5. In Pentad, Agents, Passkeys, "Lost every device?": start the reset with that code. The 24 hours and the notices are the same as for
   any reset.
6. Afterwards make two passkeys, on two devices, and save the newest recovery code where neither device nor the email account is needed to read it.

## The Alpaca key leaked or is suspected

The kill switch stops Pentad. It does not stop someone who uses the key at Alpaca directly, so the key goes first.

1. The Owner opens Alpaca's dashboard, the account the key belongs to, API Keys, and generates new keys. That cancels the
   old pair; how soon, we have not seen yet, so do step 3 again a few minutes later. Do not use "Reset" on the paper account: it would end the trial's record.
2. Kill switch on. Until the new key is in, Pentad cannot reach Alpaca: it cannot place or replace a stop. A coin's stop
   stays there. A share's ends when the US market closes: if Pentad has no new key by the next session, place it yourself in Alpaca's app.
3. In Alpaca, look at open orders, positions and activity. Cancel what neither you nor Pentad placed.
4. Give Pentad the new pair, `ALPACA_KEY_ID` and `ALPACA_SECRET_KEY`: see "Give Pentad a new key" below.
5. Check that `/api/health` is well and that journal and broker agree ("An order looks wrong", step 2). Then switch off.

## A Cloudflare token leaked or is suspected

Whoever holds `CLOUDFLARE_API_TOKEN` can replace the Worker's code and change its data, and changed code can read every
secret the Worker holds. `CLOUDFLARE_PROVISION_TOKEN` can also change who may sign in, for the day it lasts.

1. The Owner opens the Cloudflare dashboard, Manage account, Account API tokens, and deletes the token.
2. Read the account's audit log from the day the token was made: look for changes to Workers, their secrets, D1, R2, Access
   applications and policies, and for new tokens. Delete any token you did not make.
3. If the log shows anything you cannot explain, treat every secret the Worker holds as leaked: first Alpaca (the section
   above), then the others (the section below).
4. Put the sign-in rules back by running **provision**, as in "Give Pentad a new key", steps 2 to 4. If it stops because of an Access
   application you did not make, remove that application in the dashboard and run it again. When the code that is live is not ours, it sets no
   secret and ends red with "Now run ci by hand": that is right, go on.
5. Make a new deploy token (`KICKOFF.md`, step 9) and save it as `CLOUDFLARE_API_TOKEN` in the `pentad` environment.
6. Put the right code back: GitHub, Actions, **ci**, Run workflow, branch `main`, `production`. It runs every check first,
   and it refuses while `.github/deploy-expected` says `off` or the sign-in is not as it should be. Its health check at the end can still be
   red here, when a secret is not right yet.
7. If provision set no secret in step 4, run it again now, and then **ci** once more. While preview is not healthy, ci stops there and
   does not reach production in that round. So go on with provision, then ci, until both end green: once or twice more.
8. Check the data: `node scripts/verify_journal.mjs production`, and compare journal and broker ("An order looks wrong", step 2). If the
   journal does not verify, restore the database.

## Another key leaked or is suspected

1. The Owner replaces the key at its provider, then gives it to Pentad (next section).
2. Look at the provider's usage page for calls that were not Pentad's. For Anthropic, check the spend.
3. If the key was posted in an issue or a comment, delete the comment. Deleting does not undo the leak: replace the key too.

## Give Pentad a new key

A new secret in GitHub does not reach the Worker by itself. The agent never asks for a value in chat, and no value goes into an issue (issues
are public, ADR-013).

**A provider's key** (Alpaca's two, Anthropic, Finnhub, FRED, CoinGecko):

1. Make the new key at the provider. Leave the old one alive for now. At Alpaca that isn't possible: a new pair ends the old one, so go on at once, and
   with a broker connected read `docs/reports/key-walk.md` before you begin.
2. GitHub, Settings, Environments, `pentad`: replace the secret of that name. Alpaca's two belong together: replace both.
3. GitHub, Actions, **copy-keys**, Run workflow, branch `main`; not around the evening's run ("A deploy was refused because of the evening"). It copies all six that GitHub holds, to preview first, and needs no other token.
4. When it is green and the new key works (`docs/reports/key-walk.md` says where that shows), delete the old one at the provider.

"The Alpaca keys don't look like a pair for the paper account": the two were saved in each other's place, or they are of the live account. Make sure of both in Alpaca's
**paper** dashboard and save them again; nothing was copied. If it ends red at preview, production has what it had. "code: 10000" means that the deploy token may not write secrets: then go the long way below.

**Anything else, or the long way:** the email addresses, and whatever **provision** makes by itself.
Since 30 December 2026 there is no `CLOUDFLARE_PROVISION_TOKEN`, neither in Cloudflare nor in GitHub, so **provision** can't run until steps 1 and 2 are done. It is
needed only when an email address changes, the sign-in, the notification keys or the lock on the journal have to be made or put right, or a new address, bucket,
database or Workflow is added; for a provider's key never, unless the deploy token may not write secrets.

1. GitHub, Settings, Environments, `pentad`: replace the secret of that name.
2. Make a new one-day Cloudflare token (`KICKOFF.md`, "The two Cloudflare tokens") and save it there as
   `CLOUDFLARE_PROVISION_TOKEN`. The last one is deleted.
3. GitHub, Actions, **provision**, Run workflow, branch `main`. Tick the box about ADR-014: without it nothing happens.
4. Wait for the green tick, then delete the one-day token in Cloudflare and its secret in GitHub.

A new Workflow or a new bucket needs the same: a new one-day token on that day, **provision**, and the token deleted after. For a
Workflow the code goes up first (`KICKOFF.md`, the deploy token).

## Restore the database

Only the Owner can do this: it needs a Cloudflare token of its own. To practise, do steps 2 and 3 with `preview` in place of
`production`. Practising changes nothing that is in use. It works also when the live database is gone: the export is found in R2 alone.

An export holds the Owner's email address, the phones' push addresses and the passkeys' public keys, and no secret. It stays in the
private bucket for 35 days, and that of the first of a month for up to a year.

On Sundays, and every night after a fault until it holds again, the night's job looks at the newest export by itself, and `/api/health` shows the result (`export_check`). That proves the file and
not the way back: only a restore done by hand, as below, shows that Pentad can be brought back from it.

1. Kill switch on: in the app, Agents, "Stop all trading". Not when you practise.
2. Get ready, on your own computer:
   - You need Git, Node 22.19 or later and pnpm. In a terminal: `git clone` this repository, `cd pentad`, `pnpm install`.
   - Make a token for one day: dash.cloudflare.com, your account, Manage account, Settings, Access management, Account API tokens,
     **Create token**, Start from scratch. Scope **Entire Account**; permissions **D1: Edit** and **Workers R2 Storage: Read**.
     Expiration: Custom, tomorrow. Create it and copy it: it is shown once.
   - In the same terminal, so that it is stored nowhere: `read -s CLOUDFLARE_API_TOKEN`, Enter, paste the token, Enter. Then
     `read CLOUDFLARE_ACCOUNT_ID`, Enter, paste the account's id (on the right of the account's home page), Enter. Then
     `export CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID`.
   - **To try the check alone** (`check`, the first line of step 3) no such token is needed, only a key pair that reads one bucket: dash.cloudflare.com, R2 object
     storage, Account Details, API Tokens, **Manage**, **Create Account API token**, permission **Object Read only**, only the bucket `pentad-prod`, and an end tomorrow if it offers one.
     It shows an Access Key ID and a Secret Access Key, once. In the terminal: `read -s R2_ACCESS_KEY_ID`, Enter, paste, Enter; the same with `R2_SECRET_ACCESS_KEY`; then
     `read CLOUDFLARE_ACCOUNT_ID`, and `export R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY CLOUDFLARE_ACCOUNT_ID`. It changes nothing anywhere. Delete the pair in the same place afterwards.
     If it says "R2 refuses this key pair" although the pair is fresh and for this bucket, look for the fault in `scripts/cloudflare/r2.mjs` first: up to the first restore by hand
     this way of reading was only ever tried against made-up answers.
3. Build the newest export up beside the live database:
   - `node scripts/restore_export.mjs check production` builds it on your own computer first. When all is well it says "the export
     of <time> restores: <n> tables, <n> rows. All trading is stopped in it. After it, the journal adds up". Go on only then. Anything else is a fault: stop, and
     read what it names. "There is no export yet" means that the job at 03:20 UTC has never finished.
   - If the newest is damaged, or from after the fault, put a day behind it: `… check production 2027-01-30`, or `2027-01` for that
     month's. Do the same in the next command.
   - `node scripts/restore_export.mjs sql production /tmp/pentad.sql` tries it again and writes it as SQL, with
     "Stop all trading" as its last row: an export from before you stopped trading would otherwise bring trading back. The file holds
     everything the database holds: keep it out of the repository, and delete it when you are done (`rm /tmp/pentad.sql`).
   - `cd services/worker`, then `npx wrangler d1 create pentad-restore-prod`; when you practise with preview, `pentad-restore-preview` here and
     below, so that the two can't be mixed up. It has to be new: if that name is taken, use another.
   - `npx wrangler d1 execute pentad-restore-prod --remote --file /tmp/pentad.sql`. It asks once; answer yes. It must end without an error.
   - Compare one figure: `npx wrangler d1 execute pentad-restore-prod --remote --command "SELECT COUNT(*) FROM runs"`, and the same with
     the live database's name, `pentad-prod` or `pentad-preview`. The live one may have the runs since 03:20 more.
   - After practising, write in `PROGRESS.md` the day, the export's time and that the counts agreed, and no figure (this repository
     is public). Delete the practice database and the token in the dashboard yourself.
   An older export: `exports/daily/` holds the last 35 and `exports/monthly/` the last 12. For the last 30 days D1's own Time
   Travel is finer, to the minute, but it writes over the live database. **It takes the kill switch back in time as well: open the
   app and press "Stop all trading" right after it, before anything else.**
4. **Before production uses it:** the Owner raises the passkey generation by one, by hand: Cloudflare dashboard, R2,
   `pentad-prod`, `passkeys/state.json`, download, change only the number, upload under the same name (ADR-018, section 2).
   The same goes for D1's own Time Travel. Never lower it, and never delete the object;
   if it is gone, see "The passkey state is gone" below.
5. Point production at the restored database only on the Owner's word (it replaces data).
6. In Pentad, at once: Notifications, "Devices": remove each one that is not yours or that was removed before. A device
   that was removed after the export was made, a stolen phone perhaps, is back in it and gets the notices.
7. No passkey and no recovery code counts now. Do "No passkey left, and no recovery code" above; it takes a day. Stop works
   all the time, and so do the stops at Alpaca.
8. Reconcile with Alpaca, then switch off, which needs the new passkey.

## The passkey state is gone

`passkeys/state.json` is missing from `pentad-prod` or `pentad-preview`, or **provision** stops and says so. Nothing can be
confirmed until it is back; Stop, and the stops at Alpaca, work all the time.

1. Find out who or what removed it: Cloudflare's audit log. If you cannot explain it, treat it as "A Cloudflare token
   leaked or is suspected" first.
2. The Owner puts it back by hand: Cloudflare dashboard, R2, the bucket, folder `passkeys`, upload `state.json` with
   `"passkey_has_existed": "yes"` and a `generation` one higher than the highest in the database's passkey tables. No
   passkey and no code counts then: do "No passkey left, and no recovery code" above. Never put "no" or a lower number.

**provision** makes the object only beside a database that is still empty. So for a new environment: **provision** first,
then the first deploy, which applies the migrations.

## The notification keys are incomplete

**provision** stops because a Worker has one or two of `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT`, and not
all three. They belong together, so it does not guess. Nothing is sent until it is right; trading is not touched.

1. The Owner deletes the ones that are left: Cloudflare dashboard, Workers & Pages, the Worker, Settings, Variables and Secrets.
2. Run **provision** again. It makes a new pair.
3. On each phone, turn "Proposal alerts" off and on again: what a phone agreed to with the old pair no longer works.

To replace a pair that may have leaked, delete all three and do steps 2 and 3.

## The lock on the journal's files

**provision** puts a lock called `pentad-journal` on the folder `journal/` in both buckets. By Cloudflare's documentation a
file there can then be neither overwritten nor deleted, and the lock has no end. It is there because whoever may replace the
Worker's code can write to its bucket. Whether it also holds
against the Worker itself is tried every night at 03:20 UTC, on a file made for that, `journal/lock-test.txt`: changing it and
deleting it must both be refused. If one goes through, or if it was not clear for three nights, you are told; trading goes on.
**Not proven until the first night after the first deploy.** Its result is in `job_runs`, step `journal lock`. Every run of
**provision** looks at the lock and puts it right if it is gone or weaker.

If the note says "the file made for the test was changed" night after night, the lock was open once and is good again: it now
protects the wrong text. The Owner lifts it, deletes that one file, `journal/lock-test.txt`, and **provision** puts the lock back.

Only the Owner lifts it: Cloudflare dashboard, R2, the bucket, Settings, the three dots beside the rule, Delete. There are three
reasons to: the one above; an older copy of the database was put back, and the files made since have to be moved out of
`journal/`; or the whole bucket goes, which cannot be emptied before. Afterwards run **provision** again, which puts the lock back.
Nothing else in the bucket is locked.

## The day the paper trial starts

1. A pull request of its own puts the London day into `config/trial.json`, as `"started": "2027-02-01"`. It goes in alone. It is a day on which
   New York trades, never a weekend or a holiday: the trial's line and its buy and hold begin at a US close, and the Scorecard and the weekly report show
   them only when that is the trial's first day. The check is red for any other day.
2. **Every pull request that is open then gets a fresh run on the new main before it is merged:** merge main into its branch and push. Its
   earlier green says nothing about the trial, because the check had not begun to look (`scripts/trial_change.mjs`).
3. From then on a change to what the trial measures is red without the label `trial-change`. That is each rule, limit, prompt and model, the evaluation
   protocol, the go-live conditions and the code that judges them, and which data sources are asked. The label only says that the Owner was asked. Before
   the merge the Planner compares what the check prints at the last commit with what the Owner said yes to.

## Change a limit or a rule

1. It is an Owner decision. Write the ADR, change `config/trading.json`, label the pull request `trial-change`.
2. During the paper trial this starts a new segment.

## Monthly chores

The weekly care report names them on the first Monday of the month. The Planner hands them out; the Owner hears of one only when the last
column says so, by a needs-you issue that names no figure and no finding.

| Chore | How | Needs the Owner when |
| --- | --- | --- |
| The universe rebuild of the first Saturday | read the notice and the difference it names | more than 20% changed ("Let a list of names in") |
| Models | the ids in `.env.example` are still offered, the prices in `config/ai-prices.json` still hold | a price rose so far that the day's limit is not enough |
| Key age | the deploy token is looked at with the live version (`docs/70-ops-monitoring.md`). The other keys: GitHub, Settings, Environments, `pentad` shows when each was last changed | a key is a year old ("Give Pentad a new key") |
| Dependencies | `pnpm outdated -r`, one small pull request; a hole is told to the Planner and never written here | never |
| Central-bank dates | against the page named in `config/economic-events.json`: next year's in December, and whether one of this year's has moved; the report says when they are missing | never |
| Days New York is closed | against the page named in `config/market-days.json`: the next year when the exchange has published it, at the latest in the last year of the list | never |
| Spending | the weekly reports' lines against `docs/60-capacity-and-budgets.md` | a trigger there has fired |

## Where things are

| Thing | Place |
| --- | --- |
| Current state | `PROGRESS.md`, `.pulse/STATUS.md`, `/api/health` |
| Reports | `docs/reports/`, R2 `reports/` |
| Raw payloads | R2 `raw/` |
| Journal manifests | R2 `journal/` |
| Exports | R2 `exports/` |

## The probe of the paper account (BRK-050)

`services/worker/test/broker/probe.ts` tries each kind of order on the paper account and writes what Alpaca did. **It has not been run.**
It takes the Owner's typed go and a pull request of its own that says how it gets the keys: `scripts/test/probe.test.mjs` fails as
soon as anything in the repository starts it.

- It says "the account is not as the probe needs it" for one of these, and never which: it is no paper account, it is blocked, it may
  sell short or borrow, an order is open, or something is held beyond a crumb of the probe's own coin. Look in Alpaca's own app.
- It does not start while Pentad itself is connected, nor while the US market is closed.
- It stops at the first answer it does not know. It then cancels its own orders and sells what they bought, by their fills, and nothing
  else.
- When its last line ends in "look in the account", or the command was killed half way, look in Alpaca's own app: cancel the orders whose
  id begins with `probe-` and sell what they bought.
