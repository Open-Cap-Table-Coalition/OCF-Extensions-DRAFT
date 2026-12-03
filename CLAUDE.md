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

## Upstream OCF

An extension is only meaningful together with the OCF release it extends. The checks in this
repository validate an extension against its own schema and a pinned OCF tree. They do not tell you
whether the extension and OCF make sense as one format. That is your job, and it starts with reading
upstream.

Upstream is [Open-Cap-Format-OCF](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF):

- `schema/`: the core objects, types, enums, and files that an extension refers to.
- `packages/cli`: the `ocf` command. `ocf validate --include-extensions` checks a package's declared
  extensions against this registry. Its `README.md` states what it checks.
- `docs/explainers/DesignPatterns.md`: how OCF schemas declare object types, compose, and version.
- `samples/` and `docs/schema_markdown/`: the example package and the generated schema docs.

Before you add or change an extension's schema, spec, or fixtures, and before you review one:

- Read the upstream schema for every core object, type, and enum the extension references,
  annotates, or sits beside. Read the neighbors too: an extension about transfers needs the other
  transfer and cancellation transactions, not just the one it points at.
- Read how the CLI validates extensions: `packages/cli/README.md` and the code under
  `packages/cli/lib/` it describes.
- Read them at upstream `main` and at the commit in `vendor/ocf-schema-pin.json`. Check the open
  upstream pull requests that touch the manifest schema or `packages/cli`, because extension support
  is still landing there.
- Read the current files, from a checkout or with `gh`. Do not work from memory of OCF.

Then confirm the extension and OCF hold together, considered as a whole:

- Every `$ref` to an OCF type names a `$id` that exists at the pinned commit and in every release
  that `requires_ocf` admits.
- Every typed reference names a real `object_type`, spelled as upstream spells it, and the fixtures'
  references point at records of that type. A type that another extension supplies on any supported
  release is listed in `requires_profiles` (OCIP-0001 §5).
- No `object_type` the extension defines is one that the OCF schema or another registered extension
  defines (OCIP-0001 §5, §10).
- The extension is additive. It does not redefine, rename, restate, or contradict a core field or
  type. If OCF already records the fact, the extension uses the core field instead of adding its
  own.
- The extension follows OCF's conventions: OCF's own types for dates, numerics, and monetary
  amounts, its `id`, `object_type`, and `comments` fields, and its enum and naming style.
- The spec and fixtures describe core objects as they are upstream: the same names, required
  fields, and behavior.
- The extension fits with the other registered extensions. Two extensions do not model the same
  fact in different ways.
- A package that declares the extension passes the upstream CLI. Fixtures are layered, so copy
  `base/`, the profile overlay, and one scenario into a single directory, then run the CLI from an
  upstream checkout that has been built as its README describes:

  ```sh
  node <OCF checkout>/packages/cli/cli.mjs validate <package dir> \
    --schema-dir vendor/ocf-schema/schema --include-extensions --registry-dir .
  ```

  Every `compatible/` scenario passes. An `invalid/` scenario may also pass here, because the CLI
  does not run the rules that only a profile's spec defines.

Say what you read and what you ran in the pull request description. If the extension only works
after a change to the OCF schema or the CLI, stop and tell the user. That change is an upstream
issue and pull request, not something to work around here.

## Rules for registry content

- Follow `CHECKLIST.md` for every row added or updated.
- Do the upstream reading and the coherence checks in [Upstream OCF](#upstream-ocf) for every row
  added or updated. Passing `npm test` is not enough.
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

## After a registry row is added

A new registry row leaves work owed upstream. Once the pull request that adds an `(id, version)` is
merged, make sure Open-Cap-Format-OCF has an issue that asks for both of these:

- examples of the extension in upstream's example data (`samples/`), and
- regenerated OCF documentation (`npm run docs:generate`, which writes `docs/schema_markdown/`), so
  that the published docs cover it.

Search upstream issues for the extension id first. If there is none, open one issue per
`(id, version)` with `gh issue create -R Open-Cap-Table-Coalition/Open-Cap-Format-OCF`. Link the
merged registry pull request, the spec, and the schema at the merge commit, and link the issue back
from the registry pull request.

In the pull request that adds the row, say in the description that this upstream issue is owed. If
you find a merged row with no upstream issue, open the issue then, and tell the user.
