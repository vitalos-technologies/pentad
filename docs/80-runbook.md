# Runbook

For the Owner, or a session acting for him, when something needs doing by hand. Commands assume the repo root.
Every step that changes anything in production is one the Owner asked for or one this page pre-approves.

## Stop everything, now

1. In the app: Agents, "Stop all trading", confirm. Or: `pnpm ops switch on --reason "<why>"`.
2. What happens: open Pentad orders that are not protective stops are cancelled; nothing new can be proposed, approved
   or sent; resting stops stay at Alpaca. Nothing is sold.
3. To sell something anyway, use Alpaca's own app. Pentad will record it as "Outside Pentad".
4. Turning it back on is the Owner's tap on the Agents screen.

## The daily run did not happen

1. `GET /api/health` and the Daily run screen: which step stopped, and why.
2. `pnpm ops run resume --date <YYYY-MM-DD>` resumes the same run; it never creates a second one.
3. If it is past the next US open, do not resume: the next run will carry forward. Note it in `PROGRESS.md`.

## An order looks wrong

1. Turn the kill switch on.
2. `pnpm ops reconcile` prints the journal's view and Alpaca's view side by side.
3. Alpaca is the truth for positions and cash. Record the difference as a correction row (never edit a journal row).
4. Open a needs-you issue with both views. The switch stays on until the Owner turns it off.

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
6. Turn the switch off when everything is accounted for.

## The Alpaca key leaked or is suspected

The kill switch stops Pentad. It does not stop someone who uses the key at Alpaca directly, so the key goes first.

1. The Owner opens Alpaca's dashboard, the account the key belongs to, API Keys, and generates new keys. That cancels the old
   pair. Do not use "Reset" on the paper account: it would end the trial's record.
2. Kill switch on. Until the new key is in, Pentad cannot reach Alpaca: it cannot place or replace a stop. Stops already
   resting at Alpaca stay there.
3. In Alpaca, look at open orders, positions and activity. Cancel what neither you nor Pentad placed.
4. Put in the new pair: GitHub, Settings, Secrets and variables, Actions, `ALPACA_KEY_ID` and `ALPACA_SECRET_KEY`, then run
   the **provision** workflow. A new Actions secret does not reach the Worker until provision has run.
5. Check that `/api/health` is well and that journal and broker agree ("An order looks wrong", step 2). Then switch off.

## The Cloudflare token leaked or is suspected

Whoever holds `CLOUDFLARE_API_TOKEN` can change the Worker, its data and its sign-in, and a changed Worker can read every
secret it is given. So everything it touched is suspect.

1. The Owner opens the Cloudflare dashboard, the page the token was made on (My Profile or Manage Account, API Tokens), and
   deletes it or rolls it. The old value stops being accepted.
2. Read the account's audit log from the day the token was made: look for changes to Workers, their secrets, D1, R2, Access
   applications and policies, and for new tokens. Delete any token you did not make.
3. If the log shows anything you cannot explain, treat every Worker secret as leaked: first Alpaca (the section above),
   then the others (the section below).
4. Put the new token in the Actions secret, run **provision**, then deploy again from the default branch. That puts back the
   sign-in rules and the code. The deploy refuses to run if the sign-in in front of the app is not as it should be.
5. Check the data: `pnpm ops verify-journal`, and compare journal and broker ("An order looks wrong", step 2). If the
   journal does not verify, restore the database.

## Another key leaked or is suspected

1. The Owner replaces the key at its provider. The agent never asks for the new value in chat: the Owner puts it in
   GitHub's Actions secrets, never in an issue (issues are public, ADR-013).
2. Run the **provision** workflow, so that the Worker gets the new value.
3. Look at the provider's usage page for calls that were not Pentad's. For Anthropic, check the spend.
4. If the key was posted in an issue or a comment, delete the comment. Deleting does not undo the leak: replace the key too.

## Restore the database

1. Kill switch on.
2. `pnpm ops restore --from <r2 key> --to <scratch db>`; verify row counts and `pnpm ops verify-journal`.
3. Point production at the restored database only on the Owner's word (it replaces data).
4. Reconcile with Alpaca, then switch off.

## Change a limit or a rule

1. It is an Owner decision. Write the ADR, change `config/trading.json`, label the pull request `trial-change`.
2. During the paper trial this starts a new segment.

## Monthly chores (first Saturday)

- Read the universe rebuild's diff; more than 20% change waits for the Owner.
- Check that the model ids in `.env.example` are still offered and their prices in `config/ai-prices.json` still hold.
- Check key ages, dependency updates, the next year's central-bank dates in `config/economic-events.json` (December).
- Read the weekly reports' spend lines against `docs/60-capacity-and-budgets.md`.

## Where things are

| Thing | Place |
| --- | --- |
| Current state | `PROGRESS.md`, `.pulse/STATUS.md`, `/api/health` |
| Reports | `docs/reports/`, R2 `reports/` |
| Raw payloads | R2 `raw/` |
| Journal manifests | R2 `journal/` |
| Exports | R2 `backups/` |
