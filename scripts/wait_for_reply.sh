#!/usr/bin/env bash
# Wait for the Owner's reply on one needs-you issue, then print it. Use only when everything else is blocked.
#   scripts/wait_for_reply.sh <issue number>
# A reply that holds a secret is a leak: see CLAUDE.md section 2, step 7, before anything else.
set -euo pipefail
NUM="${1:?usage: wait_for_reply.sh <issue number>}"
HERE="$(dirname "${BASH_SOURCE[0]}")"
REPO="$("$HERE/repo_name.sh")"
who="$(gh api "repos/$REPO/issues/$NUM" -q .author_association)"
case "$who" in OWNER | MEMBER | COLLABORATOR) ;; *) echo "#$NUM was not opened by an owner, member or collaborator" >&2; exit 2 ;; esac
while true; do
  replies="$("$HERE/replies.sh" "$NUM")"
  reply="$(jq -r 'first // empty | "\(.id)\t\(.login)\t\(.created_at)"' <<<"$replies")"
  if [ -n "$reply" ]; then
    echo "reply on #$NUM: comment id, author, time: $reply"
    echo "read it with: gh api repos/$REPO/issues/comments/$(cut -f1 <<<"$reply") -q .body"
    exit 0
  fi
  sleep 180
done
