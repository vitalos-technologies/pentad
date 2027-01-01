# ADR-018: A passkey at "Confirm order"

Changed on 31 Dec 2026 at the Owner's word, in section 2: the recovery code can be copied and downloaded, and a notice pops up once instead of standing on
every screen for 7 days.

Status: accepted. The Owner's yes, 29 Dec 2026, to a passkey at Confirm and, the same day, at "Resume trading" (Q-013); both
recorded by the Planner, who also chose the recovery code of section 3. It only tightens. The rules below are the
Security seat's; pt08 builds the Worker's side and pt05 the app's.

**Context.** Signing in proves that somebody can read the Owner's email. An order needs proof that the Owner is there now.
A passkey gives it: the phone checks a fingerprint, a face or its own code, and signs a question from the Worker with a
key that never leaves the phone's keeping. The Worker never sees a fingerprint or a face.

**Decision.** No order from a proposal, to buy or to sell, leaves without a passkey proof made for that one order. The stops
that Pentad places itself need none. "Resume trading" needs a proof of its own (section 1, point 8). Paper and live are the
same. No setting turns this off.

## 1. The proof

1. The app asks for a challenge with the figures on the screen. The Worker gives one only when the proposal is approved,
   the approval has not run out, and the figures are the stored ones. The challenge is 32 random bytes and is stored with
   the account, the proposal, paper or live, the host name and a hash of side, symbol, quantity, limit, stop and maximum
   cost. It lasts 5 minutes. The approval's own 10 minutes still count.
2. The app calls the browser with `userVerification: 'required'` and the account's passkeys only.
3. Confirm carries the figures and the proof. The Worker checks all of these, and one failure means "Nothing was sent":
   - the challenge is ours, unused, not run out, and belongs to this account, proposal, host, mode and these figures;
   - in the client data: the type is `webauthn.get`, the challenge is equal, the origin is exactly our own address, and
     `crossOrigin` is not true;
   - in the authenticator data: the hash of our host name is right, and the flags "user present" and "user verified" are
     both set. Without the second one, touching the phone would be enough;
   - the passkey belongs to this account and has not been removed, and its signature is right;
   - the counter: when the stored or the new one is above zero, the new one is higher. Many passkeys always say zero.
4. Then come the risk gate and the pre-checks, as before. The proof is used up in the same database write as the decision,
   also when a check blocks the order. A unique key in the database holds "used once", not only the code.
5. A repeated confirm that only asks what became of an order needs no new proof. Anything that can send needs one, so
   sending again after "the broker did not get this order" takes a new challenge.
6. An order leaves later than its confirm in one case only: a sale of a share confirmed while the US market is closed waits
   in Pentad and leaves when it opens. It is the same order on the same terms, so the proof given at confirm covers it and no
   new touch is needed. The gate and the pre-checks run again just before it leaves, and Stop or a cancel ends the wait.
   The wait covers one session, the first after the confirm. If it could not leave by that session's close, it ends as not
   sent and the Owner is told; selling later takes a new touch.
7. If the Worker dies between using up the proof and sending, the order is in the journal as `created`. That one is never
   sent by itself. The next look asks the broker: either the order is there, or the Owner may send it again, with a new
   proof. The journal must tell the two apart: a waiting sale has a state of its own.
8. **Resume trading** takes a challenge made for that action alone. It is stored with the account, the host name, paper or
   live, and the switch event it ends, the one on the screen. The checks of point 3 are the same, with that event in place
   of the proposal and the figures. The proof is used up in the same database write as the "off". When a newer stop exists,
   nothing is turned on and the Owner sees the newer one. A proof for an order never resumes, and one for resuming never
   sends an order. "Stop all trading" needs no proof, ever.

What it does not prove: the phone's own question does not show the order's figures, and Android accepts the screen lock's
PIN in place of a finger or a face. Expect the same of an iPhone and its passcode. Whoever knows that code and holds the
phone counts as the Owner. So does whoever can change Pentad's code or database; reviews and the locks on `main` are for that.

## 2. Making a passkey

- **The first one** can be made only while the account has never had one, by a signed-in Owner. "Never" means never: when
  every passkey has been removed, the next one is not a first one, and only the reset makes it. It is part of setting up,
  before Alpaca is connected. The Owner then checks that the list shows his devices and no other.
- **Another one** needs a fresh proof from a passkey he has, with a challenge made for adding. Signing in is never enough.
- Set up two at the start, on the phone and on the computer. Then a lost phone needs no reset.
- Making one also uses a 32-byte challenge, once, for 5 minutes, with "user verified" required. Attestation is `none`: it
  would name the phone's maker and prove nothing we need.
- **The generation.** A small object in R2, `passkeys/state.json`, stands beside the database and holds two things: whether a
  passkey has ever existed, and a generation, a whole number that only goes up. Setting up writes it once, with "no" and 1.
  - Every passkey, recovery code, reset and challenge carries the `generation` it was made in, and counts only when that is
    equal to the object's.
  - Making the first passkey writes "has existed" there first, on condition that it still said "no", and then the passkey. If
    the second step fails, the way on is the repair by hand.
  - It is read afresh each time a passkey is made or used. When it is missing or cannot be read, nothing is made, nothing is
    confirmed and nothing is resumed. Stop, the stops at the broker and a sale that already waits do not need it.
  - Every restore of the database raises it (`docs/80-runbook.md`). After that no passkey and no code counts, and the way
    back is the repair by hand of section 3. The Worker itself never raises it.
- **The recovery code.** Each new passkey brings one: 128 random bits from the Worker, shown once. The database
  keeps only its hash (SHA-2, 256 bits); a random code of that length needs no slow one. One code is valid at a time, the newest.
  The app asks the Owner to type the new code back, and only then does it replace the old one; the screen says "The code you
  had before no longer works". Until a first code is typed back, every screen says that there is none.
- **Copy and Download** (31 Dec 2026; the Owner: "remove the write it on paper, let users be able to copy, download"). Beside the code stand both
  buttons, and what is safe about them stands there too. The danger is less a lost phone than the email account: the sign-in code goes there, and phones often
  copy files and notes to the same account. So the words say: a password manager or paper, not email, not notes, not the account the email is in.
  - Only a tap copies or saves. The code goes into no storage, address, log or request of ours. The file is made on the device, holds "Recovery code" and the code, and
    names neither Pentad nor an address, in it or in its name.
  - Typing or pasting it back stays, and before that the code is not in force. Once it is, the app writes something empty over what it had copied; a
    phone may keep its clipboard's history all the same, and the screen says so.
  - What makes up for a copy in the wrong hands stays as it was: the sign-in is needed too, a reset takes 24 hours, every device is told, and Cancel needs nothing.
- With a proof the Owner can ask for a new code at any time, for example when the old one is lost.
- **Notices.** Every passkey added or removed, every new code, and every step of a reset sends a notification, whatever the
  notification settings say, to every device that ever subscribed and that the push service still reaches, until the event is 7 days old. For those 7 days a line on
  Agents says so, without a tap, and cannot be dismissed. Besides, it pops up once on each device, over whatever screen is open: the newest of each kind has a turn of
  its own, with a line that counts 8 seconds down and rests while a finger is on it, while something lies over it and while the app is put away. Two have no line and
  wait until they are touched, as they are what a stranger's hand would leave behind: a passkey that was added, and a new recovery code. Until 31 Dec 2026 the
  line stood on every screen (the Owner: "let top notification just pop"). What needs a hand never goes by itself: a running reset with its Cancel, "You have no recovery
  code", and that the passkeys could not be checked stay on every screen. The notice holds no figures and never the code. Removing a push
  subscription is itself told to the other devices.

## 3. A lost or a new phone

1. **A new phone of the same make.** Google and Apple copy passkeys to a new phone signed in to the same account, after
   their own checks. Often nothing is needed. It also means that the Google or Apple account must be well protected.
2. **Another device with a passkey.** Sign in there, remove the phone's passkey, add the new phone's.
3. **None left: the reset.** It needs the sign-in, the recovery code and a day:
   - the signed-in Owner types the recovery code. The Worker compares hashes and writes "reset asked";
   - 24 hours later, and for 24 hours, he can make one passkey, and types the code again to do it. Then the door is shut;
   - all that time every screen says that a reset is running, with a Cancel button that needs no passkey and no code. A
     second start does not move the time;
   - passkeys that exist go on working during a reset, for Confirm and for everything else, until they are removed. So a
     reset that the Owner did not start stops nothing;
   - a reset counts only while the code it was started with is in force. Once a newer one has been typed back, it makes no passkey,
     cancelled or not;
   - the code is used up when the new passkey is made, and not before: after a cancelled reset, or one that ran out, the
     same code starts the next. The new passkey brings a new code.
4. **A wrong code shuts nothing.** 128 random bits cannot be guessed, so there is no limit on tries and the right code always
   works. Wrong tries are counted, and the first of each day sends a notice.
5. **No device and no code: the repair by hand.** The Owner, signed in to Cloudflare, puts the hash of a new code into the
   database, with the generation now in force (`docs/80-runbook.md`). Nobody else does it and no script offers it. The reset then runs as above, with its 24
   hours and its notices.

The recovery code is never enough by itself, and neither is the sign-in. There is no emailed link, no question to answer
and no workflow on GitHub for any of this. While the Owner waits, stops stay in place, Stop works, and he can sell in
Alpaca's own app.

After a theft the runbook comes first: securing the email and ending the sessions shuts the thief out within the 24 hours.
Then the Owner removes the phone's passkey and every other one he did not make, cancels any reset he did not start, and
makes a new recovery code, so that only the newest one counts.

The price of this: somebody who can only read the email cannot trade, but can remove the passkeys and cancel each reset,
and so keep the Owner from ordering. That is the safe side. The way out is the runbook's order: secure the email, end the
sessions, then start the reset. Meanwhile Alpaca's own app still sells.

## 4. The address

A passkey belongs to one exact host name. `workers.dev` is a shared domain, so that is the whole name of the Worker, never
a part of it. Each passkey is stored with its host, and the Worker compares it with the address it was called on. Preview
has its own host, database and passkeys. If the address changes, every passkey stops working and only the reset
helps. Production's address is `pentad.vitalos.co.uk` (Q-008, 29 Dec 2026), and Cloudflare's own is switched off before the first
passkey can be made. A move to another address later means the reset, planned for that day.

## 5. What is stored, and with what code

- Stored, insert-only: the passkey's id, its public key, host, a name such as "Phone" and the date; the challenges; each use
  with its counter; each adding, removal, reset and cancel; and the recovery code's hash, never the code. The
  public key is useless to a thief.
- **WebCrypto alone, no library.** Only ES256 is offered and accepted. With one algorithm and no attestation the checks
  are the list above, a fixed 77-byte key and one signature. The usual library brings ten direct dependencies, for formats
  we refuse, into the Worker that holds the broker's keys. A trial with Chromium's virtual passkey passed: 50 of 50
  signatures were right and a changed one was refused.
- The code is one pure file in `packages/core` with its own tests. Anything not exactly in the expected form is refused.

## 6. What works without a passkey

| Always | Only with the proof |
| --- | --- |
| Stop all trading, skip, cancel an order that is not a protective stop, approve (it sends nothing) | confirm a buy |
| remove a passkey, start a reset with the recovery code, cancel a reset | confirm a sale |
| all screens, alerts and pins; the stops that Pentad places itself | add another passkey |
| | a new recovery code without a new passkey |
| | resume trading after a stop |

The rule behind it: what makes things safer never waits for a passkey. Cancelling a protective stop makes nothing safer, so
the cancel route refuses it, with or without a passkey. Only Pentad's own steps replace or cancel one (RSK-033, or before
a sale). Resuming makes trading possible again, so it does wait for one. With no passkey left, a stopped Pentad stays
stopped until the reset is through.

## 7. The sign-in

The emailed code stays, once a day at most. Two things last 24 hours each: Cloudflare's own session and the token for
Pentad. Cloudflare signs a new token without a code while its session lasts, so up to 48 hours can pass between two codes.
Confirm refuses a token older than 24 hours, as an extra limit. A young token proves no recent sign-in, and nothing treats
it as one: the passkey is the proof. SEC-010 now says this.

## 8. Before Alpaca is connected

The Owner has, and says so once in a needs-you reply, without any detail:

- two-step sign-in, by an app or a security key and not by text message or email, on GitHub, on Cloudflare and on the email
  account that receives the sign-in code;
- the recovery codes of GitHub and of the email account on paper, one of each tried;
- two passkeys on two devices, and Pentad's recovery code where neither device nor the email account is needed to read it.

## Tests that must exist before a broker is connected

- each check in section 1 made wrong, one at a time: nothing is sent, and no order row exists;
- Resume without a proof, with an order's proof, with a used one, and for a stop that is no longer the newest: trading stays stopped;
- one proof used twice, also at the same moment; a proof for another proposal, other figures, paper for live, the other host;
- a proof with the "user verified" flag off;
- the answer is lost: a repeat finds the order and needs no proof; sending again needs a new one;
- a second passkey without a proof; a first one when there has ever been one; a reset at 23:59, at 24:00 and after 48 hours;
- every passkey removed, then an attempt at a "first" one: refused;
- the object in R2: missing, unreadable, or with another generation, lower or higher: no passkey and no code counts, nothing is
  made, sent or resumed, and Stop works; two first passkeys at the same moment: one is made; an older copy of the database
  put back after the generation was raised: nothing in it counts;
- a reset without the code, with a wrong one, with a replaced one and with a used one; the new passkey without the code; a
  hundred wrong codes and then the right one, which works; the same code after a cancelled reset, which works; a new code
  never typed back, after which the old one still works; Confirm with an old passkey while a reset runs;
- the code is in no log, no notification and no database row; a notice goes to every device ever subscribed with
  notifications turned off;
- Stop, skip, cancel, removing a passkey and cancelling a reset, all with no passkey at all; cancelling a protective stop is refused;
- the Worker dies after the proof is used up: nothing is sent by itself, and sending again needs a new proof;
- a sale confirmed at night leaves once at the opening, without a new proof; not when a check fails by then, after Stop, or
  after a cancel; and never after the close of that first session;
- in a browser with a virtual passkey: approve, confirm and add; and once by hand on the Owner's own phone.

**Consequences.** Someone who only reads the Owner's email can look, but cannot trade. Each order costs the Owner one touch.
Losing every device costs a day without orders through Pentad, and the
recovery code is worth keeping apart from the phone.
