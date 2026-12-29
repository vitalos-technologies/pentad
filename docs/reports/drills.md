# The drills

What OPS-030 asks for: each drill, what it does, how to run it, and what came of it. A drill that is code runs again with every change to
the Worker, in Cloudflare's own test runtime, on invented data and with a pretend broker. Preview can't show the same today: it runs on
sample data, where no evening's run starts and the switch stores nothing.

| Drill | What happens in it | Run it with | Result |
| --- | --- | --- | --- |
| Kill switch (RSK-024) | A holding with its stop, a buy open at the broker and a proposal that waits. The Owner taps Stop. A minute later the buy is cancelled, the proposal has expired and only the stop is left; a new buy and a new sale are both refused. Resume without the passkey is refused, with it trading goes on: the same kind of buy goes out once, and the stop is the one it was all along | `pnpm run gate:drill-kill-switch` | passes, 29 Dec 2026 |
| Missed run | The evening's run never starts, or Cloudflare refuses it, in winter and in summer. The phone has to ring within 30 minutes | `make gate PHASE=8`, which gives the limit | passes, 29 Dec 2026: after 10 minutes, and at once when refused |
| A provider is down, each in turn | Alpaca, Finnhub, SEC and CoinGecko each answer nothing but errors for a whole evening, and so does the model. The run goes on, says what is missing and ends as degraded | `pnpm run gate:provider-down` | passes, 29 Dec 2026 |
| Restore, every table | An export with a row in every table the migrations make is built up again, rows and guards | `node --test scripts/test/restore_export.test.mjs`, in CI at every change | passes, 29 Dec 2026 |
| Restore, the real file | The newest export is built up again, compared and used | by hand: `docs/reports/restore-drill.md` | **waiting: not run yet** |
| The version before, put back (OPS-012) | One command on preview, for real: the commit before is live again, the sign-in and the health are checked, the hourly look knows the version, and a second time is refused | `gh workflow run rollback.yml -f target=preview` | passes, 29 Dec 2026: back in 15 seconds, on a database that already had a newer migration (run 52595789359); "ours" (52596143264); the second refused (52596146658) |

To see that they can fail, the code was broken on purpose and put back: a watchdog that says nothing; and for the switch, cancels that never
leave, proposals that stay, a check that lets orders through, a stop that is cancelled too, and a switch that stays on after Resume.
The drill failed each time.

- **FRED** is in no drill: nothing asks it yet.
- **What no drill here shows:** how the real Alpaca behaves when many orders are cancelled at once, and a push arriving on a real phone. Both
  need Alpaca's paper account and live data.
