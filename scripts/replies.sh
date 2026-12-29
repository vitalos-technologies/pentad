#!/usr/bin/env bash
# Prints, as a JSON array, the replies on one issue that nobody has dealt with: comments by trusted people that are newer
# than the agent's last marked comment. Used by inbox.sh and wait_for_reply.sh.
#   scripts/replies.sh <issue number>
# Anyone can comment here (ADR-013), so a marker counts only when a trusted person's account wrote it: a stranger's
# copy of it must not hide a reply. Trusted: the logins in INBOX_OWNERS when set, or owners, members and collaborators.
# Sessions write from the Owner's own account, through a GitHub app: what came through one is never his reply.
# Any failure to read GitHub is an error, never "no replies".
set -euo pipefail
NUM="${1:?usage: replies.sh <issue number>}"
REPO="$("$(dirname "${BASH_SOURCE[0]}")/repo_name.sh")"
all='[]'
for ((page = 1; ; page++)); do
  part="$(gh api "repos/$REPO/issues/$NUM/comments?per_page=100&page=$page")"
  count="$(jq -e 'if type == "array" then length else error("not a list") end' <<<"$part" || [ $? = 1 ])"
  all="$(jq -s 'add' <(echo "$all") <(echo "$part"))"
  [ "$count" = 100 ] || break
done
jq --arg m '<!-- pentad-agent -->' --arg owners "${INBOX_OWNERS:-}" '
  def member: .author_association | IN("OWNER", "MEMBER", "COLLABORATOR");
  def person: .user.type != "Bot" and .performed_via_github_app == null and (if $owners != "" then .user.login as $l | any($owners | split(" ")[]; . == $l) else member end);
  def marked: .body | contains($m);
  ([.[] | select(marked and (member or person)) | .created_at] | max // "") as $since
  | [.[] | select(person and (marked | not) and .created_at > $since) | { id, login: .user.login, created_at }]' <<<"$all"
