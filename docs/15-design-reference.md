# Design reference

The design lives in `design/`. This page is the pointer from the specs, and the short version of the rules.

- **Source of truth:** the Owner's 20 screens in `design/mockups/` (ADR-010).
- **Tokens:** `design/tokens.json` (colours, type, radii, sizes), measured from the mockup. Near-black background, one
  lime accent, mint for gains and passes, coral for losses and blocks, amber for waiting, purple, cyan and amber for the
  three checks. Montserrat for headings, Figtree for everything else.
- **Working copy:** `design/reference/` is all 20 screens in HTML and CSS, built from the tokens and
  `packages/shared/fixtures/demo.json`. Open `design/reference/index.html` to see each beside its mockup.
- **Per-screen specs:** `design/screens/` (blocks, data, exact copy, taps, states, acceptance).
- **Tap map:** `design/navigation.md`, from the 205 link areas in the Owner's PDF.
- **Components:** `design/components.md`. **Wording the mockup does not show:** `design/states.md`.
- **Measure:** `scripts/design_check.mjs` compares text positions with `design/mockups/measurements/anchors.json`
  (443 anchors, 6 px). The reference passes all of them; the app must pass 95% in demo mode (Phase 6 gate).

What the live app changes on purpose (real counts instead of "5 of 5", "news" instead of "X" while X is off, no "Sample
data" label, real names instead of the invented tickers) is listed in `design/README.md`.
