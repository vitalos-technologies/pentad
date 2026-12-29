#!/usr/bin/env bash
# Wait for the Owner's reply on one needs-you issue, then print it. Use only when everything else is blocked.
#   scripts/wait_for_reply.sh <issue number>
# A reply that holds a secret must be stored and its comment deleted before anything else (CLAUDE.md section 2, step 7).
set -euo pipefail
NUM="${1:?usage: wait_for_reply.sh <issue number>}"
MARK='<!-- pentad-agent -->'
REPO="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
while true; do
  comments="$(gh api "repos/$REPO/issues/$NUM/comments" --paginate)"
  since="$(jq -r --arg m "$MARK" '[.[] | select(.body | contains($m))] | last | .created_at // ""' <<<"$comments")"
  reply="$(jq -r --arg m "$MARK" --arg since "$since" '
    [.[] | select((.body | contains($m)) | not) | select(.created_at > $since) | select(.user.type != "Bot")
      | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR"))] | first // empty | "\(.id)\t\(.user.login)\t\(.created_at)"' <<<"$comments")"
  if [ -n "$reply" ]; then
    echo "reply on #$NUM: comment id, author, time: $reply"
    echo "read it with: gh api repos/$REPO/issues/comments/$(cut -f1 <<<"$reply") -q .body"
    exit 0
  fi
  sleep 180
done
