# Coalition profile proposal: `ocf.security-legend` 1.0.0

**Status:** Draft  
**Author:** Thibauld Favre (@thibauld), Fairmint  
**Related:**
[OCIP-0001](https://github.com/Open-Cap-Table-Coalition/Technical-Working-Group/blob/main/OCIP/proposals/0001-ocf-extension-architecture.md),
[OCF-Composed-Schemas#305](https://github.com/Open-Cap-Table-Coalition/OCF-Composed-Schemas/issues/305)
(exemptions, not legends)

## Overview

**What it is.** `ocf.security-legend` is a standard way to record which restrictive-legend text
applies to a convertible, warrant, or equity-compensation security. It is an optional add-on (a
"profile") that sits next to an ordinary OCF cap table. The legend wording itself stays in OCF v1
`STOCK_LEGEND_TEMPLATE` objects; this profile only attaches those templates to securities that v1
cannot label today.

**Who it is for.** Issuers and their counsel, transfer-agent operators, and cap table software
vendors that need to exchange legend information for instruments other than stock.

**Why it matters.** OCF v1 already attaches legends to stock: every `TX_STOCK_ISSUANCE` has a
required `stock_legend_ids` field. Convertible, warrant, and equity-compensation issuances have no
such field, so a v1-only package cannot record that a Regulation S SAFE or a Rule 701 option was
legend-bearing when it was issued. That information then lives in prose or in a single vendor's
system and cannot travel with the cap table.

**When to use it.** Record a `SECURITY_LEGEND_ASSIGNMENT` against a convertible, warrant, or
equity-compensation `security_id` (including the legacy plan-security issuance type) when that
instrument should carry one or more stock-legend templates. When the instrument later converts or is
exercised, put the appropriate `stock_legend_ids` on the resulting `TX_STOCK_ISSUANCE`. Legends do
not inherit automatically; conversion shares often need their own legend (for example under Rule
905) rather than a copy of the convertible's assignment.

**When not to use it.** Do not use this profile for stock — use v1 `stock_legend_ids` on the
issuance. A legend is not a stop-transfer or settlement hold (`ocf.stock-hold`), and it is not a
dated transfer restriction (`ocf.transfer-restriction`). Those are operational or time-bounded
rules. A legend is the disclosure text that stays on the instrument. This 1.0.0 profile also does
not remove or amend an assignment; that is reserved for a later version.

**Example.** On 2024-01-15 the issuer sells a Regulation S SAFE (`sec-safe-001`) and assigns two
legend templates to it. Those templates live in the package's `STOCK_LEGEND_TEMPLATE` objects. The
assignment does not change who owns the SAFE or how many are outstanding.

```json
{
  "security_legend_assignments": [
    {
      "object_type": "SECURITY_LEGEND_ASSIGNMENT",
      "id": "sla-safe-001",
      "date": "2024-01-15",
      "security_id": "sec-safe-001",
      "legend_ids": ["legend-regs", "legend-contract"]
    }
  ]
}
```

**Compatibility.** Assignments never change ownership or quantities. A tool that ignores this
profile computes exactly the same cap table as one that understands it.

## Problem

OCF v1 stores legend text in `STOCK_LEGEND_TEMPLATE` (`StockLegendTemplate.schema.json`) but only
attaches legends to stock via required `stock_legend_ids` on `TX_STOCK_ISSUANCE`
(`StockIssuance.schema.json`). Convertible, warrant, and equity-compensation issuances set
`additionalProperties: false` and expose no legend field, so a v1-only package cannot record that
those instruments are legend-bearing at issuance.

## Profile object (1.0.0)

**`SECURITY_LEGEND_ASSIGNMENT`** — profile record in `security_legend_assignments[]`:

| Field         | Required | Notes                                         |
| ------------- | -------- | --------------------------------------------- |
| `id`          | yes      | Profile record id                             |
| `date`        | yes      | OCF date; normally issuance date              |
| `security_id` | yes      | Security from an allowed issuance (not stock) |
| `legend_ids`  | yes      | ≥1 id of v1 `STOCK_LEGEND_TEMPLATE` objects   |
| `comments`    | no       |                                               |

Allowed issuance types for `security_id`: `TX_CONVERTIBLE_ISSUANCE`, `TX_WARRANT_ISSUANCE`,
`TX_EQUITY_COMPENSATION_ISSUANCE`, and legacy `TX_PLAN_SECURITY_ISSUANCE`. At most one assignment
per `security_id` in 1.0.0.

Reuse v1 `STOCK_LEGEND_TEMPLATE` for text; do not add a parallel template type.

## Semantic rules (validator-enforced)

1. **No economic effect** — assignments never change ownership or quantities; cap-table readers that
   ignore the profile still compute the same table (OCIP-0001 §5).
2. **Valid security reference** — `security_id` must reference an existing issuance of an allowed
   type; `date` must not precede that issuance. Distinct codes for unknown `security_id`, disallowed
   issuance type, security closed by a terminal transaction before the assignment date, and date
   before issuance. Terminals that close a profile-eligible security include cancellation,
   retraction, conversion, and exercise of that instrument (including `TX_WARRANT_RETRACTION`).
3. **Legend templates exist** — every `legend_ids` entry must match a `STOCK_LEGEND_TEMPLATE` id in
   the package.
4. **One assignment per security** — at most one row per `security_id` (amendment out of scope for
   1.0.0).
5. **Stock excluded** — reject assignments whose `security_id` is from `TX_STOCK_ISSUANCE` (use v1
   `stock_legend_ids` instead).
6. **No inheritance (producer rule)** — when a convertible or warrant is converted or exercised, the
   resulting `TX_STOCK_ISSUANCE` must include its own `stock_legend_ids`. Restricted securities may
   still need a legend after a Regulation S distribution compliance period ends. The validator does
   not auto-copy legends; conformance fixtures demonstrate producer-valid packages.

## Extension rationale

-   **Additive:** no v1 schema or object edits; profile files reference v1 ids (OCIP-0001 §5).
-   **Portable:** `ocf.*` namespace, draft registry row, JSON Schema Draft-07, in-repo conformance
    fixtures.
-   **Graduation path:** a later v1 minor may add `legend_ids` to the shared `Issuance` primitive;
    until then this profile is the portable coalition-tier record.

## Stable error codes

| Code                                       | Rule                                                       |
| ------------------------------------------ | ---------------------------------------------------------- |
| `security_legend_unknown_security`         | 2 — no allowed issuance for `security_id`                  |
| `security_legend_security_closed`          | 2 — issuance existed but security closed before assignment |
| `security_legend_disallowed_issuance_type` | 2 — non-allowed issuance origin                            |
| `security_legend_date_before_issuance`     | 2 — assignment predates issuance                           |
| `security_legend_unknown_legend_template`  | 3                                                          |
| `security_legend_duplicate_assignment`     | 4                                                          |
| `security_legend_stock_issuance_forbidden` | 5                                                          |

`security_legend_disallowed_issuance_type` is reserved for an `*_ISSUANCE` transaction that is
neither stock nor one of the allowed types above. Current OCF 1.x issuance types are all either
stock (rule 5) or allowed; the invalid fixture uses a synthetic issuance type so the code is
exercised.

## Planned close follow (not 1.0.0)

**`SecurityLegendRemoval`** — structured removal (`date`, `security_id`, `legend_ids`, `basis` ∈
`OPINION` \| `REGISTRATION` \| `OTHER`, optional `reference`) so the official record does not
over-restrict after lawful sale or registration. Amendment of assignment text remains a later item.
v1 issuance field additions deferred to graduation.

## Open questions

None blocking 1.0.0. Historical `STOCK_LEGEND_TEMPLATE` naming is retained intentionally.
