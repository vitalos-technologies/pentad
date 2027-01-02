# ADR-025: A menu button, and screens that stay current by themselves

Status: accepted, 30 Dec 2026, by the Owner, who sent a brief for it and said to build it; it reached the build passed on from another
session. It changes nothing about what Pentad may trade, spend or decide: live data, the broker, the limits, the approval of each order and
the gates stay as they are. It changes no rule, prompt, model, limit or data source, so it starts no new segment of a trial (ADR-009).

**Context.** The Menu opens from the wordmark only, which nobody can guess. A screen that stays open shows what was true when it was opened:
it is read again when it is entered, when the app comes back to the front, and after a tap that changes something. And there is no place
that says what happened since the last look, although every fact for it is in the journal.

**Decision.** This goes before ADR-010 where the two differ, and only there: the header of the four tab screens; one block on Today; the
time beside a price; two lines a screen can show ("This has changed", and since when it isn't current); the list beside the content on a wide
screen; and one new screen, Activity, which has no mockup. Everything else stays as drawn, and on sample data nothing but the header,
the times and the block on Today looks different.

1. **Menu.** The four tab screens get a menu button in front of the wordmark. It opens a drawer with the same list as the Menu screen, and a
   search. The wordmark opens Today, no longer Menu. `/menu` stays, for the back link, for bookmarks and in case the drawer fails.
2. **Times.** Every price on a screen says from when it is.
3. **Current by itself.** One timer for the whole app asks one small question, `GET /api/now`, which reads our database and no provider. A
   screen is read again only when that answer changed. Prices are asked for more often only where they move: shares once a minute while New
   York trades and once after its close, coins every five minutes. Asked for all day, a page left open would use up the app's share of Alpaca's calls before New York opens.
4. **Activity.** One list of what happened, at `/activity`, from the records that are there already, and on Today at most three lines of what
   is new since the last visit.
5. **What the timer must never do.** Count as the Owner having looked: a safety notice repeats until the Owner opens the app (ALR-009), and a
   tab left open would silence it. So a visit is what a person does, and everything else is none unless it says so. Change what a button is
   about while the finger is on its way. Send anything, or send it again. Put an older answer over a newer one. Fail in silence: who trusts a
   screen to be current has to be told when it is not.

**Not decided, not built:** a stream to the phone. Orders are asked for once a minute, so a stream would show the same answer a few seconds
sooner. No screen says "live prices", "instant" or "real time".

**Alternatives.** Leaving the wordmark as the way to the menu as well: one tap target with two meanings on the same row. A timer in each
screen: the same question asked several times over.

**Way back.** One switch turns the timer off (`SCREEN_REFRESH=off`); the Menu screen works without the drawer; the last version can be put back.
