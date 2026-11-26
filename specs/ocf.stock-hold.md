# Coalition profile proposal: `ocf.stock-hold` 1.0.0

**Status:** Draft for OCF TWG (Nov 12, 2026)  
**Author:** Thibauld Favre  
**Related:**
[OCIP-0001](https://github.com/Open-Cap-Table-Coalition/Technical-Working-Group/blob/main/OCIP/proposals/0001-ocf-extension-architecture.md),
[OCF-Composed-Schemas#300](https://github.com/Open-Cap-Table-Coalition/OCF-Composed-Schemas/issues/300)
(transfer correlation)

## Overview

**What it is.** `ocf.stock-hold` is a standard way to record that a stock position is frozen or
earmarked, without changing who owns what. It is an optional add-on (a "profile") that sits next to
an ordinary OCF cap table.

**Who it is for.** Transfer-agent operators, issuers and their counsel, and cap table software
vendors that need to exchange hold information in a consistent format.

**Why it matters.** Transfer agents place *stop-transfer* orders on shares, for example because of a
lost or stolen certificate, a court order or other legal process, an ownership dispute, or a pending
legal review. They also place *register/settlement* holds on shares that are committed to a trade
that has not settled yet. OCF v1 has no way to express either, so today this information lives in
spreadsheets or proprietary fields that other tools cannot read.

**When to use it.** Record a `TX_STOCK_HOLD` when a hold is placed and a
`TX_STOCK_HOLD_CANCELLATION` when it is lifted. A terminal action on the security (a transfer,
cancellation, repurchase, and so on) closes any open hold automatically. While a stop-transfer is
open, no terminal action on that security is valid.

**When not to use it.** A hold is not a vesting condition, and it is not a contractual lockup or
transfer restriction. Those describe terms of the security itself; a hold is an operational
instruction on the register.

**Example.** An issuer's transfer agent receives a court order on 2024-06-01 and places a
stop-transfer on security `sec-sh-001`. A transfer of that security submitted on 2024-06-10 is
invalid, because the stop is still open (`stock_hold_terminal_during_stop`). On 2024-06-20 the order
is lifted and the stop is cancelled. A transfer on 2024-07-01 is then valid.

```json
{
  "stock_holds": [
    {
      "object_type": "TX_STOCK_HOLD",
      "id": "hold-stop-1",
      "security_id": "sec-sh-001",
      "date": "2024-06-01",
      "hold_type": "STOP_TRANSFER",
      "reference": "ORDER-2024-88",
      "reason_text": "Stop transfer per court order"
    }
  ],
  "stock_hold_cancellations": [
    {
      "object_type": "TX_STOCK_HOLD_CANCELLATION",
      "id": "cancel-stop-1",
      "date": "2024-06-20",
      "hold_id": "hold-stop-1",
      "security_id": "sec-sh-001",
      "reason_text": "Order lifted"
    }
  ]
}
```

**Compatibility.** Holds never change ownership. A tool that ignores this profile computes exactly
the same cap table as one that understands it.

## Problem

Transfer agents need to record **stop-transfer** orders and **register/settlement** holds on stock
securities without reallocating ownership. OCF today has no first-class object for them. Profile
`ocf.stock-hold` adds non-economic annotations keyed by `security_id`, aligned with existing
transfer-agent practice (hold types, references, cancellation semantics).

## Profile objects (1.0.0 — stock only)

Shared primitives in the JSON Schema bundle:

| Primitive          | Profile record type          | Purpose                                                                                                            |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `Hold`             | `TX_STOCK_HOLD`              | `hold_type` (`REGISTER_SETTLEMENT` \| `STOP_TRANSFER`), `reference`, `reason_text`; `quantity` only for settlement |
| `HoldCancellation` | `TX_STOCK_HOLD_CANCELLATION` | Whole-hold cancel via `hold_id`                                                                                    |

Payload shape: `stock_holds[]` and `stock_hold_cancellations[]`. Warrant and convertible variants
are expected to reuse the primitives in a later minor or sibling profile.

## Semantic rules (validator-enforced)

1. **No economic effect** — holds never change ownership; cap-table readers that ignore the profile
   still compute the same table.
2. **Valid cancellation** — `hold_id` must reference a hold on the same `security_id`, not already
   cancelled or closed by a terminal (a hold voided for quantity by split remains cancellable).
3. **Terminal closure** — any stock security terminal (`TX_STOCK_TRANSFER`, `TX_STOCK_CANCELLATION`,
   `TX_STOCK_REPURCHASE`, `TX_STOCK_RETRACTION`, `TX_STOCK_CONVERSION`, `TX_STOCK_REISSUANCE`,
   `TX_STOCK_CONSOLIDATION`) closes open holds on that `security_id` (partial terminals included).
   Cancelling a closed hold yields `stock_hold_cancellation_of_closed_hold`.
4. **Stop gates terminals** — while a `STOP_TRANSFER` is open, no terminal on that security is valid
   until cancelled (prevents silent lift).
5. **Settlement quantity cap** — open `REGISTER_SETTLEMENT` holds cannot exceed outstanding quantity
   on the security at the hold date (post-split units).
6. **Split behavior** — pre-split settlement holds count for **zero** shares after
   `TX_STOCK_CLASS_SPLIT` on the class; hold stays open until cancelled; stops unaffected; split
   does not auto-cancel holds.

## Extension rationale

-   **Additive:** no edits to OCF v1 objects or schema.
-   **Portable:** `ocf.*` namespace, registry-governed, draft-07 `schema.json`, conformance fixtures
    in-repo.
-   **Composable:** satisfies transfer-correlation work in #300 by anchoring holds to `security_id`
    and TA references.

## Stable error codes

| Code                                     | Rule                             |
| ---------------------------------------- | -------------------------------- |
| `stock_hold_stop_quantity_forbidden`     | `quantity` on `STOP_TRANSFER`    |
| `stock_hold_orphan_cancellation`         | Unknown `hold_id`                |
| `stock_hold_double_cancellation`         | Second cancellation of same hold |
| `stock_hold_cancellation_wrong_security` | `security_id` mismatch           |
| `stock_hold_settlement_over_quantity`    | Rule 5                           |
| `stock_hold_terminal_during_stop`        | Rule 4                           |
| `stock_hold_cancellation_of_closed_hold` | Rule 3 — cancel after terminal   |

## Open questions

-   Should consumers surface open holds in cap-table UIs, or only in TA/ops views?
-   Minimum metadata for `reference` (settlement ID vs court order number) — normalize in 1.1.0?
-   Post-split issuance: do we need profile hooks for post-split **new** `security_id` issuance
    patterns, or is class-level split sufficient?
-   Warrant/convertible hold profile: single `ocf.hold` umbrella vs `ocf.stock-hold` /
    `ocf.warrant-hold` siblings?
