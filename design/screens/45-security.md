# 45 Security

Written by hand: this screen has no mockup (ADR-026). It is made of the parts the 20 drawn screens are made of.

| | |
| --- | --- |
| Mockup | none; pictures of it are on the branch `claude/screens`, `45-security/` |
| Code | `apps/web/src/screens/security.tsx`, `components/cleared.tsx`, `sign-out.ts`, `storage.ts`; the Worker's `routes/security.ts` |
| Route | `/security` |
| Bottom bar tab lit | Agents |
| Data | `GET /api/security`; signing out needs none |
| Requirements | APP-245 |

## Purpose

How the passkeys and the recovery code stand, and a way to sign out that leaves nothing on the phone.

## Blocks, top to bottom

| Block | Shows and does |
| --- | --- |
| Passkeys | each by its name, the day it was added, and when and for what it was last used, or "Not used yet" |
| A line and a row | "One you don't know? Remove it in Agents, and press Stop all trading there."; "Passkeys in Agents" opens them there |
| Recovery code | whether one works and since when; in amber when a newer one was shown and never typed back |
| Signing in | that the sign-in is Cloudflare's, and where all of it is revoked; that notifications still come to this phone |
| Sign out | asks once: "Sign out?", and says that it reaches everything else behind the same Cloudflare sign-in |

## Rules

- What a passkey was used for is a word from a closed list: an order, resuming trading, taking over Alpaca's figures, a new passkey, a new recovery code, or "something else". Never a name, an amount or an order.
- No id, key, counter, code or hash is in the answer. A passkey's name is shown as text.
- Nothing about passkeys is changed here: that is in Agents, with its proofs.
- **Signing out:** the phone first, also without a connection. All that starts with `pentad:` goes but the choice to hide amounts, and from then on nothing is written, in no tab. Then Cloudflare's sign-out is asked for, and the Worker once more.
- "You are signed out." stands there only when the Worker has refused. Otherwise: "This phone is cleared. You are still signed in until you do this with a connection.", with "Sign out again".
- A skip that still waits for its Undo is sent first, while there is a sign-in.
- The browser's history keeps the addresses of screens that were opened, and a page can't reach them. The page after signing out says so.
- Another tab shows "This phone is cleared." and nothing it had. Every such page is left by a full load, with "Open Pentad".

## States

- **None set up, restored from a backup, cannot be checked:** a sentence each, in place of the list.
- **Loading, error, offline:** as on every screen, with "Sign out" there in each.

## Acceptance

- `apps/web/test/security.test.tsx` holds the words, the order of signing out and that nothing is written afterwards; `services/worker/test/security.test.ts` holds what the answer has and has not.
- `apps/web/test/new-screens.browser.mjs` signs out in one of two real tabs and looks at what is left.
