#!/usr/bin/env bash
# Creates or updates the branch ruleset on GitHub from .github/rulesets/main.json.
# Needs the gh CLI, signed in as a repository admin. Run from the repository root.
#
#   scripts/apply-ruleset.sh [owner/repo]
set -euo pipefail

ruleset_file=".github/rulesets/main.json"
ruleset_name="Protect main"

repo="${1:-$(gh repo view --json nameWithOwner --jq .nameWithOwner)}"

# The listing includes organization rulesets unless told otherwise. Only this repository's own
# ruleset may be updated here.
existing_id="$(
    gh api "repos/${repo}/rulesets?includes_parents=false" --paginate \
        --jq ".[] | select(.name == \"${ruleset_name}\" and .source_type == \"Repository\") | .id"
)"

case "${existing_id}" in
*$'\n'*)
    echo "More than one repository ruleset is named \"${ruleset_name}\" on ${repo}; remove the extras first" >&2
    exit 1
    ;;
esac

if [ -n "${existing_id}" ]; then
    gh api --method PUT "repos/${repo}/rulesets/${existing_id}" --input "${ruleset_file}" >/dev/null
    echo "Updated ruleset \"${ruleset_name}\" (${existing_id}) on ${repo}"
else
    gh api --method POST "repos/${repo}/rulesets" --input "${ruleset_file}" >/dev/null
    echo "Created ruleset \"${ruleset_name}\" on ${repo}"
fi
