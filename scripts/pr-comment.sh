#!/usr/bin/env bash
# Keeps one PR comment per marker up to date (used by ci.yml).
#   bash scripts/pr-comment.sh '<!-- marker -->' body.md
# Needs GH_TOKEN, GITHUB_REPOSITORY and PR (the number). The body must start with the marker.
set -euo pipefail
marker=$1
body=$2

id=$(gh api --paginate "repos/$GITHUB_REPOSITORY/issues/$PR/comments" \
  --jq ".[] | select(.user.login == \"github-actions[bot]\" and (.body | startswith(\"$marker\"))) | .id" | sed -n 1p)
if [ -n "$id" ]; then
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/issues/comments/$id" -F body=@"$body" > /dev/null
  echo "Updated comment $id"
else
  gh api -X POST "repos/$GITHUB_REPOSITORY/issues/$PR/comments" -F body=@"$body" > /dev/null
  echo "Posted comment"
fi
