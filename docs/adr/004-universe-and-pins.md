# ADR-004: Universe of all major names; "Your five" is a pin list

Status: accepted, 29 Dec 2026.

**Context.** The podcast idea was five agents on one watchlist of five. The Owner then said "Let's cover all the major
companies and stocks and cryptos", asked to "add more global companies too", and confirmed after seeing his own mockup:
"we are expanding the list to all the major stocks and crypto". The mockup still shows "Your five", "5 of 5 slots in
use" and Discover.

**Decision.** Two separate things. The **universe** is every major name (100 US, 30 US-listed global, 20 coins by
default): all are researched every day, and a proposal can come from any of them. The **watchlist** is up to five names
pinned to the Today screen; it changes what is shown first and nothing else. Discover lists the whole universe.

**Consequences.** The mockup's screens stay as drawn; counts such as "5 of 5 researched" become real counts ("150 of
150"). Cost stays small because code does the wide work and the AI reads short fact sheets, with carry-forward on quiet
names. Global companies listed only abroad are out because Alpaca cannot trade them.

**Amendment, 2 Jan 2027.** The Owner found no way to add more to the watchlist, and no star that says what is on it. The
watchlist takes up to 50 now. Its first five stay the pinned names, with everything this decision and ADR-023 say of them.
The others are followed: they stand on Watchlist and Today, count as the Owner's own on News, Calendar and in alerts, and
live in a table of their own that no code of the evening's run reads. So the ten practice evenings are the same with them
as without.
