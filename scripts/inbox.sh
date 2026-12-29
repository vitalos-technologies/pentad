#!/usr/bin/env bash
# Needs-you inbox (CLAUDE.md section 2, step 7). Lists open `needs-you` issues and every pending Owner reply (what counts
# as one: scripts/replies.sh). Stateless, so a lost check cannot swallow a reply.
#   scripts/inbox.sh            list once; exit 0 if nothing is pending, 10 if something is, anything else is a failure
#   scripts/inbox.sh --wait     poll every 3 minutes and exit as soon as anything is pending
# Agent comments carry the marker <!-- pentad-agent --> (the agent and the Owner may share a GitHub login).
set -euo pipefail
HERE="$(dirname "${BASH_SOURCE[0]}")"
REPO="$("$HERE/repo_name.sh")"

while true; do
  pending=0
  # Assigned first and looped over after: a failure inside a loop's own input would go unseen.
  issues="$(gh api "repos/$REPO/issues?labels=needs-you&state=open&per_page=100")"
  # Anyone can open an issue here, so one counts only when a trusted person opened it.
  rows="$(jq -r '.[] | select(.author_association | IN("OWNER", "MEMBER", "COLLABORATOR")) | "\(.number) \(.title)"' <<<"$issues")"
  while read -r num title; do
    [ -n "$num" ] || continue
    replies="$("$HERE/replies.sh" "$num" </dev/null)"
    count="$(jq length <<<"$replies")"
    if [ "$count" -gt 0 ]; then
      echo "PENDING  #$num  $title  ($count new)"
      pending=1
    else
      echo "waiting  #$num  $title"
    fi
  done <<<"$rows"
  [ "$pending" = 0 ] || exit 10
  [ "${1:-}" = "--wait" ] || exit 0
  sleep 180
done
