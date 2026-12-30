#!/usr/bin/env bash
# Deploys one environment and proves it: Access first, then migrations, then code (FND-003), then that nothing answers
# without a sign-in and that it is healthy. Any step that fails stops the rest.
#   scripts/cloudflare/deploy.sh preview|production
set -euo pipefail
TARGET="${1:?usage: deploy.sh preview|production}"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
OVERTAKEN=0
node scripts/cloudflare/prepare_deploy.mjs "$TARGET" || OVERTAKEN=$?
if [ "$OVERTAKEN" = 75 ]; then echo "overtaken=true" >> "${GITHUB_OUTPUT:-/dev/null}"; exit 0; fi # main has moved on, and nothing was touched
[ "$OVERTAKEN" = 0 ] || exit "$OVERTAKEN"
wrangler() { (cd services/worker && node ../../scripts/cloudflare/wrangler.mjs "$@" --config wrangler.deploy.json --env "$TARGET"); }
wrangler d1 migrations apply DB --remote
if [ "$TARGET" = preview ]; then
  node packages/db/seed.mjs preview > services/worker/seed.sql
  wrangler d1 execute DB --remote --yes --file seed.sql
fi
# What Wrangler says it made, so that the look every hour knows it again (scripts/cloudflare/live.mjs).
SAID="$(mktemp)"
BEGAN="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
# Three times at most: Cloudflare can refuse this token a Workflow it lets through a moment later. The same code twice does no harm.
for TRY in 1 2 3; do
  STATUS=0
  # Without the flag Wrangler looks up every bound resource, which needs more rights, and makes any it does not find.
  WRANGLER_OUTPUT_FILE_PATH="$SAID" wrangler deploy --no-experimental-provision || STATUS=$?
  [ "$STATUS" != 0 ] && [ "$TRY" != 3 ] || break
  sleep "${PAUSE:-15}"
done
# After more than one try, or none that went through, the versions of the others are put on record too.
MORE=()
[ "$STATUS" = 0 ] && [ "$TRY" = 1 ] || MORE=("$BEGAN" "$STATUS")
node scripts/cloudflare/wrote_down.mjs "$TARGET" "$SAID" "${MORE[@]}" || { WROTE=$?; [ "$STATUS" != 0 ] || STATUS=$WROTE; }
# Wrangler can fail after the code is up, over a timer or a Workflow. So whatever came of it, the sign-in is looked at from outside.
[ "$STATUS" = 0 ] || echo "The deploy did not finish ($STATUS). New code may be up all the same, so the sign-in is looked at before this stops:"
node scripts/gate_access.mjs "$TARGET"
[ "$STATUS" = 0 ] || exit "$STATUS"
node scripts/gate_health.mjs "$TARGET"
# Last, so that it keeps no other look from being made.
node scripts/cloudflare/gate_limit.mjs "$TARGET"
