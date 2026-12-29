#!/usr/bin/env bash
# Deploys one environment and proves it: Access first, then migrations, then code (FND-003), then that nothing answers
# without a sign-in and that it is healthy. Any step that fails stops the rest.
#   scripts/cloudflare/deploy.sh preview|production
set -euo pipefail
TARGET="${1:?usage: deploy.sh preview|production}"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
node scripts/cloudflare/prepare_deploy.mjs "$TARGET"
wrangler() { (cd services/worker && node ../../scripts/cloudflare/wrangler.mjs "$@" --config wrangler.deploy.json --env "$TARGET"); }
wrangler d1 migrations apply DB --remote
if [ "$TARGET" = preview ]; then
  node packages/db/seed.mjs preview > services/worker/seed.sql
  wrangler d1 execute DB --remote --yes --file seed.sql
fi
# Without the flag Wrangler looks up every bound resource, which needs more rights, and makes any it does not find.
wrangler deploy --no-experimental-provision
node scripts/gate_access.mjs "$TARGET"
node scripts/gate_health.mjs "$TARGET"
