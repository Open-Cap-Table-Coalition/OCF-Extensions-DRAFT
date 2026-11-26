#!/usr/bin/env bash
# Creates or updates the branch ruleset on GitHub from .github/rulesets/main.json.
# Needs the gh CLI, signed in as a repository admin. Run from the repository root.
#
#   scripts/apply-ruleset.sh [owner/repo]
set -euo pipefail

ruleset_file=".github/rulesets/main.json"
ruleset_name="Protect main"

repo="${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"

existing_id="$(
    gh api "repos/${repo}/rulesets" --paginate \
        --jq ".[] | select(.name == \"${ruleset_name}\") | .id"
)"

if [ -n "${existing_id}" ]; then
    gh api --method PUT "repos/${repo}/rulesets/${existing_id}" --input "${ruleset_file}" >/dev/null
    echo "Updated ruleset \"${ruleset_name}\" (${existing_id}) on ${repo}"
else
    gh api --method POST "repos/${repo}/rulesets" --input "${ruleset_file}" >/dev/null
    echo "Created ruleset \"${ruleset_name}\" on ${repo}"
fi
