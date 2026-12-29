#!/usr/bin/env bash
# Needs-you inbox (CLAUDE.md section 2, step 7). Lists open `needs-you` issues and every pending Owner reply: a comment
# from a trusted author that is newer than the agent's last marked comment on that issue. Stateless, so a lost check
# cannot swallow a reply.
#   scripts/inbox.sh            list once; exit 0 if nothing is pending, 10 if something is
#   scripts/inbox.sh --wait     poll every 3 minutes and exit as soon as anything is pending
# Agent comments carry the marker <!-- pentad-agent --> (the agent and the Owner may share a GitHub login).
# Trusted authors: the logins in INBOX_OWNERS (space separated) when set; otherwise owners, members and collaborators.
set -euo pipefail
MARK='<!-- pentad-agent -->'
REPO="${GITHUB_REPOSITORY:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"

check() {
  local pending=0
  while read -r num title; do
    [ -n "$num" ] || continue
    local comments last_agent
    comments="$(gh api "repos/$REPO/issues/$num/comments" --paginate)"
    last_agent="$(jq -r --arg m "$MARK" '[.[] | select(.body | contains($m))] | last | .created_at // ""' <<<"$comments")"
    local replies
    replies="$(jq -r --arg m "$MARK" --arg since "$last_agent" --arg owners "${INBOX_OWNERS:-}" '
      [.[] | select((.body | contains($m)) | not) | select(.created_at > $since) | select(.user.type != "Bot")
        | select(if $owners != "" then (.user.login as $l | ($owners | split(" ") | index($l)) != null)
                 else (.author_association | IN("OWNER","MEMBER","COLLABORATOR")) end)] | length' <<<"$comments")"
    if [ "$replies" -gt 0 ]; then
      echo "PENDING  #$num  $title  ($replies new repl$([ "$replies" = 1 ] && echo y || echo ies))"
      pending=1
    else
      echo "waiting  #$num  $title"
    fi
  done < <(gh api "repos/$REPO/issues?labels=needs-you&state=open&per_page=100" -q '.[] | "\(.number) \(.title)"')
  return $pending
}

if [ "${1:-}" = "--wait" ]; then
  until ! check; do sleep 180; done
  exit 10
fi
check && exit 0 || exit 10
