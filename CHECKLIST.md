# Extension PR quality gate

Use this checklist for every pull request that adds or updates a registry row. Reviewers should
verify each item manually (human-checkable gates).

## Identity and design

-   [ ] Extension id matches namespace: `ocf.*` (coalition) or `com.<vendor>.*` (vendor).
-   [ ] No duplicate `(id, version)` in `registry.json`.
-   [ ] Scope is **small and composable** (single clear purpose; dependencies declared in
        `requires_profiles`).
-   [ ] Spec explains what is annotated and explicitly states **no economic effect** on the cap
        table.
-   [ ] Spec opens with a plain-language **Overview** (before any technical detail) covering: what
        the extension is, who it is for, when to use it and when not to, a short worked example, and
        a compatibility statement (what tools that ignore the profile see). It must be readable by
        non-implementers such as operators, counsel, and product managers.

## Schema

-   [ ] `profiles/<id>/<version>/schema.json` uses JSON Schema **draft-07**.
-   [ ] Referenceable records follow the [OCIP-0001 §5 object type conventions](OCIP/proposals/0001-ocf-extension-architecture.md#5-file-placement-and-cross-references).
-   [ ] Record types use `additionalProperties: false` unless the spec documents otherwise.
-   [ ] `$ref` to OCF types use stable `$id` URIs; validators resolve them from the OCF bundle for
        `ocf_version`.

## Sample data and validation

-   [ ] At least one sample payload validates against the profile schema (included in fixtures).
-   [ ] A package that declares the profile passes the upstream `ocf` CLI with
        `--include-extensions`, run against this branch (see below).

To run the CLI, build `packages/cli` in a checkout of
[Open-Cap-Format-OCF](https://github.com/Open-Cap-Table-Coalition/Open-Cap-Format-OCF) as its README
describes. Fixtures are layered, so copy `base/`, the profile overlay, and one scenario into a
single directory. Then run this from the root of this repository, after `npm ci` has fetched
`vendor/ocf-schema/`:

```sh
node <OCF checkout>/packages/cli/cli.mjs validate <package dir> \
  --schema-dir vendor/ocf-schema/schema --include-extensions --registry-dir .
```

The CLI checks the manifest, the registry row, the file checksums, and the profile schema. It does
not run rules that only a profile's spec defines. Every `compatible/` scenario must pass. An
`invalid/` scenario that breaks only a spec rule passes too; `npm test` is what checks those.

## Conformance fixtures

Under `conformance-fixtures/<id>/`:

-   [ ] **`base/`** — minimal valid OCF package without the profile.
-   [ ] **`with-profiles/`** (OCIP-0001 §6.1) or **`with-profile/`** in this POC — manifest declares
        the profile and lists `profile_files` (or `expected.json` lists overlays explicitly).
-   [ ] **`compatible/`** — scenarios that **pass** validation; each includes `expected.json`
        (`error_codes`: `[]`).
-   [ ] **`invalid/`** — scenarios that **fail** with documented error codes in `expected.json`.
-   [ ] **`expected/`** (optional) — snapshots such as cap-table equivalence when applicable.

Fixture automation must pass in CI (`npm test` in this repository). The upstream `ocf` CLI loads
this registry with `--include-extensions`, but it does not run a profile's spec-only rules, so the
local harness stays required.

## Registry row

-   [ ] `registry.json` row includes required fields: `id`, `version`, `status`, `schema`,
        `requires_ocf`, `min_ocf_version`, `requires_profiles`, `owner`.
-   [ ] `status` is appropriate (`draft` / `review` until TWG acceptance, then `accepted`).
-   [ ] `schema` and `spec` paths match files in the PR.
-   [ ] `requires_profiles` lists every other extension needed to supply a named reference type on
        any supported OCF release (OCIP-0001 §5). A coalition profile lists coalition profiles only.

## Producer and consumer conformance

-   [ ] **Producer**: declaring the profile in the manifest with matching `profile_files` validates.
-   [ ] **Consumer**: compatible fixtures pass in `standard` mode; invalid fixtures emit the
        documented codes (including profile-specific semantic errors when defined).

## Non-goals

-   [ ] PR does **not** change core OCF schema or validator defaults.
-   [ ] PR does **not** change the OCIP proposals under `OCIP/`; those are amended in their own PR.
