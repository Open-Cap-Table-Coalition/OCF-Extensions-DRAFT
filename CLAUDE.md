# OCF Extensions registry

This repository is the registry of Open Cap Format extensions defined by
[OCIP-0001](./OCIP/proposals/0001-ocf-extension-architecture.md): coalition profiles (`ocf.*`) and
vendor extensions (`com.<vendor>.*`). It holds the canonical copy of OCIP-0001, the registry data,
and the checks that gate it.

OCIP-0001 is the source of truth for what the registry means. The copy in the
Technical-Working-Group repository is out of date; do not rely on it. `README.md`,
`CONTRIBUTING.md`, and `CHECKLIST.md` describe how this repository applies OCIP-0001. Read them
before changing a rule.

## Layout

- `OCIP/proposals/0001-ocf-extension-architecture.md`: OCIP-0001, the normative architecture and
  validator rules.
- `registry.json`: the registry index. One row per `(id, version)`.
- `registry.schema.json`: the shape of `registry.json`.
- `profiles/<id>/<version>/schema.json`: the JSON Schema for each row, coalition and vendor alike.
- `specs/<id>.md`: the human-readable spec for an extension.
- `conformance-fixtures/<id>/`: fixture packages for an extension (`base/`, a profile overlay,
  `compatible/`, `invalid/`).
- `lib/registry-index.mjs`: registry schema validation and invariants.
- `lib/registry-history.mjs`: rules about how the registry may change between commits.
- `lib/run-extension-conformance.mjs`, `lib/conformance-fixture-harness.mjs`: the fixture runner.
- `tests/`: Jest tests. `npm test` is the check CI requires.
- `.github/rulesets/main.json`: the branch ruleset. `scripts/apply-ruleset.sh` pushes it to
  GitHub.

## Commands

```sh
npm ci
npm test                                                      # everything CI runs on push
npm run validate:registry                                     # registry and fixture checks only
node lib/run-registry-history-check.mjs --base origin/main    # what CI adds on a pull request
```

Run `npm test` and the history check before saying a change is ready.

## Rules for registry content

- Follow `CHECKLIST.md` for every row added or updated.
- Never remove a row, and never reuse an `(id, version)`.
- Never edit a merged row's schema file, `schema` path, `requires_ocf`, `min_ocf_version`, or
  `requires_profiles`. This holds for `draft` rows too. Add a new version instead.
- Status only moves forward: `draft` → `review` → `accepted` → `deprecated` → `superseded`.
  `draft` and `review` may move to `rejected`, and nothing leaves `rejected`.
- Do not set a coalition profile's status to `accepted`, `deprecated`, `superseded`, or `rejected`
  unless the user points to the Technical Working Group decision. Status records a governance
  outcome.
- An extension must not be the only record of a change to holdings, quantities, authorized
  amounts, or ownership (OCIP-0001 §5). CI cannot check this. If a schema looks like it carries
  such an event, say so instead of registering it.

## Rules for the gate

- Write the failing test in `tests/` before changing a check in `lib/`.
- Keep gate changes (`lib/`, `tests/`, `.github/`, `registry.schema.json`) out of pull requests
  that add or change registry content.
- The CI job name `test` is the required status check in the ruleset. Rename both together.
- Do not weaken the ruleset, `CODEOWNERS`, or a check to get a change through. Stop and ask.
- Do not run `scripts/apply-ruleset.sh` unless asked. It changes live repository settings.

## Workflow

All changes go through a pull request from a branch. Do not commit to `main`. Fetch before
starting work: other contributors merge here, and open pull requests may depend on the current
layout.

A change to OCIP-0001 goes in its own pull request, separate from registry content and from gate
changes.
