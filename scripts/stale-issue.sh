#!/usr/bin/env bash
# Keep one GitHub issue that lists the stale sources: open it when there are some, update it when
# the list changes, close it when there are none.
# Usage: stale-issue.sh <report.md>   (a missing or empty file means everything is current)
set -euo pipefail

report="${1:?usage: stale-issue.sh <report.md>}"
title="Price sources that need a look"

# Only the workflow's own issue: anyone can open one with the same title.
number="$(gh issue list --state open --app github-actions --limit 100 --json number,title \
  --jq "[.[] | select(.title == \"$title\")][0].number // empty")"

if [[ ! -s "$report" ]]; then
  if [[ -n "$number" ]]; then
    gh issue close "$number" --comment "All sources are current again."
  fi
elif [[ -z "$number" ]]; then
  gh issue create --title "$title" --body-file "$report"
elif [[ "$(gh issue view "$number" --json body --jq .body)" != "$(cat "$report")" ]]; then
  gh issue edit "$number" --body-file "$report"
fi
