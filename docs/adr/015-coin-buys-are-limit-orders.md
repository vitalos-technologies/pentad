# ADR-015: Coin buys are limit orders

Status: accepted, 29 Dec 2026 (the Owner's answer to Q-012).

**Context.** The mockup shows "Market" on a coin buy. Coins trade all day and night, so the price can move between the
Owner's approval and the fill. A market order would then cost more than the maximum he was shown, and a fill above the
maximum turns the kill switch on (RSK-022).

**Decision.** A coin buy is a limit order, good till cancelled. Its limit is the reference price plus 1%
(`COIN_LIMIT_BUFFER_BPS`), rounded to the coin's own price step. Quantity and maximum cost are worked out from the limit,
as for shares. A coin buy that has not filled is cancelled when the next evening run publishes (BRK-015). Sells stay
market orders, because getting out matters more than the price.

**Consequences.** No buy can cost more than the Owner approved. A coin that rises more than 1% may not fill; it is then
recorded as "not filled" and graded like any call. The coin order screen says "Limit" where the mockup says "Market".
Share buys keep their 0.35% buffer.
