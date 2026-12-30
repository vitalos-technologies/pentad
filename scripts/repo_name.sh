#!/usr/bin/env bash
# Prints owner/name: GITHUB_REPOSITORY when it is set, otherwise read from the git remote. `gh repo view` would do, but
# it uses GraphQL, which cloud sessions refuse with a 403.
set -euo pipefail
if [ -n "${GITHUB_REPOSITORY:-}" ]; then echo "$GITHUB_REPOSITORY"; exit 0; fi
url="$(git -C "$(dirname "${BASH_SOURCE[0]}")" remote get-url origin)"
url="${url%/}"
name="$(sed -E 's#^.*[/:]([^/:]+/[^/:]+)$#\1#; s#\.git$##' <<<"$url")"
[[ "$name" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "cannot read owner/name from the git remote" >&2; exit 1; }
echo "$name"
