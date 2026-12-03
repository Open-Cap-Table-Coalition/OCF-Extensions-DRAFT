# Coalition profile proposal: `ocf.transfer-restriction` 1.0.0

**Status:** Draft  
**Author:** Thibauld Favre (@thibauld), Fairmint  
**Related:**
[OCIP-0001](https://github.com/Open-Cap-Table-Coalition/Technical-Working-Group/blob/main/OCIP/proposals/0001-ocf-extension-architecture.md),
[`ocf.stock-hold`](./ocf.stock-hold.md)

## Overview

**What it is.** `ocf.transfer-restriction` is a standard way to record that an issued security
cannot be transferred for a stated period, except when a specific transfer is recorded as lawful.
It is an optional add-on (a "profile") that sits next to an ordinary OCF cap table. Typical cases
are a Regulation S distribution compliance period and a contractual lockup.

**Who it is for.** Issuers and their counsel, transfer-agent operators, and cap table software
vendors that need to exchange dated transfer restrictions — including restrictions that attach to a
SAFE or warrant, not only to stock later issued on conversion.

**Why it matters.** OCF v1 has no object for a time-bounded transfer restriction. During a
Category 3 Regulation S distribution compliance period the issuer must refuse to register a
transfer that is not made in accordance with Regulation S, a registration, or an available
exemption. That duty can attach to the convertible or note itself. After the period ends, a legend
may still apply, but the dated restriction expires. Without a profile, those dates live in legend
prose or in one vendor's logic and cannot travel with the cap table.

**When to use it.** Record a `TX_TRANSFER_RESTRICTION` when a distribution compliance period, a
lockup, or another dated transfer restriction begins. Leave `end_date` unset when the end is not
yet known (for example, a continuous offering whose period starts when the distribution completes)
and later record a `TX_TRANSFER_RESTRICTION_END_DATE_SET`. While the restriction is open, a
`TX_*_TRANSFER` of that security is valid only with a matching `TX_TRANSFER_PERMITTED`. To waive a
lockup, record a `TX_TRANSFER_RESTRICTION_CANCELLATION`. On conversion, exercise, a permitted
transfer, a reissuance, or a cancellation that lists `resulting_security_ids`, write a successor
restriction on each resulting security unless the permit's basis lifts the restriction.

**When not to use it.** This is not a stop-transfer or register/settlement hold — those are
operational instructions on the register and belong in `ocf.stock-hold`. A hold does not
auto-expire, is stock-only, and can sit alongside an open restriction. This is also not legend
text; use v1 `stock_legend_ids` for stock and `ocf.security-legend` for other instruments. A
legend does not expire when a distribution compliance period ends. Do not use this profile to
model a Rule 144 holding period: Rule 144 is a resale safe harbor, not a prohibition. 1.0.0 is
whole-security only (no quantity or staged release).

**Example.** An issuer sells a Regulation S SAFE on 2026-01-15 without yet knowing when the
offering will close. It records a distribution compliance period with no `end_date`. On 2026-06-15
the round closes and an EndDateSet records `end_date` 2027-06-15. An offshore transfer on
2026-07-01 is valid only because a `TX_TRANSFER_PERMITTED` with basis `REGULATION_S` accompanies
it, and the resulting security carries a successor restriction with the same end date.

```json
{
  "transfer_restrictions": [
    {
      "object_type": "TX_TRANSFER_RESTRICTION",
      "id": "tr-dcp-safe-001",
      "security_id": "sec-safe-001",
      "date": "2026-01-15",
      "restriction_type": "DISTRIBUTION_COMPLIANCE_PERIOD",
      "reason_text": "Regulation S distribution compliance period",
      "reference": "offering-round-2026"
    },
    {
      "object_type": "TX_TRANSFER_RESTRICTION",
      "id": "tr-dcp-safe-001-offshore",
      "security_id": "sec-safe-001-offshore",
      "date": "2026-07-01",
      "end_date": "2027-06-15",
      "restriction_type": "DISTRIBUTION_COMPLIANCE_PERIOD",
      "reason_text": "Remaining Regulation S period on transferee security",
      "reference": "offering-round-2026"
    }
  ],
  "transfer_restriction_end_date_sets": [
    {
      "object_type": "TX_TRANSFER_RESTRICTION_END_DATE_SET",
      "id": "eds-round-close",
      "date": "2026-06-15",
      "restriction_id": "tr-dcp-safe-001",
      "security_id": "sec-safe-001",
      "end_date": "2027-06-15"
    }
  ],
  "transfer_permitted": [
    {
      "object_type": "TX_TRANSFER_PERMITTED",
      "id": "tp-safe-001-offshore",
      "date": "2026-07-01",
      "restriction_id": "tr-dcp-safe-001",
      "security_id": "sec-safe-001",
      "transfer_id": "tx-safe-001-transfer",
      "basis": "REGULATION_S",
      "reason_text": "Rule 904 offshore resale"
    }
  ],
  "transfer_restriction_cancellations": []
}
```

**Compatibility.** Restrictions never change ownership or quantities. A tool that ignores this
profile computes the same cap table. It will not, however, reject a transfer that this profile
would treat as non-compliant. That overlay is intentional: only packages that declare the profile
are held to these transfer rules.

## Problem

OCF v1 has no object for a time-bounded transfer restriction. Category 3 Regulation S issuances
need one: during the distribution compliance period the issuer must refuse to register a transfer
that is not made in accordance with Regulation S, a registration, or an available exemption (Rule
903(b)(3)(iii)(B)(4)). The duty can attach to a SAFE or note, not only to stock later issued on
conversion. After the period, securities may stay legend-bearing; the dated restriction expires.

## Why not `ocf.stock-hold`

`ocf.stock-hold` models `STOP_TRANSFER` and `REGISTER_SETTLEMENT` on stock. A stop stays open until
cancelled, does not auto-expire, and is stock-only. A distribution compliance period expires on a
calendar date, must attach to convertibles (and to shares they convert into), and can sit alongside
an open stop. Do not overload the hold pair.

## Profile objects (1.0.0)

| Record                          | `object_type`                          | Role                                                                                         |
| ------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------- |
| TransferRestriction             | `TX_TRANSFER_RESTRICTION`              | Start date, optional `end_date`, `restriction_type`                                          |
| TransferRestrictionEndDateSet   | `TX_TRANSFER_RESTRICTION_END_DATE_SET` | Set `end_date` when unknown at first closing (Rule 902(f))                                   |
| TransferPermitted               | `TX_TRANSFER_PERMITTED`                | Lawful transfer while open; basis cannot live on v1 transfer (`additionalProperties: false`) |
| TransferRestrictionCancellation | `TX_TRANSFER_RESTRICTION_CANCELLATION` | Waiver of `LOCKUP` / `OTHER` only                                                            |

`restriction_type`: `DISTRIBUTION_COMPLIANCE_PERIOD`, `LOCKUP`, `OTHER`. **No**
`RULE_144_HOLDING_PERIOD` — Rule 144 is a resale safe harbor, not a prohibition.

Payload file: `profiles/ocf.transfer-restriction/transfer-restrictions.json` with four arrays (all
required, may be empty).

`security_id` may reference a v1 issuance, or a security created as a `resulting_security_ids`
entry of a transfer, reissuance, conversion, or cancel-and-reissue. Those resulting identifiers are
valid restriction anchors; OCF often creates the new security on the transfer itself, without a
second issuance object.

## Semantic rules (validator-enforced)

1. **No economic effect** — restrictions never change ownership or quantities.
2. **Valid issuance anchor** — `security_id` must reference a v1 issuance or a security created in
   `resulting_security_ids`; `date` ≥ that security's creation date.
3. **DCP (Rule 903(b)(3)(iii)(B)(4))** — while open, transfers of that security are invalid unless a
   `TransferPermitted` exists for that `transfer_id` with basis `REGULATION_S`, `REGISTRATION`, or
   `EXEMPTION`.
4. **LOCKUP / OTHER** — while open, transfers are invalid unless `TransferPermitted` with basis
   `CONTRACTUAL_EXCEPTION` or the restriction is cancelled. DCP does not use this total block.
5. **Non-transfer events** — conversion, exercise, cancellation, repurchase, retraction, reissuance,
   and consolidation are not blocked (mapped to v1 `TX_*` types in the validator). They may still
   require a successor restriction (rule 6).
6. **Successor restrictions.** While a restriction is open, each security in
   `resulting_security_ids` of the following events must carry a successor `TX_TRANSFER_RESTRICTION`
   of the same `restriction_type`, dated on or before the event, with the same `end_date` (or with
   the end date still pending, if the source is still pending):
   - conversion or exercise (existing 1.0.0 conversion rules);
   - a **permitted** transfer;
   - a `TX_STOCK_REISSUANCE`;
   - a cancellation that lists `resulting_security_ids` (a cancel-and-reissue).

   **Lifting exception.** If the event is a transfer accompanied by `TX_TRANSFER_PERMITTED` whose
   `basis` is `REGISTRATION`, no successor is required: registration takes the resulting securities
   out of the restriction. Other bases do **not** lift it. `REGULATION_S` is a lawful offshore
   resale during a distribution compliance period; the period continues to apply. `EXEMPTION` is
   too fact-specific to lift automatically (an exempt resale often leaves the securities
   restricted). `CONTRACTUAL_EXCEPTION` allows that one lockup transfer; the lockup follows unless
   it is cancelled. A transfer without a valid permit is already invalid and does not also emit a
   missing-successor error.

   **Cancel-and-reissue.** In OCF, a change of holder is often modeled by retiring the source
   security and creating a new one, with the correlation recorded in `resulting_security_ids` (the
   same pattern used for transfer correlation). When a cancellation includes that list, this
   profile treats it like a transfer of the restriction. A bare cancellation with no
   `resulting_security_ids`, followed by an unrelated new issuance, cannot be correlated in 1.0.0
   and does not trigger the successor rule.
7. **Cancellation** — valid only for `LOCKUP` / `OTHER`, only while open; DCP cancellation is
   invalid.
8. **Class split** — `TX_STOCK_CLASS_SPLIT` does not void a restriction on the `security_id`.
9. **No Rule 144 hard block** in this profile.
10. **Whole-security only** in 1.0.0 (no quantity field).

### `end_date` convention and producer guidance (Rule 902(f))

`end_date` is **inclusive** (last calendar day in force). Example: one-year period from 2026-06-15 →
`end_date` 2027-06-15 (medium-confidence anniversary convention; not a legal determination).

The profile **stores** dates; it does not calculate them. For a **continuous offering** (Rule
902(f)(2)), the period starts when the distribution completes (round close); every instrument in
the round shares the same `end_date`. Leave `end_date` unset at first closings; write
`TransferRestrictionEndDateSet` when the round closes. Measuring from each investor's issuance date
is a compliance gap — do not do that.

## Stable error codes

| Code                                                            | Rule                                       |
| --------------------------------------------------------------- | ------------------------------------------ |
| `transfer_restriction_unknown_security`                         | Invalid `security_id`                      |
| `transfer_restriction_date_before_issuance`                     | Restriction starts before issuance         |
| `transfer_restriction_end_date_before_start`                    | `end_date` < `date`                        |
| `transfer_restriction_dcp_transfer_without_permit`              | Open DCP, no valid permit                  |
| `transfer_restriction_lockup_transfer_without_permit`           | Open LOCKUP/OTHER, no permit or cancel     |
| `transfer_restriction_permit_wrong_basis`                       | Basis incompatible with `restriction_type` |
| `transfer_restriction_dcp_cancellation_forbidden`               | DCP cannot be cancelled                    |
| `transfer_restriction_end_date_set_when_end_date_present`       | Second end date on restriction             |
| `transfer_restriction_end_date_set_unknown_restriction`         | Orphan EndDateSet                          |
| `transfer_restriction_end_date_set_on_closed_restriction`       | EndDateSet after terminal                  |
| `transfer_restriction_double_end_date_set`                      | More than one EndDateSet (1.0.0)           |
| `transfer_restriction_cancellation_unknown_restriction`         | Orphan cancellation                        |
| `transfer_restriction_cancellation_on_closed_restriction`       | Cancel after terminal                      |
| `transfer_restriction_cancellation_after_end`                   | Cancel after inclusive `end_date`          |
| `transfer_restriction_permit_unknown_restriction`               | Orphan permit                              |
| `transfer_restriction_permit_on_closed_restriction`             | Permit after terminal / expired            |
| `transfer_restriction_conversion_source_restriction_still_open` | Conversion left source open                |
| `transfer_restriction_conversion_extended_end_date`             | Successor `end_date` later than source, or (for transfer / reissuance / cancel-and-reissue) not the same as the source |
| `transfer_restriction_conversion_missing_successor_restriction` | No matching successor on conversion / exercise |
| `transfer_restriction_missing_successor_restriction`            | No matching successor on a permitted transfer, reissuance, or cancel-and-reissue |

## Profile policy on base transfers

This profile may reject a **non-compliant** base OCF transfer (not every transfer). Compliant
transfers remain valid when accompanied by the matching profile records. Packages that do not
declare the profile are unchanged.

## Extension rationale

Additive `ocf.*` profile, draft-07 schema, conformance fixtures under
`conformance-fixtures/ocf.transfer-restriction/`. Composes with `ocf.security-legend` (legends after
a period ends) and `ocf.stock-hold` (operational stops) without a hard dependency on either.

## Open questions

-   Quantity on `LOCKUP` for staged releases in a later minor?
-   Correcting `end_date` after a wrong Rule 902(f) certification (1.0.0 allows only one
    EndDateSet).
-   Inclusive-anniversary vs day-before if counsel specifies.
-   Whether a later minor should treat any `EXEMPTION` basis as lifting for particular safe harbors.
